import { formatDateID } from "@/lib/date";
import { formatNumber, formatRupiah } from "@/lib/utils";
import type { TransactionType } from "@/types/database";

export interface WhatsAppReportItem {
  sku_baru: string;
  sku_lama?: string | null;
  nama_produk: string;
  qty: number;
  harga?: number;
}

export interface WhatsAppReportPayload {
  type: TransactionType;
  salesName: string;
  trxDate: string;
  submittedTimeLabel?: string;
  items: WhatsAppReportItem[];
  notes?: string | null;
  hasAttachment?: boolean;
}

export function buildWhatsAppReportMessage(payload: WhatsAppReportPayload): string {
  const title =
    payload.type === "penjualan" ? "LAPORAN PENJUALAN" : "PERMINTAAN BARANG";

  const totalSku = payload.items.length;
  const totalQty = payload.items.reduce((sum, item) => sum + item.qty, 0);
  const totalNominal = payload.items.reduce(
    (sum, item) => sum + (Number(item.harga ?? 0) > 0 ? Number(item.harga) * item.qty : 0),
    0
  );

  const lines: string[] = [
    `*${title}*`,
    `Nama Sales: ${payload.salesName}`,
    `Tanggal: ${formatDateID(payload.trxDate)}${
      payload.submittedTimeLabel ? ` (${payload.submittedTimeLabel})` : ""
    }`,
    "",
    "*Daftar Barang:*",
  ];

  payload.items.forEach((item, idx) => {
    const skuPart = item.sku_lama
      ? `${item.sku_baru} / ${item.sku_lama}`
      : item.sku_baru;
    const pricePart =
      Number(item.harga ?? 0) > 0
        ? ` (${formatRupiah(Number(item.harga) * item.qty)})`
        : "";
    lines.push(
      `${idx + 1}. [${skuPart}] ${item.nama_produk} — *${formatNumber(item.qty)} QTY*${pricePart}`
    );
  });

  lines.push("");
  lines.push(`Total SKU: *${formatNumber(totalSku)}*`);
  lines.push(`Total QTY: *${formatNumber(totalQty)}*`);
  if (totalNominal > 0) {
    lines.push(`Estimasi Nilai: *${formatRupiah(totalNominal)}*`);
  }

  const trimmedNotes = payload.notes?.trim();
  if (trimmedNotes) {
    lines.push(`Catatan: ${trimmedNotes}`);
  }
  if (payload.hasAttachment) {
    lines.push("Foto Bukti: Terlampir di aplikasi");
  }

  return lines.join("\n");
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
