"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, WifiOff, X } from "lucide-react";
import { formatTimeWIB } from "@/lib/date";
import { usePageVisible } from "@/lib/use-page-visible";
import { cn } from "@/lib/utils";

type SignalQuality = "checking" | "good" | "fair" | "poor" | "offline";

interface NetworkInfo {
  effectiveType?: string;
}

const PING_INTERVAL_MS = 15_000;
const PING_TIMEOUT_MS = 5_000;
const GOOD_THRESHOLD_MS = 150;
const FAIR_THRESHOLD_MS = 400;

function classifyLatency(latencyMs: number): Exclude<SignalQuality, "checking" | "offline"> {
  if (latencyMs < GOOD_THRESHOLD_MS) return "good";
  if (latencyMs <= FAIR_THRESHOLD_MS) return "fair";
  return "poor";
}

function getQualityMeta(quality: SignalQuality): {
  label: string;
  description: string;
  activeBars: number;
  pillClass: string;
  textClass: string;
} {
  switch (quality) {
    case "good":
      return {
        label: "Bagus",
        description: "Koneksi cepat & stabil",
        activeBars: 4,
        pillClass: "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]",
        textClass: "text-[#15803D]",
      };
    case "fair":
      return {
        label: "Sedang",
        description: "Koneksi cukup, mungkin sedikit lambat",
        activeBars: 3,
        pillClass: "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
        textClass: "text-[#B45309]",
      };
    case "poor":
      return {
        label: "Lambat",
        description: "Latensi tinggi, sinyal kurang stabil",
        activeBars: 1,
        pillClass: "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
        textClass: "text-[#BE123C]",
      };
    case "offline":
      return {
        label: "Terputus",
        description: "Tidak terhubung ke server",
        activeBars: 0,
        pillClass: "border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C]",
        textClass: "text-[#BE123C]",
      };
    default:
      return {
        label: "Mengukur...",
        description: "Mengecek latensi jaringan",
        activeBars: 0,
        pillClass: "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]",
        textClass: "text-[#475569]",
      };
  }
}

