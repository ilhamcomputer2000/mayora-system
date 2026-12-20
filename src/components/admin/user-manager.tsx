"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { formatDateTimeWIB } from "@/lib/date";
import { createClient } from "@/lib/supabase/client";
import { usePageVisible } from "@/lib/use-page-visible";
import { cn, normalizeSearch } from "@/lib/utils";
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
import type { UserRole } from "@/types/database";

export interface AdminUserRow {
  id: string;
  email: string | null;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface ImportRowResult {
  row: number;
  full_name: string;
  email: string;
  status: "created" | "skipped" | "failed";
  message: string;
}

interface ImportResponse {
  summary: {
    total: number;
    created: number;
    skipped: number;
    failed: number;
  };
  results: ImportRowResult[];
}

type UserFilterMode = "all" | "sales" | "admin" | "active" | "inactive";

export function UserManager({
  currentAdminId,
  initialUsers,
}: {
  currentAdminId: string;
  initialUsers?: AdminUserRow[];
}) {
  const router = useRouter();
  const instanceId = useId();
  const isPageVisible = usePageVisible();
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMountedRef = useRef(false);
  const [realtimeState, setRealtimeState] = useState<
    "connecting" | "live" | "disconnected"
  >("connecting");
  const [users, setUsers] = useState<AdminUserRow[]>(initialUsers ?? []);
  const [loading, setLoading] = useState(initialUsers === undefined);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<UserFilterMode>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSize>(10);
  const [feedback, setFeedback] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);

  // Modal buat akun
  const [createOpen, setCreateOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("user");
  const [creating, setCreating] = useState(false);

  // Modal edit akun
  const [editTarget, setEditTarget] = useState<AdminUserRow | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<UserRole>("user");
  const [editActive, setEditActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Modal reset password
  const [resetTarget, setResetTarget] = useState<AdminUserRow | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetting, setResetting] = useState(false);

  // Modal import akun Excel
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ImportResponse | null>(null);

  // Seleksi & aksi massal akun
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState<AdminUserRow | null>(null);
  const [deletingOne, setDeletingOne] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkStatusLoading, setBulkStatusLoading] = useState(false);
  const [bulkDeactivateOpen, setBulkDeactivateOpen] = useState(false);

