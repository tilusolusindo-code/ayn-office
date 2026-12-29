# Runbook deploy manual staging (usulan, tidak mengaktifkan apa pun)

Keputusan PO 29 Des 16:15: deploy staging tetap **manual**. Auto-deploy GitHub→Cloudflare tidak diaktifkan.

## Prinsip
- Unggah versi **tanpa memindahkan traffic**; promosi ke 100% hanya setelah pemeriksaan binding dan persetujuan PO.
- Nilai Access (team domain, audience) dan ID Hyperdrive hanya ada di laptop pemilik; tidak pernah dicetak, dikirim, atau di-commit.
- Klaim "deploy berhasil" hanya dengan bukti: ID versi, deployment aktif, hasil pemeriksaan staging.

## Langkah (dari laptop pemilik)
1. `git switch` ke branch yang akan diuji (PR #75 untuk peta utama; branch #76 untuk halaman `/gis-uji/`). Jangan `main`.
2. Dari `apps\office`, build dengan profil staging yang sama seperti sebelumnya, lalu `pnpm exec vite build`.
3. Halaman uji (opsional): `pnpm exec vite build -c vite.gis-uji.config.ts`, salin isi `dist\gis-uji` ke `assets-dir` paket.
4. Cerminkan aset build ke `assets-dir` paket (`robocopy /MIR`); periksa CSP `_headers`, hash `bundle\index.js`, dan selisih bundle = 0.
5. `npx wrangler@4 versions upload --config .\wrangler.jsonc --keep-vars --message "<ringkas>"` — catat ID versi.
6. Kirim ID versi ke Claude: pemeriksaan read-only (14 binding, selisih 0 terhadap versi hidup, flag, secret) dan pembacaan deployment.
7. PO menyetujui promosi → promosi 100% lewat API deployments → baca ulang deployment aktif.
8. Rollback: promosikan kembali versi sebelumnya (saat ini `91b0767b`, versi hidup `1729f7f2`).

## Dinonaktifkan/dihapus oleh pemilik (saran)
Trigger Workers Builds yang gagal (build `50fa00dd`, "missing previews block").

## Bila kelak ingin semi-otomatis (belum disetujui)
Build Cloudflare hanya `wrangler versions upload` untuk branch non-produksi, tanpa promosi; butuh `wrangler.jsonc` di repo dan variabel build diisi pemilik di dashboard.
