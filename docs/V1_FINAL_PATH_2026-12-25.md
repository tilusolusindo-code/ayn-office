# Jalur ke V1 final · 25 Desember 2026

Keputusan pemilik (25 Des): target **V1 final dulu**; Claude memutuskan sendiri langkah aman Rp0 di staging dan menghubungi pemilik hanya untuk HP, akun, atau keputusan besar. Production tetap NO-GO sampai semua gerbang di bawah tertutup. Skor saat dokumen ini ditulis: 61/85.

## Sisa V1 (8 kriteria belum selesai dari 30)

| ID | Sisa | Siapa | Bukti yang menutup |
| --- | --- | --- | --- |
| V1-24 | Retest HP asli: tanggal, tipografi/fokus, bar OS Android, iPhone | Pemilik (HP) | Foto/catatan per layar di V1_V3_PHYSICAL_UAT |
| V1-26 | Regresi final di SHA rilis + UAT lintas identitas | Claude (regresi), pemilik (dua akun) | Run penuh hijau di SHA final; sudah ada bukti dua akun untuk mandat, peran, password |
| V1-29 | Bukti Storage/retensi/rollback runtime privat untuk lampiran | Claude + pemilik (unggah TXT di HP) | Unggah, unduh, tarik, retensi di staging |
| V1-05 | Alur Google lanjutan (seharian, penarikan otomatis) | Claude (kode), tergantung V1-06 untuk bukti live | Tes tiruan + live |
| V1-06 | Google Calendar live | Pemilik (akun Google terisolasi, consent, secret staging) | UAT sinkron/Meet/konflik/cabut |
| V1-22 | Web Push nyata | Pemilik (perangkat, secret VAPID) | Uji opt-in, layar terkunci, dua perangkat, jam tenang |
| V1-28 | Histori, restore, cutover | Pemilik memutuskan sumber histori; Claude menjalankan restore independen | Hitung/digest/relasi DB dan byte lampiran cocok |
| V1-30 | Rilis privat, rollback, sign-off, production | Pemilik (target production, biaya Rp0, rotasi kunci, approval) | Approval tertulis, rollback teruji, regresi final |

## Urutan tercepat (tiga paket)

1. **Paket A, tanpa layanan luar (bisa mulai sekarang).** UAT HP (V1-24), unggah TXT (V1-29), regresi final (V1-26), rehearsal restore independen ke proyek Supabase gratis kedua (V1-28 bagian teknis).
2. **Paket B, perlu akun/perangkat pemilik.** Google live (V1-06/05) dan Web Push (V1-22). Dapat ditunda ke setelah V1 jika pemilik memutuskan rilis privat V1 tanpa dua fitur itu; keputusan ini milik pemilik dan harus ditulis di matriks.
3. **Paket C, gerbang rilis.** Rotasi kunci Supabase yang bocor, target/isolasi/biaya production Rp0, approval dan sign-off (V1-30). Tidak dibuka tanpa otorisasi eksplisit pemilik.

Skor 61/85; production NO-GO.
