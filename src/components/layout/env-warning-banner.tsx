import { AlertTriangle } from "lucide-react";

export function EnvSetupNotice() {
  return (
    <div className="mx-auto my-10 max-w-lg rounded-md border border-[#FDE68A] bg-[#FFFBEB] p-5 text-[#0F172A]">
      <div className="flex items-start gap-3">
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]"
          strokeWidth={1.75}
        />
        <div className="space-y-2 text-sm">
          <h2 className="font-semibold text-[#92400E]">
            Konfigurasi Supabase Belum Diisi
          </h2>
          <p className="text-[#475569]">
            Salin file <code className="font-mono text-xs">.env.example</code> menjadi{" "}
            <code className="font-mono text-xs">.env.local</code>, lalu isi{" "}
            <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_URL</code> dan{" "}
            <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
            (beserta <code className="font-mono text-xs">SUPABASE_SERVICE_ROLE_KEY</code> untuk fitur Admin &amp; upload foto).
          </p>
        </div>
      </div>
    </div>
  );
}
