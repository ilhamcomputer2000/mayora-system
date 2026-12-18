import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserSchema } from "@/lib/validators";

export async function GET() {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const adminClient = createAdminClient();
    const [{ data: profiles, error: profileErr }, { data: authUsersData, error: authErr }] =
      await Promise.all([
        adminClient
          .from("profiles")
          .select("id, full_name, role, is_active, created_at, updated_at")
          .order("created_at", { ascending: false }),
        adminClient.auth.admin.listUsers({ perPage: 200 }),
      ]);

    if (profileErr) {
      return NextResponse.json({ error: profileErr.message }, { status: 500 });
    }
    if (authErr) {
      return NextResponse.json({ error: authErr.message }, { status: 500 });
    }

    const emailMap = new Map<string, string>();
    for (const u of authUsersData.users) {
      if (u.email) emailMap.set(u.id, u.email);
    }

    const rows = (profiles ?? []).map((p) => ({
      ...p,
      email: emailMap.get(p.id) ?? null,
    }));

    return NextResponse.json({ users: rows });
  } catch (err) {
    console.error("List users error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memuat daftar akun." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data akun tidak valid." },
      { status: 400 }
    );
  }

  try {
    const adminClient = createAdminClient();
    const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
      email: parsed.data.email,
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { full_name: parsed.data.full_name },
    });

    if (createErr || !created.user) {
      return NextResponse.json(
        { error: createErr?.message ?? "Gagal membuat akun user." },
        { status: 400 }
      );
    }

    const { data: savedProfile, error: upsertErr } = await adminClient
      .from("profiles")
      .upsert({
        id: created.user.id,
        full_name: parsed.data.full_name,
        role: parsed.data.role,
        is_active: true,
      })
      .select("id, full_name, role, is_active, created_at, updated_at")
      .single();

    if (upsertErr || !savedProfile) {
      return NextResponse.json(
        {
          error: `Akun dibuat tetapi gagal menyimpan profil: ${upsertErr?.message ?? "Unknown error"}`,
        },
        { status: 500 }
      );
    }

    await adminClient.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: "CREATE_USER",
      entity_type: "profiles",
      entity_id: created.user.id,
      before_data: null,
      after_data: {
        email: parsed.data.email,
        full_name: parsed.data.full_name,
        role: parsed.data.role,
        is_active: true,
      },
    });

    return NextResponse.json(
      {
        user: {
          ...savedProfile,
          email: created.user.email ?? parsed.data.email,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Create user error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal membuat akun." },
      { status: 500 }
    );
  }
}
