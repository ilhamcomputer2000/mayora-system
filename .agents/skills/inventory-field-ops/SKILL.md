---
name: inventory-field-ops
description: Pedoman wajib rekayasa kode anti-halusinasi, keamanan Supabase RLS & Cloudflare R2, serta sistem desain UI operasional anti-AI-slop untuk aplikasi input penjualan dan permintaan barang FMCG (Next.js App Router + Supabase + Cloudflare R2). Gunakan setiap kali membuat, mengubah, mengulas, atau men-debug UI, API route, schema SQL, maupun integrasi R2 pada repositori ini.
---

# Field-Ops Inventory Engineering & Design Skill

## 1. Aturan Anti-Halusinasi (Strict Grounding)
1. **Periksa sebelum menulis kode:** Sebelum mengimpor library atau menulis kode Next.js/Supabase/R2, WAJIB baca `package.json`, `tsconfig.json`, dan struktur folder repo yang ada. Jangan berasumsi versi Next.js, Tailwind (v3 vs v4), atau SDK yang terpasang.
2. **Jangan mengarang API atau prop:** Gunakan hanya API resmi yang terverifikasi di dokumentasi versi yang terinstal (`@supabase/ssr` untuk App Router auth cookies, `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` untuk Cloudflare R2). Jangan mencampur pola Pages Router (`getServerSideProps`, `pages/api`) ke dalam App Router (`app/`).
3. **Satu sumber kebenaran schema:** Setelah migrasi SQL dibuat, turunkan TypeScript types dari schema Supabase aktual (atau file `src/types/database.ts` yang 100% sinkron dengan kolom SQL). Jangan pernah menebak nama kolom.
4. **Dilarang placeholder palsu & klaim palsu:**
   - Dilarang meninggalkan komentar `// TODO: implement later`, `dummyData`, atau tombol mati.
   - Dilarang mengklaim fitur "sudah jalan / sudah diuji / tidak ada bug" sebelum benar-benar menjalankan `npx tsc --noEmit`, `npm run lint`, dan `npm run build` dan melaporkan output aktualnya.
   - Jika suatu langkah butuh kredensial asli dari user (mis. env Supabase/R2), tulis di `.env.example` dan beri tahu user secara eksplisit apa yang belum bisa diuji live.
5. **Hormati data Excel nyata:** Jangan mengganti atau menghapus baris `BUAT APK.xlsx` diam-diam. Catat setiap anomali data (duplikat SKU, `sku_lama` alfanumerik `A900010`, typo nama) dan tangani di schema/seed sesuai `PRD.md`.

## 2. Sistem Desain Anti-AI-Slop (Clean Utilitarian Field-Ops)
Aplikasi ini adalah **alat kerja lapangan & operasional gudang** yang dipakai Sales di HP (sering di luar ruangan dengan layar terang) dan Admin di desktop. Desain HARUS terasa seperti software operasional buatan tim produk senior (tajam, tenang, cepat dibaca), **bukan** template AI generik.

### Daftar Larangan Keras (Zero AI-Slop)
- **DILARANG** memakai gradasi ungu-indigo-biru neon, blob warna di latar belakang, *glow shadow*, atau efek *glassmorphism* (`backdrop-blur` berlebihan).
- **DILARANG** menaruh kartu dekoratif di dalam kartu (*nested cards*), border tebal berwarna-warni di tiap sisi, atau *rounded-3xl* di tabel data.
- **DILARANG** menaburi emoji di judul navigasi, label tombol, status badge, atau toast. Gunakan ikon garis tipis konsisten dari `lucide-react` (`strokeWidth={1.75}`).
- **DILARANG** membuat halaman login atau dashboard bergaya landing page SaaS (tanpa slogan berlebihan seperti *"Revolusikan Pengelolaan Bisnis Anda dengan AI"* atau banner ilustrasi besar yang menghabiskan layar HP).
- **DILARANG** memakai warna status palsu atau KPI buatan/hardcoded (`+12.5% dari bulan lalu` jika datanya belum ada di DB).
- **DILARANG** membiarkan tabel padat meluap ke samping tanpa struktur yang rapi di mobile; di layar `< 768px`, ubah baris produk menjadi layout daftar ringkas (*compact row*) yang fokus pada SKU, Nama Produk, dan stepper QTY.

