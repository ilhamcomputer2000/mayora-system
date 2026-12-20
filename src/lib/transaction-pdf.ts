"use client";

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import JSZip from "jszip";
import {
  APP_TIMEZONE,
  formatDateID,
  formatDateTimeWIB,
  getTodayWIB,
} from "@/lib/date";
import { formatNumber, formatRupiah } from "@/lib/utils";
import type { RequestFulfillmentInfo } from "@/lib/request-status";
import type { TransactionWithItems } from "@/types/database";

type RGB = [number, number, number];

const COLOR_SALES: RGB = [15, 118, 110]; // #0F766E
const COLOR_REQUEST: RGB = [180, 83, 9]; // #B45309
const COLOR_TEXT: RGB = [15, 23, 42]; // #0F172A
const COLOR_MUTED: RGB = [71, 85, 105]; // #475569
const COLOR_BORDER: RGB = [226, 232, 240]; // #E2E8F0
const COLOR_BG_SUBTLE: RGB = [248, 250, 252]; // #F8FAFC

export function sanitizePdfBaseName(rawName: string): string {
  const cleaned = rawName
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\.+$/g, "")
    .trim();
  return cleaned || "Laporan Sales";
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function wasEdited(
  trx: Pick<TransactionWithItems, "created_at" | "updated_at">
): boolean {
  const createdMs = new Date(trx.created_at).getTime();
  const updatedMs = new Date(trx.updated_at).getTime();
  if (!Number.isFinite(createdMs) || !Number.isFinite(updatedMs)) return false;
  return updatedMs - createdMs > 1000;
}

export function buildTransactionPdfDoc(
  trx: TransactionWithItems,
  priceMap: Map<string, number>,
  fulfillment?: RequestFulfillmentInfo
): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const isSales = trx.type === "penjualan";
  const accent: RGB = isSales ? COLOR_SALES : COLOR_REQUEST;
  const items = trx.transaction_items ?? [];
  const totalQty = items.reduce((sum, i) => sum + i.qty, 0);
  const totalHarga = items.reduce((sum, i) => {
    const unitPrice = priceMap.get(i.product_id) ?? 0;
    return sum + (unitPrice > 0 ? unitPrice * i.qty : 0);
  }, 0);

  // Header strip
  doc.setFillColor(...accent);
  doc.rect(0, 0, pageWidth, 24, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(
    isSales ? "LAPORAN PENJUALAN" : "PERMINTAAN BARANG",
    marginX,
    11.5
  );

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Mayora Field-Ops · Ringkasan Transaksi", marginX, 17.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(formatDateID(trx.trx_date), pageWidth - marginX, 11.5, {
    align: "right",
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.text(
    `Input: ${formatDateTimeWIB(trx.created_at)}`,
    pageWidth - marginX,
    17.5,
    { align: "right" }
  );

  // Metadata box
  let y = 32;
  const metaHeight = isSales ? (wasEdited(trx) ? 26 : 21) : 28;
  doc.setFillColor(...COLOR_BG_SUBTLE);
  doc.setDrawColor(...COLOR_BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentWidth, metaHeight, 1.5, 1.5, "FD");

  const leftColX = marginX + 4;
  const rightColX = marginX + contentWidth / 2 + 4;

  doc.setTextColor(...COLOR_MUTED);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text("Nama Sales", leftColX, y + 6);
  doc.text("Total Item / QTY", rightColX, y + 6);

  doc.setTextColor(...COLOR_TEXT);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(trx.sales_name_snapshot, leftColX, y + 11.5);
  doc.text(
    `${formatNumber(items.length)} SKU · ${formatNumber(totalQty)} QTY`,
    rightColX,
    y + 11.5
  );

  doc.setTextColor(...COLOR_MUTED);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  if (isSales) {
    if (wasEdited(trx)) {
      doc.text(
        `Terakhir Diupdate: ${formatDateTimeWIB(trx.updated_at)}`,
        leftColX,
        y + 18.5
      );
    } else {
      doc.text("Status: Terkirim", leftColX, y + 18);
    }
    doc.setTextColor(...accent);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(
      `Total Harga: ${formatRupiah(totalHarga)}`,
      rightColX,
      y + (wasEdited(trx) ? 18.5 : 18)
    );
  } else {
    const statusText =
      fulfillment?.status === "selesai"
        ? `Status: Selesai Diperbarui${
            fulfillment.fulfilled_at
              ? ` (${formatDateTimeWIB(fulfillment.fulfilled_at)})`
              : ""
          }`
        : "Status: Menunggu Update Admin";
    doc.text(statusText, leftColX, y + 18.5);
    doc.text(
      wasEdited(trx)
        ? `Terakhir Diupdate: ${formatDateTimeWIB(trx.updated_at)}`
        : `ID: ${trx.id.slice(0, 8)}`,
      leftColX,
      y + 23.5
    );
    doc.setTextColor(...accent);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.text(`Total Harga: ${formatRupiah(totalHarga)}`, rightColX, y + 18.5);
  }

  y += metaHeight + 6;

  // Table body
  const bodyRows = items.map((item, idx) => {
    const unitPrice = priceMap.get(item.product_id) ?? 0;
    const subtotal = unitPrice > 0 ? unitPrice * item.qty : 0;
    return [
      String(idx + 1),
      item.sku_lama_snapshot ?? "-",
      item.sku_baru_snapshot,
      item.nama_produk_snapshot,
      unitPrice > 0 ? formatRupiah(unitPrice) : "-",
      formatNumber(item.qty),
      unitPrice > 0 ? formatRupiah(subtotal) : "-",
    ];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 18 },
    head: [["No", "SKU Lama", "SKU Baru", "Nama Produk", "Harga", "QTY", "Subtotal"]],
    body: bodyRows,
    foot: [
      [
        {
          content: "Total",
          colSpan: 5,
          styles: { halign: "right", fontStyle: "bold" },
        },
        {
          content: formatNumber(totalQty),
          styles: { halign: "right", fontStyle: "bold" },
        },
        {
          content: formatRupiah(totalHarga),
          styles: { halign: "right", fontStyle: "bold", textColor: accent },
        },
      ],
    ],
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      textColor: COLOR_TEXT,
      lineColor: COLOR_BORDER,
      lineWidth: 0.25,
      cellPadding: 2.6,
      valign: "middle",
    },
    headStyles: {
      fillColor: COLOR_BG_SUBTLE,
      textColor: COLOR_MUTED,
      fontStyle: "bold",
      halign: "left",
    },
    footStyles: {
      fillColor: COLOR_BG_SUBTLE,
      textColor: COLOR_TEXT,
      fontStyle: "bold",
    },
    columnStyles: {
      0: { halign: "center", cellWidth: 10 },
      1: { cellWidth: 20 },
      2: { cellWidth: 20, fontStyle: "bold" },
      3: { cellWidth: "auto" },
      4: { halign: "right", cellWidth: 26 },
      5: { halign: "right", cellWidth: 16 },
      6: { halign: "right", cellWidth: 28 },
    },
  });

  const lastTable = (doc as unknown as { lastAutoTable?: { finalY: number } })
    .lastAutoTable;
  let afterTableY = (lastTable?.finalY ?? y + 20) + 6;

  // Catatan
  const noteLines: string[] = [];
  if (trx.notes?.trim()) {
    noteLines.push(`Catatan Sales: ${trx.notes.trim()}`);
  }
  if (!isSales && fulfillment?.fulfill_note?.trim()) {
    noteLines.push(`Catatan Admin: ${fulfillment.fulfill_note.trim()}`);
  }
  if (trx.attachment_key) {
    noteLines.push("Foto Bukti: Terlampir di aplikasi");
  }

  if (noteLines.length > 0) {
    if (afterTableY > pageHeight - 30) {
      doc.addPage();
      afterTableY = 18;
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...COLOR_MUTED);
    const wrapped = noteLines.flatMap((line) =>
      doc.splitTextToSize(line, contentWidth - 8) as string[]
    );
    const boxHeight = wrapped.length * 4.5 + 6;
    doc.setFillColor(...COLOR_BG_SUBTLE);
    doc.setDrawColor(...COLOR_BORDER);
    doc.roundedRect(marginX, afterTableY, contentWidth, boxHeight, 1.5, 1.5, "FD");
    doc.text(wrapped, marginX + 4, afterTableY + 5.5);
  }

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  const printedAt = formatDateTimeWIB(new Date().toISOString());
  for (let p = 1; p <= pageCount; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR_MUTED);
    doc.text(`Dicetak: ${printedAt}`, marginX, pageHeight - 8);
    doc.text(`Halaman ${p} / ${pageCount}`, pageWidth - marginX, pageHeight - 8, {
      align: "right",
    });
  }

  return doc;
}

