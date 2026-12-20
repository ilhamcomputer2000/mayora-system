import { NextResponse } from "next/server";
import { getApiAuth } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

function isMissingTableError(err: { code?: string; message?: string } | null) {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  const msg = (err.message ?? "").toLowerCase();
  return msg.includes("user_presence") && (msg.includes("does not exist") || msg.includes("not found"));
}

export async function POST() {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const admin = createAdminClient();
    const nowIso = new Date().toISOString();
    const { error } = await admin.from("user_presence").upsert(
      {
        user_id: auth.ctx.userId,
        last_seen_at: nowIso,
      },
      { onConflict: "user_id" }
    );

    if (error) {
      if (isMissingTableError(error)) {
        return NextResponse.json({ ok: true, skipped: true });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, last_seen_at: nowIso });
  } catch (err) {
    console.error("POST /api/chat/presence error:", err);
    return NextResponse.json(
      { error: "Gagal memperbarui status kehadiran." },
      { status: 500 }
    );
  }
}
