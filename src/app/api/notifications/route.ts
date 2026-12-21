import { NextResponse } from "next/server";
import { getApiAuth } from "@/lib/auth";
import { getRequestFulfillmentMap } from "@/lib/request-status";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

export type NotificationCategory = "transaksi" | "produk" | "akun" | "peringatan";

export interface NotificationItem {
  id: string;
  category: NotificationCategory;
  title: string;
  description: string;
  href: string;
  created_at: string;
  accent: "sales" | "request" | "neutral" | "danger" | "info";
  isPersistent?: boolean;
}

function asRecord(value: Json | null | undefined): Record<string, Json> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, Json>;
}

function pickString(obj: Record<string, Json> | null, key: string): string | null {
  const val = obj?.[key];
  return typeof val === "string" && val.trim() ? val.trim() : null;
}

function formatAuditNotification(
  row: {
    id: string;
    action: string;
    entity_type: string;
    before_data: Json | null;
    after_data: Json | null;
    created_at: string;
    actor_id: string | null;
  },
  actorMap: Map<string, string>
): NotificationItem {
  const actorName = (row.actor_id && actorMap.get(row.actor_id)) || "Admin";
  const before = asRecord(row.before_data);
  const after = asRecord(row.after_data);

  switch (row.action) {
    case "UPDATE_TRX": {
      const trxAfter = asRecord(after?.transaction);
      const salesName = pickString(trxAfter, "sales_name_snapshot") ?? "Sales";
      return {
        id: `audit-${row.id}`,
        category: "transaksi",
        title: "Transaksi Diperbarui",
        description: `${actorName} mengedit laporan milik ${salesName}.`,
        href: "/admin",
        created_at: row.created_at,
        accent: "info",
      };
    }
    case "DELETE_TRX": {
      const trxBefore = asRecord(before?.transaction);
      const salesName = pickString(trxBefore, "sales_name_snapshot") ?? "Sales";
      return {
        id: `audit-${row.id}`,
        category: "transaksi",
        title: "Transaksi Dihapus",
        description: `${actorName} menghapus laporan milik ${salesName}.`,
        href: "/admin",
        created_at: row.created_at,
        accent: "danger",
      };
    }
    case "CREATE_PRODUCT": {
      const name = pickString(after, "nama_produk") ?? "Produk baru";
      const sku = pickString(after, "sku_baru");
      return {
        id: `audit-${row.id}`,
        category: "produk",
        title: "Produk Ditambahkan",
        description: `${actorName} menambahkan ${sku ? `[${sku}] ` : ""}${name}.`,
        href: "/admin/produk",
        created_at: row.created_at,
        accent: "sales",
      };
    }
    case "UPDATE_PRODUCT": {
      const name = pickString(after, "nama_produk") ?? pickString(before, "nama_produk") ?? "Produk";
      const sku = pickString(after, "sku_baru") ?? pickString(before, "sku_baru");
      return {
        id: `audit-${row.id}`,
        category: "produk",
        title: "Produk Diperbarui",
        description: `${actorName} memperbarui ${sku ? `[${sku}] ` : ""}${name}.`,
        href: "/admin/produk",
        created_at: row.created_at,
        accent: "info",
      };
    }
    case "ACTIVATE_PRODUCT":
      return {
        id: `audit-${row.id}`,
        category: "produk",
        title: "Produk Diaktifkan",
        description: `${actorName} mengaktifkan kembali produk di katalog.`,
        href: "/admin/produk",
        created_at: row.created_at,
        accent: "sales",
      };
    case "DEACTIVATE_PRODUCT":
      return {
        id: `audit-${row.id}`,
        category: "produk",
        title: "Produk Dinonaktifkan",
        description: `${actorName} menonaktifkan produk dari daftar input Sales.`,
        href: "/admin/produk",
        created_at: row.created_at,
        accent: "request",
      };
    case "DELETE_PRODUCT": {
      const name = pickString(before, "nama_produk") ?? "Produk";
      const sku = pickString(before, "sku_baru");
      return {
        id: `audit-${row.id}`,
        category: "produk",
        title: "Produk Dihapus",
        description: `${actorName} menghapus ${sku ? `[${sku}] ` : ""}${name}.`,
        href: "/admin/produk",
        created_at: row.created_at,
        accent: "danger",
      };
    }
    case "CREATE_USER": {
      const fullName = pickString(after, "full_name") ?? "Pengguna baru";
      const role = pickString(after, "role") === "admin" ? "Admin" : "Sales";
      return {
        id: `audit-${row.id}`,
        category: "akun",
        title: "Akun Baru Dibuat",
        description: `${actorName} membuat akun ${role}: ${fullName}.`,
        href: "/admin/users",
        created_at: row.created_at,
        accent: "sales",
      };
    }
    case "UPDATE_USER": {
      const fullName =
        pickString(after, "full_name") ?? pickString(before, "full_name") ?? "Akun";
      return {
        id: `audit-${row.id}`,
        category: "akun",
        title: "Data Akun Diperbarui",
        description: `${actorName} memperbarui akun ${fullName}.`,
        href: "/admin/users",
        created_at: row.created_at,
        accent: "info",
      };
    }
    case "UPDATE_USER_PASSWORD": {
      const fullName =
        pickString(after, "full_name") ?? pickString(before, "full_name") ?? "Akun";
      return {
        id: `audit-${row.id}`,
        category: "akun",
        title: "Password Akun Direset",
        description: `${actorName} mereset password untuk ${fullName}.`,
        href: "/admin/users",
        created_at: row.created_at,
        accent: "request",
      };
    }
    case "DELETE_USER": {
      const fullName = pickString(before, "full_name") ?? "Akun";
      return {
        id: `audit-${row.id}`,
        category: "akun",
        title: "Akun Dihapus",
        description: `${actorName} menghapus akun ${fullName}.`,
        href: "/admin/users",
        created_at: row.created_at,
        accent: "danger",
      };
    }
    case "IMPORT_USERS": {
      const createdVal = after?.created;
      const createdNum = typeof createdVal === "number" ? createdVal : 0;
      const fileName = pickString(after, "file_name") ?? "file Excel";
      return {
        id: `audit-${row.id}`,
        category: "akun",
        title: "Import Akun Massal",
        description: `${actorName} mengimpor ${createdNum} akun baru dari ${fileName}.`,
        href: "/admin/users",
        created_at: row.created_at,
        accent: "sales",
      };
    }
    case "UPDATE_SALES_LIMIT": {
      const salesName = pickString(after, "full_name") ?? "Sales";
      const amt = typeof after?.limit_amount === "number" ? after.limit_amount : 0;
      const amtText = new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0,
      }).format(amt);
      return {
        id: `audit-${row.id}`,
        category: "akun",
        title: "Limit Penjualan Diperbarui",
        description: `${actorName} mengatur limit ${salesName} menjadi ${amtText}.`,
        href: "/admin/limit-sales",
        created_at: row.created_at,
        accent: "info",
      };
    }
    case "BULK_UPDATE_SALES_LIMIT": {
      const countVal = typeof after?.updated_count === "number" ? after.updated_count : 0;
      const amt = typeof after?.limit_amount === "number" ? after.limit_amount : 0;
      const amtText = new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0,
      }).format(amt);
      return {
        id: `audit-${row.id}`,
        category: "akun",
        title: "Limit Penjualan Massal Diperbarui",
        description: `${actorName} mengatur limit ${countVal} akun Sales menjadi ${amtText}.`,
        href: "/admin/limit-sales",
        created_at: row.created_at,
        accent: "info",
      };
    }
    case "IMPORT_PRODUCTS": {
      const createdVal = after?.created;
      const createdNum = typeof createdVal === "number" ? createdVal : 0;
      const fileName = pickString(after, "file_name") ?? "file Excel";
      return {
        id: `audit-${row.id}`,
        category: "produk",
        title: "Import Produk Massal",
        description: `${actorName} mengimpor ${createdNum} produk baru dari ${fileName}.`,
        href: "/admin/produk",
        created_at: row.created_at,
        accent: "sales",
      };
    }
    case "FULFILL_REQUEST": {
      const salesName = pickString(after, "sales_name_snapshot") ?? "Sales";
      return {
        id: `audit-${row.id}`,
        category: "transaksi",
        title: "Permintaan Selesai Diperbarui",
        description: `${actorName} menyelesaikan permintaan barang milik ${salesName}.`,
        href: "/admin",
        created_at: row.created_at,
        accent: "sales",
      };
    }
    default:
      return {
        id: `audit-${row.id}`,
        category: "peringatan",
        title: `Aktivitas: ${row.action}`,
        description: `${actorName} melakukan perubahan pada ${row.entity_type}.`,
        href: "/admin",
        created_at: row.created_at,
        accent: "neutral",
      };
  }
}

