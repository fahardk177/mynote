# API mynote Cloud untuk aplikasi desktop

Dokumen ini berisi kontrak HTTP yang dipakai aplikasi mynote desktop. Ganti `<BASE_URL>` dengan origin deployment, misalnya `https://cloud.example.com`. Endpoint API berada di `<BASE_URL>/api`. Semua timestamp memakai ISO-8601 UTC. Production wajib memakai HTTPS dengan verifikasi sertifikat aktif.

## 1. QR pairing perangkat

Kode pairing dibuat oleh aplikasi desktop, bukan web. Buat kode acak kriptografis 12 karakter heksadesimal uppercase, lalu kirim ke server. Kode berlaku 5 menit dan hanya bisa ditukar satu kali.

### Mulai pairing — desktop

```http
POST /api/pairing/init
Content-Type: application/json
```

```json
{
  "pairing_code": "4B8D7E31A209",
  "device_name": "Work PC"
}
```

`device_name` opsional; default-nya `mynote Desktop`. Response `201 Created`:

```json
{
  "status": "PENDING",
  "expires_at": "2026-12-30T10:10:00.000Z"
}
```

Desktop membuat QR dengan payload:

```json
{
  "type": "mynote_pair",
  "pairing_code": "4B8D7E31A209",
  "expires_at": "2026-12-30T10:10:00.000Z"
}
```

Pengguna login ke web, lalu scan QR tersebut. Web mengirim `POST /api/pairing/claim` dengan session cookie akun; desktop tidak memanggil endpoint claim dan tidak perlu mengirim kredensial akun.

### Tukar kode menjadi token — desktop

Polling setiap 2–3 detik dengan jitter:

```http
POST /api/pairing/exchange
Content-Type: application/json
```

```json
{"pairing_code":"4B8D7E31A209"}
```

Response sukses:

```json
{
  "device_id": "device-id",
  "device_token": "opaque-access-token",
  "refresh_token": "opaque-refresh-token",
  "token_type": "Bearer",
  "expires_in": null
}
```

Simpan kedua token dengan aman di Windows Credential Manager (DPAPI-backed generic credentials). Jangan menyimpan token di `QSettings`, plaintext file, log, crash report, atau command-line arguments.

| HTTP / code | Arti | Tindakan desktop |
|---|---|---|
| `409 PAIRING_NOT_CLAIMED` | QR belum disetujui dari web | Lanjutkan polling |
| `404 PAIRING_NOT_FOUND` | Kode tidak dikenal | Buat pairing baru |
| `410 PAIRING_EXPIRED` | Kode melewati TTL 5 menit | Buat pairing baru |
| `409 PAIRING_EXCHANGED` | Kode telah ditukar | Jangan retry kode tersebut |
| `429 RATE_LIMITED` | Polling terlalu sering | Hormati `Retry-After` jika ada; lanjutkan dengan backoff |

### Rotasi token

Refresh token hanya bisa dipakai satu kali; setiap refresh mengembalikan pasangan token baru dan mencabut pasangan sebelumnya.

```http
POST /api/pairing/refresh
Content-Type: application/json
```

```json
{"refresh_token":"opaque-refresh-token"}
```

Response sukses memiliki `device_id`, `device_token`, `refresh_token`, dan `token_type`. Simpan pasangan baru secara atomik. Jika mendapat `401 INVALID_REFRESH_TOKEN`, hapus token lokal dan minta pengguna memasangkan perangkat lagi.

Semua endpoint sinkronisasi memakai:

```http
Authorization: Bearer <device_token>
Content-Type: application/json
```

Web dapat mencabut perangkat melalui `DELETE /api/devices/{device_id}`. Setelah dicabut, access token dan refresh token perangkat tidak berlaku lagi.

## 2. Format catatan

`id` harus stabil dan dibuat desktop; `version` adalah integer positif yang naik setiap kali catatan berubah. `updated_at` harus timestamp ISO-8601 UTC. Jangan menghapus catatan cloud secara fisik saat pengguna menghapus catatan; kirim `deleted_at` sebagai tombstone.

