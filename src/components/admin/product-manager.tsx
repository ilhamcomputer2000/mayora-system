"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { usePageVisible } from "@/lib/use-page-visible";
import { compressImageForUpload, formatFileSize } from "@/lib/image-compress";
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
  ImagePreviewDialog,
  type ImagePreviewTarget,
} from "@/components/ui/image-preview-dialog";
import { SearchableCombobox } from "@/components/ui/searchable-combobox";
import {
  TablePagination,
  paginateItems,
  type PageSize,
} from "@/components/ui/table-pagination";
import type { Product } from "@/types/database";

type FilterMode = "all" | "duplicate" | "active" | "inactive";
type StockFilter = "all" | "ready" | "empty";

interface ImportProductRowResult {
  row: number;
  sku_baru: string;
  nama_produk: string;
  status: "created" | "skipped" | "failed";
  message: string;
}

interface ImportProductResponse {
  summary: {
    total: number;
    created: number;
    skipped: number;
    failed: number;
  };
  results: ImportProductRowResult[];
}

interface ProductFormState {
  id: string | null;
  sku_lama: string;
  sku_baru: string;
  nama_produk: string;
  kategori: string;
  satuan_default: string;
  harga: string;
  stok: string;
  area_cover: string;
  nama_tl: string;
  is_active: boolean;
  source_row_note: string;
  image_key: string | null;
  image_url: string | null;
}

const EMPTY_FORM: ProductFormState = {
  id: null,
  sku_lama: "",
  sku_baru: "",
  nama_produk: "",
  kategori: "",
  satuan_default: "",
  harga: "0",
  stok: "0",
  area_cover: "",
  nama_tl: "",
  is_active: true,
  source_row_note: "",
  image_key: null,
  image_url: null,
};

function getProductImageSrc(product: Pick<Product, "image_key" | "image_url">): string | null {
  if (product.image_url) return product.image_url;
  if (product.image_key) {
    return `/api/uploads/view?key=${encodeURIComponent(product.image_key)}`;
  }
  return null;
}

