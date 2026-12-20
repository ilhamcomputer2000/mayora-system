import { NextResponse } from "next/server";
import { getApiAuth } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ChatContact } from "@/types/database";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("id, full_name, role")
      .eq("is_active", true)
      .order("role", { ascending: true })
      .order("full_name", { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const contacts: ChatContact[] = (data ?? []).filter(
      (row): row is ChatContact => row.id !== auth.ctx.userId
    );

    return NextResponse.json({ contacts });
  } catch (err) {
    console.error("GET /api/chat/contacts error:", err);
    return NextResponse.json(
      { error: "Gagal memuat daftar kontak." },
      { status: 500 }
    );
  }
}
