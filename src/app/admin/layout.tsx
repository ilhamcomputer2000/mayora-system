import { AdminShell } from "@/components/layout/admin-shell";
import { EnvSetupNotice } from "@/components/layout/env-warning-banner";
import { requireAdmin } from "@/lib/auth";
import { isSupabaseServerConfigured } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!isSupabaseServerConfigured()) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] px-4">
        <EnvSetupNotice />
      </div>
    );
  }

  const auth = await requireAdmin();

  return <AdminShell profile={auth.profile}>{children}</AdminShell>;
}
