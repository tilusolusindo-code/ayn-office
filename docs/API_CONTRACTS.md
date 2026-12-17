# API Contracts

Namespace API awal adalah `/api/v1`. Paket `@ayn/contracts` menyediakan path dan skema respons health untuk API dan frontend.

| Permintaan | Hasil |
| --- | --- |
| `GET /api/v1/health` | 200 dengan `{"status":"ok","appName":"AYN Office"}` |
| Konfigurasi health tidak valid | 503 dengan `{"error":{"code":"unavailable"}}` |
| Path/metode API yang belum terdaftar | 404 dengan `{"error":{"code":"not_found"}}` |

Respons API memakai `Cache-Control: no-store`. Health menunjukkan status runtime scaffold dan tidak memeriksa D1 maupun layanan eksternal.
