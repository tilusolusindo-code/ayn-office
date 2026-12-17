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
