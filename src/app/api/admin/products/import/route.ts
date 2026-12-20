import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { productFormSchema } from "@/lib/validators";

const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_IMPORT_ROWS = 500;
const INSERT_CHUNK_SIZE = 100;

export interface ImportProductRowResult {
  row: number;
  sku_baru: string;
  nama_produk: string;
  status: "created" | "skipped" | "failed";
  message: string;
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim();
    }
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("").trim();
    }
    if ("result" in value) {
      return String(value.result ?? "").trim();
    }
  }
  return String(value).trim();
}

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, "") // hilangkan (Rp), (WIB), dll.
    .replace(/[^\w\s/]+/g, "")
    .replace(/[\s/]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseNumericValue(
  rawValue: ExcelJS.CellValue,
  { integerOnly }: { integerOnly: boolean }
): { ok: true; value: number } | { ok: false; error: string } {
  if (rawValue === null || rawValue === undefined) {
    return { ok: true, value: 0 };
  }
  if (typeof rawValue === "number") {
    if (!Number.isFinite(rawValue)) return { ok: false, error: "Angka tidak valid." };
    if (integerOnly && !Number.isInteger(rawValue)) {
      return { ok: false, error: "Harus berupa bilangan bulat." };
    }
    return { ok: true, value: rawValue };
  }

  const str = cellToString(rawValue);
  if (!str) return { ok: true, value: 0 };

  // Bersihkan simbol mata uang & spasi
  let cleaned = str.replace(/rp\.?/gi, "").replace(/\s+/g, "");
  // Format ribuan Indonesia: 25.000 atau 1.250.000 (titik sebagai pemisah ribuan)
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/,/g, "");
  } else {
    cleaned = cleaned.replace(",", ".");
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { ok: false, error: `Format angka tidak valid: "${str}"` };
  }
  if (integerOnly && !Number.isInteger(num)) {
    return { ok: false, error: `Harus bilangan bulat: "${str}"` };
  }
  return { ok: true, value: num };
}

function parseActiveStatus(raw: string): { ok: true; value: boolean } | { ok: false } {
  const v = raw.trim().toLowerCase();
  if (!v || ["aktif", "active", "true", "1", "ya", "yes"].includes(v)) {
    return { ok: true, value: true };
  }
  if (["nonaktif", "inactive", "false", "0", "tidak", "no"].includes(v)) {
    return { ok: true, value: false };
  }
  return { ok: false };
}

function findColumn(headerMap: Map<string, number>, aliases: string[]): number | undefined {
  for (const alias of aliases) {
    const col = headerMap.get(alias);
    if (col !== undefined) return col;
  }
  return undefined;
}

