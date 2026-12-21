"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Wallet,
} from "lucide-react";
import { useMessenger } from "@/components/chat/messenger-provider";
import {
  isMissingSalesLimitsTableError,
  type SalesLimitSummary,
} from "@/lib/sales-limits";
import { createClient } from "@/lib/supabase/client";
import { usePageVisible } from "@/lib/use-page-visible";
import {
  addDaysWIB,
  formatDateID,
  formatDateTimeWIB,
  formatTimeWIB,
  getTodayWIB,
} from "@/lib/date";
import { cn, formatNumber, formatRupiah } from "@/lib/utils";
import {
  ADMIN_WHATSAPP_DISPLAY,
  buildWhatsAppMultiReportMessage,
  buildWhatsAppReportMessage,
  buildWhatsAppShareUrl,
} from "@/lib/whatsapp";
import { Badge } from "@/components/ui/badge";
import type { RequestFulfillmentInfo } from "@/lib/request-status";
import type {
  ChatContact,
  TransactionType,
  TransactionWithItems,
} from "@/types/database";

type PeriodFilter = "today" | "week" | "month" | "year" | "all";
type TypeFilter = "all" | TransactionType;

const PERIOD_TABS: ReadonlyArray<{ key: PeriodFilter; label: string }> = [
  { key: "today", label: "Hari Ini" },
  { key: "week", label: "Mingguan" },
  { key: "month", label: "Bulanan" },
  { key: "year", label: "Tahunan" },
  { key: "all", label: "Semua" },
];

