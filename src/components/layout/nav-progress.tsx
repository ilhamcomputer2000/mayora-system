"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

/**
 * Progress bar tipis 2px di bagian paling atas layar saat berpindah halaman.
 * Memberi umpan balik instan ketika navigasi Next.js App Router sedang memuat.
 */
export function NavProgressBar() {
  const pathname = usePathname();
  const [navState, setNavState] = useState<"idle" | "loading" | "done">("idle");
  const prevPathRef = useRef(pathname);
  const doneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Selesaikan bar ketika pathname berubah
  useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
      if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
      const t1 = setTimeout(() => setNavState("done"), 0);
      doneTimerRef.current = setTimeout(() => setNavState("idle"), 260);
      return () => {
        clearTimeout(t1);
      };
    }
  }, [pathname]);

  // Mulai bar saat klik <a href="/..."> internal
  useEffect(() => {
    function onDocumentClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;
      if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;

      const rawHref = anchor.getAttribute("href");
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:")) {
        return;
      }

      try {
        const nextUrl = new URL(anchor.href, window.location.href);
        if (nextUrl.origin !== window.location.origin) return;
        if (nextUrl.pathname.startsWith("/api/")) return;
        if (nextUrl.pathname === window.location.pathname) return;

        if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
        if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
        setNavState("loading");
        safetyTimerRef.current = setTimeout(() => setNavState("idle"), 6000);
      } catch {
        // Abaikan URL tidak valid
      }
    }

    document.addEventListener("click", onDocumentClick, true);
    return () => {
      document.removeEventListener("click", onDocumentClick, true);
      if (doneTimerRef.current) clearTimeout(doneTimerRef.current);
      if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
    };
  }, []);

  if (navState === "idle") return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[2px] overflow-hidden"
    >
      <div
        className={
          navState === "loading"
            ? "nav-progress-bar h-full w-full bg-[#0F766E]"
            : "h-full w-full bg-[#0F766E] opacity-0 transition-opacity duration-200 ease-out"
        }
      />
    </div>
  );
}
