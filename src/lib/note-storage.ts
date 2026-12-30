import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

type StorageField = "payload" | "checklist";

function storageKey() {
  const configured = process.env.NOTES_ENCRYPTION_KEY;
  if (!configured) {
    if (process.env.NODE_ENV === "production" && process.env.NEXT_PHASE !== "phase-production-build") {
      throw new Error("NOTES_ENCRYPTION_KEY must be configured in production.");
    }
    return createHash("sha256").update("mynote-local-development-note-storage-key").digest();
  }
  const key = Buffer.from(configured, "base64url");
  if (key.byteLength !== 32) throw new Error("NOTES_ENCRYPTION_KEY must be a 32-byte Base64url key.");
  return key;
}

function associatedData(userId: string, noteId: string, field: StorageField) {
  return Buffer.from(`mynote-storage-v1:${userId}:${noteId}:${field}`);
}

export function assertNoteStorageConfigured() {
  storageKey();
}

export function encryptNoteStorage(userId: string, noteId: string, field: StorageField, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", storageKey(), iv);
  cipher.setAAD(associatedData(userId, noteId, field));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return `mynote-storage-v1:${iv.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptNoteStorage(userId: string, noteId: string, field: StorageField, value: string) {
  const [version, ivText, encryptedText] = value.split(":");
  if (version !== "mynote-storage-v1" || !ivText || !encryptedText) {
    throw new Error(`Stored note ${field} is not encrypted with the configured at-rest format.`);
  }
  const encrypted = Buffer.from(encryptedText, "base64url");
  if (encrypted.byteLength < 16) throw new Error(`Stored note ${field} is truncated.`);
  const decipher = createDecipheriv("aes-256-gcm", storageKey(), Buffer.from(ivText, "base64url"));
  decipher.setAAD(associatedData(userId, noteId, field));
  decipher.setAuthTag(encrypted.subarray(encrypted.byteLength - 16));
  return Buffer.concat([decipher.update(encrypted.subarray(0, -16)), decipher.final()]).toString("utf8");
}
