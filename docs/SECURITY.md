# Security

Scaffold lokal menggunakan respons galat generik, header API tanpa cache, CSP untuk build aset, dan arahan noindex. Worker tidak punya binding data. Semua rute API di luar health mengembalikan 404.

Sebelum deployment privat, selesaikan Cloudflare Access, verifikasi JWT Access, invite-only, sesi yang dapat dicabut dan otorisasi aplikasi. Gunakan token undangan acak sekali pakai dengan hash di penyimpanan serta masa berlaku undangan dan mandat terpisah. Uji skenario negatif, termasuk manipulasi ID, pencarian, ekspor dan unduhan.

Simpan rahasia di bindings atau pengelola rahasia. Hindari cache PWA, penyimpanan browser dan logging pada data rahasia. Pisahkan database privat dari deployment website demo.
