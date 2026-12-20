import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { formatDateTimeWIB, getTodayWIB } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import type { TransactionWithItems } from "@/types/database";

function populateSheet(
  sheet: ExcelJS.Worksheet,
  rows: TransactionWithItems[],
  headerFillHex: string,
  priceMap: Map<string, number>
) {
  sheet.columns = [
    { header: "Tanggal", key: "trx_date", width: 14 },
    { header: "Waktu Input (WIB)", key: "created_at", width: 22 },
    { header: "Terakhir Diupdate (WIB)", key: "updated_at", width: 22 },
    { header: "Nama Sales", key: "sales_name", width: 24 },
    { header: "SKU Lama", key: "sku_lama", width: 14 },
    { header: "SKU Baru", key: "sku_baru", width: 14 },
    { header: "Nama Produk", key: "nama_produk", width: 42 },
    { header: "Harga Satuan (Rp)", key: "harga_satuan", width: 18 },
    { header: "QTY", key: "qty", width: 10 },
    { header: "Total Harga (Rp)", key: "total_harga", width: 18 },
    { header: "Catatan", key: "notes", width: 32 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: headerFillHex },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };
  headerRow.height = 24;

  for (const trx of rows) {
    const items = trx.transaction_items ?? [];
    const createdMs = new Date(trx.created_at).getTime();
    const updatedMs = new Date(trx.updated_at).getTime();
    const wasEdited =
      Number.isFinite(createdMs) &&
      Number.isFinite(updatedMs) &&
      updatedMs - createdMs > 1000;
    const updatedLabel = wasEdited ? formatDateTimeWIB(trx.updated_at) : "";

    for (const item of items) {
      const unitPrice = priceMap.get(item.product_id) ?? 0;
      const totalHarga = Math.round(unitPrice * item.qty * 100) / 100;
      sheet.addRow({
        trx_date: trx.trx_date,
        created_at: formatDateTimeWIB(trx.created_at),
        updated_at: updatedLabel,
        sales_name: trx.sales_name_snapshot,
        sku_lama: item.sku_lama_snapshot ?? "",
        sku_baru: item.sku_baru_snapshot,
        nama_produk: item.nama_produk_snapshot,
        harga_satuan: unitPrice,
        qty: item.qty,
        total_harga: totalHarga,
        notes: trx.notes ?? "",
      });
    }
  }

  sheet.eachRow((row, rowNumber) => {
    row.eachCell((cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
    });
    if (rowNumber > 1) {
      row.getCell("harga_satuan").alignment = { horizontal: "right" };
      row.getCell("harga_satuan").numFmt = "#,##0";
      row.getCell("qty").alignment = { horizontal: "right" };
      row.getCell("qty").numFmt = "#,##0";
      row.getCell("total_harga").alignment = { horizontal: "right" };
      row.getCell("total_harga").numFmt = "#,##0";
    }
  });

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: 11 },
  };
}

export async function GET(request: Request) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const typeFilter = searchParams.get("type");
  const fromDate = searchParams.get("from");
  const toDate = searchParams.get("to");
  const salesName = searchParams.get("sales")?.trim();
  const queryText = searchParams.get("q")?.trim().toLowerCase();

  const supabase = await createClient();
  let dbQuery = supabase
    .from("transactions")
    .select(
      "id, type, sales_user_id, sales_name_snapshot, trx_date, notes, attachment_key, created_at, updated_at, transaction_items(id, transaction_id, product_id, sku_lama_snapshot, sku_baru_snapshot, nama_produk_snapshot, qty)"
    )
    .order("trx_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (typeFilter === "penjualan" || typeFilter === "permintaan_barang") {
    dbQuery = dbQuery.eq("type", typeFilter);
  }
  if (fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    dbQuery = dbQuery.gte("trx_date", fromDate);
  }
  if (toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    dbQuery = dbQuery.lte("trx_date", toDate);
  }
  if (salesName) {
    const escapedSales = salesName.replace(/[\\%_]/g, "\\$&");
    dbQuery = dbQuery.ilike("sales_name_snapshot", `%${escapedSales}%`);
  }

  const [{ data, error }, { data: productPrices }] = await Promise.all([
    dbQuery,
    supabase.from("products").select("id, harga"),
  ]);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const priceMap = new Map<string, number>();
  for (const p of productPrices ?? []) {
    priceMap.set(p.id, Number(p.harga ?? 0));
  }

  let rows = (data ?? []) as TransactionWithItems[];
  if (queryText) {
    rows = rows.filter(
      (trx) =>
        trx.sales_name_snapshot.toLowerCase().includes(queryText) ||
        (trx.notes ?? "").toLowerCase().includes(queryText) ||
        trx.transaction_items.some(
          (item) =>
            item.sku_baru_snapshot.toLowerCase().includes(queryText) ||
            (item.sku_lama_snapshot ?? "").toLowerCase().includes(queryText) ||
            item.nama_produk_snapshot.toLowerCase().includes(queryText)
        )
    );
  }

  const penjualanRows = rows.filter((r) => r.type === "penjualan");
  const permintaanRows = rows.filter((r) => r.type === "permintaan_barang");

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Mayora Field-Ops";
  workbook.created = new Date();

  const penjualanSheet = workbook.addWorksheet("Penjualan");
  populateSheet(penjualanSheet, penjualanRows, "FF0F766E", priceMap);

  const permintaanSheet = workbook.addWorksheet("Permintaan Barang");
  populateSheet(permintaanSheet, permintaanRows, "FFB45309", priceMap);

  const buffer = await workbook.xlsx.writeBuffer();
  const filename = `laporan-penjualan-permintaan-${getTodayWIB()}.xlsx`;

  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
