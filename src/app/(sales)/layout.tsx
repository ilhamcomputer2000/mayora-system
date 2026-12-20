import { MessengerProvider } from "@/components/chat/messenger-provider";
import { SalesHeader } from "@/components/layout/sales-header";
import { EnvSetupNotice } from "@/components/layout/env-warning-banner";
import { requireActiveUser } from "@/lib/auth";
import { isSupabaseServerConfigured } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function SalesLayout({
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

  const auth = await requireActiveUser();

  return (
    <MessengerProvider profile={auth.profile}>
      <div className="min-h-screen bg-[#F8FAFC]">
        <SalesHeader profile={auth.profile} />
        <main className="mx-auto max-w-4xl px-3 pb-12 pt-4 sm:px-4">
          {children}
        </main>
      </div>
    </MessengerProvider>
  );
}
