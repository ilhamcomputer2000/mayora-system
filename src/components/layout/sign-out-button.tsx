"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { recordActivityEvent } from "@/lib/activity-logger";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleSignOut() {
    setLoading(true);
    try {
      try {
        for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
          const key = window.localStorage.key(i);
          if (key && key.startsWith("mayora_last_activity_")) {
            window.localStorage.removeItem(key);
          }
        }
      } catch {
        // Abaikan error localStorage
      }
      await recordActivityEvent("USER_LOGOUT", { reason: "manual" }, { keepalive: true });
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push("/login");
      router.refresh();
    } catch {
      setLoading(false);
    }
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={handleSignOut}
      disabled={loading}
      className={className}
      aria-label="Keluar dari akun"
    >
      <LogOut className="h-4 w-4" strokeWidth={1.75} />
      <span className="hidden sm:inline">{loading ? "Keluar..." : "Keluar"}</span>
    </Button>
  );
}
