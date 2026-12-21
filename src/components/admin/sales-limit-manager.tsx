"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { formatDateTimeWIB } from "@/lib/date";
import type { SalesLimitRow } from "@/lib/sales-limits";
import { createClient } from "@/lib/supabase/client";
import { usePageVisible } from "@/lib/use-page-visible";
import { cn, formatNumber, formatRupiah, normalizeSearch } from "@/lib/utils";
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
import { Textarea } from "@/components/ui/textarea";

type FilterMode = "all" | "configured" | "unconfigured" | "active" | "inactive";

const LIMIT_PRESETS = [250_000, 500_000, 750_000, 1_000_000, 1_500_000, 2_000_000];

export function SalesLimitManager({
  initialRows,
  initialSchemaMissing,
}: {
  initialRows: SalesLimitRow[];
  initialSchemaMissing: boolean;
}) {
  const instanceId = useId();
  const isPageVisible = usePageVisible();
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMountedRef = useRef(false);

  const [rows, setRows] = useState<SalesLimitRow[]>(initialRows);
  const [schemaMissing, setSchemaMissing] = useState(initialSchemaMissing);
  const [realtimeState, setRealtimeState] = useState<
    "connecting" | "live" | "disconnected"
  >("connecting");
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [feedback, setFeedback] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);

  // Selection for bulk limit assignment
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  // Edit single modal
  const [editTarget, setEditTarget] = useState<SalesLimitRow | null>(null);
  const [editAmountInput, setEditAmountInput] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Bulk edit modal
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkAmountInput, setBulkAmountInput] = useState("");
  const [bulkNotes, setBulkNotes] = useState("");
  const [bulkApplyNotes, setBulkApplyNotes] = useState(false);
  const [savingBulk, setSavingBulk] = useState(false);

  const loadRows = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const res = await fetch("/api/admin/sales-limits", { cache: "no-store" });
      const json = (await res.json()) as {
        rows?: SalesLimitRow[];
        schemaMissing?: boolean;
        error?: string;
      };
      if (!res.ok) {
        if (!silent) {
          setFeedback({
            kind: "error",
            text: json.error ?? "Gagal memuat data limit penjualan sales.",
          });
        }
        return;
      }
      if (Array.isArray(json.rows)) setRows(json.rows);
      setSchemaMissing(Boolean(json.schemaMissing));
    } catch {
      if (!silent) {
        setFeedback({
          kind: "error",
          text: "Koneksi gagal saat memuat data limit penjualan sales.",
        });
      }
    } finally {
      if (!silent) setRefreshing(false);
    }
  }, []);

  // Realtime sync on sales_limits & profiles
  useEffect(() => {
    if (!isPageVisible) return;

    const supabase = createClient();
    const resumeTimer = hasMountedRef.current
      ? setTimeout(() => {
          void loadRows(true);
        }, 150)
      : null;
    hasMountedRef.current = true;

    const scheduleRefresh = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        void loadRows(true);
      }, 300);
    };

    const channelName = `admin-sales-limits-${instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sales_limits" },
        scheduleRefresh
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        scheduleRefresh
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
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [instanceId, isPageVisible, loadRows]);

  const counts = useMemo(() => {
    let configured = 0;
    let unconfigured = 0;
    let active = 0;
    let inactive = 0;
    let totalQuota = 0;
    for (const r of rows) {
      if (r.limit_amount > 0) {
        configured += 1;
        totalQuota += r.limit_amount;
      } else {
        unconfigured += 1;
      }
      if (r.is_active) active += 1;
      else inactive += 1;
    }
    return { configured, unconfigured, active, inactive, totalQuota };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = normalizeSearch(search);
    return rows.filter((r) => {
      if (filterMode === "configured" && r.limit_amount <= 0) return false;
      if (filterMode === "unconfigured" && r.limit_amount > 0) return false;
      if (filterMode === "active" && !r.is_active) return false;
      if (filterMode === "inactive" && r.is_active) return false;
      if (!q) return true;
      const haystack = normalizeSearch(
        `${r.full_name} ${r.email ?? ""} ${r.notes ?? ""}`
      );
      return haystack.includes(q);
    });
  }, [rows, filterMode, search]);

  const { pageItems, safePage } = useMemo(
    () => paginateItems(filteredRows, page, pageSize),
    [filteredRows, page, pageSize]
  );

  const selectedRows = useMemo(
    () => filteredRows.filter((r) => selectedIds.has(r.sales_user_id)),
    [filteredRows, selectedIds]
  );

  const allPageSelected =
    pageItems.length > 0 &&
    pageItems.every((r) => selectedIds.has(r.sales_user_id));
  const somePageSelected =
    pageItems.some((r) => selectedIds.has(r.sales_user_id)) && !allPageSelected;
  const allFilteredSelected =
    filteredRows.length > 0 && selectedRows.length === filteredRows.length;

  function clearSelection() {
    setSelectedIds(new Set());
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const r of pageItems) next.delete(r.sales_user_id);
      } else {
        for (const r of pageItems) next.add(r.sales_user_id);
      }
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedIds(new Set(filteredRows.map((r) => r.sales_user_id)));
  }

  function parseAmount(raw: string): number {
    const digitsOnly = raw.replace(/[^\d]/g, "");
    if (!digitsOnly) return 0;
    const num = Number(digitsOnly);
    return Number.isFinite(num) ? Math.min(1_000_000_000, Math.floor(num)) : 0;
  }

  function openEdit(row: SalesLimitRow) {
    setEditTarget(row);
    setEditAmountInput(row.limit_amount > 0 ? String(Math.round(row.limit_amount)) : "");
    setEditNotes(row.notes ?? "");
    setFeedback(null);
  }

  async function handleSaveSingle() {
    if (!editTarget || savingEdit) return;
    const amount = parseAmount(editAmountInput);
    setSavingEdit(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/sales-limits", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sales_user_id: editTarget.sales_user_id,
          limit_amount: amount,
          notes: editNotes.trim() || null,
        }),
      });
      const json = (await res.json()) as {
        limit?: {
          sales_user_id: string;
          limit_amount: number;
          notes: string | null;
          limit_updated_at: string;
        };
        error?: string;
      };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal menyimpan limit penjualan.",
        });
        return;
      }

      if (json.limit) {
        setRows((prev) =>
          prev.map((r) =>
            r.sales_user_id === json.limit!.sales_user_id
              ? {
                  ...r,
                  limit_amount: json.limit!.limit_amount,
                  notes: json.limit!.notes,
                  limit_updated_at: json.limit!.limit_updated_at,
                }
              : r
          )
        );
      }

      const savedName = editTarget.full_name;
      setEditTarget(null);
      setFeedback({
        kind: "success",
        text:
          amount > 0
            ? `Limit penjualan ${savedName} diperbarui menjadi ${formatRupiah(amount)}.`
            : `Limit penjualan ${savedName} direset (belum diatur).`,
      });
    } catch {
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat menyimpan limit penjualan.",
      });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleResetSingle(row: SalesLimitRow) {
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/sales-limits", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sales_user_id: row.sales_user_id,
          limit_amount: 0,
          notes: null,
        }),
      });
      const json = (await res.json()) as {
        limit?: {
          sales_user_id: string;
          limit_amount: number;
          notes: string | null;
          limit_updated_at: string;
        };
        error?: string;
      };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal mereset limit penjualan.",
        });
        return;
      }
      if (json.limit) {
        setRows((prev) =>
          prev.map((r) =>
            r.sales_user_id === row.sales_user_id
              ? {
                  ...r,
                  limit_amount: 0,
                  notes: null,
                  limit_updated_at: json.limit!.limit_updated_at,
                }
              : r
          )
        );
      }
      setFeedback({
        kind: "success",
        text: `Limit penjualan ${row.full_name} berhasil direset.`,
      });
    } catch {
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat mereset limit penjualan.",
      });
    }
  }

  async function handleSaveBulk() {
    if (selectedRows.length === 0 || savingBulk) return;
    const amount = parseAmount(bulkAmountInput);
    setSavingBulk(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/sales-limits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sales_user_ids: selectedRows.map((r) => r.sales_user_id),
          limit_amount: amount,
          ...(bulkApplyNotes ? { notes: bulkNotes.trim() || null } : {}),
        }),
      });
      const json = (await res.json()) as {
        updatedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal menyimpan limit penjualan massal.",
        });
        return;
      }
      setBulkOpen(false);
      clearSelection();
      setBulkAmountInput("");
      setBulkNotes("");
      setBulkApplyNotes(false);
      setFeedback({
        kind: "success",
        text: `Limit penjualan ${json.updatedCount ?? selectedRows.length} akun Sales diperbarui menjadi ${
          amount > 0 ? formatRupiah(amount) : "Belum diatur (Rp 0)"
        }.`,
      });
      await loadRows(true);
    } catch {
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat menyimpan limit penjualan massal.",
      });
    } finally {
      setSavingBulk(false);
    }
  }

  const editPreviewAmount = parseAmount(editAmountInput);
  const bulkPreviewAmount = parseAmount(bulkAmountInput);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-[#0F172A]">
              Mapping Limit Penjualan Sales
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
            Atur limit penjualan tiap akun Sales. Nominal ini langsung tampil secara realtime di tab Permintaan Barang milik Sales.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="h-10 self-start sm:self-auto"
          onClick={() => void loadRows(false)}
          disabled={refreshing}
        >
          <RefreshCw
            className={cn("h-4 w-4", refreshing && "animate-spin")}
            strokeWidth={1.75}
          />
          Segarkan
        </Button>
      </div>

      {schemaMissing && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <div className="space-y-1">
            <p className="font-semibold">
              Tabel mapping limit belum tersedia di database Supabase.
            </p>
            <p>
              Jalankan file migrasi{" "}
              <code className="rounded bg-white/80 px-1 py-0.5 font-mono text-[11px]">
                supabase/migrations/0015_sales_limits.sql
              </code>{" "}
              di <strong>Supabase Dashboard → SQL Editor</strong> agar nominal limit bisa disimpan dan tampil di akun Sales.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={cn(
            "flex items-start justify-between gap-2 rounded-md border p-3 text-sm",
            feedback.kind === "error"
              ? "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]"
              : "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
          )}
        >
          <div className="flex items-start gap-2">
            {feedback.kind === "error" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup pesan"
            className="cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* KPI Ringkas */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <Users className="h-3.5 w-3.5 text-[#475569]" strokeWidth={1.75} />
            Total Akun Sales
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(rows.length)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" strokeWidth={1.75} />
            Sudah Diatur Limit
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#15803D] tabular-nums">
            {formatNumber(counts.configured)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <AlertTriangle className="h-3.5 w-3.5 text-[#B45309]" strokeWidth={1.75} />
            Belum Diatur
          </div>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {formatNumber(counts.unconfigured)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
            <Wallet className="h-3.5 w-3.5 text-[#0F766E]" strokeWidth={1.75} />
            Total Kuota Limit
          </div>
          <p className="mt-1.5 font-mono text-lg font-semibold text-[#0F766E] tabular-nums sm:text-xl">
            {formatRupiah(counts.totalQuota)}
          </p>
        </div>
      </section>

      {/* Filter & Search */}
      <div className="flex flex-col gap-2.5 rounded-lg border border-[#E2E8F0] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
            strokeWidth={1.75}
          />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
              clearSelection();
            }}
            placeholder="Cari nama sales, email, atau catatan..."
            className="h-10 pl-9 pr-9"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setPage(1);
                clearSelection();
              }}
              aria-label="Hapus pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: `Semua (${rows.length})` },
              { key: "configured", label: `Sudah Diatur (${counts.configured})` },
              { key: "unconfigured", label: `Belum Diatur (${counts.unconfigured})` },
              { key: "active", label: `Aktif (${counts.active})` },
              { key: "inactive", label: `Nonaktif (${counts.inactive})` },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setFilterMode(item.key);
                setPage(1);
                clearSelection();
              }}
              className={cn(
                "h-9 rounded-md border px-3 text-xs font-medium transition-colors cursor-pointer tabular-nums",
                filterMode === item.key
                  ? "border-[#0F172A] bg-[#0F172A] text-white"
                  : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bar Aksi Massal */}
      {selectedRows.length > 0 && (
        <div
          role="region"
          aria-label="Aksi limit massal"
          className="flex flex-col gap-2.5 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#0F766E]">
            <span className="font-semibold tabular-nums">
              {selectedRows.length} akun Sales dipilih
            </span>
            {!allFilteredSelected && filteredRows.length > pageItems.length && (
              <button
                type="button"
                onClick={selectAllFiltered}
                className="font-medium underline underline-offset-2 hover:opacity-80 cursor-pointer tabular-nums"
              >
                Pilih semua {filteredRows.length} akun
              </button>
            )}
            <button
              type="button"
              onClick={clearSelection}
              className="text-[#475569] underline underline-offset-2 hover:text-[#0F172A] cursor-pointer"
            >
              Batalkan pilihan
            </button>
          </div>
          <Button
            variant="sales"
            size="sm"
            disabled={schemaMissing}
            onClick={() => {
              setBulkAmountInput("");
              setBulkNotes("");
              setBulkApplyNotes(false);
              setBulkOpen(true);
            }}
          >
            <Wallet className="h-4 w-4" strokeWidth={1.75} />
            Atur Limit Massal ({selectedRows.length})
          </Button>
        </div>
      )}

      {/* Tabel Desktop + Kartu Mobile */}
      <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] font-medium text-[#475569]">
                <th className="w-10 px-3 py-3">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = somePageSelected;
                    }}
                    onChange={toggleAllPage}
                    aria-label="Pilih semua sales di halaman ini"
                    className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                  />
                </th>
                <th className="px-3 py-3">Nama Sales</th>
                <th className="px-3 py-3">Email</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3 text-right">Limit Penjualan</th>
                <th className="px-3 py-3">Catatan</th>
                <th className="px-3 py-3 whitespace-nowrap">Diperbarui</th>
                <th className="px-3 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {pageItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-sm text-[#475569]"
                  >
                    Tidak ada akun Sales yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                pageItems.map((row) => {
                  const checked = selectedIds.has(row.sales_user_id);
                  return (
                    <tr
                      key={row.sales_user_id}
                      className={cn(
                        "transition-colors",
                        checked ? "bg-[#F0FDFA]/70" : "hover:bg-[#F8FAFC]"
                      )}
                    >
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOne(row.sales_user_id)}
                          aria-label={`Pilih ${row.full_name}`}
                          className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                        />
                      </td>
                      <td className="px-3 py-3 font-medium text-[#0F172A]">
                        {row.full_name}
                      </td>
                      <td className="px-3 py-3 text-[#475569]">
                        {row.email ?? "-"}
                      </td>
                      <td className="px-3 py-3">
                        <Badge variant={row.is_active ? "success" : "danger"}>
                          {row.is_active ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {row.limit_amount > 0 ? (
                          <span className="font-semibold text-[#0F766E]">
                            {formatRupiah(row.limit_amount)}
                          </span>
                        ) : (
                          <Badge variant="request">Belum Diatur</Badge>
                        )}
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-3 text-[#475569]">
                        {row.notes ?? "-"}
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px] text-[#64748B] tabular-nums whitespace-nowrap">
                        {row.limit_updated_at
                          ? formatDateTimeWIB(row.limit_updated_at)
                          : "-"}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 px-2.5 text-xs"
                            disabled={schemaMissing}
                            onClick={() => openEdit(row)}
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {row.limit_amount > 0 ? "Ubah" : "Atur Limit"}
                          </Button>
                          {row.limit_amount > 0 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 px-0 text-[#64748B] hover:text-[#BE123C]"
                              disabled={schemaMissing}
                              onClick={() => void handleResetSingle(row)}
                              title={`Reset limit ${row.full_name}`}
                              aria-label={`Reset limit ${row.full_name}`}
                            >
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Kartu Mobile */}
        <ul className="divide-y divide-[#E2E8F0] md:hidden">
          {pageItems.length === 0 ? (
            <li className="px-4 py-10 text-center text-sm text-[#475569]">
              Tidak ada akun Sales yang sesuai.
            </li>
          ) : (
            pageItems.map((row) => {
              const checked = selectedIds.has(row.sales_user_id);
              return (
                <li
                  key={row.sales_user_id}
                  className={cn(
                    "space-y-2.5 px-3.5 py-3 text-xs",
                    checked && "bg-[#F0FDFA]/70"
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOne(row.sales_user_id)}
                      aria-label={`Pilih ${row.full_name}`}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-semibold text-[#0F172A]">
                          {row.full_name}
                        </p>
                        <Badge variant={row.is_active ? "success" : "danger"}>
                          {row.is_active ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                      <p className="truncate text-[11px] text-[#64748B]">
                        {row.email ?? "-"}
                      </p>
                      <div className="pt-0.5">
                        {row.limit_amount > 0 ? (
                          <p className="font-mono text-sm font-bold text-[#0F766E] tabular-nums">
                            {formatRupiah(row.limit_amount)}
                          </p>
                        ) : (
                          <Badge variant="request">Belum Diatur</Badge>
                        )}
                      </div>
                      {row.notes && (
                        <p className="text-[11px] text-[#475569]">
                          Catatan: {row.notes}
                        </p>
                      )}
                      {row.limit_updated_at && (
                        <p className="font-mono text-[10px] text-[#94A3B8] tabular-nums">
                          Diperbarui: {formatDateTimeWIB(row.limit_updated_at)}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 pl-6">
                    {row.limit_amount > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 text-xs text-[#BE123C] border-[#FECDD3] hover:bg-[#FFF1F2]"
                        disabled={schemaMissing}
                        onClick={() => void handleResetSingle(row)}
                      >
                        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                        Reset
                      </Button>
                    )}
                    <Button
                      variant="sales"
                      size="sm"
                      className="h-9 text-xs"
                      disabled={schemaMissing}
                      onClick={() => openEdit(row)}
                    >
                      <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {row.limit_amount > 0 ? "Ubah Limit" : "Atur Limit"}
                    </Button>
                  </div>
                </li>
              );
            })
          )}
        </ul>

        <TablePagination
          totalItems={filteredRows.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="sales"
        />
      </section>

      {/* Modal Atur Limit Single */}
      <Dialog
        open={editTarget !== null}
        onOpenChange={(open) => {
          if (!open && !savingEdit) setEditTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          {editTarget && (
            <>
              <DialogHeader>
                <DialogTitle>Atur Limit Penjualan</DialogTitle>
                <DialogDescription>
                  Akun: <strong className="text-[#0F172A]">{editTarget.full_name}</strong>
                  {editTarget.email ? ` (${editTarget.email})` : ""}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="single-limit-amount"
                    className="block text-xs font-medium text-[#0F172A]"
                  >
                    Nominal Limit Penjualan (Rp)
                  </label>
                  <Input
                    id="single-limit-amount"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1000000000}
                    autoFocus
                    placeholder="Contoh: 1000000"
                    value={editAmountInput}
                    onChange={(e) => setEditAmountInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSaveSingle();
                      }
                    }}
                    className="h-11 font-mono text-base font-semibold tabular-nums"
                  />
                  <p className="font-mono text-xs font-medium text-[#0F766E] tabular-nums">
                    {editPreviewAmount > 0
                      ? formatRupiah(editPreviewAmount)
                      : "Belum diatur (Rp 0)"}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[#64748B]">
                    Pilihan Cepat
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {LIMIT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setEditAmountInput(String(preset))}
                        className={cn(
                          "h-8 rounded border px-2.5 font-mono text-[11px] font-medium transition-colors cursor-pointer tabular-nums",
                          editPreviewAmount === preset
                            ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                            : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]"
                        )}
                      >
                        {formatRupiah(preset)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="single-limit-notes"
                    className="block text-xs font-medium text-[#0F172A]"
                  >
                    Catatan (opsional)
                  </label>
                  <Textarea
                    id="single-limit-notes"
                    rows={2}
                    maxLength={250}
                    placeholder="Contoh: Limit area Jakarta Barat, berlaku bulan ini"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditTarget(null)}
                    disabled={savingEdit}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    variant="sales"
                    size="sm"
                    onClick={() => void handleSaveSingle()}
                    disabled={savingEdit}
                  >
                    {savingEdit ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                        Menyimpan...
                      </>
                    ) : (
                      "Simpan Limit"
                    )}
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Atur Limit Massal */}
      <Dialog
        open={bulkOpen}
        onOpenChange={(open) => {
          if (!open && !savingBulk) setBulkOpen(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Atur Limit Massal ({selectedRows.length} Sales)
            </DialogTitle>
            <DialogDescription>
              Terapkan nominal limit penjualan yang sama untuk semua akun Sales yang dipilih.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="bulk-limit-amount"
                className="block text-xs font-medium text-[#0F172A]"
              >
                Nominal Limit Penjualan (Rp)
              </label>
              <Input
                id="bulk-limit-amount"
                type="number"
                inputMode="numeric"
                min={0}
                max={1000000000}
                autoFocus
                placeholder="Contoh: 1000000"
                value={bulkAmountInput}
                onChange={(e) => setBulkAmountInput(e.target.value)}
                className="h-11 font-mono text-base font-semibold tabular-nums"
              />
              <p className="font-mono text-xs font-medium text-[#0F766E] tabular-nums">
                {bulkPreviewAmount > 0
                  ? formatRupiah(bulkPreviewAmount)
                  : "Belum diatur (Rp 0)"}
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {LIMIT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setBulkAmountInput(String(preset))}
                  className={cn(
                    "h-8 rounded border px-2.5 font-mono text-[11px] font-medium transition-colors cursor-pointer tabular-nums",
                    bulkPreviewAmount === preset
                      ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
                      : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:bg-[#F1F5F9]"
                  )}
                >
                  {formatRupiah(preset)}
                </button>
              ))}
            </div>

            <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={bulkApplyNotes}
                  onChange={(e) => setBulkApplyNotes(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                />
                Perbarui catatan untuk semua akun terpilih
              </label>
              {bulkApplyNotes && (
                <Textarea
                  rows={2}
                  maxLength={250}
                  placeholder="Kosongkan untuk menghapus catatan lama"
                  value={bulkNotes}
                  onChange={(e) => setBulkNotes(e.target.value)}
                />
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setBulkOpen(false)}
                disabled={savingBulk}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="sales"
                size="sm"
                onClick={() => void handleSaveBulk()}
                disabled={savingBulk}
              >
                {savingBulk ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                    Menyimpan...
                  </>
                ) : (
                  `Terapkan (${selectedRows.length} Akun)`
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
