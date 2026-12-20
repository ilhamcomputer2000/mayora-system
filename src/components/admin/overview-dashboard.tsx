"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Package,
  RefreshCw,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { usePageVisible } from "@/lib/use-page-visible";
import {
  addDaysWIB,
  formatDateID,
  formatDateTimeWIB,
  getTodayWIB,
} from "@/lib/date";
import { cn, formatNumber } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  AuditLog,
  Json,
  Profile,
  TransactionType,
  TransactionWithItems,
} from "@/types/database";

type PeriodKey = "today" | "7d" | "30d" | "all";
type ProductRankMode = "all" | TransactionType;
type RealtimeState = "connecting" | "live" | "disconnected";

interface ProductSummary {
  totalProducts: number;
  activeProducts: number;
  withPhotoCount: number;
  duplicateFlagCount: number;
}

interface SalesAccountSummary {
  id: string;
  full_name: string;
  role: Profile["role"];
  is_active: boolean;
}

const PERIOD_OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: "today", label: "Hari Ini" },
  { key: "7d", label: "7 Hari" },
  { key: "30d", label: "30 Hari" },
  { key: "all", label: "Semua" },
];

function formatShortDayLabel(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [, m, d] = dateStr.split("-");
  return `${d}/${m}`;
}

function asRecord(value: Json | null | undefined): Record<string, Json> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, Json>;
}

function describeAuditAction(
  log: AuditLog,
  actorMap: Map<string, string>
): { label: string; detail: string; href: string; badgeVariant: "sales" | "request" | "danger" | "neutral" } {
  const actor = (log.actor_id && actorMap.get(log.actor_id)) || "Admin";
  const after = asRecord(log.after_data);
  const before = asRecord(log.before_data);

  switch (log.action) {
    case "UPDATE_TRX": {
      const trx = asRecord(after?.transaction);
      const name = typeof trx?.sales_name_snapshot === "string" ? trx.sales_name_snapshot : "Sales";
      return {
        label: "Edit Transaksi",
        detail: `${actor} memperbarui laporan ${name}`,
        href: "/admin",
        badgeVariant: "neutral",
      };
    }
    case "DELETE_TRX": {
      const trx = asRecord(before?.transaction);
      const name = typeof trx?.sales_name_snapshot === "string" ? trx.sales_name_snapshot : "Sales";
      return {
        label: "Hapus Transaksi",
        detail: `${actor} menghapus laporan ${name}`,
        href: "/admin",
        badgeVariant: "danger",
      };
    }
    case "CREATE_PRODUCT": {
      const nama = typeof after?.nama_produk === "string" ? after.nama_produk : "Produk baru";
      return {
        label: "Tambah Produk",
        detail: `${actor} menambahkan ${nama}`,
        href: "/admin/produk",
        badgeVariant: "sales",
      };
    }
    case "UPDATE_PRODUCT": {
      const nama = typeof after?.nama_produk === "string" ? after.nama_produk : "Produk";
      return {
        label: "Edit Produk",
        detail: `${actor} memperbarui ${nama}`,
        href: "/admin/produk",
        badgeVariant: "neutral",
      };
    }
    case "DELETE_PRODUCT": {
      const nama = typeof before?.nama_produk === "string" ? before.nama_produk : "Produk";
      return {
        label: "Hapus Produk",
        detail: `${actor} menghapus ${nama}`,
        href: "/admin/produk",
        badgeVariant: "danger",
      };
    }
    case "ACTIVATE_PRODUCT":
      return {
        label: "Aktifkan Produk",
        detail: `${actor} mengaktifkan produk di katalog`,
        href: "/admin/produk",
        badgeVariant: "sales",
      };
    case "DEACTIVATE_PRODUCT":
      return {
        label: "Nonaktifkan Produk",
        detail: `${actor} menonaktifkan produk`,
        href: "/admin/produk",
        badgeVariant: "request",
      };
    case "CREATE_USER": {
      const fullName = typeof after?.full_name === "string" ? after.full_name : "Akun baru";
      return {
        label: "Tambah Akun",
        detail: `${actor} membuat akun ${fullName}`,
        href: "/admin/users",
        badgeVariant: "sales",
      };
    }
    case "UPDATE_USER": {
      const fullName = typeof after?.full_name === "string" ? after.full_name : "Akun";
      return {
        label: "Edit Akun",
        detail: `${actor} memperbarui akun ${fullName}`,
        href: "/admin/users",
        badgeVariant: "neutral",
      };
    }
    case "UPDATE_USER_PASSWORD": {
      const fullName = typeof after?.full_name === "string" ? after.full_name : "Akun";
      return {
        label: "Reset Password",
        detail: `${actor} mereset password ${fullName}`,
        href: "/admin/users",
        badgeVariant: "request",
      };
    }
    case "IMPORT_USERS": {
      const created = typeof after?.created === "number" ? after.created : 0;
      return {
        label: "Import Akun",
        detail: `${actor} mengimpor ${created} akun baru`,
        href: "/admin/users",
        badgeVariant: "sales",
      };
    }
    default:
      return {
        label: log.action,
        detail: `${actor} mengubah ${log.entity_type}`,
        href: "/admin",
        badgeVariant: "neutral",
      };
  }
}

