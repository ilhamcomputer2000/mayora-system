"use client";

import Link from "next/link";
import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  Lock,
  MessageCircle,
} from "lucide-react";
import { formatDateID, formatDateTimeWIB, formatTimeWIB } from "@/lib/date";
import { cn, formatNumber } from "@/lib/utils";
import {
  buildWhatsAppReportMessage,
  buildWhatsAppShareUrl,
} from "@/lib/whatsapp";
import { Badge } from "@/components/ui/badge";
import type { RequestFulfillmentInfo } from "@/lib/request-status";
import type { TransactionWithItems } from "@/types/database";

export function SalesHistoryList({
  transactions,
  fulfillmentMap = {},
  currentStockMap = {},
}: {
  transactions: TransactionWithItems[];
  fulfillmentMap?: Record<string, RequestFulfillmentInfo>;
  currentStockMap?: Record<string, number>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(
    transactions[0]?.id ?? null
  );

  if (transactions.length === 0) {
    return (
      <div className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-12 text-center">
        <FileText
          className="mx-auto h-8 w-8 text-[#94A3B8]"
          strokeWidth={1.5}
        />
        <p className="mt-2 text-sm font-medium text-[#0F172A]">
          Belum ada laporan terkirim
        </p>
        <p className="mt-1 text-xs text-[#475569]">
          Laporan penjualan dan permintaan barang yang Anda kirim akan muncul di sini.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {transactions.map((trx) => {
        const items = trx.transaction_items ?? [];
        const totalQty = items.reduce((acc, item) => acc + item.qty, 0);
        const isSales = trx.type === "penjualan";
        const isExpanded = expandedId === trx.id;
        const fulfillment = !isSales ? fulfillmentMap[trx.id] : undefined;
        const isFulfilled = fulfillment?.status === "selesai";

        return (
          <article
            key={trx.id}
            className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white"
          >
            <button
              type="button"
              onClick={() => setExpandedId(isExpanded ? null : trx.id)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#F8FAFC] cursor-pointer"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={isSales ? "sales" : "request"}>
                    {isSales ? "Penjualan" : "Permintaan Barang"}
                  </Badge>
                  {isSales ? (
                    <Badge variant="neutral" className="gap-1">
                      <Lock className="h-3 w-3" strokeWidth={1.75} />
                      Terkirim
                    </Badge>
                  ) : isFulfilled ? (
                    <Badge variant="success" className="gap-1">
                      <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                      Selesai Diperbarui
                    </Badge>
                  ) : (
                    <Badge variant="request" className="gap-1">
                      <Clock className="h-3 w-3" strokeWidth={1.75} />
                      Menunggu Update Admin
                    </Badge>
                  )}
                </div>
                <p className="text-sm font-medium text-[#0F172A] tabular-nums">
                  {formatDateID(trx.trx_date)} · {formatTimeWIB(trx.created_at)}
                </p>
                <p className="text-xs text-[#475569] tabular-nums">
                  {formatNumber(items.length)} SKU · Total {formatNumber(totalQty)} QTY
                </p>
                {!isSales && isFulfilled && fulfillment?.fulfilled_at && (
                  <p className="text-[11px] font-medium text-[#15803D] tabular-nums">
                    Barang sudah diperbarui · {formatDateTimeWIB(fulfillment.fulfilled_at)}
                  </p>
                )}
              </div>
              {isExpanded ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-[#64748B]" strokeWidth={1.75} />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" strokeWidth={1.75} />
              )}
            </button>

            {isExpanded && (
              <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 space-y-3">
                {!isSales && isFulfilled && (
                  <div className="flex flex-col gap-2 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#15803D] sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Barang sudah selesai diperbarui oleh Admin
                      </p>
                      {fulfillment?.fulfill_note && (
                        <p className="text-[#166534]">
                          Catatan Admin: {fulfillment.fulfill_note}
                        </p>
                      )}
                      {fulfillment?.fulfilled_at && (
                        <p className="text-[11px] text-[#166534]/90 tabular-nums">
                          Waktu update: {formatDateTimeWIB(fulfillment.fulfilled_at)}
                        </p>
                      )}
                    </div>
                    <Link
                      href="/"
                      className="pressable inline-flex h-8 shrink-0 items-center justify-center rounded-md bg-[#0F766E] px-3 text-xs font-medium text-white hover:bg-[#115E59]"
                    >
                      Input Penjualan
                    </Link>
                  </div>
                )}

                {!isSales && !isFulfilled && (
                  <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-xs text-[#92400E]">
                    Menunggu Admin memperbarui stok produk. Status akan berubah menjadi <strong>Selesai Diperbarui</strong> setelah Admin memproses permintaan ini.
                  </div>
                )}

                <div className="overflow-x-auto rounded-md border border-[#E2E8F0] bg-white">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                        <th className="px-3 py-2 font-medium">SKU</th>
                        <th className="px-3 py-2 font-medium">Nama Produk</th>
                        {!isSales && (
                          <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                            Stok Kini
                          </th>
                        )}
                        <th className="px-3 py-2 text-right font-medium">QTY</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {items.map((item) => {
                        const liveStock = currentStockMap[item.product_id];
                        return (
                          <tr key={item.id}>
                            <td className="px-3 py-2 font-mono text-[11px] text-[#0F172A] whitespace-nowrap tabular-nums">
                              {item.sku_baru_snapshot}
                              {item.sku_lama_snapshot && (
                                <span className="ml-1 text-[#64748B]">
                                  ({item.sku_lama_snapshot})
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-[#0F172A]">
                              {item.nama_produk_snapshot}
                            </td>
                            {!isSales && (
                              <td
                                className={cn(
                                  "px-3 py-2 text-right font-mono font-medium tabular-nums whitespace-nowrap",
                                  liveStock === undefined
                                    ? "text-[#94A3B8]"
                                    : liveStock === 0
                                      ? "text-[#BE123C]"
                                      : "text-[#0F766E]"
                                )}
                              >
                                {liveStock === undefined
                                  ? "-"
                                  : formatNumber(liveStock)}
                              </td>
                            )}
                            <td className="px-3 py-2 text-right font-mono font-semibold text-[#0F172A] tabular-nums">
                              {formatNumber(item.qty)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {trx.notes && (
                  <p className="text-xs text-[#475569]">
                    <span className="font-medium text-[#0F172A]">Catatan:</span>{" "}
                    {trx.notes}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a
                    href={buildWhatsAppShareUrl(
                      buildWhatsAppReportMessage({
                        type: trx.type,
                        salesName: trx.sales_name_snapshot,
                        trxDate: trx.trx_date,
                        submittedTimeLabel: formatTimeWIB(trx.created_at),
                        items: items.map((item) => ({
                          sku_baru: item.sku_baru_snapshot,
                          sku_lama: item.sku_lama_snapshot,
                          nama_produk: item.nama_produk_snapshot,
                          qty: item.qty,
                        })),
                        notes: trx.notes,
                        hasAttachment: Boolean(trx.attachment_key),
                      })
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="pressable inline-flex h-8 items-center gap-1.5 rounded-md bg-[#15803D] px-3 text-xs font-medium text-white hover:bg-[#166534]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Kirim ke WhatsApp
                  </a>

                  {trx.attachment_key && (
                    <a
                      href={`/api/uploads/view?key=${encodeURIComponent(trx.attachment_key)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:underline"
                    >
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Lihat Foto Bukti
                    </a>
                  )}
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
