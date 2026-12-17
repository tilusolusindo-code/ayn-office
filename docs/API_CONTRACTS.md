# API Contracts

Namespace API awal adalah `/api/v1`. Paket `@ayn/contracts` menyediakan path dan skema respons health untuk API dan frontend.

| Permintaan | Hasil |
| --- | --- |
| `GET /api/v1/health` | 200 dengan `{"status":"ok","appName":"AYN Office"}` |
| Konfigurasi health tidak valid | 503 dengan `{"error":{"code":"unavailable"}}` |
| Path/metode API yang belum terdaftar | 404 dengan `{"error":{"code":"not_found"}}` |

Respons API memakai `Cache-Control: no-store`. Health menunjukkan status runtime scaffold dan tidak memeriksa D1 maupun layanan eksternal.

## Identity and Access

Mutasi membutuhkan header `Origin` yang sama dengan origin aplikasi. Identitas browser berasal dari header `Cf-Access-Jwt-Assertion` yang diteruskan Cloudflare Access. JWT dan cookie sesi dibutuhkan pada pembacaan privat.

| Permintaan | Perilaku |
| --- | --- |
| `POST /api/v1/auth/invitations/accept` | Menukar body JSON `{"token":"…"}` untuk email terverifikasi, lalu mengembalikan 204. Token kedaluwarsa, sudah dipakai atau salah akun menghasilkan 403. |
| `POST /api/v1/auth/session` | Memulai sesi untuk akun dengan mandat aktif dan mengembalikan 204 serta cookie sesi. |
| `GET /api/v1/auth/session` | Mengembalikan email dan paling banyak 100 mandat aktif, termasuk nama lingkup, peran dan waktu kedaluwarsa. |
| `DELETE /api/v1/auth/session` | Mencabut sesi aplikasi dan menghapus cookie dengan respons 204. |
| `GET /api/v1/access/workspaces/:workspaceId?event=…&division=…` | Menguji akses cakupan. ID event wajib jika divisi diberikan. Cakupan yang tidak terjangkau menghasilkan 404, cakupan yang sah menghasilkan 204. |

Identity atau sesi yang tidak valid pada endpoint yang memerlukannya menghasilkan 401. Pengguna Access yang belum mempunyai mandat menerima 403 saat membuka sesi. Respons memiliki header `Cache-Control: no-store`.

## Agenda Executive dan Personal Assistant

Gunakan `/api/v1/workspaces/:workspaceId/agenda` dengan JWT Access dan cookie sesi. Mutasi hanya menerima JSON dari origin aplikasi. Cakupan yang tidak diizinkan menghasilkan 404.

| Permintaan | Perilaku |
| --- | --- |
| `GET /agenda?from=…&to=…` | Mengembalikan `{entries,next}`, maksimal 30 entri per halaman, untuk interval yang beririsan dengan `[from,to)` hingga 32 hari. Jika `next` terisi, kirim kembali rentang yang sama dengan `afterStart=next.start` dan `afterId=next.id`. |
| `GET /agenda/:id` | Mengembalikan satu agenda yang dapat diakses. |
| `POST /agenda` | Membuat agenda dengan `id` UUID klien, `title`, `location`, `notes`, `startsAt`, `endsAt`, dan `visibility`. Ulangan payload yang sama saat versi masih pertama mengembalikan 200 dan ID yang sama. |
| `PATCH /agenda/:id` | Mengubah judul, lokasi, catatan atau jadwal. Wajib mengirim seluruh field tersebut dan `version` yang sedang diedit. |
| `POST /agenda/:id/cancel` | Membatalkan agenda dengan body `{"version":1}` untuk contoh versi pertama. Pembatalan dari versi yang sama aman diulang. |

Contoh waktu kanonis `2027-01-03T09:00:00.000Z`. Akhir harus setelah awal. Mutasi yang berhasil mengembalikan `{id,version}`. Jika versi telah berubah atau agenda dibatalkan, perubahan baru menghasilkan 409. Cakupan `office` dan `principal` dipilih saat membuat agenda. `hasConflict` hanya merepresentasikan agenda aktif lain yang boleh dibaca peminta, dan slot yang hanya bersentuhan di awal atau akhir tidak dianggap benturan.
