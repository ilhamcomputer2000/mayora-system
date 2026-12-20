-- 0011_user_presence.sql
-- Menyimpan waktu terakhir online (last_seen_at) per pengguna secara terpisah dari profiles.updated_at
-- (karena profiles.updated_at dikhususkan untuk mencatat kapan Admin mengedit data akun).
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.user_presence (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_presence_last_seen_desc
  ON public.user_presence (last_seen_at DESC);

ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_presence_select_active ON public.user_presence;
CREATE POLICY user_presence_select_active
  ON public.user_presence FOR SELECT
  TO authenticated
  USING (public.is_active_user());

DROP POLICY IF EXISTS user_presence_insert_self ON public.user_presence;
CREATE POLICY user_presence_insert_self
  ON public.user_presence FOR INSERT
  TO authenticated
  WITH CHECK (public.is_active_user() AND user_id = auth.uid());

DROP POLICY IF EXISTS user_presence_update_self ON public.user_presence;
CREATE POLICY user_presence_update_self
  ON public.user_presence FOR UPDATE
  TO authenticated
  USING (public.is_active_user() AND user_id = auth.uid())
  WITH CHECK (public.is_active_user() AND user_id = auth.uid());
