# PRD — Aplikasi Input Penjualan & Permintaan Barang (Field Sales)

## 1. Ringkasan Produk
Aplikasi web *mobile-first* (PWA-ready) berbasis **Next.js App Router + Supabase (PostgreSQL, Auth, Realtime) + Cloudflare R2** untuk menggantikan pencatatan manual `BUAT APK.xlsx`. Aplikasi memfasilitasi dua formulir utama—**Input Penjualan** dan **Input Permintaan Barang**—dilengkapi pencarian cepat berdasarkan SKU/nama barang, lampiran foto bukti/produk di Cloudflare R2, dan pembatasan hak akses ketat antara **User (Sales)** dan **Admin**.

## 2. Role & Matriks Hak Akses (Enforced di Supabase RLS)
Keamanan **tidak boleh** hanya menyembunyikan tombol di frontend; seluruh aturan wajib ditegakkan oleh PostgreSQL **Row Level Security (RLS)** dan validasi *server-side*.

| Fitur / Aksi | User (Sales) | Admin |
| :--- | :---: | :---: |
| Login / Logout (Supabase Auth) | Ya | Ya |
| Lihat & Cari Katalog Produk (`products`) | Ya (aktif saja) | Ya (semua) |
| Tambah / Edit / Nonaktifkan Produk & SKU | Tidak | Ya |
| Upload Foto Produk / Bukti ke Cloudflare R2 | Tidak (bukti transaksi opsional jika diizinkan saat *create*) | Ya |
| Buat Transaksi Baru (`penjualan` / `permintaan_barang`) | Ya (hanya atas `auth.uid()` sendiri) | Ya |
| Lihat Riwayat Transaksi | Hanya milik sendiri (opsional: sembunyikan/read-only) | Semua Sales (Realtime) |
| **Edit Transaksi yang Sudah Dikirim** | **Tidak (Diblokir RLS)** | **Ya** |
| **Hapus Transaksi** | **Tidak (Diblokir RLS)** | **Ya** |
| Kelola Akun User (Buat / Nonaktifkan Sales) | Tidak | Ya |
| Export Laporan Excel (`.xlsx`) / CSV | Tidak | Ya |

> Catatan implementasi: Untuk bukti transaksi (jika Sales diminta melampirkan foto struk/display saat *input*), izinkan Sales melakukan *insert* objek baru via *presigned PUT URL* sekali pakai dengan batas ukuran (mis. max 2 MB, hanya `image/jpeg`, `image/png`, `image/webp`), namun **tidak ada izin hapus/timpa file R2** bagi Sales.

## 3. Tujuan & Alur Pengguna Utama

### A. Alur User (Sales) — *Mobile-First*
1. Login dengan akun yang dibuatkan oleh Admin (tidak ada *public self-signup* terbuka agar data aman).
2. Memilih mode tab: **Input Penjualan** atau **Input Permintaan Barang** (warna indikator berbeda jelas agar tidak salah input).
3. Header form otomatis mengisi:
   - `NAMA SALES` (diambil otomatis dari profil login, *read-only* bagi Sales agar tidak salah nama/impersonasi; Admin dapat memilih Sales mana pun).
   - `TANGGAL` (default hari ini WIB `Asia/Jakarta`).
   - Kolom **Search Instan** (mencari ke `sku_lama`, `sku_baru`, maupun `nama_produk` secara *case-insensitive*, toleran spasi berlebih).
4. Memilih/memasukkan `QTY` pada satu atau banyak produk dalam satu pengiriman (hanya baris dengan `QTY > 0` yang disimpan ke database; tampilkan bar ringkasan *sticky* di bawah: *"X SKU dipilih · Total Y QTY"*).
5. Opsional: melampirkan foto bukti (otomatis dikompres ke WebP di browser sebelum diunggah ke Cloudflare R2).
6. Submit -> muncul notifikasi sukses -> form di-reset -> data masuk ke database secara *atomic* (header + detail item) dan **langsung muncul Realtime di dashboard Admin tanpa refresh**.
7. Di halaman "Riwayat Saya", Sales hanya bisa **melihat** daftar transaksi terkirim (tanpa tombol Edit atau Hapus, dengan label kecil: *"Perlu revisi? Hubungi Admin"*).

