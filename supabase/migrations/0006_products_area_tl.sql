-- 0006_products_area_tl.sql
-- Menambahkan kolom area_cover dan nama_tl pada tabel public.products
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS area_cover text NULL,
  ADD COLUMN IF NOT EXISTS nama_tl text NULL;

CREATE INDEX IF NOT EXISTS idx_products_area_cover_lower
  ON public.products (lower(area_cover))
  WHERE area_cover IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_nama_tl_lower
  ON public.products (lower(nama_tl))
  WHERE nama_tl IS NOT NULL;