  const loadUsers = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const json = (await res.json()) as { users?: AdminUserRow[]; error?: string };
      if (!res.ok) {
        if (!silent) {
          setFeedback({
            kind: "error",
            text: json.error ?? "Gagal memuat daftar akun.",
          });
        }
        return;
      }
      setUsers(json.users ?? []);
    } catch {
      if (!silent) {
        setFeedback({ kind: "error", text: "Koneksi gagal saat memuat daftar akun." });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Sinkronisasi Realtime tabel public.profiles (auto-pause saat tab tersembunyi)
  useEffect(() => {
    if (!isPageVisible) return;

    const supabase = createClient();
    const resumeTimer = hasMountedRef.current
      ? setTimeout(() => {
          void loadUsers(true);
        }, 150)
      : null;
    hasMountedRef.current = true;

    const scheduleRefresh = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        void loadUsers(true);
      }, 300);
    };

    const channelName = `admin-profiles-live-${instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const channel = supabase
      .channel(channelName)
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
  }, [instanceId, isPageVisible, loadUsers]);

  useEffect(() => {
    if (initialUsers !== undefined) return;
    let active = true;
    async function init() {
      try {
        const res = await fetch("/api/admin/users", { cache: "no-store" });
        const json = (await res.json()) as { users?: AdminUserRow[]; error?: string };
        if (!active) return;
        if (!res.ok) {
          setFeedback({
            kind: "error",
            text: json.error ?? "Gagal memuat daftar akun.",
          });
          return;
        }
        setUsers(json.users ?? []);
      } catch {
        if (!active) return;
        setFeedback({ kind: "error", text: "Koneksi gagal saat memuat daftar akun." });
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, [initialUsers]);

  async function handleCreateUser() {
    if (creating) return;
    setFeedback(null);
    setCreating(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim(),
          password,
          role,
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({ kind: "error", text: json.error ?? "Gagal membuat akun." });
        return;
      }
      setCreateOpen(false);
      setFullName("");
      setEmail("");
      setPassword("");
      setRole("user");
      setFeedback({ kind: "success", text: "Akun baru berhasil dibuat." });
      await loadUsers();
    } finally {
      setCreating(false);
    }
  }

  function openEditDialog(target: AdminUserRow) {
    setEditTarget(target);
    setEditFullName(target.full_name);
    setEditEmail(target.email ?? "");
    setEditRole(target.role);
    setEditActive(target.is_active);
    setFeedback(null);
  }

  async function handleSaveEdit() {
    if (!editTarget || savingEdit) return;
    setFeedback(null);

    const trimmedName = editFullName.trim();
    const trimmedEmail = editEmail.trim();
    if (trimmedName.length < 2) {
      setFeedback({ kind: "error", text: "Nama lengkap minimal 2 karakter." });
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      setFeedback({ kind: "error", text: "Masukkan alamat email yang valid." });
      return;
    }

    const isEditingSelf = editTarget.id === currentAdminId;
    const payload: {
      full_name: string;
      email: string;
      role?: UserRole;
      is_active?: boolean;
    } = {
      full_name: trimmedName,
      email: trimmedEmail,
    };
    if (!isEditingSelf) {
      payload.role = editRole;
      payload.is_active = editActive;
    }

    setSavingEdit(true);
    try {
      const res = await fetch(`/api/admin/users/${editTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal memperbarui akun.",
        });
        return;
      }

      setEditTarget(null);
      setFeedback({
        kind: "success",
        text: `Akun ${trimmedName} berhasil diperbarui.`,
      });
      await loadUsers();
      if (isEditingSelf) {
        router.refresh();
      }
    } catch {
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat menyimpan perubahan akun.",
      });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleToggleActive(target: AdminUserRow) {
    setFeedback(null);
    const res = await fetch(`/api/admin/users/${target.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_active: !target.is_active }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ kind: "error", text: json.error ?? "Gagal mengubah status." });
      return;
    }
    setFeedback({
      kind: "success",
      text: `Akun ${target.full_name} berhasil ${target.is_active ? "dinonaktifkan" : "diaktifkan"}.`,
    });
    await loadUsers();
  }

  async function handleResetPassword() {
    if (!resetTarget || resetting) return;
    setFeedback(null);
    setResetting(true);
    try {
      const res = await fetch(`/api/admin/users/${resetTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ new_password: newPassword }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal mereset password.",
        });
        return;
      }
      setResetTarget(null);
      setNewPassword("");
      setFeedback({
        kind: "success",
        text: `Password untuk ${resetTarget.full_name} berhasil diperbarui.`,
      });
      await loadUsers();
    } finally {
      setResetting(false);
    }
  }

  async function handleImportSubmit() {
    if (!importFile || importing) return;
    setImportError(null);
    setImportResult(null);
    setImporting(true);

    try {
      const formData = new FormData();
      formData.append("file", importFile);

      const res = await fetch("/api/admin/users/import", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json()) as ImportResponse & { error?: string };

      if (!res.ok) {
        setImportError(json.error ?? "Gagal memproses file import Excel.");
        return;
      }

      setImportResult(json);
      setImportFile(null);
      if (json.summary.created > 0) {
        await loadUsers();
      }
    } catch {
      setImportError("Koneksi gagal saat mengunggah file import.");
    } finally {
      setImporting(false);
    }
  }

  const salesCount = useMemo(
    () => users.filter((u) => u.role === "user").length,
    [users]
  );

  const adminCount = useMemo(
    () => users.filter((u) => u.role === "admin").length,
    [users]
  );

  const filteredUsers = useMemo(() => {
    const needle = normalizeSearch(search);
    return users.filter((u) => {
      if (filterMode === "sales" && u.role !== "user") return false;
      if (filterMode === "admin" && u.role !== "admin") return false;
      if (filterMode === "active" && !u.is_active) return false;
      if (filterMode === "inactive" && u.is_active) return false;
      if (!needle) return true;

      const roleLabel = u.role === "admin" ? "admin" : "sales user";
      const statusLabel = u.is_active ? "aktif" : "nonaktif";
      const haystack = normalizeSearch(
        `${u.full_name} ${u.email ?? ""} ${roleLabel} ${statusLabel}`
      );
      return haystack.includes(needle);
    });
  }, [users, search, filterMode]);

  const { pageItems: paginatedUsers, safePage } = useMemo(
    () => paginateItems(filteredUsers, page, pageSize),
    [filteredUsers, page, pageSize]
  );

  const deletableFilteredUsers = useMemo(
    () => filteredUsers.filter((u) => u.id !== currentAdminId),
    [filteredUsers, currentAdminId]
  );

  const deletablePageUsers = useMemo(
    () => paginatedUsers.filter((u) => u.id !== currentAdminId),
    [paginatedUsers, currentAdminId]
  );

  const selectedUsers = useMemo(
    () => deletableFilteredUsers.filter((u) => selectedIds.has(u.id)),
    [deletableFilteredUsers, selectedIds]
  );

  const selectedActiveUsers = useMemo(
    () => selectedUsers.filter((u) => u.is_active),
    [selectedUsers]
  );

  const selectedInactiveUsers = useMemo(
    () => selectedUsers.filter((u) => !u.is_active),
    [selectedUsers]
  );

  const allPageSelected =
    deletablePageUsers.length > 0 &&
    deletablePageUsers.every((u) => selectedIds.has(u.id));

  const somePageSelected =
    deletablePageUsers.some((u) => selectedIds.has(u.id)) && !allPageSelected;

  const allFilteredSelected =
    deletableFilteredUsers.length > 0 &&
    selectedUsers.length === deletableFilteredUsers.length;

  function clearSelection() {
    setSelectedIds(new Set());
  }

  function toggleSelectOne(userId: string) {
    if (userId === currentAdminId) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  function toggleSelectPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const u of deletablePageUsers) next.delete(u.id);
      } else {
        for (const u of deletablePageUsers) next.add(u.id);
      }
      return next;
    });
  }

  function selectAllFiltered() {
    setSelectedIds(new Set(deletableFilteredUsers.map((u) => u.id)));
  }

  async function handleConfirmDeleteOne() {
    if (!deleteTarget || deletingOne) return;
    setDeletingOne(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/users/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setDeleteTarget(null);
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal menghapus akun.",
        });
        return;
      }

      const deletedName = deleteTarget.full_name;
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
        text: `Akun "${deletedName}" berhasil dihapus.`,
      });
      await loadUsers();
      router.refresh();
    } catch {
      setDeleteTarget(null);
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat menghapus akun.",
      });
    } finally {
      setDeletingOne(false);
    }
  }

  async function handleBulkUpdateStatus(nextActive: boolean) {
    const targets = nextActive ? selectedInactiveUsers : selectedActiveUsers;
    if (targets.length === 0 || bulkStatusLoading) return;
    setBulkStatusLoading(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/users/bulk-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: targets.map((u) => u.id),
          is_active: nextActive,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        updatedCount?: number;
      };

      if (!res.ok) {
        setBulkDeactivateOpen(false);
        setFeedback({
          kind: "error",
          text:
            json.error ??
            `Gagal ${nextActive ? "mengaktifkan" : "menonaktifkan"} akun terpilih.`,
        });
        return;
      }

      const count = json.updatedCount ?? 0;
      setBulkDeactivateOpen(false);
      clearSelection();
      setFeedback({
        kind: "success",
        text: `Berhasil ${nextActive ? "mengaktifkan" : "menonaktifkan"} ${count} akun terpilih.`,
      });
      await loadUsers();
      router.refresh();
    } catch {
      setBulkDeactivateOpen(false);
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat memperbarui status akun.",
      });
    } finally {
      setBulkStatusLoading(false);
    }
  }

  async function handleConfirmBulkDelete() {
    if (selectedUsers.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/users/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedUsers.map((u) => u.id) }),
      });
      const json = (await res.json()) as {
        error?: string;
        deletedCount?: number;
        blocked?: Array<{ id: string; full_name: string; reason: string }>;
        failed?: Array<{ id: string; full_name: string; message: string }>;
      };

      if (!res.ok) {
        setBulkDeleteOpen(false);
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal menghapus akun terpilih.",
        });
        return;
      }

      const deletedCount = json.deletedCount ?? 0;
      const blocked = json.blocked ?? [];
      const failed = json.failed ?? [];
      const blockedNames = blocked
        .slice(0, 4)
        .map((b) => b.full_name)
        .join(", ");
      const blockedSuffix =
        blocked.length > 4 ? `, dan ${blocked.length - 4} lainnya` : "";

      setBulkDeleteOpen(false);
      clearSelection();

      if (deletedCount > 0 && blocked.length === 0 && failed.length === 0) {
        setFeedback({
          kind: "success",
          text: `Berhasil menghapus ${deletedCount} akun terpilih.`,
        });
      } else if (deletedCount > 0) {
        const parts = [`Berhasil menghapus ${deletedCount} akun.`];
        if (blocked.length > 0) {
          parts.push(
            `${blocked.length} akun dilewati karena sudah punya riwayat transaksi (${blockedNames}${blockedSuffix}). Gunakan Nonaktifkan sebagai gantinya.`
          );
        }
        if (failed.length > 0) {
          parts.push(`${failed.length} akun gagal dihapus.`);
        }
        setFeedback({ kind: "error", text: parts.join(" ") });
      } else if (blocked.length > 0) {
        setFeedback({
          kind: "error",
          text: `Tidak ada akun yang dihapus. ${blocked.length} akun sudah memiliki riwayat transaksi (${blockedNames}${blockedSuffix}). Gunakan Nonaktifkan sebagai gantinya.`,
        });
      } else {
        setFeedback({
          kind: "error",
          text: "Tidak ada akun yang berhasil dihapus.",
        });
      }

      await loadUsers();
      router.refresh();
    } catch {
      setBulkDeleteOpen(false);
      setFeedback({
        kind: "error",
        text: "Koneksi gagal saat menghapus akun terpilih.",
      });
    } finally {
      setBulkDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold text-[#0F172A]">Akun Sales</h1>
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
            Buat, import massal, edit akun Sales/Admin, aktif/nonaktifkan akses, dan reset password.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              window.location.assign("/api/admin/users/import-template");
            }}
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
            Template Import
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setImportFile(null);
              setImportError(null);
              setImportResult(null);
              setImportOpen(true);
            }}
          >
            <Upload className="h-4 w-4" strokeWidth={1.75} />
            Import Akun
          </Button>
          <Button
            variant="sales"
            onClick={() => {
              setFeedback(null);
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            Tambah Akun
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

      {/* Pencarian & Filter Akun */}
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
            placeholder="Cari nama, email, role, atau status..."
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
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: `Semua (${users.length})` },
              { key: "sales", label: `Sales (${salesCount})` },
              { key: "admin", label: `Admin (${adminCount})` },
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
                  ? "border-[#0F172A] bg-[#0F172A] text-white"
                  : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bar Aksi Seleksi Massal Akun */}
      {selectedUsers.length > 0 && (
        <div
          role="region"
          aria-label="Aksi akun terpilih"
          className="flex flex-col gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#0F172A]">
            <span className="font-semibold tabular-nums">
              {selectedUsers.length} akun dipilih
            </span>
            {!allFilteredSelected &&
              deletableFilteredUsers.length > deletablePageUsers.length && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="font-medium text-[#0F766E] underline underline-offset-2 hover:text-[#115E59] cursor-pointer tabular-nums"
                >
                  Pilih semua {deletableFilteredUsers.length} akun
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
            {selectedActiveUsers.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="border-[#FDE68A] bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]"
                onClick={() => {
                  setFeedback(null);
                  setBulkDeactivateOpen(true);
                }}
                disabled={bulkStatusLoading || bulkDeleting}
              >
                Nonaktifkan ({selectedActiveUsers.length})
              </Button>
            )}
            {selectedInactiveUsers.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                className="border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]"
                onClick={() => void handleBulkUpdateStatus(true)}
                disabled={bulkStatusLoading || bulkDeleting}
              >
                {bulkStatusLoading && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                )}
                Aktifkan ({selectedInactiveUsers.length})
              </Button>
            )}
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setFeedback(null);
                setBulkDeleteOpen(true);
              }}
              disabled={bulkDeleting || bulkStatusLoading}
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              Hapus Terpilih ({selectedUsers.length})
            </Button>
          </div>
        </div>
      )}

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
                    disabled={deletablePageUsers.length === 0}
                    aria-label="Pilih semua akun di halaman ini"
                    className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer align-middle disabled:cursor-not-allowed"
                  />
                </th>
                <th className="px-3 py-3 whitespace-nowrap">Nama Lengkap</th>
                <th className="px-3 py-3 whitespace-nowrap">Email</th>
                <th className="px-3 py-3 whitespace-nowrap">Role</th>
                <th className="px-3 py-3 whitespace-nowrap">Status</th>
                <th className="px-3 py-3 whitespace-nowrap">Dibuat</th>
                <th className="px-3 py-3 whitespace-nowrap">Diperbarui</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-[#475569]">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#64748B]" strokeWidth={1.75} />
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-[#475569]">
                    {users.length === 0
                      ? "Belum ada akun terdaftar."
                      : "Tidak ada akun yang cocok dengan pencarian atau filter saat ini."}
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((u) => {
                  const isSelf = u.id === currentAdminId;
                  const isSelected = selectedIds.has(u.id);
                  return (
                    <tr
                      key={u.id}
                      className={cn(
                        "hover:bg-[#F8FAFC]",
                        isSelected && "bg-[#F0FDFA]/80 hover:bg-[#F0FDFA]"
                      )}
                    >
                      <td className="w-10 px-3 py-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={isSelf}
                          onChange={() => toggleSelectOne(u.id)}
                          aria-label={`Pilih akun ${u.full_name}`}
                          className="h-4 w-4 rounded border-[#CBD5E1] accent-[#0F766E] cursor-pointer align-middle disabled:opacity-40 disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="px-3 py-3 font-medium text-[#0F172A]">
                        {u.full_name}
                        {isSelf && (
                          <span className="ml-1.5 text-xs font-normal text-[#64748B]">
                            (Anda)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-xs text-[#475569]">
                        {u.email ?? "-"}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <Badge variant={u.role === "admin" ? "dark" : "neutral"}>
                          {u.role === "admin" ? "Admin" : "Sales"}
                        </Badge>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <Badge variant={u.is_active ? "success" : "danger"}>
                          {u.is_active ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </td>
                      <td className="px-3 py-3 text-xs text-[#475569] tabular-nums whitespace-nowrap">
                        {formatDateTimeWIB(u.created_at)}
                      </td>
                      <td className="px-3 py-3 text-xs text-[#475569] tabular-nums whitespace-nowrap">
                        {formatDateTimeWIB(u.updated_at)}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => openEditDialog(u)}
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setResetTarget(u);
                              setNewPassword("");
                            }}
                            title="Reset Password"
                          >
                            <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span className="hidden xl:inline">Reset Password</span>
                            <span className="xl:hidden">Reset</span>
                          </Button>
                          {!isSelf && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void handleToggleActive(u)}
                              >
                                {u.is_active ? "Nonaktifkan" : "Aktifkan"}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 px-0 text-[#BE123C] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
                                onClick={() => {
                                  setFeedback(null);
                                  setDeleteTarget(u);
                                }}
                                aria-label={`Hapus akun ${u.full_name}`}
                                title={`Hapus akun ${u.full_name}`}
                              >
                                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                              </Button>
                            </>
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
        {!loading && (
          <TablePagination
            totalItems={filteredUsers.length}
            page={safePage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            itemLabel="akun"
          />
        )}
      </div>

      {/* Modal Import Akun dari Excel */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Import Akun dari Excel (.xlsx)</DialogTitle>
            <DialogDescription>
              Unduh template terlebih dahulu, isi data akun (maks. 100 baris), lalu unggah file `.xlsx` di sini. Email yang sudah terdaftar akan dilewati otomatis.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <div className="text-xs text-[#475569]">
                Kolom wajib: <span className="font-mono text-[#0F172A]">full_name</span>,{" "}
                <span className="font-mono text-[#0F172A]">email</span>,{" "}
                <span className="font-mono text-[#0F172A]">password</span> (opsional:{" "}
                <span className="font-mono text-[#0F172A]">role</span>).
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-8 shrink-0 px-2.5 text-xs"
                onClick={() => {
                  window.location.assign("/api/admin/users/import-template");
                }}
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                Download Template
              </Button>
            </div>

            {importError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs text-[#BE123C]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>{importError}</span>
              </div>
            )}

            <div className="space-y-2">
              <input
                ref={importInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => {
                  const selected = e.target.files?.[0] ?? null;
                  e.target.value = "";
                  setImportError(null);
                  setImportResult(null);
                  setImportFile(selected);
                }}
              />

              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-dashed border-[#CBD5E1] bg-white px-4 py-5 text-sm text-[#475569] transition-colors hover:border-[#0F766E] hover:bg-[#F0FDFA]/50 hover:text-[#0F172A] cursor-pointer"
              >
                <FileSpreadsheet className="h-5 w-5 text-[#0F766E]" strokeWidth={1.75} />
                <span>
                  {importFile
                    ? `${importFile.name} (${Math.max(1, Math.round(importFile.size / 1024))} KB)`
                    : "Klik untuk memilih file Excel (.xlsx)"}
                </span>
              </button>
            </div>

            {importResult && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-md border border-[#BBF7D0] bg-[#F0FDF4] p-2">
                    <p className="font-mono text-base font-semibold text-[#15803D] tabular-nums">
                      {importResult.summary.created}
                    </p>
                    <p className="text-[#15803D]">Berhasil</p>
                  </div>
                  <div className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-2">
                    <p className="font-mono text-base font-semibold text-[#B45309] tabular-nums">
                      {importResult.summary.skipped}
                    </p>
                    <p className="text-[#B45309]">Dilewati</p>
                  </div>
                  <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-2">
                    <p className="font-mono text-base font-semibold text-[#BE123C] tabular-nums">
                      {importResult.summary.failed}
                    </p>
                    <p className="text-[#BE123C]">Gagal</p>
                  </div>
                </div>

                <div className="max-h-48 overflow-y-auto rounded-md border border-[#E2E8F0]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]">
                        <th className="px-2.5 py-2 font-medium">Baris</th>
                        <th className="px-2.5 py-2 font-medium">Email</th>
                        <th className="px-2.5 py-2 font-medium">Hasil</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {importResult.results.map((r) => (
                        <tr key={`${r.row}-${r.email}`}>
                          <td className="px-2.5 py-1.5 font-mono tabular-nums text-[#475569]">
                            {r.row}
                          </td>
                          <td className="px-2.5 py-1.5 text-[#0F172A]">
                            {r.email}
                          </td>
                          <td
                            className={cn(
                              "px-2.5 py-1.5 font-medium",
                              r.status === "created"
                                ? "text-[#15803D]"
                                : r.status === "skipped"
                                  ? "text-[#B45309]"
                                  : "text-[#BE123C]"
                            )}
                          >
                            {r.message}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
              <Button variant="outline" onClick={() => setImportOpen(false)}>
                Tutup
              </Button>
              <Button
                variant="sales"
                onClick={() => void handleImportSubmit()}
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

      {/* Modal Tambah Akun */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tambah Akun Baru</DialogTitle>
            <DialogDescription>
              Akun langsung aktif dan dapat digunakan login tanpa verifikasi email.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#475569]">
                Nama Lengkap
              </label>
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama Sales / Admin"
                className="h-10"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#475569]">Email</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="sales@perusahaan.com"
                className="h-10"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#475569]">
                Password Awal (min. 8 karakter)
              </label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="h-10"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-[#475569]">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="flex h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm"
              >
                <option value="user">Sales (User)</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
              <Button variant="outline" onClick={() => setCreateOpen(false)}>
                Batal
              </Button>
              <Button
                variant="sales"
                onClick={handleCreateUser}
                disabled={creating}
              >
                {creating && (
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                )}
                Buat Akun
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Edit Akun */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(o) => !o && setEditTarget(null)}
      >
        <DialogContent className="max-w-md">
          {editTarget && (
            <>
              <DialogHeader>
                <DialogTitle>Edit Akun — {editTarget.full_name}</DialogTitle>
                <DialogDescription>
                  Perbarui nama lengkap, email, role, atau status aktif akun.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#475569]">
                    Nama Lengkap
                  </label>
                  <Input
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    placeholder="Nama Sales / Admin"
                    className="h-10"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#475569]">
                    Email
                  </label>
                  <Input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="sales@perusahaan.com"
                    className="h-10"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-[#475569]">
                    Role
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    disabled={editTarget.id === currentAdminId}
                    className="flex h-10 w-full rounded-md border border-[#CBD5E1] bg-white px-3 text-sm disabled:cursor-not-allowed disabled:bg-[#F1F5F9] disabled:text-[#475569]"
                  >
                    <option value="user">Sales (User)</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-sm text-[#0F172A] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editActive}
                    disabled={editTarget.id === currentAdminId}
                    onChange={(e) => setEditActive(e.target.checked)}
                    className="h-4 w-4 rounded border-[#CBD5E1] disabled:cursor-not-allowed"
                  />
                  Akun aktif (diizinkan login)
                </label>
                {editTarget.id === currentAdminId && (
                  <p className="text-[11px] text-[#64748B]">
                    Role dan status aktif akun Anda sendiri dikunci untuk mencegah terkunci keluar dari panel Admin.
                  </p>
                )}
                <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
                  <Button variant="outline" onClick={() => setEditTarget(null)}>
                    Batal
                  </Button>
                  <Button
                    variant="sales"
                    onClick={handleSaveEdit}
                    disabled={savingEdit}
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

      {/* Modal Reset Password */}
      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(o) => !o && setResetTarget(null)}
      >
        <DialogContent className="max-w-md">
          {resetTarget && (
            <>
              <DialogHeader>
                <DialogTitle>Reset Password — {resetTarget.full_name}</DialogTitle>
                <DialogDescription>
                  Masukkan password baru minimal 8 karakter.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                <Input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Password baru"
                  className="h-10"
                />
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="outline" onClick={() => setResetTarget(null)}>
                    Batal
                  </Button>
                  <Button
                    variant="sales"
                    onClick={handleResetPassword}
                    disabled={resetting || newPassword.length < 8}
                  >
                    {resetting && (
                      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                    )}
                    Simpan Password
                  </Button>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {/* Modal Konfirmasi Hapus 1 Akun */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(o) => {
          if (!o && !deletingOne) setDeleteTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          {deleteTarget && (
            <>
              <DialogHeader>
                <DialogTitle>Hapus Akun?</DialogTitle>
                <DialogDescription>
                  Akun <strong>{deleteTarget.full_name}</strong> (
                  {deleteTarget.email ?? "-"}) akan dihapus permanen dari sistem.
                </DialogDescription>
              </DialogHeader>
              <p className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs text-[#475569]">
                Catatan: Jika akun sudah memiliki riwayat transaksi Sales, penghapusan permanen akan ditolak untuk menjaga data laporan. Gunakan <strong>Nonaktifkan</strong> bila hanya ingin memblokir login.
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  variant="outline"
                  onClick={() => setDeleteTarget(null)}
                  disabled={deletingOne}
                >
                  Batal
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => void handleConfirmDeleteOne()}
                  disabled={deletingOne}
                >
                  {deletingOne && (
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  )}
                  Hapus Permanen
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Konfirmasi Nonaktifkan Massal Akun */}
      <Dialog
        open={bulkDeactivateOpen}
        onOpenChange={(o) => {
          if (!o && !bulkStatusLoading) setBulkDeactivateOpen(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Nonaktifkan {selectedActiveUsers.length} Akun Terpilih?
            </DialogTitle>
            <DialogDescription>
              Akun yang dinonaktifkan tidak dapat login hingga diaktifkan kembali oleh Admin. Seluruh riwayat transaksi tetap aman.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs">
            {selectedActiveUsers.slice(0, 8).map((u) => (
              <li
                key={u.id}
                className="flex items-baseline justify-between gap-2 text-[#0F172A]"
              >
                <span className="truncate font-medium">{u.full_name}</span>
                <span className="truncate text-[11px] text-[#475569]">
                  {u.email ?? "-"}
                </span>
              </li>
            ))}
            {selectedActiveUsers.length > 8 && (
              <li className="pt-1 text-[11px] font-medium text-[#475569] tabular-nums">
                ...dan {selectedActiveUsers.length - 8} akun lainnya
              </li>
            )}
          </ul>
          <div className="mt-4 flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setBulkDeactivateOpen(false)}
              disabled={bulkStatusLoading}
            >
              Batal
            </Button>
            <Button
              variant="request"
              onClick={() => void handleBulkUpdateStatus(false)}
              disabled={bulkStatusLoading}
            >
              {bulkStatusLoading && (
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              )}
              Nonaktifkan ({selectedActiveUsers.length})
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Konfirmasi Hapus Massal Akun */}
      <Dialog
        open={bulkDeleteOpen}
        onOpenChange={(o) => {
          if (!o && !bulkDeleting) setBulkDeleteOpen(false);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              Hapus {selectedUsers.length} Akun Terpilih?
            </DialogTitle>
            <DialogDescription>
              Akun berikut akan dihapus permanen dari sistem (akun Anda sendiri tidak ikut dihapus).
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs">
            {selectedUsers.slice(0, 8).map((u) => (
              <li
                key={u.id}
                className="flex items-baseline justify-between gap-2 text-[#0F172A]"
              >
                <span className="truncate font-medium">{u.full_name}</span>
                <span className="truncate text-[11px] text-[#475569]">
                  {u.email ?? "-"}
                </span>
              </li>
            ))}
            {selectedUsers.length > 8 && (
              <li className="pt-1 text-[11px] font-medium text-[#475569] tabular-nums">
                ...dan {selectedUsers.length - 8} akun lainnya
              </li>
            )}
          </ul>
          <p className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs text-[#475569]">
            Catatan: Akun yang sudah memiliki riwayat transaksi akan dilewati otomatis untuk menjaga keutuhan laporan. Gunakan <strong>Nonaktifkan</strong> sebagai gantinya.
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
              Hapus Permanen ({selectedUsers.length})
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
