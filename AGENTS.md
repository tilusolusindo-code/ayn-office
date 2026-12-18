# AYN Office

- Saat menerima “Lanjutkan”, mulai dari [docs/HANDOFF.md](docs/HANDOFF.md). Baca dokumen terkait milestone aktif dan pertahankan pekerjaan yang sudah ada.
- Selesaikan pekerjaan yang berkaitan dalam milestone aktif dalam eksekusi yang sama. Simpan checkpoint teruji, lalu lanjutkan sesuai kapasitas. Jalankan pemeriksaan terarah dan regresi pada akhir milestone atau saat mengubah fondasi bersama.
- Simpan seluruh hasil di repository ini. Infrastruktur dan akun aplikasi harus independen. Jangan ubah proyek lain atau situs resmi.
- Gunakan Cloudflare dan `cf`. Periksa kuota akun dan biaya sebelum provisioning. Jangan aktifkan layanan berbayar tanpa persetujuan. Target migrasi yang disetujui adalah Supabase PostgreSQL dan Storage pada proyek pribadi khusus AYN Office. Pertahankan D1 dan R2 hingga cutover terverifikasi.
- Gunakan data sintetis. Terapkan default deny dan otorisasi server untuk semua lingkup privat. Jangan hubungkan Worker website publik ke D1 privat.
- Perbarui handoff, kontrak, dan kebijakan terkait ketika perilaku berubah. Catat perintah, hasil, dan cek yang masih tertunda.
