"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2, Lock } from "lucide-react";
import { createClient, isSupabasePublicConfigured } from "@/lib/supabase/client";
import { recordActivityEvent } from "@/lib/activity-logger";
import { getIdleActivityKey } from "@/components/layout/idle-logout-guard";
import { loginSchema } from "@/lib/validators";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { z } from "zod";

type LoginValues = z.infer<typeof loginSchema>;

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

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const configured = isSupabasePublicConfigured();

  async function onSubmit(values: LoginValues) {
    setServerError(null);
    if (!configured) {
      setServerError(
        "Konfigurasi Supabase belum diisi di .env.local. Hubungi pengelola aplikasi."
      );
      return;
    }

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
      { keepalive: true, captureGps: true }
    );

    const safeNext =
      nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
        ? nextPath
        : null;

    if (profile.role === "admin") {
      router.push(safeNext && safeNext.startsWith("/admin") ? safeNext : "/admin");
    } else {
      router.push(safeNext && !safeNext.startsWith("/admin") ? safeNext : "/");
    }
    router.refresh();
  }

  return (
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
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          placeholder="Masukkan password"
          {...register("password")}
        />
        {errors.password && (
          <p className="text-xs text-[#BE123C]">{errors.password.message}</p>
        )}
      </div>

      <Button
        type="submit"
        variant="sales"
        size="lg"
        className="w-full"
        disabled={isSubmitting}
      >
        {isSubmitting ? (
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
  );
}
