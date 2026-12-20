-- 0007_enforce_stock_on_sales.sql
-- Pengamanan sisi database:
--   1. Tolak transaksi 'penjualan' di RPC submit_transaction jika stok produk <= 0
--      atau QTY melebihi stok tersedia (wajib lewat Permintaan Barang agar diupdate Admin).
--   2. Tambah indeks audit_logs untuk pencarian cepat status FULFILL_REQUEST.
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

CREATE INDEX IF NOT EXISTS idx_audit_logs_fulfill_request
  ON public.audit_logs (action, entity_type, entity_id, created_at DESC)
  WHERE action = 'FULFILL_REQUEST';

CREATE OR REPLACE FUNCTION public.submit_transaction(
  p_type text,
  p_trx_date date,
  p_notes text,
  p_attachment_key text,
  p_items jsonb,
  p_sales_user_id uuid DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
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
  v_existing_trx_id uuid;
  v_trx_id uuid;
  v_item jsonb;
  v_product_id uuid;
  v_qty integer;
  v_product record;
  v_inserted_count integer := 0;
  v_seen_products uuid[] := ARRAY[]::uuid[];
  v_today_wib date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_clean_key text := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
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

  v_is_admin := public.is_admin();

  IF NOT v_is_admin AND (p_trx_date < (v_today_wib - 7) OR p_trx_date > (v_today_wib + 1)) THEN
    RAISE EXCEPTION 'Tanggal transaksi untuk Sales hanya diizinkan antara % dan %.',
      (v_today_wib - 7), (v_today_wib + 1)
      USING ERRCODE = '22023';
  END IF;

  IF v_clean_key IS NOT NULL AND v_clean_key !~ '^[A-Za-z0-9_-]{8,128}$' THEN
    RAISE EXCEPTION 'Format idempotency_key tidak valid.' USING ERRCODE = '22023';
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

  IF jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'Maksimal 200 item produk per transaksi.' USING ERRCODE = '22023';
  END IF;

  IF p_sales_user_id IS NOT NULL AND p_sales_user_id <> v_caller_id THEN
    IF NOT v_is_admin THEN
      RAISE EXCEPTION 'User tidak diizinkan mengirim transaksi atas nama Sales lain.'
        USING ERRCODE = '42501';
    END IF;
    v_sales_id := p_sales_user_id;
  ELSE
    v_sales_id := v_caller_id;
  END IF;

  IF v_clean_key IS NOT NULL THEN
    SELECT id INTO v_existing_trx_id
    FROM public.transactions
    WHERE sales_user_id = v_sales_id
      AND idempotency_key = v_clean_key
    LIMIT 1;

    IF v_existing_trx_id IS NOT NULL THEN
      RETURN v_existing_trx_id;
    END IF;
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
    attachment_key,
    idempotency_key
  )
  VALUES (
    p_type,
    v_sales_id,
    v_sales_name,
    p_trx_date,
    NULLIF(btrim(COALESCE(p_notes, '')), ''),
    p_attachment_key,
    v_clean_key
  )
  ON CONFLICT (sales_user_id, idempotency_key) WHERE idempotency_key IS NOT NULL
  DO NOTHING
  RETURNING id INTO v_trx_id;

  IF v_trx_id IS NULL AND v_clean_key IS NOT NULL THEN
    SELECT id INTO v_existing_trx_id
    FROM public.transactions
    WHERE sales_user_id = v_sales_id
      AND idempotency_key = v_clean_key
    LIMIT 1;
    IF v_existing_trx_id IS NOT NULL THEN
      RETURN v_existing_trx_id;
    END IF;
  END IF;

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

    IF v_product_id IS NULL OR v_qty IS NULL OR v_qty <= 0 OR v_qty > 1000000 THEN
      RAISE EXCEPTION 'Setiap item harus memiliki product_id valid dan QTY antara 1 s.d. 1.000.000.'
        USING ERRCODE = '22023';
    END IF;

    IF v_product_id = ANY(v_seen_products) THEN
      RAISE EXCEPTION 'Produk duplikat terdeteksi dalam satu transaksi.' USING ERRCODE = '22023';
    END IF;
    v_seen_products := array_append(v_seen_products, v_product_id);

    SELECT id, sku_lama, sku_baru, nama_produk, stok, is_active
    INTO v_product
    FROM public.products
    WHERE id = v_product_id;

    IF v_product.id IS NULL THEN
      RAISE EXCEPTION 'Produk tidak ditemukan: %', v_product_id USING ERRCODE = '22023';
    END IF;

    IF NOT v_product.is_active AND NOT v_is_admin THEN
      RAISE EXCEPTION 'Produk sudah tidak aktif: %', v_product.nama_produk USING ERRCODE = '22023';
    END IF;

    -- Validasi stok wajib untuk transaksi Penjualan
    IF p_type = 'penjualan' THEN
      IF COALESCE(v_product.stok, 0) <= 0 THEN
        RAISE EXCEPTION 'Stok "%" sedang 0. Ajukan melalui halaman Permintaan Barang terlebih dahulu agar diupdate Admin.',
          v_product.nama_produk
          USING ERRCODE = '22023';
      END IF;

      IF v_qty > v_product.stok THEN
        RAISE EXCEPTION 'QTY "%" (%) melebihi stok tersedia (%). Gunakan Permintaan Barang untuk update stok.',
          v_product.nama_produk, v_qty, v_product.stok
          USING ERRCODE = '22023';
      END IF;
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

REVOKE ALL ON FUNCTION public.submit_transaction(text, date, text, text, jsonb, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_transaction(text, date, text, text, jsonb, uuid, text) TO authenticated;
