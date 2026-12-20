import { NextResponse } from "next/server";
import { getApiAdmin } from "@/lib/auth";
import { deleteMediaObjects } from "@/lib/storage";
import { createClient } from "@/lib/supabase/server";
import { bulkDeleteProductsSchema } from "@/lib/validators";
import type { Product } from "@/types/database";

const CHUNK_SIZE = 100;

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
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
    return NextResponse.json(
      { error: "Payload JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = bulkDeleteProductsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Daftar ID produk tidak valid." },
      { status: 400 }
    );
  }

  const uniqueIds = Array.from(new Set(parsed.data.ids));
  const supabase = await createClient();

  try {
    // 1. Ambil data produk yang ditargetkan (untuk audit log & pembersihan foto)
    const targetProducts: Product[] = [];
    for (const chunk of chunkArray(uniqueIds, CHUNK_SIZE)) {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .in("id", chunk);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      if (data) targetProducts.push(...data);
    }

    if (targetProducts.length === 0) {
      return NextResponse.json(
        { error: "Produk yang dipilih tidak ditemukan." },
        { status: 404 }
      );
    }

    // 2. Cek produk mana saja yang sudah pernah dipakai di transaction_items
    const referencedIds = new Set<string>();
    const targetIds = targetProducts.map((p) => p.id);
    for (const chunk of chunkArray(targetIds, CHUNK_SIZE)) {
      const { data: refs, error: refError } = await supabase
        .from("transaction_items")
        .select("product_id")
        .in("product_id", chunk);

      if (refError) {
        return NextResponse.json({ error: refError.message }, { status: 500 });
      }
      if (refs) {
        for (const r of refs) referencedIds.add(r.product_id);
      }
    }

    const blocked: Array<{ id: string; sku_baru: string; nama_produk: string }> = [];
    const deletable: Product[] = [];
    for (const product of targetProducts) {
      if (referencedIds.has(product.id)) {
        blocked.push({
          id: product.id,
          sku_baru: product.sku_baru,
          nama_produk: product.nama_produk,
        });
      } else {
        deletable.push(product);
      }
    }

    // 3. Hapus produk yang aman dihapus (dengan fallback per baris bila terjadi race FK 23503)
    const deletedRows: Product[] = [];
    const deletableById = new Map(deletable.map((p) => [p.id, p]));

    for (const chunk of chunkArray(deletable, CHUNK_SIZE)) {
      const chunkIds = chunk.map((p) => p.id);
      const { data: deleted, error: delError } = await supabase
        .from("products")
        .delete()
        .in("id", chunkIds)
        .select("*");

      if (!delError) {
        if (deleted) deletedRows.push(...deleted);
        continue;
      }

      if (delError.code !== "23503") {
        return NextResponse.json({ error: delError.message }, { status: 500 });
      }

      for (const product of chunk) {
        const { data: singleDeleted, error: singleError } = await supabase
          .from("products")
          .delete()
          .eq("id", product.id)
          .select("*")
          .maybeSingle();

        if (singleError) {
          if (singleError.code === "23503") {
            const p = deletableById.get(product.id) ?? product;
            blocked.push({
              id: p.id,
              sku_baru: p.sku_baru,
              nama_produk: p.nama_produk,
            });
            continue;
          }
          return NextResponse.json(
            { error: singleError.message },
            { status: 500 }
          );
        }

        if (singleDeleted) {
          deletedRows.push(singleDeleted);
        }
      }
    }

    // 4. Catat audit log untuk produk yang berhasil dihapus
    if (deletedRows.length > 0) {
      const auditEntries = deletedRows.map((row) => ({
        actor_id: auth.ctx.userId,
        action: "DELETE_PRODUCT",
        entity_type: "products",
        entity_id: row.id,
        before_data: row,
        after_data: null,
      }));
      for (const chunk of chunkArray(auditEntries, CHUNK_SIZE)) {
        const { error: auditError } = await supabase
          .from("audit_logs")
          .insert(chunk);
        if (auditError) {
          console.error("Bulk delete audit log error:", auditError);
        }
      }
    }

    // 5. Hapus foto terkait dari Supabase Storage (non-blocking)
    let storageCleanupFailed = false;
    const imageKeys = deletedRows
      .map((row) => row.image_key)
      .filter((key): key is string => Boolean(key));

    if (imageKeys.length > 0) {
      try {
        await deleteMediaObjects(imageKeys);
      } catch (storageErr) {
        storageCleanupFailed = true;
        console.error("Bulk delete storage cleanup error:", storageErr);
      }
    }

    return NextResponse.json({
      deletedIds: deletedRows.map((r) => r.id),
      deletedCount: deletedRows.length,
      blocked,
      storageCleanupFailed,
    });
  } catch (err) {
    console.error("Bulk delete products error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menghapus produk terpilih." },
      { status: 500 }
    );
  }
}
