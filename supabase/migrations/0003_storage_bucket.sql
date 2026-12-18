-- 0003_storage_bucket.sql
-- Bucket privat 'media' di Supabase Storage untuk foto produk & bukti transaksi
-- Menggantikan Cloudflare R2 tanpa kartu kredit. Idempoten.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'media',
  'media',
  false,
  2097152, -- 2 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Pastikan RLS aktif pada storage.objects (biasanya sudah aktif bawaan Supabase)
-- Policy 1: Foto produk dapat dibaca oleh semua user aktif
DROP POLICY IF EXISTS media_select_products_authenticated ON storage.objects;
CREATE POLICY media_select_products_authenticated
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'media'
    AND name LIKE 'products/%'
    AND public.is_active_user()
  );

-- Policy 2: Hanya Admin yang boleh menambah/mengubah/menghapus foto produk
DROP POLICY IF EXISTS media_insert_products_admin ON storage.objects;
CREATE POLICY media_insert_products_admin
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'media'
    AND name LIKE 'products/%'
    AND public.is_admin()
  );

DROP POLICY IF EXISTS media_update_products_admin ON storage.objects;
CREATE POLICY media_update_products_admin
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'media'
    AND name LIKE 'products/%'
    AND public.is_admin()
  )
  WITH CHECK (
    bucket_id = 'media'
    AND name LIKE 'products/%'
    AND public.is_admin()
  );

DROP POLICY IF EXISTS media_delete_products_admin ON storage.objects;
CREATE POLICY media_delete_products_admin
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'media'
    AND name LIKE 'products/%'
    AND public.is_admin()
  );

-- Policy 3: Bukti transaksi hanya boleh diunggah (INSERT) oleh user aktif; tidak ada UPDATE/DELETE untuk Sales
DROP POLICY IF EXISTS media_insert_attachments_active_user ON storage.objects;
CREATE POLICY media_insert_attachments_active_user
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'media'
    AND name LIKE 'attachments/%'
    AND public.is_active_user()
  );

DROP POLICY IF EXISTS media_select_attachments_owner_or_admin ON storage.objects;
CREATE POLICY media_select_attachments_owner_or_admin
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'media'
    AND name LIKE 'attachments/%'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1
        FROM public.transactions t
        WHERE t.attachment_key = storage.objects.name
          AND t.sales_user_id = auth.uid()
          AND public.is_active_user()
      )
    )
  );

DROP POLICY IF EXISTS media_delete_attachments_admin ON storage.objects;
CREATE POLICY media_delete_attachments_admin
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'media'
    AND name LIKE 'attachments/%'
    AND public.is_admin()
  );
