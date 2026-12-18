import { UserManager } from "@/components/admin/user-manager";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const auth = await requireAdmin();
  return <UserManager currentAdminId={auth.userId} />;
}
