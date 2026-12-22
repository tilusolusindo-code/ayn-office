# API Contracts

Namespace API awal adalah `/api/v1`. Paket `@ayn/contracts` menyediakan path dan skema respons health untuk API dan frontend.

| Permintaan | Hasil |
| --- | --- |
| `GET /api/v1/health` | 200 dengan `{"status":"ok","appName":"AYN Office"}` |
| Konfigurasi health tidak valid | 503 dengan `{"error":{"code":"unavailable"}}` |
| Path/metode API yang belum terdaftar | 404 dengan `{"error":{"code":"not_found"}}` |

Respons API memakai `Cache-Control: no-store`. Health menunjukkan status runtime scaffold dan tidak memeriksa D1 maupun layanan eksternal.

## V3.3 · Analytics Agenda kantor

`GET /api/v1/workspaces/:workspaceId/analytics/agenda?year=2026&cadence=year` adalah rute baca-saja untuk profil PostgreSQL development. `year` wajib, 2000–2099 (empat digit); `cadence` wajib: `month`, `quarter` atau `year`. Tidak menerima parameter lain atau berulang. Path dan skema: [agenda-analytics.ts](../packages/contracts/src/agenda-analytics.ts).

- Akses: Cloudflare Access, sesi aplikasi dan mandat level workspace aktif (pimpinan/PA); workspace tanpa mandat yang sesuai, sesi yang dicabut atau salah sesi/identitas mengembalikan 404 generik. Jika kredensial dasar tidak ada, 401 (Cloudflare Access dapat mengarahkan login sebelum Worker). Query invalid 400; kegagalan runtime 503. Respons privat `no-store`. Tidak terpasang di runtime production.
- 200: `metric: "active_office_agenda_starts"`, `coverage: "all_matching_current_rows"`, `timezone: "Asia/Jakarta"`, `year`, `cadence`, dan `periods`. Elemen berurutan berisi `key` (`2026-01`, `2026-Q1`, atau `2026`), `from`, `toExclusive` (`YYYY-MM-DD`, waktu lokal WIB), dan `count` (integer ≥ 0). Selalu 12/4/1 bucket sesuai cadence, termasuk nol. Tidak ada pagination maupun rincian judul, catatan, ID agenda dan koordinat.
- Statistik menghitung **awal** agenda dengan `visibility=office` dan `status=scheduled` pada batas `[from, toExclusive)`. Agenda dimulai periode sebelumnya tidak dihitung ulang; agenda pribadi dan dibatalkan tidak ikut bahkan bagi pimpinan. Cakupan berarti seluruh baris yang cocok saat permintaan, bukan histori lengkap, snapshot masa lalu, hasil migrasi, atau dampak program.
- Terpasang pada staging privat build `3e206fe`. Bukti fungsional HTTP memakai PostgreSQL sintetis; smoke edge hanya membuktikan Access dan UAT autentik build baru masih terbuka. [Contoh untuk Codex dan urutan integrasi](CODEX_FRONTEND_API_HANDOFF.md).

## V3.3 · snapshot eksekutif sintetis (kandidat backend)

`GET /api/v1/workspaces/:workspaceId/analytics/executive-snapshot?date=2027-01-01&metricVersion=v1` dan path yang sama dengan akhiran `/status`. Query sama pada keduanya: tanggal bisnis WIB `YYYY-MM-DD`, versi metrik `vN`, tanpa parameter tambahan atau duplikat. Schema dan builder: `executiveSnapshotQuery`, `executiveSnapshotResponse`, `executiveSnapshotStatus`, `executiveSnapshotPath` dan `executiveSnapshotStatusPath` dari `@ayn/contracts`.

- Kandidat router **baca-saja untuk fixture PostgreSQL lokal**, hanya profil development dan belum dipasang pada Worker staging bersama/production. Jangan arahkan UI nyata ke path ini sebelum ada bukti deployment; Codex dapat memakai mock sesuai schema.
- Otorisasi memakai identitas Access, sesi aplikasi yang valid, dan mandat level workspace aktif milik pimpinan/PA. Tidak mengambil role dari query/body. Fixture hanya menerima workspace `fixture-*`. Tanpa kredensial dasar: 401. Query invalid: 400. Scope tidak berhak/tidak ditemukan: 404 generik. Kegagalan penyimpanan/validasi: 503, bukan angka nol. Respons `no-store`.
- `/status`: 200 hanya untuk scope berizin, dengan `state`: `not_due`, `waiting_for_snapshot`, `waiting_for_publication`, atau `published`; `businessDate`, `metricVersion`, `timezone: "Asia/Jakarta"`, `synthetic: true`, `checkedAt`, `captureDueAt`, `publishDueAt`, dan `previousReportDate` atau null. Hanya `published` punya `publishedAt`. Waktu instan memakai UTC ISO; tanggal bisnis memakai WIB. Tanggal lama bukan data untuk hari ini dan status tidak berisi count.
- Endpoint snapshot: 200 hanya bila ada publikasi yang cocok dengan workspace/tanggal/versi; bila belum, 404 dan pakai status untuk membedakan keadaan. Respons berisi identitas periode/versi yang sama, `metric: "active_office_agenda_starts"`, `sourceRevision`, `publishedAt`, `dataWindow: {from,toExclusive}` (UTC ISO, hari WIB sebelumnya) dan `count`. Nilai 0 valid hanya pada snapshot terbit. Reader tidak membaca ulang sumber atau menjalankan capture/publish/koreksi. Jangan cache respons privat dalam PWA.

## V3.2 · register dan mandat kampanye sintetis (kandidat backend)

[Path, query, schema dan mock Codex](V3_2_CAMPAIGN_REGISTER_CONTRACT.md). Dua GET teruji pada fixture lokal, belum dipasang di staging/cloud. Mandat harus efektif pada sesi dan scope yang sama dan dibaca ulang; hasil tidak berisi rincian Agenda privat atau sumber tak terverifikasi. `Cache-Control: no-store`. Tidak ada route tulis, grant baru pada cloud, tautan Agenda/Tugas aktif, data pemilih atau publikasi.

