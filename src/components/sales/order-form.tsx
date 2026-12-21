"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Loader2,
  MessageCircle,
  MessageSquare,
  Minus,
  Package,
  Plus,
  Search,
  Send,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { useMessenger } from "@/components/chat/messenger-provider";
import { recordActivityEvent } from "@/lib/activity-logger";
import {
  isMissingSalesLimitsTableError,
  type SalesLimitSummary,
} from "@/lib/sales-limits";
import { createClient } from "@/lib/supabase/client";
import { usePageVisible } from "@/lib/use-page-visible";
import { compressImageForUpload, formatFileSize } from "@/lib/image-compress";
import { addDaysWIB, formatTimeWIB, getTodayWIB } from "@/lib/date";
import { cn, formatNumber, formatRupiah, normalizeSearch } from "@/lib/utils";
import {
  ADMIN_WHATSAPP_DISPLAY,
  buildWhatsAppReportMessage,
  buildWhatsAppShareUrl,
} from "@/lib/whatsapp";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  ImagePreviewDialog,
  type ImagePreviewTarget,
} from "@/components/ui/image-preview-dialog";
import type {
  ChatContact,
  Product,
  Profile,
  TransactionType,
} from "@/types/database";

interface OrderFormProps {
  profile: Profile;
  initialProducts: Product[];
  salesOptions?: Pick<Profile, "id" | "full_name">[];
  storageEnabled: boolean;
  initialSalesLimit?: SalesLimitSummary | null;
}

interface LastSubmittedReport {
  type: TransactionType;
  salesName: string;
  trxDate: string;
  totalSku: number;
  totalQty: number;
  waMessage: string;
  waUrl: string;
}

function getProductImageSrc(product: Product): string | null {
  if (product.image_url) return product.image_url;
  if (product.image_key) {
    return `/api/uploads/view?key=${encodeURIComponent(product.image_key)}`;
  }
  return null;
}

