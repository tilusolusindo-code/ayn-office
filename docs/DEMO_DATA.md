# Data demo dan latihan pemulihan

Pengelola V0.7 hanya untuk operator lokal. Miniflare membuka D1 dan R2 simulasi terpisah di `.cloudflare/ayn-v07-synthetic/` (diabaikan Git), tanpa konfigurasi cloud, kredensial, endpoint publik, atau akses ke penyimpanan Office biasa. Jangan masukkan data pengguna asli. Mode demo aplikasi tetap ditolak di production.

| Perintah | Hasil |
| --- | --- |
| `pnpm demo:local plan` | Preview tabel, jumlah dan ID batch; tidak membuka database. |
| `pnpm demo:local seed` | Satu workspace khusus, dua identitas `example.invalid` tanpa sesi/token, mandat, agenda, tugas, program/event, draf CMS dan gift card sintetis. Satu fixture pemulihan R2 terpisah. |
| `pnpm demo:local status` | Status batch dan fixture tanpa mencetak isi atau kredensial. |
| `pnpm demo:local backup` | Ekspor batch bawaan yang belum diubah ke JSON lokal; tidak menimpa file backup lama. |
| `pnpm demo:local clean` | Hapus hanya seed yang cocok, termasuk audit domain yang dihasilkan dan fixture R2. Pertahankan audit operator dan backup JSON. |
| `pnpm demo:local restore` | Pulihkan backup sintetis yang persis sesuai ke penyimpanan yang sama. Tidak menerima input dari database aplikasi atau file arbitrer. |
| `pnpm demo:local rehearse` | Buat sumber dan target sementara terpisah, backup → restore → bandingkan isi → cleanup, lalu buang state latihan. |

ID batch dan entitas stabil. Hasil seed dapat diputar ulang tanpa duplikasi, draf tidak otomatis diterbitkan, dan tidak ada akun yang dapat login hanya karena seed dijalankan. Tool menolak tabrakan ID, isi seed yang berubah, relasi yang menghalangi cleanup dan fixture R2 yang tidak cocok. Audit operasi menyimpan jenis tindakan, batch dan waktu, bukan rahasia. D1 dan R2 tidak berbagi transaksi: jalankan ulang seed jika D1 cocok tetapi fixture hilang; jika cleanup D1 ditolak, fixture dikembalikan. Jangan menjalankan dua operator paralel pada state yang sama.

Ini latihan pemulihan **batch tetap sintetis**, bukan backup atau restore D1/R2 produksi. State terpisah ini tidak otomatis ditampilkan oleh Worker Office biasa. Latihan lintas akun / staging dengan Cloudflare Access tetap merupakan pekerjaan rilis terpisah.
