"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Activity,
  ClipboardList,
  LayoutDashboard,
  MessageSquare,
  Package,
  ScrollText,
  Users,
  Wallet,
} from "lucide-react";
import {
  MessengerProvider,
  useMessenger,
} from "@/components/chat/messenger-provider";
import { createClient } from "@/lib/supabase/client";
import { usePageVisible } from "@/lib/use-page-visible";
import { IdleLogoutGuard } from "@/components/layout/idle-logout-guard";
import { NotificationBell } from "@/components/layout/notification-bell";
import { SignalIndicator } from "@/components/layout/signal-indicator";
import { SignOutButton } from "@/components/layout/sign-out-button";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { cn } from "@/lib/utils";
import type { Profile } from "@/types/database";

const NAV_ITEMS = [
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, exact: false },
  { href: "/admin", label: "Transaksi Live", icon: Activity, exact: true },
  { href: "/admin/produk", label: "Master Produk", icon: Package, exact: false },
  { href: "/admin/users", label: "Akun Sales", icon: Users, exact: false },
  { href: "/admin/limit-sales", label: "Limit Sales", icon: Wallet, exact: false },
  { href: "/admin/chat", label: "Chat & Telepon", icon: MessageSquare, exact: false },
  { href: "/admin/logs", label: "Logs", icon: ScrollText, exact: false },
];

function getTrxSeenKey(userId: string) {
  return `mayora_admin_trx_seen_${userId}`;
}

export function AdminShell({
  profile,
  children,
}: {
  profile: Profile;
  children: React.ReactNode;
}) {
  return (
    <MessengerProvider profile={profile}>
      <AdminShellInner profile={profile}>{children}</AdminShellInner>
    </MessengerProvider>
  );
}

