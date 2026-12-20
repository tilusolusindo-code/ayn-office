# Intake lokal batas GIS resmi: pemeriksaan paket, bukan penerbitan

Jalur baru untuk **G09, bagian prapenerimaan artefak**. Hanya baca dua file lokal; tidak fetch jaringan, tidak menyimpan ke database/Worker, tidak mengaktifkan batas, dan tidak mengubah fakta atau versi lama. Status `review_required` *bukan* bukti keaslian penerbit, hak penggunaan, geometri legal atau persetujuan. Bahkan paket lolos selalu `canImport:false`, `canPublish:false`, `official:false`.

## Referensi resmi yang dibedakan

- [JDIH KPU — PKPU Nomor 6 Tahun 2023](https://jdih.kpu.go.id/peraturan-kpu/detail/PffgYVUoydf1slHHbhQDPnVpcDY5VkVMRXROZ2hPeUZBQjRvaVE9PQ) menetapkan Dapil dan alokasi kursi **Pemilu 2024**, bukan bukti poligon, hak redistribusi atau pemilu lain. Paket Dapil mensyaratkan penerbit KPU, tingkat, tahun pemilu dan cakupan wilayah eksplisit.
- [BIG — layanan batas wilayah](https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_WILAYAH/MapServer) memberikan konteks batas **administratif**, tidak dapat dipakai sebagai pengganti Dapil. [BIG — akses Geoportal 2.0](https://www.big.go.id/en/content/berita/masyarakat-kini-bisa-akses-data-geospasial-di-geoportal-20) menyatakan unduhan mengikuti hak akses. Dari katalog ini belum dipilih artefak resmi tertentu untuk diimpor.
- Fixture GIS yang sudah ada tetap jelas sintetis; referensi tersebut tidak digabungkan ke fixture atau hasil statistik pemilu. Tidak ada DPT individu ditarik atau diterima.

## Operator lokal, hanya bila artefak berwenang tersedia

```sh
node tools/gis/verify-boundary-package.mjs /private/manifest.json /private/normalized-boundary.geojson
node --test tools/gis/verify-boundary-package.test.mjs
```

Simpan input dan catatan transformasi di ruang operator privat. Tidak ada langkah pemilik sekarang. Gunakan manifest JSON skema versi 1 dengan `mode: "review_only"`:

| Bidang | Nilai yang wajib |
| --- | --- |
| dataset | `kind` (`administrative_boundary` / `electoral_district_boundary`), `publisher` (`BIG` / `KPU` sesuai jenis), `datasetId`, `version`, `validFrom`, `validUntilExclusive` |
| scope | `scope.country="ID"`, `adminRegionCode` resmi yang disepakati, `level`, `electionYear` (wajib untuk Dapil; `null` untuk administratif) |
| rilis | `release.releasedOn`, `release.releaseUrl`, `release.artifactUrl`, `release.attribution`. URL HTTPS tanpa credential, query atau token; origin harus sesuai penerbit. URL teks saja tidak membuktikan paket benar. |
| lisensi | `license.label`, `license.termsUrl`, `license.purpose="internal_review"`. Penerbit/pengesah tetap wajib mencocokkan hak olah, retensi, dan redistribusi artefak yang persis sama. |
| geometri | `geometry.format="geojson-polygon"`, `geometry.crs="OGC:CRS84"` (bujur, lintang), `geometry.sha256` dari byte GeoJSON normalisasi, `geometry.featureCount` yang direkonsiliasi. Input maksimal 4 MiB dan 120.000 vertex; pecah ruang lingkup secara eksplisit bila melampaui batas. |

GeoJSON harus berupa `FeatureCollection` Polygon/MultiPolygon dengan hanya properti area `code` dan `name`. Pemeriksa menolak properti lain, kode ganda, koordinat di luar rentang/tidak 2D, ring tidak tertutup/degenerat, jumlah atau checksum tidak cocok, serta URL dan status aktivasi tidak sah. Pemeriksa tidak menggantikan review topologi, pencocokan total referensi, atau arsip versi dan pengesahan resmi. Tool tidak mengeluarkan koordinat mentah, nama area atau atribut lain.

**Gerbang resmi tetap terbuka:** referensi rilis legal dan hash sumber asli/transformasi harus dicocokkan dengan ruang lingkup, tahun, lisensi dan reviewer; uji topologi, atribut agregat, penolakan lintas area, pembatasan sel kecil dan UAT total aktual tetap terpisah. Tidak ada import nyata atau aktivasi otomatis di staging maupun production.