[Harness lokal yang memakai router sebenarnya](CODEX_FRONTEND_API_HANDOFF.md#bridge-lokal-untuk-codex) tersedia untuk kedua domain fixture. Rute tulis campaign dan manifest laporan belum menjadi API publik.

## Identity and Access

Mutasi membutuhkan header `Origin` yang sama dengan origin aplikasi. Identitas browser berasal dari header `Cf-Access-Jwt-Assertion` yang diteruskan Cloudflare Access. JWT dan cookie sesi dibutuhkan pada pembacaan privat.

| Permintaan | Perilaku |
| --- | --- |
| `POST /api/v1/auth/invitations/accept` | Menukar body JSON `{"token":"…"}` untuk email terverifikasi, lalu mengembalikan 204. Token kedaluwarsa, sudah dipakai atau salah akun menghasilkan 403. |
| `POST /api/v1/auth/session` | Memulai sesi untuk akun dengan mandat aktif dan mengembalikan 204 serta cookie sesi. |
| `GET /api/v1/auth/session` | Mengembalikan email dan paling banyak 100 mandat aktif, termasuk nama lingkup, peran dan waktu kedaluwarsa. |
| `DELETE /api/v1/auth/session` | Mencabut sesi aplikasi dan menghapus cookie dengan respons 204. |
| `GET /api/v1/access/workspaces/:workspaceId?event=…&division=…` | Menguji akses cakupan. ID event wajib jika divisi diberikan. Cakupan yang tidak terjangkau menghasilkan 404, cakupan yang sah menghasilkan 204. |
| `GET /api/v1/access/delegation/:mandateId/scopes?after=…` | Memuat peran turunan dan opsi event atau divisi dari mandat aktif. `after` mengambil halaman cakupan berikutnya. |
| `GET /api/v1/access/delegation/:mandateId/invitations` | Memuat riwayat undangan yang diterbitkan dari mandat tersebut. Gunakan pasangan `beforeAt` dan `beforeId` untuk halaman berikutnya. Respons berisi status dan tanggal, tanpa token. |
| `POST /api/v1/access/delegation/:mandateId/invitations` | Menerima `email`, `role`, `scopeId` (atau `null` untuk workspace dan cakupan warisan), serta `membershipExpiresAt` dalam UTC. Respons 201 memuat token sekali tampil. Undangan ganda yang masih aktif atau cakupan dan masa berlaku yang melampaui mandat menghasilkan 409. |
| `DELETE /api/v1/access/delegation/:mandateId/invitations/:invitationId` | Menarik tautan aktif dari mandat penerbit dan mengembalikan 204. Undangan di luar cakupan atau sudah ditutup menghasilkan 404. |
| `GET /api/v1/access/delegation/:mandateId/mandates?after=…` | Mengembalikan hingga 20 mandat turunan langsung yang aktif. Gunakan `next` sebagai `after` untuk mengambil halaman berikutnya. |
| `PATCH /api/v1/access/delegation/:mandateId/mandates/:childId` | Memperpanjang mandat aktif dengan `expectedExpiresAt` dan `expiresAt` dalam UTC. Respons 204 menandai perubahan tersimpan. Tanggal awal yang berubah, pengurangan masa berlaku, atau tanggal yang melebihi mandat induk menghasilkan 409. |
| `DELETE /api/v1/access/delegation/:mandateId/mandates/:childId` | Mencabut mandat aktif dengan respons 204. Mandat di luar cakupan, kedaluwarsa, atau sudah dicabut menghasilkan 404. |
| `POST /api/v1/access/delegation/:mandateId/mandates/:childId/handover` | Menerima `email` penerus dan `expectedExpiresAt` mandat. Mengembalikan 201 dengan tautan satu kali untuk jabatan, cakupan dan akhir mandat yang sama. Perubahan mandat, penerus yang sudah memegang jabatan yang sama, atau serah terima sejenis yang masih aktif menghasilkan 409. |

Identity atau sesi yang tidak valid pada endpoint yang memerlukannya menghasilkan 401. Pengguna Access yang belum mempunyai mandat menerima 403 saat membuka sesi. Respons memiliki header `Cache-Control: no-store`.

Penerus memakai endpoint penerimaan undangan yang sama. Riwayat serah terima menyertakan `replacesMandateId`. Status `invalidated` berarti mandat atau kondisi penerus berubah sebelum penukaran.

## Notifikasi akses, tugas dan persetujuan

| Permintaan | Perilaku |
| --- | --- |
| `GET /api/v1/access/notifications` | Mengembalikan hingga 20 notifikasi pengguna aktif dengan status baca. Gunakan `next.at` dan `next.id` sebagai `beforeAt` dan `beforeId`. Sesi yang tidak aktif menghasilkan 401. |
| `PATCH /api/v1/access/notifications/:id/read` | Menandai notifikasi dibaca dan mengembalikan waktu `readAt` dari D1. Pengulangan memakai waktu baca pertama. Notifikasi yang tidak terlihat oleh pengguna menghasilkan 404. |

Respons memuat ID buram, jenis, waktu kejadian, waktu baca, dan label cakupan jika akses terkait masih aktif. Pemberitahuan pencabutan memiliki `scope: null` dan hanya terlihat oleh penerima yang masih memiliki mandat aktif di workspace yang sama. Notifikasi tugas menggunakan ID buram berawalan `t`, jenis `task_assigned`, `task_started`, `task_submitted`, `task_returned`, `task_completed`, `task_due_soon`, atau `task_overdue`, serta objek `task: { title, dueAt }`. Status baca dan cursor memakai endpoint yang sama. Judul dan tenggat hanya dibaca dari tugas yang masih dapat diakses. Pengalihan menerbitkan `task_reassigned` hanya untuk penerima baru. Semua notifikasi tugas/reminder dan komentar diperiksa terhadap generasi penugasan aktif; kembali ke anggota sebelumnya tidak menampilkan notifikasi generasi lama. Komentar baru memakai jenis `task_commented` dan ID berawalan `c`, dengan metadata tugas yang sama tanpa teks komentar. Kejadian hanya untuk peserta lain dengan hubungan aktif; notifikasi lama tidak ikut berpindah saat serah terima. Notifikasi persetujuan berawalan `a`, dengan jenis `approval_requested`, `approval_approved`, `approval_rejected`, atau `approval_withdrawn`, dan objek `approval: { title }`. Akses memerlukan pasangan mandat awal yang masih aktif dan hubungan induk langsung yang masih berlaku; daftar dan status baca memakai endpoint/cursor yang sama.

## Team Office

Gunakan `/api/v1/team/:mandateId` dengan JWT Access dan sesi aplikasi. Setiap operasi diperiksa terhadap mandat yang dipilih.

| Permintaan | Perilaku |
| --- | --- |
| `GET /members?after=…` | Menampilkan hingga 20 anggota turunan langsung yang aktif. Gunakan `next` sebagai `after` untuk halaman berikutnya. |
| `GET /tasks` | Menampilkan tugas pada mandat sendiri dan tugas turunan langsung. Respons memberikan `assignmentGeneration`, `canTransfer`, `allowedStatuses`, `checklist` (maksimal 20 item aktif), `canManageChecklist`, `canCheckItems`, serta cursor `next` untuk diteruskan sebagai `beforeAt` dan `beforeId`. |
| `POST /tasks` | Membuat tugas untuk mandat anggota langsung yang aktif. Body memuat `id` UUID, `assigneeMandateId`, `title`, `description`, dan `dueAt` UTC. Respons 201 membuat tugas dan respons 200 mengenali pengulangan payload yang sama. |
| `PATCH /tasks/:id` | Menerima `version` dan `status` untuk memulai, mengajukan pemeriksaan, mengembalikan, atau menyetujui tugas. Respons 204 menandai perubahan tersimpan. |
| `POST /tasks/:id/checklist` | Membuat item dengan `id` UUID klien, `label` 1–160 karakter, dan `version` tugas saat ini. Respons 201 memuat ID item. |
| `PATCH /tasks/:id/checklist/:itemId` | Menerima `version` tugas dan `action` (`complete`, `reopen`, atau `remove`). Respons 204 menandai perubahan tersimpan. |

Checklist ditampilkan dalam urutan penambahan dengan bentuk `{id,label,completed}`. Pengelola langsung dapat menambah dan menghapus item pada tugas terbuka; penerima dapat mencentang/membuka kembali item saat tugas sedang dikerjakan. Semua item aktif harus selesai sebelum pengajuan; berlaku pula jika UI dilewati. Tugas tanpa checklist tetap dapat diajukan. Menghapus item menyembunyikannya dari daftar tanpa menghapus riwayat. Setiap perubahan memakai dan menaikkan versi tugas yang sama; setelah konflik atau respons hilang, baca ulang daftar sebelum mengulang.

Cakupan di luar mandat menghasilkan 404. Versi yang berubah, perubahan yang tidak diizinkan, item pada tugas terlihat yang sudah hilang/dihapus, checklist belum lengkap atau melebihi batas, serta tenggat di luar masa mandat penerima menghasilkan 409.

### Komentar tugas

| Permintaan | Perilaku |
| --- | --- |
| `GET /tasks/:id/comments` | Mengembalikan `{canComment,assignmentGeneration,entries,next}` dengan maksimal 20 komentar terbaru, memakai `beforeAt=next.at&beforeId=next.id` untuk komentar sebelumnya. |
| `POST /tasks/:id/comments` | Body `{id,body,assignmentGeneration}` (UUID klien, teks 1–2000 karakter setelah trim dan generasi dari daftar komentar/tugas saat ini). Respons 201 untuk append baru dan 200 untuk replay identik pada tugas, pengirim dan ID yang sama. |

Entri berisi ID, teks, `authorMandateId`, `authorEmail`, `authorRole`, `createdAt` dan generasi pengarang. Generasi aktif wajib dikirim pada append untuk mencegah draft lama terkirim ke penerima baru; perubahan generasi menghasilkan 409 pada actor yang masih memiliki akses. Server mengambil identitas pengirim dari mandat aktif. Komentar bersifat append-only (belum ada edit/hapus komentar; lampiran terpisah pada tugas); teks dirender sebagai plain text. Hanya penerima dan pengelola langsung yang memiliki izin tugas dapat membaca, dan hanya selama kedua mandat masih aktif serta tugas belum selesai dapat menulis. Pengelola yang berwenang tetap dapat membaca riwayat tugas anggota yang aksesnya berakhir. Komentar tidak menaikkan versi tugas, dan persetujuan akhir mengunci append baru. ID/payload berbeda atau tugas yang tidak lagi dapat dikomentari menghasilkan 409; tugas di luar akses menghasilkan 404.

### Pengalihan tugas

| Permintaan | Perilaku |
| --- | --- |
| `GET /tasks/:id/transfer-options?after=…` | Mengembalikan `{version,entries,next}`, maksimal 20 mandat calon penerima aktif, satu pengelola langsung serta jabatan/workspace/event/divisi yang persis sama. Hanya pengelola langsung berwenang pada tugas belum selesai. |
| `POST /tasks/:id/transfer` | Body `{version,newAssigneeMandateId,dueAt,reason}`. Alasan 1–1000 karakter, tenggat mendatang sampai akhir mandat penerima. Respons 204 berarti pengalihan tersimpan atomik; 409 jika versi, penerima, tenggat, atau status tidak lagi memenuhi syarat; 404 jika tugas bukan lingkup pengelola. |

Pengelola aktif dapat menyelamatkan tugas anggota yang sudah dicabut/kedaluwarsa jika hubungan induk langsung historisnya masih sah. Pengalihan hanya ke identitas berbeda dengan jabatan dan cakupan sama, bukan ke lintas peran atau event. Tugas selesai terkunci; tugas belum selesai termasuk menunggu pemeriksaan kembali ke status `assigned`. ID tugas, judul, rincian, item checklist beserta status, dan riwayat komentar tetap melekat pada tugas. Penerima lama tidak dapat mengakses tugas lagi; penerima baru dapat meninjau riwayat dan membuka kembali checklist setelah mulai mengerjakan. Alasan, aktor, mandat dan tenggat sebelum/sesudah tercatat di audit; alasan tidak dikirim ke penerima. Versi dan generasi naik satu. Notifikasi diberikan kepada penerima baru, bukan penerima lama; reminder dihitung sekali per generasi dan lama tidak muncul kembali saat tugas dialihkan balik. Komentar harus memakai generasi yang sedang dibuka.

## Persetujuan administratif

Prefix `/api/v1/approvals/:mandateId` memakai JWT Access, sesi dan mandat yang dipilih. Pengaju mengirim permintaan administratif umum kepada atasan langsung yang dipilih server, bukan kepada ID pemeriksa dari klien. Persetujuan hanya merekam keputusan; tidak mencairkan dana, menerbitkan konten atau menjalankan operasi domain lain.

| Permintaan | Perilaku |
| --- | --- |
| `GET` prefix | Mengembalikan `{canSubmit,entries,next}`, maksimal 20 record termasuk pengajuan sendiri serta pengajuan masuk dari mandat langsung yang masih aktif. Untuk halaman berikutnya gunakan `beforeAt=next.at&beforeId=next.id`. |
| `POST` prefix | Menerima `{id,title,description}` (UUID klien, judul 1–160 karakter, rincian 1–2000). Server mematok mandat pengaju dan pemeriksa; respons 201 dengan ID, atau 200 untuk payload identik yang sudah tersimpan. |
| `PATCH /:id` | Menerima `{version,action,note}`; tindakan `approve`, `reject`, atau `withdraw`. Catatan maksimal 1000 karakter dan alasan wajib untuk penolakan. Respons 204 mencatat keputusan. |

Entri memuat `source: administrative`, ID mandat pengaju, email pengaju/pemeriksa, status `pending/approved/rejected/withdrawn`, catatan keputusan, waktu pembuatan/pembaruan, versi, `reviewAvailable` dan `allowedActions`. Pengajuan final tidak dapat diubah atau dibuka ulang; buat pengajuan baru bila perlu. Pengaju dengan mandat yang masih aktif tetap dapat membaca dan menarik pengajuan tertunda ketika pemeriksa sudah tidak berlaku, lalu membuat pengajuan baru untuk pemeriksa terkini. Pemeriksa lama maupun penerus tidak menerima akses ke permintaan lama setelah perubahan hubungan mandat.

Sesi/JWT yang tidak valid menghasilkan 401; mandat/record di luar akses menghasilkan 404; versi basi, tindakan tidak sah, ID yang digunakan ulang dengan payload berbeda, serta pengajuan tanpa atasan aktif berbeda identitas menghasilkan 409. Mutasi tanpa origin yang cocok menghasilkan 403.

## Agenda Executive dan Personal Assistant

Gunakan `/api/v1/workspaces/:workspaceId/agenda` dengan JWT Access dan cookie sesi. Mutasi hanya menerima JSON dari origin aplikasi. Cakupan yang tidak diizinkan menghasilkan 404.

| Permintaan | Perilaku |
| --- | --- |
| `GET /agenda?from=…&to=…` | Mengembalikan `{entries,next}`, maksimal 30 entri per halaman, untuk interval yang beririsan dengan `[from,to)` hingga 32 hari. Jika `next` terisi, kirim kembali rentang yang sama dengan `afterStart=next.start` dan `afterId=next.id`. |
| `GET /agenda/:id` | Mengembalikan satu agenda yang dapat diakses. |
| `POST /agenda` | Membuat agenda dengan `id` UUID klien, `title`, `location`, `notes`, `startsAt`, `endsAt`, dan `visibility`. `locationId` katalog sintetis opsional. Ulangan payload yang sama saat versi masih pertama mengembalikan 200 dan ID yang sama. |
| `PATCH /agenda/:id` | Mengubah judul, lokasi, catatan atau jadwal. Wajib mengirim seluruh field tersebut dan `version` yang sedang diedit. `locationId:null` melepas titik; tanpa field itu, perubahan teks lokasi juga melepas titik. Lihat [kontrak katalog peta](GIS_AGENDA_CATALOG.md). |
| `POST /agenda/:id/cancel` | Membatalkan agenda dengan body `{"version":1}` untuk contoh versi pertama. Pembatalan dari versi yang sama aman diulang. |

Contoh waktu kanonis `2027-01-03T09:00:00.000Z`. Akhir harus setelah awal. Mutasi yang berhasil mengembalikan `{id,version}`. Jika versi telah berubah atau agenda dibatalkan, perubahan baru menghasilkan 409. Cakupan `office` dan `principal` dipilih saat membuat agenda. `hasConflict` hanya merepresentasikan agenda aktif lain yang boleh dibaca peminta, dan slot yang hanya bersentuhan di awal atau akhir tidak dianggap benturan.

## Google Calendar

Prefix workspace adalah `/api/v1/workspaces/:workspaceId/integrations/google`. Operasi memerlukan sesi aplikasi, assertion Access, serta mandat workspace aktif sebagai pimpinan atau asisten. Mutasi memeriksa origin, dan endpoint dengan payload menerima JSON.

| Permintaan | Perilaku |
| --- | --- |
| `GET` prefix | Status koneksi. Nilai dapat berupa `unavailable`, `disconnected`, `connected_elsewhere`, `connected`, atau `revoking`. Status terhubung menyertakan email dan kalender yang telah dipilih jika ada. |
| `POST /start` | Menghasilkan URL consent Google dengan state dan PKCE. |
| `POST /api/v1/integrations/google/complete` | Menerima `{state,code}` dari halaman kantor dan mengembalikan ID workspace terhubung. |
| `GET /calendars?after=…` | Mengembalikan kalender milik akun dan cursor `next` bila masih ada halaman. |
| `PUT /calendar` | Menerima `{id}`, memverifikasi ulang peran pemilik di Google, dan menyimpan kalender tujuan. |
| `DELETE` prefix | Menghentikan penggunaan grant, meminta pencabutan di Google, dan menghapus koneksi setelah Google mengonfirmasi. Jika pencabutan gagal, operasi dapat diulang. |

Respons tidak memuat refresh token, access token, maupun verifier PKCE. Grant yang kedaluwarsa saat membaca kalender menghasilkan 409 `google_reauth`. Kegagalan penyedia sementara menghasilkan 503. State kedaluwarsa, salah sesi dan replay menghasilkan 400. Koneksi di luar workspace atau kalender yang tidak dimiliki ditolak.

## Sinkronisasi agenda dan briefing

| Permintaan | Perilaku |
| --- | --- |
| `GET /api/v1/workspaces/:workspaceId/agenda/briefing?from=…&to=…` | Mengembalikan jumlah terjadwal, benturan, batal dan maksimal lima agenda berlangsung atau berikutnya. Rentang sampai 26 jam mendukung satu hari lokal. |
| `GET /api/v1/workspaces/:workspaceId/agenda/:agendaId/google` | Mengembalikan `{sync}`, atau `{sync:null}` jika agenda bersama belum ditautkan. Jika pengguna berhak membaca, tautan Meet muncul bila sudah siap. |
| `POST /api/v1/workspaces/:workspaceId/agenda/:agendaId/google` | Body `{consent:true,meet:boolean}` mengotorisasi pengiriman agenda bersama dan opsional membuat Meet. Worker menyimpan tujuan serta mencoba mengerjakan satu item. |
| `POST /api/v1/workspaces/:workspaceId/agenda/:agendaId/google/retry` | Pemilik tautan dengan mandat aktif dapat memproses antrean atau memeriksa kembali Meet. |

Mutasi valid yang tidak dapat segera mencapai Google tetap menyimpan antrean dan status. Status dapat berupa `queued`, `synced`, `retry`, `conflict`, `paused`, atau `cancelled`. Konflik melindungi perubahan yang dibuat langsung di Google. Agenda pribadi dan mandat di luar workspace ditolak.

## Peninjauan dan impor Google

Prefix endpoint mengikuti koneksi Google per workspace. Semua aksi memakai akun Google yang sedang terhubung dan pemilik sesi Access di workspace tersebut.

| Permintaan | Perilaku |
| --- | --- |
| `GET /changes` | Membaca pratinjau lokal tanpa request Google. Cursor `afterStart` dan `afterId` melanjutkan daftar setelah item terakhir. |
| `POST /changes/pull` | Mengambil satu halaman Google. Status `more` berarti ada halaman berikutnya, `current` berarti sync token sudah diperbarui, dan `reset` berarti pemindaian ulang diperlukan setelah 410. Rate limit mengembalikan 429 dengan `Retry-After`. |
| `POST /changes/import` | Menerima `{id,etag,consent:true}` dan menyalin judul serta waktu ke agenda bersama. Respons 201 untuk salinan baru, 200 untuk salinan yang sudah ada, atau 409 jika pratinjau berubah/tidak lagi memenuhi syarat. |

Salinan menampilkan status Google `imported` dan belum dapat diterbitkan kembali oleh fitur sinkronisasi keluar.

### Tinjauan perubahan agenda terhubung

`GET /changes` juga mengembalikan `reviews` berisi maksimal 20 usulan yang sudah ditarik untuk koneksi pemilik sesi. Setiap usulan menyertakan `agendaId`, revisi Google, versi AYN terkini, snapshot AYN dan snapshot Google. Snapshot Google bernilai `null` untuk pembatalan.

`POST /changes/reconcile` menerima `{agendaId, revision, localVersion, choice}`. Pilihan `google` menerapkan perubahan atau pembatalan pada AYN. Pilihan `local` menyimpan keputusan tanpa mengubah kalender Google. Respons 200 menandakan keputusan tercatat. Respons 409 mencakup usulan atau versi lokal yang sudah berubah, keputusan yang telah dipakai, koneksi lain dan sinkronisasi yang sedang memegang lease. Kedua pilihan memakai snapshot lokal dari pull sebelumnya tanpa request Google tambahan.


### Lampiran privat Team Office (lokal)

Prefix `/api/v1/team/:mandateId/tasks/:id`.

| Endpoint | Hasil |
| --- | --- |
| `GET /attachments` | `{canUpload,assignmentGeneration,entries}`, maksimal 10 metadata: ID, nama, MIME, ukuran, email pengunggah, waktu, generasi asal. Tidak ada key R2/hash. |
| `POST /attachments` | Same-origin multipart dengan tiga field persis: `id` UUID, `assignmentGeneration` integer positif, `file`. 201 baru, 200 retry identik di generasi sama, 400/413/415 file/request tidak valid, 409 konflik generasi/kuota/status/ID, 404 di luar izin, 503 penyimpanan tidak tersedia. |
| `GET /attachments/:attachmentId/download?generation=n` | Otorisasi ulang, audit generasi terkini, byte sebagai `application/octet-stream`, Content-Disposition attachment UTF-8, no-store/nosniff; 404/409/503 tanpa byte jika gagal. |

Allowlist PDF/PNG/JPEG/TXT; ekstensi dan magic bytes atau UTF-8 divalidasi, 1 byte–5 MiB, maksimal 10 file/tugas. Validasi bukan scanner malware; file tidak ditampilkan inline. Metadata dan audit append-only. Pengalihan mempertahankan file, bukan hak akses penerima lama. Tidak mengubah versi tugas atau notifikasi.


## PORA Office (fondasi V0.4)

Prefix `/api/v1/pora/:mandateId`; seluruh route memerlukan JWT Access, sesi aplikasi, mandat aktif pilihan server; mutasi same-origin JSON maksimum 12 KB.

| Endpoint | Hasil |
| --- | --- |
| `GET /programs?after=uuid` | Owner/assistant workspace saja; `{entries,next}`, maksimal 20 baris berisi id, name, description, status, version. Cursor UUID berurutan stabil secara leksikografis. |
| `POST /programs` | `{id,name,description}`, status awal planned dan versi 1. |
| `PATCH /programs/:id` | `{name,description,status,version}`; status final tidak dapat diubah, penutupan ditolak bila ada event planned/active. |
| `GET /events?after=uuid&programId=uuid` | `{canManage,entries,next}` dengan maksimum 20 baris. Filter program opsional. Entry memuat id, programId, programName, programStatus, name, description, venue, startsAt, endsAt, status, version. Cakupan event/divisi hanya membaca event persis miliknya. |
| `POST /events` | `{id,programId,name,description,venue,startsAt,endsAt}`. Program harus di workspace yang sama dan masih terbuka. Otomatis membuat scope IAM event; tidak mengklaim ID scope lama. |
| `PATCH /events/:id` | `{name,description,venue,startsAt,endsAt,status,version}`. Program induk harus masih terbuka. Program/ID/workspace tidak dapat diganti. Nama scope IAM mengikuti rename. |

Nama 1–160 karakter, deskripsi 0–2000, venue 0–160; tanggal ISO UTC presisi milidetik, selesai > mulai. Status planned → active atau cancelled; active → completed atau cancelled; perubahan data pada status terbuka diizinkan. Status akhir tidak bisa dibuka kembali. 201 create, 200 replay payload identik oleh aktor asal pada versi awal, 204 update, 400 input invalid, 413/415 body invalid, 404 role/scope/target tidak tersedia, 409 versi/status/ID konflik. Tidak ada delete, bulk, publikasi, GIS, agenda otomatis, persetujuan domain atau pencabutan mandat otomatis.

### Struktur kepanitiaan

| Endpoint | Hasil |
| --- | --- |
| `GET /events/:id/committee/divisions?after=…` | `{canManage,invitationRole,entries,next}` dengan `{id,name,version}` divisi yang terjangkau. `invitationRole` berisi jabatan yang dapat diundang pada event terbuka, atau `null`. |
| `POST /events/:id/committee/divisions` | `{id,name}` dengan UUID dari klien. Membuat divisi IAM dan audit dalam satu statement. Respons 201 untuk pembuatan dan 200 untuk pengulangan identik oleh mandat asal saat divisi masih di versi pertama dan event terbuka. |
| `PATCH /events/:id/committee/divisions/:divisionId` | `{name,version}`. Respons 204 memperbarui nama IAM dan audit. ID scope yang sama tetap dipakai oleh mandat dan undangan. |
| `GET /events/:id/committee/members?after=…&divisionId=…` | `{entries,next}` dengan `{mandateId,email,role,divisionName,expiresAt}` dari mandat aktif. `divisionId` opsional mempersempit hasil. |
| `GET /events/:id/committee/history?after=…` | Riwayat mandat event final, khusus owner/assistant workspace. Setiap entri menambahkan `startsAt` dan `revokedAt` ke data anggota. |
| `POST /events/:id/committee/invitations` | `{email,membershipExpiresAt,divisionId}`. Server menentukan jabatan dari mandat aktif dan menetapkan event dari path. `divisionId` wajib untuk ketua divisi yang diundang oleh ketua pelaksana, dan `null` pada undangan lain. Respons 201 memuat tautan sekali pakai dalam bentuk token, `id`, `expiresAt`, dan `membershipExpiresAt`; penerimaan memakai `/api/v1/auth/invitations/accept`. Konflik masa mandat, cakupan divisi, duplikasi undangan, atau event/program final menghasilkan 409. |

Daftar memakai prefix PORA, maksimal 20 entri per halaman, dan `next` diteruskan sebagai `after`. Nama divisi bernilai `null` untuk jabatan tingkat event. Filter divisi yang tidak terlihat menghasilkan daftar kosong. Mutasi mengikuti aturan same-origin JSON PORA dengan nama hasil trim 1–160 karakter. Versi basi, nama yang sama pada perubahan, duplikasi ID atau status event/program final menghasilkan 409. Mandat atau target di luar izin menghasilkan 404.

`POST /events` dan `PATCH /events/:id` menerima `locationId` opsional dari katalog sintetis. `null` menghapus pemetaan saat edit, sedangkan penghilangan field pada PATCH mempertahankan nilai lama. `GET /events` mengembalikan `locationId` untuk event berlokasi yang boleh dilihat. Status event final menutup mandat dan undangan yang masih berlaku dalam transaksi yang sama.

## Keuangan V0.5

Prefix `/api/v1/finance/:mandateId` berlaku bagi pimpinan dan bendahara workspace. `GET /events` memuat pilihan event. `GET /entries` dan `GET /budgets` memakai `eventId` opsional, cursor `after`, serta hasil maksimal 20 baris. Buku tanpa `eventId` adalah buku organisasi. Saldo menghitung transaksi disetujui/direkonsiliasi, dan realisasi RAB menghitung pengeluaran pada buku yang sama.

`POST /entries` menerima `id`, `eventId`, `direction`, `amountIdr`, `occurredOn`, dan `memo`. `POST /budgets` menerima `id`, `eventId`, `label`, `quantity`, dan `unitPriceIdr`. Jumlah dan total memakai rupiah bulat. `PATCH /entries/:id` dan `PATCH /budgets/:id` menerima `action`, `version`, dan `note`. Aksi `approve` dan `reject` berlaku untuk pengajuan tertunda. Aksi `reconcile` berlaku pada transaksi disetujui dengan referensi bukti manual. Penolakan juga memerlukan catatan. Setiap keputusan memerlukan identitas berbeda dari pengaju. Konflik isi, versi atau aksi menghasilkan 409. Cakupan luar workspace menghasilkan 404.

## Sekretariat V0.5

- `GET /api/v1/secretariat/:mandateId/letters` membaca register berpaginasi. `POST` mencatat satu surat dengan UUID dan referensi unik per arah di workspace.
- `GET /api/v1/secretariat/:mandateId/assignees` memberi pimpinan opsi PA aktif berpaginasi.
- `POST /api/v1/secretariat/:mandateId/letters/:id/assign` dan `POST /api/v1/secretariat/:mandateId/letters/:id/archive` memakai versi terakhir. Disposisi membutuhkan mandat PA tujuan dan instruksi. Surat arsip bersifat read-only.

## LPJ PORA V0.5

- `GET /api/v1/pora/:mandateId/events/:id/report` membaca laporan event selesai dan kemampuan edit/pengesahan. Event di luar workspace atau belum selesai memberi 404.
- `PUT` pada path yang sama menyimpan hasil kegiatan, evaluasi, dan tindak lanjut. Gunakan versi 0 untuk draf baru dan versi terakhir untuk mengedit.
- `POST /api/v1/pora/:mandateId/events/:id/report/approve` memakai versi terakhir untuk mengesahkan. Versi basi, laporan final, dan operasi tanpa kewenangan pada event yang terlihat memberi 409. Daftar program memuat `finalReports`.

Pengesahan LPJ baru mengisi `finance` untuk pembaca dengan mandat pimpinan aktif. Objek ini memuat `approvedBudget`, `acceptedIncome`, `acceptedExpense`, `reconciledExpense` sebagai rupiah integer dalam string desimal, dan `capturedAt` dalam UTC. Pembaca PA, draf, dan LPJ yang sudah final sebelum migrasi menerima `finance: null`.

`POST /api/v1/pora/:mandateId/events/:eventId/report/pdf` menerima versi final dalam `version`. PDF memuat narasi dan hanya untuk mandat pimpinan menyertakan snapshot yang tersedia. Unduhan diperiksa ulang, diaudit, menggunakan `no-store`, dan mengembalikan 409 untuk versi yang belum final atau berbeda. Karakter yang tidak didukung font PDF memberi 422.

## Ekspor buku kas V0.5

`POST /api/v1/finance/:mandateId/entries/export` menerima `eventId` (null untuk organisasi) dan interval inklusif `start`/`end` dalam format tanggal ISO. CSV hanya mencakup transaksi disetujui atau direkonsiliasi dalam buku terpilih. Respons lampiran memakai `no-store`. Lebih dari 1.000 baris memberi 422 tanpa data parsial. Mandat atau buku yang tidak dapat diakses memberi 404, dan ekspor yang disiapkan dicatat di D1.

## Pusat Dokumen V0.5

- `GET /api/v1/secretariat/:mandateId/documents?kind=document|template` memberi daftar metadata dan cursor. `POST` membuat dokumen/template dengan UUID atau menyalin versi template tertentu dengan `source.id` dan `source.version`. Pembuatan ulang identik oleh mandat yang sama idempoten.
- `GET /documents/:id` pada base yang sama memberi versi terbaru. Parameter `version` memilih riwayat tertentu. `GET /documents/:id/history` memakai cursor numerik `before`. `PATCH /documents/:id` menyimpan revisi dengan versi yang diharapkan.
- `POST /documents/:id/finalize` dan `POST /documents/:id/pdf` menerima `version`. PDF hanya dibuat untuk versi final, memakai karakter yang didukung font Helvetica/WinAnsi, dan menghasilkan 422 untuk karakter yang tidak didukung. Semua respons privat memakai `no-store`.

## Bukti transaksi privat V0.5

- `GET /api/v1/finance/:mandateId/entries/:id/proof` memberi metadata satu bukti pengeluaran dan kemampuan unggah/unduh tanpa key R2. `POST` menerima satu bagian multipart `file`, PDF/JPEG/PNG hingga 5 MiB. Pengaju aktif dapat mengunggah sebelum rekonsiliasi. Pengulangan identik setelah penyimpanan mendapat 204, penggantian file mendapat 409.
- `GET /api/v1/finance/:mandateId/entries/:id/proof/download` mengirim lampiran privat dengan `no-store` setelah memeriksa integritas dan mencatat akses di D1. Mode produksi tidak membuka akses byte melalui binding pengembangan. Jika penyimpanan tidak tersedia, unduhan mengembalikan 503 untuk bukti yang berhak diakses.

## Penggantian biaya V0.5

- `GET/POST /api/v1/finance/:mandateId/reimbursements` membaca klaim milik identitas aktif atau membuat klaim baru. `GET /reimbursements/events` dalam lingkup yang sama memberi opsi event. PA dapat mengunggah dan membaca bukti pengeluarannya melalui endpoint bukti biasa.
- Pemeriksa memutuskan melalui endpoint transaksi yang sudah ada. Untuk klaim yang telah disetujui, `reconcile` menerima `paidOn` yang berada antara tanggal biaya dan tanggal saat ini (UTC) serta referensi pembayaran. Buku kas, ekspor, dan realisasi menghitung klaim hanya setelah pembayaran dicatat. Tanggal ekspor klaim memakai tanggal pembayaran.

## Lingkup RAB V0.5

`GET /api/v1/finance/:mandateId/budget-scopes` memberi pilihan program. Dengan `eventId`, respons berisi opsi divisi event. `GET /budgets`, `POST /budgets` dan `POST /budgets/export` menggunakan lingkup opsional `programId`, `eventId`, dan `divisionId`. Program dan event saling eksklusif. Divisi selalu milik event terpilih. Ekspor CSV privat diaudit dan dibatasi 1.000 baris. `POST /entries` menerima `divisionId` hanya pada pengeluaran event.

## Lampiran dokumen dan LPJ V0.5

- Tambahkan `/attachments?version=<nomor>` pada URL dokumen atau LPJ. `GET` memberi daftar metadata tanpa key R2. `POST` menerima multipart `file` dan UUID stabil `id` untuk pengulangan identik. File PDF/PNG/JPEG/TXT maksimal 5 MiB dan maksimal delapan per arsip.
- `/attachments/:attachmentId/download?version=<nomor>` memberi lampiran privat dengan `no-store`. Izin diperiksa ulang setelah SHA-256 cocok. Versi hanya dapat membaca lampiran dari versi tersebut dan versi sebelumnya. LPJ memakai versi aktif. File hanya tersedia pada penyimpanan pengembangan.

## Pemisahan buku kas V0.5

Daftar transaksi, pembuatan transaksi, dan ekspor buku kas menerima `book` dengan nilai `organization` (default), `personal`, `merchandise`, atau `aid`. Hanya organisasi menerima event atau divisi. Jurnal pribadi langsung tercatat bagi subjek pimpinan yang membuatnya. Merchandise dan dana bantuan mengikuti persetujuan serta rekonsiliasi buku kas bersama. Ekspor menyimpan jenis buku pada audit.

## CMS privat V0.6

`GET/POST /api/v1/cms/:mandateId/drafts`, `PATCH /drafts/:id`, `POST /drafts/:id/submit`, dan `POST /drafts/:id/decision` di bawah prefix CMS. Mandat workspace aktif milik Pimpinan/PA dapat melihat draf workspace-nya; mandat event/divisi dan peran lain tidak dapat membaca. PA membuat draf (UUID, slug unik per workspace, judul maksimal 120, teks maksimal 4000) dan hanya subjek pembuat yang mengubah atau mengajukan. Pimpinan dengan subjek berbeda memutuskan; alasan maksimal 500 dan wajib untuk permintaan revisi. PUT/DELETE, publikasi dan rute public-web tidak disediakan.

Daftar memakai cursor UUID dengan maksimal 20 entri. Pembuatan menghasilkan 201, replay identik oleh mandat asal pada versi pertama 200, mutasi 204. Body bukan JSON ditolak 415; validasi 400, ukuran 413, tidak terautentikasi 401, asal mutasi salah 403, scope tersembunyi 404, versi/status/slug bentrok 409. Setiap perubahan menambah revisi dan menyimpan mandat aktor dalam transaksi yang sama. Persetujuan mengunci draf; status internal `approved` bukan terbit. Teks dirender sebagai teks biasa.

### Ekspor snapshot CMS demo

`POST /api/v1/cms/:mandateId/drafts/:id/export-demo` dengan `{version}` hanya tersedia di mode development dengan `ENABLE_DEMO=true`. Asal yang sama, sesi dan mandat workspace Pimpinan aktif wajib. Mengembalikan attachment JSON v1 berisi `schema`, `slug`, `title` dan `content` dari versi terakhir yang disetujui. Versi lama, status belum disetujui, target lintas-workspace dan mode non-demo menghasilkan 404. D1 mencatat ID ekspor, versi dan mandat tanpa menyalin teks ke tabel audit. Ekspor tidak melakukan publikasi; import/remove pada demo Worker adalah operasi operator lokal terpisah.

## Perdagangan simulasi V0.6

- `GET /api/v1/commerce-demo/:mandateId` memberi 20 kartu dan 20 pesanan terbaru dalam workspace. Hanya mandat Pimpinan/PA workspace aktif. Seluruh endpoint tertutup kecuali `APP_MODE=development` dan `ENABLE_DEMO=true`.
- `POST /gifts` menerbitkan kartu simulasi oleh Pimpinan dengan `{id,credits}` (UUID, 25/50/100 kredit sintetis). `POST /orders` oleh Pimpinan/PA menerima `{id,giftId,items}`; satu sampai tiga SKU yang berbeda dan jumlah 1–5 per SKU. Harga ditetapkan server dari katalog polos; payload tidak menerima harga dari klien. Jika dipilih, satu gift card harus mencukupi total penuh; tanpa kartu, pesanan hanya dicatat sebagai simulasi. Tidak ada pembayaran, pengiriman fisik, voucher riil, atau saldo keuangan.
- Mutasi memerlukan origin sama, JSON maksimal 4 KiB, dan sesi aktif. 201 baru, 200 pengulangan payload identik oleh mandat asal, 400 input salah, 401 sesi hilang, 403 origin tidak cocok, 404 di luar mode/scope, 409 ID bentrok atau kartu tidak tersedia/saldo kurang, 413 ukuran dan 415 tipe media. Urutan item diabaikan saat replay. Simpan selalu dengan UUID yang sama bila hasil percobaan belum pasti. Unit kredit tidak mempunyai nilai tukar.

## Web Push V0.7 (simulasi dan adaptor development)

`/api/v1/push-demo` hanya aktif dalam mode development dengan `ENABLE_DEMO=true` dan `ENABLE_PUSH_SIMULATION=true`. Sesi Access lokal dan mandat aktif wajib. `GET/PUT/DELETE /device` membaca, mendaftarkan, atau mencabut ID perangkat UUID yang diikat ke sesi. `PUT /preferences` mengatur kategori akses, tugas, persetujuan, agenda lokal dan briefing harian, jam tenang, offset menit perangkat, dan menit briefing lokal. Default kategori mati. `POST /open` menerima tag buram dari klik notifikasi dan hanya mengembalikan tujuan generik agenda/inbox bila sesi/perangkat/pengiriman dan akses sumber masih sesuai. Tag tidak ada di query parameter maupun detail payload yang ditampilkan.

`GET/PUT /browser` tersendiri dan hanya aktif saat adaptor nyata development dikonfigurasi. GET mengembalikan kunci publik VAPID serta status tautan, tidak pernah kunci privat. PUT menerima subscription dari aksi izin perangkat, dengan pemeriksaan scheme, host/path provider dan format kunci. DELETE tersedia untuk mencabut dari perangkat yang sama walau adaptor dinonaktifkan. Mutasi hanya same-origin dan JSON terbatas. Pengiriman internal melalui Cron D1; tidak ada endpoint publik untuk memicu kirim.

## Pencarian subkonsep dokumen (rehearsal, V2-10)

Rute lokal `GET /api/v1/workspaces/:workspaceId/mandates/:mandateId/document-concepts` masih tidak dipasang pada Worker. Tambahkan `includeNarrower=yes` bersama `concept` untuk mencari konsep tepat dan turunannya (maksimal dua tingkat) pada taksonomi rehearsal tertutup. Setiap dokumen muncul satu kali; label tepat diutamakan, lalu turunan terdekat. Pada opt-in, entri memberi `match: { label, relation: "exact" | "narrower" }`. Tanpa opt-in, bentuk lama dan pencarian tepat tetap berlaku. `next` tetap cursor ID pada filter yang sama, bukan urutan relevansi. Cakupan menjadi parsial bila dokumen yang mungkin cocok belum berlabel dikenal pada versi yang dipilih.

Pencarian tetap hanya dari versi terkini yang lolos RLS dokumen *dan* grant mandat persis. Tidak mengembalikan isi, lampiran, judul, identitas peninjau atau referensi internal. Tidak ada model AI, penyedia eksternal, perubahan kebijakan, migrasi yang diterapkan, ataupun aksi tulis. Taksonomi dan tata kelola operasional masih menunggu gerbang yang tercatat.

## Pratinjau Google Calendar seharian (V1-05)

Gunakan `POST /api/v1/workspaces/:workspaceId/integrations/google/changes/pull?previewAllDay=yes` dari origin yang sama, dengan sesi dan pin kalender sekunder yang persis. Opt-in tidak membuat permintaan Google tambahan. Tanpa pin, opt-in ditolak (400) sebelum provider dipanggil. Hanya respons halaman terakhir dapat berisi `allDayPreview: [{ title, startDate, endDateExclusive }]`; tanpa opt-in bentuk lama tetap. Mask field konsisten antarhalaman dalam sinkronisasi yang sama. Tanggal akhir eksklusif; front end menampilkan sampai tanggal sebelumnya. Hasil tidak disimpan atau diimpor, tidak memuat ID provider, dan tidak mengubah jadwal Google atau agenda ruang kerja. Acara privat, berulang dan bertipe tidak didukung dikecualikan. Ini belum dukungan impor acara seharian permanen.

[Kontrak rehearsal Calendar date-only dan pembagian kepemilikan](CODEX_FRONTEND_API_HANDOFF.md). Rute lama tetap kompatibel.

Kontrak hasil integrasi Calendar terbaru dan batas rilis: [handoff frontend–backend](CODEX_FRONTEND_API_HANDOFF.md). Rute impor bertimestamp lama tetap memakai bentuk asli.

[Kontrak impor permanen kejadian berulang](CODEX_FRONTEND_API_HANDOFF.md) dipisah dari pratinjau baca-saja dan tetap hanya tersedia pada konstruktor PostgreSQL loopback yang diaktifkan eksplisit.

[Discovery dan impor permanen seri seharian Calendar](CODEX_FRONTEND_API_HANDOFF.md): rute development loopback opt-in, tanpa perubahan bentuk endpoint timed sebelumnya.
