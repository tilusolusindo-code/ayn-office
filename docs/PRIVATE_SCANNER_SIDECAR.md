# Scanner privat AYN Office · bukti lokal, belum aktif

Jalur usulan tanpa vendor scan tambahan: Worker → hostname scanner terpisah
yang dilindungi Cloudflare Access Service Auth/Tunnel → gateway Node dan
ClamAV di host Linux milik operator yang sudah tersedia. Gateway dan daemon
hanya mendengar di loopback; jangan meneruskan port clamd. Tunnel bukan
mesin yang menjalankan antivirus. Tidak ada resource/host/secret yang
dibuat, tidak ada unggahan pengguna yang dipindah, dan belum ada host
always-on yang terverifikasi pada biaya tambahan Rp0. Cloudflare Containers
memerlukan [Workers Paid](https://developers.cloudflare.com/containers/platform/pricing/),
jadi tidak dipilih. Jangan menggunakan quick tunnel publik.

## Kontrol yang diterapkan

- Gateway `tools/attachment-scanner/clamd-private.mjs` membatasi metode,
  path, credential antarlayanan, nonce UUID, ukuran 5 MiB, permintaan
  bersamaan, dan total waktu. clamd dihubungi hanya pada loopback dengan
  protokol [INSTREAM](https://docs.clamav.net/manual/Usage/ClamdProtocol.html),
  bukan dengan path yang dikirim pengguna. Balasan check hanya berisi
  versi protokol, verdict, nonce, ukuran, dan SHA-256; tidak ada nama file,
  identitas, isi dokumen, atau nama signature pada log.
- Mode jalan memerlukan versi engine yang dipilih dan database yang
  dilaporkan tidak lebih tua dari 48 jam, memakai UTC. Jawaban controller
  yang ambigu, signature kedaluwarsa, paket hanya berisi canary, mismatch
  versi, deadline, atau kegagalan native tidak menerbitkan verdict clean.
  Administrator tetap harus memasang paket yang diverifikasi, menjalankan
  FreshClam resmi, memverifikasi sumber signature dan memonitor update;
  hasil perintah VERSION hanya bukti database yang dilaporkan oleh daemon
  lokal, bukan pengganti verifikasi rantai pasokan.
- Transport Worker `apps/api/src/private-attachment-scanner-transport.ts`
  hanya menerima request internal dari adapter admission. Tujuan HTTPS
  ditetapkan operator, redirect ditolak, dan hanya body, nonce, credential
  Access serta token internal scanner yang diteruskan. Cookie/identitas
  Office dan nama file dibuang. Ini **belum** diikat ke runtime production.
- Batas ukuran, enkripsi dan limit clamd harus dikonfigurasi ketat
  (`StreamMaxLength 5M`, `MaxFileSize 5M`, `AlertEncrypted yes`,
  `AlertExceedsMax yes`, `MaxScanTime 2500`, `MaxThreads 2`, `MaxQueue 4`);
  ukur beban CPU/memori arsip pada host terisolasi
  dan atur kapasitas agar deadline 4 detik terjaga. Jangan melonggarkan
  limit ketika engine tidak tersedia.

## Validasi dan syarat untuk aktivasi

`node --experimental-strip-types --test tests/attachment-scanner/private-transport.test.mjs`
lulus 2/2. `AYN_TEST_NATIVE_CLAMD=/path/to/clamd node --test tests/attachment-scanner/clamd-private.test.mjs`
lulus 4/4 dengan daemon native ClamAV 1.4.6 dan signature canary lokal:
teks fixture lulus, canary ditolak, dan daemon yang hanya mempunyai fixture
tidak dianggap sehat untuk production. Web transport diuji tiruan, bukan
jalur live atau pemindaian data nyata.

Sebelum aktivasi: tetapkan host yang sudah tersedia tanpa biaya tambahan,
verifikasi outbound Tunnel, Access Service Auth khusus mesin dan tidak
ada allow/bypass publik, simpan secrets terpisah di dashboard/vault, uji
staging dengan signature resmi dan file sintetis, lalu buktikan kontrol
audit/ACL/provenance, retensi, dan rollback. Tetapkan waktu rotasi dan
operator cadangan. Nonaktifkan jalur unggah bila scanner tidak sehat.
Jangan menerapkan proposal SQL lokal atau konfigurasi production sebelum
seluruh gerbang lulus. Tidak ada persetujuan UI atau production yang
disimpulkan dari bukti scanner.

Pemeriksaan baca-saja di akun Cloudflare AYN tidak menemukan nama tunnel
`ayn-office-scanner` atau `ayn-office` yang aktif. Itu tidak membuktikan
semua host/tunnel lain tidak ada; tidak ada provisioning atau perkiraan
biaya host yang belum dikonfirmasi.

Lihat [hasil pemeriksaan opsi hosting dan preflight host](SCANNER_HOSTING_RP0.md).
