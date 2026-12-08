# HijauLoka: Observatorium Spasial & Evaluasi Kualitas RTH Kota Pekanbaru

Aplikasi WebGIS berbasis **Vite**, **OpenLayers**, dan **Supabase (PostgreSQL + PostGIS + Realtime)** untuk memetakan klasifikasi kualitas Ruang Terbuka Hijau (**Baik, Sedang, Buruk**) serta jangkauan layanan spasial (*Buffer & Blank Spot*) pada 12 kecamatan dan 58 kelurahan di Kota Pekanbaru.

## Fitur Utama
- **Diorama Topografi 3D Kota Pekanbaru**: Ekstrusi poligon asli 12 kecamatan beserta 5 taman, 6 koridor pedestrian, dan 38 miniatur pohon kanopi 3D, dilengkapi kontrol zoom, putar/jeda, dan pemilihan via papan ketik.
- **Peta WebGIS Dua Mode Tematik**:
  1. *Klasifikasi Kualitas RTH (Baik / Sedang / Buruk)*
  2. *Jangkauan Buffer & Blank Spot (Hasil Olah Spasial ArcMap)*
- **Legenda Peta Lipat (Minimizable)**: Dapat dikecilkan dan dibuka kembali serta menyesuaikan simbol mode aktif.
- **Panel Sintesis Kecamatan**: Menampilkan jumlah titik pohon/fasilitas, area taman, koridor pedestrian, rating skala 5.0 beserta rincian indeks 0-100, deskripsi kondisi spasial, kesimpulan akhir wilayah, serta daftar objek klik-langsung.
- **Integrasi Supabase PostGIS Hybrid + Input Titik dari Peta**:
  - Membaca dan menyimpan titik survei baru secara langsung ke Supabase PostGIS dengan *Realtime update* lintas perangkat.
  - Dilengkapi **cadangan otomatis (*fallback*) ke GeoJSON lokal** apabila `.env` belum diisi atau jaringan terputus saat presentasi.
- **Matriks Perbandingan 12 Kecamatan & Tema Terang/Gelap**: Pencarian, filter kelas, pengurutan multi-kriteria, dan rasio kontras WCAG AA di kedua mode warna.

## Menjalankan Proyek Secara Lokal

1. Pasang dependensi:
   ```bash
   npm install
   ```
2. Jalankan server pengembangan (langsung berjalan dalam Mode Lokal GeoJSON):
   ```bash
   npm start
   ```
3. Bangun paket produksi:
   ```bash
   npm run build
   ```

## Mengaktifkan Mode Supabase Live (PostGIS + Realtime)

1. Buat proyek baru (atau buka proyek yang sudah ada) di [Supabase Dashboard](https://supabase.com/dashboard).
2. Buka menu **SQL Editor**, salin dan jalankan seluruh isi berkas `supabase/schema.sql` (mengaktifkan PostGIS, membuat tabel spasial + trigger geometri, indeks GIST, kebijakan RLS, dan publikasi Realtime).
3. Di **SQL Editor**, salin dan jalankan seluruh isi berkas `supabase/seed.sql` (mengisi 38 titik pohon/fasilitas, 5 taman, dan 6 koridor pedestrian secara idempoten).
4. Salin `.env.example` menjadi `.env`, lalu isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` dari menu **Project Settings > API Keys** (jangan pernah menaruh `service_role` atau *secret key* di `.env` frontend).
5. Mulai ulang `npm start`. Indikator di panel peta akan otomatis berubah menjadi **Supabase PostGIS Live**.