### Standar Visual yang Wajib Dipakai
- **Arah Estetika:** *High-contrast Utilitarian Daylight UI* — bersih, padat informasi namun tetap lega dibaca di bawah sinar matahari.
- **Palet Warna (Terkendali & Fungsional):**
  - Latar aplikasi: `#F8FAFC` (Slate 50)
  - Permukaan kartu/panel/tabel: `#FFFFFF` dengan garis batas tipis `1px solid #E2E8F0` (bayangan nyaris datar, maksimal `shadow-xs`).
  - Teks utama: `#0F172A` (Slate 900); teks sekunder/meta: `#475569` (Slate 600); border input: `#CBD5E1`.
  - **Aksen Mode Penjualan:** Emerald/Teal tua `#0F766E` (hover `#115E59`, tint `#F0FDFA`, border `#99F6E4`).
  - **Aksen Mode Permintaan Barang:** Amber tua `#B45309` (hover `#92400E`, tint `#FFFBEB`, border `#FDE68A`).
  - **Aksi Destruktif (Hapus — khusus Admin):** Crimson `#BE123C`.
  - Gunakan pembeda warna tab Penjualan vs Permintaan secara tegas agar Sales **tidak pernah salah input form**.
- **Tipografi & Hirarki Angka:**
  - Font UI: `Plus Jakarta Sans` atau `Inter` (via `next/font/google`).
  - Font kode SKU & angka QTY: `JetBrains Mono` atau wajib terapkan `tabular-nums` (`font-variant-numeric: tabular-nums`) agar kolom angka rata dan sejajar rapi.
  - Label form singkat & tegas dalam Bahasa Indonesia natural (contoh: `Penjualan`, `Permintaan Barang`, `Cari kode atau nama barang`, `Simpan Laporan`, `Riwayat Saya`).
- **Ergonomi Mobile Sales:**
  - Target sentuh minimal `44px × 44px` (terutama tombol `-` dan `+` QTY serta tab pindah mode).
  - Kolom `Search` berada di bagian atas dan tetap *sticky* saat scroll daftar barang.
  - Bar konfirmasi submit berada *sticky* di bagian bawah layar HP menampilkan jumlah SKU terisi, total QTY, dan satu tombol aksi primer tegas.
  - Tampilkan *empty state*, *loading skeleton* sederhana (bukan spinner kosong di tengah layar), dan pesan error Bahasa Indonesia yang jelas serta bisa ditindaklanjuti.
  - Di halaman Riwayat Sales, jangan tampilkan tombol edit/hapus yang di-*disable* berantakan; tampilkan status `Terkirim` dan teks bantuan halus di header halaman: *"Data yang sudah dikirim terkunci. Hubungi Admin jika perlu revisi."*

## 3. Guardrail Keamanan (Non-Negotiable)
1. **RLS First:** Semua tabel (`profiles`, `products`, `transactions`, `transaction_items`, `audit_logs`) wajib `ENABLE ROW LEVEL SECURITY`. Tidak boleh ada policy `USING (true)` untuk operasi tulis (`INSERT`/`UPDATE`/`DELETE`).
2. **Enforce Read-Only untuk Sales di Database:**
   - Policy `UPDATE` dan `DELETE` pada `transactions`, `transaction_items`, dan `products` hanya diizinkan jika helper function `public.is_admin()` mengembalikan `true` (memeriksa `profiles.role = 'admin' AND profiles.is_active = true`).
   - User tidak boleh bisa memodifikasi kolom `role` maupun `is_active` pada tabel `profiles`.
3. **Secret Isolation:**
   - `SUPABASE_SERVICE_ROLE_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` **dilarang** memakai prefix `NEXT_PUBLIC_` dan **dilarang** diimpor di komponen `'use client'`.
4. **R2 Upload Hygiene:**
   - Semua upload melalui presigned PUT URL dari server setelah validasi sesi + cek ukuran (≤ 2 MB) + cek MIME (`image/jpeg`, `image/png`, `image/webp`).
   - Gunakan `crypto.randomUUID()` untuk nama object key; jangan pakai filename asli dari client.
   - Hapus file lama di R2 ketika Admin mengganti foto atau menghapus entitas terkait.
5. **Realtime Hygiene:**
   - Selalu lakukan `supabase.removeChannel(channel)` di fungsi cleanup `useEffect`.
   - Hindari *infinite refetch loop*; update state secara bersih atau lakukan `router.refresh()` / invalidate query yang ter-debounce saat menerima event Realtime.

## 4. Checklist Verifikasi Sebelum Selesai
- [ ] Type-check lulus (`npx tsc --noEmit`).
- [ ] Lint lulus (`npm run lint`).
- [ ] Production build lulus (`npm run build`).
- [ ] SQL migration & RLS policy terpisah rapi di `supabase/migrations/` dan sudah ditinjau terhadap matriks akses di `PRD.md`.
- [ ] Tidak ada *console error* / *hydration mismatch* / `NEXT_PUBLIC_` untuk secret.
