-- 0013_restrict_chat_reads_to_sender.sql
-- Batasi akses SELECT public.chat_message_reads agar HANYA pengirim pesan
-- yang dapat melihat siapa saja yang sudah membaca pesannya di Grup Semua Tim.
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

DROP POLICY IF EXISTS chat_message_reads_select_active ON public.chat_message_reads;
DROP POLICY IF EXISTS chat_message_reads_select_sender_or_self ON public.chat_message_reads;
CREATE POLICY chat_message_reads_select_sender_or_self
  ON public.chat_message_reads FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      user_id = auth.uid()
      OR EXISTS (
        SELECT 1
        FROM public.chat_messages m
        WHERE m.id = chat_message_reads.message_id
          AND m.sender_id = auth.uid()
      )
    )
  );
