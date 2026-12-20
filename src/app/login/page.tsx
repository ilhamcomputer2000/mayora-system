import Image from "next/image";
import { EnvSetupNotice } from "@/components/layout/env-warning-banner";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { LoginForm } from "@/components/auth/login-form";
import { isSupabaseServerConfigured } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const configured = isSupabaseServerConfigured();

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-8">
      <div className="absolute right-4 top-4">
        <ThemeToggle showLabel />
      </div>
      <div className="animate-page-enter w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex items-center justify-center">
            <Image
              src="/logo-mayora-home.png"
              alt="Logo Mayora Home"
              width={160}
              height={132}
              priority
              className="logo-surface h-28 w-auto object-contain"
            />
          </div>
          <h1 className="text-lg font-semibold leading-tight text-[#0F172A]">
            Input Penjualan &amp; Permintaan
          </h1>
          <p className="mt-1 text-xs text-[#475569]">
            Masuk dengan akun Sales atau Admin
          </p>
        </div>

        {!configured && <EnvSetupNotice />}

        <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 shadow-xs">
          <LoginForm nextPath={params.next} initialError={params.error} />
        </div>

        <p className="mt-4 text-center text-xs text-[#64748B]">
          Belum punya akun? Minta Admin membuatkan akses untuk Anda.
        </p>
      </div>
    </main>
  );
}