export function OrderForm({
  profile,
  initialProducts,
  salesOptions = [],
  storageEnabled,
  initialSalesLimit = null,
}: OrderFormProps) {
  const isAdmin = profile.role === "admin";
  const isPageVisible = usePageVisible();
  const { contacts: chatContacts } = useMessenger();
  const todayWib = useMemo(() => getTodayWIB(), []);
  const minSalesDate = useMemo(() => addDaysWIB(todayWib, -7), [todayWib]);
  const maxSalesDate = useMemo(() => addDaysWIB(todayWib, 1), [todayWib]);
  const [products, setProducts] = useState<Product[]>(initialProducts);
  const [salesLimit, setSalesLimit] = useState<SalesLimitSummary | null>(
    initialSalesLimit
  );
  const [mode, setMode] = useState<TransactionType>("penjualan");
  const [trxDate, setTrxDate] = useState<string>(todayWib);
  const [selectedSalesId, setSelectedSalesId] = useState<string>(profile.id);
  const [search, setSearch] = useState<string>("");
  const [activeCategory, setActiveCategory] = useState<string>("SEMUA");
  const [stockFilter, setStockFilter] = useState<"all" | "ready" | "empty">("all");
  const [showOnlySelected, setShowOnlySelected] = useState(false);
  const [qtyMap, setQtyMap] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState<string>("");

  // State foto bukti opsional
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [attachmentKey, setAttachmentKey] = useState<string | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null);
  const [attachmentMeta, setAttachmentMeta] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<ImagePreviewTarget | null>(null);

  // State submit dengan guard anti double-submit + idempotency key per draft
  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<LastSubmittedReport | null>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [cartPreviewOpen, setCartPreviewOpen] = useState(false);
  const [requestTarget, setRequestTarget] = useState<Product | null>(null);
  const [requestQtyInput, setRequestQtyInput] = useState<string>("");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [copiedWa, setCopiedWa] = useState(false);
  const [sendingToAdminChat, setSendingToAdminChat] = useState(false);
  const [sentToAdminChat, setSentToAdminChat] = useState(false);
  const [adminChatError, setAdminChatError] = useState<string | null>(null);
  const [sentAdminNames, setSentAdminNames] = useState<string[]>([]);

  // Sinkronisasi produk aktif secara ringan jika Admin mengubah katalog (auto-pause saat tab tersembunyi)
  useEffect(() => {
    if (!isPageVisible) return;

    const supabase = createClient();
    const channel = supabase
      .channel("sales-products-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        async () => {
          const { data } = await supabase
            .from("products")
            .select("*")
            .eq("is_active", true)
            .order("nama_produk", { ascending: true });
          if (data) {
            setProducts(data);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isPageVisible]);

  // Sinkronisasi Realtime limit penjualan untuk akun Sales terpilih
  const targetSalesId = isAdmin ? selectedSalesId : profile.id;
  useEffect(() => {
    if (!targetSalesId) return;
    let active = true;
    const supabase = createClient();

    async function fetchTargetLimit() {
      const { data, error } = await supabase
        .from("sales_limits")
        .select("limit_amount, notes, updated_at")
        .eq("sales_user_id", targetSalesId)
        .maybeSingle();
      if (!active) return;
      if (error || isMissingSalesLimitsTableError(error)) {
        if (isMissingSalesLimitsTableError(error)) {
          setSalesLimit(null);
        }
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
    }

    const initTimer =
      isAdmin && targetSalesId !== profile.id
        ? setTimeout(() => {
            void fetchTargetLimit();
          }, 0)
        : null;

    if (!isPageVisible) {
      return () => {
        active = false;
        if (initTimer) clearTimeout(initTimer);
      };
    }

    const channel = supabase
      .channel(`sales-limit-live-${targetSalesId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "sales_limits",
          filter: `sales_user_id=eq.${targetSalesId}`,
        },
        () => {
          void fetchTargetLimit();
        }
      )
      .subscribe();

    return () => {
      active = false;
      if (initTimer) clearTimeout(initTimer);
      void supabase.removeChannel(channel);
    };
  }, [isAdmin, isPageVisible, profile.id, targetSalesId]);

  // Bersihkan object URL preview saat unmount atau diganti
  useEffect(() => {
    return () => {
      if (attachmentPreview) {
        URL.revokeObjectURL(attachmentPreview);
      }
    };
  }, [attachmentPreview]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.kategori) set.add(p.kategori);
    }
    return ["SEMUA", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [products]);

  const stockCounts = useMemo(() => {
    let ready = 0;
    let empty = 0;
    for (const p of products) {
      if (activeCategory !== "SEMUA" && p.kategori !== activeCategory) continue;
      if (Number(p.stok ?? 0) > 0) ready += 1;
      else empty += 1;
    }
    return { ready, empty };
  }, [products, activeCategory]);

  const filteredProducts = useMemo(() => {
    const needle = normalizeSearch(search);
    return products.filter((p) => {
      if (activeCategory !== "SEMUA" && p.kategori !== activeCategory) {
        return false;
      }
      const stock = Number(p.stok ?? 0);
      if (mode === "permintaan_barang") {
        if (stockFilter === "ready" && stock <= 0) {
          return false;
        }
        if (stockFilter === "empty" && stock > 0) {
          return false;
        }
      }
      if (showOnlySelected && (qtyMap[p.id] ?? 0) <= 0) {
        return false;
      }
      if (!needle) return true;

      const haystack = normalizeSearch(
        `${p.sku_lama ?? ""} ${p.sku_baru} ${p.nama_produk} ${p.area_cover ?? ""} ${p.nama_tl ?? ""}`
      );
      return haystack.includes(needle);
    });
  }, [products, mode, activeCategory, stockFilter, search, showOnlySelected, qtyMap]);

  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const { selectedSkuCount, totalQty, totalHarga, selectedItems } = useMemo(() => {
    const items: { product_id: string; qty: number }[] = [];
    let total = 0;
    let hargaSum = 0;
    for (const [productId, qty] of Object.entries(qtyMap)) {
      if (qty > 0) {
        items.push({ product_id: productId, qty });
        total += qty;
        const unitPrice = Number(productById.get(productId)?.harga ?? 0);
        if (unitPrice > 0) {
          hargaSum += unitPrice * qty;
        }
      }
    }
    return {
      selectedSkuCount: items.length,
      totalQty: total,
      totalHarga: Math.round(hargaSum * 100) / 100,
      selectedItems: items,
    };
  }, [qtyMap, productById]);

  const selectedPreviewItems = useMemo(() => {
    return selectedItems
      .map((item) => {
        const product = productById.get(item.product_id);
        const unitPrice = Number(product?.harga ?? 0);
        return {
          product_id: item.product_id,
          qty: item.qty,
          sku_baru: product?.sku_baru ?? item.product_id.slice(0, 8),
          sku_lama: product?.sku_lama ?? null,
          nama_produk: product?.nama_produk ?? "Produk",
          stok: Number(product?.stok ?? 0),
          harga: unitPrice,
          subtotal: Math.round(unitPrice * item.qty * 100) / 100,
        };
      })
      .sort((a, b) => a.nama_produk.localeCompare(b.nama_produk, "id"));
  }, [selectedItems, productById]);

  function switchMode(nextMode: TransactionType) {
    setMode(nextMode);
    setSuccessMsg(null);
    setErrorMsg(null);
    setInfoNotice(null);

    if (nextMode === "penjualan") {
      setStockFilter("all");
      return;
    }

    // Pada mode Permintaan Barang, batasi item yang stoknya > 0 agar tidak melebihi stok gudang
    let clampedCount = 0;
    setQtyMap((prev) => {
      const next: Record<string, number> = {};
      for (const [productId, qty] of Object.entries(prev)) {
        const prod = productById.get(productId);
        const availableStock = Number(prod?.stok ?? 0);
        if (prod && availableStock > 0 && qty > availableStock) {
          next[productId] = availableStock;
          clampedCount += 1;
        } else {
          next[productId] = qty;
        }
      }
      return next;
    });

    if (clampedCount > 0) {
      setInfoNotice(
        `QTY ${clampedCount} produk disesuaikan agar tidak melebihi stok gudang yang tersedia.`
      );
    }
  }

  function openRequestStockModal(product: Product) {
    setRequestTarget(product);
    const existingQty = qtyMap[product.id] ?? 0;
    setRequestQtyInput(existingQty > 0 ? String(existingQty) : "");
    setRequestError(null);
  }

  function handleConfirmRequestStock() {
    if (!requestTarget) return;
    const parsed = parseInt(requestQtyInput, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setRequestError("Masukkan jumlah request stok minimal 1.");
      return;
    }
    const safe = Math.min(999999, Math.floor(parsed));
    setQtyMap((prev) => ({ ...prev, [requestTarget.id]: safe }));
    setErrorMsg(null);
    setInfoNotice(
      `Request stok "${requestTarget.nama_produk}" (${formatNumber(safe)} QTY) ditambahkan ke daftar Permintaan Barang.`
    );
    setRequestTarget(null);
    setRequestQtyInput("");
    setRequestError(null);
  }

  function setProductQty(productId: string, nextValue: number) {
    const prod = productById.get(productId);
    const availableStock = Number(prod?.stok ?? 0);
    const hasFiniteValue = Number.isFinite(nextValue);
    const floored = hasFiniteValue ? Math.floor(nextValue) : 0;

    if (mode === "permintaan_barang") {
      if (availableStock > 0 && floored > availableStock) {
        setErrorMsg(
          `Permintaan "${prod?.nama_produk ?? "produk ini"}" maksimal sesuai stok gudang (${formatNumber(availableStock)}).`
        );
      } else if (availableStock <= 0 && floored > 0) {
        // Produk stok kosong pada tab Permintaan wajib melalui modal Request Stok
        setQtyMap((prev) => ({
          ...prev,
          [productId]: Math.max(1, Math.min(999999, floored)),
        }));
        return;
      }
    }

    const maxAllowed =
      mode === "permintaan_barang" && availableStock > 0
        ? availableStock
        : 999999;
    const safe = hasFiniteValue ? Math.max(0, Math.min(maxAllowed, floored)) : 0;
    setQtyMap((prev) => {
      if (safe === 0) {
        if (!(productId in prev)) return prev;
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: safe };
    });
  }

  async function handlePhotoSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setErrorMsg(null);
    setUploadingPhoto(true);

    try {
      const compressed = await compressImageForUpload(file);

      const presignRes = await fetch("/api/uploads/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purpose: "attachment",
          contentType: compressed.contentType,
          fileSize: compressed.size,
        }),
      });

      const presignJson = (await presignRes.json()) as {
        error?: string;
        uploadUrl?: string;
        objectKey?: string;
      };

      if (!presignRes.ok || !presignJson.uploadUrl || !presignJson.objectKey) {
        throw new Error(presignJson.error ?? "Gagal menyiapkan unggah foto.");
      }

      const uploadRes = await fetch(presignJson.uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Type": compressed.contentType,
        },
        body: compressed.blob,
      });

      if (!uploadRes.ok) {
        throw new Error(
          "Gagal mengunggah foto ke penyimpanan. Pastikan koneksi stabil dan bucket 'media' sudah aktif."
        );
      }

      if (attachmentPreview) {
        URL.revokeObjectURL(attachmentPreview);
      }
      setAttachmentPreview(URL.createObjectURL(compressed.blob));
      setAttachmentKey(presignJson.objectKey);
      setAttachmentMeta(
        `${formatFileSize(compressed.size)} (${compressed.width}×${compressed.height}px) dari ${formatFileSize(compressed.originalSize)}`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Gagal memproses foto bukti."
      );
    } finally {
      setUploadingPhoto(false);
    }
  }

  function clearAttachment() {
    if (attachmentPreview) {
      URL.revokeObjectURL(attachmentPreview);
    }
    setAttachmentPreview(null);
    setAttachmentKey(null);
    setAttachmentMeta(null);
  }

  async function handleSubmit() {
    if (submittingRef.current || uploadingPhoto) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (selectedItems.length === 0) {
      setErrorMsg("Pilih minimal 1 produk dengan QTY lebih dari 0.");
      return;
    }

    if (mode === "permintaan_barang") {
      const overStockItem = selectedItems.find((item) => {
        const prod = productById.get(item.product_id);
        const stock = Number(prod?.stok ?? 0);
        return prod && stock > 0 && item.qty > stock;
      });
      if (overStockItem) {
        const prod = productById.get(overStockItem.product_id);
        setErrorMsg(
          `Permintaan "${prod?.nama_produk ?? "-"}" (${formatNumber(overStockItem.qty)}) melebihi stok gudang tersedia (${formatNumber(Number(prod?.stok ?? 0))}).`
        );
        return;
      }
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(trxDate)) {
      setErrorMsg("Tanggal transaksi tidak valid.");
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = crypto.randomUUID();
    }

    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("submit_transaction", {
        p_type: mode,
        p_trx_date: trxDate,
        p_notes: notes.trim() || null,
        p_attachment_key: attachmentKey,
        p_items: selectedItems,
        p_sales_user_id: isAdmin ? selectedSalesId : null,
        p_idempotency_key: idempotencyKeyRef.current,
      });

      if (error) {
        setErrorMsg(error.message || "Gagal menyimpan laporan. Coba lagi.");
        return;
      }

      // Reset idempotency key hanya setelah transaksi berhasil tersimpan
      idempotencyKeyRef.current = null;

      // Siapkan ringkasan untuk dikirim ke WhatsApp sebelum form di-reset
      const productById = new Map(products.map((p) => [p.id, p]));
      const submittedSalesName = isAdmin
        ? (salesOptions.find((s) => s.id === selectedSalesId)?.full_name ??
          profile.full_name)
        : profile.full_name;
      const waItems = selectedItems.map((si) => {
        const prod = productById.get(si.product_id);
        return {
          sku_baru: prod?.sku_baru ?? si.product_id.slice(0, 8),
          sku_lama: prod?.sku_lama ?? null,
          nama_produk: prod?.nama_produk ?? "Produk",
          qty: si.qty,
          harga: Number(prod?.harga ?? 0),
        };
      });
      const waMessage = buildWhatsAppReportMessage({
        type: mode,
        salesName: submittedSalesName,
        trxDate,
        submittedTimeLabel: formatTimeWIB(new Date().toISOString()),
        items: waItems,
        notes: notes.trim() || null,
        hasAttachment: Boolean(attachmentKey),
      });
      setLastSubmitted({
        type: mode,
        salesName: submittedSalesName,
        trxDate,
        totalSku: selectedSkuCount,
        totalQty,
        waMessage,
        waUrl: buildWhatsAppShareUrl(waMessage),
      });
      setCopiedWa(false);
      setSentToAdminChat(false);
      setAdminChatError(null);
      setSentAdminNames([]);
      setShareDialogOpen(true);

      const modeLabel = mode === "penjualan" ? "Penjualan" : "Permintaan Barang";
      void recordActivityEvent(
        "SUBMIT_TRX",
        {
          type: mode,
          trx_date: trxDate,
          sales_name: submittedSalesName,
          total_sku: selectedSkuCount,
          total_qty: totalQty,
          total_harga: totalHarga,
        },
        { captureGps: true }
      );
      setSuccessMsg(
        `Laporan ${modeLabel} terkirim (${formatNumber(selectedSkuCount)} SKU, total ${formatNumber(totalQty)} QTY${
          totalHarga > 0 ? `, total harga ${formatRupiah(totalHarga)}` : ""
        }).`
      );
      setQtyMap({});
      setNotes("");
      setShowOnlySelected(false);
      clearAttachment();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setErrorMsg(
        "Koneksi terputus saat mengirim laporan. Input Anda masih tersimpan, silakan coba kirim ulang."
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleSendToAdminChat() {
    if (!lastSubmitted || sendingToAdminChat || sentToAdminChat) return;
    setSendingToAdminChat(true);
    setAdminChatError(null);

    try {
      let adminTargets: ChatContact[] = chatContacts.filter(
        (c) => c.role === "admin" && c.id !== profile.id
      );

      if (adminTargets.length === 0) {
        const res = await fetch("/api/chat/contacts", { cache: "no-store" });
        if (res.ok) {
          const json = (await res.json()) as { contacts?: ChatContact[] };
          adminTargets = (json.contacts ?? []).filter(
            (c) => c.role === "admin" && c.id !== profile.id
          );
        }
      }

      if (adminTargets.length === 0) {
        setAdminChatError("Belum ada akun Admin aktif yang tersedia untuk menerima chat.");
        return;
      }

      const rawText = lastSubmitted.waMessage.replace(/\*/g, "").trim();
      const bodyText =
        rawText.length > 2000
          ? `${rawText.slice(0, 1980).trimEnd()}\n... (terpotong)`
          : rawText;

      const rows = adminTargets.map((admin) => ({
        room_type: "direct" as const,
        sender_id: profile.id,
        recipient_id: admin.id,
        message_type: "text" as const,
        body: bodyText,
      }));

      const supabase = createClient();
      const { error } = await supabase.from("chat_messages").insert(rows);
      if (error) {
        setAdminChatError(
          error.message || "Gagal mengirim pesan ke chat Admin."
        );
        return;
      }

      setSentToAdminChat(true);
      setSentAdminNames(adminTargets.map((a) => a.full_name));
    } catch {
      setAdminChatError("Koneksi gagal saat mengirim pesan ke chat Admin.");
    } finally {
      setSendingToAdminChat(false);
    }
  }

  async function handleCopyWaMessage() {
    if (!lastSubmitted) return;
    try {
      await navigator.clipboard.writeText(lastSubmitted.waMessage);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2000);
    } catch {
      setErrorMsg("Browser tidak mengizinkan salin otomatis. Silakan salin teks secara manual.");
    }
  }

  const isSalesMode = mode === "penjualan";

  return (
    <div className="space-y-4">
      {/* Tab Tegas Penjualan vs Permintaan Barang */}
      <div
        role="tablist"
        aria-label="Jenis formulir"
        className="grid grid-cols-2 gap-2 rounded-lg border border-[#E2E8F0] bg-white p-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={isSalesMode}
          onClick={() => switchMode("penjualan")}
          className={cn(
            "pressable flex h-12 items-center justify-center rounded-md border text-sm font-semibold cursor-pointer",
            isSalesMode
              ? "border-[#0F766E] bg-[#0F766E] text-white"
              : "border-transparent bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
          )}
        >
          Penjualan
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!isSalesMode}
          onClick={() => switchMode("permintaan_barang")}
          className={cn(
            "pressable flex h-12 items-center justify-center rounded-md border text-sm font-semibold cursor-pointer",
            !isSalesMode
              ? "border-[#B45309] bg-[#B45309] text-white"
              : "border-transparent bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
          )}
        >
          Permintaan Barang
        </button>
      </div>

      {infoNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-2 rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" strokeWidth={1.75} />
            <span>{infoNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setInfoNotice(null)}
            className="text-[#B45309] hover:opacity-75 cursor-pointer"
            aria-label="Tutup pemberitahuan"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Status Alert */}
      {successMsg && (
        <div
          role="status"
          className="flex flex-col gap-2.5 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-sm text-[#15803D] sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{successMsg}</span>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            {lastSubmitted && (
              <a
                href={lastSubmitted.waUrl}
                target="_blank"
                rel="noreferrer"
                className="pressable inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#15803D] px-3 text-xs font-medium text-white hover:bg-[#166534]"
              >
                <MessageCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                Kirim ke WA
              </a>
            )}
            <button
              type="button"
              onClick={() => setSuccessMsg(null)}
              className="text-[#15803D] hover:opacity-75 cursor-pointer"
              aria-label="Tutup pesan sukses"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[#BE123C] hover:opacity-75"
            aria-label="Tutup pesan error"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {/* Header Identitas & Tanggal */}
      <section
        className={cn(
          "rounded-lg border p-3.5 sm:p-4",
          isSalesMode
            ? "border-[#99F6E4] bg-[#F0FDFA]"
            : "border-[#FDE68A] bg-[#FFFBEB]"
        )}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <p
            className={cn(
              "text-xs font-semibold uppercase tracking-wide",
              isSalesMode ? "text-[#0F766E]" : "text-[#B45309]"
            )}
          >
            {isSalesMode ? "Form Input Penjualan" : "Form Permintaan Barang"}
          </p>
          <span className="text-xs text-[#475569]">Zona waktu WIB</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor="sales-name"
              className="block text-xs font-medium text-[#475569]"
            >
              Nama Sales
            </label>
            {isAdmin && salesOptions.length > 0 ? (
              <select
                id="sales-name"
                value={selectedSalesId}
                onChange={(e) => setSelectedSalesId(e.target.value)}
                className="flex h-11 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F172A]/20"
              >
                {salesOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            ) : (
              <Input
                id="sales-name"
                value={profile.full_name}
                readOnly
                disabled
                className="bg-white/80 font-medium text-[#0F172A] disabled:opacity-100"
              />
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="trx-date"
              className="block text-xs font-medium text-[#475569]"
            >
              Tanggal
            </label>
            <Input
              id="trx-date"
              type="date"
              value={trxDate}
              min={isAdmin ? undefined : minSalesDate}
              max={isAdmin ? undefined : maxSalesDate}
              onChange={(e) => setTrxDate(e.target.value)}
              className="bg-white tabular-nums"
            />
            {!isAdmin && (
              <p className="text-[11px] text-[#475569] tabular-nums">
                Rentang diizinkan: {minSalesDate} s.d. {maxSalesDate}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Kartu Limit Penjualan Sales (tampil khusus pada tab Permintaan Barang) */}
      {!isSalesMode && (() => {
        const limitAmount = Number(salesLimit?.limit_amount ?? 0);
        const hasLimit = limitAmount > 0;
        const remainingLimit = limitAmount - totalHarga;
        const isOverLimit = hasLimit && totalHarga > limitAmount;
        const isNearLimit = hasLimit && !isOverLimit && totalHarga >= limitAmount * 0.8;
        const usagePct = hasLimit
          ? Math.min(100, Math.round((totalHarga / limitAmount) * 100))
          : 0;

        return (
          <section
            aria-label="Limit penjualan akun Sales"
            className={cn(
              "rounded-lg border px-3.5 py-3 text-xs",
              isOverLimit
                ? "border-[#FECDD3] bg-[#FFF1F2]"
                : isNearLimit
                  ? "border-[#FDE68A] bg-[#FFFBEB]"
                  : "border-[#E2E8F0] bg-white"
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                    isOverLimit
                      ? "border-[#FECDD3] bg-white text-[#BE123C]"
                      : "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]"
                  )}
                >
                  <Wallet className="h-4 w-4" strokeWidth={1.75} />
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#475569]">
                    {isAdmin && targetSalesId !== profile.id
                      ? "Limit Penjualan Sales Terpilih"
                      : "Limit Penjualan Anda"}
                  </p>
                  <p
                    className={cn(
                      "font-mono text-base font-bold leading-tight tabular-nums",
                      !hasLimit
                        ? "text-[#475569]"
                        : isOverLimit
                          ? "text-[#BE123C]"
                          : "text-[#0F766E]"
                    )}
                  >
                    {hasLimit ? formatRupiah(limitAmount) : "Belum diatur Admin"}
                  </p>
                </div>
              </div>

              {hasLimit && (
                <div className="text-right">
                  <p className="text-[11px] text-[#475569]">
                    {isOverLimit ? "Melebihi limit" : "Sisa limit"}
                  </p>
                  <p
                    className={cn(
                      "font-mono text-sm font-bold tabular-nums",
                      isOverLimit
                        ? "text-[#BE123C]"
                        : isNearLimit
                          ? "text-[#B45309]"
                          : "text-[#15803D]"
                    )}
                  >
                    {isOverLimit
                      ? formatRupiah(Math.abs(remainingLimit))
                      : formatRupiah(remainingLimit)}
                  </p>
                </div>
              )}
            </div>

            {hasLimit && (
              <div className="mt-2.5 space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      isOverLimit
                        ? "bg-[#BE123C]"
                        : isNearLimit
                          ? "bg-[#B45309]"
                          : "bg-[#0F766E]"
                    )}
                    style={{ width: `${usagePct}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#475569] tabular-nums">
                  <span>
                    Total Permintaan:{" "}
                    <strong className="font-mono text-[#0F172A]">
                      {formatRupiah(totalHarga)}
                    </strong>{" "}
                    ({usagePct}%)
                  </span>
                  {isOverLimit && (
                    <span className="font-semibold text-[#BE123C]">
                      Total melebihi limit penjualan Anda
                    </span>
                  )}
                </div>
              </div>
            )}

            {salesLimit?.notes && (
              <p className="mt-2 border-t border-[#E2E8F0] pt-2 text-[11px] text-[#475569]">
                Catatan Admin: {salesLimit.notes}
              </p>
            )}
          </section>
        );
      })()}

      {/* Panel Ringkasan + Submit + Search Sticky */}
      <div className="sticky top-14 z-20 -mx-3 space-y-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 sm:mx-0 sm:rounded-lg sm:border sm:bg-white sm:px-3.5 sm:py-3">
        {/* Ringkasan & Tombol Simpan Laporan */}
        <div
          className={cn(
            "flex items-center justify-between gap-3 rounded-md border px-3 py-2",
            isSalesMode
              ? "border-[#99F6E4] bg-[#F0FDFA]"
              : "border-[#FDE68A] bg-[#FFFBEB]"
          )}
        >
          <button
            type="button"
            onClick={() => {
              if (selectedSkuCount > 0) setCartPreviewOpen(true);
            }}
            disabled={selectedSkuCount === 0}
            className={cn(
              "min-w-0 text-left rounded-md px-1.5 py-0.5 -mx-1.5 transition-colors",
              selectedSkuCount > 0
                ? "hover:bg-white/70 cursor-pointer"
                : "cursor-default"
            )}
            aria-label="Lihat daftar barang yang dipilih"
          >
            <p className="flex items-center gap-1 text-xs font-medium text-[#475569]">
              <span>{isSalesMode ? "Mode Penjualan" : "Mode Permintaan"}</span>
              {selectedSkuCount > 0 && (
                <span
                  className={cn(
                    "inline-flex items-center gap-0.5 text-[11px] font-semibold",
                    isSalesMode ? "text-[#0F766E]" : "text-[#B45309]"
                  )}
                >
                  · Lihat daftar
                  <ChevronDown className="h-3 w-3" strokeWidth={2} />
                </span>
              )}
            </p>
            <p className="truncate text-sm font-semibold text-[#0F172A] tabular-nums">
              {formatNumber(selectedSkuCount)} SKU dipilih · Total{" "}
              {formatNumber(totalQty)} QTY
            </p>
            <p className="truncate text-xs text-[#475569] tabular-nums">
              Total Harga:{" "}
              <span
                className={cn(
                  "font-mono font-semibold",
                  isSalesMode ? "text-[#0F766E]" : "text-[#B45309]"
                )}
              >
                {formatRupiah(totalHarga)}
              </span>
            </p>
          </button>
          <Button
            variant={isSalesMode ? "sales" : "request"}
            size="default"
            onClick={handleSubmit}
            disabled={isSubmitting || uploadingPhoto || selectedSkuCount === 0}
            className="shrink-0"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                Mengirim...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" strokeWidth={1.75} />
                Simpan Laporan
              </>
            )}
          </Button>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
            strokeWidth={1.75}
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode atau nama barang (cth: 410881, 315517, torabika)"
            aria-label="Cari kode atau nama barang"
            className="pl-9 pr-9"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
              aria-label="Hapus pencarian"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {selectedSkuCount > 0 && (
            <button
              type="button"
              onClick={() => setShowOnlySelected((prev) => !prev)}
              className={cn(
                "h-8 shrink-0 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer tabular-nums whitespace-nowrap",
                showOnlySelected
                  ? isSalesMode
                    ? "border-[#0F766E] bg-[#0F766E] text-white"
                    : "border-[#B45309] bg-[#B45309] text-white"
                  : "border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9]"
              )}
            >
              Dipilih ({selectedSkuCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setStockFilter("all");
              setActiveCategory("SEMUA");
            }}
            className={cn(
              "h-8 shrink-0 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
              stockFilter === "all" && activeCategory === "SEMUA"
                ? "border-[#0F172A] bg-[#0F172A] text-white"
                : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            )}
          >
            Semua
          </button>
          {!isSalesMode && (
            <>
              <button
                type="button"
                onClick={() =>
                  setStockFilter((prev) => (prev === "ready" ? "all" : "ready"))
                }
                className={cn(
                  "h-8 shrink-0 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer tabular-nums whitespace-nowrap",
                  stockFilter === "ready"
                    ? "border-[#0F766E] bg-[#0F766E] text-white"
                    : "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]"
                )}
              >
                Stok Ready ({formatNumber(stockCounts.ready)})
              </button>
              <button
                type="button"
                onClick={() =>
                  setStockFilter((prev) => (prev === "empty" ? "all" : "empty"))
                }
                className={cn(
                  "h-8 shrink-0 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer tabular-nums whitespace-nowrap",
                  stockFilter === "empty"
                    ? "border-[#BE123C] bg-[#BE123C] text-white"
                    : "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6]"
                )}
              >
                Stok Kosong ({formatNumber(stockCounts.empty)})
              </button>
            </>
          )}
          {categories
            .filter((cat) => cat !== "SEMUA")
            .map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={cn(
                  "h-8 shrink-0 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap",
                  activeCategory === cat
                    ? "border-[#0F172A] bg-[#0F172A] text-white"
                    : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                )}
              >
                {cat}
              </button>
            ))}
        </div>
      </div>

      {/* Daftar Produk Padat (Compact Mobile Row) */}
      <section className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2 text-xs font-medium text-[#475569]">
          <span>
            Daftar Barang ({formatNumber(filteredProducts.length)})
          </span>
          <span className="hidden sm:inline">QTY</span>
        </div>

        {filteredProducts.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm font-medium text-[#0F172A]">
              Barang tidak ditemukan
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              Coba kata kunci lain atau ubah filter kategori.
            </p>
            {(search ||
              activeCategory !== "SEMUA" ||
              stockFilter !== "all" ||
              showOnlySelected) && (
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => {
                  setSearch("");
                  setActiveCategory("SEMUA");
                  setStockFilter("all");
                  setShowOnlySelected(false);
                }}
              >
                Reset Filter
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-[#E2E8F0]">
            {filteredProducts.map((product) => {
              const qty = qtyMap[product.id] ?? 0;
              const imgSrc = getProductImageSrc(product);

              const stock = Number(product.stok ?? 0);
              const isOutOfStock = stock <= 0;
              const isRequestZeroStock = !isSalesMode && isOutOfStock;
              const isAtStockCap = !isSalesMode && !isOutOfStock && qty >= stock;

              return (
                <li
                  key={product.id}
                  className={cn(
                    "flex flex-col gap-2.5 px-3 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-3.5",
                    isRequestZeroStock && qty === 0 && "bg-[#FFF1F2]/40",
                    qty > 0 && (isSalesMode ? "bg-[#F0FDFA]/70" : "bg-[#FFFBEB]/70")
                  )}
                >
                  <div className="flex min-w-0 items-start gap-3">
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
                        className="shrink-0 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] transition-colors hover:border-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] cursor-zoom-in"
                      >
                        <img
                          src={imgSrc}
                          alt={product.nama_produk}
                          loading="lazy"
                          className="h-11 w-11 rounded-md object-cover"
                        />
                      </button>
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]">
                        <Package className="h-5 w-5" strokeWidth={1.5} />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#0F172A] tabular-nums">
                          {product.sku_baru}
                        </span>
                        {product.sku_lama && (
                          <span className="inline-flex rounded border border-[#E2E8F0] bg-white px-1.5 py-0.5 font-mono text-[11px] text-[#475569] tabular-nums">
                            LAMA: {product.sku_lama}
                          </span>
                        )}
                        {product.satuan_default && (
                          <span className="text-[11px] text-[#64748B]">
                            {product.satuan_default}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-medium leading-snug text-[#0F172A]">
                        {product.nama_produk}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                        {Number(product.harga ?? 0) > 0 && (
                          <span className="font-medium text-[#0F766E]">
                            {formatRupiah(Number(product.harga ?? 0))}
                          </span>
                        )}
                        {!isSalesMode && (
                          <span
                            className={cn(
                              Number(product.stok ?? 0) === 0
                                ? "text-[#BE123C]"
                                : Number(product.stok ?? 0) <= 10
                                  ? "text-[#B45309]"
                                  : "text-[#475569]"
                            )}
                          >
                            Stok: {formatNumber(Number(product.stok ?? 0))}
                          </span>
                        )}
                        {product.area_cover && (
                          <span className="font-sans text-[#475569]">
                            · {product.area_cover}
                          </span>
                        )}
                        {product.nama_tl && (
                          <span className="font-sans text-[#64748B]">
                            · TL: {product.nama_tl}
                          </span>
                        )}
                      </div>
                      {qty > 0 && Number(product.harga ?? 0) > 0 && (
                        <p
                          className={cn(
                            "mt-1 font-mono text-[11px] font-semibold tabular-nums",
                            isSalesMode ? "text-[#0F766E]" : "text-[#B45309]"
                          )}
                        >
                          Subtotal: {formatRupiah(Number(product.harga ?? 0) * qty)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Stepper QTY minimal 44x44px; pada Permintaan stok 0 wajib lewat tombol Request Stok */}
                  {isRequestZeroStock ? (
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                      {qty > 0 ? (
                        <>
                          <span className="inline-flex h-9 items-center rounded border border-[#FDE68A] bg-[#FFFBEB] px-2.5 font-mono text-xs font-semibold text-[#B45309] tabular-nums">
                            Request: {formatNumber(qty)} QTY
                          </span>
                          <button
                            type="button"
                            onClick={() => openRequestStockModal(product)}
                            className="pressable inline-flex h-10 items-center justify-center rounded-md border border-[#B45309] bg-[#B45309] px-3 text-xs font-semibold text-white hover:bg-[#92400E] cursor-pointer whitespace-nowrap"
                          >
                            Ubah Request
                          </button>
                          <button
                            type="button"
                            onClick={() => setProductQty(product.id, 0)}
                            aria-label={`Batalkan request ${product.nama_produk}`}
                            className="pressable inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#FECDD3] bg-white text-[#BE123C] hover:bg-[#FFF1F2] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </>
                      ) : (
                        <>
                          <span className="inline-flex h-8 items-center rounded border border-[#FECDD3] bg-[#FFF1F2] px-2.5 text-[11px] font-semibold text-[#BE123C]">
                            Stok kosong
                          </span>
                          <button
                            type="button"
                            onClick={() => openRequestStockModal(product)}
                            className="pressable inline-flex h-10 items-center justify-center rounded-md border border-[#B45309] bg-[#FFFBEB] px-3 text-xs font-semibold text-[#B45309] hover:bg-[#FEF3C7] cursor-pointer whitespace-nowrap"
                          >
                            Request Stok
                          </button>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setProductQty(product.id, qty - 1)}
                          disabled={qty === 0}
                          aria-label={`Kurangi QTY ${product.nama_produk}`}
                          className="pressable inline-flex h-11 w-11 items-center justify-center rounded-md border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                        >
                          <Minus className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={!isSalesMode ? stock : 999999}
                          value={qty === 0 ? "" : qty}
                          placeholder="0"
                          aria-label={`QTY ${product.nama_produk}`}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === "") {
                              setProductQty(product.id, 0);
                            } else {
                              setProductQty(product.id, parseInt(raw, 10));
                            }
                          }}
                          className={cn(
                            "h-11 w-16 rounded-md border bg-white text-center font-mono text-base font-semibold text-[#0F172A] tabular-nums focus-visible:outline-none focus-visible:ring-2",
                            qty > 0
                              ? isSalesMode
                                ? "border-[#0F766E] focus-visible:ring-[#0F766E]/25"
                                : "border-[#B45309] focus-visible:ring-[#B45309]/25"
                              : "border-[#CBD5E1] focus-visible:ring-[#0F172A]/20"
                          )}
                        />
                        <button
                          type="button"
                          onClick={() => setProductQty(product.id, qty + 1)}
                          disabled={isAtStockCap}
                          aria-label={`Tambah QTY ${product.nama_produk}`}
                          className={cn(
                            "pressable inline-flex h-11 w-11 items-center justify-center rounded-md border text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                            isSalesMode
                              ? "border-[#0F766E] bg-[#0F766E] hover:bg-[#115E59]"
                              : "border-[#B45309] bg-[#B45309] hover:bg-[#92400E]"
                          )}
                        >
                          <Plus className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      </div>
                      {isAtStockCap && (
                        <p className="text-[11px] font-medium text-[#B45309] tabular-nums">
                          Maks. sesuai stok ({formatNumber(stock)})
                        </p>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Preview Barang yang Sudah Ditambahkan */}
      {selectedPreviewItems.length > 0 && (
        <section
          aria-label="Preview barang yang sudah dipilih"
          className={cn(
            "overflow-hidden rounded-lg border bg-white",
            isSalesMode ? "border-[#99F6E4]" : "border-[#FDE68A]"
          )}
        >
          <div
            className={cn(
              "flex items-center justify-between gap-2 border-b px-3.5 py-2.5",
              isSalesMode
                ? "border-[#99F6E4] bg-[#F0FDFA]"
                : "border-[#FDE68A] bg-[#FFFBEB]"
            )}
          >
            <div className="min-w-0">
              <p
                className={cn(
                  "text-xs font-semibold",
                  isSalesMode ? "text-[#0F766E]" : "text-[#B45309]"
                )}
              >
                Preview Barang Dipilih ({formatNumber(selectedSkuCount)} SKU)
              </p>
              <p className="text-[11px] text-[#475569] tabular-nums">
                Total {formatNumber(totalQty)} QTY
                {totalHarga > 0 && ` · ${formatRupiah(totalHarga)}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setQtyMap({});
                setShowOnlySelected(false);
              }}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[#FECDD3] bg-white px-2.5 text-[11px] font-medium text-[#BE123C] hover:bg-[#FFF1F2] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Kosongkan
            </button>
          </div>

          <ul className="max-h-72 divide-y divide-[#E2E8F0] overflow-y-auto">
            {selectedPreviewItems.map((item) => {
              const atCap = !isSalesMode && item.stok > 0 && item.qty >= item.stok;
              const isRequestZero = !isSalesMode && item.stok <= 0;
              return (
                <li
                  key={item.product_id}
                  className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-[#0F172A] tabular-nums">
                        {item.sku_baru}
                      </span>
                      <span className="truncate font-medium text-[#0F172A]">
                        {item.nama_produk}
                      </span>
                      {isRequestZero && (
                        <span className="rounded border border-[#FECDD3] bg-[#FFF1F2] px-1.5 py-0 text-[10px] font-medium text-[#BE123C]">
                          Request Stok
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-[#475569] tabular-nums">
                      {item.harga > 0 ? (
                        <>
                          {formatRupiah(item.harga)} × {formatNumber(item.qty)} ={" "}
                          <span
                            className={cn(
                              "font-semibold",
                              isSalesMode ? "text-[#0F766E]" : "text-[#B45309]"
                            )}
                          >
                            {formatRupiah(item.subtotal)}
                          </span>
                        </>
                      ) : (
                        <span>QTY: {formatNumber(item.qty)}</span>
                      )}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setProductQty(item.product_id, item.qty - 1)}
                      aria-label={`Kurangi QTY ${item.nama_produk}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                    >
                      <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                    <span className="min-w-[28px] text-center font-mono text-xs font-semibold text-[#0F172A] tabular-nums">
                      {formatNumber(item.qty)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setProductQty(item.product_id, item.qty + 1)}
                      disabled={atCap}
                      aria-label={`Tambah QTY ${item.nama_produk}`}
                      className={cn(
                        "inline-flex h-8 w-8 items-center justify-center rounded border text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                        isSalesMode
                          ? "border-[#0F766E] bg-[#0F766E] hover:bg-[#115E59]"
                          : "border-[#B45309] bg-[#B45309] hover:bg-[#92400E]"
                      )}
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductQty(item.product_id, 0)}
                      aria-label={`Hapus ${item.nama_produk}`}
                      className="ml-0.5 inline-flex h-8 w-8 items-center justify-center rounded text-[#BE123C] hover:bg-[#FFF1F2] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Catatan & Foto Bukti Opsional */}
      <section className="space-y-3 rounded-lg border border-[#E2E8F0] bg-white p-3.5 sm:p-4">
        <div className="space-y-1.5">
          <label
            htmlFor="trx-notes"
            className="block text-xs font-medium text-[#475569]"
          >
            Catatan (opsional)
          </label>
          <Textarea
            id="trx-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={500}
            placeholder="Contoh: pengiriman pagi, toko tutup sementara, dll."
            className="min-h-[72px]"
          />
        </div>

        <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#0F172A]">
                Foto Bukti (opsional)
              </p>
              <p className="text-[11px] text-[#64748B]">
                Otomatis dikompres WebP (target &lt; 100 KB, maks. 1 MB)
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoSelected}
              className="hidden"
            />
            <Button
              variant="outline"
              size="sm"
              className="h-10"
              disabled={!storageEnabled || uploadingPhoto}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadingPhoto ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  Mengunggah...
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" strokeWidth={1.75} />
                  {attachmentKey ? "Ganti Foto" : "Lampirkan Foto"}
                </>
              )}
            </Button>
          </div>

          {!storageEnabled && (
            <p className="text-[11px] text-[#B45309]">
              Upload foto belum aktif karena konfigurasi server Supabase Storage belum lengkap.
            </p>
          )}

          {attachmentPreview && (
            <div className="flex items-center gap-3 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2">
              <button
                type="button"
                onClick={() =>
                  setPreviewTarget({
                    src: attachmentPreview,
                    title: "Foto Bukti Transaksi",
                    subtitle: attachmentKey ?? undefined,
                  })
                }
                aria-label="Perbesar foto bukti"
                className="shrink-0 rounded border border-[#E2E8F0] transition-colors hover:border-[#0F766E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] cursor-zoom-in"
              >
                <img
                  src={attachmentPreview}
                  alt="Pratinjau foto bukti"
                  className="h-14 w-14 rounded object-cover"
                />
              </button>
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-medium text-[#15803D]">Foto berhasil diunggah</p>
                {attachmentMeta && (
                  <p className="font-mono text-[11px] text-[#0F766E] tabular-nums">
                    {attachmentMeta}
                  </p>
                )}
                <p className="truncate font-mono text-[11px] text-[#475569]">
                  {attachmentKey}
                </p>
              </div>
              <button
                type="button"
                onClick={clearAttachment}
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]"
                aria-label="Hapus lampiran foto"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Modal Preview Daftar Barang Dipilih */}
      <Dialog open={cartPreviewOpen} onOpenChange={setCartPreviewOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Barang Dipilih ({formatNumber(selectedSkuCount)} SKU)
            </DialogTitle>
            <DialogDescription className="tabular-nums">
              {isSalesMode ? "Mode Penjualan" : "Mode Permintaan Barang"} · Total{" "}
              {formatNumber(totalQty)} QTY · {formatRupiah(totalHarga)}
            </DialogDescription>
          </DialogHeader>

          {selectedPreviewItems.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#475569]">
              Belum ada barang yang dipilih.
            </p>
          ) : (
            <div className="space-y-3">
              <ul className="max-h-72 divide-y divide-[#E2E8F0] overflow-y-auto rounded-md border border-[#E2E8F0]">
                {selectedPreviewItems.map((item) => {
                  const atCap = !isSalesMode && item.stok > 0 && item.qty >= item.stok;
                  const isRequestZero = !isSalesMode && item.stok <= 0;
                  return (
                    <li
                      key={item.product_id}
                      className="flex items-center justify-between gap-2.5 px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-mono text-[11px] font-semibold text-[#475569] tabular-nums">
                            {item.sku_baru}
                          </p>
                          {isRequestZero && (
                            <span className="rounded border border-[#FECDD3] bg-[#FFF1F2] px-1.5 py-0 text-[10px] font-medium text-[#BE123C]">
                              Request Stok
                            </span>
                          )}
                        </div>
                        <p className="truncate font-medium text-[#0F172A]">
                          {item.nama_produk}
                        </p>
                        {item.harga > 0 && (
                          <p className="font-mono text-[11px] text-[#0F766E] tabular-nums">
                            {formatRupiah(item.harga)} × {formatNumber(item.qty)} ={" "}
                            {formatRupiah(item.subtotal)}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setProductQty(item.product_id, item.qty - 1)}
                          aria-label={`Kurangi QTY ${item.nama_produk}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <span className="min-w-[26px] text-center font-mono text-xs font-semibold tabular-nums">
                          {formatNumber(item.qty)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setProductQty(item.product_id, item.qty + 1)}
                          disabled={atCap}
                          aria-label={`Tambah QTY ${item.nama_produk}`}
                          className={cn(
                            "inline-flex h-8 w-8 items-center justify-center rounded border text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                            isSalesMode
                              ? "border-[#0F766E] bg-[#0F766E] hover:bg-[#115E59]"
                              : "border-[#B45309] bg-[#B45309] hover:bg-[#92400E]"
                          )}
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setProductQty(item.product_id, 0)}
                          aria-label={`Hapus ${item.nama_produk}`}
                          className="ml-0.5 inline-flex h-8 w-8 items-center justify-center rounded text-[#BE123C] hover:bg-[#FFF1F2] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="flex items-center justify-between rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs">
                <span className="font-medium text-[#475569]">Total Harga</span>
                <span
                  className={cn(
                    "font-mono text-sm font-bold tabular-nums",
                    isSalesMode ? "text-[#0F766E]" : "text-[#B45309]"
                  )}
                >
                  {formatRupiah(totalHarga)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-[#BE123C] border-[#FECDD3] hover:bg-[#FFF1F2]"
                  onClick={() => {
                    setQtyMap({});
                    setShowOnlySelected(false);
                    setCartPreviewOpen(false);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Kosongkan Semua
                </Button>
                <Button
                  variant={isSalesMode ? "sales" : "request"}
                  size="sm"
                  onClick={() => setCartPreviewOpen(false)}
                >
                  Selesai Cek
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ImagePreviewDialog
        target={previewTarget}
        onClose={() => setPreviewTarget(null)}
      />

      {/* Modal Request Stok (khusus produk stok 0 di tab Permintaan Barang) */}
      <Dialog
        open={requestTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRequestTarget(null);
            setRequestQtyInput("");
            setRequestError(null);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          {requestTarget && (
            <>
              <DialogHeader>
                <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded border border-[#FECDD3] bg-[#FFF1F2] px-2 py-0.5 text-xs font-medium text-[#BE123C]">
                  Stok Kosong
                </div>
                <DialogTitle>Request Stok ke Admin</DialogTitle>
                <DialogDescription>
                  <span className="font-mono font-semibold text-[#0F172A]">
                    [{requestTarget.sku_baru}]
                  </span>{" "}
                  {requestTarget.nama_produk}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="request-stok-qty"
                    className="block text-xs font-medium text-[#0F172A]"
                  >
                    Jumlah Stok yang Diminta (bebas)
                  </label>
                  <Input
                    id="request-stok-qty"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={999999}
                    autoFocus
                    placeholder="Contoh: 50"
                    value={requestQtyInput}
                    onChange={(e) => {
                      setRequestQtyInput(e.target.value);
                      setRequestError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleConfirmRequestStock();
                      }
                    }}
                    className="h-11 font-mono text-base font-semibold tabular-nums"
                  />
                  {Number(requestTarget.harga ?? 0) > 0 &&
                    parseInt(requestQtyInput, 10) > 0 && (
                      <p className="font-mono text-[11px] font-medium text-[#B45309] tabular-nums">
                        Estimasi nilai:{" "}
                        {formatRupiah(
                          Number(requestTarget.harga ?? 0) *
                            Math.min(999999, parseInt(requestQtyInput, 10))
                        )}
                      </p>
                    )}
                  {requestError && (
                    <p className="text-xs text-[#BE123C]">{requestError}</p>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setRequestTarget(null);
                      setRequestQtyInput("");
                      setRequestError(null);
                    }}
                  >
                    Batal
                  </Button>
                  <Button
                    type="button"
                    variant="request"
                    size="sm"
                    onClick={handleConfirmRequestStock}
                  >
                    Simpan Request Stok
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Sukses & Kirim WhatsApp */}
      <Dialog open={shareDialogOpen} onOpenChange={setShareDialogOpen}>
        <DialogContent className="max-w-md">
          {lastSubmitted && (
            <>
              <DialogHeader>
                <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded border border-[#BBF7D0] bg-[#F0FDF4] px-2 py-0.5 text-xs font-medium text-[#15803D]">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Tersimpan di Server
                </div>
                <DialogTitle>Laporan Berhasil Dikirim</DialogTitle>
                <DialogDescription className="tabular-nums">
                  {lastSubmitted.type === "penjualan"
                    ? "Penjualan"
                    : "Permintaan Barang"}{" "}
                  · {formatNumber(lastSubmitted.totalSku)} SKU · Total{" "}
                  {formatNumber(lastSubmitted.totalQty)} QTY
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                    <p className="font-medium text-[#475569]">
                      Pratinjau Pesan WhatsApp
                    </p>
                    <p className="font-mono text-[11px] text-[#15803D] tabular-nums">
                      Tujuan Admin: {ADMIN_WHATSAPP_DISPLAY}
                    </p>
                  </div>
                  <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-sans text-xs leading-relaxed text-[#0F172A]">
                    {lastSubmitted.waMessage}
                  </pre>
                </div>

                {adminChatError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-[#FECDD3] bg-[#FFF1F2] px-3 py-2 text-xs text-[#BE123C]"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>{adminChatError}</span>
                  </div>
                )}

                {sentToAdminChat && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs text-[#15803D]"
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      Terkirim ke chat Admin
                      {sentAdminNames.length > 0
                        ? ` (${sentAdminNames.join(", ")})`
                        : ""}
                    </span>
                    <Link
                      href={isAdmin ? "/admin/chat" : "/chat"}
                      className="font-semibold underline underline-offset-2 hover:opacity-80"
                    >
                      Buka Chat
                    </Link>
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="sales"
                    className="h-11 w-full shrink-0"
                    onClick={() => void handleSendToAdminChat()}
                    disabled={sendingToAdminChat || sentToAdminChat}
                  >
                    {sendingToAdminChat ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                        Mengirim ke Chat Admin...
                      </>
                    ) : sentToAdminChat ? (
                      <>
                        <Check className="h-4 w-4" strokeWidth={2} />
                        Terkirim ke Chat Admin
                      </>
                    ) : (
                      <>
                        <MessageSquare className="h-4 w-4" strokeWidth={1.75} />
                        Kirim Chat ke Admin (Aplikasi)
                      </>
                    )}
                  </Button>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <a
                      href={lastSubmitted.waUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="pressable inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-[#15803D] px-4 text-sm font-medium text-white hover:bg-[#166534] sm:flex-1"
                    >
                      <MessageCircle className="h-4 w-4" strokeWidth={1.75} />
                      Kirim ke WhatsApp
                    </a>
                    <Button
                      variant="outline"
                      onClick={() => void handleCopyWaMessage()}
                      className="h-11 shrink-0"
                    >
                      {copiedWa ? (
                        <>
                          <Check className="h-4 w-4 text-[#15803D]" strokeWidth={2} />
                          Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" strokeWidth={1.75} />
                          Salin Teks
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                <div className="flex justify-end border-t border-[#E2E8F0] pt-3">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShareDialogOpen(false)}
                  >
                    Selesai &amp; Input Baru
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
