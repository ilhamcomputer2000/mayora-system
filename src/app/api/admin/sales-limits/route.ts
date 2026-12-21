import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiAdmin } from "@/lib/auth";
import {
  isMissingSalesLimitsTableError,
  type SalesLimitRow,
} from "@/lib/sales-limits";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const singleLimitSchema = z.object({
  sales_user_id: z.string().uuid("ID akun Sales tidak valid"),
  limit_amount: z
    .number({ message: "Nominal limit harus berupa angka" })
    .finite("Nominal limit tidak valid")
    .min(0, "Limit tidak boleh negatif")
    .max(1_000_000_000, "Limit maksimal Rp 1.000.000.000"),
  notes: z.string().trim().max(250, "Catatan maksimal 250 karakter").nullable().optional(),
});

const bulkLimitSchema = z.object({
  sales_user_ids: z
    .array(z.string().uuid("ID akun Sales tidak valid"))
    .min(1, "Pilih minimal satu akun Sales")
    .max(200, "Maksimal 200 akun sekali atur"),
  limit_amount: z
    .number({ message: "Nominal limit harus berupa angka" })
    .finite("Nominal limit tidak valid")
    .min(0, "Limit tidak boleh negatif")
    .max(1_000_000_000, "Limit maksimal Rp 1.000.000.000"),
  notes: z.string().trim().max(250, "Catatan maksimal 250 karakter").nullable().optional(),
});

