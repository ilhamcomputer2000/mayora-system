import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { deleteMediaObject, isStorageConfigured } from "@/lib/storage";
import { deleteObjectSchema } from "@/lib/validators";

export async function DELETE(request: Request) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: "Penyimpanan gambar Supabase Storage belum dikonfigurasi." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = deleteObjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Object key tidak valid." },
      { status: 400 }
    );
  }

  try {
    await deleteMediaObject(parsed.data.objectKey);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Delete storage object error:", err);
    return NextResponse.json(
      { error: "Gagal menghapus file dari Supabase Storage." },
      { status: 500 }
    );
  }
}
