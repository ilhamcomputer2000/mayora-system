import { Info } from "lucide-react";
import { SalesHistoryList } from "@/components/sales/sales-history-list";
import { requireActiveUser } from "@/lib/auth";
import { getRequestFulfillmentMap } from "@/lib/request-status";
import {
  isMissingSalesLimitsTableError,
  type SalesLimitSummary,
} from "@/lib/sales-limits";
import { createClient } from "@/lib/supabase/server";
import type { TransactionWithItems } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function SalesHistoryPage() {
  const auth = await requireActiveUser();
  const supabase = await createClient();

  const [{ data, error }, { data: limitData, error: limitErr }] =
    await Promise.all([
      supabase
        .from("transactions")
        .select(
          "id, type, sales_user_id, sales_name_snapshot, trx_date, notes, attachment_key, created_at, updated_at, transaction_items(id, transaction_id, product_id, sku_lama_snapshot, sku_baru_snapshot, nama_produk_snapshot, qty)"
        )
        .eq("sales_user_id", auth.userId)
        .order("trx_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1000),
      supabase
        .from("sales_limits")
        .select("limit_amount, notes, updated_at")
        .eq("sales_user_id", auth.userId)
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

  const transactions = (data ?? []) as TransactionWithItems[];
  const requestTrxs = transactions.filter((t) => t.type === "permintaan_barang");
  const requestIds = requestTrxs.map((t) => t.id);
  const allProductIds = Array.from(
    new Set(
      transactions.flatMap((t) =>
        (t.transaction_items ?? []).map((item) => item.product_id)
      )
    )
  );

  const [fulfillmentMap, productsRes] = await Promise.all([
    getRequestFulfillmentMap(requestIds),
    allProductIds.length > 0
      ? supabase
          .from("products")
          .select("id, stok, harga")
          .in("id", allProductIds)
      : Promise.resolve({
          data: [] as { id: string; stok: number; harga: number }[],
        }),
  ]);

  const currentStockMap: Record<string, number> = {};
  const productPriceMap: Record<string, number> = {};
  for (const row of productsRes.data ?? []) {
    currentStockMap[row.id] = Number(row.stok ?? 0);
    productPriceMap[row.id] = Number(row.harga ?? 0);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold text-[#0F172A]">Riwayat Saya</h1>
        <p className="flex items-start gap-1.5 text-xs text-[#475569]">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#64748B]" strokeWidth={1.75} />
          <span>
            Data yang sudah dikirim terkunci. Status Permintaan Barang akan otomatis berubah menjadi <strong>Selesai Diperbarui</strong> setelah Admin memperbarui stok.
          </span>
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal memuat riwayat transaksi: {error.message}
        </div>
      )}

      <SalesHistoryList
        transactions={transactions}
        fulfillmentMap={fulfillmentMap}
        currentStockMap={currentStockMap}
        productPriceMap={productPriceMap}
        initialSalesLimit={initialSalesLimit}
      />
    </div>
  );
}
