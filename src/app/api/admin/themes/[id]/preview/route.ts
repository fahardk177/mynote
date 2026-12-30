import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const maxBytes = 2 * 1024 * 1024;
const formats = {
  "image/png": { extension: "png", matches: (bytes: Buffer) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  "image/jpeg": { extension: "jpg", matches: (bytes: Buffer) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  "image/webp": { extension: "webp", matches: (bytes: Buffer) => bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" },
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  if (!one("SELECT id FROM themes WHERE id=?", id)) return errorResponse(404, "THEME_NOT_FOUND", "Tema tidak ditemukan.");
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return errorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "Gunakan multipart/form-data untuk mengunggah preview.");
  const form = await request.formData();
  const upload = form.get("preview");
  if (!(upload instanceof File)) return errorResponse(400, "VALIDATION_ERROR", "File preview wajib disertakan.");
  if (upload.size < 1 || upload.size > maxBytes) return errorResponse(413, "PAYLOAD_TOO_LARGE", "Preview harus berukuran maksimal 2 MB.");
  const format = formats[upload.type as keyof typeof formats];
  if (!format) return errorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "Preview harus berupa PNG, JPEG, atau WebP.");
  const bytes = Buffer.from(await upload.arrayBuffer());
  if (!format.matches(bytes)) return errorResponse(415, "INVALID_IMAGE", "Isi file tidak cocok dengan format gambar yang diklaim.");
  const filename = `${randomUUID()}.${format.extension}`;
  const directory = path.join(process.cwd(), "data", "theme-previews");
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, filename), bytes, { flag: "wx" });
  const previewUrl = `/api/theme-previews/${filename}`;
  run("INSERT INTO theme_previews(theme_id,preview_url) VALUES(?,?) ON CONFLICT(theme_id) DO UPDATE SET preview_url=excluded.preview_url,created_at=datetime('now')", id, previewUrl);
  return NextResponse.json({ preview_url: previewUrl });
}
