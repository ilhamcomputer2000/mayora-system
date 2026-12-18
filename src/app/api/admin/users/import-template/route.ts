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

  const sheet = workbook.addWorksheet("Akun");
  sheet.columns = [
    { header: "full_name", key: "full_name", width: 28 },
    { header: "email", key: "email", width: 32 },
    { header: "password", key: "password", width: 22 },
    { header: "role", key: "role", width: 14 },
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

  // Contoh baris (ganti atau hapus sebelum import)
  sheet.addRow({
    full_name: "Budi Santoso",
    email: "budi.sales@perusahaan.local",
    password: "Password123!",
    role: "user",
  });
  sheet.addRow({
    full_name: "Siti Aminah",
    email: "siti.sales@perusahaan.local",
    password: "Password123!",
    role: "user",
  });

  // Format teks pada kolom password & dropdown validasi role untuk baris 2–200
  for (let rowNum = 2; rowNum <= 200; rowNum += 1) {
    const row = sheet.getRow(rowNum);
    row.getCell("password").numFmt = "@";
    row.getCell("role").dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"user,admin"'],
      showErrorMessage: true,
      errorTitle: "Role tidak valid",
      error: "Pilih 'user' (Sales) atau 'admin'.",
    };
    if (rowNum <= 3) {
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
    { header: "Kolom", key: "kolom", width: 18 },
    { header: "Wajib", key: "wajib", width: 10 },
    { header: "Keterangan", key: "keterangan", width: 64 },
  ];
  const gHeader = guide.getRow(1);
  gHeader.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  gHeader.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F172A" },
  };
  gHeader.height = 24;

  guide.addRow({
    kolom: "full_name",
    wajib: "Ya",
    keterangan: "Nama lengkap Sales atau Admin (minimal 2 karakter, maks. 120).",
  });
  guide.addRow({
    kolom: "email",
    wajib: "Ya",
    keterangan: "Alamat email unik untuk login. Email yang sudah terdaftar akan dilewati otomatis.",
  });
  guide.addRow({
    kolom: "password",
    wajib: "Ya",
    keterangan: "Password awal minimal 8 karakter (maks. 72 karakter).",
  });
  guide.addRow({
    kolom: "role",
    wajib: "Tidak",
    keterangan: "Isi 'user' (Sales) atau 'admin'. Jika dikosongkan, otomatis diisi 'user'.",
  });
  guide.addRow({
    kolom: "Catatan",
    wajib: "-",
    keterangan: "Hapus atau ganti 2 baris contoh di sheet 'Akun'. Maksimal 100 akun per sekali import.",
  });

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
      "Content-Disposition": 'attachment; filename="template-import-akun.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
