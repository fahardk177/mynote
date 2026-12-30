# mynote Cloud Sync API

Base URL: `https://<host>/api`. Timestamps use ISO-8601 UTC. All browser and desktop traffic must use HTTPS. Standard note payloads are readable JSON in transit to the authenticated API and encrypted at rest by the server before SQLite storage.

## Device authorization and pairing

Browser account endpoints use the `mynote_session` HttpOnly, SameSite=Lax cookie. Desktop endpoints use:

```http
Authorization: Bearer <device_token>
Content-Type: application/json
```

1. Desktop securely generates a random 12-character uppercase hexadecimal `pairing_code`, then calls `POST /pairing/init` with `{"pairing_code":"4B8D7E31A209","device_name":"Work PC"}`. The server stores only its SHA-256 hash and returns `{"status":"PENDING","expires_at":"..."}`; the code expires after 5 minutes.
2. Desktop renders this JSON as a QR code: `{"type":"mynote_pair","pairing_code":"4B8D7E31A209","expires_at":"<server expires_at>"}`. The user signs in to the web account, opens **Devices → Scan QR desktop**, and scans the QR. The web client validates the payload and automatically calls `POST /pairing/claim` with `{"pairing_code":"..."}`. No code is typed into the web app.
3. Desktop polls `POST /pairing/exchange` with the code until it receives `device_token` and `refresh_token`. Exchange is single-use. The web session is not sent to desktop.
4. Store both returned tokens in Windows Credential Manager (DPAPI-protected generic credentials); never store them in a plaintext settings file. Rotate them with `POST /pairing/refresh` and the current refresh token.
5. Revoke a device from the dashboard. The revoked access and refresh tokens stop authenticating immediately.

Pairing initialization response:

```json
{
  "status": "PENDING",
  "expires_at": "2026-12-28T07:30:00.000Z"
}
```

The browser must be opened over HTTPS and granted camera permission. QR scanning uses the browser's `BarcodeDetector` API; use a current Chrome or Edge browser that supports QR detection.

## Note representation

`GET /sync/notes?since=<ISO timestamp>` returns the complete current representation, including soft-deleted records, whose `updated_at` is greater than `since`. Call without `since` for an initial pull.

```json
{
  "notes": [{
    "id": "desktop-generated-stable-id",
    "group": "Projects",
    "pinned": true,
    "deleted_at": null,
    "updated_at": "2026-12-28T07:20:00.000Z",
    "version": 4,
    "checklist": [{"id":"task-1","text":"Draft","checked":false,"position":0}],
    "payload": "{\"format\":\"mynote-note-v1\",\"title\":\"Project plan\",\"body\":\"Draft outline\",\"checklist\":[]}"
  }]
}
```

Fields: `id` is stable per note; `group` is the group/collection label; `pinned` is boolean; `deleted_at` is null until soft deletion, then a UTC timestamp; `updated_at` is the UTC modification timestamp; `version` is a monotonically increasing positive integer for that note. The default `payload` is JSON `{ "format": "mynote-note-v1", "title": "...", "body": "...", "checklist": [...] }`. Standard notes do not use a separate user passphrase: the authenticated web/device client sends them over HTTPS, and the server encrypts `payload` and checklist JSON before storing them in SQLite.

The server-side at-rest envelope is stored as `mynote-storage-v1:<iv-base64url>:<ciphertext-and-tag-base64url>`. AES-256-GCM uses a fresh random 12-byte IV and authenticated data bound to the user ID, note ID, and field (`payload` or `checklist`). Configure `NOTES_ENCRYPTION_KEY` as a random 32-byte Base64url key; never put the production key in source control. The local development fallback is not suitable for production. Existing plaintext rows are encrypted once at database startup using the configured key.

The top-level `checklist` mirrors the standard note content for sync. Payload and checklist labels are encrypted at rest; group, pin state, timestamps, IDs, version, and deletion state remain readable database metadata. A future optional `mynote-private-v1` mode may keep client-side E2EE ciphertext opaque to the server. The web UI treats `mynote-private-v1` and legacy `mynote-e2ee-v1` payloads as locked notes without asking for a key or blocking standard-note editing.

Push up to 50 notes per request to `POST /sync/notes`:

```json
{"notes":[{"id":"desktop-generated-stable-id","group":"Projects","pinned":true,"deleted_at":null,"updated_at":"2026-12-28T07:20:00.000Z","version":4,"checklist":[{"id":"task-1","text":"Draft","checked":false,"position":0}],"payload":"{\"format\":\"mynote-note-v1\",\"title\":\"Project plan\",\"body\":\"Draft outline\",\"checklist\":[{\"id\":\"task-1\",\"text\":\"Draft\",\"checked\":false,\"position\":0}]}"}]}
```

