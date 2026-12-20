"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Upload,
  X,
} from "lucide-react";
import { formatDateTimeWIB } from "@/lib/date";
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

interface AdminUserRow {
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

export function UserManager({ currentAdminId }: { currentAdminId: string }) {
  const router = useRouter();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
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

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const json = (await res.json()) as { users?: AdminUserRow[]; error?: string };
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: json.error ?? "Gagal memuat daftar akun.",
        });
        return;
      }
      setUsers(json.users ?? []);
    } catch {
      setFeedback({ kind: "error", text: "Koneksi gagal saat memuat daftar akun." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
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
  }, []);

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

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#0F172A]">Akun Sales</h1>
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

      <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#475569]">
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
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#475569]">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#64748B]" strokeWidth={1.75} />
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-[#475569]">
                    {users.length === 0
                      ? "Belum ada akun terdaftar."
                      : "Tidak ada akun yang cocok dengan pencarian atau filter saat ini."}
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((u) => {
                  const isSelf = u.id === currentAdminId;
                  return (
                    <tr key={u.id} className="hover:bg-[#F8FAFC]">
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
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => void handleToggleActive(u)}
                            >
                              {u.is_active ? "Nonaktifkan" : "Aktifkan"}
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
    </div>
  );
}