export function SalesHistoryList({
  transactions,
  fulfillmentMap = {},
  currentStockMap = {},
  productPriceMap = {},
  initialSalesLimit = null,
}: {
  transactions: TransactionWithItems[];
  fulfillmentMap?: Record<string, RequestFulfillmentInfo>;
  currentStockMap?: Record<string, number>;
  productPriceMap?: Record<string, number>;
  initialSalesLimit?: SalesLimitSummary | null;
}) {
  const router = useRouter();
  const { currentUser, contacts: chatContacts } = useMessenger();
  const instanceId = useId();
  const isPageVisible = usePageVisible();
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [realtimeLive, setRealtimeLive] = useState(false);
  const [period, setPeriod] = useState<PeriodFilter>("all");
  const [salesLimit, setSalesLimit] = useState<SalesLimitSummary | null>(
    initialSalesLimit
  );

  // Sinkronisasi Realtime: otomatis segar saat Admin edit/hapus/selesaikan permintaan, update stok/harga, atau ubah limit sales (auto-pause saat tab tersembunyi)
  useEffect(() => {
    if (!isPageVisible) return;

    let active = true;
    const supabase = createClient();
    const scheduleRefresh = () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        router.refresh();
      }, 300);
    };

    const refreshSalesLimit = async () => {
      const { data, error } = await supabase
        .from("sales_limits")
        .select("limit_amount, notes, updated_at")
        .eq("sales_user_id", currentUser.id)
        .maybeSingle();
      if (!active) return;
      if (error) {
        if (isMissingSalesLimitsTableError(error)) setSalesLimit(null);
        return;
      }
      setSalesLimit(
        data
          ? {
              limit_amount: Number(data.limit_amount ?? 0),
              notes: data.notes ?? null,
              updated_at: data.updated_at ?? null,
            }
          : null
      );
    };

    const channelName = `sales-history-live-${instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions" },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transaction_items" },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "sales_limits",
          filter: `sales_user_id=eq.${currentUser.id}`,
        },
        () => {
          void refreshSalesLimit();
        }
      )
      .subscribe((status) => {
        setRealtimeLive(status === "SUBSCRIBED");
      });

    return () => {
      active = false;
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [currentUser.id, instanceId, router, isPageVisible]);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(
    transactions[0]?.id ?? null
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyErrorId, setCopyErrorId] = useState<string | null>(null);
  const [sendingChatId, setSendingChatId] = useState<string | null>(null);
  const [sentChatIds, setSentChatIds] = useState<Record<string, string[]>>({});
  const [chatErrorById, setChatErrorById] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [copiedSelected, setCopiedSelected] = useState(false);
  const [copySelectedError, setCopySelectedError] = useState(false);
  const [sendingSelectedChat, setSendingSelectedChat] = useState(false);
  const [sentSelectedChat, setSentSelectedChat] = useState<string[] | null>(null);
  const [selectedChatError, setSelectedChatError] = useState<string | null>(null);

  const chatHref = currentUser.role === "admin" ? "/admin/chat" : "/chat";

  async function resolveAdminChatTargets(): Promise<ChatContact[]> {
    let targets = chatContacts.filter(
      (c) => c.role === "admin" && c.id !== currentUser.id
    );
    if (targets.length === 0) {
      const res = await fetch("/api/chat/contacts", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { contacts?: ChatContact[] };
        targets = (json.contacts ?? []).filter(
          (c) => c.role === "admin" && c.id !== currentUser.id
        );
      }
    }
    return targets;
  }

  async function sendTextToAdminChat(rawMessage: string): Promise<{
    ok: boolean;
    adminNames?: string[];
    error?: string;
  }> {
    const adminTargets = await resolveAdminChatTargets();
    if (adminTargets.length === 0) {
      return {
        ok: false,
        error: "Belum ada akun Admin aktif yang tersedia untuk menerima chat.",
      };
    }

    const cleaned = rawMessage.replace(/\*/g, "").trim();
    const bodyText =
      cleaned.length > 2000
        ? `${cleaned.slice(0, 1980).trimEnd()}\n... (terpotong)`
        : cleaned;

    const rows = adminTargets.map((admin) => ({
      room_type: "direct" as const,
      sender_id: currentUser.id,
      recipient_id: admin.id,
      message_type: "text" as const,
      body: bodyText,
    }));

    const supabase = createClient();
    const { error } = await supabase.from("chat_messages").insert(rows);
    if (error) {
      return {
        ok: false,
        error: error.message || "Gagal mengirim pesan ke chat Admin.",
      };
    }

    return {
      ok: true,
      adminNames: adminTargets.map((a) => a.full_name),
    };
  }

  async function handleSendOneToAdminChat(trxId: string, message: string) {
    if (sendingChatId || sentChatIds[trxId]) return;
    setSendingChatId(trxId);
    setChatErrorById((prev) => {
      if (!prev[trxId]) return prev;
      const next = { ...prev };
      delete next[trxId];
      return next;
    });

    try {
      const result = await sendTextToAdminChat(message);
      if (!result.ok) {
        setChatErrorById((prev) => ({
          ...prev,
          [trxId]: result.error ?? "Gagal mengirim pesan ke chat Admin.",
        }));
        return;
      }
      setSentChatIds((prev) => ({
        ...prev,
        [trxId]: result.adminNames ?? [],
      }));
    } catch {
      setChatErrorById((prev) => ({
        ...prev,
        [trxId]: "Koneksi gagal saat mengirim pesan ke chat Admin.",
      }));
    } finally {
      setSendingChatId(null);
    }
  }

  async function handleSendSelectedToAdminChat(message: string) {
    if (sendingSelectedChat || sentSelectedChat) return;
    setSendingSelectedChat(true);
    setSelectedChatError(null);

    try {
      const result = await sendTextToAdminChat(message);
      if (!result.ok) {
        setSelectedChatError(
          result.error ?? "Gagal mengirim pesan ke chat Admin."
        );
        return;
      }
      setSentSelectedChat(result.adminNames ?? []);
    } catch {
      setSelectedChatError("Koneksi gagal saat mengirim pesan ke chat Admin.");
    } finally {
      setSendingSelectedChat(false);
    }
  }

  async function handleCopyWaText(trxId: string, message: string) {
    setCopyErrorId(null);
    try {
      await navigator.clipboard.writeText(message);
      setCopiedId(trxId);
      setTimeout(() => {
        setCopiedId((prev) => (prev === trxId ? null : prev));
      }, 2000);
    } catch {
      setCopyErrorId(trxId);
    }
  }

  async function handleCopySelectedText(message: string) {
    setCopySelectedError(false);
    try {
      await navigator.clipboard.writeText(message);
      setCopiedSelected(true);
      setTimeout(() => {
        setCopiedSelected(false);
      }, 2000);
    } catch {
      setCopySelectedError(true);
    }
  }

  const todayWib = useMemo(() => getTodayWIB(), []);
  const weekStartWib = useMemo(() => addDaysWIB(todayWib, -6), [todayWib]);
  const currentMonth = todayWib.slice(0, 7);
  const currentYear = todayWib.slice(0, 4);

  const getTransactionTotalHarga = useCallback(
    (trx: TransactionWithItems) => {
      let sum = 0;
      for (const item of trx.transaction_items ?? []) {
        const price = productPriceMap[item.product_id] ?? 0;
        if (price > 0) sum += price * item.qty;
      }
      return Math.round(sum * 100) / 100;
    },
    [productPriceMap]
  );

  const periodTransactions = useMemo(() => {
    return transactions.filter((trx) => {
      if (period === "today") return trx.trx_date === todayWib;
      if (period === "week") {
        return trx.trx_date >= weekStartWib && trx.trx_date <= todayWib;
      }
      if (period === "month") return trx.trx_date.slice(0, 7) === currentMonth;
      if (period === "year") return trx.trx_date.slice(0, 4) === currentYear;
      return true;
    });
  }, [transactions, period, todayWib, weekStartWib, currentMonth, currentYear]);

  const summary = useMemo(() => {
    let salesCount = 0;
    let salesQty = 0;
    let salesNominal = 0;
    let requestCount = 0;
    let requestQty = 0;
    let requestNominal = 0;

    for (const trx of periodTransactions) {
      const qty = (trx.transaction_items ?? []).reduce((s, i) => s + i.qty, 0);
      const nominal = getTransactionTotalHarga(trx);
      if (trx.type === "penjualan") {
        salesCount += 1;
        salesQty += qty;
        salesNominal += nominal;
      } else {
        requestCount += 1;
        requestQty += qty;
        requestNominal += nominal;
      }
    }

    return {
      salesCount,
      salesQty,
      salesNominal: Math.round(salesNominal * 100) / 100,
      requestCount,
      requestQty,
      requestNominal: Math.round(requestNominal * 100) / 100,
    };
  }, [periodTransactions, getTransactionTotalHarga]);

  const visibleTransactions = useMemo(() => {
    if (typeFilter === "all") return periodTransactions;
    return periodTransactions.filter((t) => t.type === typeFilter);
  }, [periodTransactions, typeFilter]);

  const selectedTransactions = useMemo(
    () => visibleTransactions.filter((t) => selectedIds.has(t.id)),
    [visibleTransactions, selectedIds]
  );

  const allVisibleSelected =
    visibleTransactions.length > 0 &&
    selectedTransactions.length === visibleTransactions.length;

  const someVisibleSelected =
    selectedTransactions.length > 0 && !allVisibleSelected;

  const selectedSummary = useMemo(() => {
    let totalQty = 0;
    let totalNominal = 0;
    for (const trx of selectedTransactions) {
      totalQty += (trx.transaction_items ?? []).reduce((s, i) => s + i.qty, 0);
      totalNominal += getTransactionTotalHarga(trx);
    }
    return {
      count: selectedTransactions.length,
      totalQty,
      totalNominal: Math.round(totalNominal * 100) / 100,
    };
  }, [selectedTransactions, getTransactionTotalHarga]);

  const selectedWaMessage = useMemo(() => {
    if (selectedTransactions.length === 0) return "";
    return buildWhatsAppMultiReportMessage(
      selectedTransactions.map((trx) => ({
        type: trx.type,
        salesName: trx.sales_name_snapshot,
        trxDate: trx.trx_date,
        submittedTimeLabel: formatTimeWIB(trx.created_at),
        items: (trx.transaction_items ?? []).map((item) => ({
          sku_baru: item.sku_baru_snapshot,
          sku_lama: item.sku_lama_snapshot,
          nama_produk: item.nama_produk_snapshot,
          qty: item.qty,
          harga: productPriceMap[item.product_id] ?? 0,
        })),
        notes: trx.notes,
        hasAttachment: Boolean(trx.attachment_key),
      }))
    );
  }, [selectedTransactions, productPriceMap]);

  function clearSelection() {
    setSelectedIds(new Set());
    setCopiedSelected(false);
    setCopySelectedError(false);
    setSentSelectedChat(null);
    setSelectedChatError(null);
  }

  function toggleSelectOne(trxId: string) {
    setCopySelectedError(false);
    setSentSelectedChat(null);
    setSelectedChatError(null);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trxId)) next.delete(trxId);
      else next.add(trxId);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    setCopySelectedError(false);
    setSentSelectedChat(null);
    setSelectedChatError(null);
    if (allVisibleSelected) {
      clearSelection();
    } else {
      setSelectedIds(new Set(visibleTransactions.map((t) => t.id)));
    }
  }

  const activePeriodLabel =
    period === "today"
      ? `Hari Ini (${formatDateID(todayWib)})`
      : period === "week"
        ? `7 Hari Terakhir (${formatDateID(weekStartWib)} – ${formatDateID(todayWib)})`
        : period === "month"
          ? `Bulan Ini (${currentMonth})`
          : period === "year"
            ? `Tahun Ini (${currentYear})`
            : "Seluruh Waktu";

  const limitAmount = Number(salesLimit?.limit_amount ?? 0);
  const hasLimit = limitAmount > 0;
  const remainingLimit = limitAmount - summary.requestNominal;
  const isOverLimit = hasLimit && summary.requestNominal > limitAmount;
  const isNearLimit =
    hasLimit && !isOverLimit && summary.requestNominal >= limitAmount * 0.8;
  const limitUsagePct = hasLimit
    ? Math.min(100, Math.round((summary.requestNominal / limitAmount) * 100))
    : 0;

  if (transactions.length === 0) {
    return (
      <div className="space-y-3">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <Wallet className="h-3.5 w-3.5 text-[#0F766E]" strokeWidth={1.75} />
            Limit Penjualan Anda
          </p>
          <p
            className={cn(
              "mt-1 font-mono text-xl font-bold tabular-nums",
              hasLimit ? "text-[#0F766E]" : "text-[#475569]"
            )}
          >
            {hasLimit ? formatRupiah(limitAmount) : "Belum diatur Admin"}
          </p>
          {salesLimit?.notes && (
            <p className="mt-1 text-[11px] text-[#64748B]">
              Catatan: {salesLimit.notes}
            </p>
          )}
        </div>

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
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Tab Filter Periode & Jenis */}
      <section className="space-y-2.5 rounded-lg border border-[#E2E8F0] bg-white p-3">
        <div
          role="tablist"
          aria-label="Filter periode riwayat"
          className="flex gap-1.5 overflow-x-auto pb-0.5"
        >
          {PERIOD_TABS.map((tab) => {
            const active = period === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setPeriod(tab.key);
                  clearSelection();
                }}
                className={cn(
                  "pressable h-9 shrink-0 rounded-md border px-3 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap",
                  active
                    ? "border-[#0F172A] bg-[#0F172A] text-white"
                    : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: `Semua (${periodTransactions.length})` },
                { key: "penjualan", label: `Penjualan (${summary.salesCount})` },
                {
                  key: "permintaan_barang",
                  label: `Permintaan (${summary.requestCount})`,
                },
              ] as const
            ).map((item) => {
              const active = typeFilter === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setTypeFilter(item.key);
                    clearSelection();
                  }}
                  className={cn(
                    "h-8 rounded-md border px-2.5 text-[11px] font-medium transition-colors cursor-pointer tabular-nums whitespace-nowrap",
                    active
                      ? item.key === "penjualan"
                        ? "border-[#0F766E] bg-[#0F766E] text-white"
                        : item.key === "permintaan_barang"
                          ? "border-[#B45309] bg-[#B45309] text-white"
                          : "border-[#334155] bg-[#334155] text-white"
                      : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]"
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#64748B] tabular-nums">
            {realtimeLive && (
              <span
                className="inline-flex items-center gap-1 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-1.5 py-0.5 text-[10px] font-medium text-[#15803D]"
                title="Data otomatis terbarui tanpa perlu refresh"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                Live
              </span>
            )}
            {activePeriodLabel}
          </span>
        </div>
      </section>

      {/* Ringkasan Total Harga Periode + Limit Penjualan */}
      <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="rounded-lg border border-[#99F6E4] bg-[#F0FDFA]/60 p-3.5">
          <p className="text-xs font-medium text-[#0F766E]">
            Total Penjualan ({PERIOD_TABS.find((t) => t.key === period)?.label})
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-[#0F766E] tabular-nums">
            {formatRupiah(summary.salesNominal)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#115E59] tabular-nums">
            {formatNumber(summary.salesCount)} laporan ·{" "}
            {formatNumber(summary.salesQty)} QTY
          </p>
        </div>
        <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB]/60 p-3.5">
          <p className="text-xs font-medium text-[#B45309]">
            Permintaan Barang ({PERIOD_TABS.find((t) => t.key === period)?.label})
          </p>
          <p className="mt-1 font-mono text-xl font-bold text-[#B45309] tabular-nums">
            {summary.requestNominal > 0
              ? formatRupiah(summary.requestNominal)
              : `${formatNumber(summary.requestQty)} QTY`}
          </p>
          <p className="mt-0.5 text-[11px] text-[#92400E] tabular-nums">
            {formatNumber(summary.requestCount)} permintaan ·{" "}
            {formatNumber(summary.requestQty)} QTY
          </p>
        </div>
        <div
          className={cn(
            "rounded-lg border p-3.5",
            isOverLimit
              ? "border-[#FECDD3] bg-[#FFF1F2]/60"
              : isNearLimit
                ? "border-[#FDE68A] bg-[#FFFBEB]/60"
                : "border-[#E2E8F0] bg-white"
          )}
        >
          <p
            className={cn(
              "flex items-center gap-1.5 text-xs font-medium",
              isOverLimit
                ? "text-[#BE123C]"
                : isNearLimit
                  ? "text-[#B45309]"
                  : "text-[#475569]"
            )}
          >
            <Wallet className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            Limit Penjualan
          </p>
          <p
            className={cn(
              "mt-1 font-mono text-xl font-bold tabular-nums",
              !hasLimit
                ? "text-[#475569]"
                : isOverLimit
                  ? "text-[#BE123C]"
                  : "text-[#0F766E]"
            )}
          >
            {hasLimit ? formatRupiah(limitAmount) : "Belum diatur"}
          </p>
          {hasLimit ? (
            <div className="mt-1.5 space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    isOverLimit
                      ? "bg-[#BE123C]"
                      : isNearLimit
                        ? "bg-[#B45309]"
                        : "bg-[#0F766E]"
                  )}
                  style={{ width: `${limitUsagePct}%` }}
                />
              </div>
              <p
                className={cn(
                  "text-[11px] font-medium tabular-nums",
                  isOverLimit
                    ? "text-[#BE123C]"
                    : isNearLimit
                      ? "text-[#B45309]"
                      : "text-[#15803D]"
                )}
              >
                {isOverLimit
                  ? `Melebihi ${formatRupiah(Math.abs(remainingLimit))}`
                  : `Sisa ${formatRupiah(remainingLimit)}`}
                <span className="ml-1 font-normal text-[#64748B]">
                  ({limitUsagePct}%)
                </span>
              </p>
            </div>
          ) : (
            <p className="mt-0.5 text-[11px] text-[#64748B]">
              Belum diatur oleh Admin
            </p>
          )}
          {salesLimit?.notes && (
            <p className="mt-1 truncate text-[10px] text-[#64748B]" title={salesLimit.notes}>
              {salesLimit.notes}
            </p>
          )}
        </div>
      </section>

      {/* Daftar Riwayat */}
      {visibleTransactions.length === 0 ? (
        <div className="rounded-lg border border-[#E2E8F0] bg-white px-4 py-10 text-center">
          <FileText
            className="mx-auto h-7 w-7 text-[#94A3B8]"
            strokeWidth={1.5}
          />
          <p className="mt-2 text-sm font-medium text-[#0F172A]">
            Tidak ada data pada periode ini
          </p>
          <p className="mt-1 text-xs text-[#475569]">
            Coba pilih tab periode lain (mis. Bulanan, Tahunan, atau Semua).
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Kontrol Ceklis Semua & Aksi Kirim/Salin WA */}
          <div
            className={cn(
              "rounded-lg border px-3.5 py-2.5 transition-colors",
              selectedSummary.count > 0
                ? "border-[#99F6E4] bg-[#F0FDFA]"
                : "border-[#E2E8F0] bg-white"
            )}
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <label className="inline-flex cursor-pointer select-none items-center gap-2.5 text-xs font-medium text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someVisibleSelected;
                  }}
                  onChange={toggleSelectAllVisible}
                  className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                />
                <span className="tabular-nums">
                  {selectedSummary.count > 0
                    ? `${formatNumber(selectedSummary.count)} dari ${formatNumber(visibleTransactions.length)} laporan dipilih · ${formatNumber(selectedSummary.totalQty)} QTY${
                        selectedSummary.totalNominal > 0
                          ? ` · ${formatRupiah(selectedSummary.totalNominal)}`
                          : ""
                      }`
                    : `Pilih semua laporan (${formatNumber(visibleTransactions.length)}) untuk kirim / salin WA`}
                </span>
              </label>

              {selectedSummary.count > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleSendSelectedToAdminChat(selectedWaMessage)
                    }
                    disabled={sendingSelectedChat || Boolean(sentSelectedChat)}
                    className={cn(
                      "pressable inline-flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed",
                      sentSelectedChat
                        ? "border border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
                        : "bg-[#0F766E] text-white hover:bg-[#115E59]"
                    )}
                  >
                    {sendingSelectedChat ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                        Mengirim...
                      </>
                    ) : sentSelectedChat ? (
                      <>
                        <Check className="h-3.5 w-3.5" strokeWidth={2} />
                        Terkirim ke Chat ({formatNumber(selectedSummary.count)})
                      </>
                    ) : (
                      <>
                        <MessageSquare className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Kirim ke Chat Admin ({formatNumber(selectedSummary.count)})
                      </>
                    )}
                  </button>
                  <a
                    href={buildWhatsAppShareUrl(selectedWaMessage)}
                    target="_blank"
                    rel="noreferrer"
                    title={`Kirim ${selectedSummary.count} laporan ke WA Admin ${ADMIN_WHATSAPP_DISPLAY}`}
                    className="pressable inline-flex h-9 items-center gap-1.5 rounded-md bg-[#15803D] px-3 text-xs font-medium text-white hover:bg-[#166534] whitespace-nowrap"
                  >
                    <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Kirim ke WA Admin ({formatNumber(selectedSummary.count)})
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopySelectedText(selectedWaMessage)}
                    className={cn(
                      "pressable inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-xs font-medium cursor-pointer whitespace-nowrap",
                      copiedSelected
                        ? "border-[#BBF7D0] bg-white text-[#15803D]"
                        : "border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9]"
                    )}
                  >
                    {copiedSelected ? (
                      <>
                        <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Tersalin
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Salin Teks ({formatNumber(selectedSummary.count)})
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={clearSelection}
                    className="text-xs font-medium text-[#475569] underline underline-offset-2 hover:text-[#0F172A] cursor-pointer px-1"
                  >
                    Batalkan
                  </button>
                </div>
              )}
            </div>
            {copySelectedError && (
              <p className="mt-2 text-[11px] text-[#BE123C]">
                Browser tidak mengizinkan salin otomatis. Silakan gunakan tombol Kirim ke WA Admin.
              </p>
            )}
            {selectedChatError && (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[#BE123C]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{selectedChatError}</span>
              </p>
            )}
            {sentSelectedChat && (
              <div
                role="status"
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1.5 text-[11px] text-[#15803D]"
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  Laporan terpilih terkirim ke chat Admin
                  {sentSelectedChat.length > 0
                    ? ` (${sentSelectedChat.join(", ")})`
                    : ""}
                </span>
                <Link
                  href={chatHref}
                  className="font-semibold underline underline-offset-2 hover:opacity-80"
                >
                  Buka Chat
                </Link>
              </div>
            )}
          </div>

          {visibleTransactions.map((trx) => {
            const items = trx.transaction_items ?? [];
            const totalQty = items.reduce((acc, item) => acc + item.qty, 0);
            const totalHarga = getTransactionTotalHarga(trx);
            const isSales = trx.type === "penjualan";
            const isExpanded = expandedId === trx.id;
            const isSelected = selectedIds.has(trx.id);
            const fulfillment = !isSales ? fulfillmentMap[trx.id] : undefined;
            const isFulfilled = fulfillment?.status === "selesai";

            return (
              <article
                key={trx.id}
                className={cn(
                  "overflow-hidden rounded-lg border bg-white transition-colors",
                  isSelected
                    ? isSales
                      ? "border-[#0F766E] bg-[#F0FDFA]/40"
                      : "border-[#B45309] bg-[#FFFBEB]/40"
                    : "border-[#E2E8F0]"
                )}
              >
                <div className="flex items-stretch">
                  <label
                    className="flex shrink-0 cursor-pointer items-center px-3.5 py-3 hover:bg-[#F8FAFC]"
                    aria-label={`Pilih laporan ${formatDateID(trx.trx_date)} ${formatTimeWIB(trx.created_at)}`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectOne(trx.id)}
                      className={cn(
                        "h-4 w-4 rounded border-[#CBD5E1] cursor-pointer",
                        isSales ? "accent-[#0F766E]" : "accent-[#B45309]"
                      )}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : trx.id)}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 py-3 pr-4 pl-0.5 text-left hover:bg-[#F8FAFC] cursor-pointer"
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
                        {formatNumber(items.length)} SKU · Total{" "}
                        {formatNumber(totalQty)} QTY
                        {totalHarga > 0 && (
                          <>
                            {" "}
                            ·{" "}
                            <span
                              className={cn(
                                "font-mono font-semibold",
                                isSales ? "text-[#0F766E]" : "text-[#B45309]"
                              )}
                            >
                              {formatRupiah(totalHarga)}
                            </span>
                          </>
                        )}
                      </p>
                      {!isSales && isFulfilled && fulfillment?.fulfilled_at && (
                        <p className="text-[11px] font-medium text-[#15803D] tabular-nums">
                          Barang sudah diperbarui ·{" "}
                          {formatDateTimeWIB(fulfillment.fulfilled_at)}
                        </p>
                      )}
                    </div>
                    {isExpanded ? (
                      <ChevronUp
                        className="h-4 w-4 shrink-0 text-[#64748B]"
                        strokeWidth={1.75}
                      />
                    ) : (
                      <ChevronDown
                        className="h-4 w-4 shrink-0 text-[#64748B]"
                        strokeWidth={1.75}
                      />
                    )}
                  </button>
                </div>

                {isExpanded && (
                  <div className="space-y-3 border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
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
                              Waktu update:{" "}
                              {formatDateTimeWIB(fulfillment.fulfilled_at)}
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
                        Menunggu Admin memperbarui stok produk. Status akan
                        berubah menjadi <strong>Selesai Diperbarui</strong>{" "}
                        setelah Admin memproses permintaan ini.
                      </div>
                    )}

                    <div className="overflow-x-auto rounded-md border border-[#E2E8F0] bg-white">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                            <th className="px-3 py-2 font-medium whitespace-nowrap">
                              SKU
                            </th>
                            <th className="px-3 py-2 font-medium">
                              Nama Produk
                            </th>
                            {!isSales && (
                              <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                                Stok Kini
                              </th>
                            )}
                            <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                              Harga
                            </th>
                            <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                              QTY
                            </th>
                            <th className="px-3 py-2 text-right font-medium whitespace-nowrap">
                              Subtotal
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0]">
                          {items.map((item) => {
                            const liveStock = currentStockMap[item.product_id];
                            const unitPrice =
                              productPriceMap[item.product_id] ?? 0;
                            const subtotal = unitPrice * item.qty;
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
                                <td className="px-3 py-2 text-right font-mono text-[#475569] tabular-nums whitespace-nowrap">
                                  {unitPrice > 0 ? formatRupiah(unitPrice) : "-"}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                                  {formatNumber(item.qty)}
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold text-[#0F172A] tabular-nums whitespace-nowrap">
                                  {unitPrice > 0 ? formatRupiah(subtotal) : "-"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-[#E2E8F0] bg-[#F8FAFC]">
                            <td
                              colSpan={isSales ? 3 : 4}
                              className="px-3 py-2 text-right font-semibold text-[#475569]"
                            >
                              Total
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                              {formatNumber(totalQty)}
                            </td>
                            <td
                              className={cn(
                                "px-3 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap",
                                isSales ? "text-[#0F766E]" : "text-[#B45309]"
                              )}
                            >
                              {formatRupiah(totalHarga)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {trx.notes && (
                      <p className="text-xs text-[#475569]">
                        <span className="font-medium text-[#0F172A]">
                          Catatan:
                        </span>{" "}
                        {trx.notes}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {(() => {
                        const waMessage = buildWhatsAppReportMessage({
                          type: trx.type,
                          salesName: trx.sales_name_snapshot,
                          trxDate: trx.trx_date,
                          submittedTimeLabel: formatTimeWIB(trx.created_at),
                          items: items.map((item) => ({
                            sku_baru: item.sku_baru_snapshot,
                            sku_lama: item.sku_lama_snapshot,
                            nama_produk: item.nama_produk_snapshot,
                            qty: item.qty,
                            harga: productPriceMap[item.product_id] ?? 0,
                          })),
                          notes: trx.notes,
                          hasAttachment: Boolean(trx.attachment_key),
                        });
                        const isCopied = copiedId === trx.id;
                        const isSendingChat = sendingChatId === trx.id;
                        const sentAdmins = sentChatIds[trx.id];
                        return (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void handleSendOneToAdminChat(trx.id, waMessage)
                              }
                              disabled={isSendingChat || Boolean(sentAdmins)}
                              className={cn(
                                "pressable inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed",
                                sentAdmins
                                  ? "border border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
                                  : "bg-[#0F766E] text-white hover:bg-[#115E59]"
                              )}
                            >
                              {isSendingChat ? (
                                <>
                                  <Loader2
                                    className="h-3.5 w-3.5 animate-spin"
                                    strokeWidth={1.75}
                                  />
                                  Mengirim...
                                </>
                              ) : sentAdmins ? (
                                <>
                                  <Check
                                    className="h-3.5 w-3.5"
                                    strokeWidth={2}
                                  />
                                  Terkirim ke Chat Admin
                                </>
                              ) : (
                                <>
                                  <MessageSquare
                                    className="h-3.5 w-3.5"
                                    strokeWidth={1.75}
                                  />
                                  Kirim Chat Admin
                                </>
                              )}
                            </button>
                            <a
                              href={buildWhatsAppShareUrl(waMessage)}
                              target="_blank"
                              rel="noreferrer"
                              title={`Kirim ke WA Admin ${ADMIN_WHATSAPP_DISPLAY}`}
                              className="pressable inline-flex h-8 items-center gap-1.5 rounded-md bg-[#15803D] px-3 text-xs font-medium text-white hover:bg-[#166534]"
                            >
                              <MessageCircle
                                className="h-3.5 w-3.5"
                                strokeWidth={1.75}
                              />
                              Kirim ke WA Admin
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyWaText(trx.id, waMessage)
                              }
                              className={cn(
                                "pressable inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium cursor-pointer",
                                isCopied
                                  ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
                                  : "border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9]"
                              )}
                            >
                              {isCopied ? (
                                <>
                                  <Check
                                    className="h-3.5 w-3.5"
                                    strokeWidth={1.75}
                                  />
                                  Tersalin
                                </>
                              ) : (
                                <>
                                  <Copy
                                    className="h-3.5 w-3.5"
                                    strokeWidth={1.75}
                                  />
                                  Salin Teks
                                </>
                              )}
                            </button>
                          </>
                        );
                      })()}

                      {trx.attachment_key && (
                        <a
                          href={`/api/uploads/view?key=${encodeURIComponent(trx.attachment_key)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="ml-1 inline-flex items-center gap-1.5 text-xs font-medium text-[#0F766E] hover:underline"
                        >
                          <ExternalLink
                            className="h-3.5 w-3.5"
                            strokeWidth={1.75}
                          />
                          Lihat Foto Bukti
                        </a>
                      )}
                    </div>
                    {copyErrorId === trx.id && (
                      <p className="text-[11px] text-[#BE123C]">
                        Browser tidak mengizinkan salin otomatis. Silakan tekan tombol Kirim ke WhatsApp atau salin manual.
                      </p>
                    )}
                    {chatErrorById[trx.id] && (
                      <p className="flex items-center gap-1.5 text-[11px] text-[#BE123C]">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span>{chatErrorById[trx.id]}</span>
                      </p>
                    )}
                    {sentChatIds[trx.id] && (
                      <div
                        role="status"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-1.5 text-[11px] text-[#15803D]"
                      >
                        <span className="flex items-center gap-1.5 font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                          Terkirim ke chat Admin
                          {sentChatIds[trx.id].length > 0
                            ? ` (${sentChatIds[trx.id].join(", ")})`
                            : ""}
                        </span>
                        <Link
                          href={chatHref}
                          className="font-semibold underline underline-offset-2 hover:opacity-80"
                        >
                          Buka Chat
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
