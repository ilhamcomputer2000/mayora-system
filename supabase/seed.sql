-- seed.sql
-- Data acuan awal 71 baris produk dari BUAT APK.xlsx (Sheet1 B13:D83)
-- 66 sku_baru unik + 5 kode ganda (410824, 411076, 370193, 410954, 410955)
-- 2 baris sku_lama dipertahankan: 315517 -> 410881 dan A900010 -> 411273
-- Duplikat persis kedua (410954 & 410955) ditandai is_active = false sesuai PRD.md
-- Idempoten: hanya mengimpor bila tabel public.products masih kosong.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.products LIMIT 1) THEN
    RAISE NOTICE 'Tabel public.products sudah berisi data; seed dilewati.';
    RETURN;
  END IF;

  INSERT INTO public.products (sku_lama, sku_baru, nama_produk, kategori, satuan_default, is_active, source_row_note)
  VALUES
    (NULL, '410582', 'ENERGEN VANILA + MALKIST 16RCG', 'Energen', '16RCG', true, NULL),
    (NULL, '410583', 'ENERGEN VANILA  + BEMBENG 16RCG', 'Energen', '16RCG', true, NULL),
    (NULL, '410695', 'ENERGEN COKELAT 16RCG', 'Energen', '16RCG', true, NULL),
    (NULL, '410696', 'ENERGEN VANILA 16RCG', 'Energen', '16RCG', true, NULL),
    (NULL, '411091', 'ENERGEN COKLAT  POUCH', 'Energen', 'POUCH', true, NULL),
    (NULL, '411092', 'ENERGEN VANILA  POUCH', 'Energen', 'POUCH', true, NULL),
    (NULL, '410697', 'ENERGEN KACANG HIJAU 16RCG', 'Energen', '16RCG', true, NULL),
    (NULL, '410291', 'ENERGEN JAHE 16RCG', 'Energen', '16RCG', true, NULL),
    (NULL, '410332', 'ENERGEN KURMA 16RCG', 'Energen', '16RCG', true, NULL),
    (NULL, '410868', 'TEH SUSU JASMINE 12RCG', 'Minuman & Kopi', '12RCG', true, NULL),
    (NULL, '411061', 'CHAMPION  12RCG', 'Minuman & Kopi', '12RCG', true, NULL),
    (NULL, '410846', 'KOPI TURKISH 12RCG', 'Minuman & Kopi', '12RCG', true, NULL),
    (NULL, '410737', 'DRINK BENG BENG 12RCG', 'Minuman & Kopi', '12RCG', true, NULL),
    (NULL, '315200', 'TORABIKA BUBUK 20RCG', 'Torabika & Toracafe', '20RCG', true, NULL),
    (NULL, '410224', 'TORABIKA DUO 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '410768', 'TORABIKA CREAMY LATTE 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    ('315517', '410881', 'TORABIKA CAPPUCINO', 'Torabika & Toracafe', NULL, true, NULL),
    (NULL, '411126', 'TORABIKA CAPPUCINO (isi 15 pcs) 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '410588', 'TORACAFE CHOCO LATTE 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '410590', 'TORACAFE CAPPUCCINO 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '315784', 'TORACAFE CARAMEL LATTE 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '410589', 'TORACAFE MILKY LATTE 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '410902', 'TORASUSU 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '410385', 'TORACAFE KOPI JELLY MILKY LATTE', 'Torabika & Toracafe', NULL, true, NULL),
    (NULL, '410386', 'TORACAFE KOPI JELLY CAPPUCCINO', 'Torabika & Toracafe', NULL, true, NULL),
    (NULL, '315486', 'TORA MOKA 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '315580', 'TORABIKA JAHE SUSU INSTANT 12RCG', 'Torabika & Toracafe', '12RCG', true, NULL),
    (NULL, '410514', 'MIEGELAS AYAM BAWANG (ISI 15 PCS)', 'Mie & Bubur', '15PCS', true, NULL),
    (NULL, '410820', 'MIEGELAS AYAM BAWANG 18RCG', 'Mie & Bubur', '18RCG', true, NULL),
    (NULL, '410821', 'MIEGELAS SOTO AYAM 18RCG', 'Mie & Bubur', '18RCG', true, NULL),
    (NULL, '410822', 'MIEGELAS KARI PRM 18RCG', 'Mie & Bubur', '18RCG', true, NULL),
    (NULL, '410823', 'MIEGELAS SOP BUNTUT 18RCG', 'Mie & Bubur', '18RCG', true, NULL),
    (NULL, '410824', 'MIEGELAS SOSIS BBQ 18RCG', 'Mie & Bubur', '18RCG', true, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '410825', 'MIEGELAS BASO SAPI 18RCG', 'Mie & Bubur', '18RCG', true, NULL),
    (NULL, '410824', 'MIEGELAS SOSIS BBQ', 'Mie & Bubur', NULL, true, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '410826', 'MIEGELAS MERCON 18RCG', 'Mie & Bubur', '18RCG', true, NULL),
    (NULL, '410106', 'SUPER BUBUR AYAM SINGLE 8RCG (RCG)', 'Mie & Bubur', '8RCG', true, NULL),
    (NULL, '410107', 'SUPER BUBUR ABON SAPI 8RCG  (RCG)', 'Mie & Bubur', '8RCG', true, NULL),
    (NULL, '410108', 'SUPER BUBUR KARI  8RCG (RCG)', 'Mie & Bubur', '8RCG', true, NULL),
    (NULL, '410109', 'SUPER BUBUR SOTO 8RCG  (RCG)', 'Mie & Bubur', '8RCG', true, NULL),
    (NULL, '316857', 'BURYAM NEW 12RCG', 'Mie & Bubur', '12RCG', true, NULL),
    (NULL, '410835', 'WOW AGLIO OLIO RENCENG (10 RCG) = (6PCS)', 'Snack & Pasta', '10RCG', true, NULL),
    (NULL, '410954', 'BORI-BORI CHIZU 24RCG x 10 SCH', 'Snack & Pasta', '24RCG', true, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '410955', 'BORI-BORI SEAWEED 24RCG x 10 SCH', 'Snack & Pasta', '24RCG', true, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '411240', 'WOW SPAGETI GORENG GB (5BOX)', 'Snack & Pasta', '5BOX', true, NULL),
    (NULL, '411237', 'WOW CARBONARA BUNDLING (5BOX)', 'Snack & Pasta', '5BOX', true, NULL),
    (NULL, '411076', 'WOW BOLOGNESE BUNDLING (5BOX)', 'Snack & Pasta', '5BOX', true, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '411076', 'WOW BOLOGNESE BUNDLING (BOX)', 'Snack & Pasta', 'BOX', true, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '411077', 'WOW AGLIO OLIO BUNDLING  (5BOX )', 'Snack & Pasta', '5BOX', true, NULL),
    (NULL, '351951', 'TUJUH KURMA KIDS 40PCx125ml', 'Tujuh Kurma', '40PC', true, NULL),
    (NULL, '351806', 'TUJUH KURMA 12 CALENG', 'Tujuh Kurma', '12KLG', true, NULL),
    (NULL, '370191', 'KILAU 630ml  12PCH', 'Kebersihan Rumah', '12PCH', true, NULL),
    (NULL, '370077', 'GG POUCH 1.500 ML', 'Kebersihan Rumah', 'POUCH', true, NULL),
    (NULL, '370092', 'GG TWINPACK MB (BIRU) PIRING  / MANGKOK', 'Kebersihan Rumah', 'TWINPACK', true, NULL),
    (NULL, '370193', 'GG TWINPACK SR (PINK)  PIRING  / MANGKOK', 'Kebersihan Rumah', 'TWINPACK', true, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '370094', 'GG TWINPACK PG (HIJAU) PIRING  / MANGKOK', 'Kebersihan Rumah', 'TWINPACK', true, NULL),
    (NULL, '370095', 'GG TWINPACK ABK (ABU-ABU)  PIRING  / MANGKOK', 'Kebersihan Rumah', 'TWINPACK', true, NULL),
    (NULL, '370193', 'GG TWINPACK SR (PINK)  PIRING / MANGKOK (10 RCG)', 'Kebersihan Rumah', '10RCG', true, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '370196', 'GG TWINPACK LB (UNGU)   PIRING / MANGKOK (10 RCG)', 'Kebersihan Rumah', '10RCG', true, NULL),
    (NULL, '370197', 'GG TWINPACK CB (MERAH)   PIRING / MANGKOK (10 RCG)', 'Kebersihan Rumah', '10RCG', true, NULL),
    (NULL, '370150', 'GG MB (BIRU)  NON HADIAH   (10 RCG)', 'Kebersihan Rumah', '10RCG', true, NULL),
    (NULL, '370110', 'GG SR (PINK)    NON HADIAH', 'Kebersihan Rumah', NULL, true, NULL),
    (NULL, '370152', 'GG PG (HIJAU) NON HADIAH   (10 RCG)', 'Kebersihan Rumah', '10RCG', true, NULL),
    (NULL, '370153', 'GG ABK (ABU-ABU) NON HADIAH   (10 RCG)', 'Kebersihan Rumah', '10RCG', true, NULL),
    (NULL, '370118', 'KILAU NIPIS 24PCH + GELAS', 'Kebersihan Rumah', '24PCH', true, NULL),
    (NULL, '370182', 'KILAU PUCH 85ML 2+1   (8 BDX)', 'Kebersihan Rumah', '8BDX', true, NULL),
    (NULL, '370187', 'KILAU 1500 ML', 'Kebersihan Rumah', NULL, true, NULL),
    (NULL, '410954', 'BORI-BORI CHIZU 24RCG x 10 SCH', 'Snack & Pasta', '24RCG', false, 'DUPLICATE_IN_SOURCE_EXCEL'),
    (NULL, '410955', 'BORI-BORI SEAWEED 24RCG x 10 SCH', 'Snack & Pasta', '24RCG', false, 'DUPLICATE_IN_SOURCE_EXCEL'),
    ('A900010', '411273', 'PAKET MAMAH 1', 'Paket Promo', NULL, true, NULL),
    (NULL, '411274', 'PAKET MAMAH 2', 'Paket Promo', NULL, true, NULL);
END;
$$;
