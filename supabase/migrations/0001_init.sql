-- 0001_init.sql
-- Skema Awal: Aplikasi Input Penjualan & Permintaan Barang (Field Sales)
-- Sinkron dengan src/types/database.ts dan PRD.md

-- Ekstensi UUID
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================
-- 1. TABEL UTAMA
-- ============================================================

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL CHECK (char_length(btrim(full_name)) > 0),
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku_lama text NULL, -- TEXT karena terdapat kode alfanumerik seperti A900010
  sku_baru text NOT NULL CHECK (char_length(btrim(sku_baru)) > 0), -- Tanpa UNIQUE keras karena 5 kode ganda di Excel awal
  nama_produk text NOT NULL CHECK (char_length(btrim(nama_produk)) > 0),
  kategori text NULL,
  satuan_default text NULL,
  image_key text NULL, -- Object key Cloudflare R2, mis. products/<uuid>.webp
  image_url text NULL, -- URL publik/CDN R2 jika bucket publik
  is_active boolean NOT NULL DEFAULT true,
  source_row_note text NULL, -- Penanda review duplikat migrasi Excel
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL CHECK (type IN ('penjualan', 'permintaan_barang')),
  sales_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  sales_name_snapshot text NOT NULL CHECK (char_length(btrim(sales_name_snapshot)) > 0),
  trx_date date NOT NULL,
  notes text NULL,
  attachment_key text NULL, -- Opsional, object key bukti di Cloudflare R2
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.transaction_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  sku_lama_snapshot text NULL,
  sku_baru_snapshot text NOT NULL,
  nama_produk_snapshot text NOT NULL,
  qty integer NOT NULL CHECK (qty > 0)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  before_data jsonb NULL,
  after_data jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- 2. INDEX PENCARIAN & PERFORMA
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_products_sku_baru ON public.products (sku_baru);
CREATE INDEX IF NOT EXISTS idx_products_sku_baru_lower ON public.products (lower(sku_baru));
CREATE INDEX IF NOT EXISTS idx_products_sku_lama_lower ON public.products (lower(sku_lama)) WHERE sku_lama IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_products_nama_lower ON public.products (lower(nama_produk));
CREATE INDEX IF NOT EXISTS idx_products_active_kategori ON public.products (is_active, kategori);
CREATE INDEX IF NOT EXISTS idx_products_source_note ON public.products (source_row_note) WHERE source_row_note IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_date_desc ON public.transactions (trx_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_type_date ON public.transactions (type, trx_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_sales_user ON public.transactions (sales_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_transaction_items_trx_id ON public.transaction_items (transaction_id);
CREATE INDEX IF NOT EXISTS idx_transaction_items_product_id ON public.transaction_items (product_id);
CREATE INDEX IF NOT EXISTS idx_transaction_items_sku_baru ON public.transaction_items (sku_baru_snapshot);

CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON public.audit_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_desc ON public.audit_logs (created_at DESC);

-- ============================================================
-- 3. HELPER FUNCTIONS (SECURITY DEFINER AMAN)
-- ============================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
      AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_active = true
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_active_user() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_user() TO authenticated, service_role;

-- ============================================================
-- 4. TRIGGERS (updated_at, new user, proteksi privilege)
-- ============================================================

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_transactions_updated_at ON public.transactions;
CREATE TRIGGER trg_transactions_updated_at
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Otomatis buat baris profiles saat user dibuat di auth.users
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'Sales User'
  );

  INSERT INTO public.profiles (id, full_name, role, is_active)
  VALUES (NEW.id, v_full_name, 'user', true)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Cegah user non-admin memodifikasi role atau is_active miliknya sendiri
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_active IS DISTINCT FROM OLD.is_active) THEN
    -- Izinkan hanya jika dipanggil oleh Admin aktif atau operasi internal SQL/service_role (auth.uid() IS NULL)
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Tidak diizinkan mengubah role atau status aktif akun.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- ============================================================
-- 5. ROW LEVEL SECURITY (RLS)
-- ============================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transaction_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ---- PROFILES ----
DROP POLICY IF EXISTS profiles_select_self_or_admin ON public.profiles;
CREATE POLICY profiles_select_self_or_admin
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_insert_admin_only ON public.profiles;
CREATE POLICY profiles_insert_admin_only
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS profiles_update_self_or_admin ON public.profiles;
CREATE POLICY profiles_update_self_or_admin
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS profiles_delete_admin_only ON public.profiles;
CREATE POLICY profiles_delete_admin_only
  ON public.profiles FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ---- PRODUCTS ----
DROP POLICY IF EXISTS products_select_active_or_admin ON public.products;
CREATE POLICY products_select_active_or_admin
  ON public.products FOR SELECT
  TO authenticated
  USING ((is_active = true AND public.is_active_user()) OR public.is_admin());

DROP POLICY IF EXISTS products_insert_admin_only ON public.products;
CREATE POLICY products_insert_admin_only
  ON public.products FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS products_update_admin_only ON public.products;
CREATE POLICY products_update_admin_only
  ON public.products FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS products_delete_admin_only ON public.products;
CREATE POLICY products_delete_admin_only
  ON public.products FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ---- TRANSACTIONS ----
DROP POLICY IF EXISTS transactions_select_own_or_admin ON public.transactions;
CREATE POLICY transactions_select_own_or_admin
  ON public.transactions FOR SELECT
  TO authenticated
  USING ((sales_user_id = auth.uid() AND public.is_active_user()) OR public.is_admin());

DROP POLICY IF EXISTS transactions_insert_own_or_admin ON public.transactions;
CREATE POLICY transactions_insert_own_or_admin
  ON public.transactions FOR INSERT
  TO authenticated
  WITH CHECK (
    (sales_user_id = auth.uid() AND public.is_active_user())
    OR public.is_admin()
  );

DROP POLICY IF EXISTS transactions_update_admin_only ON public.transactions;
CREATE POLICY transactions_update_admin_only
  ON public.transactions FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS transactions_delete_admin_only ON public.transactions;
CREATE POLICY transactions_delete_admin_only
  ON public.transactions FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ---- TRANSACTION_ITEMS ----
DROP POLICY IF EXISTS transaction_items_select_own_or_admin ON public.transaction_items;
CREATE POLICY transaction_items_select_own_or_admin
  ON public.transaction_items FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.transactions t
      WHERE t.id = transaction_items.transaction_id
        AND t.sales_user_id = auth.uid()
        AND public.is_active_user()
    )
  );

