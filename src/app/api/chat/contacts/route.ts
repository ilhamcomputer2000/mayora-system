import { NextResponse } from "next/server";
import { getApiAuth } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ChatContact } from "@/types/database";

export const dynamic = "force-dynamic";

function pickLatestIso(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  const aMs = new Date(a).getTime();
  const bMs = new Date(b).getTime();
  if (Number.isNaN(aMs)) return b;
  if (Number.isNaN(bMs)) return a;
  return bMs > aMs ? b : a;
}

export async function GET() {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const admin = createAdminClient();
    const [profilesRes, presenceRes, messagesRes, auditRes] = await Promise.all([
      admin
        .from("profiles")
        .select("id, full_name, role")
        .eq("is_active", true)
        .order("role", { ascending: true })
        .order("full_name", { ascending: true }),
      admin.from("user_presence").select("user_id, last_seen_at"),
      admin
        .from("chat_messages")
        .select("sender_id, created_at")
        .order("created_at", { ascending: false })
        .limit(500),
      admin
        .from("audit_logs")
        .select("actor_id, created_at")
        .in("action", ["USER_LOGIN", "USER_LOGOUT", "USER_LOGOUT_TIMEOUT", "SUBMIT_TRX"])
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

    if (profilesRes.error) {
      return NextResponse.json({ error: profilesRes.error.message }, { status: 500 });
    }

    const lastSeenMap = new Map<string, string>();

    if (!presenceRes.error && presenceRes.data) {
      for (const row of presenceRes.data) {
        if (row.user_id && row.last_seen_at) {
          const latest = pickLatestIso(lastSeenMap.get(row.user_id), row.last_seen_at);
          if (latest) lastSeenMap.set(row.user_id, latest);
        }
      }
    }

    // Fallback otomatis untuk akun yang belum punya catatan di user_presence
    if (!messagesRes.error && messagesRes.data) {
      for (const row of messagesRes.data) {
        if (row.sender_id && row.created_at) {
          const latest = pickLatestIso(lastSeenMap.get(row.sender_id), row.created_at);
          if (latest) lastSeenMap.set(row.sender_id, latest);
        }
      }
    }

    if (!auditRes.error && auditRes.data) {
      for (const row of auditRes.data) {
        if (row.actor_id && row.created_at) {
          const latest = pickLatestIso(lastSeenMap.get(row.actor_id), row.created_at);
          if (latest) lastSeenMap.set(row.actor_id, latest);
        }
      }
    }

    const contacts: ChatContact[] = (profilesRes.data ?? [])
      .filter((row) => row.id !== auth.ctx.userId)
      .map((row) => ({
        id: row.id,
        full_name: row.full_name,
        role: row.role,
        last_seen_at: lastSeenMap.get(row.id) ?? null,
      }));

    return NextResponse.json({ contacts });
  } catch (err) {
    console.error("GET /api/chat/contacts error:", err);
    return NextResponse.json(
      { error: "Gagal memuat daftar kontak." },
      { status: 500 }
    );
  }
}