```json
{
  "id": "note-uuid",
  "group": "Projects",
  "pinned": false,
  "deleted_at": null,
  "updated_at": "2026-12-30T10:00:00.000Z",
  "version": 1,
  "checklist": [
    {"id":"item-1","text":"Draft","checked":false,"position":0}
  ],
  "payload": "{\"format\":\"mynote-note-v1\",\"title\":\"Project plan\",\"body\":\"Draft outline\",\"checklist\":[{\"id\":\"item-1\",\"text\":\"Draft\",\"checked\":false,\"position\":0}]}"
}
```

`payload` adalah string JSON dengan format `mynote-note-v1`. Catatan standar tidak membutuhkan passphrase tambahan. Kirim data melalui HTTPS; server mengenkripsi isi payload dan checklist saat disimpan di database. Jangan mengenkripsi payload standar di desktop kecuali menerapkan format private/E2EE yang disepakati terpisah.

## 3. Sinkronisasi catatan

Cloud sync memerlukan langganan aktif. Jika tidak memenuhi kebijakan langganan server, API mengembalikan `402 SUBSCRIPTION_REQUIRED`; desktop harus mempertahankan perubahan lokal dan tidak menghapus data.

### Pull perubahan

```http
GET /api/sync/notes
Authorization: Bearer <device_token>
```

Untuk incremental pull, sertakan cursor `since`:

```http
GET /api/sync/notes?since=2026-12-30T09%3A00%3A00.000Z
Authorization: Bearer <device_token>
```

Response:

```json
{
  "notes": [
    {
      "id": "note-uuid",
      "group": "Projects",
      "pinned": false,
      "deleted_at": null,
      "updated_at": "2026-12-30T10:00:00.000Z",
      "version": 2,
      "checklist": [],
      "payload": "{\"format\":\"mynote-note-v1\",\"title\":\"Project plan\",\"body\":\"Updated\",\"checklist\":[]}"
    }
  ]
}
```

Tanpa `since`, server mengembalikan catatan dari awal. Query incremental memilih catatan dengan `updated_at` lebih baru dari cursor, diurutkan ascending; endpoint saat ini membatasi hasil maksimal 500 catatan dan belum menyediakan pagination. Terapkan seluruh hasil pull ke database lokal dalam satu transaksi, lalu majukan cursor setelah transaksi lokal berhasil. Pertahankan tombstone dan jangan menimpa edit lokal yang belum terkirim.

### Push batch

```http
POST /api/sync/notes
Authorization: Bearer <device_token>
Content-Type: application/json
```

```json
{
  "notes": [
    {
      "id": "note-uuid",
      "group": "Projects",
      "pinned": false,
      "deleted_at": null,
      "updated_at": "2026-12-30T10:00:00.000Z",
      "version": 2,
      "checklist": [],
      "payload": "{\"format\":\"mynote-note-v1\",\"title\":\"Project plan\",\"body\":\"Updated\",\"checklist\":[]}"
    }
  ]
}
```

Batas request: 50 catatan per batch, 2.5 MB untuk seluruh JSON, payload per catatan maksimal 512 KB, checklist maksimal 200 item. Response sukses:

```json
{"synced":1,"ids":["note-uuid"]}
```

Server menerima catatan baru atau update hanya jika `version` lebih tinggi dari versi tersimpan. Semua catatan dalam satu batch diproses atomik; jika ada konflik, tidak ada catatan batch yang disimpan.

### Konflik batch

`409 SYNC_CONFLICT` berisi daftar konflik. Contoh:

```json
{
  "error": {
    "code": "SYNC_CONFLICT",
    "message": "Sebagian catatan berubah di server. Unduh versi server sebelum mencoba lagi.",
    "details": {
      "conflicts": [
        {
          "id": "note-uuid",
          "server_version": 3,
          "server_updated_at": "2026-12-30T10:05:00.000Z",
          "client_version": 2
        }
      ]
    }
  }
}
```

