import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { bulkDeleteUsersSchema } from "@/lib/validators";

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

  const parsed = bulkDeleteUsersSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Daftar ID akun tidak valid." },
      { status: 400 }
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids)).filter(
    (id) => id !== auth.ctx.userId
  );
  if (uniqueIds.length === 0) {
    return NextResponse.json(
      { error: "Tidak ada akun lain yang dapat dihapus." },
      { status: 400 }
    );
  }

  const adminClient = createAdminClient();
  const { data: profiles, error: profErr } = await adminClient
    .from("profiles")
    .select("id, full_name, role, is_active, created_at, updated_at")
    .in("id", uniqueIds);

  if (profErr) {
    return NextResponse.json({ error: profErr.message }, { status: 500 });
  }

  const profileMap = new Map((profiles ?? []).map((p) => [p.id, p]));

  // Cek akun mana yang sudah memiliki riwayat transaksi
  const { data: trxRefs, error: trxErr } = await adminClient
    .from("transactions")
    .select("sales_user_id")
    .in("sales_user_id", uniqueIds);

  if (trxErr) {
    return NextResponse.json({ error: trxErr.message }, { status: 500 });
  }

  const referencedIds = new Set((trxRefs ?? []).map((r) => r.sales_user_id));

  const deletedIds: string[] = [];
  const blocked: Array<{ id: string; full_name: string; reason: string }> = [];
  const failed: Array<{ id: string; full_name: string; message: string }> = [];

  for (const id of uniqueIds) {
    const profile = profileMap.get(id);
    const displayName = profile?.full_name ?? id.slice(0, 8);

    if (referencedIds.has(id)) {
      blocked.push({
        id,
        full_name: displayName,
        reason: "Sudah memiliki riwayat transaksi",
      });
      continue;
    }

    const { error: deleteErr } = await adminClient.auth.admin.deleteUser(id);
    if (deleteErr) {
      failed.push({
        id,
        full_name: displayName,
        message: deleteErr.message,
      });
      continue;
    }

    deletedIds.push(id);
    await adminClient.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: "DELETE_USER",
      entity_type: "profiles",
      entity_id: id,
      before_data: profile ?? { id },
      after_data: null,
    });
  }

  return NextResponse.json({
    deletedIds,
    deletedCount: deletedIds.length,
    blocked,
    failed,
  });
}
