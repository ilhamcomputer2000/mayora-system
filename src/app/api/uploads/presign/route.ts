import { NextResponse } from "next/server";
import { getApiAuth } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  buildObjectKey,
  createSignedMediaUploadUrl,
  isStorageConfigured,
} from "@/lib/storage";
import { presignRequestSchema } from "@/lib/validators";

const UPLOAD_RATE_LIMIT = 20;
const UPLOAD_RATE_WINDOW_MS = 60 * 1000; // 20 request / menit / user

export async function POST(request: Request) {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const rl = checkRateLimit(
    `upload:${auth.ctx.userId}`,
    UPLOAD_RATE_LIMIT,
    UPLOAD_RATE_WINDOW_MS
  );
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: `Terlalu banyak permintaan unggah foto. Coba lagi dalam ${rl.retryAfterSeconds} detik.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      }
    );
  }

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: "Penyimpanan gambar Supabase Storage belum dikonfigurasi di server." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = presignRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Permintaan upload tidak valid." },
      { status: 400 }
    );
  }

  const { purpose, contentType } = parsed.data;

  // Foto produk hanya boleh diunggah oleh Admin
  if (purpose === "product" && auth.ctx.profile.role !== "admin") {
    return NextResponse.json(
      { error: "Hanya Admin yang dapat mengunggah foto produk." },
      { status: 403 }
    );
  }

  try {
    const objectKey = buildObjectKey(purpose, contentType);
    const { uploadUrl, publicUrl } = await createSignedMediaUploadUrl(objectKey);

    return NextResponse.json({
      uploadUrl,
      objectKey,
      publicUrl,
      contentType,
      expiresIn: 120,
    });
  } catch (err) {
    console.error("Signed upload URL error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal membuat URL unggah. Coba beberapa saat lagi." },
      { status: 500 }
    );
  }
}
