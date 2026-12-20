import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { deleteMediaObjects, isStorageConfigured } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { bulkDeleteTransactionsSchema } from "@/lib/validators";

export async function POST(request: Request) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = bulkDeleteTransactionsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Daftar ID transaksi tidak valid." },
      { status: 400 }
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids));
  const supabase = await createClient();

  const deletedIds: string[] = [];
  const failed: Array<{ id: string; message: string }> = [];
  const attachmentKeys: string[] = [];

  for (const id of uniqueIds) {
    const { data: attachmentKey, error } = await supabase.rpc(
      "admin_delete_transaction",
      { p_transaction_id: id }
    );

    if (error) {
      failed.push({ id, message: error.message });
      continue;
    }

    deletedIds.push(id);
    if (typeof attachmentKey === "string" && attachmentKey.trim()) {
      attachmentKeys.push(attachmentKey.trim());
    }
  }

  let storageCleanupFailed = false;
  if (attachmentKeys.length > 0 && isStorageConfigured()) {
    try {
      await deleteMediaObjects(attachmentKeys);
    } catch (storageErr) {
      storageCleanupFailed = true;
      console.error(
        "Gagal membersihkan attachment setelah bulk delete transaksi:",
        storageErr
      );
    }
  }

  return NextResponse.json({
    deletedIds,
    deletedCount: deletedIds.length,
    failed,
    storageCleanupFailed,
  });
}