export async function POST(request: Request) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Form upload tidak valid." },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Pilih file Excel (.xlsx) terlebih dahulu." },
      { status: 400 }
    );
  }

  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    return NextResponse.json(
      { error: "Format file harus .xlsx (sesuai template Excel)." },
      { status: 400 }
    );
  }

  if (file.size === 0 || file.size > MAX_IMPORT_FILE_BYTES) {
    return NextResponse.json(
      { error: "Ukuran file Excel maksimal 2 MB dan tidak boleh kosong." },
      { status: 400 }
    );
  }

  const skipDuplicatesRaw = String(formData.get("skipDuplicates") ?? "true");
  const skipDuplicates = skipDuplicatesRaw !== "false";

  const workbook = new ExcelJS.Workbook();
  try {
    const arrayBuffer = await file.arrayBuffer();
    await workbook.xlsx.load(arrayBuffer);
  } catch {
    return NextResponse.json(
      { error: "Gagal membaca file Excel. Pastikan file tidak rusak." },
      { status: 400 }
    );
  }

  const sheet =
    workbook.getWorksheet("Produk") ??
    workbook.getWorksheet("Master Produk") ??
    workbook.worksheets[0];

  if (!sheet) {
    return NextResponse.json(
      { error: "Worksheet tidak ditemukan dalam file Excel." },
      { status: 400 }
    );
  }

  const headerMap = new Map<string, number>();
  const headerRow = sheet.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const norm = normalizeHeader(cellToString(cell.value));
    if (norm && !headerMap.has(norm)) {
      headerMap.set(norm, colNumber);
    }
  });

  const skuLamaCol = findColumn(headerMap, ["sku_lama"]);
  const skuBaruCol = findColumn(headerMap, ["sku_baru", "sku", "kode_barang", "kode"]);
  const namaCol = findColumn(headerMap, ["nama_produk", "nama_barang", "nama"]);
  const kategoriCol = findColumn(headerMap, ["kategori", "category"]);
  const satuanCol = findColumn(headerMap, ["satuan_default", "satuan", "uom"]);
  const hargaCol = findColumn(headerMap, ["harga", "price"]);
  const stokCol = findColumn(headerMap, ["stok", "stock", "qty"]);
  const areaCol = findColumn(headerMap, ["area_cover", "area"]);
  const tlCol = findColumn(headerMap, ["nama_tl", "tl"]);
  const activeCol = findColumn(headerMap, ["is_active", "status", "aktif"]);
  const noteCol = findColumn(headerMap, [
    "source_row_note",
    "catatan_review_duplikat",
    "catatan",
    "note",
  ]);

  if (!skuBaruCol || !namaCol) {
    return NextResponse.json(
      {
        error:
          "Header Excel tidak sesuai template. Kolom wajib: sku_baru dan nama_produk.",
      },
      { status: 400 }
    );
  }

  const supabase = await createClient();

  // Ambil daftar SKU yang sudah ada di DB untuk deteksi duplikat
  const existingSkus = new Set<string>();
  if (skipDuplicates) {
    const { data: existingRows, error: fetchErr } = await supabase
      .from("products")
      .select("sku_baru");
    if (fetchErr) {
      return NextResponse.json({ error: fetchErr.message }, { status: 500 });
    }
    if (existingRows) {
      for (const r of existingRows) {
        existingSkus.add(r.sku_baru.trim().toLowerCase());
      }
    }
  }

  interface ReadyRow {
    row: number;
    payload: {
      sku_lama: string | null;
      sku_baru: string;
      nama_produk: string;
      kategori: string | null;
      satuan_default: string | null;
      harga: number;
      stok: number;
      area_cover: string | null;
      nama_tl: string | null;
      is_active: boolean;
      source_row_note: string | null;
    };
  }

  const readyRows: ReadyRow[] = [];
  const results: ImportProductRowResult[] = [];
  const seenInFile = new Set<string>();
  let totalDataRows = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (let rowNum = 2; rowNum <= sheet.rowCount; rowNum += 1) {
    const row = sheet.getRow(rowNum);
    const skuLama = skuLamaCol ? cellToString(row.getCell(skuLamaCol).value) : "";
    const skuBaru = cellToString(row.getCell(skuBaruCol).value);
    const namaProduk = cellToString(row.getCell(namaCol).value);
    const kategori = kategoriCol ? cellToString(row.getCell(kategoriCol).value) : "";
    const satuanDefault = satuanCol ? cellToString(row.getCell(satuanCol).value) : "";
    const areaCover = areaCol ? cellToString(row.getCell(areaCol).value) : "";
    const namaTl = tlCol ? cellToString(row.getCell(tlCol).value) : "";
    const activeRaw = activeCol ? cellToString(row.getCell(activeCol).value) : "";
    const sourceRowNote = noteCol ? cellToString(row.getCell(noteCol).value) : "";

    // Lewati baris kosong sepenuhnya
    if (
      !skuLama &&
      !skuBaru &&
      !namaProduk &&
      !kategori &&
      !satuanDefault &&
      !areaCover &&
      !namaTl &&
      !sourceRowNote
    ) {
      continue;
    }

    totalDataRows += 1;
    if (totalDataRows > MAX_IMPORT_ROWS) {
      return NextResponse.json(
        {
          error: `Maksimal ${MAX_IMPORT_ROWS} produk per sekali import.`,
        },
        { status: 400 }
      );
    }

    const hargaParsed = hargaCol
      ? parseNumericValue(row.getCell(hargaCol).value, { integerOnly: false })
      : { ok: true as const, value: 0 };

    if (!hargaParsed.ok) {
      failedCount += 1;
      results.push({
        row: rowNum,
        sku_baru: skuBaru || "-",
        nama_produk: namaProduk || "-",
        status: "failed",
        message: `Harga tidak valid: ${hargaParsed.error}`,
      });
      continue;
    }

    const stokParsed = stokCol
      ? parseNumericValue(row.getCell(stokCol).value, { integerOnly: true })
      : { ok: true as const, value: 0 };

    if (!stokParsed.ok) {
      failedCount += 1;
      results.push({
        row: rowNum,
        sku_baru: skuBaru || "-",
        nama_produk: namaProduk || "-",
        status: "failed",
        message: `Stok tidak valid: ${stokParsed.error}`,
      });
      continue;
    }

    const activeParsed = parseActiveStatus(activeRaw);
    if (!activeParsed.ok) {
      failedCount += 1;
      results.push({
        row: rowNum,
        sku_baru: skuBaru || "-",
        nama_produk: namaProduk || "-",
        status: "failed",
        message: `Status "${activeRaw}" tidak valid. Gunakan 'aktif' atau 'nonaktif'.`,
      });
      continue;
    }

    const validated = productFormSchema.safeParse({
      sku_lama: skuLama || null,
      sku_baru: skuBaru,
      nama_produk: namaProduk,
      kategori: kategori || null,
      satuan_default: satuanDefault || null,
      harga: Math.round(hargaParsed.value * 100) / 100,
      stok: stokParsed.value,
      area_cover: areaCover || null,
      nama_tl: namaTl || null,
      is_active: activeParsed.value,
      source_row_note: sourceRowNote || null,
    });

    if (!validated.success) {
      failedCount += 1;
      results.push({
        row: rowNum,
        sku_baru: skuBaru || "-",
        nama_produk: namaProduk || "-",
        status: "failed",
        message: validated.error.issues[0]?.message ?? "Data baris tidak valid.",
      });
      continue;
    }

    const skuKey = validated.data.sku_baru.toLowerCase();
    if (skipDuplicates && existingSkus.has(skuKey)) {
      skippedCount += 1;
      results.push({
        row: rowNum,
        sku_baru: validated.data.sku_baru,
        nama_produk: validated.data.nama_produk,
        status: "skipped",
        message: "SKU baru sudah ada di database (dilewati).",
      });
      continue;
    }

    if (skipDuplicates && seenInFile.has(skuKey)) {
      skippedCount += 1;
      results.push({
        row: rowNum,
        sku_baru: validated.data.sku_baru,
        nama_produk: validated.data.nama_produk,
        status: "skipped",
        message: "SKU baru ganda di dalam file Excel (dilewati).",
      });
      continue;
    }

    seenInFile.add(skuKey);
    readyRows.push({
      row: rowNum,
      payload: {
        sku_lama: validated.data.sku_lama ?? null,
        sku_baru: validated.data.sku_baru,
        nama_produk: validated.data.nama_produk,
        kategori: validated.data.kategori ?? null,
        satuan_default: validated.data.satuan_default ?? null,
        harga: validated.data.harga,
        stok: validated.data.stok,
        area_cover: validated.data.area_cover ?? null,
        nama_tl: validated.data.nama_tl ?? null,
        is_active: validated.data.is_active,
        source_row_note: validated.data.source_row_note ?? null,
      },
    });
  }

  if (totalDataRows === 0) {
    return NextResponse.json(
      { error: "Tidak ada baris data produk yang dapat diimpor." },
      { status: 400 }
    );
  }

  let createdCount = 0;
  for (let i = 0; i < readyRows.length; i += INSERT_CHUNK_SIZE) {
    const chunk = readyRows.slice(i, i + INSERT_CHUNK_SIZE);
    const { error: insertErr } = await supabase
      .from("products")
      .insert(chunk.map((item) => item.payload));

    if (!insertErr) {
      for (const item of chunk) {
        createdCount += 1;
        results.push({
          row: item.row,
          sku_baru: item.payload.sku_baru,
          nama_produk: item.payload.nama_produk,
          status: "created",
          message: item.payload.is_active
            ? "Berhasil ditambahkan (Aktif)."
            : "Berhasil ditambahkan (Nonaktif).",
        });
      }
      continue;
    }

    // Fallback per baris agar error pada 1 baris tidak menggagalkan baris lain
    for (const item of chunk) {
      const { error: singleErr } = await supabase
        .from("products")
        .insert(item.payload);
      if (singleErr) {
        failedCount += 1;
        results.push({
          row: item.row,
          sku_baru: item.payload.sku_baru,
          nama_produk: item.payload.nama_produk,
          status: "failed",
          message: singleErr.message,
        });
      } else {
        createdCount += 1;
        results.push({
          row: item.row,
          sku_baru: item.payload.sku_baru,
          nama_produk: item.payload.nama_produk,
          status: "created",
          message: item.payload.is_active
            ? "Berhasil ditambahkan (Aktif)."
            : "Berhasil ditambahkan (Nonaktif).",
        });
      }
    }
  }

  results.sort((a, b) => a.row - b.row);

  if (createdCount > 0) {
    const { error: auditErr } = await supabase.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: "IMPORT_PRODUCTS",
      entity_type: "products",
      entity_id: auth.ctx.userId,
      before_data: null,
      after_data: {
        file_name: file.name,
        total_rows: totalDataRows,
        created: createdCount,
        skipped: skippedCount,
        failed: failedCount,
        skip_duplicates: skipDuplicates,
      },
    });
    if (auditErr) {
      console.error("Import products audit log error:", auditErr);
    }
  }

  return NextResponse.json({
    summary: {
      total: totalDataRows,
      created: createdCount,
      skipped: skippedCount,
      failed: failedCount,
    },
    results,
  });
}