Untuk setiap ID konflik, ambil versi server lewat `GET /api/sync/notes/{id}`. Jangan menimpa versi baru secara diam-diam. Jika merge aman, simpan hasil merge dengan versi yang lebih tinggi daripada versi server. Jika tidak, pertahankan dua salinan dan minta pengguna memilih.

### Baca satu catatan

```http
GET /api/sync/notes/{id}
Authorization: Bearer <device_token>
```

Response sukses: `{"note": <objek catatan>}`. Endpoint ini berguna untuk mengambil versi terbaru setelah konflik.

### Conditional update satu catatan

`PATCH /api/sync/notes/{id}` mendukung update dengan concurrency guard dan utamanya dipakai editor web. Desktop disarankan memakai batch `POST /api/sync/notes`. Jika desktop perlu mengirim update conditional, payload harus menyertakan:

```json
{
  "expected_version": 3,
  "expected_updated_at": "2026-12-30T10:05:00.000Z",
  "group": "Projects",
  "pinned": false,
  "deleted_at": null,
  "checklist": [],
  "payload": "{\"format\":\"mynote-note-v1\",\"title\":\"Project plan\",\"body\":\"Updated\",\"checklist\":[]}"
}
```

Sukses mengembalikan `{"note": <objek catatan>}` dengan versi bertambah satu dan `updated_at` baru dari server. Jika concurrency pair tidak cocok, `409 SYNC_CONFLICT` menyertakan `error.details.server_note`. Simpan draft lokal dan ambil keputusan merge; jangan retry payload lama tanpa perubahan.

## 4. Tema

```http
GET /api/sync/themes
Authorization: Bearer <device_token>
```

Response memuat daftar tema aktif yang gratis atau sudah dimiliki user:

```json
{
  "themes": [
    {
      "id": "theme-id",
      "name": "Midnight",
      "description": "Dark blue",
      "amount": 0,
      "preview_bg": "#101820",
      "preview_side": "#17232d",
      "preview_accent": "#39bde8",
      "preview_url": null,
      "is_active": 1,
      "granted_at": "2026-12-30T10:00:00.000Z"
    }
  ]
}
```

`amount` menjadi `0` saat sistem berada di `FREE_MODE`. Endpoint ini tidak memberikan file tema desktop; gunakan field yang dikembalikan sebagai konfigurasi metadata/preview sesuai integrasi desktop.

## 5. Error umum dan kebijakan retry

Error standar:

```json
{"error":{"code":"UNAUTHORIZED","message":"..."}}
```

| HTTP | Kode | Tindakan |
|---|---|---|
| `400` | `VALIDATION_ERROR`, `DUPLICATE_NOTE_ID` | Perbaiki request; jangan retry payload yang sama |
| `401` | `UNAUTHORIZED`, `INVALID_REFRESH_TOKEN` | Refresh sekali; jika gagal, pairing ulang |
| `402` | `SUBSCRIPTION_REQUIRED` | Pertahankan perubahan lokal; hentikan cloud sync |
| `404` | `NOTE_NOT_FOUND`, `PAIRING_NOT_FOUND` | Periksa ID atau mulai pairing baru |
| `409` | `SYNC_CONFLICT` atau status pairing | Ikuti penanganan konflik/pairing di atas |
| `410` | `PAIRING_EXPIRED` | Buat kode pairing baru |
| `413` | `PAYLOAD_TOO_LARGE`, `STORAGE_QUOTA_EXCEEDED` | Kecilkan batch atau beri tahu pengguna |
| `429` | `RATE_LIMITED` | Exponential backoff dengan jitter; hormati `Retry-After` bila ada |
| `5xx` | Gangguan server | Retry terbatas dengan exponential backoff; pertahankan data lokal |

Selalu sinkronkan di worker thread, bukan UI thread. Saat offline, catatan lokal tetap bisa dibuka, dicari, diedit, dan disimpan. Jangan pernah mencatat access/refresh token atau isi catatan ke log.
