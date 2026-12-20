"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ClipboardList,
  LayoutDashboard,
  Package,
  Users,
} from "lucide-react";
import { NotificationBell } from "@/components/layout/notification-bell";
import { SignOutButton } from "@/components/layout/sign-out-button";
import { cn } from "@/lib/utils";
import type { Profile } from "@/types/database";

const NAV_ITEMS = [
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, exact: false },
  { href: "/admin", label: "Transaksi Live", icon: Activity, exact: true },
  { href: "/admin/produk", label: "Master Produk", icon: Package, exact: false },
  { href: "/admin/users", label: "Akun Sales", icon: Users, exact: false },
];

export function AdminShell({
  profile,
  children,
}: {
  profile: Profile;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const currentNav =
    NAV_ITEMS.find((item) =>
      item.exact ? pathname === item.href : pathname.startsWith(item.href)
    ) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      {/* Sidebar Desktop (fixed agar tetap di tempat saat scroll data panjang) */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-60 lg:flex-col lg:border-r lg:border-[#E2E8F0] lg:bg-white">
        <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-[#E2E8F0] px-4">
          <Image
            src="/logo-mayora-home.png"
            alt="Logo Mayora Home"
            width={36}
            height={36}
            priority
            className="h-9 w-9 shrink-0 object-contain"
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
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "pressable flex h-10 items-center gap-2.5 rounded-md px-3 text-sm font-medium",
                  active
                    ? "bg-[#F0FDFA] text-[#0F766E] border border-[#99F6E4]"
                    : "border border-transparent text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                {item.label}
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
                className="h-8 w-8 shrink-0 object-contain lg:hidden"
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
                  {item.label}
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
