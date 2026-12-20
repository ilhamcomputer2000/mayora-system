"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileDown,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { usePageVisible } from "@/lib/use-page-visible";
import { formatDateID, formatDateTimeWIB, getTodayWIB } from "@/lib/date";
import { cn, formatNumber, formatRupiah, normalizeSearch } from "@/lib/utils";
import {
  buildTransactionPdfFileName,
  downloadSingleTransactionPdf,
  downloadTransactionsPdfZip,
} from "@/lib/transaction-pdf";
import type { RequestFulfillmentInfo } from "@/lib/request-status";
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
  ImagePreviewDialog,
  type ImagePreviewTarget,
} from "@/components/ui/image-preview-dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  TablePagination,
  paginateItems,
  type PageSize,
} from "@/components/ui/table-pagination";
import type { Product, TransactionType, TransactionWithItems } from "@/types/database";

type RealtimeState = "connecting" | "live" | "disconnected";

interface EditableItem {
  product_id: string;
  sku_baru: string;
  nama_produk: string;
  qty: number;
}

function wasEditedByAdmin(trx: Pick<TransactionWithItems, "created_at" | "updated_at">): boolean {
  const createdMs = new Date(trx.created_at).getTime();
  const updatedMs = new Date(trx.updated_at).getTime();
  if (!Number.isFinite(createdMs) || !Number.isFinite(updatedMs)) return false;
  return updatedMs - createdMs > 1000;
}

function getProductImageSrc(
  product?: Pick<Product, "image_key" | "image_url"> | null
): string | null {
  if (!product) return null;
  if (product.image_url) return product.image_url;
  if (product.image_key) {
    return `/api/uploads/view?key=${encodeURIComponent(product.image_key)}`;
  }
  return null;
}

