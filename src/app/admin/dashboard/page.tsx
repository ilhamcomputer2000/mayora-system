import { OverviewDashboard } from "@/components/admin/overview-dashboard";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { TransactionWithItems } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  await requireAdmin();
  const supabase = await createClient();

  const [trxRes, prodRes, profRes, auditRes] = await Promise.all([
    supabase
      .from("transactions")
      .select(
        "id, type, sales_user_id, sales_name_snapshot, trx_date, notes, attachment_key, created_at, updated_at, transaction_items(id, transaction_id, product_id, sku_lama_snapshot, sku_baru_snapshot, nama_produk_snapshot, qty)"
      )
      .order("trx_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("products")
      .select("id, sku_baru, is_active, image_key, image_url, source_row_note"),
    supabase
      .from("profiles")
      .select("id, full_name, role, is_active"),
    supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const products = prodRes.data ?? [];
  const skuCount = new Map<string, number>();
  for (const p of products) {
    const key = p.sku_baru.trim().toLowerCase();
    skuCount.set(key, (skuCount.get(key) ?? 0) + 1);
  }

  let activeProducts = 0;
  let withPhotoCount = 0;
  let duplicateFlagCount = 0;
  for (const p of products) {
    if (p.is_active) activeProducts += 1;
    if (p.image_key || p.image_url) withPhotoCount += 1;
    if (
      Boolean(p.source_row_note) ||
      (skuCount.get(p.sku_baru.trim().toLowerCase()) ?? 0) > 1
    ) {
      duplicateFlagCount += 1;
    }
  }

  return (
    <div className="space-y-4">
      {trxRes.error && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal memuat ringkasan transaksi: {trxRes.error.message}
        </div>
      )}
      <OverviewDashboard
        initialTransactions={(trxRes.data ?? []) as TransactionWithItems[]}
        initialProductSummary={{
          totalProducts: products.length,
          activeProducts,
          withPhotoCount,
          duplicateFlagCount,
        }}
        initialProfiles={profRes.data ?? []}
        initialAuditLogs={auditRes.data ?? []}
      />
    </div>
  );
}
