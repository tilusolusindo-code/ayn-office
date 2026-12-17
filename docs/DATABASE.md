# Database

D1 merupakan target pertama. Belum ada binding, skema terpasang, maupun record. Migrasi awal akan berfokus pada workspace, pengguna, mandat, undangan dan audit.

Gunakan ID stabil, relasi foreign key, UTC dengan format ISO 8601, dan integer untuk nilai uang. Indeks mengikuti cakupan workspace dan jalur kueri. Repository menerima cakupan yang telah diotorisasi. Gunakan parameter terikat untuk kueri. Uji migrasi, kendala dan integritas dengan D1 lokal sebelum provisioning.
