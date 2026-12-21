# Keputusan hosting scanner privat · target Rp0

**Keputusan terbaru:** ClamAV privat tetap opsi untuk profil yang membutuhkannya, bukan syarat tahap awal teks pasif. [Kebijakan pengganti dan kontrol kompensasi](PASSIVE_ATTACHMENT_GATEWAY_2026-12-20.md). Penilaian opsi di bawah dipelihara sebagai jalur opsional, bukan permintaan membuat host.

**Tidak ada host production yang sudah tervalidasi.** ClamAV native dan
gateway lolos dengan fixture lokal; itu bukan pembuktian uptime, definisi
resmi segar, tagihan, atau koneksi staging. Tidak ada signup, upgrade,
provisioning, tunnel baru, atau file pengguna yang dikirim.

| Opsi | Keputusan |
| --- | --- |
| Host Linux yang sudah dikelola dan tetap menyala + Tunnel/Access | **Pilihan pertama.** Dapat tidak menambah tagihan hosting jika kapasitas, koneksi dan biaya tambahan listrik/traffic memang terkonfirmasi. Butuh mesin terisolasi minimal 4 GiB RAM efektif untuk daemon + gateway, ruang signature 5 GiB, Node 24, definisi resmi dan firewall. Tunnel hanya membawa koneksi; bukan mesin antivirus. Gunakan hostname terpisah khusus Service Auth. [ClamAV](https://docs.clamav.net/) · [Tunnel](https://developers.cloudflare.com/tunnel/) · [Service Auth](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/) |
| Oracle OCI Ampere A1 **Always Free** | Kandidat staging bila sudah ada tenancy Free dan kapasitas tersedia. Oracle saat diperiksa mencantumkan total 1.500 OCPU-jam dan 9.000 GB-jam per bulan; satu VM 1 OCPU/6 GB untuk 31 hari memakai 744 OCPU-jam dan 4.464 GB-jam sebelum pemakaian akun lain. Periksa region asal, label Always Free, boot volume, akses egress, biaya jaringan, dan tersedianya ARM64. Oracle bisa menarik kembali instance idle; jangan jadikan satu-satunya host produksi. Jika belum punya akun, signup dapat memerlukan verifikasi kartu/hold. Tidak ada tenancy atau tagihan pengguna yang telah diperiksa. [Kuota dan idle reclamation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) · [Verifikasi signup](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm) |
| Cloudflare Workers Free / Containers | Worker hanya 128 MB per isolate, jauh di bawah kebutuhan database ClamAV standar. Containers memerlukan Workers Paid. Jangan upgrade. [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) · [Containers pricing](https://developers.cloudflare.com/containers/platform/pricing/) |
| Google Compute Engine Free e2-micro / OCI AMD micro | Varian standar hanya 1 GB RAM, tidak memenuhi baseline ClamAV. Jangan menganggap ukuran custom atau layanan jaringan tambahan ikut gratis. [Google Free Tier](https://docs.cloud.google.com/free/docs/free-cloud-features) · [Ukuran Google](https://docs.cloud.google.com/compute/docs/general-purpose-machines) · [Ukuran OCI](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) |
| Komputer Dot / laptop yang tidak selalu menyala | Boleh untuk fixture lokal, bukan host production terverifikasi. Komputer Dot hanya alat kerja; preflight lokal belum menemukan daemon berdefinisi resmi dan direktori signature yang memenuhi syarat. Laptop pribadi tidak diasumsikan terhubung, berdedikasi, atau beroperasi terus. |

### Pemeriksaan awal pada calon host (baca-saja)

Jalankan `node tools/attachment-scanner/host-preflight.mjs` **pada host
yang sudah diizinkan** dengan `AYN_SCAN_SIGNATURE_DIR` (direktori signature),
`AYN_SCAN_CLAMD_PORT` (loopback), dan `AYN_SCAN_APPROVED_ENGINE` (versi yang
dipin). Tidak perlu nilai secret. Periksa platform Linux x64/ARM64, Node,
batas RAM efektif, disk bebas, dan status daemon/definisi. Output hanya kode
kesiapan; tidak membaca file pengguna, menulis konfigurasi, atau membuka
port. Dua tes lokal lulus; hasil hijau tidak mengesahkan biaya atau uptime.

### Sebelum mengatakan siap

1. Pastikan kepemilikan dan biaya tambahan nol, uptime yang cocok, isolasi
   dari Rekhastha/layanan lain, tempat pemrosesan yang disetujui, operator
   cadangan, pemantauan, dan cara menangani host tidak tersedia.
2. Pasang hanya konektor private yang disetujui: gateway dan clamd tetap
   loopback, Access **Service Auth** khusus identitas mesin, tanpa bypass
   publik, secret staging/production terpisah. Jangan gunakan quick tunnel
   atau layanan scan publik untuk dokumen.
3. Jalankan uji staging sintetis dengan definisi resmi: clean, canary,
   timeout, definisi usang, isolasi, audit, dan waktu terburuk saat reload.
   Upload production tetap tertutup sampai provenance, ACL, penanganan
   objek yatim dan prosedur rollback juga lulus. Lihat
   [rancangan gateway](PRIVATE_SCANNER_SIDECAR.md).
