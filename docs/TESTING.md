# Testing

| Pemeriksaan | Perintah |
| --- | --- |
| Kompilasi dan tipe | `pnpm typecheck` |
| Lint | `pnpm lint` |
| Unit dan integrasi Hono | `pnpm test` |
| Build React dan Worker | `pnpm build` |
| Smoke desktop dan mobile pada Worker lokal | `pnpm test:e2e` |

Playwright mencakup health, keadaan gangguan dan pemulihan, meta noindex, serta penolakan rute privat yang belum tersedia. Pengujian 404 ini tidak menguji RBAC. Uji login, penyimpanan lintas pengguna, cakupan event, delegasi, kedaluwarsa, snapshot dan cleanup setelah alur terkait tersedia. Simpan hasil aktual di [HANDOFF.md](HANDOFF.md).

Smoke PWA memeriksa manifest dan dimensi ikon, registrasi service worker tanpa Cache Storage, kriteria instalabilitas Chromium, respons tombol instalasi terhadap event browser simulasi, dan panduan Home Screen untuk user agent iPhone. Safari dan izin OS pada perangkat nyata diperiksa sebelum rilis. [Rincian pengujian perangkat](PWA_NOTIFICATIONS_CALENDAR.md#verifikasi-dan-biaya)

Uji IAM membentuk keyset sintetis RS256 dan menjalankan Hono terhadap D1 workerd yang kosong. Fixture menjalankan migrasi, lalu menguji validasi JWT, CSRF origin, persaingan penukaran undangan, email penerima, hash, audit, sesi, cakupan lintas workspace/event/divisi dan dampak pencabutan atau habisnya mandat induk. Smoke browser memeriksa akses anonim, pembuangan fragmen undangan dari URL dan alur menerima undangan, memuat ulang, lalu mencabut sesi. Fixture browser menyuntikkan assertion RS256 sintetis sebagai pengganti Access edge dan memakai Hono serta D1 lokal untuk validasi. E2E Cloudflare Access pada hostname nyata memerlukan staging.

Uji agenda menjalankan SQL pada D1 workerd dengan JWT sintetis. Cakup pembuatan paralel, perubahan versi yang bersaing, pembatalan, audit, cursor saat jam mulai sama, dan penolakan peran serta workspace yang salah. Periksa pula bahwa keberadaan agenda pribadi tidak terungkap melalui indikator benturan. Playwright menjalankan alur PA pada Chromium desktop dan emulasi mobile, termasuk perpindahan periode, muat ulang, ubah jadwal dan pembatalan.

Integrasi Google menggunakan respons sintetis token, OpenID UserInfo, Calendar API dan pencabutan. Tes memeriksa challenge PKCE, sesi salah, state kedaluwarsa dan replay, kecocokan email, scope yang kurang, enkripsi berbasis konteks, kepemilikan kalender, refresh token kedaluwarsa, dan percobaan ulang pencabutan setelah gagal. Smoke Playwright mengalihkan consent secara sintetis, lalu memeriksa pilihan kalender setelah reload dan pemutusan koneksi tanpa jaringan Google nyata.

Pengujian agenda Google memakai D1 dan provider sintetis. Cakupan meliputi persetujuan, penolakan agenda pribadi, payload minimum, benturan perubahan eksternal, retry, beberapa runner bersamaan, penerbitan ulang versi, pembatalan serta polling Meet. Browser menggunakan alur Google sintetis untuk menguji pemilihan kalender, penerbitan, briefing, rekonsiliasi Meet dan pembatalan. Implementasi jadwal dipanggil langsung di tes integrasi. Cron dan Meet pada staging Google nyata tetap memerlukan verifikasi.

Tes import dan kuota memeriksa cursor parsial, perubahan inkremental, penghapusan pratinjau saat pembatalan, reset 410, pratinjau yang sudah berubah, identitas pembaca, persetujuan, dan impor paralel tanpa duplikat. Fixture menghitung request untuk membuktikan bahwa membuka cache dan membuat salinan tidak memanggil Google, cooldown menghentikan pull serta Cron, dan pembaruan catatan lokal tidak meminta token ataupun menulis event.

Tes rekonsiliasi menguji edit pada kedua sisi, penolakan versi AYN yang sudah basi, pencegahan replay, kelanjutan sinkronisasi setelah menerima versi Google, pembatalan salinan, cache privat, dan invalidasi epoch 410. Hitungan refresh token dan penulisan event memastikan peninjauan serta penerapan tidak memanggil Google. Playwright menguji pemilihan versi Google melalui panel impor di desktop dan emulasi mobile.


Tes checklist Team Office memakai D1 workerd dan identitas sintetis untuk validasi origin, batas cakupan termasuk dua mandat pengguna yang sama, peran, batas 20 item, penambahan paralel, versi basi, centang dengan pengajuan bersamaan, audit satu versi per perubahan, pembacaan lintas sesi, dan pencabutan. Skenario browser Team Office di desktop/mobile menambah item, memeriksa bahwa pengajuan belum tersedia, mencentang item dan mengajukan persetujuan.


Tes persetujuan administratif menjalankan Hono, JWT dan D1 sintetis. Skenario memeriksa origin, penentuan reviewer server, penolakan persetujuan diri dan lintas mandat/workspace, replay pembuatan, keputusan paralel, terminal lock, alasan penolakan, pagination timestamp sama, audit/kejadian atomik, status baca lintas sesi, serah terima, pencabutan dan kedaluwarsa. Skenario Playwright Team Office memperluas alur ke pengajuan, notifikasi reviewer, persetujuan dan notifikasi pengaju pada desktop/mobile.


Tes komentar menggunakan JWT sintetis, Hono dan D1 workerd untuk pemeriksaan origin, identitas pengarang server, replay paralel, panjang teks, isolasi lintas mandat/workspace, audit dan notifikasi atomik, pembacaan lintas sesi, persaingan append dengan persetujuan final, pencabutan, kedaluwarsa, serah terima, dan cursor waktu sama. Playwright memperluas alur Team Office dengan komentar dua arah dan notifikasi; smoke HTTP memastikan endpoint komentar dan persetujuan yang terdaftar menolak pengguna tanpa sesi.


Tes pengalihan memeriksa calon mandat dengan role/scope identik, CSRF, deadline termasuk mandat kedaluwarsa, konflik versi, perlombaan pengalihan/penyelesaian, preservasi checklist dan komentar, draft komentar basi, akses penerima lama, pengalihan balik, audit lintas versi dan reminder per generasi. Tes upgrade membangun D1 dengan 17 migrasi dan baris notifikasi/komentar lama, menerapkan migrasi 18, memeriksa ID, read state, visibility, deduplikasi dan foreign key. Playwright menambah skenario pengalihan tiga peserta dan smoke HTTP pada endpoint pilihan pengalihan.


Tes lampiran menggunakan D1 dan R2 Miniflare dengan payload sintetis. Memeriksa tipe, signature, ukuran, kuota atomik, retry identik serentak, audit saat unduh, cross-workspace/cross-task, CSRF, riwayat selesai, pengalihan, pencabutan selama storage I/O, integritas byte, serta fail-closed tanpa bucket dan dalam production. Skenario Playwright pengalihan ditambah upload dan akses metadata generasi baru; smoke HTTP memeriksa rute daftar/download tanpa sesi. Browser tetap perlu diuji pada Chromium yang tersedia.


Tes PORA memakai D1 Miniflare dengan data sintetis: idempotensi UUID/payload awal, create event+scope atomik, nama IAM, batas input/waktu, konflik optimistik, perlombaan penutupan vs create event, role dan workspace komposit, event/divisi read-only, mandat independen dan pencabutan/sesi, pagination, audit versi/status, collision scope lama serta upgrade dari 19 migrasi. Playwright memuat form program/event dan memeriksa scope baru; smoke HTTP menolak rute program/event tanpa sesi.

Struktur kepanitiaan diuji dengan duplikasi ID event dan divisi antar-workspace, pembatasan ketua pelaksana/ketua divisi/anggota, mandat pilihan, pencabutan, kedaluwarsa, status event final serta pagination 20+1. Playwright membuka panel dari event dan menguji filter divisi pada desktop dan emulasi mobile. Smoke HTTP memeriksa kedua rute kepanitiaan tanpa sesi.

Pengelolaan divisi menguji CSRF, validasi nama, isolasi workspace/event, pembatasan ketua divisi, retry serentak, konflik versi, audit, dan pembekuan event final. Tes memeriksa kompatibilitas divisi IAM lama dan perubahan nama pada roster serta pilihan cakupan undangan. Playwright membuat divisi dan melihat nama baru pada roster di desktop dan emulasi mobile.

Undangan kepanitiaan diuji dari PA hingga anggota, termasuk email penerima, tautan sekali pakai, penolakan jabatan palsu, mandat induk, CSRF, divisi lintas event, audit, dan roster setelah penerimaan. Penutupan event dibandingkan dengan penerbitan dari panel PORA dan Undangan Tim. Playwright memeriksa penerbitan dari panel PA dan penerimaan dengan identitas sintetis terpisah.

CMS V0.6: `pnpm exec vitest run tests/unit/cms.integration.test.ts` menguji scope, sesi, origin, replay, kontrol versi, alasan revisi, persetujuan diri, persetujuan paralel, dan tidak adanya rute publikasi. `pnpm exec playwright test tests/e2e/cms.spec.ts` mencakup alur PA dan Pimpinan pada desktop/mobile sintetis; tidak menggantikan verifikasi Access staging.

Snapshot CMS: uji API memeriksa izin Pimpinan, workspace, origin, versi, penonaktifan production, kontrak publik ketat dan audit. Uji Worker memeriksa escaping, penolakan metadata internal/slug ganda, localhost, rute privat, method, dan pencabutan. Playwright memeriksa unduhan JSON dari alur autentikasi sintetis. Smoke CLI mengimpor snapshot sintetis, membaca artikel pada Worker lokal (200), mencabut snapshot, dan memeriksa 404.

Perdagangan simulasi: integrasi D1 menguji mode demo/production, sesi, role, origin, scope kartu, validasi katalog dan penolakan harga masukan, pengulangan order, pencabutan mandat, dan dua checkout paralel yang bersaing menghabiskan satu saldo. Skenario Playwright CMS menguji penerbitan gift card sintetis oleh Pimpinan, pemakaian di keranjang PA, dan perubahan saldo pada emulasi desktop/mobile. Tidak ada penyedia pembayaran atau data asli pada fixture.

Pengelola demo: `pnpm exec vitest run tests/unit/demo-scenario.integration.test.ts` menguji seed idempoten, kolisi, data berubah, fixture hilang, snapshot dimodifikasi, pemulihan ke database berbeda, dan cleanup yang mempertahankan data lain. `pnpm demo:local rehearse` menguji dua lingkungan Miniflare lokal secara penuh dan menghapus state sementara setelah verifikasi.

V0.7 Web Push: Vitest mencakup sesi, origin, kategori, jam tenang, deduplikasi multi-perangkat/Cron, lease, retry, pencabutan dan 410. Tes agenda memeriksa visibilitas pribadi, pengecualian Google, briefing per hari, versi/batal, scope tag, dan handler Cron Worker. Adaptor nyata diuji hanya dengan transport HTTP yang diinjeksi, tanpa provider atau akun sungguhan. Playwright memeriksa opt-in simulator desktop/emulasi mobile, persistensi preferensi, penolakan tag tak dikenal dan bahwa prompt OS tidak digunakan dalam simulasi.

V0.8: `pnpm exec playwright test tests/e2e/mobile-office.spec.ts tests/e2e/pwa.spec.ts` memeriksa navigasi keyboard, perpindahan fokus, reflow pada 320/375/768 px, target sentuh, kegagalan chunk, serta pemasangan PWA sintetis (dengan izin, penolakan, error, dan iPhone standalone). Pemeriksaan axe pada workspace mobile 320 px dengan fixture sintetis tidak melaporkan pelanggaran pada pemindaian ini; bukan sertifikasi WCAG. `pnpm build && pnpm qa:ui-budget` menjaga JS awal maksimum 115.000 byte gzip dan CSS 6.500 byte; bundle workspace harus dinamis. Profil jaringan/perangkat nyata tetap terpisah.
