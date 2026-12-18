-- 0002_profiles_updated_at.sql
-- Menambahkan kolom updated_at pada tabel public.profiles + trigger otomatis
-- Idempoten: aman dijalankan ulang di Supabase SQL Editor.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NULL;

-- Backfill akun lama agar updated_at awal mengikuti created_at
UPDATE public.profiles
SET updated_at = created_at
WHERE updated_at IS NULL;

ALTER TABLE public.profiles
  ALTER COLUMN updated_at SET DEFAULT now(),
  ALTER COLUMN updated_at SET NOT NULL;

-- Pakai ulang fungsi trigger public.set_updated_at() dari 0001_init.sql
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
