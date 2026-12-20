import { UserManager, type AdminUserRow } from "@/components/admin/user-manager";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const auth = await requireAdmin();

  let initialUsers: AdminUserRow[] = [];
  let initialError: string | null = null;

  try {
    const adminClient = createAdminClient();
    const [
      { data: profiles, error: profileErr },
      { data: authUsersData, error: authErr },
    ] = await Promise.all([
      adminClient
        .from("profiles")
        .select("id, full_name, role, is_active, created_at, updated_at")
        .order("created_at", { ascending: false }),
      adminClient.auth.admin.listUsers({ perPage: 200 }),
    ]);

    if (profileErr) {
      initialError = profileErr.message;
    } else if (authErr) {
      initialError = authErr.message;
    } else {
      const emailMap = new Map<string, string>();
      for (const u of authUsersData.users) {
        if (u.email) emailMap.set(u.id, u.email);
      }
      initialUsers = (profiles ?? []).map((p) => ({
        ...p,
        email: emailMap.get(p.id) ?? null,
      }));
    }
  } catch (err) {
    initialError =
      err instanceof Error ? err.message : "Gagal memuat daftar akun.";
  }

  return (
    <div className="space-y-4">
      {initialError && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal memuat daftar akun: {initialError}
        </div>
      )}
      <UserManager
        currentAdminId={auth.userId}
        initialUsers={initialError ? undefined : initialUsers}
      />
    </div>
  );
}