export function ProductManager({
  initialProducts,
  adminUserId,
  storageEnabled,
}: {
  initialProducts: Product[];
  adminUserId: string;
  storageEnabled: boolean;
}) {
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [feedback, setFeedback] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pendingDeleteOldKey, setPendingDeleteOldKey] = useState<string | null>(null);
  const [uploadedSessionKey, setUploadedSessionKey] = useState<string | null>(null);
  const [uploadMeta, setUploadMeta] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<ImagePreviewTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportProductResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  // Hitung frekuensi SKU baru untuk mendeteksi duplikat aktual + catatan Excel
  const duplicateSkuSet = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const k = p.sku_baru.trim().toLowerCase();
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const dups = new Set<string>();
    for (const [k, c] of counts.entries()) {
      if (c > 1) dups.add(k);
    }
    return dups;
  }, [products]);

  const duplicateCount = useMemo(
    () =>
      products.filter(
        (p) =>
          Boolean(p.source_row_note) ||
          duplicateSkuSet.has(p.sku_baru.trim().toLowerCase())
      ).length,
    [products, duplicateSkuSet]
  );

  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      const clean = p.kategori?.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "id"));
  }, [products]);

  const areaCoverOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      const clean = p.area_cover?.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "id"));
  }, [products]);

  const statusFilteredProducts = useMemo(() => {
    return products.filter((p) => {
      const isDup =
        Boolean(p.source_row_note) ||
        duplicateSkuSet.has(p.sku_baru.trim().toLowerCase());
      if (filterMode === "duplicate" && !isDup) return false;
      if (filterMode === "active" && !p.is_active) return false;
      if (filterMode === "inactive" && p.is_active) return false;
      return true;
    });
  }, [products, filterMode, duplicateSkuSet]);

  const stockCounts = useMemo(() => {
    let ready = 0;
    let empty = 0;
    for (const p of statusFilteredProducts) {
      if (Number(p.stok ?? 0) > 0) ready += 1;
      else empty += 1;
    }
    return {
      all: statusFilteredProducts.length,
      ready,
      empty,
    };
  }, [statusFilteredProducts]);

  const filteredProducts = useMemo(() => {
    const needle = normalizeSearch(search);
    return statusFilteredProducts.filter((p) => {
      const stock = Number(p.stok ?? 0);
      if (stockFilter === "ready" && stock <= 0) return false;
      if (stockFilter === "empty" && stock > 0) return false;
      if (!needle) return true;

      const haystack = normalizeSearch(
        `${p.sku_lama ?? ""} ${p.sku_baru} ${p.nama_produk} ${p.kategori ?? ""} ${p.area_cover ?? ""} ${p.nama_tl ?? ""}`
      );
      return haystack.includes(needle);
    });
  }, [statusFilteredProducts, stockFilter, search]);

  const { pageItems: paginatedProducts, safePage } = useMemo(
    () => paginateItems(filteredProducts, page, pageSize),
    [filteredProducts, page, pageSize]
  );

  const selectedProducts = useMemo(
    () => filteredProducts.filter((p) => selectedIds.has(p.id)),
    [filteredProducts, selectedIds]
  );

  const allPageSelected =
    paginatedProducts.length > 0 &&
    paginatedProducts.every((p) => selectedIds.has(p.id));

  const somePageSelected =
    paginatedProducts.some((p) => selectedIds.has(p.id)) && !allPageSelected;

  const allFilteredSelected =
    filteredProducts.length > 0 &&
    selectedProducts.length === filteredProducts.length;

  const exportUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (filterMode !== "all") params.set("filter", filterMode);
    if (stockFilter !== "all") params.set("stock", stockFilter);
    if (search.trim()) params.set("q", search.trim());
    const qs = params.toString();
    return qs ? `/api/admin/products/export?${qs}` : "/api/admin/products/export";
  }, [filterMode, stockFilter, search]);

  const instanceId = useId();
  const isPageVisible = usePageVisible();
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMountedRef = useRef(false);
  const [realtimeState, setRealtimeState] = useState<
    "connecting" | "live" | "disconnected"
  >("connecting");

  const refreshProducts = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("products")
      .select("*")
      .order("sku_baru", { ascending: true })
      .order("nama_produk", { ascending: true });
    if (data) setProducts(data);
  }, []);

  // Sinkronisasi Realtime jika stok/produk berubah dari tab lain atau aksi Selesaikan Permintaan (auto-pause saat tab tersembunyi)
  useEffect(() => {
    if (!isPageVisible) return;

    const supabase = createClient();
    const resumeTimer = hasMountedRef.current
      ? setTimeout(() => {
          void refreshProducts();
        }, 150)
      : null;
    hasMountedRef.current = true;

    const scheduleRefresh = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        void refreshProducts();
      }, 300);
    };

    const channelName = `admin-products-live-${instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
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
  }, [instanceId, refreshProducts, isPageVisible]);

  function openCreateDialog() {
    setForm(EMPTY_FORM);
    setPendingDeleteOldKey(null);
    setUploadedSessionKey(null);
    setUploadMeta(null);
    setDialogOpen(true);
    setFeedback(null);
  }

  function openEditDialog(product: Product) {
    setForm({
      id: product.id,
      sku_lama: product.sku_lama ?? "",
      sku_baru: product.sku_baru,
      nama_produk: product.nama_produk,
      kategori: product.kategori ?? "",
      satuan_default: product.satuan_default ?? "",
      harga: String(Math.round(Number(product.harga ?? 0))),
      stok: String(Number(product.stok ?? 0)),
      area_cover: product.area_cover ?? "",
      nama_tl: product.nama_tl ?? "",
      is_active: product.is_active,
      source_row_note: product.source_row_note ?? "",
      image_key: product.image_key,
      image_url: product.image_url,
    });
    setPendingDeleteOldKey(null);
    setUploadedSessionKey(null);
    setUploadMeta(null);
    setDialogOpen(true);
    setFeedback(null);
  }

  async function deleteObjectQuietly(objectKey: string) {
    try {
      await fetch("/api/uploads/object", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ objectKey }),
      });
    } catch {
      // Abaikan error non-kritis agar alur admin tidak terblokir
    }
  }

  async function handleUploadImage(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploading(true);
    setFeedback(null);
    try {
      const compressed = await compressImageForUpload(file);
      const presignRes = await fetch("/api/uploads/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose: "product",
          contentType: compressed.contentType,
          fileSize: compressed.size,
        }),
      });
      const presignJson = (await presignRes.json()) as {
        error?: string;
        uploadUrl?: string;
        objectKey?: string;
        publicUrl?: string | null;
      };

      if (!presignRes.ok || !presignJson.uploadUrl || !presignJson.objectKey) {
        throw new Error(presignJson.error ?? "Gagal meminta URL upload foto.");
      }

      const putRes = await fetch(presignJson.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": compressed.contentType },
        body: compressed.blob,
      });

      if (!putRes.ok) {
        throw new Error(
          "Gagal mengunggah gambar ke Supabase Storage. Pastikan bucket 'media' sudah dibuat."
        );
      }

      // Jika sebelumnya sudah ada file tersimpan, tandai untuk dihapus saat Save
      if (form.image_key && !uploadedSessionKey) {
        setPendingDeleteOldKey(form.image_key);
      } else if (uploadedSessionKey) {
        await deleteObjectQuietly(uploadedSessionKey);
      }

      setUploadedSessionKey(presignJson.objectKey);
      setUploadMeta(
        `${formatFileSize(compressed.size)} (${compressed.width}×${compressed.height}px) dari ${formatFileSize(compressed.originalSize)}`
      );
      setForm((prev) => ({
        ...prev,
        image_key: presignJson.objectKey ?? null,
        image_url: presignJson.publicUrl ?? null,
      }));
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Gagal mengunggah foto produk.",
      });
    } finally {
      setUploading(false);
    }
  }

  function handleRemoveImage() {
    if (form.image_key && !uploadedSessionKey) {
      setPendingDeleteOldKey(form.image_key);
    } else if (uploadedSessionKey) {
      void deleteObjectQuietly(uploadedSessionKey);
      setUploadedSessionKey(null);
    }
    setForm((prev) => ({ ...prev, image_key: null, image_url: null }));
    setUploadMeta(null);
  }

  async function handleSave() {
    if (saving || uploading) return;
    if (!form.sku_baru.trim() || !form.nama_produk.trim()) {
      setFeedback({
        kind: "error",
        text: "SKU Baru dan Nama Produk wajib diisi.",
      });
      return;
    }

    const parsedHarga = Number(form.harga.trim() === "" ? "0" : form.harga);
    const parsedStok = Number(form.stok.trim() === "" ? "0" : form.stok);
    if (!Number.isFinite(parsedHarga) || parsedHarga < 0) {
      setFeedback({
        kind: "error",
        text: "Harga harus berupa angka 0 atau lebih.",
      });
      return;
    }
    if (!Number.isInteger(parsedStok) || parsedStok < 0) {
      setFeedback({
        kind: "error",
        text: "Stok harus berupa bilangan bulat 0 atau lebih.",
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const payload = {
        sku_lama: form.sku_lama.trim() || null,
        sku_baru: form.sku_baru.trim(),
        nama_produk: form.nama_produk.trim(),
        kategori: form.kategori.trim() || null,
        satuan_default: form.satuan_default.trim() || null,
        harga: Math.round(parsedHarga * 100) / 100,
        stok: parsedStok,
        area_cover: form.area_cover.trim() || null,
        nama_tl: form.nama_tl.trim() || null,
        is_active: form.is_active,
        source_row_note: form.source_row_note.trim() || null,
        image_key: form.image_key,
        image_url: form.image_url,
      };

      if (form.id) {
        const before = products.find((p) => p.id === form.id) ?? null;
        const { data: updated, error } = await supabase
          .from("products")
          .update(payload)
          .eq("id", form.id)
          .select("*")
          .single();

        if (error) {
          setFeedback({ kind: "error", text: error.message });
          return;
        }

        await supabase.from("audit_logs").insert({
          actor_id: adminUserId,
          action: "UPDATE_PRODUCT",
          entity_type: "products",
          entity_id: form.id,
          before_data: before,
          after_data: updated,
        });

        if (pendingDeleteOldKey && pendingDeleteOldKey !== payload.image_key) {
          await deleteObjectQuietly(pendingDeleteOldKey);
        }

        let syncNote = "";
        const previousStock = Number(before?.stok ?? 0);
        if (payload.stok > 0 && payload.stok > previousStock) {
          try {
            const syncRes = await fetch("/api/admin/products/sync-requests", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                productId: form.id,
                previousStock,
                newStock: payload.stok,
              }),
            });
            if (syncRes.ok) {
              const syncJson = (await syncRes.json()) as {
                autoCompletedCount?: number;
                pendingCount?: number;
              };
              const completed = syncJson.autoCompletedCount ?? 0;
              const remaining = syncJson.pendingCount ?? 0;
              if (completed > 0) {
                syncNote = ` ${completed} permintaan barang otomatis ditandai Selesai Diperbarui.`;
              } else if (remaining > 0) {
                syncNote = ` Masih ada ${remaining} permintaan barang yang menunggu produk lain di Transaksi Live.`;
              }
            }
          } catch {
            // Non-blocking: produk tetap tersimpan meski sinkron status gagal
          }
        }

        setFeedback({
          kind: "success",
          text: `Produk berhasil diperbarui.${syncNote}`,
        });
      } else {
        const { data: created, error } = await supabase
          .from("products")
          .insert(payload)
          .select("*")
          .single();

        if (error || !created) {
          setFeedback({
            kind: "error",
            text: error?.message ?? "Gagal menambahkan produk.",
          });
          return;
        }

        await supabase.from("audit_logs").insert({
          actor_id: adminUserId,
          action: "CREATE_PRODUCT",
          entity_type: "products",
          entity_id: created.id,
          before_data: null,
          after_data: created,
        });

        setFeedback({ kind: "success", text: "Produk baru berhasil ditambahkan." });
      }

      setUploadedSessionKey(null);
      setPendingDeleteOldKey(null);
      setDialogOpen(false);
      await refreshProducts();
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(product: Product) {
    const supabase = createClient();
    const nextActive = !product.is_active;
    const { error } = await supabase
      .from("products")
      .update({ is_active: nextActive })
      .eq("id", product.id);

    if (error) {
      setFeedback({ kind: "error", text: error.message });
      return;
    }

    await supabase.from("audit_logs").insert({
      actor_id: adminUserId,
      action: nextActive ? "ACTIVATE_PRODUCT" : "DEACTIVATE_PRODUCT",
      entity_type: "products",
      entity_id: product.id,
      before_data: { is_active: product.is_active },
      after_data: { is_active: nextActive },
    });

    await refreshProducts();
  }

  function toggleSelectOne(productId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  function toggleSelectPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const p of paginatedProducts) next.delete(p.id);
      } else {
        for (const p of paginatedProducts) next.add(p.id);
      }
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedIds(new Set(filteredProducts.map((p) => p.id)));
  }

  function clearSelection() {
    setSelectedIds(new Set());
  }

  async function handleConfirmBulkDelete() {
    if (selectedProducts.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setFeedback(null);

    const idsToDelete = selectedProducts.map((p) => p.id);
    try {
      const res = await fetch("/api/admin/products/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: idsToDelete }),
      });

      const json = (await res.json()) as {
        error?: string;
        deletedIds?: string[];
        deletedCount?: number;
        blocked?: Array<{ id: string; sku_baru: string; nama_produk: string }>;
        storageCleanupFailed?: boolean;
      };

      if (!res.ok) {
        setBulkDeleteOpen(false);
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal menghapus produk terpilih.",
        });
        return;
      }

      const deletedCount = json.deletedCount ?? 0;
      const blocked = json.blocked ?? [];
      const blockedPreview = blocked
        .slice(0, 5)
        .map((b) => b.sku_baru)
        .join(", ");
      const blockedSuffix =
        blocked.length > 5 ? `, dan ${blocked.length - 5} lainnya` : "";
      const storageNote = json.storageCleanupFailed
        ? " (Sebagian file foto gagal dibersihkan dari Storage.)"
        : "";

      setBulkDeleteOpen(false);
      clearSelection();

      if (deletedCount > 0 && blocked.length === 0) {
        setFeedback({
          kind: "success",
          text: `Berhasil menghapus ${deletedCount} produk terpilih.${storageNote}`,
        });
      } else if (deletedCount > 0 && blocked.length > 0) {
        setFeedback({
          kind: "error",
          text: `Berhasil menghapus ${deletedCount} produk. ${blocked.length} produk dilewati karena sudah dipakai dalam transaksi (${blockedPreview}${blockedSuffix}). Gunakan Nonaktifkan untuk menyembunyikannya.${storageNote}`,
        });
      } else if (blocked.length > 0) {
        setFeedback({
          kind: "error",
          text: `Tidak ada produk yang dihapus. ${blocked.length} produk terpilih sudah dipakai dalam transaksi (${blockedPreview}${blockedSuffix}). Gunakan Nonaktifkan sebagai gantinya.`,
        });
      } else {
        setFeedback({
          kind: "error",
          text: "Tidak ada produk yang dihapus.",
        });
      }

      await refreshProducts();
    } catch {
      setBulkDeleteOpen(false);
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat menghapus produk terpilih. Coba lagi.",
      });
    } finally {
      setBulkDeleting(false);
    }
  }

  async function handleImportProducts() {
    if (!importFile || importing) return;
    setImportError(null);
    setImportResult(null);
    setImporting(true);

    try {
      const formData = new FormData();
      formData.append("file", importFile);
      formData.append("skipDuplicates", String(skipDuplicates));

      const res = await fetch("/api/admin/products/import", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as ImportProductResponse & { error?: string };

      if (!res.ok) {
        setImportError(json.error ?? "Gagal memproses file import Excel.");
        return;
      }

      setImportResult(json);
      setImportFile(null);
      if (importFileInputRef.current) {
        importFileInputRef.current.value = "";
      }
      if (json.summary.created > 0) {
        await refreshProducts();
      }
    } catch {
      setImportError("Koneksi gagal saat mengunggah file import.");
    } finally {
      setImporting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setFeedback(null);

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("products")
        .delete()
        .eq("id", deleteTarget.id);

      if (error) {
        if (error.code === "23503") {
          setDeleteTarget(null);
          setFeedback({
            kind: "error",
            text: `Produk "${deleteTarget.nama_produk}" sudah pernah dipakai dalam transaksi sehingga tidak dapat dihapus permanen. Gunakan tombol Nonaktifkan sebagai gantinya.`,
          });
          return;
        }
        setFeedback({ kind: "error", text: error.message });
        return;
      }

      await supabase.from("audit_logs").insert({
        actor_id: adminUserId,
        action: "DELETE_PRODUCT",
        entity_type: "products",
        entity_id: deleteTarget.id,
        before_data: deleteTarget,
        after_data: null,
      });

      if (deleteTarget.image_key) {
        await deleteObjectQuietly(deleteTarget.image_key);
      }

      const deletedName = deleteTarget.nama_produk;
      const deletedId = deleteTarget.id;
      setDeleteTarget(null);
      setSelectedIds((prev) => {
        if (!prev.has(deletedId)) return prev;
        const next = new Set(prev);
        next.delete(deletedId);
        return next;
      });
      setFeedback({
        kind: "success",
        text: `Produk "${deletedName}" berhasil dihapus.`,
      });
      await refreshProducts();
    } catch {
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat menghapus produk. Coba lagi.",
      });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-[#0F172A]">Master Produk</h1>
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
            Kelola katalog SKU, review duplikat Excel awal, dan foto produk.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/admin/products/import-template"
            className="pressable inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#0F172A] hover:bg-[#F1F5F9]"
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
            Template Import
          </a>
          <Button
            variant="outline"
            onClick={() => {
              setImportFile(null);
              setImportError(null);
              setImportResult(null);
              if (importFileInputRef.current) {
                importFileInputRef.current.value = "";
              }
              setImportOpen(true);
            }}
          >
            <Upload className="h-4 w-4" strokeWidth={1.75} />
            Import Produk
          </Button>
          <a
            href={exportUrl}
            className="pressable inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-4 text-sm font-medium text-[#0F172A] hover:bg-[#F1F5F9]"
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
            Export Excel (.xlsx)
          </a>
          <Button variant="sales" onClick={openCreateDialog}>
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            Tambah Produk
          </Button>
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
            {feedback.kind === "error" ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup pesan">
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Filter */}
      <div className="space-y-2.5 rounded-lg border border-[#E2E8F0] bg-white p-3.5">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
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
              placeholder="Cari SKU, nama, kategori, area cover, atau TL..."
              className="h-10 pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: `Semua (${products.length})` },
                { key: "duplicate", label: `Review Duplikat (${duplicateCount})` },
                { key: "active", label: "Aktif" },
                { key: "inactive", label: "Nonaktif" },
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
                    ? item.key === "duplicate"
                      ? "border-[#B45309] bg-[#B45309] text-white"
                      : "border-[#0F172A] bg-[#0F172A] text-white"
                    : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E2E8F0] pt-2.5">
          <span className="mr-1 text-xs font-medium text-[#64748B]">Stok:</span>
          <button
            type="button"
            onClick={() => {
              setStockFilter("all");
              setPage(1);
              clearSelection();
            }}
            className={cn(
              "h-8 rounded-md border px-3 text-xs font-medium transition-colors cursor-pointer tabular-nums whitespace-nowrap",
              stockFilter === "all"
                ? "border-[#0F172A] bg-[#0F172A] text-white"
                : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
            )}
          >
            All Stok ({formatNumber(stockCounts.all)})
          </button>
          <button
            type="button"
            onClick={() => {
              setStockFilter("ready");
              setPage(1);
              clearSelection();
            }}
            className={cn(
              "h-8 rounded-md border px-3 text-xs font-medium transition-colors cursor-pointer tabular-nums whitespace-nowrap",
              stockFilter === "ready"
                ? "border-[#0F766E] bg-[#0F766E] text-white"
                : "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]"
            )}
          >
            Stok Ready ({formatNumber(stockCounts.ready)})
          </button>
          <button
            type="button"
            onClick={() => {
              setStockFilter("empty");
              setPage(1);
              clearSelection();
            }}
            className={cn(
              "h-8 rounded-md border px-3 text-xs font-medium transition-colors cursor-pointer tabular-nums whitespace-nowrap",
              stockFilter === "empty"
                ? "border-[#BE123C] bg-[#BE123C] text-white"
                : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6]"
            )}
          >
            Stok Kosong ({formatNumber(stockCounts.empty)})
          </button>
        </div>
      </div>

      {/* Bar Aksi Seleksi Massal */}
      {selectedProducts.length > 0 && (
        <div
          role="region"
          aria-label="Aksi produk terpilih"
          className="flex flex-col gap-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#881337]">
            <span className="font-semibold tabular-nums">
              {selectedProducts.length} produk dipilih
            </span>
            {!allFilteredSelected && filteredProducts.length > paginatedProducts.length && (
              <button
                type="button"
                onClick={selectAllFiltered}
                className="font-medium text-[#0F766E] underline underline-offset-2 hover:text-[#115E59] cursor-pointer tabular-nums"
              >
                Pilih semua {filteredProducts.length} produk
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
          <Button
            variant="destructive"
            size="sm"
            onClick={() => {
              setFeedback(null);
              setBulkDeleteOpen(true);
            }}
            disabled={bulkDeleting}
          >
            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
            Hapus Terpilih ({selectedProducts.length})
          </Button>
        </div>
      )}

      {/* Tabel Produk */}
      <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="overflow-x-auto">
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
                    disabled={paginatedProducts.length === 0}
                    aria-label="Pilih semua produk di halaman ini"
                    className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer align-middle"
                  />
                </th>
                <th className="px-3 py-3 whitespace-nowrap">Foto</th>
                <th className="px-3 py-3 whitespace-nowrap">SKU Lama</th>
                <th className="px-3 py-3 whitespace-nowrap">SKU Baru</th>
                <th className="px-3 py-3 whitespace-nowrap">Nama Produk</th>
                <th className="px-3 py-3 whitespace-nowrap">Kategori</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Harga</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Stok</th>
                <th className="px-3 py-3 whitespace-nowrap">Area Cover</th>
                <th className="px-3 py-3 whitespace-nowrap">Nama TL</th>
                <th className="px-3 py-3 whitespace-nowrap">Status</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {paginatedProducts.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-4 py-10 text-center text-sm text-[#475569]">
                    Tidak ada produk yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                paginatedProducts.map((product) => {
                  const isDup =
                    Boolean(product.source_row_note) ||
                    duplicateSkuSet.has(product.sku_baru.trim().toLowerCase());
                  const imgSrc = getProductImageSrc(product);
                  const isSelected = selectedIds.has(product.id);

                  return (
                    <tr
                      key={product.id}
                      className={cn(
                        "hover:bg-[#F8FAFC]",
                        !product.is_active && "bg-[#F8FAFC]/60 text-[#64748B]",
                        isSelected && "bg-[#F0FDFA]/80 hover:bg-[#F0FDFA]"
                      )}
                    >
                      <td className="w-10 px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(product.id)}
                          aria-label={`Pilih ${product.nama_produk}`}
                          className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer align-middle"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        {imgSrc ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewTarget({
                                src: imgSrc,
                                title: product.nama_produk,
                                subtitle: product.sku_lama
                                  ? `SKU: ${product.sku_baru} · LAMA: ${product.sku_lama}`
                                  : `SKU: ${product.sku_baru}`,
                                openInNewTabUrl: imgSrc,
                              })
                            }
                            aria-label={`Lihat foto ${product.nama_produk}`}
                            className="block rounded border border-[#E2E8F0] transition-colors hover:border-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] cursor-zoom-in"
                          >
                            <img
                              src={imgSrc}
                              alt={product.nama_produk}
                              className="h-10 w-10 rounded object-cover"
                            />
                          </button>
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded border border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]">
                            <Package className="h-4 w-4" strokeWidth={1.5} />
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-[#475569] tabular-nums whitespace-nowrap">
                        {product.sku_lama ?? "-"}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs font-medium text-[#0F172A] tabular-nums whitespace-nowrap">
                        {product.sku_baru}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-[#0F172A]">
                          {product.nama_produk}
                        </p>
                        {isDup && (
                          <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#B45309]">
                            <AlertTriangle className="h-3 w-3" strokeWidth={1.75} />
                            {product.source_row_note ?? "Kode SKU ganda"}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#475569] whitespace-nowrap">
                        {product.kategori ?? "-"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-[#0F172A] tabular-nums whitespace-nowrap">
                        {formatRupiah(Number(product.harga ?? 0))}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <span
                          className={cn(
                            "font-semibold",
                            Number(product.stok ?? 0) === 0
                              ? "text-[#BE123C]"
                              : Number(product.stok ?? 0) <= 10
                                ? "text-[#B45309]"
                                : "text-[#0F172A]"
                          )}
                        >
                          {formatNumber(Number(product.stok ?? 0))}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#475569] whitespace-nowrap">
                        {product.area_cover ?? "-"}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#475569] whitespace-nowrap">
                        {product.nama_tl ?? "-"}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <Badge variant={product.is_active ? "success" : "neutral"}>
                          {product.is_active ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void handleToggleActive(product)}
                          >
                            {product.is_active ? "Nonaktifkan" : "Aktifkan"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditDialog(product)}
                            aria-label={`Edit ${product.nama_produk}`}
                          >
                            <Pencil className="h-4 w-4" strokeWidth={1.75} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[#BE123C] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                            onClick={() => {
                              setFeedback(null);
                              setDeleteTarget(product);
                            }}
                            aria-label={`Hapus ${product.nama_produk}`}
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          totalItems={filteredProducts.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          itemLabel="produk"
        />
      </div>

      {/* Dialog Tambah / Edit Produk */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && uploadedSessionKey) {
            void deleteObjectQuietly(uploadedSessionKey);
            setUploadedSessionKey(null);
          }
          setDialogOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {form.id ? "Edit Produk" : "Tambah Produk Baru"}
            </DialogTitle>
            <DialogDescription>
              Perubahan SKU dan status langsung tersinkron ke form Sales.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Upload Foto (Supabase Storage) */}
            <div className="flex items-center gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              {getProductImageSrc(form) ? (
                <button
                  type="button"
                  onClick={() => {
                    const src = getProductImageSrc(form);
                    if (!src) return;
                    setPreviewTarget({
                      src,
                      title: form.nama_produk || "Pratinjau Foto Produk",
                      subtitle: form.sku_baru ? `SKU: ${form.sku_baru}` : undefined,
                      openInNewTabUrl: src,
                    });
                  }}
                  aria-label="Perbesar pratinjau foto produk"
                  className="shrink-0 rounded-md border border-[#E2E8F0] bg-white transition-colors hover:border-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] cursor-zoom-in"
                >
                  <img
                    src={getProductImageSrc(form)!}
                    alt="Pratinjau foto produk"
                    className="h-16 w-16 rounded-md object-cover"
                  />
                </button>
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#94A3B8]">
                  <Package className="h-6 w-6" strokeWidth={1.5} />
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-xs font-medium text-[#0F172A]">
                  Foto Produk (kompres WebP target &lt; 100 KB, maks. 1 MB)
                </p>
                {uploadMeta && (
                  <p className="font-mono text-[11px] text-[#0F766E] tabular-nums">
                    Hasil kompresi: {uploadMeta}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUploadImage}
                    className="hidden"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!storageEnabled || uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                    ) : (
                      <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                    {form.image_key ? "Ganti Foto" : "Unggah Foto"}
                  </Button>
                  {form.image_key && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[#BE123C] hover:bg-[#FFF1F2]"
                      onClick={handleRemoveImage}
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Hapus
                    </Button>
                  )}
                </div>
                {!storageEnabled && (
                  <p className="text-[11px] text-[#B45309]">
                    Konfigurasi server Supabase Storage belum lengkap.
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#475569]">
                  SKU Lama (opsional)
                </label>
                <Input
                  value={form.sku_lama}
                  onChange={(e) => setForm((f) => ({ ...f, sku_lama: e.target.value }))}
                  placeholder="cth: 315517 atau A900010"
                  className="h-10 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#475569]">
                  SKU Baru *
                </label>
                <Input
                  value={form.sku_baru}
                  onChange={(e) => setForm((f) => ({ ...f, sku_baru: e.target.value }))}
                  placeholder="cth: 410881"
                  className="h-10 font-mono"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#475569]">
                Nama Produk *
              </label>
              <Input
                value={form.nama_produk}
                onChange={(e) =>
                  setForm((f) => ({ ...f, nama_produk: e.target.value }))
                }
                placeholder="Nama lengkap produk"
                className="h-10"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#475569]">
                  Kategori
                </label>
                <SearchableCombobox
                  value={form.kategori}
                  onChange={(nextValue) =>
                    setForm((f) => ({ ...f, kategori: nextValue }))
                  }
                  options={categoryOptions}
                  placeholder="Pilih atau cari kategori..."
                  searchPlaceholder="Cari atau ketik kategori baru..."
                  allowCreate
                  createLabelPrefix="Gunakan kategori baru"
                  emptyLabel="Kategori tidak ditemukan"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#475569]">
                  Satuan Default
                </label>
                <Input
                  value={form.satuan_default}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, satuan_default: e.target.value }))
                  }
                  placeholder="cth: 12RCG, BOX, POUCH"
                  className="h-10"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#475569]">
                  Harga (Rp)
                </label>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step="100"
                  value={form.harga}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, harga: e.target.value }))
                  }
                  placeholder="cth: 25000"
                  className="h-10 font-mono tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#475569]">
                  Stok
                </label>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step="1"
                  value={form.stok}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, stok: e.target.value }))
                  }
                  placeholder="cth: 50"
                  className="h-10 font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#475569]">
                  Area Cover
                </label>
                <SearchableCombobox
                  value={form.area_cover}
                  onChange={(nextValue) =>
                    setForm((f) => ({ ...f, area_cover: nextValue }))
                  }
                  options={areaCoverOptions}
                  placeholder="Pilih atau cari area cover..."
                  searchPlaceholder="Cari atau ketik area baru..."
                  allowCreate
                  createLabelPrefix="Gunakan area baru"
                  emptyLabel="Area tidak ditemukan"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-[#475569]">
                  Nama TL
                </label>
                <Input
                  value={form.nama_tl}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, nama_tl: e.target.value }))
                  }
                  placeholder="cth: Nama Team Leader"
                  className="h-10"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-[#475569]">
                Catatan Review / Duplikat (opsional)
              </label>
              <Input
                value={form.source_row_note}
                onChange={(e) =>
                  setForm((f) => ({ ...f, source_row_note: e.target.value }))
                }
                placeholder="Kosongkan setelah review duplikat selesai"
                className="h-10"
              />
            </div>

            <label className="flex items-center gap-2 text-sm text-[#0F172A] cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) =>
                  setForm((f) => ({ ...f, is_active: e.target.checked }))
                }
                className="h-4 w-4 rounded border-[#CBD5E1]"
              />
              Aktif (tampil di daftar input Sales)
            </label>

            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
              <Button variant="outline" onClick={() => setDialogOpen(false)}>
                Batal
              </Button>
              <Button
                variant="sales"
                onClick={handleSave}
                disabled={saving || uploading}
              >
                {saving && (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                )}
                Simpan Produk
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ImagePreviewDialog
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />

      {/* Dialog Import Produk Excel */}
      <Dialog
        open={importOpen}
        onOpenChange={(open) => {
          if (!open && !importing) setImportOpen(false);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Import Produk dari Excel (.xlsx)</DialogTitle>
            <DialogDescription>
              Unggah file Excel sesuai template untuk menambahkan banyak produk sekaligus (maks. 500 baris, 2 MB).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-col gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-[#475569]">
                Belum punya formatnya? Unduh template Excel resmi berisi kolom &amp; petunjuk pengisian.
              </div>
              <a
                href="/api/admin/products/import-template"
                className="pressable inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9]"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                Download Template
              </a>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-[#475569]">
                File Excel (.xlsx)
              </label>
              <input
                ref={importFileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  const nextFile = e.target.files?.[0] ?? null;
                  setImportFile(nextFile);
                  setImportError(null);
                }}
                className="block w-full cursor-pointer rounded-md border border-[#CBD5E1] bg-white text-sm text-[#0F172A] file:mr-3 file:border-0 file:border-r file:border-[#E2E8F0] file:bg-[#F8FAFC] file:px-3 file:py-2 file:text-xs file:font-medium file:text-[#0F172A] hover:file:bg-[#F1F5F9]"
              />
              {importFile && (
                <p className="font-mono text-[11px] text-[#475569] tabular-nums">
                  Dipilih: {importFile.name} ({formatFileSize(importFile.size)})
                </p>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-[#0F172A]">
              <input
                type="checkbox"
                checked={skipDuplicates}
                onChange={(e) => setSkipDuplicates(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E]"
              />
              Lewati baris jika SKU Baru sudah ada di database atau ganda di dalam file
            </label>

            {importError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs text-[#BE123C]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>{importError}</span>
              </div>
            )}

            {importResult && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-center">
                    <p className="text-[11px] text-[#475569]">Total Baris</p>
                    <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums">
                      {importResult.summary.total}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-2.5 text-center">
                    <p className="text-[11px] text-[#15803D]">Berhasil</p>
                    <p className="font-mono text-base font-semibold text-[#15803D] tabular-nums">
                      {importResult.summary.created}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-center">
                    <p className="text-[11px] text-[#B45309]">Dilewati</p>
                    <p className="font-mono text-base font-semibold text-[#B45309] tabular-nums">
                      {importResult.summary.skipped}
                    </p>
                  </div>
                  <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-2.5 text-center">
                    <p className="text-[11px] text-[#BE123C]">Gagal</p>
                    <p className="font-mono text-base font-semibold text-[#BE123C] tabular-nums">
                      {importResult.summary.failed}
                    </p>
                  </div>
                </div>

                {importResult.results.length > 0 && (
                  <div className="max-h-60 overflow-y-auto rounded-md border border-[#E2E8F0]">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                        <tr>
                          <th className="px-2.5 py-2">Baris</th>
                          <th className="px-2.5 py-2">SKU Baru</th>
                          <th className="px-2.5 py-2">Nama Produk</th>
                          <th className="px-2.5 py-2">Status</th>
                          <th className="px-2.5 py-2">Keterangan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {importResult.results.map((r) => (
                          <tr key={`${r.row}-${r.sku_baru}`}>
                            <td className="px-2.5 py-1.5 font-mono tabular-nums text-[#475569]">
                              {r.row}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono tabular-nums text-[#0F172A]">
                              {r.sku_baru}
                            </td>
                            <td className="max-w-[180px] truncate px-2.5 py-1.5 text-[#0F172A]">
                              {r.nama_produk}
                            </td>
                            <td className="px-2.5 py-1.5 whitespace-nowrap">
                              <Badge
                                variant={
                                  r.status === "created"
                                    ? "success"
                                    : r.status === "skipped"
                                      ? "request"
                                      : "danger"
                                }
                              >
                                {r.status === "created"
                                  ? "Berhasil"
                                  : r.status === "skipped"
                                    ? "Dilewati"
                                    : "Gagal"}
                              </Badge>
                            </td>
                            <td className="px-2.5 py-1.5 text-[#475569]">
                              {r.message}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
              <Button
                variant="outline"
                onClick={() => setImportOpen(false)}
                disabled={importing}
              >
                Tutup
              </Button>
              <Button
                variant="sales"
                onClick={() => void handleImportProducts()}
                disabled={!importFile || importing}
              >
                {importing && (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                )}
                Mulai Import
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Massal Produk */}
      <Dialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (!open && !bulkDeleting) setBulkDeleteOpen(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Hapus {selectedProducts.length} Produk Terpilih?
            </DialogTitle>
            <DialogDescription>
              Produk berikut akan dihapus permanen beserta fotonya jika ada.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs">
            {selectedProducts.slice(0, 8).map((p) => (
              <li key={p.id} className="flex items-baseline gap-2 text-[#0F172A]">
                <span className="shrink-0 font-mono text-[11px] font-medium text-[#475569] tabular-nums">
                  {p.sku_baru}
                </span>
                <span className="truncate">{p.nama_produk}</span>
              </li>
            ))}
            {selectedProducts.length > 8 && (
              <li className="pt-1 text-[11px] font-medium text-[#475569] tabular-nums">
                ...dan {selectedProducts.length - 8} produk lainnya
              </li>
            )}
          </ul>
          <p className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs text-[#475569]">
            Catatan: Produk yang sudah pernah dipakai pada transaksi Sales tidak akan dihapus permanen untuk menjaga riwayat laporan. Gunakan <strong>Nonaktifkan</strong> bila hanya ingin menyembunyikannya.
          </p>
          <div className="mt-4 flex justify-end gap-2">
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
              Hapus Permanen ({selectedProducts.length})
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Produk */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent className="max-w-md">
          {deleteTarget && (
            <>
              <DialogHeader>
                <DialogTitle>Hapus Produk?</DialogTitle>
                <DialogDescription>
                  Produk <strong>{deleteTarget.nama_produk}</strong> (SKU{" "}
                  <span className="font-mono tabular-nums">
                    {deleteTarget.sku_baru}
                  </span>
                  ) akan dihapus permanen beserta fotonya jika ada.
                </DialogDescription>
              </DialogHeader>
              <p className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs text-[#475569]">
                Catatan: Jika produk sudah pernah dipakai pada transaksi Sales, sistem akan menolak penghapusan permanen untuk menjaga riwayat laporan. Gunakan <strong>Nonaktifkan</strong> bila hanya ingin menyembunyikannya.
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deleting}
                >
                  Batal
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => void handleConfirmDelete()}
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
    </div>
  );
}