export function formatDateWithDayID(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: APP_TIMEZONE,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(dt);
}

export function buildTransactionPdfBaseName(
  trx: Pick<TransactionWithItems, "sales_name_snapshot" | "type" | "trx_date">
): string {
  const namePart = sanitizePdfBaseName(trx.sales_name_snapshot);
  const typePart = trx.type === "penjualan" ? "Penjualan" : "Permintaan";
  const datePart = sanitizePdfBaseName(formatDateWithDayID(trx.trx_date));
  return `${namePart} - ${typePart} - ${datePart}`;
}

export function buildTransactionPdfFileName(
  trx: Pick<TransactionWithItems, "sales_name_snapshot" | "type" | "trx_date">
): string {
  return `${buildTransactionPdfBaseName(trx)}.pdf`;
}

export function downloadSingleTransactionPdf(
  trx: TransactionWithItems,
  priceMap: Map<string, number>,
  fulfillment?: RequestFulfillmentInfo
): void {
  const doc = buildTransactionPdfDoc(trx, priceMap, fulfillment);
  const filename = buildTransactionPdfFileName(trx);
  doc.save(filename);
}

export async function downloadTransactionsPdfZip(
  transactions: TransactionWithItems[],
  priceMap: Map<string, number>,
  fulfillmentMap: Record<string, RequestFulfillmentInfo>
): Promise<void> {
  if (transactions.length === 0) return;

  const zip = new JSZip();
  const nameCounts = new Map<string, number>();

  for (const trx of transactions) {
    const baseName = buildTransactionPdfBaseName(trx);
    const key = baseName.toLowerCase();
    const nextCount = (nameCounts.get(key) ?? 0) + 1;
    nameCounts.set(key, nextCount);
    const fileName =
      nextCount === 1 ? `${baseName}.pdf` : `${baseName} (${nextCount}).pdf`;

    const doc = buildTransactionPdfDoc(trx, priceMap, fulfillmentMap[trx.id]);
    const pdfBuffer = doc.output("arraybuffer");
    zip.file(fileName, pdfBuffer);
  }

  const zipBlob = await zip.generateAsync({ type: "blob" });
  const zipFilename = `laporan-transaksi-pdf-${getTodayWIB()}.zip`;
  triggerBlobDownload(zipBlob, zipFilename);
}
