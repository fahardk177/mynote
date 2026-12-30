# Desktop integration guide (PyQt6)

This contract is intended for the mynote Windows desktop application. Keep the desktop app local-first: opening, editing, searching, and saving notes must work without an account or network. Cloud is an explicit Pro feature, not the source of truth for local interaction.

## QR pairing flow

1. In the desktop app, the user selects **Settings → Account → Connect device**. Generate a cryptographically secure 12-character uppercase hexadecimal code (for Python, `secrets.token_hex(6).upper()`). Call `POST /api/pairing/init` with `{"pairing_code":"...","device_name":"Work PC"}`. The server returns `expires_at` and stores only a hash of the code.
2. Construct the QR JSON `{"type":"mynote_pair","pairing_code":"...","expires_at":"<server expires_at>"}` and render it in the desktop app. The user signs in to the web dashboard, opens **Devices → Scan QR desktop**, grants camera access, and scans the QR. The web app automatically claims the pairing for the signed-in user; there is no code entry on the web.
3. Poll `POST /api/pairing/exchange` with the code (for example, once every 2–3 seconds with jitter) until success. `409 PAIRING_NOT_CLAIMED` means keep waiting; `410 PAIRING_EXPIRED` or `409 PAIRING_EXCHANGED` means discard the code and start again. On success, immediately persist the device and refresh tokens in Windows Credential Manager using DPAPI-backed generic credentials. Do not write tokens to `QSettings`, logs, crash reports, command-line arguments, or plaintext files.
4. Send `Authorization: Bearer <device_token>` on sync calls. When a request receives `401`, call `POST /api/pairing/refresh` once with the refresh token. Persist both rotated tokens atomically; if refresh fails, clear both secrets and require pairing again. The dashboard can revoke a device at any time.
5. Always use certificate-validated HTTPS in production; do not disable TLS verification in Qt networking.

## Background sync worker

Use a `QObject` moved to a `QThread` or a `QNetworkAccessManager` owned by a worker thread. Never block the UI thread on network, QR generation, serialization, or retries. Debounce edits and coalesce local changes; preserve the local SQLite transaction and UI state even if the request fails.

Recommended synchronization cycle:

1. Select changed local notes, assign stable IDs, UTC `updated_at`, monotonically increasing per-note `version`, group, pin flag, deletion timestamp, checklist metadata, and a `mynote-note-v1` JSON payload containing title, body, and checklist.
2. Pull `GET /api/sync/notes?since=<last-successful-cursor>` before pushing when reconnecting. Advance the cursor only after local application commits successfully.
3. Apply remote records in a local database transaction. Preserve tombstones (`deleted_at`) until the retention window is complete; do not resurrect a newer tombstone from an older local copy.
4. Push batches of at most 50 notes to `POST /api/sync/notes`. Keep each JSON batch below 2.5 MB. Persist the returned server version/cursor only after the server acknowledges the batch.
5. Treat `409 SYNC_CONFLICT` as a merge workflow. Pull the server copy; compare version and `updated_at`, preserve both versions when an automatic merge is unsafe, and retry with a newly incremented version. Never overwrite the newer copy silently.
6. Retry transient network errors, `429`, and `5xx` with exponential backoff and jitter; stop on `401`, `402`, or `400` and surface an actionable message. Keep pending local edits visible and retry when connectivity returns.
7. Pull after web edits using the same `since` cursor. A web edit increments the server version and updates `updated_at`; apply the payload and metadata to local storage in one transaction. Advance the cursor only after that commit. If a local pending version conflicts, preserve both revisions and let the user resolve it.

## Encryption and local-first fallback

- Standard notes use JSON `{ "format": "mynote-note-v1", "title": "...", "body": "...", "checklist": [...] }`. The user authenticates with the account session or paired device token; the browser does not request a separate note key. Send note content only over HTTPS.
- The server encrypts payload and checklist JSON at rest with AES-256-GCM using `NOTES_ENCRYPTION_KEY`, fresh 12-byte IVs, and authenticated data bound to user ID, note ID, and field. Configure this as a random 32-byte Base64url key, keep it outside source control, and back it up securely. The development fallback is not suitable for production. Changing the production key requires a planned decrypt/re-encrypt migration; do not simply replace it.
- The server process necessarily sees standard note content in memory to serve and save it. At-rest encryption protects SQLite files and backups, not against a compromised application process or a database key compromise.
- Optional future Private/Locked notes may use client-side E2EE in an explicit `mynote-private-v1` payload. Keep that ciphertext opaque to the server and mark only that note locked in the web UI. Do not make a per-account key/passphrase a prerequisite for standard-note access.
- The web client treats existing `mynote-e2ee-v1` and unknown opaque payloads as locked; standard `mynote-note-v1` notes remain editable without a passphrase.
- Offline mode continues reading and writing the local database. Mark local unsynced changes clearly but do not prevent edits, exports, or searches.
- On plan expiry (`402 SUBSCRIPTION_REQUIRED`), do not delete cloud or local data. Pause cloud transfer and explain that local notes remain available.
- Keep credentials out of support bundles and use redacted diagnostics (`device_id`, HTTP status, opaque note ID); never log tokens, note content, reset links, or callback secrets.

## Web editor API and conflicts

- The web editor uses its `mynote_session` cookie; desktop continues using `Authorization: Bearer <device_token>`. Both are accepted by `GET /api/sync/notes` and `GET /api/sync/notes/{id}`.
- Web saves use `PATCH /api/sync/notes/{id}` with `expected_version`, `expected_updated_at`, the changed metadata, standard JSON `payload`, and checklist data. The server compares both concurrency fields atomically, encrypts content at rest, increments the version, and returns the updated note over HTTPS.
- On `409 SYNC_CONFLICT`, the response includes `error.details.server_note`. The browser retains the local draft and offers **Pakai Versi Terbaru** or **Simpan sebagai Salinan**. The latter creates a new note ID and posts the copy through `POST /api/sync/notes`.
- Web writes are ordinary cloud revisions. The next desktop pull sees the newer `updated_at`/version and applies it like any other remote edit; do not rely on a separate web-only sync channel.

## API references

See [CLOUD_SYNC_SPEC.md](CLOUD_SYNC_SPEC.md) for request/response shapes, conflict rules, and error codes. Treat the QR pairing code as a short-lived secret: generate it with a cryptographically secure random source, display only until expiry, and discard it after exchange.
