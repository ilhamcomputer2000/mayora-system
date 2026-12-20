import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient, isSupabaseServerConfigured } from "@/lib/supabase/server";
import type { Profile } from "@/types/database";

export interface AuthContext {
  userId: string;
  email: string | null;
  profile: Profile;
}

export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  if (!isSupabaseServerConfigured()) {
    return null;
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, role, is_active, created_at, updated_at")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError || !profile) {
    return null;
  }

  return {
    userId: user.id,
    email: user.email ?? null,
    profile,
  };
});

export async function requireActiveUser(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx || !ctx.profile.is_active) {
    redirect("/login");
  }
  return ctx;
}

export async function requireAdmin(): Promise<AuthContext> {
  const ctx = await requireActiveUser();
  if (ctx.profile.role !== "admin") {
    redirect("/");
  }
  return ctx;
}

export async function getApiAuth(): Promise<
  | { ok: true; ctx: AuthContext }
  | { ok: false; status: 401 | 403 | 503; message: string }
> {
  if (!isSupabaseServerConfigured()) {
    return {
      ok: false,
      status: 503,
      message: "Konfigurasi Supabase belum diatur di environment server.",
    };
  }

  const ctx = await getAuthContext();
  if (!ctx) {
    return { ok: false, status: 401, message: "Sesi login tidak valid. Silakan login ulang." };
  }
  if (!ctx.profile.is_active) {
    return { ok: false, status: 403, message: "Akun Anda sedang nonaktif. Hubungi Admin." };
  }

  return { ok: true, ctx };
}

export async function getApiAdmin(): Promise<
  | { ok: true; ctx: AuthContext }
  | { ok: false; status: 401 | 403 | 503; message: string }
> {
  const result = await getApiAuth();
  if (!result.ok) return result;
  if (result.ctx.profile.role !== "admin") {
    return {
      ok: false,
      status: 403,
      message: "Akses ditolak. Fitur ini khusus Admin.",
    };
  }
  return result;
}
