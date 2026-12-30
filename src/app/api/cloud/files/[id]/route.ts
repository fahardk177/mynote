import { readFile, rm } from "node:fs/promises";
import { NextResponse } from "next/server";
import { one, run, type Row } from "@/lib/db";
import { cloudFilePath, cloudFilesMaintenanceEnabled } from "@/lib/cloud-files";
import { errorResponse } from "@/lib/http";
import { requireUser } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CloudFile = Row & {
  id: string;
  name: string;
  content_type: string;
  storage_key: string;
};

function isMissingFile(issue: unknown) {
  return issue instanceof Error && "code" in issue && issue.code === "ENOENT";
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (cloudFilesMaintenanceEnabled()) return errorResponse(503, "MAINTENANCE", "Layanan sedang dalam pemeliharaan. Coba lagi nanti.");
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk mengunduh berkas cloud.");
  const { id } = await params;
  const file = one<CloudFile>(
    "SELECT id,name,content_type,storage_key FROM cloud_files WHERE id=? AND user_id=?",
    id,
    user.id,
  );
  if (!file) return errorResponse(404, "FILE_NOT_FOUND", "Berkas tidak ditemukan.");

  let contents: Buffer;
  try {
    contents = await readFile(cloudFilePath(file.storage_key));
  } catch (issue) {
    if (isMissingFile(issue)) return errorResponse(404, "FILE_NOT_FOUND", "Berkas tidak tersedia di penyimpanan.");
    throw issue;
  }
  const fallbackName = file.name.replace(/[^ -~]/g, "_").replace(/["\\]/g, "_");
  const encodedName = encodeURIComponent(file.name).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(new Uint8Array(contents), {
    headers: {
      "Content-Type": file.content_type,
      "Content-Length": String(contents.byteLength),
      "Content-Disposition": `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (cloudFilesMaintenanceEnabled()) return errorResponse(503, "MAINTENANCE", "Layanan sedang dalam pemeliharaan. Coba lagi nanti.");
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk menghapus berkas cloud.");
  const { id } = await params;
  const file = one<CloudFile>("SELECT id,storage_key FROM cloud_files WHERE id=? AND user_id=?", id, user.id);
  if (!file) return errorResponse(404, "FILE_NOT_FOUND", "Berkas tidak ditemukan.");
  await rm(cloudFilePath(file.storage_key), { force: true });
  run("DELETE FROM cloud_files WHERE id=? AND user_id=?", id, user.id);
  return NextResponse.json({ ok: true });
}
