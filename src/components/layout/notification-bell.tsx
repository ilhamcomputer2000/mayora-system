"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  ClipboardList,
  Loader2,
  Package,
  RefreshCw,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatDateTimeWIB } from "@/lib/date";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  NotificationCategory,
  NotificationItem,
} from "@/app/api/notifications/route";
import type { UserRole } from "@/types/database";

type FilterTab = "semua" | NotificationCategory;

function getStorageKey(userId: string) {
  return `mayora_notif_read_${userId}`;
}

function getReadIdsKey(userId: string) {
  return `mayora_notif_read_ids_${userId}`;
}

function isItemUnread(
  item: NotificationItem,
  lastReadAt: number,
  readIds: Set<string>
): boolean {
  if (readIds.has(item.id)) return false;
  if (item.isPersistent) return lastReadAt === 0;
  const ts = new Date(item.created_at).getTime();
  return Number.isFinite(ts) && ts > lastReadAt;
}

function getCategoryIcon(category: NotificationCategory) {
  switch (category) {
    case "transaksi":
      return ClipboardList;
    case "produk":
      return Package;
    case "akun":
      return Users;
    case "peringatan":
      return AlertTriangle;
  }
}

function getAccentClasses(accent: NotificationItem["accent"]) {
  switch (accent) {
    case "sales":
      return "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]";
    case "request":
      return "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]";
    case "danger":
      return "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]";
    case "info":
      return "border-[#CBD5E1] bg-[#F1F5F9] text-[#0F172A]";
    default:
      return "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]";
  }
}

