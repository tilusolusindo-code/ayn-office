# V3.2 C01 — Kontrak register dan mandat sintetis

Kontrak TypeScript/Zod ini siap untuk mock/parsing Codex. **Rute belum dipasang** pada Worker ataupun staging; adapter GET lokal memakai PGlite dan penegakan mandat server fixture. C01 parsial; C02 belum lulus. Tidak ada route tulis, perubahan IAM, atau aktivasi cloud.

| Metode dan calon path | Query | Respons 200 |
| --- | --- | --- |
| `GET /api/v1/campaigns/:mandateId/:campaignId/mandate` | Tidak ada | `campaignEffectiveMandate`: mandat aktif untuk sesi/campaign yang sama, dengan role IAM yang sudah ada, `asOf`, `expiresAt` dan `allowedActions: ["read_register"]`. |
| `GET /api/v1/campaigns/:mandateId/:campaignId/register` | `from`, `toExclusive`; opsional `kind`, `status`, pasangan `afterAt` + `afterId`. | `campaignRegisterPage`: data sintetis, maksimal 20 aktivitas/kunjungan, cursor atau `null`. Tidak ada hitungan orang atau metrik elektoral. |

- Periode tanggal sipil WIB setengah terbuka `[from, toExclusive)`, 1–92 hari. Filter berdasarkan awal jadwal rencana (`planned.startsAt`); realisasi tidak menggeser hasil filter. Timestamp dikirim sebagai UTC ISO milidetik. Urutan naik pada `(planned.startsAt, id)` dengan cursor eksklusif; ikat paging pada lingkup dan filter yang sama. Cursor bukan token akses.
- Status `planned`, `completed`, `cancelled`. Realisasi hanya pada `completed`; referensi bukti opsional dan sintetis nonpersonal. `version` adalah metadata baca, bukan persetujuan mutasi. C02 memerlukan otorisasi transisi, idempotensi submit, audit dan pengujian terpisah sebelum route tulis bisa dirancang.
- Contoh `GET .../register?from=2026-12-01&toExclusive=2027-01-01`:
  ```json
  {
    "synthetic": true,
    "campaignId": "fixture-campaign",
    "timezone": "Asia/Jakarta",
    "entries": [{
      "id": "fixture-visit-1",
      "kind": "visit",
      "status": "planned",
      "title": "Simulasi kunjungan",
      "planned": { "startsAt": "2026-12-20T04:30:00.000Z", "endsAt": "2026-12-20T05:00:00.000Z" },
      "actual": null,
      "links": [{ "kind": "fixture_location", "id": "fixture-place" }],
      "version": 1
    }],
    "next": null
  }
  ```
- Mock mandat: `{"synthetic":true,"campaignId":"fixture-campaign","mandateId":"fixture-mandate","workspaceId":"fixture-workspace","eventId":"fixture-event","divisionId":null,"role":"event_lead","asOf":"2026-12-20T04:30:00.000Z","expiresAt":"2026-12-20T05:00:00.000Z","allowedActions":["read_register"]}`.

## Pembuktian lokal dan pagar sebelum mounting

Adapter fixture mengizinkan pimpinan/PA workspace dan ketua event yang event-nya persis sama. Mandat divisi tidak dibuka sebelum ada kebijakan ruang lingkup C02. Link respons kosong sampai izin per sumber dapat diperiksa. Empat tes HTTP PGlite membuktikan scope, penolakan akses, pagination 20+4, data kosong dan jalur baca-saja. Lima tes kontrak lulus.

Server wajib memverifikasi sesi dan mandat existing yang efektif untuk workspace/event/divisi campaign **sintetis**, termasuk expiry dan pencabutan; jangan anggap role atau parameter URL sebagai izin. Hitung ulang akses untuk kedua route pada setiap request, batasi query DB ke campaign yang sudah diotorisasi, dan beri `Cache-Control: no-store`. Tidak ada role baru atau grant. Gunakan 401 tanpa sesi, 404 seragam untuk kampanye tak ditemukan/di luar mandat, 400 untuk filter invalid/berulang, 503 saat backend belum siap. Daftar kosong 200 hanya setelah izin dan sumber terverifikasi.

Kembalikan hanya referensi Agenda/Tugas/lokasi yang izin bacanya terbukti pada mandat yang sama; jangan sertakan rincian Agenda privat, identitas, alamat, isi bukti, URL eksternal, koordinat atau data elektoral. Referensi tidak menggandakan data dan dibaca ulang melalui endpoint asal sehingga penolakan akses tetap berlaku. Register tidak membuat PORA, pekerjaan, publikasi atau otomasi di luar sistem. Hanya fixture sintetis; staging dan production tidak berubah.

### Rekonsiliasi C04 (fixture internal)

`reconcileFixtureCampaign` menjalankan satu pembacaan PGlite untuk ringkasan dan sumber opsional dalam cohort tanggal **mulai rencana** WIB `[from, toExclusive)`, 1–92 hari. Ini bukan filter tanggal realisasi; penyelesaian di luar hari rencana dapat tetap masuk cohort rencana asal. `scheduled = open + completed + cancelled + inconsistent` tanpa batas halaman register. Konflik sumber menghasilkan `partial`, tanpa menampilkan tanggal realisasi yang tidak sah. `fixture_cohort` berarti lengkap untuk baris fixture yang terquery, bukan klaim kelengkapan data dari luar sistem. Hanya ID dan waktu/status/provenance dalam scope; URL dokumen, identitas aktor, dan bukti mentah tidak dikembalikan. Bukan snapshot historis, bukan route publik, dan tidak mengubah empat GET yang dipakai Codex.
