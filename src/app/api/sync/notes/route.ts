import { z } from "zod";
import { NextResponse } from "next/server";
import { db, isSubscriptionActive, many, one, run, type Row } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { decryptNoteStorage, encryptNoteStorage } from "@/lib/note-storage";
import { syncUserId } from "@/lib/sync-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const checklistItem = z.object({ id: z.string().min(1).max(100), text: z.string().max(500), checked: z.boolean(), position: z.number().int().min(0).max(10000) });
const noteSchema = z.object({
  id: z.string().min(1).max(100),
  group: z.string().max(200).default(""),
  pinned: z.boolean().default(false),
  deleted_at: z.iso.datetime().nullable().optional(),
  updated_at: z.iso.datetime(),
  version: z.number().int().min(1),
  checklist: z.array(checklistItem).max(200).default([]),
  payload: z.string().max(512_000),
});
const batchSchema = z.object({ notes: z.array(noteSchema).min(1).max(50) });
type NoteRow = Row & { id: string; user_id: string; group_name: string; pinned: number; deleted_at: string | null; updated_at: string; version: number; checklist: string; payload: string; storage_version: number };

function toApiNote(note: NoteRow) {
  const checklist = note.storage_version === 1
    ? decryptNoteStorage(note.user_id, note.id, "checklist", note.checklist)
    : note.checklist;
  const payload = note.storage_version === 1
    ? decryptNoteStorage(note.user_id, note.id, "payload", note.payload)
    : note.payload;
  return {
    id: note.id,
    deleted_at: note.deleted_at,
    updated_at: note.updated_at,
    version: note.version,
    payload,
    group: note.group_name,
    pinned: Boolean(note.pinned),
    checklist: JSON.parse(checklist),
  };
}

export async function GET(request: Request) {
  const userId = await syncUserId(request);
  if (!userId) return errorResponse(401, "UNAUTHORIZED", "Masuk atau gunakan Bearer device_token untuk melihat catatan.");
  if (!isSubscriptionActive(userId)) return errorResponse(402, "SUBSCRIPTION_REQUIRED", "Langganan Pro aktif diperlukan untuk sinkronisasi.");
  const since = new URL(request.url).searchParams.get("since");
  if (since && !z.iso.datetime().safeParse(since).success) return errorResponse(400, "VALIDATION_ERROR", "Parameter since harus berupa timestamp ISO-8601.");
  const notes = many<NoteRow>("SELECT id,user_id,group_name,pinned,deleted_at,updated_at,version,checklist,payload,storage_version FROM notes WHERE user_id = ? AND (? IS NULL OR updated_at > ?) ORDER BY updated_at ASC LIMIT 500", userId, since ?? null, since ?? null);
  return NextResponse.json({ notes: notes.map(toApiNote) });
}

export async function POST(request: Request) {
  const userId = await syncUserId(request);
  if (!userId) return errorResponse(401, "UNAUTHORIZED", "Masuk atau gunakan Bearer device_token untuk menyimpan catatan.");
  if (!isSubscriptionActive(userId)) return errorResponse(402, "SUBSCRIPTION_REQUIRED", "Langganan Pro aktif diperlukan untuk sinkronisasi.");
  const body = await safeJson(request);
  if (JSON.stringify(body).length > 2_500_000) return errorResponse(413, "PAYLOAD_TOO_LARGE", "Batch sinkronisasi melebihi 2,5 MB.");
  const parsed = batchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Data catatan tidak valid.", parsed.error.flatten());
  const incoming = parsed.data.notes;
  if (new Set(incoming.map((note) => note.id)).size !== incoming.length) return errorResponse(400, "DUPLICATE_NOTE_ID", "Setiap catatan dalam satu batch harus memiliki id unik.");
  const storedIncoming = incoming.map((note) => ({
    ...note,
    storedPayload: encryptNoteStorage(userId, note.id, "payload", note.payload),
    storedChecklist: encryptNoteStorage(userId, note.id, "checklist", JSON.stringify(note.checklist)),
  }));
  db.exec("BEGIN IMMEDIATE");
  try {
    const conflicts = storedIncoming.flatMap((note) => {
      const stored = one<{ version: number; updated_at: string }>("SELECT version,updated_at FROM notes WHERE user_id=? AND id=?", userId, note.id);
      return stored && note.version <= stored.version
        ? [{ id: note.id, server_version: stored.version, server_updated_at: stored.updated_at, client_version: note.version }]
        : [];
    });
    if (conflicts.length) {
      db.exec("ROLLBACK");
      return errorResponse(409, "SYNC_CONFLICT", "Sebagian catatan berubah di server. Unduh versi server sebelum mencoba lagi.", { conflicts });
    }
    let projectedBytes = one<{ bytes: number }>("SELECT COALESCE(SUM(length(CAST(payload AS BLOB))+length(CAST(checklist AS BLOB))),0) AS bytes FROM notes WHERE user_id=?", userId)?.bytes ?? 0;
    for (const note of storedIncoming) {
      const stored = one<{ payload: string; checklist: string }>("SELECT payload,checklist FROM notes WHERE user_id=? AND id=?", userId, note.id);
      if (stored) projectedBytes -= Buffer.byteLength(stored.payload) + Buffer.byteLength(stored.checklist);
      projectedBytes += Buffer.byteLength(note.storedPayload) + Buffer.byteLength(note.storedChecklist);
    }
    if (projectedBytes > 250 * 1024 * 1024) {
      db.exec("ROLLBACK");
      return errorResponse(413, "STORAGE_QUOTA_EXCEEDED", "Batch melebihi kuota cloud 250 MB.");
    }
    for (const note of storedIncoming) {
      run(
        `INSERT INTO notes(id,user_id,group_name,pinned,deleted_at,updated_at,version,checklist,payload,storage_version)
         VALUES(?,?,?,?,?,?,?,?,?,1)
         ON CONFLICT(user_id,id) DO UPDATE SET group_name=excluded.group_name,pinned=excluded.pinned,deleted_at=excluded.deleted_at,updated_at=excluded.updated_at,version=excluded.version,checklist=excluded.checklist,payload=excluded.payload,storage_version=1`,
        note.id, userId, note.group, Number(note.pinned), note.deleted_at ?? null, note.updated_at, note.version, note.storedChecklist, note.storedPayload,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return NextResponse.json({ synced: incoming.length, ids: incoming.map((note) => note.id) });
}