The whole JSON batch is limited to 2.5 MB. IDs must be unique within the batch. A note is accepted only if its version is higher than the stored version. A stale/equal version yields `409 SYNC_CONFLICT`; the batch is not partially applied. Pull the server copy, resolve on the client (for example, preserve both revisions in a conflict copy), increment the resolved version, and retry. Never silently overwrite a newer server revision. Deletion is a normal versioned update with `deleted_at` set; do not physically remove a note until the client retention policy permits it.

## Web note editor and conflict handling

The browser account session or a desktop Bearer device token can read notes:

```http
GET /api/sync/notes
GET /api/sync/notes/{id}
Authorization: Bearer <device_token> # desktop only; web uses mynote_session cookie
```

The list includes active notes and tombstones. Standard note payloads are returned to the authenticated user/device over HTTPS in the `mynote-note-v1` JSON form. The server sees standard note content in memory to support editing, but stores payload and checklist fields encrypted at rest in SQLite. This is server-side at-rest encryption, not E2EE.

The web updates one note with conditional `PATCH`:

```json
{
  "expected_version": 4,
  "expected_updated_at": "2026-12-28T07:20:00.000Z",
  "group": "Projects",
  "pinned": true,
  "deleted_at": null,
  "checklist": [{"id":"task-1","text":"Draft","checked":false,"position":0}],
  "payload": "{\"format\":\"mynote-note-v1\",\"title\":\"Project plan\",\"body\":\"Updated outline\",\"checklist\":[{\"id\":\"task-1\",\"text\":\"Draft\",\"checked\":true,\"position\":0}]}"
}
```

On success the server returns `{ "note": <complete updated note> }`, increments `version` by one, and assigns a new server `updated_at`. The client must use that returned concurrency pair for the next save. A soft-delete and restore are ordinary conditional updates with `deleted_at` set or cleared.

If either `expected_version` or `expected_updated_at` is stale, the API responds `409 SYNC_CONFLICT` with `error.details.server_note` containing the latest note returned to the authenticated client. Keep the local draft intact and offer either:

- **Use latest**: replace the local draft with `server_note`.
- **Save as copy**: assign a new note ID and create it through `POST /api/sync/notes` with version `1`.

The server never performs a last-write-wins merge. Desktop sync pulls web edits through `GET /api/sync/notes?since=<last-successful-cursor>`; the web save has a newer `updated_at` and incremented version. Desktop must apply the payload and metadata transactionally, advance its cursor only after local commit, and keep conflicts visible rather than overwriting either side.

### Optional Private/Locked notes

The default editor does not request a note key. A future opt-in private mode can use an explicit `mynote-private-v1` payload containing client-side E2EE ciphertext; the server must preserve it as opaque data and must not decrypt or rewrite it. A private note can be presented as locked in the web list while all standard notes remain open and editable. Do not infer this mode from user/account settings or enable it for existing notes without explicit user action.

`GET /sync/themes` returns active free themes and active themes owned by the account, including optional preview URLs and the account's active theme. `POST /api/themes/{id}/install` installs and activates a free theme; `POST /api/themes/{id}/activate` switches to an already-owned theme. Paid theme purchases are granted only after TriPay reports `PAID`. Paid note sync endpoints require an active subscription; theme catalog and pairing do not.

The current cloud storage quota is 250 MiB per account, measured over stored encrypted payload and checklist fields. Tombstones count until a retention job removes them; this starter does not yet include a tombstone cleanup job.

## Relevant errors

Errors use `{"error":{"code":"...","message":"..."}}`.

| HTTP | Codes / meaning | Client behavior |
|---|---|---|
| `401` | `UNAUTHORIZED`, `INVALID_REFRESH_TOKEN` | Stop sync; sign in and pair again if refresh was revoked. |
| `402` | `SUBSCRIPTION_REQUIRED` | Keep edits local and prompt the user about Pro; retry after purchase. |
| `409` | `SYNC_CONFLICT`, `PAIRING_CLAIMED`, `PAIRING_EXCHANGED` | For note edits, inspect `error.details.server_note` and offer latest/copy resolution; otherwise resolve from current state or start a fresh pairing code. |
| `410` | `PAIRING_EXPIRED` | Request a new code. |
| `413` | `PAYLOAD_TOO_LARGE` | Split the batch into smaller payloads. |
| `429` | `RATE_LIMITED` | Use exponential backoff with jitter and respect `Retry-After` if provided. |
| `400` | `VALIDATION_ERROR` | Fix payload; do not retry unchanged. |

Rate limits are currently persisted in SQLite per client address/user. Production deployments behind a reverse proxy must set a trusted proxy policy so `X-Forwarded-For` cannot be spoofed.
