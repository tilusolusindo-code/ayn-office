# AYN Office V1–V3 · satu daftar tindakan manual

Ini daftar keputusan/pengujian yang belum bisa dibuktikan secara mandiri. Bukan permintaan untuk membuka production. Jangan kirim password, OTP, OAuth secret, VAPID private key, token, dokumen asli, atau dump di chat.

| Prioritas | Yang dibutuhkan | Bukti agar lulus |
| --- | --- | --- |
| Retest Android + UAT visual iPhone | Lanjutkan daftar [retest HP](V2_V3_STAGING_UAT_2026-12-20.md). Catat build dan temuan; cek terutama bar OS pada dua tema, scroll saat keyboard terbuka, indikator tanggal WIB dan filter Tugas. | Catatan fisik per perangkat. Tidak perlu mengulang instalasi PWA atau Storage bila tak ada regresi. |
| Google Calendar staging | Konfirmasi akun sintetis dengan izin staging yang sudah sesuai mandat dan klien OAuth web khusus staging, kalender uji kosong serta consent/disconnect pemilik. | Bukti callback, sinkronisasi, duplikasi, kegagalan dan pencabutan sesuai [runbook](V1_PROVIDER_OPERATOR_RUNBOOK.md). |
| Push di HP | Tetapkan jendela uji WIB maksimal 60 menit. Android dan iPhone memakai build terpasang; secret hanya di penyedia. | Bukti delivery tunggal, jam tenang, retry/opt-out dan penghentian Cron setelah uji. |
| Scanner privat & siklus dokumen | Konfirmasi apakah tersedia host Linux privat Rp0 yang hidup 24/7, RAM efektif ≥4 GiB dan ruang ≥5 GiB. Sepakati retensi, legal hold dan pemulihan sebelum unggahan production dipertimbangkan. | Scan nyata dan audit fail-closed. Secure File Gateway Rekhastha hanya gateway, bukan pengganti antivirus; Rekhastha tidak diubah. |
| Cakupan histori / cutover | Konfirmasi sumber kosong per workspace/domain yang boleh dicek baca-saja, atau tentukan ruang lingkup, freeze, sumber data/objek, retensi dan operator. | Bukti restore terpisah, hasil hitung dan integritas yang cocok; tidak ada migrasi data nyata dalam mandat ini. |
| GIS operasional | Konfirmasi wilayah prioritas dan sumber batas resmi yang diperbolehkan untuk dibundel/ditampilkan, dengan tahun, CRS, lisensi, atribusi dan izin redistribusi. | Verifikasi geometri dan sumbernya pada staging sintetis. Versi saat ini membandingkan PORA/Agenda di katalog sintetis, bukan batas resmi. |
| AI, OCR, dan keputusan otomatis | Putuskan apakah model/engine lokal Rp0 boleh dijajaki, tipe dokumen sintetis yang boleh dipakai, definisi KPI dan aturan persetujuan untuk setiap aksi. Jangan kirim naskah privat ke provider. | Evaluasi output, provenance, cakupan mandat, pembatasan data, biaya, dan audit. Tidak ada model atau otomasi aksi yang aktif saat ini. |
| Production | Tetap **NO-GO**. Tidak ada tindakan production, resource berbayar atau migrasi nyata. | Persetujuan terpisah setelah semua bujet, kontrol, backup/rollback dan UAT tersedia. |

Bukti mandiri pada kandidat ini: draf tindak lanjut eksplisit dan replay identik, pencarian teks pada versi yang sedang dibuka, komparasi cakupan kedua sumber peta, pembukaan detail yang diperiksa kembali menurut mandat, dan filter tenggat mandat langsung. [Roadmap](V2_V3_PRODUCT_ROADMAP.md) tetap menentukan cakupan yang belum selesai; [checklist teknis V1](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md) berisi langkah operator.
