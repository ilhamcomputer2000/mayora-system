-- 0010_messenger_and_calls.sql
-- Fitur Chat Messenger & Riwayat Telepon (All Roles: Admin <-> Admin, Admin <-> Sales, Sales <-> Sales)
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

-- ============================================================
-- 1. TABEL public.chat_messages
-- ============================================================

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type text NOT NULL CHECK (room_type IN ('group', 'direct')),
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'call')),
  body text NOT NULL DEFAULT '',
  reply_to_id uuid REFERENCES public.chat_messages(id) ON DELETE SET NULL,
  call_meta jsonb,
  is_deleted boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_messages_room_recipient_check CHECK (
    (room_type = 'group' AND recipient_id IS NULL)
    OR (room_type = 'direct' AND recipient_id IS NOT NULL AND recipient_id <> sender_id)
  ),
  CONSTRAINT chat_messages_body_len_check CHECK (
    is_deleted = true
    OR message_type = 'call'
    OR (char_length(btrim(body)) >= 1 AND char_length(body) <= 2000)
  )
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_group_created
  ON public.chat_messages (created_at DESC)
  WHERE room_type = 'group';

CREATE INDEX IF NOT EXISTS idx_chat_messages_direct_pair
  ON public.chat_messages (sender_id, recipient_id, created_at DESC)
  WHERE room_type = 'direct';

CREATE INDEX IF NOT EXISTS idx_chat_messages_direct_recipient_unread
  ON public.chat_messages (recipient_id, sender_id, created_at DESC)
  WHERE room_type = 'direct' AND read_at IS NULL AND is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_chat_messages_created_desc
  ON public.chat_messages (created_at DESC);

-- ============================================================
-- 2. ROW LEVEL SECURITY (RLS)
-- ============================================================

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS chat_messages_select_participants ON public.chat_messages;
CREATE POLICY chat_messages_select_participants
  ON public.chat_messages FOR SELECT
  TO authenticated
  USING (
    public.is_active_user()
    AND (
      room_type = 'group'
      OR sender_id = auth.uid()
      OR recipient_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS chat_messages_insert_sender ON public.chat_messages;
CREATE POLICY chat_messages_insert_sender
  ON public.chat_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_active_user()
    AND sender_id = auth.uid()
    AND is_deleted = false
    AND read_at IS NULL
    AND (
      (room_type = 'group' AND recipient_id IS NULL)
      OR (room_type = 'direct' AND recipient_id IS NOT NULL AND recipient_id <> auth.uid())
    )
  );

-- Tidak izinkan UPDATE/DELETE langsung dari client; gunakan RPC agar sender_id, body, & created_at tidak bisa dimanipulasi.
DROP POLICY IF EXISTS chat_messages_update_none ON public.chat_messages;
DROP POLICY IF EXISTS chat_messages_delete_admin_only ON public.chat_messages;
CREATE POLICY chat_messages_delete_admin_only
  ON public.chat_messages FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ============================================================
-- 3. RPC AMAN: TANDAI DIBACA & HAPUS PESAN (SOFT DELETE)
-- ============================================================

CREATE OR REPLACE FUNCTION public.mark_direct_messages_read(p_peer_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_updated integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.' USING ERRCODE = '28000';
  END IF;

  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Akun Anda sedang nonaktif.' USING ERRCODE = '42501';
  END IF;

  IF p_peer_id IS NULL OR p_peer_id = v_uid THEN
    RETURN 0;
  END IF;

  UPDATE public.chat_messages
  SET read_at = now()
  WHERE room_type = 'direct'
    AND recipient_id = v_uid
    AND sender_id = p_peer_id
    AND read_at IS NULL
    AND is_deleted = false;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_direct_messages_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_direct_messages_read(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.soft_delete_chat_message(p_message_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_sender_id uuid;
  v_message_type text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.' USING ERRCODE = '28000';
  END IF;

  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Akun Anda sedang nonaktif.' USING ERRCODE = '42501';
  END IF;

  v_is_admin := public.is_admin();

  SELECT sender_id, message_type
  INTO v_sender_id, v_message_type
  FROM public.chat_messages
  WHERE id = p_message_id;

  IF v_sender_id IS NULL THEN
    RETURN false;
  END IF;

  IF v_sender_id <> v_uid AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Anda tidak diizinkan menghapus pesan ini.' USING ERRCODE = '42501';
  END IF;

  IF v_message_type = 'call' AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Riwayat panggilan tidak dapat dihapus oleh non-Admin.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.chat_messages
  SET is_deleted = true,
      body = ''
  WHERE id = p_message_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.soft_delete_chat_message(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.soft_delete_chat_message(uuid) TO authenticated;

-- ============================================================
-- 4. AKTIFKAN SUPABASE REALTIME UNTUK public.chat_messages
-- ============================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'chat_messages'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
    END IF;
  END IF;
END;
$$;
