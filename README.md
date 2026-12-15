# TOEFL Yuk — Simulasi Tes TOEFL ITP Gratis

Simulasi tes TOEFL ITP-like berbasis web statis & PWA untuk latihan **Listening Comprehension**, **Structure & Written Expression**, dan **Reading Comprehension** dengan timer, pembahasan soal, estimasi skor `310–677`, level CEFR, serta papan peringkat komunitas.

🌐 **Live Site:** [https://toeflyuk.my.id](https://toeflyuk.my.id)

---

## Fitur Utama

### Mode & Flow Latihan
- 🎧 **Listening Comprehension**:
  - Parser TTS multi-pembicara (`M:`, `W:`, `Narrator.`, `Student.`, `Professor.`, dll.) dengan variasi suara/pitch natural ([js/tts.js](file:///var/www/toeflyuk.my.id/js/tts.js)).
  - Audio tetap berjalan antar soal dalam grup audio yang sama.
  - Kontrol kecepatan (`0.85×`, `1×`, `1.15×`), replay pada Mode Latihan/Review, dan **Transkrip Audio** di Mode Review.
- ✍️ **Structure & Written Expression**:
  - *Sentence Completion* dan *Error Identification* dengan segmen `[A]`–`[D]` bergaris bawah yang dapat diklik langsung di dalam kalimat soal.
- 📖 **Reading Comprehension**:
  - Tampilan *split-pane* berdampingan di desktop (teks bacaan di kiri, soal di kanan), kontrol ukuran font (`A-` / `A+`), dan menjaga posisi scroll saat berpindah soal dalam passage yang sama.
- 🚀 **Full Test Mode (`Listening → Structure → Reading`)**:
  - Pilihan **Mock Test** (simulasi ujian) atau **Mode Latihan** (feedback langsung), timer independen per section, jeda review antar section, dan agregasi *pacing analysis* per soal.
- 💾 **Auto-Save & Resume Draft**:
  - Progres latihan (jawaban, flag, urutan soal, sisa waktu) tersimpan otomatis dan bisa dilanjutkan dari Beranda.
- 🔍 **Navigator & Mode Review**:
  - Filter navigator (`Semua`, `Kosong`, `Flag`, `Salah/Kosong`, `Benar`), shortcut keyboard (`A`–`D`, `←`/`→`, `F`, `P`), serta tombol lompat ke soal salah berikutnya.

### Skor, Akun, & Peringkat
- 📊 **Score Report** ([result.html](file:///var/www/toeflyuk.my.id/result.html), [js/result.js](file:///var/www/toeflyuk.my.id/js/result.js)):
  - Estimasi skor TOEFL ITP (`310–677`), level CEFR (`A1`–`C1`), breakdown per section (termasuk laporan *Single Section*), rekomendasi fokus section terlemah, *Pacing Analysis*, *Review Pembahasan Terakhir*, **Simpan Gambar** (`html2canvas`), dan **Bagikan Skor**.
- 🔐 **Google Sign-In & Cloud Sync** ([js/auth.js](file:///var/www/toeflyuk.my.id/js/auth.js), [login.html](file:///var/www/toeflyuk.my.id/login.html), [account.html](file:///var/www/toeflyuk.my.id/account.html)):
  - Opsional — pengguna dapat langsung latihan tanpa login (skor tersimpan lokal), atau masuk dengan Google (Supabase Auth) untuk sinkronisasi riwayat lintas perangkat dan masuk ke papan peringkat.
- 🏆 **Peringkat Komunitas** ([leaderboard.html](file:///var/www/toeflyuk.my.id/leaderboard.html)):
  - Papan skor harian, mingguan, dan 30 hari dengan highlight posisi pengguna serta auto-seed 7 data random harian via `pg_cron` ([data/supabase-schema-v4-daily-seed.sql](file:///var/www/toeflyuk.my.id/data/supabase-schema-v4-daily-seed.sql)).
- 📱 **PWA & Tema Terang/Gelap**:
  - Service Worker ([sw.js](file:///var/www/toeflyuk.my.id/sw.js)) dengan cache terversi (`v27`) dan sinkronisasi tema terang/gelap di seluruh halaman ([js/bottomnav.js](file:///var/www/toeflyuk.my.id/js/bottomnav.js)).

---

## Struktur Proyek

```text
.
├── index.html                          # Landing & Test Shell utama
├── result.html                         # Score Report, Pacing & Review Pembahasan
├── leaderboard.html                    # Papan peringkat harian, mingguan, 30 hari
├── account.html                        # Profil pengguna, statistik & riwayat cloud
├── login.html                          # Halaman masuk Google & opsi latihan lokal
├── panduan.html                        # Indeks artikel panduan TOEFL
├── sw.js                               # Service Worker (CACHE_VER = v27)
├── manifest.webmanifest                # Konfigurasi PWA
├── css/
│   └── redesign.css                    # Stylesheet utama (light/dark, split-pane, mobile)
├── js/
│   ├── app.js                          # Engine tes & interaksi landing
│   ├── auth.js                         # Supabase Auth, cloud sync & leaderboard API
│   ├── bottomnav.js                    # Shared topbar, bottom nav mobile, & theme sync
│   ├── result.js                       # Render Score Report & export gambar
│   ├── scoring.js                      # Tabel konversi skor TOEFL ITP & CEFR
│   ├── storage.js                      # Wrapper localStorage (prefix toefl.)
│   ├── supabase-config.js              # Konfigurasi Supabase project
│   ├── timer.js                        # Peringatan waktu & toast notification
│   └── tts.js                          # Multi-speaker Web Speech API helper
└── data/
    ├── manifest.json                   # Daftar paket soal aktif (Set 0 – Set 7)
    ├── listening-set-{1..7}.json       # Bank soal Listening
    ├── structure-set-{1..7}.json       # Bank soal Structure
    ├── reading-set-{1..7}.json         # Bank soal Reading
    ├── supabase-schema.sql             # Skema awal Supabase
    ├── supabase-schema-v2.sql          # Update skema v2
    ├── supabase-schema-v3.sql          # View leaderboard harian/mingguan/bulanan
    └── supabase-schema-v4-daily-seed.sql # Auto-seed 7 data random harian (pg_cron)
```

---

## Paket Soal (`data/manifest.json`)

| Paket | Deskripsi | Listening | Structure | Reading |
|---|---|---:|---:|---:|
| **Set 0** | Mixed Full Test (acak dari seluruh set aktif) | 50 | 40 | 50 |
| **Set 1** | Pemula — latihan cepat | 10 | 10 | 10 |
| **Set 2** | Menengah | 20 | 20 | 20 |
| **Set 3** | Lanjut | 30 | 30 | 30 |
| **Set 4** | Lanjut — passage akademik panjang | 20 | 25 | 20 |
| **Set 5** | Komprehensif | 20 | 15 | 15 |
| **Set 6** | Full-length TOEFL ITP | 50 | 40 | 50 |
| **Set 7** | Full-length TOEFL ITP (topik & urutan baru) | 50 | 40 | 50 |

---

## Menjalankan Secara Lokal

Karena aplikasi memuat data soal menggunakan `fetch()`, jalankan melalui local HTTP server:

```bash
python3 -m http.server 8000
```

Lalu buka `http://localhost:8000`.

### Setup Database Leaderboard (Supabase)
1. Pastikan `js/supabase-config.js` sudah terisi `url` dan `anonKey` project Supabase.
2. Jalankan skema SQL berurutan di **Supabase SQL Editor**: `supabase-schema.sql` → `supabase-schema-v2.sql` → `supabase-schema-v3.sql` → `supabase-schema-v4-daily-seed.sql`.

---

## Catatan

> Project ini adalah alat latihan mandiri dan **tidak berafiliasi** dengan ETS (Educational Testing Service).  
> Skor yang ditampilkan hanya **estimasi** untuk keperluan latihan.