DROP POLICY IF EXISTS transaction_items_insert_own_or_admin ON public.transaction_items;
CREATE POLICY transaction_items_insert_own_or_admin
  ON public.transaction_items FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.transactions t
      WHERE t.id = transaction_items.transaction_id
        AND t.sales_user_id = auth.uid()
        AND public.is_active_user()
    )
  );

DROP POLICY IF EXISTS transaction_items_update_admin_only ON public.transaction_items;
CREATE POLICY transaction_items_update_admin_only
  ON public.transaction_items FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS transaction_items_delete_admin_only ON public.transaction_items;
CREATE POLICY transaction_items_delete_admin_only
  ON public.transaction_items FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ---- AUDIT_LOGS (hanya Admin boleh baca & tulis, immutable untuk UPDATE/DELETE) ----
DROP POLICY IF EXISTS audit_logs_select_admin_only ON public.audit_logs;
CREATE POLICY audit_logs_select_admin_only
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS audit_logs_insert_admin_only ON public.audit_logs;
CREATE POLICY audit_logs_insert_admin_only
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin() AND actor_id = auth.uid());

-- ============================================================
-- 6. DATABASE RPC ATOMIK
-- ============================================================

-- Submit transaksi multi-item dalam satu transaksi PostgreSQL
CREATE OR REPLACE FUNCTION public.submit_transaction(
  p_type text,
  p_trx_date date,
  p_notes text,
  p_attachment_key text,
  p_items jsonb,
  p_sales_user_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_is_admin boolean;
  v_sales_id uuid;
  v_sales_name text;
  v_trx_id uuid;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_product record;
  v_inserted_count integer := 0;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Autentikasi diperlukan.' USING ERRCODE = '28000';
  END IF;

  IF NOT public.is_active_user() THEN
    RAISE EXCEPTION 'Akun Anda sedang nonaktif. Hubungi Admin.' USING ERRCODE = '42501';
  END IF;

  IF p_type NOT IN ('penjualan', 'permintaan_barang') THEN
    RAISE EXCEPTION 'Jenis transaksi tidak valid.' USING ERRCODE = '22023';
  END IF;

  IF p_trx_date IS NULL THEN
    RAISE EXCEPTION 'Tanggal transaksi wajib diisi.' USING ERRCODE = '22023';
  END IF;

  IF p_attachment_key IS NOT NULL AND (
    p_attachment_key LIKE '%..%'
    OR p_attachment_key !~ '^attachments/[0-9]{4}-[0-9]{2}/[0-9a-f-]{36}\.(webp|jpg|jpeg|png)$'
  ) THEN
    RAISE EXCEPTION 'Format key lampiran tidak valid.' USING ERRCODE = '22023';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Minimal satu produk dengan QTY > 0 wajib dipilih.' USING ERRCODE = '22023';
  END IF;

  v_is_admin := public.is_admin();

  IF p_sales_user_id IS NOT NULL AND p_sales_user_id <> v_caller_id THEN
    IF NOT v_is_admin THEN
      RAISE EXCEPTION 'User tidak diizinkan mengirim transaksi atas nama Sales lain.'
        USING ERRCODE = '42501';
    END IF;
    v_sales_id := p_sales_user_id;
  ELSE
    v_sales_id := v_caller_id;
  END IF;

  SELECT full_name INTO v_sales_name
  FROM public.profiles
  WHERE id = v_sales_id AND (is_active = true OR v_is_admin);

  IF v_sales_name IS NULL THEN
    RAISE EXCEPTION 'Profil Sales tidak ditemukan atau tidak aktif.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.transactions (
    type,
    sales_user_id,
    sales_name_snapshot,
    trx_date,
    notes,
    attachment_key
  )
  VALUES (
    p_type,
    v_sales_id,
    v_sales_name,
    p_trx_date,
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    p_attachment_key
  )
  RETURNING id INTO v_trx_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Format item transaksi tidak valid.' USING ERRCODE = '22023';
    END IF;

    BEGIN
      v_product_id := (v_item ->> 'product_id')::uuid;
      v_qty := (v_item ->> 'qty')::integer;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'product_id atau qty tidak valid.' USING ERRCODE = '22023';
    END;

    IF v_product_id IS NULL OR v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Setiap item harus memiliki product_id valid dan QTY > 0.'
        USING ERRCODE = '22023';
    END IF;

    SELECT id, sku_lama, sku_baru, nama_produk, is_active
    INTO v_product
    FROM public.products
    WHERE id = v_product_id;

    IF v_product.id IS NULL THEN
      RAISE EXCEPTION 'Produk tidak ditemukan: %', v_product_id USING ERRCODE = '22023';
    END IF;

    IF NOT v_product.is_active AND NOT v_is_admin THEN
      RAISE EXCEPTION 'Produk sudah tidak aktif: %', v_product.nama_produk USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.transaction_items (
      transaction_id,
      product_id,
      sku_lama_snapshot,
      sku_baru_snapshot,
      nama_produk_snapshot,
      qty
    )
    VALUES (
      v_trx_id,
      v_product.id,
      v_product.sku_lama,
      v_product.sku_baru,
      v_product.nama_produk,
      v_qty
    );

    v_inserted_count := v_inserted_count + 1;
  END LOOP;

  IF v_inserted_count = 0 THEN
    RAISE EXCEPTION 'Minimal satu produk harus disimpan.' USING ERRCODE = '22023';
  END IF;

  RETURN v_trx_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_transaction(text, date, text, text, jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_transaction(text, date, text, text, jsonb, uuid) TO authenticated;

-- Admin update transaksi + items + audit log secara atomik
CREATE OR REPLACE FUNCTION public.admin_update_transaction(
  p_transaction_id uuid,
  p_type text,
  p_trx_date date,
  p_notes text,
  p_items jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_product record;
BEGIN
  IF v_caller_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya Admin yang diizinkan mengubah transaksi.' USING ERRCODE = '42501';
  END IF;

  IF p_type NOT IN ('penjualan', 'permintaan_barang') THEN
    RAISE EXCEPTION 'Jenis transaksi tidak valid.' USING ERRCODE = '22023';
  END IF;

  IF p_trx_date IS NULL THEN
    RAISE EXCEPTION 'Tanggal transaksi wajib diisi.' USING ERRCODE = '22023';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Minimal satu item dengan QTY > 0 wajib ada.' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object(
    'transaction', to_jsonb(t),
    'items', COALESCE(
      (SELECT jsonb_agg(to_jsonb(ti) ORDER BY ti.sku_baru_snapshot, ti.id)
       FROM public.transaction_items ti
       WHERE ti.transaction_id = t.id),
      '[]'::jsonb
    )
  )
  INTO v_before
  FROM public.transactions t
  WHERE t.id = p_transaction_id
  FOR UPDATE;

  IF v_before IS NULL THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.transactions
  SET type = p_type,
      trx_date = p_trx_date,
      notes = NULLIF(btrim(COALESCE(p_notes, '')), ''),
      updated_at = now()
  WHERE id = p_transaction_id;

  DELETE FROM public.transaction_items
  WHERE transaction_id = p_transaction_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_qty := (v_item ->> 'qty')::integer;

    IF v_product_id IS NULL OR v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Item transaksi harus memiliki product_id valid dan QTY > 0.'
        USING ERRCODE = '22023';
    END IF;

    SELECT id, sku_lama, sku_baru, nama_produk
    INTO v_product
    FROM public.products
    WHERE id = v_product_id;

    IF v_product.id IS NULL THEN
      RAISE EXCEPTION 'Produk tidak ditemukan: %', v_product_id USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.transaction_items (
      transaction_id,
      product_id,
      sku_lama_snapshot,
      sku_baru_snapshot,
      nama_produk_snapshot,
      qty
    )
    VALUES (
      p_transaction_id,
      v_product.id,
      v_product.sku_lama,
      v_product.sku_baru,
      v_product.nama_produk,
      v_qty
    );
  END LOOP;

  SELECT jsonb_build_object(
    'transaction', to_jsonb(t),
    'items', COALESCE(
      (SELECT jsonb_agg(to_jsonb(ti) ORDER BY ti.sku_baru_snapshot, ti.id)
       FROM public.transaction_items ti
       WHERE ti.transaction_id = t.id),
      '[]'::jsonb
    )
  )
  INTO v_after
  FROM public.transactions t
  WHERE t.id = p_transaction_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (v_caller_id, 'UPDATE_TRX', 'transactions', p_transaction_id, v_before, v_after);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_transaction(uuid, text, date, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_transaction(uuid, text, date, text, jsonb) TO authenticated;

-- Admin hapus transaksi + audit log, mengembalikan attachment_key untuk dibersihkan di R2
CREATE OR REPLACE FUNCTION public.admin_delete_transaction(
  p_transaction_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_before jsonb;
  v_attachment_key text;
BEGIN
  IF v_caller_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya Admin yang diizinkan menghapus transaksi.' USING ERRCODE = '42501';
  END IF;

  SELECT
    jsonb_build_object(
      'transaction', to_jsonb(t),
      'items', COALESCE(
        (SELECT jsonb_agg(to_jsonb(ti) ORDER BY ti.sku_baru_snapshot, ti.id)
         FROM public.transaction_items ti
         WHERE ti.transaction_id = t.id),
        '[]'::jsonb
      )
    ),
    t.attachment_key
  INTO v_before, v_attachment_key
  FROM public.transactions t
  WHERE t.id = p_transaction_id
  FOR UPDATE;

  IF v_before IS NULL THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, before_data, after_data)
  VALUES (v_caller_id, 'DELETE_TRX', 'transactions', p_transaction_id, v_before, NULL);

  DELETE FROM public.transactions WHERE id = p_transaction_id;

  RETURN v_attachment_key;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_transaction(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_delete_transaction(uuid) TO authenticated;

-- ============================================================
-- 7. REALTIME PUBLICATION (idempoten)
-- ============================================================

DO $$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY['transactions', 'transaction_items', 'products']
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END;
$$;
