-- 0005_products_price_stock.sql
-- Menambahkan kolom harga (Rp) dan stok pada tabel public.products
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS harga numeric(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stok integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_harga_non_negative'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_harga_non_negative CHECK (harga >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_stok_non_negative'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_stok_non_negative CHECK (stok >= 0);
  END IF;
END;
$$;
