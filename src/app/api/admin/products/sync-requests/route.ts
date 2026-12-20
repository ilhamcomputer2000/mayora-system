import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { syncStockRequestsSchema } from "@/lib/validators";

/**
 * Ketika Admin memperbarui stok produk di Master Produk (dari 0 -> >0 atau bertambah),
 * otomatis tandai Permintaan Barang yang seluruh itemnya kini memiliki stok > 0
 * sebagai "Selesai Diperbarui".
 */
export async function POST(request: Request) {
  const auth = await getApiAdmin();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = syncStockRequestsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data tidak valid." },
      { status: 400 }
    );
  }

  const { productId, previousStock, newStock } = parsed.data;
  if (newStock <= 0 || newStock <= previousStock) {
    return NextResponse.json({ autoCompletedCount: 0, pendingCount: 0 });
  }

  const supabase = await createClient();

  // Cari transaksi permintaan_barang yang memuat produk ini
  const { data: itemRefs, error: refErr } = await supabase
    .from("transaction_items")
    .select("transaction_id")
    .eq("product_id", productId);

  if (refErr || !itemRefs || itemRefs.length === 0) {
    return NextResponse.json({ autoCompletedCount: 0, pendingCount: 0 });
  }

  const candidateTrxIds = Array.from(new Set(itemRefs.map((r) => r.transaction_id)));

  const { data: reqTrxs, error: trxErr } = await supabase
    .from("transactions")
    .select(
      "id, sales_name_snapshot, trx_date, created_at, transaction_items(product_id, sku_baru_snapshot, qty)"
    )
    .eq("type", "permintaan_barang")
    .in("id", candidateTrxIds);

  if (trxErr || !reqTrxs || reqTrxs.length === 0) {
    return NextResponse.json({ autoCompletedCount: 0, pendingCount: 0 });
  }

  // Ambil yang sudah pernah ditandai selesai
  const { data: existingLogs } = await supabase
    .from("audit_logs")
    .select("entity_id")
    .eq("action", "FULFILL_REQUEST")
    .eq("entity_type", "transactions")
    .in("entity_id", reqTrxs.map((t) => t.id));

  const fulfilledSet = new Set((existingLogs ?? []).map((l) => l.entity_id));
  const pendingTrxs = reqTrxs.filter((t) => !fulfilledSet.has(t.id));

  if (pendingTrxs.length === 0) {
    return NextResponse.json({ autoCompletedCount: 0, pendingCount: 0 });
  }

  // Ambil stok terkini untuk semua produk dalam transaksi pending terkait
  const allProductIds = Array.from(
    new Set(
      pendingTrxs.flatMap((t) =>
        (t.transaction_items ?? []).map((item) => item.product_id)
      )
    )
  );
  const { data: prods } = await supabase
    .from("products")
    .select("id, sku_baru, stok")
    .in("id", allProductIds);

  const stockMap = new Map(
    (prods ?? []).map((p) => [p.id, Number(p.stok ?? 0)])
  );

  const nowIso = new Date().toISOString();
  let autoCompletedCount = 0;

  for (const trx of pendingTrxs) {
    const items = trx.transaction_items ?? [];
    if (items.length === 0) continue;

    // Hanya selesaikan otomatis jika SELURUH item pada permintaan tersebut kini memiliki stok > 0
    const allInStock = items.every((item) => (stockMap.get(item.product_id) ?? 0) > 0);
    if (!allInStock) continue;

    const { error: updErr } = await supabase
      .from("transactions")
      .update({ updated_at: nowIso })
      .eq("id", trx.id);

    if (updErr) continue;

    const { error: auditErr } = await supabase.from("audit_logs").insert({
      actor_id: auth.ctx.userId,
      action: "FULFILL_REQUEST",
      entity_type: "transactions",
      entity_id: trx.id,
      before_data: {
        sales_name_snapshot: trx.sales_name_snapshot,
        trx_date: trx.trx_date,
      },
      after_data: {
        status: "selesai",
        mode: "manual_stock_update",
        note: "Stok barang telah diperbarui oleh Admin melalui Master Produk.",
        fulfilled_by_name: auth.ctx.profile.full_name,
        sales_name_snapshot: trx.sales_name_snapshot,
        trx_date: trx.trx_date,
      },
    });

    if (!auditErr) {
      autoCompletedCount += 1;
    }
  }

  return NextResponse.json({
    autoCompletedCount,
    pendingCount: pendingTrxs.length - autoCompletedCount,
  });
}
