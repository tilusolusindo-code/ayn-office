# Architecture

Monolit modular. `apps/office` menggabungkan frontend React/Vite dan konfigurasi build Worker. `apps/api` memegang Hono dan komposisi batas runtime. Frontend dan API menggunakan kontrak bersama pada `packages/contracts`. Registry pada `packages/core` bebas dari kode infrastruktur. Default konfigurasi terpusat di `configs`.

Modul domain yang datang kemudian menempatkan kebijakan, layanan dan antarmuka repository di `packages/modules`. `packages/workspaces` memegang komposisi workspace. Implementasi Cloudflare berada di `packages/adapters` dan antarmuka dibuat saat kebutuhan integrasi muncul. UI bersama berkembang di `packages/ui`.

Arah dependensi berjalan dari aplikasi ke paket. Layanan domain menerima antarmuka repository dan adapter melalui komposisi aplikasi. Domain memakai operasi atomik untuk perubahan satu penyimpanan. Integrasi lintas penyimpanan akan memakai outbox, retry dan rekonsiliasi.

Struktur kepanitiaan PORA dibaca dari event administratif dan scope IAM yang sama, melalui repository di modul PORA. Divisi berasal dari `access_divisions`, sedangkan jabatan dan masa penugasan berasal dari `active_mandates`. Hak baca mengikuti mandat pilihan dan batas workspace, event, serta divisi di D1.

Website demo kelak dibangun di `apps/public-web` sebagai Worker mandiri yang membaca snapshot yang disetujui. Worker tersebut tidak memiliki binding penyimpanan privat.


## Target penyimpanan setelah migrasi

Cloudflare Workers tetap menjadi batas API, login Cloudflare Access, dan otorisasi server-side. Target penyimpanan adalah PostgreSQL pada schema privat Supabase dan Supabase Storage dengan bucket privat. UI serta kontrak HTTP tetap digunakan. Repository PostgreSQL diperkenalkan per modul. RLS dan grants membatasi akses langsung ke data, dan Worker tetap memverifikasi penerima, mandat, scope, dan aturan persetujuan.

Entrypoint kantor memakai D1/R2. Entrypoint API staging terpisah memakai Hyperdrive dengan PostgreSQL untuk sesi, undangan, delegasi, inbox IAM, agenda, briefing, integrasi Google, dan metadata serta audit lampiran tugas. Kedua jalur memakai router Hono dan kontrak HTTP bersama dengan repository yang dipilih saat komposisi Worker. Staging menolak binding D1/R2 dan memverifikasi assertion Cloudflare Access sebelum membuat klien. Rute yang belum dipindah mengembalikan 503. Byte lampiran memakai adapter bucket privat Supabase jika Secret staging tersedia. Status pengujian dan urutan cutover tercatat di [Migration](MIGRATION.md).

Komposisi PostgreSQL Team Office memakai satu query scope mandat untuk tugas, checklist, komentar, pemindahan dan lampiran. Versi tugas dipakai bersama oleh perubahan checklist dan status, sedangkan assignment generation mengendalikan pemindahan, komentar, lampiran dan notice. Perubahan yang bersaing diserialisasi dengan kunci baris tugas. Audit dan notice dicatat dalam transaksi PostgreSQL. Handler pengingat dibatasi dan idempotent, dengan trigger Cloudflare tersendiri saat staging siap.

Mutasi IAM pada pilot PostgreSQL memakai transaksi `READ COMMITTED`, dengan kunci workspace sebelum pengecekan ulang scope dan trigger untuk memastikan data, audit, serta notifikasi akses commit atau rollback bersama.
