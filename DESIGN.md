# DESIGN.md: HijauLoka

## Identitas Produk
- **Nama Aplikasi**: HijauLoka
- **Subjudul**: Observatorium Spasial & Evaluasi Kualitas Ruang Terbuka Hijau Kota Pekanbaru
- **Konteks Akademis**: Proyek Sistem Informasi Geografis (SIG), Kelas 3 TI A, Teknik Informatika, Politeknik Caltex Riau (TA 2025/2026)
- **Karakter & Mood**: Editorial Cartographic Observatory. Menggabungkan ketelitian lembar peta topografi cetak (kertas arsip hangat, garis kontur halus, koordinat geografis nyata) dengan keteduhan botani kanopi tropis Sumatera. Terasa dirancang khusus untuk kajian spasial Kota Pekanbaru, bukan template dashboard SaaS generik.

## Dials (Liveliness Toolkit)
`Dial: ENERGY 2 / RHYTHM 3 / MOTION 2`

- **ENERGY 2 (Balanced Editorial)**: Tegas melalui kontras tipografi serif editorial pada judul utama dengan angka tabular yang presisi, namun tetap tenang saat pengguna membaca peta berjam-jam.
- **RHYTHM 3 (Varied & Asymmetric)**: Setiap tampilan memiliki komposisi berbeda sesuai fungsinya:
  1. *Ikhtisar & Diorama 3D*: Tata letak asimetris dua kolom tidak seimbang (narasi riset & indikator kota di kiri, panggung diorama ekstrusi 3D interaktif 12 kecamatan di kanan), diikuti pita temuan kritis lintas kecamatan (tanpa kartu fitur seragam).
  2. *Peta WebGIS Interaktif*: Kanvas peta penuh satu layar dengan bilah alat mengambang di kiri, kotak legenda lipat (*minimizable*) di kiri bawah, dan laci inspektur kecamatan (*district synthesis drawer*) di kanan.
  3. *Matriks 12 Kecamatan & Metodologi*: Tabel perbandingan terurut dengan bar komposisi tertanam, berdampingan dengan blok rumus skoring transparan dan kolofon tim peneliti.
- **MOTION 2 (Purposeful Spatial Transitions)**: Gerak hanya hadir untuk membantu orientasi spasial: rotasi orbit & animasi tinggi ekstrusi saat metrik 3D diganti, transisi `view.fit` kamera OpenLayers menuju kecamatan terpilih, serta lipatan halus pada legenda dan panel inspektur. Seluruh animasi menghormati `prefers-reduced-motion: reduce` dan rotasi otomatis 3D tidak berjalan terus-menerus tanpa kendali jeda pengguna.

## Sistem Warna (2 Warna Inti + 1 Aksen + Netral Arsip)
Seluruh pasangan teks dan latar wajib melampaui standar kontras WCAG AA (minimal 4.5:1 untuk teks normal, 3:1 untuk teks besar).

### Mode Terang (Default: Lembar Peta Arsip)
- **Netral Permukaan**: `#F4F1EA` (kertas peta utama), `#FCFBF7` (panel/laci terangkat), `#E6E0D3` (garis batas peta & tabel)
- **Tinta Teks**: `#14231A` (tinta hutan pekat, rasio kontras > 12:1 di atas `#F4F1EA`), `#3F5246` (teks sekunder lumut tua, kontras > 6.5:1)
- **Warna Inti 1 (Hijau Kanopi)**: `#1B6B43` (identitas utama, kelas kualitas *Baik*, zona *Terjangkau RTH*)
- **Warna Inti 2 (Kuning Oker Tropis)**: `#946200` untuk teks/garis & `#D99B26` untuk isian peta (kelas kualitas *Sedang*)
- **Warna Aksen (Terakota Lahan Kritis)**: `#B53D22` (penanda *Buruk*, area *Blank Spot*, dan sorotan prioritas interaktif)

