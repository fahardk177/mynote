# mynote Cloud

Pendamping web untuk aplikasi desktop mynote: akun, QR pairing perangkat, cloud sync, editor catatan, tema, langganan, dan administrasi. Catatan standar dapat dibuka lewat akun tanpa passphrase terpisah; server mengenkripsi isi dan checklist saat disimpan di database.

## Jalankan lokal

Persyaratan: Node.js 22.9 atau lebih baru dan npm.

```bash
git clone https://github.com/fahardk177/mynote.git
cd mynote
npm install
cp .env.example .env
```

Ganti `SESSION_SECRET` dengan nilai acak untuk lingkungan bersama (`openssl rand -base64 32`). Untuk production, atur `NOTES_ENCRYPTION_KEY` ke kunci Base64url acak 32 byte (contoh: `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`). Kunci at-rest harus disimpan di secret manager dan tidak boleh diganti tanpa migrasi decrypt/re-encrypt. Nilai contoh di `.env.example` hanya untuk development.

Lalu buat database dan data demo:

```bash
npm run db:seed
npm run dev
```

Buka `http://localhost:3000`.

| Akun lokal | Email | Kata sandi |
|---|---|---|
| Admin | `admin@mynote.local` | `Admin123!ChangeMe` |
| Demo | `demo@mynote.local` | `Demo123!ChangeMe` |

Seed tidak mengganti password akun yang sudah ada dan memberi akun demo satu catatan standar untuk mencoba editor web. Jangan memakai kredensial demo di internet atau production; isi `SEED_ADMIN_PASSWORD` dan `SEED_DEMO_PASSWORD` sendiri sebelum menjalankan seed pada production. SQLite disimpan di `data/mynote.sqlite` secara default; atur `DATABASE_PATH` jika diperlukan. Preview tema dan file cloud tersimpan pada volume lokal (`data/theme-previews` dan `data/user-files`); atur `USER_FILES_DIR` jika perlu dan gunakan volume persisten saat hosting sendiri. Kuota Free dimulai dari 5 file dengan batas 50 MB per file, sedangkan kuota paket lain dapat diubah dari `/admin`. Add-on penyimpanan dikelola di `/admin` dan dibeli dari dashboard; tipe bulanan berlaku 30 hari, sedangkan tipe satu kali tidak kedaluwarsa. Migration SQL berversi berada di `db/migrations/`.

## TriPay dan email reset

Checkout memakai TriPay sandbox jika `TRIPAY_MODE=sandbox`. Isi `TRIPAY_MERCHANT_CODE`, `TRIPAY_API_KEY`, `TRIPAY_PRIVATE_KEY`, dan `APP_URL` untuk mengaktifkan pembayaran. Untuk callback lokal gunakan tunnel HTTPS yang dapat dijangkau TriPay. Pengiriman reset password production memerlukan `RESEND_API_KEY` dan `PASSWORD_RESET_FROM`; tanpa email reset, route production menolak request dengan respons konfigurasi yang jelas.

Panduan setup dan alur desktop:

- [Spesifikasi Cloud Sync](docs/CLOUD_SYNC_SPEC.md)
- [Referensi API desktop](docs/DESKTOP_API.md)
- [Setup TriPay](docs/TRIPAY_SETUP.md)
- [Integrasi desktop PyQt6](docs/DESKTOP_INTEGRATION.md)
- [Tarif langganan dan program affiliate](docs/PRICING_AND_AFFILIATES.md)

## Perintah validasi

```bash
npm run lint
npm run build
```
