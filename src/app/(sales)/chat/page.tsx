import { ChatWorkspace } from "@/components/chat/chat-workspace";
import { requireActiveUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function SalesChatPage() {
  await requireActiveUser();
  return <ChatWorkspace />;
}
