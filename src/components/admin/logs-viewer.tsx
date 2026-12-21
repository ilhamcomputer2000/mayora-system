"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ExternalLink,
  Eye,
  Globe,
  Laptop,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  TimerOff,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatDateTimeWIB, toDateWIB } from "@/lib/date";
import { formatDeviceLabel } from "@/lib/device-info";
import { usePageVisible } from "@/lib/use-page-visible";
import { cn, formatNumber, normalizeSearch } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  TablePagination,
  paginateItems,
  type PageSize,
} from "@/components/ui/table-pagination";
import type { AuditLog, Json, UserRole } from "@/types/database";

type LogCategory = "all" | "login" | "logout" | "timeout" | "activity";

interface ProfileMini {
  id: string;
  full_name: string;
  role: UserRole;
}

function asRecord(value: Json | null | undefined): Record<string, Json> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, Json>;
}

function pickStr(
  obj: Record<string, Json> | null,
  key: string
): string | null {
  const val = obj?.[key];
  return typeof val === "string" && val.trim() ? val.trim() : null;
}

function pickNum(
  obj: Record<string, Json> | null,
  key: string
): number | null {
  const val = obj?.[key];
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

function getActionMeta(
  log: AuditLog,
  actorName: string
): {
  category: Exclude<LogCategory, "all">;
  label: string;
  badgeVariant: "sales" | "request" | "danger" | "neutral" | "success" | "dark";
  description: string;
} {
  const after = asRecord(log.after_data);
  const before = asRecord(log.before_data);
  const meta = asRecord(after?.meta);

  switch (log.action) {
    case "USER_LOGIN":
      return {
        category: "login",
        label: "Login",
        badgeVariant: "success",
        description: `${actorName} masuk ke aplikasi`,
      };
    case "USER_LOGOUT":
      return {
        category: "logout",
        label: "Logout Manual",
        badgeVariant: "neutral",
        description: `${actorName} keluar sendiri lewat tombol Keluar`,
      };
    case "USER_LOGOUT_TIMEOUT": {
      const limit = pickStr(meta, "idle_limit");
      return {
        category: "timeout",
        label: "Logout Sesi (Idle)",
        badgeVariant: "danger",
        description: `${actorName} otomatis keluar karena tidak aktif${
          limit ? ` (${limit})` : ""
        }`,
      };
    }
    case "SUBMIT_TRX": {
      const t = pickStr(meta, "type");
      const sku = pickNum(meta, "total_sku");
      const qty = pickNum(meta, "total_qty");
      const label = t === "penjualan" ? "Input Penjualan" : "Input Permintaan";
      return {
        category: "activity",
        label,
        badgeVariant: t === "penjualan" ? "sales" : "request",
        description: `${actorName} mengirim ${label.toLowerCase()}${
          sku !== null && qty !== null ? ` (${sku} SKU, ${qty} QTY)` : ""
        }`,
      };
    }
    case "UPDATE_TRX": {
      const trx = asRecord(after?.transaction);
      const salesName = pickStr(trx, "sales_name_snapshot") ?? "Sales";
      return {
        category: "activity",
        label: "Edit Transaksi",
        badgeVariant: "neutral",
        description: `${actorName} mengubah transaksi milik ${salesName}`,
      };
    }
    case "DELETE_TRX": {
      const trx = asRecord(before?.transaction);
      const salesName = pickStr(trx, "sales_name_snapshot") ?? "Sales";
      return {
        category: "activity",
        label: "Hapus Transaksi",
        badgeVariant: "danger",
        description: `${actorName} menghapus transaksi milik ${salesName}`,
      };
    }
    case "FULFILL_REQUEST": {
      const salesName = pickStr(after, "sales_name_snapshot") ?? "Sales";
      return {
        category: "activity",
        label: "Selesaikan Permintaan",
        badgeVariant: "success",
        description: `${actorName} menyelesaikan permintaan barang ${salesName}`,
      };
    }
    case "CREATE_PRODUCT":
      return {
        category: "activity",
        label: "Tambah Produk",
        badgeVariant: "sales",
        description: `${actorName} menambah produk ${pickStr(after, "nama_produk") ?? ""}`.trim(),
      };
    case "UPDATE_PRODUCT":
      return {
        category: "activity",
        label: "Edit Produk",
        badgeVariant: "neutral",
        description: `${actorName} memperbarui produk ${pickStr(after, "nama_produk") ?? pickStr(before, "nama_produk") ?? ""}`.trim(),
      };
    case "DELETE_PRODUCT":
      return {
        category: "activity",
        label: "Hapus Produk",
        badgeVariant: "danger",
        description: `${actorName} menghapus produk ${pickStr(before, "nama_produk") ?? ""}`.trim(),
      };
    case "ACTIVATE_PRODUCT":
      return {
        category: "activity",
        label: "Aktifkan Produk",
        badgeVariant: "success",
        description: `${actorName} mengaktifkan produk di katalog`,
      };
    case "DEACTIVATE_PRODUCT":
      return {
        category: "activity",
        label: "Nonaktifkan Produk",
        badgeVariant: "request",
        description: `${actorName} menonaktifkan produk dari katalog Sales`,
      };
    case "IMPORT_PRODUCTS":
      return {
        category: "activity",
        label: "Import Produk",
        badgeVariant: "sales",
        description: `${actorName} mengimpor ${pickNum(after, "created") ?? 0} produk (${pickStr(after, "file_name") ?? "Excel"})`,
      };
    case "CREATE_USER":
      return {
        category: "activity",
        label: "Tambah Akun",
        badgeVariant: "sales",
        description: `${actorName} membuat akun ${pickStr(after, "full_name") ?? ""}`.trim(),
      };
    case "UPDATE_USER":
      return {
        category: "activity",
        label: "Edit Akun",
        badgeVariant: "neutral",
        description: `${actorName} memperbarui akun ${pickStr(after, "full_name") ?? pickStr(before, "full_name") ?? ""}`.trim(),
      };
    case "UPDATE_USER_PASSWORD":
      return {
        category: "activity",
        label: "Reset Password",
        badgeVariant: "request",
        description: `${actorName} mereset password ${pickStr(after, "full_name") ?? pickStr(before, "full_name") ?? "akun"}`,
      };
    case "DELETE_USER":
      return {
        category: "activity",
        label: "Hapus Akun",
        badgeVariant: "danger",
        description: `${actorName} menghapus akun ${pickStr(before, "full_name") ?? ""}`.trim(),
      };
    case "IMPORT_USERS":
      return {
        category: "activity",
        label: "Import Akun",
        badgeVariant: "sales",
        description: `${actorName} mengimpor ${pickNum(after, "created") ?? 0} akun (${pickStr(after, "file_name") ?? "Excel"})`,
      };
    case "UPDATE_SALES_LIMIT":
      return {
        category: "activity",
        label: "Atur Limit Sales",
        badgeVariant: "neutral",
        description: `${actorName} mengatur limit ${pickStr(after, "full_name") ?? "Sales"} menjadi Rp ${formatNumber(pickNum(after, "limit_amount") ?? 0)}`,
      };
    case "BULK_UPDATE_SALES_LIMIT":
      return {
        category: "activity",
        label: "Atur Limit Massal",
        badgeVariant: "neutral",
        description: `${actorName} mengatur limit ${pickNum(after, "updated_count") ?? 0} akun Sales menjadi Rp ${formatNumber(pickNum(after, "limit_amount") ?? 0)}`,
      };
    default:
      return {
        category: "activity",
        label: log.action,
        badgeVariant: "neutral",
        description: `${actorName} melakukan aktivitas pada ${log.entity_type}`,
      };
  }
}

function getDeviceIcon(deviceType: string | null) {
  if (deviceType === "Mobile") return Smartphone;
  if (deviceType === "Tablet") return Tablet;
  return Laptop;
}

export function LogsViewer({
  initialLogs,
  profiles,
}: {
  initialLogs: AuditLog[];
  profiles: ProfileMini[];
}) {
  const [logs, setLogs] = useState<AuditLog[]>(initialLogs);
  const [category, setCategory] = useState<LogCategory>("all");
  const [search, setSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [refreshing, setRefreshing] = useState(false);
  const [realtimeState, setRealtimeState] = useState<
    "connecting" | "live" | "disconnected"
  >("connecting");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detailLog, setDetailLog] = useState<AuditLog | null>(null);
  const isPageVisible = usePageVisible();
  const hasMountedRef = useRef(false);

  const profileMap = useMemo(() => {
    const map = new Map<string, ProfileMini>();
    for (const p of profiles) map.set(p.id, p);
    return map;
  }, [profiles]);

  const enrichedLogs = useMemo(() => {
    return logs.map((log) => {
      const after = asRecord(log.after_data);
      const profile = log.actor_id ? profileMap.get(log.actor_id) : undefined;
      const actorName =
        profile?.full_name ?? pickStr(after, "full_name") ?? "Sistem";
      const actorRole =
        profile?.role ??
        (pickStr(after, "role") === "admin" ? "admin" : pickStr(after, "role") === "user" ? "user" : null);
      const actorEmail = pickStr(after, "email");
      const actionMeta = getActionMeta(log, actorName);

      const deviceType = pickStr(after, "device_type");
      const deviceBrand = pickStr(after, "device_brand");
      const deviceModel = pickStr(after, "device_model");
      const osName = pickStr(after, "os_name");
      const osVersion = pickStr(after, "os_version");
      const browserName = pickStr(after, "browser_name");
      const browserVersion = pickStr(after, "browser_version");
      const ip = pickStr(after, "ip");
      const location = pickStr(after, "location");
      const rawLocationSource = pickStr(after, "location_source");
      const locationSource: "gps" | "ip" | null =
        rawLocationSource === "gps"
          ? "gps"
          : rawLocationSource === "ip"
            ? "ip"
            : location
              ? "ip"
              : null;
      const locationAddress = pickStr(after, "location_address");
      const locationLat = pickNum(after, "location_lat");
      const locationLng = pickNum(after, "location_lng");
      const locationAccuracyM = pickNum(after, "location_accuracy_m");
      const screen = pickStr(after, "screen");
      const dpr = pickNum(after, "device_dpr");
      const userAgent = pickStr(after, "user_agent");
      const deviceLabel = formatDeviceLabel(
        deviceBrand,
        deviceModel,
        screen,
        dpr
      );

      const dateWib = toDateWIB(log.created_at);

      return {
        log,
        actorName,
        actorRole,
        actorEmail,
        actionMeta,
        deviceType,
        deviceBrand,
        deviceModel,
        deviceLabel,
        osName,
        osVersion,
        browserName,
        browserVersion,
        ip,
        location,
        locationSource,
        locationAddress,
        locationLat,
        locationLng,
        locationAccuracyM,
        screen,
        dpr,
        userAgent,
        dateWib,
      };
    });
  }, [logs, profileMap]);

  const counts = useMemo(() => {
    let login = 0;
    let logout = 0;
    let timeout = 0;
    let activity = 0;
    for (const row of enrichedLogs) {
      if (row.actionMeta.category === "login") login += 1;
      else if (row.actionMeta.category === "logout") logout += 1;
      else if (row.actionMeta.category === "timeout") timeout += 1;
      else activity += 1;
    }
    return { login, logout, timeout, activity };
  }, [enrichedLogs]);

  const filteredRows = useMemo(() => {
    const q = normalizeSearch(search);
    return enrichedLogs.filter((row) => {
      if (category !== "all" && row.actionMeta.category !== category) {
        return false;
      }
      if (fromDate && row.dateWib < fromDate) return false;
      if (toDate && row.dateWib > toDate) return false;
      if (!q) return true;

      const haystack = normalizeSearch(
        [
          row.actorName,
          row.actorEmail ?? "",
          row.actionMeta.label,
          row.actionMeta.description,
          row.deviceType ?? "",
          row.deviceBrand ?? "",
          row.deviceModel ?? "",
          row.deviceLabel ?? "",
          row.osName ?? "",
          row.osVersion ?? "",
          row.browserName ?? "",
          row.browserVersion ?? "",
          row.ip ?? "",
          row.location ?? "",
          row.locationAddress ?? "",
          row.locationSource ?? "",
        ].join(" ")
      );
      return haystack.includes(q);
    });
  }, [enrichedLogs, category, search, fromDate, toDate]);

  const { pageItems, safePage } = useMemo(
    () => paginateItems(filteredRows, page, pageSize),
    [filteredRows, page, pageSize]
  );

  const fetchLatestLogs = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setRefreshing(true);
    setErrorMsg(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) {
        if (showSpinner) setErrorMsg(error.message);
        return;
      }
      if (data) setLogs(data as AuditLog[]);
    } finally {
      if (showSpinner) setRefreshing(false);
    }
  }, []);

  const handleRefresh = useCallback(
    () => fetchLatestLogs(true),
    [fetchLatestLogs]
  );

  // Langganan Supabase Realtime ke public.audit_logs (auto-pause saat tab tersembunyi)
  useEffect(() => {
    if (!isPageVisible) return;

    const supabase = createClient();
    const resumeTimer = hasMountedRef.current
      ? setTimeout(() => {
          void fetchLatestLogs(false);
        }, 150)
      : null;
    hasMountedRef.current = true;

    const channel = supabase
      .channel("admin-audit-logs-live")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "audit_logs" },
        (payload) => {
          const incoming = payload.new as AuditLog | undefined;
          if (!incoming?.id) return;
          setLogs((prev) => {
            if (prev.some((row) => row.id === incoming.id)) return prev;
            return [incoming, ...prev].slice(0, 500);
          });
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeState("live");
        } else if (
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
      if (resumeTimer) clearTimeout(resumeTimer);
      void supabase.removeChannel(channel);
    };
  }, [fetchLatestLogs, isPageVisible]);

  const activeDetail = useMemo(
    () =>
      detailLog
        ? enrichedLogs.find((r) => r.log.id === detailLog.id) ?? null
        : null,
    [detailLog, enrichedLogs]
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-[#0F172A]">
              Logs Aktivitas &amp; Sesi
            </h1>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium",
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
            Data otomatis terbarui saat ada login, logout, atau aktivitas akun baru.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="h-10 self-start sm:self-auto"
          onClick={() => void handleRefresh()}
          disabled={refreshing}
        >
          <RefreshCw
            className={cn("h-4 w-4", refreshing && "animate-spin")}
            strokeWidth={1.75}
          />
          Segarkan
        </Button>
      </div>

      {errorMsg && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal menyegarkan logs: {errorMsg}
        </div>
      )}

      {/* KPI Ringkas */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <LogIn className="h-3.5 w-3.5 text-[#15803D]" strokeWidth={1.75} />
            Login
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#15803D] tabular-nums">
            {formatNumber(counts.login)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <LogOut className="h-3.5 w-3.5 text-[#475569]" strokeWidth={1.75} />
            Logout Manual
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(counts.logout)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <TimerOff className="h-3.5 w-3.5 text-[#BE123C]" strokeWidth={1.75} />
            Logout Sesi (Idle)
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#BE123C] tabular-nums">
            {formatNumber(counts.timeout)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <Globe className="h-3.5 w-3.5 text-[#0F766E]" strokeWidth={1.75} />
            Aktivitas Lain
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F766E] tabular-nums">
            {formatNumber(counts.activity)}
          </p>
        </div>
      </section>

      {/* Catatan keterbatasan teknis browser */}
      <p className="rounded-md border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-[11px] text-[#475569]">
        Catatan: Lokasi memakai <strong>GPS browser (opsional)</strong> jika diizinkan pengguna untuk login &amp; kirim laporan. Jika ditolak/tidak tersedia, pengguna tetap bisa login dan lokasi otomatis fallback ke <strong>perkiraan alamat IP</strong> (bisa berbeda kota, misal IP Tangerang terbaca Jakarta).
      </p>

      {/* Filter Toolbar */}
      <section className="space-y-2.5 rounded-lg border border-[#E2E8F0] bg-white p-3.5">
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              strokeWidth={1.75}
            />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari akun, IP, lokasi, perangkat, OS, browser, atau aksi..."
              className="h-10 pl-9 pr-9"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setPage(1);
                }}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            )}
          </div>
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            aria-label="Tanggal mulai"
            className="h-10 px-2.5 text-xs tabular-nums"
          />
          <Input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            aria-label="Tanggal akhir"
            className="h-10 px-2.5 text-xs tabular-nums"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: `Semua (${enrichedLogs.length})` },
              { key: "login", label: `Login (${counts.login})` },
              { key: "logout", label: `Logout Manual (${counts.logout})` },
              { key: "timeout", label: `Logout Sesi (${counts.timeout})` },
              { key: "activity", label: `Aktivitas (${counts.activity})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setCategory(tab.key);
                setPage(1);
              }}
              className={cn(
                "h-8 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer tabular-nums",
                category === tab.key
                  ? "border-[#0F172A] bg-[#0F172A] text-white"
                  : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {/* Tabel Logs */}
      <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-medium text-[#475569]">
                <th className="px-3 py-3 whitespace-nowrap">Waktu (WIB)</th>
                <th className="px-3 py-3 whitespace-nowrap">Akun</th>
                <th className="px-3 py-3 whitespace-nowrap">Aktivitas</th>
                <th className="px-3 py-3 whitespace-nowrap">Perangkat</th>
                <th className="px-3 py-3 whitespace-nowrap">OS / Browser</th>
                <th className="px-3 py-3 whitespace-nowrap">IP / Lokasi</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {pageItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-sm text-[#475569]"
                  >
                    Belum ada log aktivitas yang sesuai dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                pageItems.map((row) => {
                  const DeviceIcon = getDeviceIcon(row.deviceType);
                  return (
                    <tr key={row.log.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-3 font-mono text-[11px] text-[#475569] tabular-nums whitespace-nowrap">
                        {formatDateTimeWIB(row.log.created_at)}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-[#0F172A]">
                          {row.actorName}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {row.actorRole === "admin"
                            ? "Admin"
                            : row.actorRole === "user"
                              ? "Sales"
                              : "-"}
                          {row.actorEmail ? ` · ${row.actorEmail}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={row.actionMeta.badgeVariant}>
                          {row.actionMeta.label}
                        </Badge>
                        <p className="mt-1 max-w-[260px] text-[11px] text-[#475569]">
                          {row.actionMeta.description}
                        </p>
                      </td>
                      <td className="px-3 py-3">
                        {row.deviceType ? (
                          <div className="flex items-start gap-1.5">
                            <DeviceIcon
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#64748B]"
                              strokeWidth={1.75}
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-[#0F172A]">
                                {row.deviceType}
                              </p>
                              <p className="max-w-[180px] text-[11px] text-[#64748B]">
                                {row.deviceLabel || "-"}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#94A3B8]">-</span>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {row.osName || row.browserName ? (
                          <div>
                            <p className="text-[#0F172A]">
                              {[row.osName, row.osVersion]
                                .filter(Boolean)
                                .join(" ") || "-"}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {[row.browserName, row.browserVersion]
                                .filter(Boolean)
                                .join(" ") || "-"}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[#94A3B8]">-</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        {row.ip || row.location ? (
                          <div className="space-y-0.5">
                            <p className="font-mono text-[11px] text-[#0F172A] tabular-nums">
                              {row.ip ?? "-"}
                            </p>
                            <div className="flex items-start gap-1 text-[11px] text-[#64748B]">
                              <MapPin
                                className={cn(
                                  "mt-0.5 h-3 w-3 shrink-0",
                                  row.locationSource === "gps"
                                    ? "text-[#15803D]"
                                    : "text-[#64748B]"
                                )}
                                strokeWidth={1.75}
                              />
                              <span className="max-w-[200px]">
                                {row.location ?? "-"}
                                {row.locationSource && (
                                  <span
                                    className={cn(
                                      "ml-1 inline-block rounded border px-1 py-0 text-[9px] font-semibold uppercase tracking-wide",
                                      row.locationSource === "gps"
                                        ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
                                        : "border-[#E2E8F0] bg-[#F1F5F9] text-[#64748B]"
                                    )}
                                  >
                                    {row.locationSource}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#94A3B8]">-</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 px-0"
                          onClick={() => setDetailLog(row.log)}
                          aria-label="Lihat detail log"
                        >
                          <Eye className="h-4 w-4" strokeWidth={1.75} />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* List Mobile */}
        <ul className="divide-y divide-[#E2E8F0] md:hidden">
          {pageItems.length === 0 ? (
            <li className="px-4 py-10 text-center text-sm text-[#475569]">
              Belum ada log aktivitas yang sesuai.
            </li>
          ) : (
            pageItems.map((row) => (
              <li key={row.log.id} className="space-y-2 px-3.5 py-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <Badge variant={row.actionMeta.badgeVariant}>
                      {row.actionMeta.label}
                    </Badge>
                    <p className="font-semibold text-[#0F172A]">
                      {row.actorName}
                    </p>
                    <p className="text-[11px] text-[#475569]">
                      {row.actionMeta.description}
                    </p>
                    <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      {formatDateTimeWIB(row.log.created_at)}
                    </p>
                    {(row.deviceType || row.ip || row.location) && (
                      <p className="text-[11px] text-[#475569]">
                        {[
                          row.deviceType,
                          row.deviceLabel,
                          row.osName && `${row.osName} ${row.osVersion ?? ""}`.trim(),
                          row.browserName,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        {row.ip ? ` · IP ${row.ip}` : ""}
                        {row.location
                          ? ` · ${row.location}${row.locationSource ? ` (${row.locationSource.toUpperCase()})` : ""}`
                          : ""}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 w-9 shrink-0 px-0"
                    onClick={() => setDetailLog(row.log)}
                    aria-label="Lihat detail log"
                  >
                    <Eye className="h-4 w-4" strokeWidth={1.75} />
                  </Button>
                </div>
              </li>
            ))
          )}
        </ul>

        <TablePagination
          totalItems={filteredRows.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="log"
        />
      </section>

      {/* Modal Detail Log */}
      <Dialog
        open={Boolean(activeDetail)}
        onOpenChange={(o) => !o && setDetailLog(null)}
      >
        <DialogContent className="max-w-lg">
          {activeDetail && (
            <>
              <DialogHeader>
                <div className="mb-1 flex items-center gap-2">
                  <Badge variant={activeDetail.actionMeta.badgeVariant}>
                    {activeDetail.actionMeta.label}
                  </Badge>
                </div>
                <DialogTitle>{activeDetail.actorName}</DialogTitle>
                <DialogDescription className="tabular-nums">
                  {formatDateTimeWIB(activeDetail.log.created_at)} ·{" "}
                  {activeDetail.actionMeta.description}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-xs">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <div>
                    <dt className="text-[#64748B]">Jenis Perangkat</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {activeDetail.deviceType ?? "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Merek / Tipe</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {activeDetail.deviceLabel ?? "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Sistem Operasi</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {[activeDetail.osName, activeDetail.osVersion]
                        .filter(Boolean)
                        .join(" ") || "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Browser</dt>
                    <dd className="font-medium text-[#0F172A]">
                      {[activeDetail.browserName, activeDetail.browserVersion]
                        .filter(Boolean)
                        .join(" ") || "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Alamat IP</dt>
                    <dd className="font-mono font-medium text-[#0F172A] tabular-nums">
                      {activeDetail.ip ?? "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">
                      {activeDetail.locationSource === "gps"
                        ? "Lokasi (GPS)"
                        : "Perkiraan Lokasi (IP)"}
                    </dt>
                    <dd className="font-medium text-[#0F172A]">
                      {activeDetail.location ?? "-"}
                      {activeDetail.locationSource && (
                        <span
                          className={cn(
                            "ml-1.5 inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                            activeDetail.locationSource === "gps"
                              ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
                              : "border-[#E2E8F0] bg-[#F1F5F9] text-[#475569]"
                          )}
                        >
                          {activeDetail.locationSource === "gps"
                            ? "GPS"
                            : "Perkiraan IP"}
                        </span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Resolusi Layar</dt>
                    <dd className="font-mono text-[#0F172A] tabular-nums">
                      {activeDetail.screen
                        ? `${activeDetail.screen}${
                            activeDetail.dpr ? ` (@${activeDetail.dpr}x)` : ""
                          }`
                        : "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#64748B]">Kode Action</dt>
                    <dd className="font-mono text-[#0F172A]">
                      {activeDetail.log.action}
                    </dd>
                  </div>
                </dl>

                {(activeDetail.locationAddress ||
                  (activeDetail.locationLat !== null &&
                    activeDetail.locationLng !== null)) && (
                  <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    {activeDetail.locationAddress && (
                      <div>
                        <p className="font-medium text-[#475569]">
                          Alamat Lengkap (GPS)
                        </p>
                        <p className="mt-0.5 text-[#0F172A]">
                          {activeDetail.locationAddress}
                        </p>
                      </div>
                    )}
                    {activeDetail.locationLat !== null &&
                      activeDetail.locationLng !== null && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <span className="font-mono text-[11px] text-[#475569] tabular-nums">
                            {activeDetail.locationLat},{" "}
                            {activeDetail.locationLng}
                            {activeDetail.locationAccuracyM !== null
                              ? ` (±${activeDetail.locationAccuracyM} m)`
                              : ""}
                          </span>
                          <a
                            href={`https://www.google.com/maps?q=${activeDetail.locationLat},${activeDetail.locationLng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0F766E] hover:bg-[#F0FDFA]"
                          >
                            <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                            Buka di Google Maps
                          </a>
                        </div>
                      )}
                  </div>
                )}

                {activeDetail.userAgent && (
                  <div className="space-y-1">
                    <p className="font-medium text-[#475569]">User-Agent</p>
                    <p className="break-all rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2 font-mono text-[10px] text-[#475569]">
                      {activeDetail.userAgent}
                    </p>
                  </div>
                )}

                {activeDetail.log.after_data && (
                  <div className="space-y-1">
                    <p className="font-medium text-[#475569]">Data Tambahan</p>
                    <pre className="max-h-40 overflow-auto rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2 font-mono text-[10px] text-[#0F172A]">
                      {JSON.stringify(activeDetail.log.after_data, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
