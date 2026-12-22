# Rancangan login email dan password · 23 Desember 2026

Status: **usulan, belum diputuskan pemilik, belum ada kode baru**. Dasar: branch `feat/login` (PR #28, Draft) dan tinjauan 23 Desember. Blueprint V0.1 menetapkan Cloudflare Access dan invite-only; login password adalah perubahan arah dan membutuhkan keputusan tertulis. Matrix tetap 61/85; production **NO-GO**.

## 1. Kondisi sekarang

- `feat/login` menambah login password, tautan atur password sekali pakai dan batas percobaan. Aktif hanya pada profil `development` (staging).
- Worker staging menolak setiap permintaan tanpa `Cf-Access-Jwt-Assertion`, termasuk `/auth/login` dan aset statis. Jadi password hanya berlaku **sesudah** Access lolos. Access belum bisa dimatikan.
- Akun Cloudflare pemilik adalah **Free** (dikonfirmasi pemilik 23 Desember). Batas CPU Worker Free adalah 10 ms per permintaan.
- scrypt (N=16384, r=8, p=5) memakan sekitar 140 ms CPU pada pengukuran lokal (sandbox, 5 kali, 132 sampai 142 ms). Pada Worker Free, login berpotensi gagal dengan error 1102. Belum diukur di Cloudflare; ini perkiraan dari angka lokal.

## 2. Opsi hashing yang tetap Rp0

| Opsi | Cara | Catatan |
| --- | --- | --- |
| A. bcrypt di PostgreSQL (`pgcrypto`, `crypt`/`gen_salt('bf')`) | Hash dan verifikasi dilakukan di database Supabase | Perubahan terkecil: tabel dan alur `feat/login` dipakai ulang. CPU ditanggung database, bukan Worker. Batas 72 byte per password. Password lewat parameter query lewat TLS; log pernyataan database harus dipastikan tidak merekamnya. Belum diukur. |
| B. Supabase Auth | Email, password dan TOTP dikelola Supabase; Worker memeriksa token | Paling matang dan sudah mendukung MFA, tetapi menambah dependensi dan memetakan identitas Supabase ke `identities` AYN. Pekerjaan paling besar. |
| C. PBKDF2 WebCrypto | Hash di Worker, maksimum 100.000 iterasi | Lebih lemah dari scrypt. Belum jelas apakah muat di 10 ms. Tidak disarankan. |
| D. Paket Workers berbayar | Naikkan batas CPU | Melanggar syarat biaya Rp0. Tidak dipakai. |

Rekomendasi: **A** untuk fase awal; **B** bila nanti diperlukan MFA bawaan. Ukur dulu waktu `crypt` bcrypt cost 10 pada database staging sebelum memilih final.

## 3. Mengganti Access: batas kepercayaan baru

Saat Access dimatikan, Worker tidak lagi mendapat identitas dari Cloudflare. Perlu:

1. Daftar putih rute publik: hanya `/api/v1/auth/login`, `/api/v1/auth/password` (atur password lewat tautan), aset statis dan kesehatan. Semua rute lain wajib sesi.
2. Identitas semua rute lain berasal dari cookie sesi (`HttpOnly`, `Secure`, `SameSite=Strict`), tidak dari tanda pengenal Access. Verifikasi sesi di server, tanpa kepercayaan pada header klien.
3. Perlindungan bot dan tebakan: batas aplikasi yang sudah ada (5 per email, 20 per IP per 15 menit) ditambah satu aturan rate-limit Cloudflare dan Turnstile (keduanya tersedia di paket Free). Putuskan perlakuan kunci akun akibat serangan terhadap email yang diketahui.
4. Autentikasi kuat: akun **owner** tetap memakai TOTP (lewat Access, atau TOTP aplikasi bila Access dimatikan). Tanpa MFA, login password menurunkan keamanan dibanding sekarang.
5. Pemulihan akun: owner membuat tautan untuk anggota; tidak ada "lupa password" lewat email sebelum ada kebijakan jelas. Penjagaan terhadap owner yang kehilangan akses perlu disepakati.
6. Retensi: batas percobaan menyimpan IP; tentukan masa simpan dan pembersihan.
7. Audit: login, gagal, tautan, ganti password dan pencabutan sesi sudah tercatat; tambahkan uji bahwa baris audit tidak memuat password atau token.

## 4. Urutan aman

1. **Fase 0 (sekarang):** Access tetap aktif; `feat/login` tinjau dan perbaiki hashing (opsi A) agar muat di Free. Aktifkan One-time PIN pada Access agar akun uji bisa masuk.
2. **Fase 1:** password untuk anggota di balik Access; uji dua identitas dan pencabutan sesi di staging.
3. **Fase 2:** rute publik dan identitas dari cookie di staging, dengan Access masih menjaga hostname lain; uji keamanan penuh (lihat bagian 5).
4. **Fase 3:** matikan Access untuk staging **hanya** dengan persetujuan tertulis pemilik, setelah fase 2 lulus dan ada rencana kembali.
5. Production: keputusan terpisah; tetap **NO-GO** tanpa persetujuan.

## 5. Uji yang diwajibkan sebelum Access dimatikan

Brute force dan pembatasan, pengguna tak dikenal sama dengan password salah (waktu dan respons), tautan kedaluwarsa dan sekali pakai, pencabutan sesi saat ganti password, CSRF dan asal permintaan, isolasi lintas workspace, rute non-publik menolak tanpa cookie, cookie tidak bocor ke log, pengukuran CPU di Worker nyata, dan uji di HP asli.

## 6. Keputusan yang dibutuhkan dari pemilik

1. Setuju arah login password sebagai pengganti Access, atau sebagai lapisan tambahan saja?
2. Opsi hashing: A (disarankan) atau B?
3. Apakah akun owner wajib TOTP?
4. Kebijakan kunci akun dan pemulihan akun.