export function NotificationBell({
  userId,
  role,
  className,
}: {
  userId: string;
  role: UserRole;
  className?: string;
}) {
  const router = useRouter();
  const instanceId = useId();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<FilterTab>("semua");
  const [lastReadAt, setLastReadAt] = useState<number>(0);
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadNotifications = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        notifications?: NotificationItem[];
      };
      setNotifications(json.notifications ?? []);
    } catch {
      // Abaikan gangguan jaringan sesaat agar UI tetap responsif
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  // Muat lastReadAt dari localStorage + data awal (async agar tidak memicu cascading render)
  useEffect(() => {
    let active = true;
    async function init() {
      let storedReadAt = 0;
      let storedReadIds = new Set<string>();
      try {
        const raw = window.localStorage.getItem(getStorageKey(userId));
        if (raw) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            storedReadAt = parsed;
          }
        }
        const rawIds = window.localStorage.getItem(getReadIdsKey(userId));
        if (rawIds) {
          const parsedIds = JSON.parse(rawIds) as unknown;
          if (Array.isArray(parsedIds)) {
            storedReadIds = new Set(
              parsedIds.filter((x): x is string => typeof x === "string")
            );
          }
        }
      } catch {
        // Abaikan bila storage tidak tersedia
      }

      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (!active) return;
        setLastReadAt(storedReadAt);
        setReadIds(storedReadIds);
        if (!res.ok) return;
        const json = (await res.json()) as {
          notifications?: NotificationItem[];
        };
        if (active) setNotifications(json.notifications ?? []);
      } catch {
        if (active) {
          setLastReadAt(storedReadAt);
          setReadIds(storedReadIds);
        }
      }
    }
    void init();

    return () => {
      active = false;
    };
  }, [userId]);

  // Realtime sync untuk transaksi baru / perubahan produk
  useEffect(() => {
    const supabase = createClient();

    const scheduleReload = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void loadNotifications(false);
      }, 300);
    };

    const channelName = `notif-bell-${userId}-${instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        role === "admin"
          ? { event: "*", schema: "public", table: "transactions" }
          : {
              event: "*",
              schema: "public",
              table: "transactions",
              filter: `sales_user_id=eq.${userId}`,
            },
        scheduleReload
      );

    if (role === "admin") {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        scheduleReload
      );
    }

    channel.subscribe();

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void supabase.removeChannel(channel);
    };
  }, [userId, role, instanceId, loadNotifications]);

  const unreadCount = useMemo(() => {
    return notifications.filter((item) =>
      isItemUnread(item, lastReadAt, readIds)
    ).length;
  }, [notifications, lastReadAt, readIds]);

  const tabs: { key: FilterTab; label: string; count: number }[] = useMemo(() => {
    const countOf = (cat: NotificationCategory) =>
      notifications.filter((n) => n.category === cat).length;

    if (role === "admin") {
      return [
        { key: "semua", label: "Semua", count: notifications.length },
        { key: "transaksi", label: "Transaksi", count: countOf("transaksi") },
        { key: "produk", label: "Produk", count: countOf("produk") },
        { key: "akun", label: "Akun", count: countOf("akun") },
        { key: "peringatan", label: "Peringatan", count: countOf("peringatan") },
      ];
    }
    return [
      { key: "semua", label: "Semua", count: notifications.length },
      { key: "transaksi", label: "Laporan Saya", count: countOf("transaksi") },
    ];
  }, [notifications, role]);

  const filteredItems = useMemo(() => {
    if (filter === "semua") return notifications;
    return notifications.filter((item) => item.category === filter);
  }, [notifications, filter]);

  function persistReadIds(nextSet: Set<string>) {
    try {
      const trimmed = Array.from(nextSet).slice(-200);
      window.localStorage.setItem(getReadIdsKey(userId), JSON.stringify(trimmed));
    } catch {
      // Abaikan bila storage penuh/nonaktif
    }
  }

  function markOneRead(id: string) {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      persistReadIds(next);
      return next;
    });
  }

  function markAllRead() {
    const now = Date.now();
    setLastReadAt(now);
    const nextIds = new Set(readIds);
    for (const item of notifications) {
      nextIds.add(item.id);
    }
    setReadIds(nextIds);
    persistReadIds(nextIds);
    try {
      window.localStorage.setItem(getStorageKey(userId), String(now));
    } catch {
      // Abaikan bila storage penuh/nonaktif
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      void loadNotifications(true);
    }
  }

  function handleItemClick(item: NotificationItem) {
    markOneRead(item.id);
    setOpen(false);
    router.push(item.href);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => handleOpenChange(true)}
        aria-label={
          unreadCount > 0
            ? `Buka notifikasi (${unreadCount} belum dibaca)`
            : "Buka notifikasi"
        }
        className={cn(
          "pressable relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] cursor-pointer",
          className
        )}
      >
        <Bell className="h-4 w-4" strokeWidth={1.75} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#BE123C] px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-lg p-0 overflow-hidden">
          <div className="border-b border-[#E2E8F0] px-5 pb-3.5 pt-5 pr-12">
            <DialogHeader className="mb-0 pr-0">
              <DialogTitle className="flex items-center gap-2">
                Notifikasi
                {unreadCount > 0 && (
                  <span className="inline-flex items-center rounded border border-[#FECDD3] bg-[#FFF1F2] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#BE123C] tabular-nums">
                    {unreadCount} baru
                  </span>
                )}
              </DialogTitle>
              <DialogDescription>
                {role === "admin"
                  ? "Ringkasan laporan masuk, perubahan produk, akun, dan peringatan SKU."
                  : "Riwayat laporan Anda dan pembaruan status dari Admin."}
              </DialogDescription>
            </DialogHeader>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {tabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setFilter(tab.key)}
                    className={cn(
                      "pressable h-7 rounded-md border px-2 text-xs font-medium tabular-nums cursor-pointer",
                      filter === tab.key
                        ? "border-[#0F172A] bg-[#0F172A] text-white"
                        : "border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                    )}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => void loadNotifications(true)}
                  disabled={loading}
                  aria-label="Segarkan notifikasi"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", loading && "animate-spin")}
                    strokeWidth={1.75}
                  />
                </Button>
                {unreadCount > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={markAllRead}
                  >
                    <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Tandai dibaca
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="max-h-[60vh] overflow-y-auto divide-y divide-[#E2E8F0]">
            {loading && filteredItems.length === 0 ? (
              <div className="flex items-center justify-center py-12">
                <Loader2
                  className="h-5 w-5 animate-spin text-[#64748B]"
                  strokeWidth={1.75}
                />
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <Bell
                  className="mx-auto h-7 w-7 text-[#94A3B8]"
                  strokeWidth={1.5}
                />
                <p className="mt-2 text-sm font-medium text-[#0F172A]">
                  Belum ada notifikasi
                </p>
                <p className="mt-1 text-xs text-[#475569]">
                  Aktivitas terbaru di aplikasi akan langsung muncul di sini.
                </p>
              </div>
            ) : (
              filteredItems.map((item) => {
                const Icon = getCategoryIcon(item.category);
                const isUnread = isItemUnread(item, lastReadAt, readIds);

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleItemClick(item)}
                    className={cn(
                      "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[#F8FAFC] cursor-pointer",
                      isUnread && "bg-[#F0FDFA]/40"
                    )}
                  >
                    <div
                      className={cn(
                        "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
                        getAccentClasses(item.accent)
                      )}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.75} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-medium text-[#0F172A]">
                          {item.title}
                        </p>
                        {isUnread && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full bg-[#0F766E]"
                            aria-label="Belum dibaca"
                          />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs leading-snug text-[#475569]">
                        {item.description}
                      </p>
                      {!item.isPersistent && (
                        <p className="mt-1 font-mono text-[11px] text-[#64748B] tabular-nums">
                          {formatDateTimeWIB(item.created_at)}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
