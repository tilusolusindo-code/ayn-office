# GIS berversi: pembacaan Worker lokal

Entry point `apps/api/src/postgres-gis-local.ts` hanya untuk rehearsal loopback dengan database sintetis terpisah. Worker staging standar dan profil production tidak memasang route ini. Dilarang memilih entry point atau fixture SQL ini untuk build/deploy cloud. Access identity, sesi aktif, workspace dan mandat kantor Pimpinan/PA harus cocok; header forward tidak mengaktifkan loopback. Wrapper menolak selain GET pada empat bentuk rute GIS di bawah sebelum meneruskan request. Tidak ada akses rute kantor lain, Cron, atau write API yang disertakan.

Pada database disposable, susun IAM staging lokal dan fixture ledger, registry, replay, dan rilis area; isi data sintetis lewat alat fixture yang sudah ada. Setelah seed selesai, pasang `tests/fixtures/gis-versioned-runtime-reader.sql` untuk memberi role runtime akses baca terbatas dengan RLS per workspace. Runtime tidak mendapat akses koordinat, raw cell, mutasi/deduplikasi fakta, atau akses source ledger. Ini bukan migrasi production.

Semua endpoint `GET` di bawah `/api/v1/workspaces/:workspaceId/gis/fixture/:mandateId`:

| Sufiks | Respons |
|---|---|
| Tanpa sufiks | Inventaris workspace: maksimum 16 versi published/archived, 16 receipt replay tersimpan, dengan penanda tambahan bila terpotong. Draft tidak ditampilkan. |
| `/boundary-pair?beforeDataset=…&beforeVersion=…&afterDataset=…&afterVersion=…` | Pasangan provenance/checksum tervalidasi, area, status histori. `official:false` tetap berlaku untuk seluruh fixture. |
| `/replays/:requestId` | Agregat aktivitas WIB tersimpan, periode, cutoff, perubahan jumlah area serta alasan tidak terpetakan; tidak menghitung ulang. |
| `/area-aggregates/:layer/:releaseId` | Rilis agregat tersaring terpisah. Sel kecil tetap suppressed; lapisan berbasis individu, kandidat, dan hasil pemilu tidak tersedia. |

Header respons `no-store`, `nosniff`, `noindex`. ID dapat dipilih dari inventaris untuk dua versi/replay; tidak menerima konfigurasi batas, koordinat, atau daftar pemilih melalui HTTP. Pengujian entry point: `tests/unit/versioned-gis-fixture-routes.test.ts` mengirim request ke PostgreSQL Worker lokal menggunakan fixture IAM dan role runtime terbatas (PGlite). Ini bukan bukti staging, UI, real-world boundary, mandat per Dapil, atau UAT perangkat.

## G04: memilih dua versi dan membaca selisih area

Ambil ID dari inventaris, isi parameter sebelum/sesudah sendiri, lalu tambahkan `includeAreaDelta=yes` pada rute `boundary-pair`. Bidang baru `areaDelta` berisi `addedAreaIds` dan `removedAreaIds` yang diurutkan; membalik urutan pilihan menukar arah selisih. ID yang sama bukan versi berbeda, dan mode delta menolak dataset yang berbeda karena tidak ada bukti hubungan penerbit. Tanpa opt-in, bentuk respons lama tetap persis.

Selisih area adalah perubahan keanggotaan ID, bukan perubahan luas atau bentuk geometri. Untuk hitungan aktivitas tak terpetakan gunakan receipt replay tersimpan dari pasangan dan periode yang sama. GET tidak membuat replay, mengubah fakta, atau memperlakukan batas sintetis sebagai batas resmi.

## G05: memeriksa integritas receipt yang sudah tersimpan

`GET /replays/:requestId` memeriksa kesesuaian periode dengan kolom inventaris serta menghitung ulang **identitas receipt**, bukan isi replay. Identitas menggunakan tuple historis yang sama dengan penyimpanan: workspace, definisi, periode WIB, cutoff, dan pasangan versi/checksum batas yang berurutan. Pembaca menolak receipt yang tidak cocok dan payload dengan jumlah, sel area, atau perubahan pemetaan yang bertentangan. Ini bukan tanda tangan, verifikasi penerbit, atau pembuktian ulang terhadap fakta mentah.

Role runtime tetap tidak dapat membaca `fact_hash` atau ledger lokasi dan tidak dapat menulis receipt. POST operator tetap terpisah dari Worker; akses tulis atau eksekusi replay via Worker **belum** ditutup pada G05. Uji lokal mencakup receipt sah, proyeksi salah, receipt yang tertukar, periode yang berbeda dari inventaris, serta penolakan akses ledger/hash.

### Lapisan agregat: daftar dan penampil terpisah (G07/G08)

`GET /api/v1/workspaces/:workspaceId/gis/fixture/:mandateId/area-aggregates/:layer` mengembalikan metadata paling banyak 16 rilis per lapisan menurut ID (tanpa nilai sel). `more` menandai daftar yang dibatasi; daftar kosong sah untuk mandat berizin. Tidak menerima parameter kueri. Payload yang tidak cocok dengan identitas rilis/lapisan ditahan. Detail tetap menggunakan rute lama `…/:layer/:releaseId`; peladen mengulang pemeriksaan sesi dan mandat pada setiap permintaan. Tidak ada grant, tabel, atau penulis baru.

Di loopback dengan mandat office yang sesuai, **Peta Wilayah → Buka lapisan agregat sintetis** memakai GET tersebut hanya saat panel dibuka. Pilih lapisan DPT/TPS/penduduk sintetis, versi batas, periode rilis WIB, dan wilayah pada rilis. Sumber, edisi, atribusi, satuan, cakupan, dan checksum batas tetap terlihat. Nilai yang tidak ditampilkan dan wilayah tanpa angka tidak berubah menjadi nol. Panel tidak mewarnai peta aktivitas, menggabungkan proyeksi kegiatan, atau menginferensi dukungan politik. Ini tidak membuka hasil pemilu, data individu, data resmi, akses wilayah lintas mandat, atau staging; G07/G08 tetap parsial.

### Histori replay dari receipt PostgreSQL (G05)

**Peta Wilayah → Buka histori penghitungan sintetis** hanya ditampilkan bagi mandat kantor pada fixture loopback. Setelah dibuka, daftar maksimal 16 receipt dibaca dari PostgreSQL. Operator memilih periode WIB dan waktu proses untuk membaca receipt yang tepat. Detail menampilkan cutoff penerimaan fakta, versi sumber/definisi, dua versi batas, provenance/checksum, hitungan tercatat per sumber dan wilayah, dan alasan tidak terpetakan. Detail berbeda periode/waktu/ID dari daftar tidak ditampilkan. Ini bukan kalkulasi browser atau replay diam-diam; hanya dua GET terotorisasi dengan scope yang sama. Hash fakta dan koordinat sumber tetap tidak terbaca role Worker.

Untuk menghitung dan menyimpan receipt, gunakan jalur POST operator fixture terisolasi yang sudah ditentukan dalam prosedur replay. Worker biasa tetap tidak dapat menulis. Histori geografis hasil resmi, operasi cloud dan UAT bukan bagian dari pembuktian ini.