function AdminShellInner({
  profile,
  children,
}: {
  profile: Profile;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { unreadTotal: chatUnreadTotal } = useMessenger();
  const instanceId = useId();
  const isPageVisible = usePageVisible();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [newSalesCount, setNewSalesCount] = useState(0);
  const [newRequestCount, setNewRequestCount] = useState(0);

  const isOnLiveTrx = pathname === "/admin";

  const fetchUnreadCounts = useCallback(async () => {
    let lastSeenIso: string | null = null;
    try {
      const stored = window.localStorage.getItem(getTrxSeenKey(profile.id));
      if (stored && !Number.isNaN(new Date(stored).getTime())) {
        lastSeenIso = stored;
      } else {
        // Kunjungan pertama: mulai hitung dari sekarang agar tidak membanjiri data lama
        lastSeenIso = new Date().toISOString();
        window.localStorage.setItem(getTrxSeenKey(profile.id), lastSeenIso);
      }
    } catch {
      return;
    }

    const supabase = createClient();
    const { data, error } = await supabase
      .from("transactions")
      .select("type")
      .gt("created_at", lastSeenIso);

    if (error || !data) return;

    let sales = 0;
    let requests = 0;
    for (const row of data) {
      if (row.type === "penjualan") sales += 1;
      else if (row.type === "permintaan_barang") requests += 1;
    }
    setNewSalesCount(sales);
    setNewRequestCount(requests);
  }, [profile.id]);

  // Saat Admin membuka /admin: tandai sudah dibaca & nol-kan badge
  useEffect(() => {
    let active = true;
    async function syncByRoute() {
      if (isOnLiveTrx) {
        try {
          window.localStorage.setItem(
            getTrxSeenKey(profile.id),
            new Date().toISOString()
          );
        } catch {
          // Abaikan error localStorage (mis. private mode)
        }
        if (active) {
          setNewSalesCount(0);
          setNewRequestCount(0);
        }
        return;
      }
      await fetchUnreadCounts();
    }
    void syncByRoute();
    return () => {
      active = false;
    };
  }, [isOnLiveTrx, profile.id, fetchUnreadCounts]);

  // Realtime: pantau transaksi baru masuk saat Admin di halaman lain (auto-pause saat tab tersembunyi)
  useEffect(() => {
    if (!isPageVisible) return;

    const supabase = createClient();
    const channelName = `admin-nav-badge-${profile.id}-${instanceId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

    const resumeTimer = !isOnLiveTrx
      ? setTimeout(() => {
          void fetchUnreadCounts();
        }, 150)
      : null;

    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "transactions" },
        () => {
          if (debounceRef.current) clearTimeout(debounceRef.current);
          debounceRef.current = setTimeout(() => {
            if (isOnLiveTrx) {
              try {
                window.localStorage.setItem(
                  getTrxSeenKey(profile.id),
                  new Date().toISOString()
                );
              } catch {
                // Abaikan error localStorage
              }
              setNewSalesCount(0);
              setNewRequestCount(0);
              return;
            }
            void fetchUnreadCounts();
          }, 250);
        }
      )
      .subscribe();

    return () => {
      if (resumeTimer) clearTimeout(resumeTimer);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void supabase.removeChannel(channel);
    };
  }, [profile.id, instanceId, isOnLiveTrx, isPageVisible, fetchUnreadCounts]);

  const currentNav =
    NAV_ITEMS.find((item) =>
      item.exact ? pathname === item.href : pathname.startsWith(item.href)
    ) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <IdleLogoutGuard userId={profile.id} role={profile.role} />
      {/* Sidebar Desktop (fixed agar tetap di tempat saat scroll data panjang) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-[#E2E8F0] lg:bg-white">
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-[#E2E8F0] px-4">
          <Image
            src="/logo-mayora-home.png"
            alt="Logo Mayora Home"
            width={36}
            height={36}
            priority
            className="logo-surface h-9 w-9 shrink-0 object-contain"
          />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold text-[#0F172A]">
              Admin Panel
            </p>
            <p className="truncate text-xs text-[#475569]">{profile.full_name}</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Menu Admin">
          {NAV_ITEMS.map((item) => {
            const active = item.exact
              ? pathname === item.href
              : pathname.startsWith(item.href);
            const Icon = item.icon;
            const showTrxBadges =
              item.href === "/admin" && (newSalesCount > 0 || newRequestCount > 0);
            const showChatBadge =
              item.href === "/admin/chat" && chatUnreadTotal > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "pressable flex h-10 items-center justify-between gap-2 rounded-md px-3 text-sm font-medium",
                  active
                    ? "bg-[#F0FDFA] text-[#0F766E] border border-[#99F6E4]"
                    : "border border-transparent text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{item.label}</span>
                </span>
                {showChatBadge && (
                  <span
                    title={`${chatUnreadTotal} pesan belum dibaca`}
                    className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#BE123C] px-1.5 font-mono text-[10px] font-bold leading-none text-white tabular-nums"
                  >
                    {chatUnreadTotal > 99 ? "99+" : chatUnreadTotal}
                  </span>
                )}
                {showTrxBadges && (
                  <span
                    className="flex shrink-0 items-center gap-1"
                    aria-label={`${newSalesCount} penjualan baru, ${newRequestCount} permintaan barang baru`}
                  >
                    {newSalesCount > 0 && (
                      <span
                        title={`${newSalesCount} Penjualan baru`}
                        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#15803D] px-1.5 font-mono text-[10px] font-bold leading-none text-white tabular-nums"
                      >
                        {newSalesCount > 99 ? "99+" : newSalesCount}
                      </span>
                    )}
                    {newRequestCount > 0 && (
                      <span
                        title={`${newRequestCount} Permintaan Barang baru`}
                        className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#BE123C] px-1.5 font-mono text-[10px] font-bold leading-none text-white tabular-nums"
                      >
                        {newRequestCount > 99 ? "99+" : newRequestCount}
                      </span>
                    )}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="shrink-0 space-y-1 border-t border-[#E2E8F0] p-3">
          <Link
            href="/"
            className="pressable flex h-10 items-center gap-2.5 rounded-md px-3 text-sm font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
          >
            <ClipboardList className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            Buka Form Input
          </Link>
          <SignOutButton className="w-full justify-start px-3" />
        </div>
      </aside>

      {/* Topbar Sticky (Desktop & Mobile) + Area Konten Utama */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
          <div className="flex h-14 items-center justify-between gap-2 px-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <Image
                src="/logo-mayora-home.png"
                alt="Logo Mayora Home"
                width={32}
                height={32}
                priority
                className="logo-surface h-8 w-8 shrink-0 object-contain lg:hidden"
              />
              <span className="truncate text-sm font-semibold text-[#0F172A] lg:hidden">
                Admin Panel
              </span>
              <span className="hidden truncate text-sm font-medium text-[#475569] lg:inline">
                Admin Panel /{" "}
                <span className="text-[#0F172A]">{currentNav.label}</span>
              </span>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="hidden text-xs text-[#475569] lg:inline">
                {profile.full_name}
              </span>
              <SignalIndicator />
              <ThemeToggle />
              <Link
                href="/admin/chat"
                aria-label="Chat & Telepon"
                title="Chat & Telepon"
                className={cn(
                  "pressable relative inline-flex h-9 w-9 items-center justify-center rounded-md border text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]",
                  pathname.startsWith("/admin/chat")
                    ? "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]"
                    : "border-[#E2E8F0] bg-white"
                )}
              >
                <MessageSquare className="h-4 w-4" strokeWidth={1.75} />
                {chatUnreadTotal > 0 && (
                  <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#BE123C] px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
                    {chatUnreadTotal > 99 ? "99+" : chatUnreadTotal}
                  </span>
                )}
              </Link>
              <NotificationBell
                userId={profile.id}
                role={profile.role}
                className="h-9 w-9"
              />
              <Link
                href="/"
                className="pressable inline-flex h-9 items-center gap-1 rounded-md border border-[#E2E8F0] px-2.5 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] lg:hidden"
              >
                <ClipboardList className="h-3.5 w-3.5" strokeWidth={1.75} />
                Form
              </Link>
              <SignOutButton className="lg:hidden" />
            </div>
          </div>
          <nav
            className="flex items-center gap-1 overflow-x-auto border-t border-[#E2E8F0] px-3 py-1.5 lg:hidden"
            aria-label="Navigasi Admin Mobile"
          >
            {NAV_ITEMS.map((item) => {
              const active = item.exact
                ? pathname === item.href
                : pathname.startsWith(item.href);
              const Icon = item.icon;
              const showTrxBadges =
                item.href === "/admin" && (newSalesCount > 0 || newRequestCount > 0);
              const showChatBadge =
                item.href === "/admin/chat" && chatUnreadTotal > 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "pressable inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium",
                    active
                      ? "border-[#99F6E4] bg-[#F0FDFA] text-[#0F766E]"
                      : "border-transparent text-[#475569] hover:bg-[#F8FAFC]"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{item.label}</span>
                  {showChatBadge && (
                    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#BE123C] px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
                      {chatUnreadTotal > 99 ? "99+" : chatUnreadTotal}
                    </span>
                  )}
                  {showTrxBadges && (
                    <span className="flex items-center gap-1">
                      {newSalesCount > 0 && (
                        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#15803D] px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
                          {newSalesCount > 99 ? "99+" : newSalesCount}
                        </span>
                      )}
                      {newRequestCount > 0 && (
                        <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#BE123C] px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
                          {newRequestCount > 99 ? "99+" : newRequestCount}
                        </span>
                      )}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
