-- 0008_audit_logs_realtime.sql
-- Aktifkan Supabase Realtime untuk tabel public.audit_logs
-- agar halaman Admin Logs (/admin/logs) menerima log baru secara langsung tanpa refresh.
-- Catatan keamanan: RLS audit_logs_select_admin_only tetap berlaku pada Realtime,
-- sehingga hanya akun Admin yang menerima broadcast perubahan audit_logs.
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'audit_logs'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.audit_logs;
    END IF;
  END IF;
END;
$$;
