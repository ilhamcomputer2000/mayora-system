import { NextResponse } from "next/server";
import { getApiAuth } from "@/lib/auth";
import { createSignedMediaViewUrl, isStorageConfigured } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { deleteObjectSchema } from "@/lib/validators";

export async function GET(request: Request) {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: "Supabase Storage belum dikonfigurasi." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const key = searchParams.get("key") ?? "";
  const parsed = deleteObjectSchema.safeParse({ objectKey: key });
  if (!parsed.success) {
    return NextResponse.json({ error: "Object key tidak valid." }, { status: 400 });
  }

  const objectKey = parsed.data.objectKey;

  // Untuk lampiran transaksi, pastikan Sales hanya bisa membuka lampiran miliknya sendiri
  if (objectKey.startsWith("attachments/") && auth.ctx.profile.role !== "admin") {
    const supabase = await createClient();
    const { data: trx } = await supabase
      .from("transactions")
      .select("id")
      .eq("attachment_key", objectKey)
      .eq("sales_user_id", auth.ctx.userId)
      .maybeSingle();

    if (!trx) {
      return NextResponse.json({ error: "Lampiran tidak ditemukan." }, { status: 404 });
    }
  }

  try {
    const url = await createSignedMediaViewUrl(objectKey, 600);
    return NextResponse.redirect(url, { status: 302 });
  } catch (err) {
    console.error("View storage object error:", err);
    return NextResponse.json(
      { error: "Gagal membuka gambar dari Supabase Storage." },
      { status: 500 }
    );
  }
}
