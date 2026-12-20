# Kandidat privat dipin · Codex d040fde

Backend runtime `0be09f2ecd288506cbbbce9bb8815220edd805ab`. Source Codex `d040fde3074b45a92a523dca33da2b7d9397327c`; hanya blob frontend/tes persis. Dibanding staging `3e206fe` ada sembilan file delta. Backend Analytics tidak di-cherry-pick; kontrak baru Dot dipertahankan. C03 offline lanjutan `172dd2c` disimpan terpisah pada branch backend dan bukan bagian runtime kandidat ini.

Bukti exact build gabungan: empat tes Chromium Analytics chart/KPI dan GIS comparison pada desktop/seluler lulus, lint terfokus, typecheck, build profil PostgreSQL staging dan anggaran startup lulus (106.409 B JS, 6.269 B CSS gzip). Worker SHA-256 `0eeca39f4badccafb0cac3277b6106cf0c12f30d397918d2406958663d066a84`. Manifest build menunjuk Worker staging dengan 11 binding, tanpa triggers, preview dan workers.dev nonaktif. Belum ada upload, promosi, atau verifikasi edge/UAT dari build ini.

Status: **kandidat teruji, belum dipromosikan**. HEAD Codex sudah bergerak setelah pin; jangan menyisipkan isi branch terbaru tanpa membandingkan. Bila dipilih untuk staging privat, wajib preflight Access/Cron/binding, stempel build dan rollback yang sesuai sebelum promosi. Tidak ada route snapshot/campaign baru yang dipasang; gunakan bridge lokal Codex. Staging saat checkpoint tetap `3e206fe`, production **NO-GO**.
