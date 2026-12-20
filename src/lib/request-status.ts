import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/types/database";

export interface RequestFulfillmentInfo {
  status: "menunggu" | "selesai";
  fulfilled_at: string | null;
  fulfilled_by_name: string | null;
  fulfill_note: string | null;
  fulfill_mode: "add_stock" | "mark_only" | "manual_stock_update" | null;
}

function asRecord(value: Json | null | undefined): Record<string, Json> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, Json>;
}

function pickString(
  obj: Record<string, Json> | null,
  key: string
): string | null {
  const val = obj?.[key];
  return typeof val === "string" && val.trim() ? val.trim() : null;
}

/**
 * Mengambil status penyelesaian untuk daftar ID transaksi permintaan barang
 * dari tabel audit_logs (action = 'FULFILL_REQUEST').
 * Hanya dijalankan di server untuk ID transaksi yang sudah lolos autentikasi/RLS.
 */
export async function getRequestFulfillmentMap(
  transactionIds: string[]
): Promise<Record<string, RequestFulfillmentInfo>> {
  const uniqueIds = Array.from(new Set(transactionIds.filter(Boolean)));
  if (uniqueIds.length === 0) return {};

  const adminClient = createAdminClient();
  const result: Record<string, RequestFulfillmentInfo> = {};

  for (let i = 0; i < uniqueIds.length; i += 100) {
    const chunk = uniqueIds.slice(i, i + 100);
    const { data, error } = await adminClient
      .from("audit_logs")
      .select("entity_id, actor_id, after_data, created_at")
      .eq("action", "FULFILL_REQUEST")
      .eq("entity_type", "transactions")
      .in("entity_id", chunk)
      .order("created_at", { ascending: false });

    if (error || !data) continue;

    for (const row of data) {
      // Ambil log terbaru per transaksi
      if (result[row.entity_id]) continue;
      const after = asRecord(row.after_data);
      const rawMode = pickString(after, "mode");
      const mode: RequestFulfillmentInfo["fulfill_mode"] =
        rawMode === "add_stock" ||
        rawMode === "mark_only" ||
        rawMode === "manual_stock_update"
          ? rawMode
          : null;

      result[row.entity_id] = {
        status: "selesai",
        fulfilled_at: row.created_at,
        fulfilled_by_name: pickString(after, "fulfilled_by_name"),
        fulfill_note: pickString(after, "note"),
        fulfill_mode: mode,
      };
    }
  }

  return result;
}
