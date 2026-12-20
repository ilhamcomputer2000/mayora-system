"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardList,
  History,
  LayoutDashboard,
  MessageSquare,
} from "lucide-react";
import { useMessenger } from "@/components/chat/messenger-provider";
import { IdleLogoutGuard } from "@/components/layout/idle-logout-guard";
import { NotificationBell } from "@/components/layout/notification-bell";
import { SignalIndicator } from "@/components/layout/signal-indicator";
import { SignOutButton } from "@/components/layout/sign-out-button";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { cn } from "@/lib/utils";
import type { Profile } from "@/types/database";

export function SalesHeader({ profile }: { profile: Profile }) {
  const pathname = usePathname();
  const { unreadTotal } = useMessenger();
  const isInput = pathname === "/";
  const isHistory = pathname === "/riwayat";
  const isChat = pathname.startsWith("/chat");

  return (
    <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
      <IdleLogoutGuard userId={profile.id} role={profile.role} />
      <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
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
              Field-Ops
            </p>
            <p className="truncate text-xs text-[#475569]">{profile.full_name}</p>
          </div>
        </div>

        <nav className="flex items-center gap-1" aria-label="Navigasi utama">
          <Link
            href="/"
            className={cn(
              "pressable inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium sm:px-3 sm:text-sm",
              isInput
                ? "bg-[#F1F5F9] text-[#0F172A]"
                : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            )}
          >
            <ClipboardList className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span className="hidden xs:inline sm:inline">Input</span>
          </Link>
          <Link
            href="/riwayat"
            className={cn(
              "pressable inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium sm:px-3 sm:text-sm",
              isHistory
                ? "bg-[#F1F5F9] text-[#0F172A]"
                : "text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            )}
          >
            <History className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span className="hidden sm:inline">Riwayat</span>
          </Link>
          <Link
            href="/chat"
            aria-label="Chat & Telepon"
            title="Chat & Telepon"
            className={cn(
              "pressable relative inline-flex h-10 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium sm:px-3 sm:text-sm",
              isChat
                ? "bg-[#F0FDFA] text-[#0F766E] border border-[#99F6E4]"
                : "border border-transparent text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            )}
          >
            <MessageSquare className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span className="hidden sm:inline">Chat</span>
            {unreadTotal > 0 && (
              <span className="absolute -right-0.5 -top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#BE123C] px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums">
                {unreadTotal > 99 ? "99+" : unreadTotal}
              </span>
            )}
          </Link>
          {profile.role === "admin" && (
            <Link
              href="/admin"
              className="pressable inline-flex h-10 items-center gap-1.5 rounded-md border border-[#E2E8F0] px-2.5 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] sm:px-3 sm:text-sm"
            >
              <LayoutDashboard className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span className="hidden sm:inline">Admin</span>
            </Link>
          )}
          <SignalIndicator />
          <ThemeToggle className="mr-0.5" />
          <NotificationBell userId={profile.id} role={profile.role} />
          <SignOutButton />
        </nav>
      </div>
    </header>
  );
}
