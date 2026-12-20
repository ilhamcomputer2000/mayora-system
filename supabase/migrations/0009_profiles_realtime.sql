-- 0009_profiles_realtime.sql
-- Aktifkan Supabase Realtime untuk tabel public.profiles
-- agar halaman Admin Akun Sales (/admin/users) otomatis memperbarui data tanpa refresh.
-- Catatan keamanan: RLS pada public.profiles tetap berlaku pada Realtime.
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'profiles'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
    END IF;
  END IF;
END;
$$;
