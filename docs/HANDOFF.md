# Development Handoff

## Milestone aktif

V0.2 · koneksi Google Calendar. OAuth, pemilihan kalender dan pencabutan selesai diuji secara lokal. Sinkronisasi entri, Google Meet dan briefing harian adalah checkpoint V0.2 berikutnya.

## Pekerjaan selesai

- Agenda Executive dan PA tetap menggunakan D1 dengan jadwal bertimestamp, tampilan harian/mingguan/bulanan, pembatalan, audit, versi dan cakupan pribadi.
- Pimpinan atau PA dengan mandat workspace aktif dapat memulai Google OAuth, menghubungkan Google dengan email terverifikasi yang sama dengan Access, memilih kalender miliknya, serta mencabut grant.
- State sekali pakai terikat sesi dan workspace. PKCE menggunakan S256. Verifier dan refresh token disimpan terenkripsi dalam D1. Satu identitas AYN dan satu akun Google masing-masing hanya dapat terhubung pada satu workspace.
- Token penyegaran dipakai di Worker untuk membaca kalender. Pemutusan koneksi menutup penggunaan grant lokal sebelum pencabutan Google dan mendukung percobaan ulang.
- UI memproses pengembalian OAuth pada origin kantor, membersihkan code dan state dari URL, serta menyimpan kalender pilihan.

## File yang berubah

- `apps/api/src/google/`, konfigurasi environment dan pemasangan rute di `apps/api/src/index.ts`.
- `apps/office/src/google-calendar.tsx`, `google-return.ts`, panel agenda dan stylesheet.
- `packages/contracts/src/google-calendar.ts`, ekspor kontrak dan `database/migrations/0004_google_calendar_connection.sql`.
- `tests/support/`, `tests/unit/google-calendar.integration.test.ts`, `tests/e2e/google-calendar.spec.ts`, README dan dokumen terkait.

## Migrasi terakhir

`0004_google_calendar_connection.sql` terpasang pada simulator D1 setelah `0003_agenda.sql`. Migrasi menambah state OAuth, koneksi, kalender tujuan dan audit.

## Hasil pengujian

| Pemeriksaan | Hasil |
| --- | --- |
| `pnpm db:migrate:local` | Migrasi koneksi terpasang. Pemeriksaan integritas SQLite menghasilkan `ok` tanpa pelanggaran foreign key. |
| `pnpm typecheck`, `pnpm lint`, `pnpm build` | Lulus. |
| `pnpm test` | 26 lulus, termasuk PKCE, state kedaluwarsa dan replay, batas sesi, enkripsi, kecocokan email, kepemilikan kalender dan retry pencabutan. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 20 lulus pada desktop dan emulasi Pixel 7. Alur browser memakai Hono/D1 lokal dengan Google dan consent route sintetis. |

## Commit

`db444f2` menyimpan checkpoint agenda. Gunakan `git log -1 --oneline` untuk commit koneksi Google.

## Known issues dan blocker

- Belum ada Google OAuth client terkonfigurasi atau akun Google nyata yang diuji. Uji staging membutuhkan proyek Google khusus AYN Office, redirect URI terdaftar, Calendar API, credential dan kunci Worker Secret. Tidak ada provisioning Google atau Cloudflare pada checkpoint ini.
- Aplikasi belum menulis atau mengimpor agenda Google, mengirim pembatalan, membuat Meet, atau menjalankan briefing otomatis. Pilihan kalender saat ini hanya menyimpan tujuan yang diotorisasi.
- Cloudflare belum terautentikasi pada checkpoint sebelumnya. Access edge, MFA, pembatasan laju, kuota dan hostname staging belum diverifikasi.
- GitHub menolak pembuatan repository privat dengan HTTP 403. Pekerjaan tersimpan di Git lokal. Miniflare masih dapat memakai nilai `Request.cf` bawaan dalam pengujian lokal.

## Pekerjaan berikutnya

1. V0.2 menambah outbox agenda yang terikat versi, pemetaan agenda dan event Google, sinkronisasi perubahan/pembatalan, rekonsiliasi Meet serta briefing. Jalankan verifikasi staging dengan akun sintetis setelah konfigurasi akun tersedia.
2. V0.3 menyediakan UI undangan berjenjang, perpanjangan dan pencabutan mandat serta kejadian domain notifikasi.
3. V0.7 memakai Workers, D1 dan Cron untuk Web Push per perangkat, preferensi, quiet hours, deduplikasi dan deep link privat. V0.9 memverifikasi perangkat nyata.
