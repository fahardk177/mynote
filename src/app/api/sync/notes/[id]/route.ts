import { z } from "zod";
import { NextResponse } from "next/server";
import { db, isSubscriptionActive, one, run, type Row } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { decryptNoteStorage, encryptNoteStorage } from "@/lib/note-storage";
import { rateLimit } from "@/lib/security";
import { syncUserId } from "@/lib/sync-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const checklistItem = z.object({
  id: z.string().min(1).max(100),
  text: z.string().max(500),
  checked: z.boolean(),
  position: z.number().int().min(0).max(10000),
});
const patchSchema = z.object({
  expected_version: z.number().int().min(1),
  expected_updated_at: z.iso.datetime(),
  group: z.string().max(200),
  pinned: z.boolean(),
  deleted_at: z.iso.datetime().nullable(),
  checklist: z.array(checklistItem).max(200),
  payload: z.string().max(512_000),
});
type NoteRow = Row & {
  id: string;
  group_name: string;
  pinned: number;
  deleted_at: string | null;
  updated_at: string;
  version: number;
  checklist: string;
  payload: string;
  user_id: string;
  storage_version: number;
};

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

function readNote(userId: string, noteId: string) {
  return one<NoteRow>(
    "SELECT id,user_id,group_name,pinned,deleted_at,updated_at,version,checklist,payload,storage_version FROM notes WHERE user_id=? AND id=?",
    userId,
    noteId,
  );
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await syncUserId(request);
  if (!userId) return errorResponse(401, "UNAUTHORIZED", "Masuk atau gunakan Bearer device_token untuk melihat catatan.");
  if (!isSubscriptionActive(userId)) return errorResponse(402, "SUBSCRIPTION_REQUIRED", "Langganan Pro aktif diperlukan untuk sinkronisasi.");
  const { id: noteId } = await params;
  if (!z.string().min(1).max(100).safeParse(noteId).success) return errorResponse(400, "VALIDATION_ERROR", "ID catatan tidak valid.");
  const note = readNote(userId, noteId);
  if (!note) return errorResponse(404, "NOTE_NOT_FOUND", "Catatan tidak ditemukan.");
  return NextResponse.json({ note: toApiNote(note) });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await syncUserId(request);
  if (!userId) return errorResponse(401, "UNAUTHORIZED", "Masuk atau gunakan Bearer device_token untuk menyimpan catatan.");
  if (!isSubscriptionActive(userId)) return errorResponse(402, "SUBSCRIPTION_REQUIRED", "Langganan Pro aktif diperlukan untuk sinkronisasi.");
  if (!rateLimit(`note-edit:${userId}`, 60, 60_000)) return errorResponse(429, "RATE_LIMITED", "Terlalu banyak penyimpanan catatan. Tunggu sebentar lalu coba lagi.");
  const { id: noteId } = await params;
  if (!z.string().min(1).max(100).safeParse(noteId).success) return errorResponse(400, "VALIDATION_ERROR", "ID catatan tidak valid.");
  const body = await safeJson(request);
  if (JSON.stringify(body).length > 600_000) return errorResponse(413, "PAYLOAD_TOO_LARGE", "Payload catatan melebihi 600 KB.");
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Data catatan tidak valid.", parsed.error.flatten());

  db.exec("BEGIN IMMEDIATE");
  try {
    const stored = readNote(userId, noteId);
    if (!stored) {
      db.exec("ROLLBACK");
      return errorResponse(404, "NOTE_NOT_FOUND", "Catatan tidak ditemukan.");
    }
    if (stored.version !== parsed.data.expected_version || stored.updated_at !== parsed.data.expected_updated_at) {
      db.exec("ROLLBACK");
      return errorResponse(409, "SYNC_CONFLICT", "Catatan berubah di perangkat lain. Pilih versi terbaru atau simpan editan sebagai salinan.", {
        server_note: toApiNote(stored),
      });
    }
    const usedBytes = one<{ bytes: number }>(
      "SELECT COALESCE(SUM(length(CAST(payload AS BLOB))+length(CAST(checklist AS BLOB))),0) AS bytes FROM notes WHERE user_id=?",
      userId,
    )?.bytes ?? 0;
    const storedPayload = encryptNoteStorage(userId, noteId, "payload", parsed.data.payload);
    const storedChecklist = encryptNoteStorage(userId, noteId, "checklist", JSON.stringify(parsed.data.checklist));
    const projectedBytes = usedBytes - Buffer.byteLength(stored.payload) - Buffer.byteLength(stored.checklist) +
      Buffer.byteLength(storedPayload) + Buffer.byteLength(storedChecklist);
    if (projectedBytes > 250 * 1024 * 1024) {
      db.exec("ROLLBACK");
      return errorResponse(413, "STORAGE_QUOTA_EXCEEDED", "Catatan melebihi kuota cloud 250 MB.");
    }
    const updatedAt = new Date().toISOString();
    run(
      `UPDATE notes SET group_name=?,pinned=?,deleted_at=?,updated_at=?,version=version+1,checklist=?,payload=?
       WHERE user_id=? AND id=? AND version=? AND updated_at=?`,
      parsed.data.group,
      Number(parsed.data.pinned),
      parsed.data.deleted_at,
      updatedAt,
      storedChecklist,
      storedPayload,
      userId,
      noteId,
      parsed.data.expected_version,
      parsed.data.expected_updated_at,
    );
    const updated = readNote(userId, noteId);
    if (!updated) throw new Error("Updated note disappeared before response.");
    db.exec("COMMIT");
    return NextResponse.json({ note: toApiNote(updated) });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
