-- 0015_sales_limits.sql
-- Menu Mapping Limit Penjualan per Akun Sales (dipisahkan dari profiles agar tidak
-- mencemari profiles.updated_at yang khusus mencatat edit data akun oleh Admin).
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.sales_limits (
  sales_user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  limit_amount numeric(14, 2) NOT NULL DEFAULT 0 CHECK (limit_amount >= 0),
  notes text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sales_limits_updated_desc
  ON public.sales_limits (updated_at DESC);

ALTER TABLE public.sales_limits ENABLE ROW LEVEL SECURITY;

-- Sales aktif hanya boleh membaca limit miliknya sendiri; Admin boleh membaca semua.
DROP POLICY IF EXISTS sales_limits_select_own_or_admin ON public.sales_limits;
CREATE POLICY sales_limits_select_own_or_admin
  ON public.sales_limits FOR SELECT
  TO authenticated
  USING (
    (sales_user_id = auth.uid() AND public.is_active_user())
    OR public.is_admin()
  );

-- Hanya Admin aktif yang boleh menambah / mengubah / menghapus limit penjualan.
DROP POLICY IF EXISTS sales_limits_insert_admin_only ON public.sales_limits;
CREATE POLICY sales_limits_insert_admin_only
  ON public.sales_limits FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS sales_limits_update_admin_only ON public.sales_limits;
CREATE POLICY sales_limits_update_admin_only
  ON public.sales_limits FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS sales_limits_delete_admin_only ON public.sales_limits;
CREATE POLICY sales_limits_delete_admin_only
  ON public.sales_limits FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- Aktifkan Supabase Realtime agar perubahan limit langsung tampil di akun Sales & panel Admin.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'sales_limits'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.sales_limits;
    END IF;
  END IF;
END;
$$;
