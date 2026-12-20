import { LogsViewer } from "@/components/admin/logs-viewer";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { AuditLog } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function AdminLogsPage() {
  await requireAdmin();
  const supabase = await createClient();

  const [{ data: logs, error: logsErr }, { data: profiles }] =
    await Promise.all([
      supabase
        .from("audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500),
      supabase.from("profiles").select("id, full_name, role"),
    ]);

  return (
    <div className="space-y-4">
      {logsErr && (
        <div className="rounded-md border border-[#FECDD3] bg-[#FFF1F2] p-3 text-sm text-[#BE123C]">
          Gagal memuat logs aktivitas: {logsErr.message}
        </div>
      )}
      <LogsViewer
        initialLogs={(logs ?? []) as AuditLog[]}
        profiles={profiles ?? []}
      />
    </div>
  );
}
