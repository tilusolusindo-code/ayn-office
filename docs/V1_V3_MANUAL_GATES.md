# AYN Office V1–V3.3 · daftar tindakan manual

Ini daftar keputusan/pengujian yang belum bisa dibuktikan secara mandiri. Bukan permintaan untuk membuka production. Jangan kirim password, OTP, OAuth secret, VAPID private key, token, dokumen asli, atau dump di chat.

| Prioritas | Yang dibutuhkan | Bukti agar lulus |
| --- | --- | --- |
| Retest fisik Android + iPhone | [UAT fisik](V1_V3_PHYSICAL_UAT_2026-12-20.md). Android: bar sistem pada dua tema dan indikator Desember pada filter Ruang kerja. iPhone: koreksi tanggal/tenggat, fokus dan tipografi. Catat label build aktual di Keamanan dan bantuan. | Bukti fisik sesudah koreksi. Jangan ulang instalasi, Storage, scroll keyboard yang lulus, atau aksi simpan/keputusan tanpa regresi. |
| RBAC/E2E dengan dua identitas sintetis | Verifikasi satu pemilik dan satu akun uji terpisah dengan mandat minimum pada staging; jangan perluas Access tanpa otorisasi. | Bukti login, hak sesuai peran, penolakan lintas workspace, dan pencabutan sesi/mandat; redirect anonim bukan bukti ini. |
| Google Calendar staging | Konfirmasi akun sintetis dengan izin staging yang sudah sesuai mandat dan klien OAuth web khusus staging, kalender uji kosong serta consent/disconnect pemilik. | Bukti callback, sinkronisasi, duplikasi, kegagalan dan pencabutan sesuai [runbook](V1_PROVIDER_OPERATOR_RUNBOOK.md). |
| Push di HP | Tetapkan jendela uji WIB maksimal 60 menit. Android dan iPhone memakai build terpasang; secret hanya di penyedia. | Bukti delivery tunggal, jam tenang, retry/opt-out dan penghentian Cron setelah uji. |
| Scanner privat & siklus dokumen | Konfirmasi apakah tersedia host Linux privat Rp0 yang hidup 24/7, RAM efektif ≥4 GiB dan ruang ≥5 GiB. Sepakati retensi, legal hold dan pemulihan sebelum unggahan production dipertimbangkan. | Scan nyata dan audit fail-closed. Secure File Gateway Rekhastha hanya gateway, bukan pengganti antivirus; Rekhastha tidak diubah. |
| Cakupan histori / cutover | Konfirmasi sumber kosong per workspace/domain yang boleh dicek baca-saja, atau tentukan ruang lingkup, freeze, sumber data/objek, retensi dan operator. | Bukti restore terpisah, hasil hitung dan integritas yang cocok; tidak ada migrasi data nyata dalam mandat ini. |
| V3.1 · sumber GIS resmi | Konfirmasi wilayah, dataset/otoritas, tahun, tanggal berlaku, CRS, lisensi/atribusi, pengesah versi resmi, izin agregat dan aturan sel kecil. Tanpa DPT individu. | Validasi sumber, geometri dan rekonsiliasi agregat; versi sementara tetap berlabel. Replay dan komparasi sintetis tidak menunggu. |
| V3.2 · operasi nyata | Tetapkan mandat per kampanye dan otorisasi sumber/bukti nonpersonal sebelum data nyata. | Workflow, coverage dan deduplikasi diuji sintetis lebih dulu. Ukur aktivitas, bukan preferensi politik. |
| V3.3 · KPI dan laporan nyata | Setujui definisi, sumber, baseline/target indikator, hak divisi, peninjau dan pengesah laporan. | Audit snapshot dan rekonsiliasi PDF/Excel pada sumber yang sama. Simulasi tidak menunggu keputusan ini. |
| AI, OCR, dan keputusan otomatis | Putuskan apakah model/engine lokal Rp0 boleh dijajaki, tipe dokumen sintetis yang boleh dipakai, definisi KPI dan aturan persetujuan untuk setiap aksi. Jangan kirim naskah privat ke provider. | Evaluasi output, provenance, cakupan mandat, pembatasan data, biaya, dan audit. Tidak ada model atau otomasi aksi yang aktif saat ini. |
| Production | Tetap **NO-GO**. Tidak ada tindakan production, resource berbayar atau migrasi nyata. | Persetujuan terpisah setelah semua bujet, kontrol, backup/rollback dan UAT tersedia. |

Bukti mandiri pada kandidat ini: draf tindak lanjut eksplisit dan replay identik, pencarian teks pada versi yang sedang dibuka, komparasi cakupan kedua sumber peta, pembukaan detail yang diperiksa kembali menurut mandat, dan filter tenggat mandat langsung. [Roadmap](V2_V3_PRODUCT_ROADMAP.md) tetap menentukan cakupan yang belum selesai; [checklist teknis V1](V1_DESIGN_LOCK_RELEASE_CHECKLIST.md) berisi langkah operator.

Analitik 03.00 WIB → laporan 06.00 WIB tidak memerlukan aktivasi cloud untuk uji fixture. Uji retry dan kegagalan terlebih dahulu; jangan pakai Cron Push dan verifikasi isolasi serta biaya Rp0 sebelum staging.
