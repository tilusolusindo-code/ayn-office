# Architecture

Monolit modular. `apps/office` menggabungkan frontend React/Vite dan konfigurasi build Worker. `apps/api` memegang Hono dan komposisi batas runtime. Frontend dan API menggunakan kontrak bersama pada `packages/contracts`. Registry pada `packages/core` bebas dari kode infrastruktur. Default konfigurasi terpusat di `configs`.

Modul domain yang datang kemudian menempatkan kebijakan, layanan dan antarmuka repository di `packages/modules`. `packages/workspaces` memegang komposisi workspace. Implementasi Cloudflare berada di `packages/adapters` dan antarmuka dibuat saat kebutuhan integrasi muncul. UI bersama berkembang di `packages/ui`.

Arah dependensi berjalan dari aplikasi ke paket. Layanan domain menerima antarmuka repository dan adapter melalui komposisi aplikasi. Domain memakai operasi atomik untuk perubahan satu penyimpanan. Integrasi lintas penyimpanan akan memakai outbox, retry dan rekonsiliasi.

Struktur kepanitiaan PORA dibaca dari event administratif dan scope IAM yang sama, melalui repository di modul PORA. Divisi berasal dari `access_divisions`, sedangkan jabatan dan masa penugasan berasal dari `active_mandates`. Hak baca mengikuti mandat pilihan dan batas workspace, event, serta divisi di D1.

`apps/public-web` adalah Worker demo localhost tanpa binding D1/R2 atau modul Office. Operator mengimpor JSON allowlist hasil ekspor versi CMS yang disetujui; hanya snapshot sintetis lokal yang dibundel. Persetujuan tidak menerbitkan konten, dan pencabutan demo berarti menghapus snapshot lalu membangun ulang. Jalur penerbitan live dengan outbox dan rekonsiliasi belum tersedia.
