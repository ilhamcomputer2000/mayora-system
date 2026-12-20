-- 0012_chat_message_reads.sql
-- Pencatatan siapa saja & kapan (tanggal, bulan, tahun, jam) membaca pesan di Grup Semua Tim.
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.chat_message_reads (
  message_id uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_message_reads_message
  ON public.chat_message_reads (message_id, read_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_message_reads_user
  ON public.chat_message_reads (user_id, read_at DESC);

ALTER TABLE public.chat_message_reads ENABLE ROW LEVEL SECURITY;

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

DROP POLICY IF EXISTS chat_message_reads_insert_self ON public.chat_message_reads;
CREATE POLICY chat_message_reads_insert_self
  ON public.chat_message_reads FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_user() AND user_id = auth.uid());

-- RPC aman untuk menandai semua pesan grup yang belum dibaca user saat membuka Grup Semua Tim.
-- Menggunakan ON CONFLICT DO NOTHING agar timestamp baca pertama tidak tertimpa.
CREATE OR REPLACE FUNCTION public.mark_group_messages_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inserted integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.' USING ERRCODE = '28000';
  END IF;

  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Akun Anda sedang nonaktif.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.chat_message_reads (message_id, user_id, read_at)
  SELECT m.id, v_uid, now()
  FROM public.chat_messages m
  WHERE m.room_type = 'group'
    AND m.is_deleted = false
    AND m.sender_id <> v_uid
  ON CONFLICT (message_id, user_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_group_messages_read() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_group_messages_read() TO authenticated;

-- Aktifkan Supabase Realtime agar jumlah pembaca & waktu baca grup terbarui otomatis tanpa refresh.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'chat_message_reads'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_message_reads;
    END IF;
  END IF;
END;
$$;
