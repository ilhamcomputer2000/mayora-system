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

export function buildWhatsAppMultiReportMessage(
  reports: WhatsAppReportPayload[]
): string {
  if (reports.length === 0) return "";
  if (reports.length === 1) return buildWhatsAppReportMessage(reports[0]);

  const uniqueSalesNames = Array.from(new Set(reports.map((r) => r.salesName)));
  const uniqueDates = Array.from(new Set(reports.map((r) => r.trxDate))).sort();
  const dateRangeLabel =
    uniqueDates.length === 1
      ? formatDateID(uniqueDates[0])
      : `${formatDateID(uniqueDates[0])} – ${formatDateID(uniqueDates[uniqueDates.length - 1])}`;

  const lines: string[] = [
    `*REKAP LAPORAN (${formatNumber(reports.length)} Transaksi)*`,
    ...(uniqueSalesNames.length === 1
      ? [`Nama Sales: ${uniqueSalesNames[0]}`]
      : []),
    `Tanggal: ${dateRangeLabel}`,
    "",
  ];

  let totalSalesQty = 0;
  let totalSalesNominal = 0;
  let totalRequestQty = 0;
  let totalRequestNominal = 0;
  let grandTotalQty = 0;
  let grandTotalNominal = 0;

  reports.forEach((report, reportIdx) => {
    const typeLabel =
      report.type === "penjualan" ? "PENJUALAN" : "PERMINTAAN BARANG";
    const timePart = report.submittedTimeLabel
      ? ` · ${report.submittedTimeLabel}`
      : "";
    lines.push(
      `*${reportIdx + 1}. ${typeLabel} — ${formatDateID(report.trxDate)}${timePart}*`
    );
    if (uniqueSalesNames.length > 1) {
      lines.push(`Sales: ${report.salesName}`);
    }

    let reportQty = 0;
    let reportNominal = 0;

    report.items.forEach((item, itemIdx) => {
      const skuPart = item.sku_lama
        ? `${item.sku_baru} / ${item.sku_lama}`
        : item.sku_baru;
      const unitPrice = Number(item.harga ?? 0);
      const subtotal = unitPrice > 0 ? unitPrice * item.qty : 0;
      const pricePart = subtotal > 0 ? ` (${formatRupiah(subtotal)})` : "";
      lines.push(
        `  ${itemIdx + 1}. [${skuPart}] ${item.nama_produk} — *${formatNumber(item.qty)} QTY*${pricePart}`
      );
      reportQty += item.qty;
      reportNominal += subtotal;
    });

    grandTotalQty += reportQty;
    grandTotalNominal += reportNominal;
    if (report.type === "penjualan") {
      totalSalesQty += reportQty;
      totalSalesNominal += reportNominal;
    } else {
      totalRequestQty += reportQty;
      totalRequestNominal += reportNominal;
    }

    const subtotalParts = [`Subtotal: ${formatNumber(reportQty)} QTY`];
    if (reportNominal > 0) subtotalParts.push(formatRupiah(reportNominal));
    lines.push(`  _${subtotalParts.join(" · ")}_`);

    const trimmedNotes = report.notes?.trim();
    if (trimmedNotes) {
      lines.push(`  Catatan: ${trimmedNotes}`);
    }
    if (report.hasAttachment) {
      lines.push("  Foto Bukti: Terlampir di aplikasi");
    }
    lines.push("");
  });

  lines.push("*RINGKASAN TOTAL:*");
  if (totalSalesQty > 0 && totalRequestQty > 0) {
    lines.push(
      `Penjualan: *${formatNumber(totalSalesQty)} QTY*${
        totalSalesNominal > 0 ? ` (${formatRupiah(totalSalesNominal)})` : ""
      }`
    );
    lines.push(
      `Permintaan: *${formatNumber(totalRequestQty)} QTY*${
        totalRequestNominal > 0 ? ` (${formatRupiah(totalRequestNominal)})` : ""
      }`
    );
  }
  lines.push(`Total Laporan: *${formatNumber(reports.length)}*`);
  lines.push(`Total QTY: *${formatNumber(grandTotalQty)}*`);
  if (grandTotalNominal > 0) {
    lines.push(`Total Nilai: *${formatRupiah(grandTotalNominal)}*`);
  }

  return lines.join("\n");
}

export const ADMIN_WHATSAPP_NUMBER = (
  process.env.NEXT_PUBLIC_ADMIN_WHATSAPP || "6283109996774"
).replace(/\D/g, "");

export const ADMIN_WHATSAPP_DISPLAY = "+62 831-0999-6774";

export function buildWhatsAppShareUrl(
  message: string,
  phone: string = ADMIN_WHATSAPP_NUMBER
): string {
  const digits = phone.replace(/\D/g, "");
  const base = digits ? `https://wa.me/${digits}` : "https://wa.me/";
  return `${base}?text=${encodeURIComponent(message)}`;
}