export function AdminDashboard({
  initialTransactions,
  initialFulfillmentMap = {},
  products,
}: {
  initialTransactions: TransactionWithItems[];
  initialFulfillmentMap?: Record<string, RequestFulfillmentInfo>;
  products: Pick<
    Product,
    "id" | "sku_baru" | "sku_lama" | "nama_produk" | "harga" | "image_key" | "image_url"
  >[];
}) {
  const router = useRouter();
  const isPageVisible = usePageVisible();
  const [transactions, setTransactions] =
    useState<TransactionWithItems[]>(initialTransactions);
  const [fulfillmentMap, setFulfillmentMap] = useState<
    Record<string, RequestFulfillmentInfo>
  >(initialFulfillmentMap);
  const [realtimeState, setRealtimeState] =
    useState<RealtimeState>("connecting");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);

  // Filter state
  const [typeFilter, setTypeFilter] = useState<"all" | TransactionType>("all");
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [salesFilter, setSalesFilter] = useState<string>("");
  const [searchText, setSearchText] = useState<string>("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);

  // Modal detail / edit / hapus
  const [detailTrx, setDetailTrx] = useState<TransactionWithItems | null>(null);
  const [previewTarget, setPreviewTarget] = useState<ImagePreviewTarget | null>(null);
  const [editTrx, setEditTrx] = useState<TransactionWithItems | null>(null);
  const [editType, setEditType] = useState<TransactionType>("penjualan");
  const [editDate, setEditDate] = useState<string>("");
  const [editNotes, setEditNotes] = useState<string>("");
  const [editItems, setEditItems] = useState<EditableItem[]>([]);
  const [addProductId, setAddProductId] = useState<string>("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTrx, setDeleteTrx] = useState<TransactionWithItems | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const [fulfillTrx, setFulfillTrx] = useState<TransactionWithItems | null>(null);
  const [fulfillAddStock, setFulfillAddStock] = useState(true);
  const [fulfillNote, setFulfillNote] = useState("");
  const [fulfilling, setFulfilling] = useState(false);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchLatestTransactions = useCallback(async (showSpinner = false) => {
    if (showSpinner) setIsRefreshing(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("transactions")
        .select(
          "id, type, sales_user_id, sales_name_snapshot, trx_date, notes, attachment_key, created_at, updated_at, transaction_items(id, transaction_id, product_id, sku_lama_snapshot, sku_baru_snapshot, nama_produk_snapshot, qty)"
        )
        .order("trx_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(300);

      if (error) {
        setFeedback({ kind: "error", text: `Gagal menyegarkan data: ${error.message}` });
        return;
      }
      if (data) {
        const nextTrxs = data as TransactionWithItems[];
        setTransactions(nextTrxs);

        const reqIds = nextTrxs
          .filter((t) => t.type === "permintaan_barang")
          .map((t) => t.id);

        if (reqIds.length > 0) {
          const { data: logs } = await supabase
            .from("audit_logs")
            .select("entity_id, after_data, created_at")
            .eq("action", "FULFILL_REQUEST")
            .eq("entity_type", "transactions")
            .in("entity_id", reqIds.slice(0, 200))
            .order("created_at", { ascending: false });

          if (logs) {
            const nextMap: Record<string, RequestFulfillmentInfo> = {};
            for (const row of logs) {
              if (nextMap[row.entity_id]) continue;
              const after =
                row.after_data &&
                typeof row.after_data === "object" &&
                !Array.isArray(row.after_data)
                  ? (row.after_data as Record<string, unknown>)
                  : null;
              const rawMode =
                typeof after?.mode === "string" ? after.mode : null;
              nextMap[row.entity_id] = {
                status: "selesai",
                fulfilled_at: row.created_at,
                fulfilled_by_name:
                  typeof after?.fulfilled_by_name === "string"
                    ? after.fulfilled_by_name
                    : null,
                fulfill_note:
                  typeof after?.note === "string" ? after.note : null,
                fulfill_mode:
                  rawMode === "add_stock" ||
                  rawMode === "mark_only" ||
                  rawMode === "manual_stock_update"
                    ? rawMode
                    : null,
              };
            }
            setFulfillmentMap(nextMap);
          }
        } else {
          setFulfillmentMap({});
        }
      }
    } finally {
      if (showSpinner) setIsRefreshing(false);
    }
  }, []);

  // Subscription Supabase Realtime dengan debounce, auto-pause saat tab tersembunyi & cleanup rapi
  useEffect(() => {
    if (!isPageVisible) return;

    const supabase = createClient();

    // Segarkan sekali saat tab kembali aktif untuk menangkap perubahan selama jeda
    const resumeTimer = setTimeout(() => {
      void fetchLatestTransactions(false);
    }, 150);

    const scheduleRefresh = () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        void fetchLatestTransactions(false);
      }, 250);
    };

    const channel = supabase
      .channel("admin-transactions-live")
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
        () => {
          if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = setTimeout(() => {
            router.refresh();
            void fetchLatestTransactions(false);
          }, 300);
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
      clearTimeout(resumeTimer);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      supabase.removeChannel(channel);
    };
  }, [fetchLatestTransactions, router, isPageVisible]);

  // KPI Real Hari Ini (WIB)
  const todayKpi = useMemo(() => {
    const today = getTodayWIB();
    const todayRows = transactions.filter((t) => t.trx_date === today);
    let penjualanCount = 0;
    let permintaanCount = 0;
    let totalUnitQty = 0;
    const salesSet = new Set<string>();

    for (const trx of todayRows) {
      if (trx.type === "penjualan") penjualanCount += 1;
      else permintaanCount += 1;
      salesSet.add(trx.sales_user_id);
      for (const item of trx.transaction_items ?? []) {
        totalUnitQty += item.qty;
      }
    }

    return {
      today,
      penjualanCount,
      permintaanCount,
      totalUnitQty,
      activeSalesCount: salesSet.size,
    };
  }, [transactions]);

  const productMap = useMemo(() => {
    const map = new Map<
      string,
      Pick<
        Product,
        "id" | "sku_baru" | "sku_lama" | "nama_produk" | "harga" | "image_key" | "image_url"
      >
    >();
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [products]);

  const productPriceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.id, Number(p.harga ?? 0));
    }
    return map;
  }, [products]);

  const getTransactionTotalHarga = useCallback(
    (trx: TransactionWithItems) => {
      let sum = 0;
      for (const item of trx.transaction_items ?? []) {
        const price = productPriceMap.get(item.product_id) ?? 0;
        if (price > 0) sum += price * item.qty;
      }
      return Math.round(sum * 100) / 100;
    },
    [productPriceMap]
  );

  const salesNames = useMemo(() => {
    const names = new Set<string>();
    for (const trx of transactions) {
      names.add(trx.sales_name_snapshot);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [transactions]);

  const filteredTransactions = useMemo(() => {
    const q = normalizeSearch(searchText);
    return transactions.filter((trx) => {
      if (typeFilter !== "all" && trx.type !== typeFilter) return false;
      if (fromDate && trx.trx_date < fromDate) return false;
      if (toDate && trx.trx_date > toDate) return false;
      if (salesFilter && trx.sales_name_snapshot !== salesFilter) return false;
      if (!q) return true;

      const haystack = normalizeSearch(
        [
          trx.sales_name_snapshot,
          trx.notes ?? "",
          ...(trx.transaction_items ?? []).map(
            (i) =>
              `${i.sku_lama_snapshot ?? ""} ${i.sku_baru_snapshot} ${i.nama_produk_snapshot}`
          ),
        ].join(" ")
      );
      return haystack.includes(q);
    });
  }, [transactions, typeFilter, fromDate, toDate, salesFilter, searchText]);

  const { pageItems: paginatedTransactions, safePage } = useMemo(
    () => paginateItems(filteredTransactions, page, pageSize),
    [filteredTransactions, page, pageSize]
  );

  const selectedTransactions = useMemo(
    () => filteredTransactions.filter((t) => selectedIds.has(t.id)),
    [filteredTransactions, selectedIds]
  );

  const allPageSelected =
    paginatedTransactions.length > 0 &&
    paginatedTransactions.every((t) => selectedIds.has(t.id));

  const somePageSelected =
    paginatedTransactions.some((t) => selectedIds.has(t.id)) && !allPageSelected;

  const allFilteredSelected =
    filteredTransactions.length > 0 &&
    selectedTransactions.length === filteredTransactions.length;

  function clearSelection() {
    setSelectedIds(new Set());
  }

  function toggleSelectOne(trxId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trxId)) next.delete(trxId);
      else next.add(trxId);
      return next;
    });
  }

  function toggleSelectPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const t of paginatedTransactions) next.delete(t.id);
      } else {
        for (const t of paginatedTransactions) next.add(t.id);
      }
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedIds(new Set(filteredTransactions.map((t) => t.id)));
  }

  function handleDownloadSinglePdf(trx: TransactionWithItems) {
    try {
      downloadSingleTransactionPdf(
        trx,
        productPriceMap,
        fulfillmentMap[trx.id]
      );
    } catch {
      setFeedback({
        kind: "error",
        text: "Gagal membuat file PDF. Coba ulangi.",
      });
    }
  }

  async function handleDownloadSelectedZip() {
    if (selectedTransactions.length === 0 || downloadingZip) return;
    setDownloadingZip(true);
    setFeedback(null);
    try {
      await downloadTransactionsPdfZip(
        selectedTransactions,
        productPriceMap,
        fulfillmentMap
      );
      setFeedback({
        kind: "success",
        text: `Berhasil mengunduh ${selectedTransactions.length} laporan PDF dalam file ZIP.`,
      });
    } catch {
      setFeedback({
        kind: "error",
        text: "Gagal membuat file ZIP PDF. Coba ulangi.",
      });
    } finally {
      setDownloadingZip(false);
    }
  }

  async function handleConfirmBulkDelete() {
    if (selectedTransactions.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setFeedback(null);

    const idsToDelete = selectedTransactions.map((t) => t.id);
    try {
      const res = await fetch("/api/admin/transactions/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: idsToDelete }),
      });

      const json = (await res.json()) as {
        error?: string;
        deletedCount?: number;
        failed?: Array<{ id: string; message: string }>;
        storageCleanupFailed?: boolean;
      };

      if (!res.ok) {
        setBulkDeleteOpen(false);
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal menghapus transaksi terpilih.",
        });
        return;
      }

      const deletedCount = json.deletedCount ?? 0;
      const failedCount = json.failed?.length ?? 0;
      const storageNote = json.storageCleanupFailed
        ? " (Sebagian file lampiran gagal dibersihkan.)"
        : "";

      setBulkDeleteOpen(false);
      clearSelection();

      if (deletedCount > 0 && failedCount === 0) {
        setFeedback({
          kind: "success",
          text: `Berhasil menghapus ${deletedCount} transaksi terpilih dan tercatat ke audit log.${storageNote}`,
        });
      } else if (deletedCount > 0 && failedCount > 0) {
        setFeedback({
          kind: "error",
          text: `Berhasil menghapus ${deletedCount} transaksi. ${failedCount} transaksi gagal dihapus.${storageNote}`,
        });
      } else {
        setFeedback({
          kind: "error",
          text: "Tidak ada transaksi yang berhasil dihapus.",
        });
      }

      await fetchLatestTransactions(false);
    } catch {
      setBulkDeleteOpen(false);
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat menghapus transaksi terpilih.",
      });
    } finally {
      setBulkDeleting(false);
    }
  }

  const exportUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (typeFilter !== "all") params.set("type", typeFilter);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);
    if (salesFilter) params.set("sales", salesFilter);
    if (searchText.trim()) params.set("q", searchText.trim());
    const qs = params.toString();
    return qs ? `/api/admin/export?${qs}` : "/api/admin/export";
  }, [typeFilter, fromDate, toDate, salesFilter, searchText]);

  function openEditModal(trx: TransactionWithItems) {
    setEditTrx(trx);
    setEditType(trx.type);
    setEditDate(trx.trx_date);
    setEditNotes(trx.notes ?? "");
    setEditItems(
      (trx.transaction_items ?? []).map((item) => ({
        product_id: item.product_id,
        sku_baru: item.sku_baru_snapshot,
        nama_produk: item.nama_produk_snapshot,
        qty: item.qty,
      }))
    );
    setAddProductId("");
    setFeedback(null);
  }

  function handleAddEditItem() {
    if (!addProductId) return;
    const found = products.find((p) => p.id === addProductId);
    if (!found) return;
    if (editItems.some((i) => i.product_id === found.id)) {
      setEditItems((prev) =>
        prev.map((i) =>
          i.product_id === found.id ? { ...i, qty: i.qty + 1 } : i
        )
      );
    } else {
      setEditItems((prev) => [
        ...prev,
        {
          product_id: found.id,
          sku_baru: found.sku_baru,
          nama_produk: found.nama_produk,
          qty: 1,
        },
      ]);
    }
    setAddProductId("");
  }

  async function handleSaveEdit() {
    if (!editTrx || savingEdit) return;
    const validItems = editItems.filter((i) => Number.isInteger(i.qty) && i.qty > 0);
    if (validItems.length === 0) {
      setFeedback({
        kind: "error",
        text: "Minimal satu item dengan QTY > 0 wajib ada.",
      });
      return;
    }

    setSavingEdit(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transactions/${editTrx.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: editType,
          trx_date: editDate,
          notes: editNotes.trim() || null,
          items: validItems.map((i) => ({ product_id: i.product_id, qty: i.qty })),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal memperbarui transaksi.",
        });
        return;
      }

      setEditTrx(null);
      setFeedback({
        kind: "success",
        text: "Transaksi berhasil diperbarui dan dicatat ke audit log.",
      });
      await fetchLatestTransactions(false);
    } catch {
      setFeedback({ kind: "error", text: "Koneksi gagal saat menyimpan perubahan." });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmFulfill() {
    if (!fulfillTrx || fulfilling) return;
    setFulfilling(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transactions/${fulfillTrx.id}/fulfill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          addStock: fulfillAddStock,
          note: fulfillNote.trim() || null,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        fulfillment?: RequestFulfillmentInfo;
        updatedProducts?: Array<{ sku_baru: string; new_stock: number }>;
      };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal menyelesaikan permintaan barang.",
        });
        return;
      }

      const targetId = fulfillTrx.id;
      const salesName = fulfillTrx.sales_name_snapshot;
      if (json.fulfillment) {
        setFulfillmentMap((prev) => ({
          ...prev,
          [targetId]: json.fulfillment!,
        }));
      }
      setFulfillTrx(null);
      setFulfillNote("");
      const stockInfo =
        fulfillAddStock && (json.updatedProducts?.length ?? 0) > 0
          ? ` Stok ${json.updatedProducts!.length} produk berhasil ditambahkan.`
          : "";
      setFeedback({
        kind: "success",
        text: `Permintaan barang milik ${salesName} ditandai Selesai Diperbarui.${stockInfo}`,
      });
      await fetchLatestTransactions(false);
    } catch {
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat memperbarui status permintaan.",
      });
    } finally {
      setFulfilling(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTrx || deleting) return;
    setDeleting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/transactions/${deleteTrx.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal menghapus transaksi.",
        });
        return;
      }

      const deletedId = deleteTrx.id;
      setDeleteTrx(null);
      setSelectedIds((prev) => {
        if (!prev.has(deletedId)) return prev;
        const next = new Set(prev);
        next.delete(deletedId);
        return next;
      });
      setFeedback({
        kind: "success",
        text: "Transaksi berhasil dihapus dan dicatat ke audit log.",
      });
      await fetchLatestTransactions(false);
    } catch {
      setFeedback({ kind: "error", text: "Koneksi gagal saat menghapus transaksi." });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + Indikator Live + Tombol Aksi */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold text-[#0F172A]">
              Transaksi Live
            </h1>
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
            Data otomatis terbarui saat Sales mengirim laporan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-10"
            onClick={() => void fetchLatestTransactions(true)}
            disabled={isRefreshing}
          >
            <RefreshCw
              className={cn("h-4 w-4", isRefreshing && "animate-spin")}
              strokeWidth={1.75}
            />
            Segarkan
          </Button>
          <a
            href={exportUrl}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#0F766E] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#115E59]"
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
            Export Excel (.xlsx)
          </a>
        </div>
      </div>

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
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup pesan"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* KPI Real Hari Ini (tanpa angka dummy) */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs font-medium text-[#475569]">
            Laporan Penjualan Hari Ini
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F766E] tabular-nums">
            {formatNumber(todayKpi.penjualanCount)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs font-medium text-[#475569]">
            Permintaan Barang Hari Ini
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {formatNumber(todayKpi.permintaanCount)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs font-medium text-[#475569]">
            Total Unit QTY Hari Ini
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(todayKpi.totalUnitQty)}
          </p>
        </div>
        <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
          <p className="text-xs font-medium text-[#475569]">
            Sales Aktif Hari Ini
          </p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0F172A] tabular-nums">
            {formatNumber(todayKpi.activeSalesCount)}
          </p>
        </div>
      </section>

      {/* Filter Toolbar */}
      <section className="rounded-lg border border-[#E2E8F0] bg-white p-3.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              strokeWidth={1.75}
            />
            <Input
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                setPage(1);
                clearSelection();
              }}
              placeholder="Cari SKU, nama produk, sales, atau catatan..."
              className="h-10 pl-9"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as "all" | TransactionType);
              setPage(1);
              clearSelection();
            }}
            aria-label="Filter jenis transaksi"
            className="h-10 rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]/20"
          >
            <option value="all">Semua Jenis</option>
            <option value="penjualan">Penjualan</option>
            <option value="permintaan_barang">Permintaan Barang</option>
          </select>

          <select
            value={salesFilter}
            onChange={(e) => {
              setSalesFilter(e.target.value);
              setPage(1);
              clearSelection();
            }}
            aria-label="Filter nama Sales"
            className="h-10 rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]/20"
          >
            <option value="">Semua Sales</option>
            {salesNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-1.5">
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
                clearSelection();
              }}
              aria-label="Tanggal mulai"
              className="h-10 px-2 text-xs tabular-nums"
            />
            <Input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
                clearSelection();
              }}
              aria-label="Tanggal akhir"
              className="h-10 px-2 text-xs tabular-nums"
            />
          </div>
        </div>
        {(typeFilter !== "all" || fromDate || toDate || salesFilter || searchText) && (
          <div className="mt-2.5 flex items-center justify-between text-xs text-[#475569]">
            <span className="tabular-nums">
              Menampilkan {formatNumber(filteredTransactions.length)} dari{" "}
              {formatNumber(transactions.length)} transaksi
            </span>
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all");
                setFromDate("");
                setToDate("");
                setSalesFilter("");
                setSearchText("");
                setPage(1);
                clearSelection();
              }}
              className="font-medium text-[#0F766E] hover:underline cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        )}
      </section>

      {/* Bar Aksi Seleksi Massal (Download PDF ZIP / Hapus) */}
      {selectedTransactions.length > 0 && (
        <div
          role="region"
          aria-label="Aksi transaksi terpilih"
          className="flex flex-col gap-2.5 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#0F172A]">
            <span className="font-semibold tabular-nums">
              {formatNumber(selectedTransactions.length)} transaksi dipilih
            </span>
            {!allFilteredSelected &&
              filteredTransactions.length > paginatedTransactions.length && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="font-medium text-[#0F766E] underline underline-offset-2 hover:text-[#115E59] cursor-pointer tabular-nums"
                >
                  Pilih semua {formatNumber(filteredTransactions.length)} transaksi
                </button>
              )}
            <button
              type="button"
              onClick={clearSelection}
              className="font-medium text-[#475569] underline underline-offset-2 hover:text-[#0F172A] cursor-pointer"
            >
              Batalkan pilihan
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="sales"
              size="sm"
              onClick={() => void handleDownloadSelectedZip()}
              disabled={downloadingZip || bulkDeleting}
            >
              {downloadingZip ? (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              ) : (
                <FileDown className="h-4 w-4" strokeWidth={1.75} />
              )}
              Download PDF (.zip) ({formatNumber(selectedTransactions.length)})
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setFeedback(null);
                setBulkDeleteOpen(true);
              }}
              disabled={bulkDeleting || downloadingZip}
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              Hapus Terpilih ({formatNumber(selectedTransactions.length)})
            </Button>
          </div>
        </div>
      )}

      {/* Tabel Transaksi Desktop */}
      <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        {filteredTransactions.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium text-[#0F172A]">
              Tidak ada transaksi yang sesuai
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Data baru dari Sales akan langsung muncul di sini secara otomatis.
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#475569]">
                    <th className="w-10 px-3 py-3">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = somePageSelected;
                        }}
                        onChange={toggleSelectPage}
                        disabled={paginatedTransactions.length === 0}
                        aria-label="Pilih semua transaksi di halaman ini"
                        className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer align-middle"
                      />
                    </th>
                    <th className="px-3 py-3 whitespace-nowrap">Tanggal</th>
                    <th className="px-3 py-3 whitespace-nowrap">Jenis</th>
                    <th className="px-3 py-3 whitespace-nowrap">Nama Sales</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">SKU</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Total QTY</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Total Harga</th>
                    <th className="px-3 py-3 whitespace-nowrap">Catatan</th>
                    <th className="px-3 py-3 whitespace-nowrap">Diupdate</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {paginatedTransactions.map((trx) => {
                    const items = trx.transaction_items ?? [];
                    const totalQty = items.reduce((s, i) => s + i.qty, 0);
                    const totalHarga = getTransactionTotalHarga(trx);
                    const isSales = trx.type === "penjualan";
                    const edited = wasEditedByAdmin(trx);
                    const isSelected = selectedIds.has(trx.id);

                    return (
                      <tr
                        key={trx.id}
                        className={cn(
                          "hover:bg-[#F8FAFC]",
                          isSelected && "bg-[#F0FDFA]/80 hover:bg-[#F0FDFA]"
                        )}
                      >
                        <td className="w-10 px-3 py-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectOne(trx.id)}
                            aria-label={`Pilih transaksi ${trx.sales_name_snapshot}`}
                            className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer align-middle"
                          />
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <p className="text-sm font-medium text-[#0F172A] tabular-nums">
                            {formatDateID(trx.trx_date)}
                          </p>
                          <p className="text-[11px] text-[#64748B] tabular-nums">
                            {formatDateTimeWIB(trx.created_at)}
                          </p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            <Badge variant={isSales ? "sales" : "request"}>
                              {isSales ? "Penjualan" : "Permintaan"}
                            </Badge>
                            {!isSales &&
                              (fulfillmentMap[trx.id]?.status === "selesai" ? (
                                <Badge variant="success" className="gap-1 text-[10px]">
                                  <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                                  Selesai Diperbarui
                                </Badge>
                              ) : (
                                <Badge variant="request" className="gap-1 text-[10px]">
                                  <Clock className="h-3 w-3" strokeWidth={1.75} />
                                  Menunggu Update
                                </Badge>
                              ))}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-medium text-[#0F172A]">
                          {trx.sales_name_snapshot}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-sm text-[#0F172A] tabular-nums">
                          {formatNumber(items.length)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                          {formatNumber(totalQty)}
                        </td>
                        <td
                          className={cn(
                            "px-3 py-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap",
                            totalHarga > 0
                              ? isSales
                                ? "text-[#0F766E]"
                                : "text-[#B45309]"
                              : "text-[#94A3B8]"
                          )}
                        >
                          {totalHarga > 0 ? formatRupiah(totalHarga) : "-"}
                        </td>
                        <td className="max-w-[140px] truncate px-3 py-3 text-xs text-[#475569]">
                          {trx.notes ?? "-"}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap text-xs tabular-nums">
                          {edited ? (
                            <span className="font-medium text-[#0F172A]">
                              {formatDateTimeWIB(trx.updated_at)}
                            </span>
                          ) : (
                            <span className="text-[#94A3B8]">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-0.5">
                            {!isSales &&
                              fulfillmentMap[trx.id]?.status !== "selesai" && (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-8 border-[#BBF7D0] bg-[#F0FDF4] px-2 text-xs text-[#15803D] hover:bg-[#DCFCE7]"
                                  onClick={() => {
                                    setFulfillAddStock(true);
                                    setFulfillNote("");
                                    setFulfillTrx(trx);
                                  }}
                                  title="Update stok & selesaikan permintaan"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  Selesai
                                </Button>
                              )}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 px-0"
                              onClick={() => setDetailTrx(trx)}
                              aria-label="Lihat detail"
                              title="Lihat detail"
                            >
                              <Eye className="h-4 w-4" strokeWidth={1.75} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 px-0 text-[#0F766E] hover:bg-[#F0FDFA] hover:text-[#0F766E]"
                              onClick={() => handleDownloadSinglePdf(trx)}
                              aria-label={`Download PDF ${trx.sales_name_snapshot}`}
                              title={`Download PDF (${buildTransactionPdfFileName(trx)})`}
                            >
                              <FileDown className="h-4 w-4" strokeWidth={1.75} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 px-0"
                              onClick={() => openEditModal(trx)}
                              aria-label="Edit transaksi"
                              title="Edit transaksi"
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.75} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 px-0 text-[#BE123C] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                              onClick={() => setDeleteTrx(trx)}
                              aria-label="Hapus transaksi"
                              title="Hapus transaksi"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* List Mobile */}
            <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 md:hidden">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#475569]">
                <input
                  type="checkbox"
                  checked={allPageSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = somePageSelected;
                  }}
                  onChange={toggleSelectPage}
                  className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                />
                Pilih semua di halaman ini
              </label>
            </div>
            <ul className="divide-y divide-[#E2E8F0] md:hidden">
              {paginatedTransactions.map((trx) => {
                const items = trx.transaction_items ?? [];
                const totalQty = items.reduce((s, i) => s + i.qty, 0);
                const isSales = trx.type === "penjualan";
                const isSelected = selectedIds.has(trx.id);
                return (
                  <li
                    key={trx.id}
                    className={cn(
                      "space-y-2.5 px-3.5 py-3",
                      isSelected && "bg-[#F0FDFA]/80"
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(trx.id)}
                          aria-label={`Pilih transaksi ${trx.sales_name_snapshot}`}
                          className="mt-1 h-4 w-4 shrink-0 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={isSales ? "sales" : "request"}>
                              {isSales ? "Penjualan" : "Permintaan Barang"}
                            </Badge>
                            {!isSales &&
                              (fulfillmentMap[trx.id]?.status === "selesai" ? (
                                <Badge variant="success" className="gap-1 text-[10px]">
                                  <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                                  Selesai Diperbarui
                                </Badge>
                              ) : (
                                <Badge variant="request" className="gap-1 text-[10px]">
                                  <Clock className="h-3 w-3" strokeWidth={1.75} />
                                  Menunggu Update
                                </Badge>
                              ))}
                          </div>
                          <p className="text-sm font-semibold text-[#0F172A]">
                            {trx.sales_name_snapshot}
                          </p>
                          <p className="text-xs text-[#475569] tabular-nums">
                            {formatDateID(trx.trx_date)} · {formatNumber(items.length)} SKU ·{" "}
                            {formatNumber(totalQty)} QTY
                          </p>
                          {getTransactionTotalHarga(trx) > 0 && (
                            <p
                              className={cn(
                                "font-mono text-xs font-semibold tabular-nums",
                                isSales ? "text-[#0F766E]" : "text-[#B45309]"
                              )}
                            >
                              Total Harga: {formatRupiah(getTransactionTotalHarga(trx))}
                            </p>
                          )}
                          {wasEditedByAdmin(trx) && (
                            <p className="text-[11px] text-[#64748B] tabular-nums">
                              Diupdate: {formatDateTimeWIB(trx.updated_at)}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 w-9 px-0"
                          onClick={() => setDetailTrx(trx)}
                          aria-label="Lihat detail"
                        >
                          <Eye className="h-4 w-4" strokeWidth={1.75} />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 w-9 border-[#99F6E4] px-0 text-[#0F766E]"
                          onClick={() => handleDownloadSinglePdf(trx)}
                          aria-label={`Download PDF ${trx.sales_name_snapshot}`}
                        >
                          <FileDown className="h-4 w-4" strokeWidth={1.75} />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 w-9 px-0"
                          onClick={() => openEditModal(trx)}
                          aria-label="Edit transaksi"
                        >
                          <Pencil className="h-4 w-4" strokeWidth={1.75} />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 w-9 border-[#FECDD3] px-0 text-[#BE123C]"
                          onClick={() => setDeleteTrx(trx)}
                          aria-label="Hapus transaksi"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                        </Button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <TablePagination
              totalItems={filteredTransactions.length}
              page={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              itemLabel="transaksi"
            />
          </>
        )}
      </section>

      {/* Dialog Detail Transaksi */}
      <Dialog open={Boolean(detailTrx)} onOpenChange={(o) => !o && setDetailTrx(null)}>
        <DialogContent className="max-w-3xl">
          {detailTrx && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={detailTrx.type === "penjualan" ? "sales" : "request"}>
                    {detailTrx.type === "penjualan"
                      ? "Penjualan"
                      : "Permintaan Barang"}
                  </Badge>
                  {detailTrx.type === "permintaan_barang" &&
                    (fulfillmentMap[detailTrx.id]?.status === "selesai" ? (
                      <Badge variant="success" className="gap-1">
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                        Selesai Diperbarui
                      </Badge>
                    ) : (
                      <Badge variant="request" className="gap-1">
                        <Clock className="h-3 w-3" strokeWidth={1.75} />
                        Menunggu Update Admin
                      </Badge>
                    ))}
                </div>
                <DialogTitle>{detailTrx.sales_name_snapshot}</DialogTitle>
                <DialogDescription className="tabular-nums">
                  {formatDateID(detailTrx.trx_date)} · Diinput{" "}
                  {formatDateTimeWIB(detailTrx.created_at)}
                  {wasEditedByAdmin(detailTrx) && (
                    <> · Diupdate {formatDateTimeWIB(detailTrx.updated_at)}</>
                  )}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="overflow-x-auto rounded-md border border-[#E2E8F0]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                        <th className="px-3 py-2 font-medium whitespace-nowrap">Foto</th>
                        <th className="px-3 py-2 font-medium whitespace-nowrap">SKU Lama</th>
                        <th className="px-3 py-2 font-medium whitespace-nowrap">SKU Baru</th>
                        <th className="px-3 py-2 font-medium">Nama Produk</th>
                        <th className="px-3 py-2 text-right font-medium whitespace-nowrap">Harga</th>
                        <th className="px-3 py-2 text-right font-medium whitespace-nowrap">QTY</th>
                        <th className="px-3 py-2 text-right font-medium whitespace-nowrap">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {(detailTrx.transaction_items ?? []).map((item) => {
                        const prod = productMap.get(item.product_id);
                        const imgSrc = getProductImageSrc(prod);
                        const unitPrice = productPriceMap.get(item.product_id) ?? 0;
                        const subtotal = unitPrice * item.qty;
                        return (
                          <tr key={item.id}>
                            <td className="px-3 py-2">
                              {imgSrc ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewTarget({
                                      src: imgSrc,
                                      title: item.nama_produk_snapshot,
                                      subtitle: item.sku_lama_snapshot
                                        ? `SKU: ${item.sku_baru_snapshot} · LAMA: ${item.sku_lama_snapshot}`
                                        : `SKU: ${item.sku_baru_snapshot}`,
                                      openInNewTabUrl: imgSrc,
                                    })
                                  }
                                  aria-label={`Lihat foto ${item.nama_produk_snapshot}`}
                                  className="block rounded border border-[#E2E8F0] transition-colors hover:border-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] cursor-zoom-in"
                                >
                                  <img
                                    src={imgSrc}
                                    alt={item.nama_produk_snapshot}
                                    className="h-10 w-10 rounded object-cover"
                                  />
                                </button>
                              ) : (
                                <div className="flex h-10 w-10 items-center justify-center rounded border border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]">
                                  <Package className="h-4 w-4" strokeWidth={1.5} />
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono text-[#475569] tabular-nums whitespace-nowrap">
                              {item.sku_lama_snapshot ?? "-"}
                            </td>
                            <td className="px-3 py-2 font-mono font-medium text-[#0F172A] tabular-nums whitespace-nowrap">
                              {item.sku_baru_snapshot}
                            </td>
                            <td className="px-3 py-2 text-[#0F172A]">
                              {item.nama_produk_snapshot}
                            </td>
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
                          colSpan={5}
                          className="px-3 py-2.5 text-right text-xs font-semibold text-[#475569]"
                        >
                          Total
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                          {formatNumber(
                            (detailTrx.transaction_items ?? []).reduce(
                              (sum, i) => sum + i.qty,
                              0
                            )
                          )}
                        </td>
                        <td
                          className={cn(
                            "px-3 py-2.5 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap",
                            detailTrx.type === "penjualan"
                              ? "text-[#0F766E]"
                              : "text-[#B45309]"
                          )}
                        >
                          {formatRupiah(getTransactionTotalHarga(detailTrx))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {detailTrx.notes && (
                  <p className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
                    <span className="font-medium text-[#0F172A]">Catatan:</span>{" "}
                    {detailTrx.notes}
                  </p>
                )}

                {detailTrx.attachment_key && (
                  <a
                    href={`/api/uploads/view?key=${encodeURIComponent(detailTrx.attachment_key)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F766E] hover:underline"
                  >
                    <ExternalLink className="h-4 w-4" strokeWidth={1.75} />
                    Buka Foto Bukti
                  </a>
                )}
                {detailTrx.type === "permintaan_barang" &&
                  fulfillmentMap[detailTrx.id]?.status === "selesai" && (
                    <div className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#15803D]">
                      <p className="font-semibold">
                        Barang sudah selesai diperbarui
                      </p>
                      {fulfillmentMap[detailTrx.id]?.fulfill_note && (
                        <p className="mt-0.5 text-[#166534]">
                          Catatan: {fulfillmentMap[detailTrx.id]?.fulfill_note}
                        </p>
                      )}
                      {fulfillmentMap[detailTrx.id]?.fulfilled_at && (
                        <p className="mt-0.5 text-[11px] tabular-nums text-[#166534]/90">
                          {formatDateTimeWIB(
                            fulfillmentMap[detailTrx.id]!.fulfilled_at!
                          )}
                          {fulfillmentMap[detailTrx.id]?.fulfilled_by_name
                            ? ` · oleh ${fulfillmentMap[detailTrx.id]!.fulfilled_by_name}`
                            : ""}
                        </p>
                      )}
                    </div>
                  )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleDownloadSinglePdf(detailTrx)}
                  >
                    <FileDown className="h-4 w-4 text-[#0F766E]" strokeWidth={1.75} />
                    Download PDF ({detailTrx.type === "penjualan" ? "Penjualan" : "Permintaan"})
                  </Button>
                  {detailTrx.type === "permintaan_barang" &&
                    fulfillmentMap[detailTrx.id]?.status !== "selesai" && (
                      <Button
                        variant="sales"
                        size="sm"
                        onClick={() => {
                          const target = detailTrx;
                          setDetailTrx(null);
                          setFulfillAddStock(true);
                          setFulfillNote("");
                          setFulfillTrx(target);
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                        Update Stok &amp; Selesaikan Permintaan
                      </Button>
                    )}
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Selesaikan Permintaan Barang */}
      <Dialog
        open={Boolean(fulfillTrx)}
        onOpenChange={(o) => {
          if (!o && !fulfilling) setFulfillTrx(null);
        }}
      >
        <DialogContent className="max-w-md">
          {fulfillTrx && (
            <>
              <DialogHeader>
                <DialogTitle>Selesaikan Permintaan Barang</DialogTitle>
                <DialogDescription>
                  Permintaan milik <strong>{fulfillTrx.sales_name_snapshot}</strong>{" "}
                  ({fulfillTrx.transaction_items.length} SKU). Setelah dikonfirmasi,
                  status pada halaman Sales akan berubah menjadi{" "}
                  <strong>Selesai Diperbarui</strong>.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                <div className="space-y-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
                  <label className="flex cursor-pointer items-start gap-2 text-[#0F172A]">
                    <input
                      type="radio"
                      name="fulfill-mode"
                      checked={fulfillAddStock}
                      onChange={() => setFulfillAddStock(true)}
                      className="mt-0.5 accent-[#0F766E]"
                    />
                    <span>
                      <strong>Tambah stok otomatis &amp; selesaikan</strong>
                      <span className="block text-[#475569]">
                        QTY pada tiap item permintaan otomatis ditambahkan ke stok Master Produk.
                      </span>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2 text-[#0F172A]">
                    <input
                      type="radio"
                      name="fulfill-mode"
                      checked={!fulfillAddStock}
                      onChange={() => setFulfillAddStock(false)}
                      className="mt-0.5 accent-[#0F766E]"
                    />
                    <span>
                      <strong>Tandai selesai saja</strong>
                      <span className="block text-[#475569]">
                        Gunakan jika stok sudah Anda perbarui manual di Master Produk.
                      </span>
                    </span>
                  </label>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#475569]">
                    Catatan untuk Sales (opsional)
                  </label>
                  <Textarea
                    value={fulfillNote}
                    onChange={(e) => setFulfillNote(e.target.value)}
                    maxLength={300}
                    placeholder="Contoh: Stok sudah ditambah, silakan lanjut input penjualan."
                    className="min-h-[68px]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    variant="outline"
                    onClick={() => setFulfillTrx(null)}
                    disabled={fulfilling}
                  >
                    Batal
                  </Button>
                  <Button
                    variant="sales"
                    onClick={() => void handleConfirmFulfill()}
                    disabled={fulfilling}
                  >
                    {fulfilling && (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    )}
                    Tandai Selesai Diperbarui
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Edit Transaksi */}
      <Dialog open={Boolean(editTrx)} onOpenChange={(o) => !o && setEditTrx(null)}>
        <DialogContent>
          {editTrx && (
            <>
              <DialogHeader>
                <DialogTitle>Edit Transaksi — {editTrx.sales_name_snapshot}</DialogTitle>
                <DialogDescription>
                  Setiap perubahan akan tercatat otomatis di audit log.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[#475569]">Jenis</label>
                    <select
                      value={editType}
                      onChange={(e) => setEditType(e.target.value as TransactionType)}
                      className="flex h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm"
                    >
                      <option value="penjualan">Penjualan</option>
                      <option value="permintaan_barang">Permintaan Barang</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-[#475569]">Tanggal</label>
                    <Input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="h-10 tabular-nums"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#475569]">Catatan</label>
                  <Textarea
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="min-h-[64px]"
                  />
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-[#475569]">
                    Item Produk ({editItems.length})
                  </p>
                  <div className="max-h-60 divide-y divide-[#E2E8F0] overflow-y-auto rounded-md border border-[#E2E8F0]">
                    {editItems.map((item) => {
                      const unitPrice = productPriceMap.get(item.product_id) ?? 0;
                      return (
                        <div
                          key={item.product_id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                              {item.sku_baru}
                            </span>
                            <p className="truncate text-[#475569]">{item.nama_produk}</p>
                            {unitPrice > 0 && (
                              <p className="font-mono text-[11px] text-[#0F766E] tabular-nums">
                                {formatRupiah(unitPrice)} × {formatNumber(item.qty)} ={" "}
                                {formatRupiah(unitPrice * item.qty)}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              value={item.qty}
                              onChange={(e) => {
                                const next = Math.max(1, parseInt(e.target.value, 10) || 1);
                                setEditItems((prev) =>
                                  prev.map((x) =>
                                    x.product_id === item.product_id ? { ...x, qty: next } : x
                                  )
                                );
                              }}
                              className="h-9 w-16 rounded border border-[#CBD5E1] px-2 text-right font-mono text-sm tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setEditItems((prev) =>
                                  prev.filter((x) => x.product_id !== item.product_id)
                                )
                              }
                              className="inline-flex h-9 w-9 items-center justify-center rounded text-[#BE123C] hover:bg-[#FFF1F2]"
                              aria-label={`Hapus ${item.nama_produk}`}
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs">
                    <span className="font-medium text-[#475569]">Estimasi Total Harga</span>
                    <span className="font-mono font-semibold text-[#0F766E] tabular-nums">
                      {formatRupiah(
                        editItems.reduce(
                          (sum, item) =>
                            sum + (productPriceMap.get(item.product_id) ?? 0) * item.qty,
                          0
                        )
                      )}
                    </span>
                  </div>

                  <div className="flex gap-2">
                    <select
                      value={addProductId}
                      onChange={(e) => setAddProductId(e.target.value)}
                      className="h-10 min-w-0 flex-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 text-xs"
                    >
                      <option value="">Tambah produk lain...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          [{p.sku_baru}] {p.nama_produk}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-10 shrink-0"
                      onClick={handleAddEditItem}
                      disabled={!addProductId}
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.75} />
                      Tambah
                    </Button>
                  </div>
                </div>

                <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
                  <Button variant="outline" onClick={() => setEditTrx(null)}>
                    Batal
                  </Button>
                  <Button
                    variant="sales"
                    onClick={handleSaveEdit}
                    disabled={savingEdit || editItems.length === 0}
                  >
                    {savingEdit && (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    )}
                    Simpan Perubahan
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Massal Transaksi */}
      <Dialog
        open={bulkDeleteOpen}
        onOpenChange={(o) => {
          if (!o && !bulkDeleting) setBulkDeleteOpen(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Hapus {formatNumber(selectedTransactions.length)} Transaksi Terpilih?
            </DialogTitle>
            <DialogDescription>
              Seluruh transaksi yang dipilih akan dihapus permanen beserta lampirannya dan dicatat ke audit log.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs">
            {selectedTransactions.slice(0, 8).map((trx) => (
              <li
                key={trx.id}
                className="flex items-baseline justify-between gap-2 text-[#0F172A]"
              >
                <span className="truncate font-medium">
                  {trx.sales_name_snapshot}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-[#475569] tabular-nums">
                  {formatDateID(trx.trx_date)} ·{" "}
                  {trx.type === "penjualan" ? "Penjualan" : "Permintaan"}
                </span>
              </li>
            ))}
            {selectedTransactions.length > 8 && (
              <li className="pt-1 text-[11px] font-medium text-[#475569] tabular-nums">
                ...dan {formatNumber(selectedTransactions.length - 8)} transaksi lainnya
              </li>
            )}
          </ul>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setBulkDeleteOpen(false)}
              disabled={bulkDeleting}
            >
              Batal
            </Button>
            <Button
              variant="destructive"
              onClick={() => void handleConfirmBulkDelete()}
              disabled={bulkDeleting}
            >
              {bulkDeleting && (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              )}
              Hapus Permanen ({formatNumber(selectedTransactions.length)})
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus */}
      <Dialog open={Boolean(deleteTrx)} onOpenChange={(o) => !o && setDeleteTrx(null)}>
        <DialogContent className="max-w-md">
          {deleteTrx && (
            <>
              <DialogHeader>
                <DialogTitle>Hapus Transaksi?</DialogTitle>
                <DialogDescription>
                  Transaksi milik <strong>{deleteTrx.sales_name_snapshot}</strong> tanggal{" "}
                  <span className="tabular-nums">{formatDateID(deleteTrx.trx_date)}</span>{" "}
                  akan dihapus permanen dan dicatat ke audit log.
                </DialogDescription>
              </DialogHeader>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={() => setDeleteTrx(null)}>
                  Batal
                </Button>
                <Button
                  variant="destructive"
                  onClick={handleConfirmDelete}
                  disabled={deleting}
                >
                  {deleting && (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  )}
                  Hapus Permanen
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      <ImagePreviewDialog
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />
    </div>
  );
}
