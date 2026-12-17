# Demo Data

Belum ada seed, akun, atau publikasi demo. Siapkan workspace demo khusus dengan ID stabil, metadata asal dan `seed_batch_id`. Rancang import idempotent, preview jumlah record, audit, dan cleanup berdasarkan batch dan workspace. Cleanup mencakup relasi, file, undangan, sesi, akun dan snapshot demo dengan tetap menjaga template, konfigurasi dan data lain.

Validasi environment menolak flag demo aktif di mode produksi. Penolakan kredensial dan publikasi demo wajib diuji setelah IAM dan CMS tersedia.