### B. Alur Admin — *Desktop & Tablet Optimized*
1. **Dashboard Realtime:** Indikator koneksi *Live*, kartu KPI ringkas hari ini (Total Laporan Penjualan, Total Permintaan Barang, Total Unit QTY, Sales Aktif Hari Ini), dan tabel transaksi yang otomatis ter-update via Supabase Realtime (`postgres_changes`).
2. **Filter & Pencarian:** Filter berdasarkan jenis (`penjualan` / `permintaan_barang`), rentang tanggal, nama Sales, dan pencarian SKU/nama produk.
3. **Edit & Hapus Transaksi:** Edit qty/tanggal/catatan atau hapus transaksi dengan modal konfirmasi yang jelas; setiap perubahan dicatat ke `audit_logs`.
4. **Master Produk & Foto:** CRUD katalog produk (`sku_lama`, `sku_baru`, `nama_produk`, `kategori`, `satuan`, `is_active`, `image_key`). Upload/ganti/hapus foto produk langsung ke Cloudflare R2. Termasuk fitur **deduplikasi & rapikan** 5 SKU ganda dari data Excel awal.
5. **Manajemen User Sales:** Admin membuat akun Sales baru, mengubah status aktif/nonaktif, dan mereset password (menggunakan Supabase Admin API di server route khusus Admin, **jangan** pernah mengekspos `SUPABASE_SERVICE_ROLE_KEY` ke client).
6. **Export Laporan:** Export `.xlsx` (terpisah sheet `Penjualan` dan `Permintaan Barang`) sesuai filter aktif.

## 4. Rancangan Skema Database (Supabase PostgreSQL)

