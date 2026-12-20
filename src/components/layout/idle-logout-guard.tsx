"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, LogOut } from "lucide-react";
import { recordActivityEvent } from "@/lib/activity-logger";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { UserRole } from "@/types/database";

const ADMIN_IDLE_MS = 30 * 60 * 1000; // 30 menit
const SALES_IDLE_MS = 4 * 60 * 60 * 1000; // 4 jam
const WARNING_BEFORE_MS = 60 * 1000; // Peringatan 60 detik sebelum logout
const ACTIVITY_WRITE_THROTTLE_MS = 15 * 1000; // Tulis ke localStorage maks. tiap 15 detik
const CHECK_INTERVAL_MS = 1000; // Hitung mundur per detik

export function getIdleActivityKey(userId: string) {
  return `mayora_last_activity_${userId}`;
}

export function IdleLogoutGuard({
  userId,
  role,
}: {
  userId: string;
  role: UserRole;
}) {
  const router = useRouter();
  const idleLimitMs = role === "admin" ? ADMIN_IDLE_MS : SALES_IDLE_MS;
  const idleLabel = role === "admin" ? "30 menit" : "4 jam";

  const [warningOpen, setWarningOpen] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [loggingOut, setLoggingOut] = useState(false);

  const lastActivityRef = useRef<number>(0);
  const lastWriteRef = useRef<number>(0);
  const signingOutRef = useRef(false);

  const performLogout = useCallback(async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setLoggingOut(true);

    try {
      window.localStorage.removeItem(getIdleActivityKey(userId));
    } catch {
      // Abaikan error localStorage
    }

    await recordActivityEvent(
      "USER_LOGOUT_TIMEOUT",
      { reason: "idle_timeout", idle_limit: idleLabel },
      { keepalive: true }
    );

    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // Tetap arahkan ke halaman login meski jaringan terganggu
    }

    router.push("/login?error=timeout");
    router.refresh();
  }, [router, userId, idleLabel]);

  const recordActivity = useCallback(
    (forceWrite = false) => {
      const now = Date.now();
      lastActivityRef.current = now;
      if (forceWrite || now - lastWriteRef.current >= ACTIVITY_WRITE_THROTTLE_MS) {
        lastWriteRef.current = now;
        try {
          window.localStorage.setItem(getIdleActivityKey(userId), String(now));
        } catch {
          // Abaikan error localStorage
        }
      }
    },
    [userId]
  );

  function handleContinueSession() {
    setWarningOpen(false);
    setSecondsLeft(Math.ceil(WARNING_BEFORE_MS / 1000));
    recordActivity(true);
  }

  useEffect(() => {
    const key = getIdleActivityKey(userId);
    const now = Date.now();

    // Muat timestamp aktivitas terakhir lintas tab (atau inisialisasi sekarang)
    let initialLast = now;
    try {
      const stored = window.localStorage.getItem(key);
      const parsed = stored ? Number(stored) : NaN;
      if (Number.isFinite(parsed) && parsed > 0) {
        initialLast = parsed;
      } else {
        window.localStorage.setItem(key, String(now));
      }
    } catch {
      initialLast = now;
    }

    lastActivityRef.current = initialLast;
    lastWriteRef.current = now;

    // Event aktivitas pengguna (mengabaikan pergerakan saat modal peringatan terbuka
    // agar user sadar memilih tombol "Lanjut Bekerja")
    const onUserActivity = () => {
      if (signingOutRef.current) return;
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= idleLimitMs - WARNING_BEFORE_MS) {
        return;
      }
      recordActivity(false);
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      "mousedown",
      "keydown",
      "touchstart",
      "scroll",
      "pointerdown",
    ];
    for (const evt of activityEvents) {
      window.addEventListener(evt, onUserActivity, { passive: true });
    }

    // Sinkronisasi aktivitas antar tab browser
    const onStorage = (e: StorageEvent) => {
      if (e.key !== key || !e.newValue) return;
      const parsed = Number(e.newValue);
      if (Number.isFinite(parsed) && parsed > lastActivityRef.current) {
        lastActivityRef.current = parsed;
        setWarningOpen(false);
      }
    };
    window.addEventListener("storage", onStorage);

    const intervalId = window.setInterval(() => {
      if (signingOutRef.current) return;
      const remainingMs = idleLimitMs - (Date.now() - lastActivityRef.current);

      if (remainingMs <= 0) {
        void performLogout();
        return;
      }

      if (remainingMs <= WARNING_BEFORE_MS) {
        setSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
        setWarningOpen(true);
      } else {
        setWarningOpen(false);
      }
    }, CHECK_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("storage", onStorage);
      for (const evt of activityEvents) {
        window.removeEventListener(evt, onUserActivity);
      }
    };
  }, [userId, idleLimitMs, performLogout, recordActivity]);

  return (
    <Dialog
      open={warningOpen}
      onOpenChange={(open) => {
        if (!open && !signingOutRef.current) {
          handleContinueSession();
        }
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <div className="mb-1 inline-flex w-fit items-center gap-1.5 rounded border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-xs font-medium text-[#B45309]">
            <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
            Sesi Akan Berakhir
          </div>
          <DialogTitle>Tidak Ada Aktivitas</DialogTitle>
          <DialogDescription>
            Anda tidak melakukan aktivitas selama hampir {idleLabel}. Demi
            keamanan akun, sesi akan keluar otomatis dalam{" "}
            <strong className="font-mono text-[#0F172A] tabular-nums">
              {secondsLeft} detik
            </strong>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void performLogout()}
            disabled={loggingOut}
          >
            <LogOut className="h-4 w-4" strokeWidth={1.75} />
            Keluar Sekarang
          </Button>
          <Button
            variant="sales"
            size="sm"
            onClick={handleContinueSession}
            disabled={loggingOut}
          >
            Lanjut Bekerja
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
