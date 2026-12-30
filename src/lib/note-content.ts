export type NoteChecklistItem = {
  id: string;
  text: string;
  checked: boolean;
  position: number;
};

export type NoteContent = {
  title: string;
  body: string;
  checklist: NoteChecklistItem[];
};

export class LockedNoteError extends Error {}

export function parseNoteContent(payload: string, fallbackChecklist: NoteChecklistItem[] = []): NoteContent {
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch {
    throw new LockedNoteError("Payload catatan ini tidak memakai format standar yang dapat diedit web.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LockedNoteError("Payload catatan ini tidak memakai format standar yang dapat diedit web.");
  }
  const record = value as Record<string, unknown>;
  if (record.format === "mynote-e2ee-v1" || record.format === "mynote-private-v1") {
    throw new LockedNoteError("Catatan Private/Locked memerlukan dukungan kunci klien yang opsional dan belum diaktifkan.");
  }
  if (record.format !== undefined && record.format !== "mynote-note-v1") {
    throw new LockedNoteError("Payload catatan ini memakai format yang belum didukung editor web.");
  }
  if (typeof record.title !== "string" || typeof record.body !== "string") {
    throw new LockedNoteError("Payload catatan ini tidak memakai format standar yang dapat diedit web.");
  }
  const checklist = Array.isArray(record.checklist) ? record.checklist : fallbackChecklist;
  if (!checklist.every((item) => item && typeof item.id === "string" && typeof item.text === "string" &&
    typeof item.checked === "boolean" && typeof item.position === "number")) {
    throw new LockedNoteError("Checklist catatan tidak memakai format yang dapat diedit web.");
  }
  return {
    title: record.title,
    body: record.body,
    checklist: checklist.map((item) => ({ ...item })),
  };
}

export function serializeNoteContent(content: NoteContent) {
  return JSON.stringify({ format: "mynote-note-v1", ...content });
}
