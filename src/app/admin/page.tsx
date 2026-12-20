import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { requireAdmin } from "@/lib/auth";
import { getRequestFulfillmentMap } from "@/lib/request-status";
import { createClient } from "@/lib/supabase/server";
import type { TransactionWithItems } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  await requireAdmin();
  const supabase = await createClient();

  const [{ data: transactions, error: trxErr }, { data: products }] =
    await Promise.all([
      supabase
        .from("transactions")
        .select(
          "id, type, sales_user_id, sales_name_snapshot, trx_date, notes, attachment_key, created_at, updated_at, transaction_items(id, transaction_id, product_id, sku_lama_snapshot, sku_baru_snapshot, nama_produk_snapshot, qty)"
        )
        .order("trx_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(300),
      supabase
        .from("products")
        .select("id, sku_baru, sku_lama, nama_produk, harga, image_key, image_url")
        .order("nama_produk", { ascending: true }),
    ]);

  const txRows = (transactions ?? []) as TransactionWithItems[];
  const requestIds = txRows
    .filter((t) => t.type === "permintaan_barang")
    .map((t) => t.id);
  const initialFulfillmentMap = await getRequestFulfillmentMap(requestIds);

  return (
    <div className="space-y-4">
      {trxErr && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal memuat transaksi: {trxErr.message}
        </div>
      )}
      <AdminDashboard
        initialTransactions={txRows}
        initialFulfillmentMap={initialFulfillmentMap}
        products={products ?? []}
      />
    </div>
  );
}
