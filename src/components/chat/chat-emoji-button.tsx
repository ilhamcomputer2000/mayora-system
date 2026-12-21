"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { Loader2, Smile } from "lucide-react";
import { cn } from "@/lib/utils";

const ChatEmojiPanel = dynamic(() => import("./chat-emoji-panel"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[340px] w-full items-center justify-center gap-2 text-xs text-[#64748B]">
      <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
      Memuat emoji...
    </div>
  ),
});

function subscribeTheme(callback: () => void) {
  const handleStorage = (e: StorageEvent) => {
    if (e.key === "mayora_theme") callback();
  };
  const handleCustom = () => callback();
  window.addEventListener("storage", handleStorage);
  window.addEventListener("mayora-theme-change", handleCustom);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener("mayora-theme-change", handleCustom);
  };
}

function getIsDarkSnapshot(): boolean {
  return document.documentElement.classList.contains("dark");
}

function getServerDarkSnapshot(): boolean {
  return false;
}

export function ChatEmojiButton({
  disabled = false,
  onSelectEmoji,
}: {
  disabled?: boolean;
  onSelectEmoji: (emoji: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isDark = useSyncExternalStore(
    subscribeTheme,
    getIsDarkSnapshot,
    getServerDarkSnapshot
  );

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(e: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? "Tutup pemilih emoji" : "Pilih emoji"}
        aria-expanded={open}
        title="Pilih emoji"
        className={cn(
          "pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
          open
            ? "border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]"
            : "border-[#CBD5E1] bg-white text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
        )}
      >
        <Smile className="h-5 w-5" strokeWidth={1.75} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Pemilih emoji"
          className={cn(
            "fixed inset-x-3 bottom-20 z-50 mx-auto max-w-[340px] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-lg",
            "sm:absolute sm:inset-x-auto sm:bottom-full sm:left-0 sm:mx-0 sm:mb-2 sm:w-[340px]"
          )}
        >
          <ChatEmojiPanel isDark={isDark} onSelect={onSelectEmoji} />
        </div>
      )}
    </div>
  );
}