### Mode Gelap (Observatorium Malam)
- **Netral Permukaan**: `#0E1713` (latar utama gambut malam), `#16241D` (panel terangkat), `#283D32` (garis batas)
- **Tinta Teks**: `#EDF2EE` (tinta terang utama, kontras > 13:1), `#A8BCB0` (teks sekunder, kontras > 6.2:1)
- **Warna Inti 1 (Hijau Daun Pendar)**: `#4CC38A`
- **Warna Inti 2 (Oker Hangat)**: `#F0B44C`
- **Warna Aksen (Terakota Hangat)**: `#F07D5E`

## Tipografi
- **Judul & Identitas Editorial**: `'Georgia', 'Cambria', 'Times New Roman', serif` untuk kepala judul utama dan nama kecamatan pada laci sintesis, memberi karakter publikasi atlas akademis tanpa bergantung pada skrip font pihak ketiga yang memblokir render.
- **Antarmuka & Narasi**: `'Segoe UI', system-ui, -apple-system, sans-serif` untuk keterbacaan kontrol peta, label filter, dan deskripsi analisis pada ukuran kecil.
- **Koordinat & Metrik Spasial**: `font-variant-numeric: tabular-nums` dan `'Consolas', 'ui-monospace', monospace` khusus untuk nilai lintang-bujur (`0.5071 LU, 101.4478 BT`), luas hektare, dan skor terhitung agar sejajar vertikal di tabel.

## Motif Identitas (Identity Motif)
- **Garis Kontur & Penanda Koordinat Garis Lintang-Bujur**: Sudut panggung 3D dan header ringkasan menggunakan tanda silang koordinat kartografi tipis (`+`) serta pembacaan bujur-lintang Kota Pekanbaru (`101.37 BT - 101.53 BT | 0.43 LU - 0.59 LU`), mengikat seluruh tampilan pada geografi nyata Pekanbaru.

## Alasan Satu Baris untuk Keputusan Desain Utama (R-31)
- **Palet Hijau Kanopi, Kertas Peta, dan Terakota**: Membedakan tiga kelas kualitas RTH (`Baik`, `Sedang`, `Buruk`) secara intuitif seperti peta tematik lingkungan tanpa gradien ungu-biru khas AI.
- **Tipografi Serif Atlas dipadu Angka Tabular**: Memberi wibawa laporan riset akademis pada judul sekaligus menjaga keterbacaan presisi pada tabel hektare dan koordinat.
- **Tata Letak Tiga Tampilan Berbeda (Ikhtisar 3D, Kanvas WebGIS Penuh, Matriks Evaluasi)**: Memisahkan tahap pemahaman makro kota, eksplorasi spasial mikro di peta, dan audit rumus per kecamatan agar layar peta tidak sesak.
- **Diorama Ekstrusi 3D Poligon 12 Kecamatan**: Memperlihatkan ketimpangan antara luas wilayah kecamatan, cakupan jangkauan RTH, dan skor kualitas secara volumetrik dari geometri asli `DataRTH.json`.
- **Legenda Lipat (Minimizable) di Kiri Bawah Peta**: Memenuhi kebutuhan ruang pandang peta yang lega di layar laptop maupun ponsel saat pengguna memeriksa poligon kelurahan.
- **Laci Sintesis Kecamatan (District Inspector)**: Menggabungkan hitungan nyata pohon, taman, dan pedestrian dengan rincian skor, deskripsi kondisi spasial, dan kesimpulan tindak lanjut dalam satu panel baca yang terstruktur.
- **Ikonografi Vektor Kartografi Kustom**: Menggunakan simbol pohon, koridor pejalan kaki, poligon taman, dan kompas yang relevan langsung dengan objek survei SIG, tanpa ikon bintang/kilat generik.
- **Toggle Tema Terang & Gelap Penuh**: Memudahkan pembacaan saat presentasi proyektor di ruang kelas terang maupun inspeksi kontras warna poligon peta di ruangan redup.
