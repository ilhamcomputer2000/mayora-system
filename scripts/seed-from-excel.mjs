/**
 * scripts/seed-from-excel.mjs
 * Opsional: mengimpor produk dari file BUAT APK.xlsx (Sheet1, B13:D83) ke Supabase.
 * Jalankan dengan:
 *   node scripts/seed-from-excel.mjs [path/ke/BUAT APK.xlsx]
 * Membutuhkan NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di environment.
 */

import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";

function inferCategory(name) {
  const upper = name.toUpperCase();
  if (upper.includes("ENERGEN")) return "Energen";
  if (upper.includes("TORABIKA") || upper.includes("TORACAFE") || upper.includes("TORASUSU") || upper.includes("TORA MOKA")) {
    return "Torabika & Toracafe";
  }
  if (upper.includes("TEH SUSU") || upper.includes("CHAMPION") || upper.includes("KOPI TURKISH") || upper.includes("DRINK BENG")) {
    return "Minuman & Kopi";
  }
  if (upper.includes("MIEGELAS") || upper.includes("BUBUR") || upper.includes("BURYAM")) {
    return "Mie & Bubur";
  }
  if (upper.includes("BORI-BORI") || upper.includes("WOW ")) return "Snack & Pasta";
  if (upper.includes("TUJUH KURMA")) return "Tujuh Kurma";
  if (upper.includes("KILAU") || upper.startsWith("GG ")) return "Kebersihan Rumah";
  if (upper.includes("PAKET")) return "Paket Promo";
  return null;
}

function cellToString(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object" && "text" in value) return String(value.text).trim();
  if (typeof value === "object" && "result" in value) return String(value.result ?? "").trim();
  return String(value).trim();
}

async function main() {
  const excelPath = path.resolve(process.argv[2] ?? "BUAT APK.xlsx");
  if (!fs.existsSync(excelPath)) {
    console.error(`File tidak ditemukan: ${excelPath}`);
    process.exit(1);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Set NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY terlebih dahulu.");
    process.exit(1);
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(excelPath);
  const sheet = workbook.getWorksheet("Sheet1") ?? workbook.worksheets[0];
  if (!sheet) {
    console.error("Worksheet tidak ditemukan.");
    process.exit(1);
  }

  const rawRows = [];
  for (let rowNum = 13; rowNum <= 83; rowNum += 1) {
    const row = sheet.getRow(rowNum);
    const skuLama = cellToString(row.getCell("B").value) || null;
    const skuBaru = cellToString(row.getCell("C").value);
    const namaProduk = cellToString(row.getCell("D").value);
    if (!skuBaru && !namaProduk) continue;
    rawRows.push({ rowNum, sku_lama: skuLama, sku_baru: skuBaru, nama_produk: namaProduk });
  }

  const countBySku = new Map();
  for (const row of rawRows) {
    countBySku.set(row.sku_baru, (countBySku.get(row.sku_baru) ?? 0) + 1);
  }

  const seenExact = new Set();
  const payload = rawRows.map((row) => {
    const isDuplicateSku = (countBySku.get(row.sku_baru) ?? 0) > 1;
    const exactKey = `${row.sku_baru}::${row.nama_produk.toUpperCase()}`;
    const isExactRepeat = seenExact.has(exactKey);
    seenExact.add(exactKey);

    return {
      sku_lama: row.sku_lama,
      sku_baru: row.sku_baru,
      nama_produk: row.nama_produk,
      kategori: inferCategory(row.nama_produk),
      satuan_default: null,
      is_active: !isExactRepeat,
      source_row_note: isDuplicateSku ? "DUPLICATE_IN_SOURCE_EXCEL" : null,
    };
  });

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { count } = await supabase.from("products").select("id", { count: "exact", head: true });
  if ((count ?? 0) > 0) {
    console.log(`Tabel products sudah berisi ${count} baris. Impor dibatalkan agar tidak duplikat.`);
    return;
  }

  const { error } = await supabase.from("products").insert(payload);
  if (error) {
    console.error("Gagal mengimpor produk:", error.message);
    process.exit(1);
  }

  console.log(`Berhasil mengimpor ${payload.length} baris produk dari ${excelPath}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
