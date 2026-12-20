import { ChatWorkspace } from "@/components/chat/chat-workspace";
import { requireAdmin } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AdminChatPage() {
  await requireAdmin();
  return <ChatWorkspace />;
}
