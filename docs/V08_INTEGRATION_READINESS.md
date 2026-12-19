# Audit kesiapan integrasi V0.8 · 19 Desember 2026

**Keputusan:** lanjutkan UAT sintetis terbatas IAM dan Agenda setelah akses staging siap. **Belum siap untuk cutover aplikasi penuh.** Audit ini membaca kode, riwayat, dan metadata staging; tidak menggabungkan branch, mengubah infrastruktur, menggunakan data asli, atau menjalankan deployment.

## Snapshot yang diperiksa

- [V0.8 UI `33a31f8`](https://github.com/tilusolusindo-code/ayn-office/commit/33a31f8ba0be5be160c318e5a0606a67f086ec5b), branch `feat/cms-private-editorial`, berawal dari V0.7 `c87e4fe`. Tidak ada perubahan schema/backend pada checkpoint UI.
- [Migrasi Codex `c0fa117`](https://github.com/tilusolusindo-code/ayn-office/commit/c0fa11757f761c0cd85ccfaa82bb4d5af1aca738), branch `migration/supabase-postgres-storage`, dengan 10 migrasi PostgreSQL di repo. Checkpoint ini menambah wiring HTTP Google sintetis di atas staging IAM/Agenda `076ab51`; bukan aktivasi Google live. Yang dibuktikan sebelumnya: [probe tertutup `07fe21e`](https://github.com/tilusolusindo-code/ayn-office/commit/07fe21e760923553bc92d432e82e168b8cbfa9f9) menjalankan koneksi PostgreSQL serta rangkaian upload/baca/hapus Storage sintetis dari edge. Ini bukan browser UAT ataupun cutover.
- Basis bersama [`11c8bca`](https://github.com/tilusolusindo-code/ayn-office/commit/11c8bca3a5d5a02fcaa6dbf87cfe3c7df6557752). Saat audit, aplikasi utama masih D1/R2 dan Codex masih bekerja di branch migrasi. Sinkronkan ulang SHA sebelum menyusun patch integrasi.

## Kontrak antarlapis

Frontend V0.8 memakai rute relatif dan kontrak `@ayn/contracts`, bukan D1/R2, Supabase JS, ataupun credential langsung. Login, session cookie, alur undangan dan bentuk data modul tetap sama. Worker staging Codex memasang health, penerimaan undangan, sesi/lingkup, inbox IAM, agenda/briefing, serta rute Google OAuth dan sinkronisasi per agenda, impor, review dan rekonsiliasi melalui repository PostgreSQL. HTTP Google teruji secara sintetis menurut handoff Codex, tetapi konfigurasi/tindakan provider nyata dan Cron belum aktif. Ia memeriksa Cloudflare Access sebelum membuka klien PostgreSQL; rute lain gagal tertutup (503). Karena UI Office lengkap masih menampilkan panel menurut mandat, **panel frontend tidak boleh dianggap tersedia hanya karena login berhasil**. Gunakan shell staging terbatas atau peta kemampuan terverifikasi server untuk menyembunyikan rute yang belum siap; backend tetap wajib menegakkan otorisasi, dan jangan fallback lintas database.

Sumber: [komposisi staging](https://github.com/tilusolusindo-code/ayn-office/blob/c0fa11757f761c0cd85ccfaa82bb4d5af1aca738/apps/api/src/postgres-staging.ts), [konfigurasi Worker staging](https://github.com/tilusolusindo-code/ayn-office/blob/c0fa11757f761c0cd85ccfaa82bb4d5af1aca738/apps/postgres-staging/cloudflare.config.ts), [handoff Codex](https://github.com/tilusolusindo-code/ayn-office/blob/c0fa11757f761c0cd85ccfaa82bb4d5af1aca738/docs/HANDOFF.md).

## Calon konflik dan cara rekonsiliasi

Perbandingan pohon Git baca-saja terhadap basis bersama menunjukkan 74 path berubah di masing-masing branch, enam path diubah pada keduanya. Indikasi tumpang tindih baris berasal dari snapshot teks, bukan percobaan merge atau jaminan integrasi otomatis.

| Path bersama | Penanganan yang disarankan |
| --- | --- |
| `docs/HANDOFF.md` | Tumpang tindih pada status milestone dan daftar langkah berikutnya. Jangan pilih seluruh versi salah satu branch; gabungkan dua jejak checkpoint, dengan status lokal, probe, staging dan cutover terpisah. |
| `pnpm-lock.yaml` | Kedua branch menambah importer/dependensi dekat lokasi yang sama. Rekonsiliasi manifest workspace dulu, kemudian hasilkan ulang lock memakai versi pnpm repo. Verifikasi frozen install, audit dependensi dan kedua build. |
| `apps/api/package.json` | Pertahankan dependensi PostgreSQL/Worker dan adaptor Web Push yang dipatok; cek aktivasi dan bundle terpisah, bukan mengandalkan komposisi otomatis. |
| `apps/api/src/env.ts` | Pertahankan binding masing-masing mode tanpa membuat fallback silang. Validasi boot menolak campuran D1/R2 dengan staging PostgreSQL. |
| `package.json` | Pertahankan perintah demo/V0.8 dan skrip latihan PostgreSQL, dengan target dan environment masing-masing yang jelas. |
| `docs/ARCHITECTURE.md` | Satukan catatan partisi Public Web, D1/R2 yang masih aktif, adapter Storage dan staging PostgreSQL; jangan menyebut probe sebagai cutover. |

Entry point Office lokal dan runtime staging terpisah. Jadi diff tanpa konflik tekstual bukan bukti runtime Office penuh kompatibel; kontrak role, cookie, rute, transaksi, payload serta efek samping tetap perlu dites.

## Inventaris ketergantungan dan pemeriksaan

| Area | Kondisi pada SHA yang diaudit | Yang perlu disesuaikan atau dibuktikan |
| --- | --- | --- |
| Aset Office, PWA, dan origin | Build Office dan Worker PostgreSQL saat ini terpisah; Worker staging belum melayani shell Office penuh. | Sajikan aset Office dan API staging pada origin/scope yang sama di balik Access. Buktikan cookie sesi, undangan sekali pakai, CSRF, cache/no-store, manifest, install start URL, dan service worker tidak membuka API privat. Jangan bagikan origin ke aplikasi lain. |
| Login, session, IAM | PostgreSQL staging memasang acceptance, session, workspace scope dan inbox IAM. Delegasi lifecycle dan handover belum terhubung seluruhnya. | Cocokkan kontrak/HTTP status aktual, session expiry/logout, revocation, invitasi lintas identitas, scope workspace/event/divisi dan audit atomik. Uji role worker tidak bypass RLS; koneksi hanya melalui jalur worker dan schema privat. |
| Agenda dan briefing | PostgreSQL staging memasang agenda dan briefing pada scope IAM; repo lama masih menggunakan D1 pada runtime reguler. | Bandingkan timestamp UTC milidetik agenda vs epoch detik IAM, cursor, visibilitas agenda pribadi, versi optimistik, dan akses setelah mandat dicabut. Bandingkan perilaku frontend di kedua backend dengan data sintetis yang sama. |
| Google Calendar dan Meet | Handler OAuth, sinkronisasi per agenda, impor dan rekonsiliasi sudah terpasang secara kode pada staging PostgreSQL dan diuji dengan fixture. Belum ada kredensial Google live, alur akses browser, atau Cron staging. | Verifikasi handler dengan akun/provider uji yang diotorisasi dan pasang Cron secara terpisah; pertahankan secret, tajuk/parameter OAuth, generation dan mapping Google, lease per event, idempotensi, kuota dan aturan satu kanal reminder. Tes provider sintetis dulu. |
| PORA, divisi/GIS dan LPJ | Repo PostgreSQL event/kepanitiaan tersedia sebagian; belum dirutekan. LPJ, GIS dan snapshot realisasi masih perlu verifikasi paritas. | Port scope IAM komposit, penutupan event dan pencabutan mandat, lokasi/map catalogue, LPJ final, bukti, audit dan snapshot keuangan. Uji event ID yang sama di workspace berbeda. |
| Team Office dan persetujuan | Task, komentar, checklist, reassignment, dan persetujuan lokal masih berbasis D1; belum dipasang staging. | Port transaksi, batas izin, optimistic version, idempotensi, lifecycle notification, reminder Cron, dan hak lampiran sebelum membuka UI. |
| Finance | Buku kas, RAB, bukti, penggantian biaya, persetujuan berbeda identitas dan ekspor belum menunjukkan paritas PostgreSQL end-to-end. | Rekonsiliasi agregat dan saldo per workspace/buku/event/divisi, nominal integer, persetujuan, audit, dan file bukti. Tidak menjalankan transaksi nyata. |
| Sekretariat, dokumen, lampiran dan PDF | Adapter Supabase Storage tersedia; jalur non-demo Office tetap R2 sebagai bawaan pada branch migrasi. Konektivitas probe bukan paritas modul. | Port metadata dokumen/template/LPJ, versi dan otorisasi file. Rekonsiliasi key, panjang, hash, audit, file hilang, orphan dan cleanup. Bucket tetap privat; download tetap lewat otorisasi Worker, bukan key administratif di browser. |
| CMS, snapshot dan commerce V0.6 | Hanya pada branch UI. CMS approval/audit dan gift ledger memakai D1; public-web lokal membaca artefak terpisah. | Port versi, slug scoped, approval berbeda identitas, ekspor allowlist, guard opsi demo, transaksi saldo atomic dan idempotensi order bila cakupan diperlukan. Public-web tidak mendapat binding database privat. |
| Data demo dan restore V0.7 | Resep sintetis dan latihan pemulihan di simulator D1/R2 terpisah. | Jangan menyamakan dengan backup/restore PostgreSQL atau Storage. Buat resep dan latihan restore Postgres/Storage sendiri, termasuk ACL, metadata, checksum, referensi dan drift. |
| Web Push V0.7 | Ledger, preferensi, subscription dan view eligible masih D1; Worker staging tidak punya Cron Push. Pengiriman nyata off. | Port lease, dedupe, pembatalan scope, quiet hours/offset, retry dan expiry; uji token/publik-privat VAPID serta payload generik. Uji adaptor HTTP di Workerd: probe Storage menemukan perbedaan kompatibilitas pada `redirect: error`. Cek transport push dengan persis build yang akan dipakai dan pastikan 3xx tidak diikuti. Penerimaan provider dan layar terkunci nyata tetap gerbang V0.9. |
| Build, bindings dan job | Office D1 dan staging Postgres punya komposisi berbeda. Kredensial probe tidak sama dengan kredensial aplikasi. | Pisahkan `AYN_HYPERDRIVE`, team/AUD Access staging, role/login terbatas, dan secret Storage khusus aplikasi bila fitur file diuji. Jangan aktifkan D1/R2 fallback atau salin key probe, jangan akses Data API langsung. Jadwal Google/reminders/push aktif hanya setelah masing-masing port siap. |
| Observabilitas, data dan rollback | Probe/cek repo bukan latihan perpindahan penuh. | Gunakan fixture sintetis dan metadata agregat; ukur kuota Free, latensi dan error. Rekonsiliasi jumlah row, saldo, versi, audit dan checksum objek. Simulasikan write-freeze dan pemulihan bila ada selisih. Rollback versi Worker tidak memulihkan data kedua datastore. |

## Gerbang verifikasi

1. **P0: staging autentikasi sintetis.** Verifikasi origin yang dimaksud, Access allowlist/MFA dan penolakan tanpa sesi, lalu mulai hanya login/undangan, scope, inbox dan agenda/briefing. API Cloudflare mengonfirmasi Worker staging aktif pada satu versi dengan hanya binding mode, Access dan Hyperdrive. Subdomain, preview dan Cron nonaktif; tidak ada bukti akses UI atau provider Google nyata. Verifikasi kembali masa berlaku login staging sebelum latihan. Role staging tidak dapat bypass RLS; policy grup staging masih mengandalkan repository Worker untuk pembatasan per subjek/workspace, jadi uji negatif lintas tenant wajib.
2. **P0 sebelum membuka modul lain:** port dan uji kontrak/status/headers, transaksi dan scoped audit untuk tiap modul. Arahkan SPA pada daftar kemampuan yang sudah dibuktikan tanpa fallback database.
3. **P0 sebelum mempertimbangkan cutover:** dry run impor dan rollback dengan row/aggregate/object reconciliation plus recovery. Baru setelah UAT login nyata dan Android/iPhone, uji Web Push, Google dan kuota. Tidak ada izin cutover atau deployment dalam audit ini.


## Regresi V0.8 selesai: hasil lintas dua percobaan

- Vitest: 73 dari 79 lulus pada full run; enam sisanya timeout di runner paralel (demo recovery, Finance, Google reconciliation, PORA, Push, dan Sekretariat). Enam dari enam lulus pada pengulangan serial. Fixture Push Agenda juga diulang setelah jendela jam tenang tes diperlebar agar tahan perpindahan menit; logika produksi tidak berubah.
- Playwright: 42 dari 46 lulus pada full run. Empat timeout tersebut lulus setelah `pnpm exec playwright test --last-failed --workers=1 --timeout=90000`: Google Calendar desktop/mobile, Agenda mobile, dan Finance mobile. Ini hasil lengkap lintas percobaan, bukan klaim satu full run tanpa timeout.
- Uji V0.8 terfokus 16/16, typecheck, lint, build Office/Public Web, dan budget JS/CSS awal lulus. Uji keamanan/data tetap menggunakan fixture sintetis. Runtime D1/R2 yang dipakai pada regresi lokal berbeda dari staging PostgreSQL; angka ini bukan hasil UAT Supabase.
