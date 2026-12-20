import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fulfillRequestSchema } from "@/lib/validators";

const idParamSchema = z.string().uuid("ID transaksi tidak valid");

export async function POST(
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
    return NextResponse.json(
      { error: "ID transaksi tidak valid." },
      { status: 400 }
    );
  }

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return NextResponse.json(
      { error: "Payload JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = fulfillRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data tidak valid." },
      { status: 400 }
    );
  }

  const trxId = parsedId.data;
  const supabase = await createClient();

  // 1. Ambil transaksi & item-itemnya
  const { data: trx, error: trxErr } = await supabase
    .from("transactions")
    .select(
      "id, type, sales_user_id, sales_name_snapshot, trx_date, created_at, updated_at, transaction_items(id, product_id, sku_baru_snapshot, nama_produk_snapshot, qty)"
    )
    .eq("id", trxId)
    .maybeSingle();

  if (trxErr) {
    return NextResponse.json({ error: trxErr.message }, { status: 500 });
  }
  if (!trx) {
    return NextResponse.json(
      { error: "Transaksi tidak ditemukan." },
      { status: 404 }
    );
  }
  if (trx.type !== "permintaan_barang") {
    return NextResponse.json(
      { error: "Hanya transaksi Permintaan Barang yang dapat diselesaikan." },
      { status: 400 }
    );
  }

  // 2. Cek apakah sudah pernah diselesaikan (idempotent anti double-add stok)
  const { data: existingLog } = await supabase
    .from("audit_logs")
    .select("id, created_at")
    .eq("action", "FULFILL_REQUEST")
    .eq("entity_type", "transactions")
    .eq("entity_id", trxId)
    .limit(1)
    .maybeSingle();

  if (existingLog) {
    return NextResponse.json(
      { error: "Permintaan barang ini sudah selesai diperbarui sebelumnya." },
      { status: 409 }
    );
  }

  const items = Array.isArray(trx.transaction_items) ? trx.transaction_items : [];
  const updatedProducts: Array<{
    product_id: string;
    sku_baru: string;
    old_stock: number;
    added_qty: number;
    new_stock: number;
  }> = [];

  // 3. Jika addStock = true, tambahkan QTY permintaan ke stok produk masing-masing
  if (parsed.data.addStock && items.length > 0) {
    const productIds = Array.from(new Set(items.map((i) => i.product_id)));
    const { data: prodRows, error: prodErr } = await supabase
      .from("products")
      .select("id, sku_baru, stok")
      .in("id", productIds);

    if (prodErr) {
      return NextResponse.json({ error: prodErr.message }, { status: 500 });
    }

    const prodMap = new Map((prodRows ?? []).map((p) => [p.id, p]));
    const qtyByProduct = new Map<string, number>();
    for (const item of items) {
      qtyByProduct.set(
        item.product_id,
        (qtyByProduct.get(item.product_id) ?? 0) + item.qty
      );
    }

    for (const [productId, addedQty] of qtyByProduct.entries()) {
      const prod = prodMap.get(productId);
      if (!prod) continue;
      const oldStock = Number(prod.stok ?? 0);
      const newStock = Math.min(100000000, oldStock + addedQty);

      const { error: updProdErr } = await supabase
        .from("products")
        .update({ stok: newStock })
        .eq("id", productId);

      if (updProdErr) {
        return NextResponse.json(
          { error: `Gagal memperbarui stok ${prod.sku_baru}: ${updProdErr.message}` },
          { status: 500 }
        );
      }

      updatedProducts.push({
        product_id: productId,
        sku_baru: prod.sku_baru,
        old_stock: oldStock,
        added_qty: addedQty,
        new_stock: newStock,
      });
    }
  }

  const nowIso = new Date().toISOString();

  // 4. Sentuh updated_at transaksi agar Realtime /admin & /riwayat langsung segar
  const { error: updTrxErr } = await supabase
    .from("transactions")
    .update({ updated_at: nowIso })
    .eq("id", trxId);

  if (updTrxErr) {
    return NextResponse.json({ error: updTrxErr.message }, { status: 500 });
  }

  const cleanNote = parsed.data.note?.trim() || null;
  const mode = parsed.data.addStock ? "add_stock" : "mark_only";

  // 5. Catat status selesai ke audit_logs (sumber kebenaran status penyelesaian)
  const { error: auditErr } = await supabase.from("audit_logs").insert({
    actor_id: auth.ctx.userId,
    action: "FULFILL_REQUEST",
    entity_type: "transactions",
    entity_id: trxId,
    before_data: {
      sales_name_snapshot: trx.sales_name_snapshot,
      trx_date: trx.trx_date,
    },
    after_data: {
      status: "selesai",
      mode,
      note: cleanNote,
      fulfilled_by_name: auth.ctx.profile.full_name,
      sales_name_snapshot: trx.sales_name_snapshot,
      trx_date: trx.trx_date,
      updated_products: updatedProducts,
    },
  });

  if (auditErr) {
    return NextResponse.json({ error: auditErr.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    fulfillment: {
      status: "selesai" as const,
      fulfilled_at: nowIso,
      fulfilled_by_name: auth.ctx.profile.full_name,
      fulfill_note: cleanNote,
      fulfill_mode: mode,
    },
    updatedProducts,
  });
}