export function OverviewDashboard({
  initialTransactions,
  initialProductSummary,
  initialProfiles,
  initialAuditLogs,
}: {
  initialTransactions: TransactionWithItems[];
  initialProductSummary: ProductSummary;
  initialProfiles: SalesAccountSummary[];
  initialAuditLogs: AuditLog[];
}) {
  const instanceId = useId();
  const isPageVisible = usePageVisible();
  const [transactions, setTransactions] =
    useState<TransactionWithItems[]>(initialTransactions);
  const [productSummary, setProductSummary] = useState<ProductSummary>(
    initialProductSummary
  );
  const [profiles, setProfiles] =
    useState<SalesAccountSummary[]>(initialProfiles);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(initialAuditLogs);
  const [period, setPeriod] = useState<PeriodKey>("7d");
  const [rankMode, setRankMode] = useState<ProductRankMode>("all");
  const [realtimeState, setRealtimeState] =
    useState<RealtimeState>("connecting");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const todayWib = useMemo(() => getTodayWIB(), []);

  const refreshData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsRefreshing(true);
    setErrorMsg(null);
    try {
      const supabase = createClient();
      const [trxRes, prodRes, profRes, auditRes] = await Promise.all([
        supabase
          .from("transactions")
          .select(
            "id, type, sales_user_id, sales_name_snapshot, trx_date, notes, attachment_key, created_at, updated_at, transaction_items(id, transaction_id, product_id, sku_lama_snapshot, sku_baru_snapshot, nama_produk_snapshot, qty)"
          )
          .order("trx_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(500),
        supabase
          .from("products")
          .select("id, sku_baru, is_active, image_key, image_url, source_row_note"),
        supabase
          .from("profiles")
          .select("id, full_name, role, is_active"),
        supabase
          .from("audit_logs")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(8),
      ]);

      if (trxRes.error) {
        setErrorMsg(`Gagal menyegarkan data: ${trxRes.error.message}`);
        return;
      }

      if (trxRes.data) {
        setTransactions(trxRes.data as TransactionWithItems[]);
      }

      if (prodRes.data) {
        const skuCount = new Map<string, number>();
        for (const p of prodRes.data) {
          const key = p.sku_baru.trim().toLowerCase();
          skuCount.set(key, (skuCount.get(key) ?? 0) + 1);
        }
        let activeProducts = 0;
        let withPhotoCount = 0;
        let duplicateFlagCount = 0;
        for (const p of prodRes.data) {
          if (p.is_active) activeProducts += 1;
          if (p.image_key || p.image_url) withPhotoCount += 1;
          if (
            Boolean(p.source_row_note) ||
            (skuCount.get(p.sku_baru.trim().toLowerCase()) ?? 0) > 1
          ) {
            duplicateFlagCount += 1;
          }
        }
        setProductSummary({
          totalProducts: prodRes.data.length,
          activeProducts,
          withPhotoCount,
          duplicateFlagCount,
        });
      }

      if (profRes.data) setProfiles(profRes.data);
      if (auditRes.data) setAuditLogs(auditRes.data);
    } catch {
      setErrorMsg("Koneksi gagal saat menyegarkan dashboard.");
    } finally {
      if (showSpinner) setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isPageVisible) return;

    const supabase = createClient();
    const resumeTimer = setTimeout(() => {
      void refreshData(false);
    }, 150);

    const scheduleRefresh = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void refreshData(false);
      }, 300);
    };

    const channelName = `admin-overview-${instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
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
      .subscribe((status) => {
        if (status === "SUBSCRIBED") setRealtimeState("live");
        else if (
          status === "CLOSED" ||
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT"
        ) {
          setRealtimeState("disconnected");
        } else {
          setRealtimeState("connecting");
        }
      });

    return () => {
      clearTimeout(resumeTimer);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void supabase.removeChannel(channel);
    };
  }, [instanceId, refreshData, isPageVisible]);

  const activeSalesAccounts = useMemo(
    () => profiles.filter((p) => p.role === "user" && p.is_active).length,
    [profiles]
  );

  const actorMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of profiles) m.set(p.id, p.full_name);
    return m;
  }, [profiles]);

  const periodTransactions = useMemo(() => {
    if (period === "all") return transactions;
    if (period === "today") {
      return transactions.filter((t) => t.trx_date === todayWib);
    }
    const minDate =
      period === "7d" ? addDaysWIB(todayWib, -6) : addDaysWIB(todayWib, -29);
    return transactions.filter((t) => t.trx_date >= minDate && t.trx_date <= todayWib);
  }, [transactions, period, todayWib]);

  // KPI Real
  const kpi = useMemo(() => {
    let penjualanReports = 0;
    let permintaanReports = 0;
    let penjualanQty = 0;
    let permintaanQty = 0;
    const activeSalesSet = new Set<string>();

    for (const trx of periodTransactions) {
      const trxQty = (trx.transaction_items ?? []).reduce(
        (sum, item) => sum + item.qty,
        0
      );
      activeSalesSet.add(trx.sales_user_id);
      if (trx.type === "penjualan") {
        penjualanReports += 1;
        penjualanQty += trxQty;
      } else {
        permintaanReports += 1;
        permintaanQty += trxQty;
      }
    }

    const totalReports = penjualanReports + permintaanReports;
    const totalQty = penjualanQty + permintaanQty;

    return {
      penjualanReports,
      permintaanReports,
      penjualanQty,
      permintaanQty,
      totalReports,
      totalQty,
      reportingSalesCount: activeSalesSet.size,
      avgQtyPerReport:
        totalReports > 0 ? Math.round(totalQty / totalReports) : 0,
    };
  }, [periodTransactions]);

  // Data tren harian
  const dailyTrend = useMemo(() => {
    const buckets = new Map<
      string,
      { date: string; penjualanQty: number; permintaanQty: number; reports: number }
    >();

    if (period === "7d" || period === "30d") {
      const days = period === "7d" ? 7 : 30;
      for (let i = days - 1; i >= 0; i -= 1) {
        const d = addDaysWIB(todayWib, -i);
        buckets.set(d, { date: d, penjualanQty: 0, permintaanQty: 0, reports: 0 });
      }
    } else if (period === "today") {
      buckets.set(todayWib, {
        date: todayWib,
        penjualanQty: 0,
        permintaanQty: 0,
        reports: 0,
      });
    }

    for (const trx of periodTransactions) {
      const existing = buckets.get(trx.trx_date) ?? {
        date: trx.trx_date,
        penjualanQty: 0,
        permintaanQty: 0,
        reports: 0,
      };
      const qtySum = (trx.transaction_items ?? []).reduce(
        (sum, item) => sum + item.qty,
        0
      );
      existing.reports += 1;
      if (trx.type === "penjualan") existing.penjualanQty += qtySum;
      else existing.permintaanQty += qtySum;
      buckets.set(trx.trx_date, existing);
    }

    const list = Array.from(buckets.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    const maxVal = Math.max(
      1,
      ...list.map((d) => Math.max(d.penjualanQty, d.permintaanQty))
    );

    return {
      rows: period === "all" ? list.slice(-14) : list,
      maxVal,
    };
  }, [periodTransactions, period, todayWib]);

  // Top Produk by QTY
  const topProducts = useMemo(() => {
    const map = new Map<
      string,
      {
        product_id: string;
        sku_baru: string;
        nama_produk: string;
        penjualanQty: number;
        permintaanQty: number;
        totalQty: number;
      }
    >();

    for (const trx of periodTransactions) {
      if (rankMode !== "all" && trx.type !== rankMode) continue;
      for (const item of trx.transaction_items ?? []) {
        const current = map.get(item.product_id) ?? {
          product_id: item.product_id,
          sku_baru: item.sku_baru_snapshot,
          nama_produk: item.nama_produk_snapshot,
          penjualanQty: 0,
          permintaanQty: 0,
          totalQty: 0,
        };
        if (trx.type === "penjualan") current.penjualanQty += item.qty;
        else current.permintaanQty += item.qty;
        current.totalQty += item.qty;
        map.set(item.product_id, current);
      }
    }

    const sorted = Array.from(map.values())
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 7);
    const maxQty = Math.max(1, sorted[0]?.totalQty ?? 1);
    return { rows: sorted, maxQty };
  }, [periodTransactions, rankMode]);

  // Ringkasan Performa Sales
  const salesRanking = useMemo(() => {
    const map = new Map<
      string,
      {
        sales_user_id: string;
        sales_name: string;
        penjualanReports: number;
        permintaanReports: number;
        totalQty: number;
        lastCreatedAt: string;
      }
    >();

    for (const trx of periodTransactions) {
      const current = map.get(trx.sales_user_id) ?? {
        sales_user_id: trx.sales_user_id,
        sales_name: trx.sales_name_snapshot,
        penjualanReports: 0,
        permintaanReports: 0,
        totalQty: 0,
        lastCreatedAt: trx.created_at,
      };
      if (trx.type === "penjualan") current.penjualanReports += 1;
      else current.permintaanReports += 1;
      current.totalQty += (trx.transaction_items ?? []).reduce(
        (sum, item) => sum + item.qty,
        0
      );
      if (
        new Date(trx.created_at).getTime() >
        new Date(current.lastCreatedAt).getTime()
      ) {
        current.lastCreatedAt = trx.created_at;
      }
      map.set(trx.sales_user_id, current);
    }

    return Array.from(map.values())
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 10);
  }, [periodTransactions]);

  const activePeriodLabel =
    PERIOD_OPTIONS.find((p) => p.key === period)?.label ?? "7 Hari";

  return (
    <div className="space-y-5">
      {/* Header + Filter Periode */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-[#0F172A]">Dashboard</h1>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium",
                realtimeState === "live"
                  ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
                  : realtimeState === "connecting"
                    ? "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                    : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  realtimeState === "live"
                    ? "bg-[#15803D]"
                    : realtimeState === "connecting"
                      ? "bg-[#B45309]"
                      : "bg-[#BE123C]"
                )}
              />
              {realtimeState === "live"
                ? "Live"
                : realtimeState === "connecting"
                  ? "Menghubungkan"
                  : "Terputus"}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#475569]">
            Ringkasan operasional aktual dari database (zona waktu WIB).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filter periode dashboard"
            className="inline-flex rounded-md border border-[#E2E8F0] bg-white p-0.5"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setPeriod(opt.key)}
                className={cn(
                  "pressable h-8 rounded px-2.5 text-xs font-medium cursor-pointer",
                  period === opt.key
                    ? "bg-[#0F172A] text-white"
                    : "text-[#475569] hover:text-[#0F172A]"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => void refreshData(true)}
            disabled={isRefreshing}
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")}
              strokeWidth={1.75}
            />
            Segarkan
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Peringatan review duplikat SKU jika ada */}
      {productSummary.duplicateFlagCount > 0 && (
        <div className="flex flex-col gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-xs text-[#92400E]">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]"
              strokeWidth={1.75}
            />
            <span>
              Terdapat{" "}
              <strong className="font-mono tabular-nums">
                {formatNumber(productSummary.duplicateFlagCount)}
              </strong>{" "}
              baris produk bertanda review duplikat SKU di Master Produk.
            </span>
          </div>
          <Link
            href="/admin/produk"
            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#B45309] hover:underline"
          >
            Review Sekarang
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Link>
        </div>
      )}

      {/* 4 Kartu KPI Utama (100% data real DB) */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs font-medium text-[#475569]">
            Laporan Penjualan ({activePeriodLabel})
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F766E] tabular-nums">
            {formatNumber(kpi.penjualanReports)}
          </p>
          <p className="mt-1 font-mono text-xs text-[#475569] tabular-nums">
            {formatNumber(kpi.penjualanQty)} unit QTY
          </p>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs font-medium text-[#475569]">
            Permintaan Barang ({activePeriodLabel})
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {formatNumber(kpi.permintaanReports)}
          </p>
          <p className="mt-1 font-mono text-xs text-[#475569] tabular-nums">
            {formatNumber(kpi.permintaanQty)} unit QTY
          </p>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs font-medium text-[#475569]">
            Total Unit QTY ({activePeriodLabel})
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(kpi.totalQty)}
          </p>
          <p className="mt-1 font-mono text-xs text-[#475569] tabular-nums">
            Rata-rata {formatNumber(kpi.avgQtyPerReport)} / laporan
          </p>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs font-medium text-[#475569]">
            Sales Melapor ({activePeriodLabel})
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(kpi.reportingSalesCount)}
          </p>
          <p className="mt-1 font-mono text-xs text-[#475569] tabular-nums">
            dari {formatNumber(activeSalesAccounts)} akun Sales aktif
          </p>
        </div>
      </section>

      {/* Strip Ringkas Katalog */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-md border border-[#E2E8F0] bg-white px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-[#475569]">Total Transaksi</span>
          <span className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(kpi.totalReports)}
          </span>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-white px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-[#475569]">Produk Aktif</span>
          <span className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(productSummary.activeProducts)} /{" "}
            {formatNumber(productSummary.totalProducts)}
          </span>
        </div>
        <div className="rounded-md border border-[#E2E8F0] bg-white px-3.5 py-2.5 flex items-center justify-between">
          <span className="text-xs text-[#475569]">Produk Berfoto</span>
          <span className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(productSummary.withPhotoCount)}
          </span>
        </div>
        <Link
          href="/admin"
          className="pressable rounded-md border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-[#0F766E] hover:bg-[#CCFBF1]/60"
        >
          <span className="inline-flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5" strokeWidth={1.75} />
            Buka Transaksi Live
          </span>
          <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
        </Link>
      </section>

      {/* Grafik Tren Harian (Penjualan vs Permintaan) */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-4">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Tren Harian Unit QTY
            </h2>
            <p className="text-xs text-[#475569]">
              Perbandingan unit Penjualan vs Permintaan Barang ({activePeriodLabel})
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-[#475569]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#0F766E]" />
              Penjualan
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#B45309]" />
              Permintaan Barang
            </span>
          </div>
        </div>

        {dailyTrend.rows.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#64748B]">
            Belum ada data transaksi pada periode ini.
          </div>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div className="flex min-w-[360px] items-end gap-1.5 sm:gap-2.5 h-48 pt-6 border-b border-[#E2E8F0]">
              {dailyTrend.rows.map((day) => {
                const salesPct = Math.round(
                  (day.penjualanQty / dailyTrend.maxVal) * 100
                );
                const reqPct = Math.round(
                  (day.permintaanQty / dailyTrend.maxVal) * 100
                );
                const showTick =
                  dailyTrend.rows.length <= 14 ||
                  dailyTrend.rows.indexOf(day) % 3 === 0 ||
                  dailyTrend.rows.indexOf(day) === dailyTrend.rows.length - 1;

                return (
                  <div
                    key={day.date}
                    className="flex flex-1 flex-col items-center h-full justify-end min-w-[18px]"
                    title={`${formatDateID(day.date)} — Penjualan: ${formatNumber(day.penjualanQty)} QTY, Permintaan: ${formatNumber(day.permintaanQty)} QTY (${day.reports} laporan)`}
                  >
                    <div className="flex h-full w-full max-w-[36px] items-end justify-center gap-0.5 sm:gap-1">
                      <div
                        className="w-1/2 rounded-t-[2px] bg-[#0F766E] transition-all duration-300"
                        style={{
                          height: day.penjualanQty > 0 ? `${Math.max(4, salesPct)}%` : "0%",
                        }}
                      />
                      <div
                        className="w-1/2 rounded-t-[2px] bg-[#B45309] transition-all duration-300"
                        style={{
                          height: day.permintaanQty > 0 ? `${Math.max(4, reqPct)}%` : "0%",
                        }}
                      />
                    </div>
                    <span className="mt-1.5 h-4 font-mono text-[10px] text-[#64748B] tabular-nums whitespace-nowrap">
                      {showTick ? formatShortDayLabel(day.date) : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Top Produk & Ringkasan Performa Sales */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Top Produk */}
        <div className="rounded-lg border border-[#E2E8F0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Produk Teratas (QTY)
              </h2>
              <p className="text-xs text-[#475569]">
                Periode {activePeriodLabel}
              </p>
            </div>
            <div className="inline-flex rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5">
              {(
                [
                  { key: "all", label: "Semua" },
                  { key: "penjualan", label: "Penjualan" },
                  { key: "permintaan_barang", label: "Permintaan" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRankMode(tab.key)}
                  className={cn(
                    "pressable h-7 rounded px-2 text-[11px] font-medium cursor-pointer",
                    rankMode === tab.key
                      ? "bg-white text-[#0F172A] border border-[#E2E8F0]"
                      : "text-[#475569] hover:text-[#0F172A]"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="p-4">
            {topProducts.rows.length === 0 ? (
              <div className="py-8 text-center">
                <Package
                  className="mx-auto h-6 w-6 text-[#94A3B8]"
                  strokeWidth={1.5}
                />
                <p className="mt-2 text-xs text-[#475569]">
                  Belum ada pergerakan produk pada periode ini.
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {topProducts.rows.map((item) => {
                  const pct = Math.max(
                    4,
                    Math.round((item.totalQty / topProducts.maxQty) * 100)
                  );
                  const isRequestDominant =
                    rankMode === "permintaan_barang" ||
                    (rankMode === "all" && item.permintaanQty > item.penjualanQty);
                  return (
                    <li key={item.product_id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span className="shrink-0 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#0F172A] tabular-nums">
                            {item.sku_baru}
                          </span>
                          <span className="truncate font-medium text-[#0F172A]">
                            {item.nama_produk}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono font-semibold text-[#0F172A] tabular-nums">
                          {formatNumber(item.totalQty)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-sm bg-[#F1F5F9]">
                        <div
                          className={cn(
                            "h-full rounded-sm transition-all duration-300",
                            isRequestDominant ? "bg-[#B45309]" : "bg-[#0F766E]"
                          )}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Ringkasan Performa Sales */}
        <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Ringkasan Input per Sales
              </h2>
              <p className="text-xs text-[#475569]">
                Periode {activePeriodLabel}
              </p>
            </div>
            <Link
              href="/admin/users"
              className="text-xs font-medium text-[#0F766E] hover:underline"
            >
              Kelola Akun
            </Link>
          </div>

          {salesRanking.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-[#475569]">
              Belum ada laporan dari Sales pada periode ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-medium text-[#475569]">
                    <th className="px-4 py-2.5">Nama Sales</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">
                      Penjualan
                    </th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">
                      Permintaan
                    </th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">
                      Total QTY
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {salesRanking.map((row) => (
                    <tr key={row.sales_user_id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-[#0F172A]">
                          {row.sales_name}
                        </p>
                        <p className="text-[11px] text-[#64748B] tabular-nums">
                          Terakhir: {formatDateTimeWIB(row.lastCreatedAt)}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[#0F766E] tabular-nums">
                        {formatNumber(row.penjualanReports)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[#B45309] tabular-nums">
                        {formatNumber(row.permintaanReports)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#0F172A] tabular-nums">
                        {formatNumber(row.totalQty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Log Aktivitas Terbaru */}
      <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="border-b border-[#E2E8F0] px-4 py-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            Aktivitas Admin Terbaru
          </h2>
          <p className="text-xs text-[#475569]">
            Rekam jejak dari tabel audit_logs (edit/hapus transaksi, produk, dan akun).
          </p>
        </div>

        {auditLogs.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-[#64748B]">
            Belum ada catatan perubahan admin.
          </div>
        ) : (
          <ul className="divide-y divide-[#E2E8F0]">
            {auditLogs.map((log) => {
              const info = describeAuditAction(log, actorMap);
              return (
                <li key={log.id}>
                  <Link
                    href={info.href}
                    className="flex flex-col gap-1 px-4 py-2.5 transition-colors hover:bg-[#F8FAFC] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge variant={info.badgeVariant} className="shrink-0">
                        {info.label}
                      </Badge>
                      <span className="truncate text-xs text-[#0F172A]">
                        {info.detail}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[#64748B] tabular-nums">
                      {formatDateTimeWIB(log.created_at)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