1. **`profiles`** (relasi 1:1 ke `auth.users`)
   - `id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
   - `full_name text NOT NULL`
   - `role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))`
   - `is_active boolean NOT NULL DEFAULT true`
   - `created_at timestamptz DEFAULT now()`
   *(Pastikan user tidak bisa meng-UPDATE kolom `role` atau `is_active` miliknya sendiri!)*

2. **`products`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `sku_lama text NULL` *(harus TEXT karena ada kode alfanumerik seperti `A900010`)*
   - `sku_baru text NOT NULL` *(JANGAN diberi constraint UNIQUE keras saat initial import karena ada 5 SKU ganda di `BUAT APK.xlsx`; tambahkan index biasa untuk pencarian cepat)*
   - `nama_produk text NOT NULL`
   - `kategori text NULL`
   - `satuan_default text NULL`
   - `image_key text NULL` *(object key di Cloudflare R2, mis. `products/<uuid>.webp`)*
   - `image_url text NULL` *(URL publik / CDN R2 jika public bucket, atau digenerate presigned GET)*
   - `is_active boolean NOT NULL DEFAULT true`
   - `source_row_note text NULL` *(catatan review jika ditemukan duplikat saat migrasi Excel)*
   - `created_at timestamptz DEFAULT now()`
   - `updated_at timestamptz DEFAULT now()`

3. **`transactions`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `type text NOT NULL CHECK (type IN ('penjualan', 'permintaan_barang'))`
   - `sales_user_id uuid NOT NULL REFERENCES profiles(id)`
   - `sales_name_snapshot text NOT NULL`
   - `trx_date date NOT NULL`
   - `notes text NULL`
   - `attachment_key text NULL` *(opsional, object key bukti di Cloudflare R2)*
   - `created_at timestamptz DEFAULT now()`
   - `updated_at timestamptz DEFAULT now()`

4. **`transaction_items`**
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `transaction_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE`
   - `product_id uuid NOT NULL REFERENCES products(id)`
   - `sku_lama_snapshot text NULL`
   - `sku_baru_snapshot text NOT NULL`
   - `nama_produk_snapshot text NOT NULL`
   - `qty integer NOT NULL CHECK (qty > 0)`

5. **`audit_logs`** (dibuat khusus Admin edit/hapus & CRUD produk)
   - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
   - `actor_id uuid REFERENCES profiles(id)`
   - `action text NOT NULL` (`'UPDATE_TRX'`, `'DELETE_TRX'`, `'CREATE_PRODUCT'`, dll.)
   - `entity_type text NOT NULL`
   - `entity_id uuid NOT NULL`
   - `before_data jsonb NULL`
   - `after_data jsonb NULL`
   - `created_at timestamptz DEFAULT now()`

6. **Database Function Atomik (`submit_transaction` RPC)**
   - Menyimpan header ke `transactions` + semua baris ke `transaction_items` dalam satu PostgreSQL transaction (menolak jika `items` kosong atau `qty <= 0` atau user nonaktif), sehingga tidak ada header yatim tanpa item.

7. **Realtime Publication**
   - Aktifkan tabel `transactions`, `transaction_items`, dan `products` pada publication `supabase_realtime`.

## 5. Integrasi Penyimpanan Gambar (Cloudflare R2)
- Gunakan `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` dengan endpoint `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`.
- **Variabel `.env.local` (semua server-only, tanpa prefix `NEXT_PUBLIC_` untuk secret):**
  - `R2_ACCOUNT_ID`
  - `R2_ACCESS_KEY_ID`
  - `R2_SECRET_ACCESS_KEY`
  - `R2_BUCKET_NAME`
  - `R2_PUBLIC_BASE_URL` (custom domain R2 atau `r2.dev` jika bucket publik; jika privat, gunakan presigned GET URL berdurasi pendek)
- **Keamanan Upload:**
  - Client meminta URL upload ke `POST /api/uploads/presign` (wajib memverifikasi sesi Supabase + role + whitelist `contentType` + `maxSize <= 2MB`).
  - Server menghasilkan object key acak (mis. `products/<uuid>.webp` atau `attachments/YYYY-MM/<uuid>.webp`) — **jangan pernah memakai filename asli mentah dari user**.
  - Saat Admin mengganti/menghapus foto atau menghapus transaksi yang memiliki `attachment_key`, panggil `DeleteObjectCommand` di server untuk mencegah *orphan file* di R2.

## 6. Strategi Migrasi Data Awal (`BUAT APK.xlsx`)
- Buat skrip seed (`scripts/seed-products.ts` atau `supabase/seed.sql`) yang mengimpor isi `Sheet1` dari kolom `B13:D83` (71 baris).
- Pertahankan ke-2 baris yang memiliki `SKU LAMA` (`315517 -> 410881` dan `A900010 -> 411273`).
- Tandai 5 pasangan kode `SKU BARU` ganda (`410954`, `410955`, `410824`, `411076`, `370193`) di kolom `source_row_note = 'DUPLICATE_IN_SOURCE_EXCEL'` agar Admin dapat mengonfirmasi/menggabungkannya dari panel Master Produk tanpa menghilangkan data.
- *(Catatan: 2 baris duplikat persis `410954` & `410955` sebaiknya tetap di-review Admin; default dapat ditandai `is_active = false` pada duplikat kedua agar tidak membingungkan Sales saat input.)*

## 7. Non-Functional Requirements & Keamanan
- **Mobile-first** (nyaman di layar 360px–430px, touch target minimal `44×44px`).
- **Offline/slow-network resilience:** tampilkan *loading state*, tombol submit di-*disable* saat proses kirim untuk mencegah *double submit* (`idempotency`), dan pertahankan input lokal jika koneksi putus sesaat.
- **Timezone konsisten:** `Asia/Jakarta` (WIB).
- **Zero exposed secrets:** `SUPABASE_SERVICE_ROLE_KEY` dan seluruh kredensial R2 hanya berada di server.

## 8. Kriteria Selesai (Acceptance Criteria)
- [ ] Akun `user` (Sales) yang mencoba `UPDATE` atau `DELETE` langsung ke Supabase API (`transactions` / `transaction_items` / `products`) mendapat penolakan RLS (`0 rows affected` / error `42501`).
- [ ] Akun `user` dapat membuat transaksi `penjualan` dan `permintaan_barang` multi-item sekaligus dan melihatnya muncul seketika di browser Admin lain tanpa refresh halaman.
- [ ] Pencarian `410881`, `315517` (SKU lama), `A900010`, maupun `"torabika"` / `"gg biru"` menampilkan hasil produk secara instan (<150ms).
- [ ] Upload gambar tersimpan di bucket Cloudflare R2 (bukan Supabase Storage) dan tampil kembali setelah reload halaman.
- [ ] Admin dapat edit & hapus transaksi, serta perubahan tercatat di `audit_logs`.
- [ ] `npm run build` dan `npx tsc --noEmit` lulus tanpa error.
