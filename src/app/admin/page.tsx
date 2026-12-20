import { AdminDashboard } from "@/components/admin/admin-dashboard";
import { requireAdmin } from "@/lib/auth";
import type { RequestFulfillmentInfo } from "@/lib/request-status";
import { createClient } from "@/lib/supabase/server";
import type { Json, TransactionWithItems } from "@/types/database";

export const dynamic = "force-dynamic";

function parseFulfillLogs(
  logs: Array<{ entity_id: string; after_data: Json | null; created_at: string }>
): Record<string, RequestFulfillmentInfo> {
  const result: Record<string, RequestFulfillmentInfo> = {};
  for (const row of logs) {
    if (result[row.entity_id]) continue;
    const after =
      row.after_data &&
      typeof row.after_data === "object" &&
      !Array.isArray(row.after_data)
        ? (row.after_data as Record<string, Json>)
        : null;
    const rawMode = typeof after?.mode === "string" ? after.mode : null;
    const mode: RequestFulfillmentInfo["fulfill_mode"] =
      rawMode === "add_stock" ||
      rawMode === "mark_only" ||
      rawMode === "manual_stock_update"
        ? rawMode
        : null;

    result[row.entity_id] = {
      status: "selesai",
      fulfilled_at: row.created_at,
      fulfilled_by_name:
        typeof after?.fulfilled_by_name === "string" &&
        after.fulfilled_by_name.trim()
          ? after.fulfilled_by_name.trim()
          : null,
      fulfill_note:
        typeof after?.note === "string" && after.note.trim()
          ? after.note.trim()
          : null,
      fulfill_mode: mode,
    };
  }
  return result;
}

export default async function AdminDashboardPage() {
  await requireAdmin();
  const supabase = await createClient();

  const [
    { data: transactions, error: trxErr },
    { data: products },
    { data: fulfillLogs },
  ] = await Promise.all([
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
    supabase
      .from("audit_logs")
      .select("entity_id, after_data, created_at")
      .eq("action", "FULFILL_REQUEST")
      .eq("entity_type", "transactions")
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  const txRows = (transactions ?? []) as TransactionWithItems[];
  const initialFulfillmentMap = parseFulfillLogs(fulfillLogs ?? []);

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
