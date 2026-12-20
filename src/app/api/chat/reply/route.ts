import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiAuth } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const replySchema = z
  .object({
    roomType: z.enum(["group", "direct"]),
    recipientId: z.string().uuid().nullable().optional(),
    replyToId: z.string().uuid().nullable().optional(),
    body: z.string().trim().min(1, "Balasan tidak boleh kosong.").max(2000),
  })
  .superRefine((val, ctx) => {
    if (val.roomType === "direct" && !val.recipientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Penerima wajib diisi untuk chat pribadi.",
        path: ["recipientId"],
      });
    }
    if (val.roomType === "group" && val.recipientId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Grup tidak boleh memiliki penerima pribadi.",
        path: ["recipientId"],
      });
    }
  });

export async function POST(request: Request) {
  const auth = await getApiAuth();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON tidak valid." },
      { status: 400 }
    );
  }

  const parsed = replySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Data balasan tidak valid." },
      { status: 400 }
    );
  }

  const { roomType, recipientId, replyToId, body } = parsed.data;
  if (roomType === "direct" && recipientId === auth.ctx.userId) {
    return NextResponse.json(
      { error: "Tidak dapat membalas ke diri sendiri." },
      { status: 400 }
    );
  }

  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("chat_messages")
      .insert({
        room_type: roomType,
        sender_id: auth.ctx.userId,
        recipient_id: roomType === "direct" ? (recipientId ?? null) : null,
        message_type: "text",
        body,
        reply_to_id: replyToId ?? null,
      })
      .select("id, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Tandai pesan masuk dari pengirim sebagai sudah dibaca saat langsung dibalas dari notifikasi
    if (roomType === "direct" && recipientId) {
      await supabase.rpc("mark_direct_messages_read", {
        p_peer_id: recipientId,
      });
    }

    return NextResponse.json({ ok: true, id: data?.id ?? null });
  } catch (err) {
    console.error("POST /api/chat/reply error:", err);
    return NextResponse.json(
      { error: "Gagal mengirim balasan cepat." },
      { status: 500 }
    );
  }
}
