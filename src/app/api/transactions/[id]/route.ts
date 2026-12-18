import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiAdmin } from "@/lib/auth";
import { deleteMediaObject, isStorageConfigured } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { adminUpdateTransactionSchema } from "@/lib/validators";

const idParamSchema = z.string().uuid("ID transaksi tidak valid");

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  const parsedId = idParamSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "ID transaksi tidak valid." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = adminUpdateTransactionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data transaksi tidak valid." },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_transaction", {
    p_transaction_id: parsedId.data,
    p_type: parsed.data.type,
    p_trx_date: parsed.data.trx_date,
    p_notes: parsed.data.notes ?? null,
    p_items: parsed.data.items,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { id } = await context.params;
  const parsedId = idParamSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "ID transaksi tidak valid." }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: attachmentKey, error } = await supabase.rpc("admin_delete_transaction", {
    p_transaction_id: parsedId.data,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (attachmentKey && isStorageConfigured()) {
    try {
      await deleteMediaObject(attachmentKey);
    } catch (storageErr) {
      // Transaksi sudah terhapus; catat error pembersihan file tanpa menggagalkan respons
      console.error("Gagal menghapus attachment setelah hapus transaksi:", storageErr);
    }
  }

  return NextResponse.json({ ok: true });
}
