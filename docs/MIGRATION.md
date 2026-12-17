# Migration

Belum ada migrasi. Saat D1 mulai digunakan, simpan perubahan skema bernomor di `database/migrations` dan uji secara lokal. Pertahankan ID, format waktu, integer uang, serta kontrak HTTP ketika memindahkan penyimpanan. Jalur PostgreSQL memerlukan pemetaan skema, adapter, latihan impor, cek foreign key, hitung record, rekonsiliasi dan rollback. Latih pemulihan sebelum cutover.
