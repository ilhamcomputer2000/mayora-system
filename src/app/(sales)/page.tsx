import { OrderForm } from "@/components/sales/order-form";
import { requireActiveUser } from "@/lib/auth";
import {
  isMissingSalesLimitsTableError,
  type SalesLimitSummary,
} from "@/lib/sales-limits";
import { isStorageConfigured } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SalesInputPage() {
  const auth = await requireActiveUser();
  const supabase = await createClient();

  const [{ data: products, error }, { data: limitData, error: limitErr }] =
    await Promise.all([
      supabase
        .from("products")
        .select("*")
        .eq("is_active", true)
        .order("nama_produk", { ascending: true }),
      supabase
        .from("sales_limits")
        .select("limit_amount, notes, updated_at")
        .eq("sales_user_id", auth.profile.id)
        .maybeSingle(),
    ]);

  const initialSalesLimit: SalesLimitSummary | null =
    !limitErr && !isMissingSalesLimitsTableError(limitErr) && limitData
      ? {
          limit_amount: Number(limitData.limit_amount ?? 0),
          notes: limitData.notes ?? null,
          updated_at: limitData.updated_at ?? null,
        }
      : null;

  let salesOptions: { id: string; full_name: string }[] = [];
  if (auth.profile.role === "admin") {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name")
      .eq("is_active", true)
      .order("full_name", { ascending: true });
    salesOptions = profiles ?? [];
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal memuat katalog produk: {error.message}
        </div>
      )}
      <OrderForm
        profile={auth.profile}
        initialProducts={products ?? []}
        salesOptions={salesOptions}
        storageEnabled={isStorageConfigured()}
        initialSalesLimit={initialSalesLimit}
      />
    </div>
  );
}
