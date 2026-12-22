# V2-10 · Rehearsal pencarian konsep dengan metadata dokumen native

Jalur di `apps/api/test-support/fixture-native-concept-reader.ts` hanya dipanggil oleh tes dengan PostgreSQL disposable dan contoh sintetis. Proposal `database/postgres/proposals/secretariat_document_concept_provenance.sql` bukan bagian dari migrasi. Tidak ada route, deployment, atau indeks yang membaca isi dokumen.

Reader memeriksa sesi dan mandat kantor yang dipilih melalui role staging terbatas dan kebijakan baris dokumen. Grant harus aktif untuk versi dokumen yang terlihat; grant versi lama, template, dokumen rahasia yang tidak bisa dibaca, dan item tanpa grant tidak masuk hasil maupun hitungan cakupan. Reader hanya memasok ID dokumen/versi dan label taksonomi fixture yang ditinjau. Mesin mengurutkan hasil exact lalu konsep turunan dan melaporkan parsial bila ada dokumen berizin yang belum berlabel. Nilai yang tidak tersedia tidak dihitung sebagai hasil nol lengkap.

Bukti: `tests/unit/fixture-native-concept-reader.test.ts` menguji isolasi workspace, mandat dan sesi; menolak reviewer-identity mismatch dan menegakkan pencabutan grant. Tes memastikan tidak ada isi, judul, atau ref pemeriksaan privat di keluaran. Aktivasi tetap menunggu persetujuan taksonomi dan kebijakan grant nyata; jangan memasang proposal ke staging/production sampai gerbang terpisah ditutup.