export async function GET() {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const supabase = await createClient();
  const isAdmin = auth.ctx.profile.role === "admin";
  const items: NotificationItem[] = [];

  if (isAdmin) {
    const [trxRes, auditRes, dupRes, profilesRes] = await Promise.all([
      supabase
        .from("transactions")
        .select(
          "id, type, sales_name_snapshot, trx_date, created_at, updated_at, transaction_items(qty)"
        )
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("audit_logs")
        .select(
          "id, actor_id, action, entity_type, before_data, after_data, created_at"
        )
        .not(
          "action",
          "in",
          "(USER_LOGIN,USER_LOGOUT,USER_LOGOUT_TIMEOUT,SUBMIT_TRX)"
        )
        .order("created_at", { ascending: false })
        .limit(25),
      supabase
        .from("products")
        .select("id", { count: "exact", head: true })
        .not("source_row_note", "is", null),
      supabase.from("profiles").select("id, full_name"),
    ]);

    const actorMap = new Map<string, string>();
    for (const p of profilesRes.data ?? []) {
      actorMap.set(p.id, p.full_name);
    }

    for (const trx of trxRes.data ?? []) {
      const trxItems = Array.isArray(trx.transaction_items)
        ? trx.transaction_items
        : [];
      const skuCount = trxItems.length;
      const totalQty = trxItems.reduce(
        (sum, row) => sum + (typeof row.qty === "number" ? row.qty : 0),
        0
      );
      const isSales = trx.type === "penjualan";
      items.push({
        id: `trx-${trx.id}`,
        category: "transaksi",
        title: isSales
          ? "Laporan Penjualan Masuk"
          : "Permintaan Barang Masuk",
        description: `${trx.sales_name_snapshot} · ${skuCount} SKU · ${totalQty} QTY`,
        href: "/admin",
        created_at: trx.created_at,
        accent: isSales ? "sales" : "request",
      });
    }

    for (const log of auditRes.data ?? []) {
      items.push(formatAuditNotification(log, actorMap));
    }

    items.sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    const dupCount = dupRes.count ?? 0;
    if (dupCount > 0) {
      items.unshift({
        id: "system-duplicate-products",
        category: "peringatan",
        title: "Review Duplikat SKU Produk",
        description: `Terdapat ${dupCount} baris produk bertanda catatan review duplikat di Master Produk.`,
        href: "/admin/produk",
        created_at: new Date().toISOString(),
        accent: "request",
        isPersistent: true,
      });
    }

    return NextResponse.json({
      notifications: items.slice(0, 45),
      duplicateCount: dupCount,
      role: "admin",
    });
  }

  // User (Sales): hanya melihat notifikasi transaksi miliknya sendiri (patuh RLS)
  const { data: ownTrx } = await supabase
    .from("transactions")
    .select(
      "id, type, trx_date, created_at, updated_at, transaction_items(qty)"
    )
    .eq("sales_user_id", auth.ctx.userId)
    .order("updated_at", { ascending: false })
    .limit(25);

  const requestIds = (ownTrx ?? [])
    .filter((t) => t.type === "permintaan_barang")
    .map((t) => t.id);
  const fulfillmentMap = await getRequestFulfillmentMap(requestIds);

  for (const trx of ownTrx ?? []) {
    const trxItems = Array.isArray(trx.transaction_items)
      ? trx.transaction_items
      : [];
    const skuCount = trxItems.length;
    const totalQty = trxItems.reduce(
      (sum, row) => sum + (typeof row.qty === "number" ? row.qty : 0),
      0
    );
    const isSales = trx.type === "penjualan";
    const fulfillment = !isSales ? fulfillmentMap[trx.id] : undefined;
    const isFulfilled = fulfillment?.status === "selesai";
    const createdMs = new Date(trx.created_at).getTime();
    const updatedMs = new Date(trx.updated_at).getTime();
    const wasUpdated = updatedMs - createdMs > 5000;

    if (!isSales && isFulfilled) {
      items.push({
        id: `trx-${trx.id}-fulfilled`,
        category: "transaksi",
        title: "Permintaan Barang Selesai Diperbarui",
        description: `${skuCount} SKU · ${totalQty} QTY · Stok sudah diperbarui Admin.`,
        href: "/riwayat",
        created_at: fulfillment?.fulfilled_at ?? trx.updated_at,
        accent: "sales",
      });
      continue;
    }

    items.push({
      id: `trx-${trx.id}-${wasUpdated ? "upd" : "new"}`,
      category: "transaksi",
      title: wasUpdated
        ? `${isSales ? "Penjualan" : "Permintaan"} Diperbarui Admin`
        : `${isSales ? "Penjualan" : "Permintaan Barang"} Terkirim`,
      description: `${skuCount} SKU · Total ${totalQty} QTY · Tanggal ${trx.trx_date}`,
      href: "/riwayat",
      created_at: wasUpdated ? trx.updated_at : trx.created_at,
      accent: wasUpdated ? "info" : isSales ? "sales" : "request",
    });
  }

  items.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  return NextResponse.json({
    notifications: items,
    duplicateCount: 0,
    role: "user",
  });
}
