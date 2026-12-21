import { SalesLimitManager } from "@/components/admin/sales-limit-manager";
import { requireAdmin } from "@/lib/auth";
import {
  isMissingSalesLimitsTableError,
  type SalesLimitRow,
} from "@/lib/sales-limits";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function AdminSalesLimitsPage() {
  await requireAdmin();

  let initialRows: SalesLimitRow[] = [];
  let initialSchemaMissing = false;
  let initialError: string | null = null;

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
      initialError = profileErr.message;
    } else if (authErr) {
      initialError = authErr.message;
    } else {
      initialSchemaMissing = isMissingSalesLimitsTableError(limitsErr);
      if (limitsErr && !initialSchemaMissing) {
        initialError = limitsErr.message;
      }

      const emailMap = new Map<string, string>();
      for (const u of authUsersData.users) {
        if (u.email) emailMap.set(u.id, u.email);
      }

      const limitMap = new Map<
        string,
        { limit_amount: number; notes: string | null; updated_at: string }
      >();
      if (!initialSchemaMissing && limits) {
        for (const l of limits) {
          limitMap.set(l.sales_user_id, {
            limit_amount: Number(l.limit_amount ?? 0),
            notes: l.notes ?? null,
            updated_at: l.updated_at,
          });
        }
      }

      initialRows = (profiles ?? []).map((p) => {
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
    }
  } catch (err) {
    initialError =
      err instanceof Error ? err.message : "Gagal memuat mapping limit sales.";
  }

  return (
    <div className="space-y-4">
      {initialError && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal memuat data limit penjualan sales: {initialError}
        </div>
      )}
      <SalesLimitManager
        initialRows={initialRows}
        initialSchemaMissing={initialSchemaMissing}
      />
    </div>
  );
}
