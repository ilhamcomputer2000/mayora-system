"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

const THEME_STORAGE_KEY = "mayora_theme";
const THEME_EVENT = "mayora-theme-change";

function subscribe(callback: () => void) {
  const handleStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) {
      if (e.newValue === "dark") {
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }
      callback();
    }
  };
  const handleCustom = () => callback();

  window.addEventListener("storage", handleStorage);
  window.addEventListener(THEME_EVENT, handleCustom);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(THEME_EVENT, handleCustom);
  };
}

function getSnapshot(): boolean {
  return document.documentElement.classList.contains("dark");
}

function getServerSnapshot(): boolean {
  return false;
}

export function ThemeToggle({
  className,
  showLabel = false,
}: {
  className?: string;
  showLabel?: boolean;
}) {
  const isDark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function handleToggle() {
    const nextDark = !isDark;
    if (nextDark) {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextDark ? "dark" : "light");
    } catch {
      // Abaikan error localStorage (mis. mode privat)
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? "Nonaktifkan dark mode" : "Aktifkan dark mode"}
      title={isDark ? "Dark Mode: ON (klik untuk kembali ke mode terang)" : "Dark Mode: OFF (klik untuk mode gelap)"}
      onClick={handleToggle}
      className={cn(
        "pressable inline-flex shrink-0 items-center gap-2 rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
        className
      )}
    >
      {showLabel && (
        <span className="text-xs font-medium text-[#475569] select-none">
          {isDark ? "Dark" : "Light"}
        </span>
      )}
      <span
        className={cn(
          "relative inline-flex h-7 w-12 items-center rounded-full border p-0.5 transition-colors duration-200",
          isDark
            ? "border-[#2DD4BF]/50 bg-[#0F766E]"
            : "border-[#CBD5E1] bg-[#E2E8F0]"
        )}
      >
        <Sun
          className={cn(
            "pointer-events-none absolute left-1.5 h-3 w-3 transition-opacity duration-200",
            isDark ? "opacity-40 text-white" : "opacity-100 text-[#B45309]"
          )}
          strokeWidth={2}
        />
        <Moon
          className={cn(
            "pointer-events-none absolute right-1.5 h-3 w-3 transition-opacity duration-200",
            isDark ? "opacity-100 text-[#FEF08A]" : "opacity-40 text-[#475569]"
          )}
          strokeWidth={2}
        />
        <span
          className={cn(
            "relative z-10 inline-flex h-5 w-5 transform items-center justify-center rounded-full bg-white shadow-xs transition-transform duration-200",
            isDark ? "translate-x-5" : "translate-x-0"
          )}
        >
          {isDark ? (
            <Moon className="h-3 w-3 text-[#0F766E]" strokeWidth={2.25} />
          ) : (
            <Sun className="h-3 w-3 text-[#B45309]" strokeWidth={2.25} />
          )}
        </span>
      </span>
    </button>
  );
}
