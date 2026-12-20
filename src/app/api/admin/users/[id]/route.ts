import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { updateUserSchema } from "@/lib/validators";

const idParamSchema = z.string().uuid("ID akun tidak valid");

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
    return NextResponse.json({ error: "ID akun tidak valid." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Payload JSON tidak valid." }, { status: 400 });
  }

  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Perubahan tidak valid." },
      { status: 400 }
    );
  }

  // Cegah Admin menonaktifkan atau mencabut role admin dari dirinya sendiri secara tidak sengaja
  if (
    parsedId.data === auth.ctx.userId &&
    (parsed.data.is_active === false || parsed.data.role === "user")
  ) {
    return NextResponse.json(
      { error: "Tidak dapat menonaktifkan atau menurunkan role akun Anda sendiri." },
      { status: 400 }
    );
  }

  try {
    const adminClient = createAdminClient();
    const [{ data: beforeProfile, error: beforeErr }, { data: beforeAuth }] =
      await Promise.all([
        adminClient
          .from("profiles")
          .select("id, full_name, role, is_active, created_at, updated_at")
          .eq("id", parsedId.data)
          .maybeSingle(),
        adminClient.auth.admin.getUserById(parsedId.data),
      ]);

    if (beforeErr || !beforeProfile) {
      return NextResponse.json({ error: "Profil akun tidak ditemukan." }, { status: 404 });
    }

    const beforeEmail = beforeAuth?.user?.email ?? null;
    const nextEmail =
      parsed.data.email !== undefined ? parsed.data.email.trim().toLowerCase() : undefined;
    const emailChanged =
      nextEmail !== undefined &&
      nextEmail !== (beforeEmail ?? "").trim().toLowerCase();

    // Update email / metadata / password di Supabase Auth lebih dulu agar jika email duplikat
    // profil tidak terlanjur berubah separuh.
    const authPatch: {
      email?: string;
      email_confirm?: boolean;
      password?: string;
      user_metadata?: { full_name: string };
    } = {};
    if (emailChanged && nextEmail) {
      authPatch.email = nextEmail;
      authPatch.email_confirm = true;
    }
    if (parsed.data.new_password) {
      authPatch.password = parsed.data.new_password;
    }
    if (parsed.data.full_name !== undefined) {
      authPatch.user_metadata = { full_name: parsed.data.full_name };
    }

    let updatedEmail = beforeEmail;
    if (Object.keys(authPatch).length > 0) {
      const { data: authUpdated, error: authErr } =
        await adminClient.auth.admin.updateUserById(parsedId.data, authPatch);
      if (authErr) {
        return NextResponse.json(
          { error: `Gagal memperbarui data login: ${authErr.message}` },
          { status: 400 }
        );
      }
      updatedEmail = authUpdated.user?.email ?? updatedEmail;
    }

    const profilePatch: {
      full_name?: string;
      role?: "user" | "admin";
      is_active?: boolean;
      updated_at: string;
    } = {
      // Pastikan updated_at ikut berubah walaupun yang diubah hanya email / password di Auth
      updated_at: new Date().toISOString(),
    };
    if (parsed.data.full_name !== undefined) profilePatch.full_name = parsed.data.full_name;
    if (parsed.data.role !== undefined) profilePatch.role = parsed.data.role;
    if (parsed.data.is_active !== undefined) profilePatch.is_active = parsed.data.is_active;

    const { data: updatedProfile, error: updateErr } = await adminClient
      .from("profiles")
      .update(profilePatch)
      .eq("id", parsedId.data)
      .select("id, full_name, role, is_active, created_at, updated_at")
      .single();

    if (updateErr || !updatedProfile) {
      return NextResponse.json(
        { error: updateErr?.message ?? "Gagal memperbarui profil." },
        { status: 500 }
      );
    }

    await adminClient.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: parsed.data.new_password ? "UPDATE_USER_PASSWORD" : "UPDATE_USER",
      entity_type: "profiles",
      entity_id: parsedId.data,
      before_data: {
        ...beforeProfile,
        email: beforeEmail,
      },
      after_data: {
        ...updatedProfile,
        email: updatedEmail,
        password_reset: Boolean(parsed.data.new_password),
      },
    });

    return NextResponse.json({
      user: {
        ...updatedProfile,
        email: updatedEmail,
      },
    });
  } catch (err) {
    console.error("Update user error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal memperbarui akun." },
      { status: 500 }
    );
  }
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
    return NextResponse.json({ error: "ID akun tidak valid." }, { status: 400 });
  }

  if (parsedId.data === auth.ctx.userId) {
    return NextResponse.json(
      { error: "Anda tidak dapat menghapus akun Anda sendiri." },
      { status: 400 }
    );
  }

  try {
    const adminClient = createAdminClient();
    const [{ data: beforeProfile }, { data: beforeAuth }, { count: trxCount }] =
      await Promise.all([
        adminClient
          .from("profiles")
          .select("id, full_name, role, is_active, created_at, updated_at")
          .eq("id", parsedId.data)
          .maybeSingle(),
        adminClient.auth.admin.getUserById(parsedId.data),
        adminClient
          .from("transactions")
          .select("id", { count: "exact", head: true })
          .eq("sales_user_id", parsedId.data),
      ]);

    if (!beforeProfile && !beforeAuth?.user) {
      return NextResponse.json({ error: "Akun tidak ditemukan." }, { status: 404 });
    }

    if ((trxCount ?? 0) > 0) {
      return NextResponse.json(
        {
          error: `Akun "${beforeProfile?.full_name ?? "ini"}" sudah memiliki ${trxCount} riwayat transaksi sehingga tidak dapat dihapus permanen. Gunakan tombol Nonaktifkan sebagai gantinya.`,
        },
        { status: 409 }
      );
    }

    const { error: deleteErr } = await adminClient.auth.admin.deleteUser(parsedId.data);
    if (deleteErr) {
      return NextResponse.json(
        { error: `Gagal menghapus akun: ${deleteErr.message}` },
        { status: 500 }
      );
    }

    await adminClient.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: "DELETE_USER",
      entity_type: "profiles",
      entity_id: parsedId.data,
      before_data: {
        ...(beforeProfile ?? { id: parsedId.data }),
        email: beforeAuth?.user?.email ?? null,
      },
      after_data: null,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Delete user error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Gagal menghapus akun." },
      { status: 500 }
    );
  }
}