export function SignalIndicator({ className }: { className?: string }) {
  const isPageVisible = usePageVisible();
  const [quality, setQuality] = useState<SignalQuality>("checking");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastCheckedIso, setLastCheckedIso] = useState<string | null>(null);
  const [effectiveType, setEffectiveType] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inFlightRef = useRef(false);

  const measurePing = useCallback(async (manual = false) => {
    if (inFlightRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setQuality("offline");
      setLatencyMs(null);
      setLastCheckedIso(new Date().toISOString());
      return;
    }

    inFlightRef.current = true;
    if (manual) setIsTesting(true);

    try {
      const navConn = (navigator as Navigator & { connection?: NetworkInfo })
        .connection;
      if (navConn?.effectiveType) {
        setEffectiveType(navConn.effectiveType.toUpperCase());
      }

      const start = performance.now();
      const res = await fetch(`/api/ping?t=${Date.now()}`, {
        method: "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
      });
      const elapsed = Math.max(1, Math.round(performance.now() - start));

      if (!res.ok) {
        setQuality("offline");
        setLatencyMs(null);
      } else {
        setLatencyMs(elapsed);
        setQuality(classifyLatency(elapsed));
      }
      setLastCheckedIso(new Date().toISOString());
    } catch {
      setQuality("offline");
      setLatencyMs(null);
      setLastCheckedIso(new Date().toISOString());
    } finally {
      inFlightRef.current = false;
      if (manual) setIsTesting(false);
    }
  }, []);

  // Poll tiap 15 detik saat tab aktif, auto-pause saat tab disembunyikan
  useEffect(() => {
    if (!isPageVisible) return;

    const initialTimer = setTimeout(() => {
      void measurePing(false);
    }, 200);

    const intervalId = window.setInterval(() => {
      void measurePing(false);
    }, PING_INTERVAL_MS);

    const handleOnline = () => {
      void measurePing(false);
    };
    const handleOffline = () => {
      setQuality("offline");
      setLatencyMs(null);
      setLastCheckedIso(new Date().toISOString());
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [isPageVisible, measurePing]);

  // Tutup popover saat klik di luar atau tekan Escape
  useEffect(() => {
    if (!open) return;

    function onPointerDown(e: PointerEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const meta = getQualityMeta(quality);
  const barHeights = ["h-1.5", "h-2", "h-2.5", "h-3"];

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        title={`Sinyal: ${meta.label}${latencyMs !== null ? ` (${latencyMs} ms)` : ""}`}
        aria-label={`Status jaringan: ${meta.label}${latencyMs !== null ? ` ${latencyMs} ms` : ""}`}
        aria-expanded={open}
        className={cn(
          "pressable inline-flex h-9 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer",
          meta.pillClass
        )}
      >
        {quality === "offline" ? (
          <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
        ) : (
          <span
            className="inline-flex h-3 items-end gap-[2px]"
            aria-hidden="true"
          >
            {barHeights.map((heightClass, idx) => (
              <span
                key={heightClass}
                className={cn(
                  "w-[3px] rounded-[1px] transition-colors",
                  heightClass,
                  quality === "checking"
                    ? "bg-current opacity-40 animate-pulse"
                    : idx < meta.activeBars
                      ? "bg-current"
                      : "bg-current opacity-25"
                )}
              />
            ))}
          </span>
        )}
        <span className="hidden font-mono tabular-nums sm:inline">
          {quality === "offline"
            ? "Offline"
            : latencyMs !== null
              ? `${latencyMs}ms`
              : "--"}
        </span>
      </button>

      {open && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-[#0F172A]/20 sm:hidden"
          />
          <div
            role="dialog"
            aria-label="Detail Koneksi Jaringan"
            className="fixed inset-x-3 top-16 z-50 mx-auto max-w-sm rounded-lg border border-[#E2E8F0] bg-white p-3.5 text-xs shadow-lg sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mx-0 sm:mt-2 sm:w-64 sm:max-w-none"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium text-[#64748B]">
                  Kualitas Jaringan
                </p>
                <p className={cn("mt-0.5 text-sm font-semibold", meta.textClass)}>
                  {meta.label}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "rounded border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums",
                    meta.pillClass
                  )}
                >
                  {quality === "offline"
                    ? "Offline"
                    : latencyMs !== null
                      ? `${latencyMs} ms`
                      : "--"}
                </span>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Tutup detail jaringan"
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] sm:hidden cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

          <p className="mt-1.5 text-[11px] text-[#475569]">{meta.description}</p>

          <dl className="mt-3 space-y-1.5 border-t border-[#E2E8F0] pt-2.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <dt className="text-[#64748B]">Target Server</dt>
              <dd className="font-medium text-[#0F172A]">Aplikasi (Vercel)</dd>
            </div>
            {effectiveType && (
              <div className="flex justify-between gap-2">
                <dt className="text-[#64748B]">Tipe Jaringan</dt>
                <dd className="font-mono font-medium text-[#0F172A]">
                  {effectiveType}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <dt className="text-[#64748B]">Cek Terakhir</dt>
              <dd className="font-mono text-[#0F172A] tabular-nums">
                {lastCheckedIso ? formatTimeWIB(lastCheckedIso) : "-"}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#64748B]">Standar Ping</dt>
              <dd className="font-mono text-[#475569] tabular-nums">
                &lt;150 · 150–400 · &gt;400ms
              </dd>
            </div>
          </dl>

          <button
            type="button"
            onClick={() => void measurePing(true)}
            disabled={isTesting}
            className="pressable mt-3 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", isTesting && "animate-spin")}
              strokeWidth={1.75}
            />
            {isTesting ? "Mengukur..." : "Tes Ping Sekarang"}
          </button>
          </div>
        </>
      )}
    </div>
  );
}
