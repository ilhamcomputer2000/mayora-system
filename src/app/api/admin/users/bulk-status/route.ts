import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { bulkUpdateUserStatusSchema } from "@/lib/validators";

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

  const parsed = bulkUpdateUserStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data tidak valid." },
      { status: 400 }
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids)).filter(
    (id) => id !== auth.ctx.userId
  );

  if (uniqueIds.length === 0) {
    return NextResponse.json(
      { error: "Tidak dapat mengubah status akun Anda sendiri." },
      { status: 400 }
    );
  }

  const targetStatus = parsed.data.is_active;
  const adminClient = createAdminClient();

  const { data: beforeProfiles, error: fetchErr } = await adminClient
    .from("profiles")
    .select("id, full_name, role, is_active, created_at, updated_at")
    .in("id", uniqueIds);

  if (fetchErr) {
    return NextResponse.json({ error: fetchErr.message }, { status: 500 });
  }

  const toUpdate = (beforeProfiles ?? []).filter(
    (p) => p.is_active !== targetStatus
  );

  if (toUpdate.length === 0) {
    return NextResponse.json({ updatedCount: 0, skippedCount: uniqueIds.length });
  }

  const nowIso = new Date().toISOString();
  const updateIds = toUpdate.map((p) => p.id);

  const { error: updErr } = await adminClient
    .from("profiles")
    .update({ is_active: targetStatus, updated_at: nowIso })
    .in("id", updateIds);

  if (updErr) {
    return NextResponse.json({ error: updErr.message }, { status: 500 });
  }

  const auditEntries = toUpdate.map((before) => ({
    actor_id: auth.ctx.userId,
    action: "UPDATE_USER",
    entity_type: "profiles",
    entity_id: before.id,
    before_data: before,
    after_data: {
      ...before,
      is_active: targetStatus,
      updated_at: nowIso,
    },
  }));

  const { error: auditErr } = await adminClient
    .from("audit_logs")
    .insert(auditEntries);
  if (auditErr) {
    console.error("Bulk user status audit log error:", auditErr);
  }

  return NextResponse.json({
    updatedIds: updateIds,
    updatedCount: updateIds.length,
    is_active: targetStatus,
  });
}
