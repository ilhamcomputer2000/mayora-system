import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { formatDateTimeWIB, getTodayWIB } from "@/lib/date";
import { createClient } from "@/lib/supabase/server";
import { normalizeSearch } from "@/lib/utils";
import type { Product } from "@/types/database";

export async function GET(request: Request) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { searchParams } = new URL(request.url);
  const filterMode = searchParams.get("filter") ?? "all";
  const stockFilter = searchParams.get("stock") ?? "all";
  const queryText = normalizeSearch(searchParams.get("q") ?? "");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .order("sku_baru", { ascending: true })
    .order("nama_produk", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const allProducts = (data ?? []) as Product[];

  // Deteksi SKU baru ganda agar filter 'duplicate' konsisten dengan UI
  const counts = new Map<string, number>();
  for (const p of allProducts) {
    const k = p.sku_baru.trim().toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const duplicateSkuSet = new Set<string>();
  for (const [k, c] of counts.entries()) {
    if (c > 1) duplicateSkuSet.add(k);
  }

  const rows = allProducts.filter((p) => {
    const isDup =
      Boolean(p.source_row_note) ||
      duplicateSkuSet.has(p.sku_baru.trim().toLowerCase());
    if (filterMode === "duplicate" && !isDup) return false;
    if (filterMode === "active" && !p.is_active) return false;
    if (filterMode === "inactive" && p.is_active) return false;
    const stock = Number(p.stok ?? 0);
    if (stockFilter === "ready" && stock <= 0) return false;
    if (stockFilter === "empty" && stock > 0) return false;
    if (!queryText) return true;

    const haystack = normalizeSearch(
      `${p.sku_lama ?? ""} ${p.sku_baru} ${p.nama_produk} ${p.kategori ?? ""} ${p.area_cover ?? ""} ${p.nama_tl ?? ""}`
    );
    return haystack.includes(queryText);
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Mayora Field-Ops";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Master Produk");
  sheet.columns = [
    { header: "SKU Lama", key: "sku_lama", width: 14 },
    { header: "SKU Baru", key: "sku_baru", width: 14 },
    { header: "Nama Produk", key: "nama_produk", width: 42 },
    { header: "Kategori", key: "kategori", width: 20 },
    { header: "Satuan Default", key: "satuan_default", width: 15 },
    { header: "Harga (Rp)", key: "harga", width: 16 },
    { header: "Stok", key: "stok", width: 10 },
    { header: "Area Cover", key: "area_cover", width: 22 },
    { header: "Nama TL", key: "nama_tl", width: 22 },
    { header: "Status", key: "status", width: 12 },
    { header: "Catatan Review / Duplikat", key: "note", width: 28 },
    { header: "Foto", key: "foto", width: 10 },
    { header: "Diperbarui (WIB)", key: "updated_at", width: 22 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F766E" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };
  headerRow.height = 24;

  for (const p of rows) {
    const isDupSku = duplicateSkuSet.has(p.sku_baru.trim().toLowerCase());
    sheet.addRow({
      sku_lama: p.sku_lama ?? "",
      sku_baru: p.sku_baru,
      nama_produk: p.nama_produk,
      kategori: p.kategori ?? "",
      satuan_default: p.satuan_default ?? "",
      harga: Number(p.harga ?? 0),
      stok: Number(p.stok ?? 0),
      area_cover: p.area_cover ?? "",
      nama_tl: p.nama_tl ?? "",
      status: p.is_active ? "Aktif" : "Nonaktif",
      note: p.source_row_note ?? (isDupSku ? "Kode SKU ganda" : ""),
      foto: p.image_key || p.image_url ? "Ada" : "Belum",
      updated_at: formatDateTimeWIB(p.updated_at),
    });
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
      row.getCell("sku_lama").numFmt = "@";
      row.getCell("sku_baru").numFmt = "@";
      row.getCell("harga").numFmt = "#,##0";
      row.getCell("harga").alignment = { horizontal: "right" };
      row.getCell("stok").numFmt = "#,##0";
      row.getCell("stok").alignment = { horizontal: "right" };
    }
  });

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: 13 },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const filename = `master-produk-${getTodayWIB()}.xlsx`;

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