export async function GET() {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  try {
    const adminClient = createAdminClient();
    const [
      { data: profiles, error: profileErr },
      { data: authUsersData, error: authErr },
      { data: limits, error: limitsErr },
    ] = await Promise.all([
      adminClient
        .from("profiles")
        .select("id, full_name, is_active")
        .eq("role", "user")
        .order("full_name", { ascending: true }),
      adminClient.auth.admin.listUsers({ perPage: 200 }),
      adminClient
        .from("sales_limits")
        .select("sales_user_id, limit_amount, notes, updated_at"),
    ]);

    if (profileErr) {
      return NextResponse.json({ error: profileErr.message }, { status: 500 });
    }
    if (authErr) {
      return NextResponse.json({ error: authErr.message }, { status: 500 });
    }

    const schemaMissing = isMissingSalesLimitsTableError(limitsErr);
    if (limitsErr && !schemaMissing) {
      return NextResponse.json({ error: limitsErr.message }, { status: 500 });
    }

    const emailMap = new Map<string, string>();
    for (const u of authUsersData.users) {
      if (u.email) emailMap.set(u.id, u.email);
    }

    const limitMap = new Map<
      string,
      { limit_amount: number; notes: string | null; updated_at: string }
    >();
    if (!schemaMissing && limits) {
      for (const l of limits) {
        limitMap.set(l.sales_user_id, {
          limit_amount: Number(l.limit_amount ?? 0),
          notes: l.notes ?? null,
          updated_at: l.updated_at,
        });
      }
    }

    const rows: SalesLimitRow[] = (profiles ?? []).map((p) => {
      const existing = limitMap.get(p.id);
      return {
        sales_user_id: p.id,
        full_name: p.full_name,
        email: emailMap.get(p.id) ?? null,
        is_active: p.is_active,
        limit_amount: existing?.limit_amount ?? 0,
        notes: existing?.notes ?? null,
        limit_updated_at: existing?.updated_at ?? null,
      };
    });

    return NextResponse.json({ rows, schemaMissing });
  } catch (err) {
    console.error("GET /api/admin/sales-limits error:", err);
    return NextResponse.json(
      { error: "Gagal memuat mapping limit penjualan sales." },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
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

  const parsed = singleLimitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data limit tidak valid." },
      { status: 400 }
    );
  }

  const { sales_user_id, limit_amount } = parsed.data;
  const cleanAmount = Math.round(limit_amount);
  const cleanNotes = parsed.data.notes?.trim() ? parsed.data.notes.trim() : null;

  try {
    const adminClient = createAdminClient();
    const [{ data: profile }, { data: beforeLimit }] = await Promise.all([
      adminClient
        .from("profiles")
        .select("id, full_name, role")
        .eq("id", sales_user_id)
        .maybeSingle(),
      adminClient
        .from("sales_limits")
        .select("sales_user_id, limit_amount, notes, updated_at")
        .eq("sales_user_id", sales_user_id)
        .maybeSingle(),
    ]);

    if (!profile) {
      return NextResponse.json(
        { error: "Akun Sales tidak ditemukan." },
        { status: 404 }
      );
    }

    const nowIso = new Date().toISOString();
    const { data: saved, error: upsertErr } = await adminClient
      .from("sales_limits")
      .upsert(
        {
          sales_user_id,
          limit_amount: cleanAmount,
          notes: cleanNotes,
          updated_by: auth.ctx.userId,
          updated_at: nowIso,
        },
        { onConflict: "sales_user_id" }
      )
      .select("sales_user_id, limit_amount, notes, updated_at")
      .single();

    if (upsertErr) {
      if (isMissingSalesLimitsTableError(upsertErr)) {
        return NextResponse.json(
          {
            error:
              "Tabel sales_limits belum tersedia di Supabase. Jalankan file supabase/migrations/0015_sales_limits.sql di SQL Editor terlebih dahulu.",
          },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    await adminClient.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: "UPDATE_SALES_LIMIT",
      entity_type: "sales_limits",
      entity_id: sales_user_id,
      before_data: beforeLimit
        ? {
            full_name: profile.full_name,
            limit_amount: Number(beforeLimit.limit_amount ?? 0),
            notes: beforeLimit.notes ?? null,
          }
        : null,
      after_data: {
        full_name: profile.full_name,
        limit_amount: cleanAmount,
        notes: cleanNotes,
      },
    });

    return NextResponse.json({
      limit: {
        sales_user_id: saved.sales_user_id,
        limit_amount: Number(saved.limit_amount ?? 0),
        notes: saved.notes ?? null,
        limit_updated_at: saved.updated_at,
      },
    });
  } catch (err) {
    console.error("PUT /api/admin/sales-limits error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan limit penjualan sales." },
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

  const parsed = bulkLimitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data limit massal tidak valid." },
      { status: 400 }
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.sales_user_ids));
  const cleanAmount = Math.round(parsed.data.limit_amount);
  const cleanNotes =
    parsed.data.notes === undefined
      ? undefined
      : parsed.data.notes?.trim()
        ? parsed.data.notes.trim()
        : null;

  try {
    const adminClient = createAdminClient();
    const { data: existingProfiles, error: profileErr } = await adminClient
      .from("profiles")
      .select("id, full_name")
      .in("id", uniqueIds);

    if (profileErr) {
      return NextResponse.json({ error: profileErr.message }, { status: 500 });
    }

    const validIds = (existingProfiles ?? []).map((p) => p.id);
    if (validIds.length === 0) {
      return NextResponse.json(
        { error: "Tidak ada akun Sales valid yang dipilih." },
        { status: 404 }
      );
    }

    const nowIso = new Date().toISOString();
    const payload = validIds.map((id) => ({
      sales_user_id: id,
      limit_amount: cleanAmount,
      ...(cleanNotes !== undefined ? { notes: cleanNotes } : {}),
      updated_by: auth.ctx.userId,
      updated_at: nowIso,
    }));

    const { error: upsertErr } = await adminClient
      .from("sales_limits")
      .upsert(payload, { onConflict: "sales_user_id" });

    if (upsertErr) {
      if (isMissingSalesLimitsTableError(upsertErr)) {
        return NextResponse.json(
          {
            error:
              "Tabel sales_limits belum tersedia di Supabase. Jalankan file supabase/migrations/0015_sales_limits.sql di SQL Editor terlebih dahulu.",
          },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: upsertErr.message }, { status: 500 });
    }

    await adminClient.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: "BULK_UPDATE_SALES_LIMIT",
      entity_type: "sales_limits",
      entity_id: auth.ctx.userId,
      before_data: null,
      after_data: {
        updated_count: validIds.length,
        limit_amount: cleanAmount,
        notes: cleanNotes ?? null,
        sales_names: (existingProfiles ?? []).map((p) => p.full_name).slice(0, 20),
      },
    });

    return NextResponse.json({ ok: true, updatedCount: validIds.length });
  } catch (err) {
    console.error("POST /api/admin/sales-limits error:", err);
    return NextResponse.json(
      { error: "Gagal menyimpan limit massal sales." },
      { status: 500 }
    );
  }
}
