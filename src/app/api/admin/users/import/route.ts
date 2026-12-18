import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserSchema } from "@/lib/validators";

const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_IMPORT_ROWS = 100;

export interface ImportAccountRowResult {
  row: number;
  full_name: string;
  email: string;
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
  return value.trim().toLowerCase().replace(/\s+/g, "_");
}

function normalizeRole(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned || cleaned === "sales") return "user";
  return cleaned;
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

  const lowerName = file.name.toLowerCase();
  if (!lowerName.endsWith(".xlsx")) {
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

  const sheet = workbook.getWorksheet("Akun") ?? workbook.worksheets[0];
  if (!sheet) {
    return NextResponse.json(
      { error: "Worksheet tidak ditemukan dalam file Excel." },
      { status: 400 }
    );
  }

  // Petakan indeks kolom dari baris header (baris 1)
  const headerMap = new Map<string, number>();
  const headerRow = sheet.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    headerMap.set(normalizeHeader(cellToString(cell.value)), colNumber);
  });

  const nameCol = headerMap.get("full_name") ?? headerMap.get("nama_lengkap") ?? headerMap.get("nama");
  const emailCol = headerMap.get("email");
  const passwordCol = headerMap.get("password");
  const roleCol = headerMap.get("role");

  if (!nameCol || !emailCol || !passwordCol) {
    return NextResponse.json(
      {
        error:
          "Header Excel tidak sesuai template. Kolom wajib: full_name, email, password (dan opsional: role).",
      },
      { status: 400 }
    );
  }

  interface ParsedCandidate {
    row: number;
    full_name: string;
    email: string;
    password: string;
    role: string;
  }

  const candidates: ParsedCandidate[] = [];
  for (let rowNum = 2; rowNum <= sheet.rowCount; rowNum += 1) {
    const row = sheet.getRow(rowNum);
    const fullName = cellToString(row.getCell(nameCol).value);
    const email = cellToString(row.getCell(emailCol).value).toLowerCase();
    const password = cellToString(row.getCell(passwordCol).value);
    const role = roleCol ? normalizeRole(cellToString(row.getCell(roleCol).value)) : "user";

    // Lewati baris kosong
    if (!fullName && !email && !password) continue;
    candidates.push({ row: rowNum, full_name: fullName, email, password, role });
  }

  if (candidates.length === 0) {
    return NextResponse.json(
      { error: "Tidak ada baris data akun yang dapat diimpor." },
      { status: 400 }
    );
  }

  if (candidates.length > MAX_IMPORT_ROWS) {
    return NextResponse.json(
      {
        error: `Maksimal ${MAX_IMPORT_ROWS} akun per sekali import (ditemukan ${candidates.length} baris).`,
      },
      { status: 400 }
    );
  }

  const adminClient = createAdminClient();
  const existingEmails = new Set<string>();
  let listPage = 1;
  while (listPage <= 10) {
    const { data: usersBatch, error: listErr } =
      await adminClient.auth.admin.listUsers({ page: listPage, perPage: 200 });
    if (listErr) break;
    for (const u of usersBatch.users) {
      if (u.email) existingEmails.add(u.email.trim().toLowerCase());
    }
    if (usersBatch.users.length < 200) break;
    listPage += 1;
  }

  const seenInFile = new Set<string>();
  const results: ImportAccountRowResult[] = [];
  let createdCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const item of candidates) {
    const parsed = createUserSchema.safeParse({
      full_name: item.full_name,
      email: item.email,
      password: item.password,
      role: item.role,
    });

    if (!parsed.success) {
      failedCount += 1;
      results.push({
        row: item.row,
        full_name: item.full_name || "-",
        email: item.email || "-",
        status: "failed",
        message: parsed.error.issues[0]?.message ?? "Data baris tidak valid.",
      });
      continue;
    }

    const emailKey = parsed.data.email.toLowerCase();
    if (existingEmails.has(emailKey)) {
      skippedCount += 1;
      results.push({
        row: item.row,
        full_name: parsed.data.full_name,
        email: parsed.data.email,
        status: "skipped",
        message: "Email sudah terdaftar (dilewati).",
      });
      continue;
    }

    if (seenInFile.has(emailKey)) {
      skippedCount += 1;
      results.push({
        row: item.row,
        full_name: parsed.data.full_name,
        email: parsed.data.email,
        status: "skipped",
        message: "Email ganda di dalam file Excel (dilewati).",
      });
      continue;
    }
    seenInFile.add(emailKey);

    try {
      const { data: created, error: createErr } =
        await adminClient.auth.admin.createUser({
          email: parsed.data.email,
          password: parsed.data.password,
          email_confirm: true,
          user_metadata: { full_name: parsed.data.full_name },
        });

      if (createErr || !created.user) {
        failedCount += 1;
        results.push({
          row: item.row,
          full_name: parsed.data.full_name,
          email: parsed.data.email,
          status: "failed",
          message: createErr?.message ?? "Gagal membuat akun.",
        });
        continue;
      }

      const { error: upsertErr } = await adminClient.from("profiles").upsert({
        id: created.user.id,
        full_name: parsed.data.full_name,
        role: parsed.data.role,
        is_active: true,
      });

      if (upsertErr) {
        failedCount += 1;
        results.push({
          row: item.row,
          full_name: parsed.data.full_name,
          email: parsed.data.email,
          status: "failed",
          message: `Auth dibuat tapi profil gagal disimpan: ${upsertErr.message}`,
        });
        continue;
      }

      existingEmails.add(emailKey);
      createdCount += 1;
      results.push({
        row: item.row,
        full_name: parsed.data.full_name,
        email: parsed.data.email,
        status: "created",
        message: `Berhasil (${parsed.data.role === "admin" ? "Admin" : "Sales"})`,
      });
    } catch (err) {
      failedCount += 1;
      results.push({
        row: item.row,
        full_name: parsed.data.full_name,
        email: parsed.data.email,
        status: "failed",
        message: err instanceof Error ? err.message : "Gagal memproses baris.",
      });
    }
  }

  if (createdCount > 0) {
    await adminClient.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: "IMPORT_USERS",
      entity_type: "profiles",
      entity_id: auth.ctx.userId,
      before_data: null,
      after_data: {
        file_name: file.name,
        total_rows: candidates.length,
        created: createdCount,
        skipped: skippedCount,
        failed: failedCount,
      },
    });
  }

  return NextResponse.json({
    summary: {
      total: candidates.length,
      created: createdCount,
      skipped: skippedCount,
      failed: failedCount,
    },
    results,
  });
}
