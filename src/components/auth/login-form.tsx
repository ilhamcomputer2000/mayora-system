"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Eye, EyeOff, Loader2, Lock, MapPin, ShieldAlert } from "lucide-react";
import { createClient, isSupabasePublicConfigured } from "@/lib/supabase/client";
import {
  collectClientGpsLocation,
  recordActivityEvent,
  type ClientGpsLocation,
} from "@/lib/activity-logger";
import { getIdleActivityKey } from "@/components/layout/idle-logout-guard";
import { loginSchema } from "@/lib/validators";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { z } from "zod";

type LoginValues = z.infer<typeof loginSchema>;

async function queryGeolocationPermission(): Promise<
  "granted" | "denied" | "prompt" | "unsupported"
> {
  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    return "unsupported";
  }
  try {
    if (!navigator.permissions?.query) return "prompt";
    const status = await navigator.permissions.query({ name: "geolocation" });
    return status.state;
  } catch {
    return "prompt";
  }
}

export function LoginForm({
  nextPath,
  initialError,
}: {
  nextPath?: string;
  initialError?: string;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(
    initialError === "inactive"
      ? "Akun Anda sedang dinonaktifkan. Hubungi Admin untuk mengaktifkan kembali."
      : initialError === "timeout"
        ? "Sesi Anda berakhir otomatis karena tidak ada aktivitas. Silakan masuk kembali."
        : null
  );
  const [pendingValues, setPendingValues] = useState<LoginValues | null>(null);
  const [locationModalMode, setLocationModalMode] = useState<
    "prompt" | "denied" | null
  >(null);
  const [locationBusy, setLocationBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const configured = isSupabasePublicConfigured();

  async function completeLogin(
    values: LoginValues,
    gps: ClientGpsLocation | null
  ) {
    setServerError(null);
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: values.email,
      password: values.password,
    });

    if (error || !data.user) {
      setServerError("Email atau password salah. Periksa kembali lalu coba lagi.");
      return;
    }

    const { data: profile, error: profileErr } = await supabase
      .from("profiles")
      .select("role, is_active")
      .eq("id", data.user.id)
      .maybeSingle();

    if (profileErr || !profile) {
      await supabase.auth.signOut();
      setServerError("Profil akun belum terdaftar. Hubungi Admin.");
      return;
    }

    if (!profile.is_active) {
      await supabase.auth.signOut();
      setServerError(
        "Akun Anda sedang dinonaktifkan. Hubungi Admin untuk bantuan."
      );
      return;
    }

    try {
      window.localStorage.removeItem(getIdleActivityKey(data.user.id));
    } catch {
      // Abaikan error localStorage
    }

    await recordActivityEvent(
      "USER_LOGIN",
      { role: profile.role },
      { keepalive: true, gps }
    );

    const safeNext =
      nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
        ? nextPath
        : null;

    if (profile.role === "admin") {
      router.push(
        safeNext && safeNext.startsWith("/admin")
          ? safeNext
          : "/admin/dashboard"
      );
    } else {
      router.push(safeNext && !safeNext.startsWith("/admin") ? safeNext : "/");
    }
    router.refresh();
  }

  async function onSubmit(values: LoginValues) {
    setServerError(null);
    if (!configured) {
      setServerError(
        "Konfigurasi Supabase belum diisi di .env.local. Hubungi pengelola aplikasi."
      );
      return;
    }

    const perm = await queryGeolocationPermission();
    if (perm === "granted") {
      const gps = await collectClientGpsLocation(5000);
      await completeLogin(values, gps);
      return;
    }

    if (perm === "unsupported") {
      await completeLogin(values, null);
      return;
    }

    setPendingValues(values);
    setLocationModalMode(perm === "denied" ? "denied" : "prompt");
  }

  async function handleAllowLocationAndLogin() {
    if (!pendingValues || locationBusy) return;
    // Panggil geolocation langsung dari event klik agar browser selalu menampilkan
    // prompt izin lokasi (tidak disembunyikan ke ikon address bar)
    const gpsPromise = collectClientGpsLocation(8000);
    setLocationBusy(true);
    try {
      const gps = await gpsPromise;
      const permAfter = !gps ? await queryGeolocationPermission() : "granted";
      if (!gps && permAfter === "denied" && locationModalMode === "denied") {
        // Tetap di modal agar user bisa lihat panduan buka blokir atau pilih lanjut tanpa lokasi
        return;
      }
      setLocationModalMode(null);
      await completeLogin(pendingValues, gps);
      setPendingValues(null);
    } finally {
      setLocationBusy(false);
    }
  }

  async function handleSkipLocationAndLogin() {
    if (!pendingValues || locationBusy) return;
    setLocationBusy(true);
    try {
      const values = pendingValues;
      setLocationModalMode(null);
      setPendingValues(null);
      await completeLogin(values, null);
    } finally {
      setLocationBusy(false);
    }
  }

  const busy = isSubmitting || locationBusy;

  return (
    <>
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{serverError}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="email"
            className="block text-sm font-medium text-[#0F172A]"
          >
            Email
          </label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="nama@perusahaan.com"
            {...register("email")}
          />
          {errors.email && (
            <p className="text-xs text-[#BE123C]">{errors.email.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="password"
            className="block text-sm font-medium text-[#0F172A]"
          >
            Password
          </label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Masukkan password"
              className="pr-11 [&::-ms-clear]:hidden [&::-ms-reveal]:hidden"
              {...register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
              aria-pressed={showPassword}
              title={showPassword ? "Sembunyikan password" : "Lihat password"}
              className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] cursor-pointer"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Eye className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>
          </div>
          {errors.password && (
            <p className="text-xs text-[#BE123C]">{errors.password.message}</p>
          )}
        </div>

        <Button
          type="submit"
          variant="sales"
          size="lg"
          className="w-full"
          disabled={busy}
        >
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              Memproses...
            </>
          ) : (
            <>
              <Lock className="h-4 w-4" strokeWidth={1.75} />
              Masuk
            </>
          )}
        </Button>
      </form>

      <Dialog
        open={locationModalMode !== null}
        onOpenChange={(open) => {
          if (!open && !locationBusy) {
            setLocationModalMode(null);
            setPendingValues(null);
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <div
              className={
                locationModalMode === "denied"
                  ? "mb-1 inline-flex w-fit items-center gap-1.5 rounded border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-xs font-medium text-[#B45309]"
                  : "mb-1 inline-flex w-fit items-center gap-1.5 rounded border border-[#99F6E4] bg-[#F0FDFA] px-2 py-0.5 text-xs font-medium text-[#0F766E]"
              }
            >
              {locationModalMode === "denied" ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Akses Lokasi Diblokir
                </>
              ) : (
                <>
                  <MapPin className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Verifikasi Lokasi (Opsional)
                </>
              )}
            </div>
            <DialogTitle>
              {locationModalMode === "denied"
                ? "Lokasi Belum Diizinkan di Browser"
                : "Izinkan Lokasi Saat Login?"}
            </DialogTitle>
            <DialogDescription>
              {locationModalMode === "denied"
                ? "Klik ikon lokasi di bilah alamat browser (pojok kanan URL) lalu pilih Izinkan agar lokasi tercatat akurat di log Admin. Anda tetap bisa masuk tanpa lokasi."
                : "Lokasi GPS dipakai untuk mencatat alamat login secara akurat di log Admin. Jika tidak diizinkan, Anda tetap bisa masuk (memakai perkiraan lokasi IP)."}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleSkipLocationAndLogin()}
              disabled={locationBusy}
            >
              Masuk Tanpa Lokasi
            </Button>
            <Button
              type="button"
              variant="sales"
              size="sm"
              onClick={() => void handleAllowLocationAndLogin()}
              disabled={locationBusy}
            >
              {locationBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                  Mengambil...
                </>
              ) : (
                <>
                  <MapPin className="h-4 w-4" strokeWidth={1.75} />
                  {locationModalMode === "denied"
                    ? "Coba Lagi"
                    : "Izinkan & Masuk"}
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
