import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";

export async function GET() {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Mayora Field-Ops";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Produk");
  sheet.columns = [
    { header: "sku_lama", key: "sku_lama", width: 14 },
    { header: "sku_baru", key: "sku_baru", width: 14 },
    { header: "nama_produk", key: "nama_produk", width: 40 },
    { header: "kategori", key: "kategori", width: 22 },
    { header: "satuan_default", key: "satuan_default", width: 16 },
    { header: "harga", key: "harga", width: 14 },
    { header: "stok", key: "stok", width: 10 },
    { header: "area_cover", key: "area_cover", width: 22 },
    { header: "nama_tl", key: "nama_tl", width: 22 },
    { header: "is_active", key: "is_active", width: 13 },
    { header: "source_row_note", key: "source_row_note", width: 26 },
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

  // Contoh baris (hapus atau ganti sebelum import)
  sheet.addRow({
    sku_lama: "315517",
    sku_baru: "410881",
    nama_produk: "CONTOH TORABIKA CAPPUCCINO 12RCG",
    kategori: "Torabika & Toracafe",
    satuan_default: "12RCG",
    harga: 25000,
    stok: 50,
    area_cover: "Jakarta Barat",
    nama_tl: "Budi Santoso",
    is_active: "aktif",
    source_row_note: "",
  });
  sheet.addRow({
    sku_lama: "",
    sku_baru: "410882",
    nama_produk: "CONTOH BENG BENG SHARE IT 10PCS",
    kategori: "Snack & Pasta",
    satuan_default: "BOX",
    harga: 18500,
    stok: 100,
    area_cover: "Tangerang",
    nama_tl: "Siti Aminah",
    is_active: "aktif",
    source_row_note: "",
  });

  // Format teks pada SKU agar nol depan / alfanumerik aman & validasi status
  for (let rowNum = 2; rowNum <= 500; rowNum += 1) {
    const row = sheet.getRow(rowNum);
    row.getCell("sku_lama").numFmt = "@";
    row.getCell("sku_baru").numFmt = "@";
    row.getCell("harga").numFmt = "#,##0";
    row.getCell("stok").numFmt = "#,##0";
    row.getCell("is_active").dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"aktif,nonaktif"'],
      showErrorMessage: true,
      errorTitle: "Status tidak valid",
      error: "Pilih 'aktif' atau 'nonaktif'.",
    };

    if (rowNum <= 3) {
      row.getCell("harga").alignment = { horizontal: "right" };
      row.getCell("stok").alignment = { horizontal: "right" };
      row.eachCell((cell) => {
        cell.border = {
          top: { style: "thin", color: { argb: "FFE2E8F0" } },
          left: { style: "thin", color: { argb: "FFE2E8F0" } },
          bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
          right: { style: "thin", color: { argb: "FFE2E8F0" } },
        };
      });
    }
  }

  sheet.views = [{ state: "frozen", ySplit: 1 }];

  // Sheet Petunjuk
  const guide = workbook.addWorksheet("Petunjuk");
  guide.columns = [
    { header: "Kolom", key: "kolom", width: 20 },
    { header: "Wajib", key: "wajib", width: 10 },
    { header: "Keterangan", key: "keterangan", width: 68 },
  ];

  const gHeader = guide.getRow(1);
  gHeader.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  gHeader.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" },
  };
  gHeader.alignment = { vertical: "middle", horizontal: "left" };
  gHeader.height = 24;

  const guideRows = [
    {
      kolom: "sku_lama",
      wajib: "Tidak",
      keterangan: "Kode SKU lama (boleh angka atau alfanumerik, cth: 315517 atau A900010).",
    },
    {
      kolom: "sku_baru",
      wajib: "Ya",
      keterangan:
        "Kode SKU baru produk (maks. 64 karakter). Secara default, SKU yang sudah ada akan dilewati agar tidak ganda.",
    },
    {
      kolom: "nama_produk",
      wajib: "Ya",
      keterangan: "Nama lengkap produk (maks. 200 karakter).",
    },
    {
      kolom: "kategori",
      wajib: "Tidak",
      keterangan: "Kategori produk (cth: Torabika & Toracafe, Energen, Mie & Bubur).",
    },
    {
      kolom: "satuan_default",
      wajib: "Tidak",
      keterangan: "Satuan kemasan default (cth: 12RCG, BOX, POUCH).",
    },
    {
      kolom: "harga",
      wajib: "Tidak",
      keterangan: "Harga satuan dalam Rupiah tanpa simbol (angka >= 0). Kosong = 0.",
    },
    {
      kolom: "stok",
      wajib: "Tidak",
      keterangan: "Jumlah stok awal (bilangan bulat >= 0). Kosong = 0.",
    },
    {
      kolom: "area_cover",
      wajib: "Tidak",
      keterangan: "Area distribusi / cover produk (cth: Jakarta Barat).",
    },
    {
      kolom: "nama_tl",
      wajib: "Tidak",
      keterangan: "Nama Team Leader penanggung jawab produk.",
    },
    {
      kolom: "is_active",
      wajib: "Tidak",
      keterangan: "Isi 'aktif' atau 'nonaktif'. Jika dikosongkan, otomatis 'aktif'.",
    },
    {
      kolom: "source_row_note",
      wajib: "Tidak",
      keterangan: "Catatan opsional / penanda review duplikat.",
    },
    {
      kolom: "Catatan",
      wajib: "-",
      keterangan:
        "Hapus atau ganti 2 baris contoh di sheet 'Produk'. Maksimal 500 produk per sekali import (ukuran file maks. 2 MB). Foto produk diunggah setelah import melalui tombol Edit.",
    },
  ];

  for (const r of guideRows) {
    guide.addRow(r);
  }

  guide.eachRow((row) => {
    row.eachCell((cell) => {
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();

  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="template-import-produk.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
