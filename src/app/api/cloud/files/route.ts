import { mkdir, rm, writeFile } from "node:fs/promises";
import { renameSync } from "node:fs";
import { NextResponse } from "next/server";
import { db, id, many, one, run, type Row } from "@/lib/db";
import { cloudFilePath, cloudFilesDirectory, cloudFilesMaintenanceEnabled } from "@/lib/cloud-files";
import { errorResponse } from "@/lib/http";
import { getUserPlanLimits } from "@/lib/plan-limits";
import { rateLimit, requireUser } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type CloudFileRow = Row & {
  id: string;
  name: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
};

function fileCount(userId: string) {
  return one<{ count: number }>("SELECT COUNT(*) AS count FROM cloud_files WHERE user_id=?", userId)?.count ?? 0;
}

function fileBytes(userId: string) {
  return one<{ bytes: number }>("SELECT COALESCE(SUM(size_bytes),0) AS bytes FROM cloud_files WHERE user_id=?", userId)?.bytes ?? 0;
}

export async function GET() {
  if (cloudFilesMaintenanceEnabled()) return errorResponse(503, "MAINTENANCE", "Layanan sedang dalam pemeliharaan. Coba lagi nanti.");
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk melihat berkas cloud.");
  const files = many<CloudFileRow>(
    "SELECT id,name,content_type,size_bytes,created_at FROM cloud_files WHERE user_id=? ORDER BY created_at DESC,id DESC",
    user.id,
  );
  const limits = getUserPlanLimits(user.id);
  return NextResponse.json({
    files,
    quota: {
      count: files.length,
      max_files: limits.max_files,
      max_file_size_mb: limits.max_file_size_mb,
      is_free: Number(limits.is_free) === 1,
      base_max_files: limits.base_max_files,
      addon_files: limits.addon_files,
      base_storage_mb: limits.base_storage_mb,
      addon_storage_mb: limits.addon_storage_mb,
      storage_mb: limits.storage_mb,
      used_storage_bytes: fileBytes(user.id),
    },
  });
}

export async function POST(request: Request) {
  if (cloudFilesMaintenanceEnabled()) return errorResponse(503, "MAINTENANCE", "Layanan sedang dalam pemeliharaan. Coba lagi nanti.");
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk mengunggah berkas cloud.");
  if (!rateLimit(`cloud-file-upload:${user.id}`, 30, 60 * 60 * 1000)) {
    return errorResponse(429, "RATE_LIMITED", "Terlalu banyak percobaan unggah. Coba lagi nanti.");
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) {
    return errorResponse(415, "UNSUPPORTED_MEDIA_TYPE", "Gunakan multipart/form-data untuk mengunggah berkas.");
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse(400, "INVALID_MULTIPART", "Data unggahan tidak dapat dibaca.");
  }
  const upload = form.get("file");
  if (!(upload instanceof File)) return errorResponse(400, "FILE_REQUIRED", "Pilih satu berkas untuk diunggah.");

  const limits = getUserPlanLimits(user.id);
  const maxBytes = limits.max_file_size_mb * 1024 * 1024;
  if (upload.size > maxBytes) {
    return errorResponse(413, "FILE_TOO_LARGE", `Ukuran berkas melebihi batas ${limits.max_file_size_mb} MB per file.`);
  }
  const currentCount = fileCount(user.id);
  if (currentCount >= limits.max_files) {
    return errorResponse(422, "FILE_QUOTA_EXCEEDED", `Kuota paket ${limits.name} sudah penuh (${currentCount}/${limits.max_files} file). Hapus berkas lama atau upgrade ke Pro.`);
  }
  if (fileBytes(user.id) + upload.size > limits.storage_mb * 1024 * 1024) {
    return errorResponse(422, "STORAGE_QUOTA_EXCEEDED", "Kapasitas penyimpanan cloud sudah penuh. Hapus berkas lama atau beli add-on penyimpanan.");
  }

  const name = upload.name.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 255);
  if (!name) return errorResponse(400, "INVALID_FILE_NAME", "Nama berkas tidak valid.");
  const contentType = /^[\w.+-]+\/[\w.+-]+$/.test(upload.type) ? upload.type : "application/octet-stream";
  const bytes = Buffer.from(await upload.arrayBuffer());
  const storageKey = id();
  const storagePath = cloudFilePath(storageKey);
  const temporaryPath = cloudFilePath(id());
  let savedCount = currentCount + 1;
  let transactionOpen = false;

  await mkdir(cloudFilesDirectory(), { recursive: true });
  try {
    await writeFile(temporaryPath, bytes, { flag: "wx" });
    db.exec("BEGIN IMMEDIATE");
    transactionOpen = true;
    const lockedCount = fileCount(user.id);
    const lockedLimits = getUserPlanLimits(user.id);
    if (upload.size > lockedLimits.max_file_size_mb * 1024 * 1024) {
      db.exec("ROLLBACK");
      transactionOpen = false;
      await rm(temporaryPath, { force: true });
      return errorResponse(413, "FILE_TOO_LARGE", `Ukuran berkas melebihi batas ${lockedLimits.max_file_size_mb} MB per file.`);
    }
    if (lockedCount >= lockedLimits.max_files) {
      db.exec("ROLLBACK");
      transactionOpen = false;
      await rm(temporaryPath, { force: true });
      return errorResponse(422, "FILE_QUOTA_EXCEEDED", `Kuota paket ${lockedLimits.name} sudah penuh (${lockedCount}/${lockedLimits.max_files} file). Hapus berkas lama atau upgrade ke Pro.`);
    }
    if (fileBytes(user.id) + upload.size > lockedLimits.storage_mb * 1024 * 1024) {
      db.exec("ROLLBACK");
      transactionOpen = false;
      await rm(temporaryPath, { force: true });
      return errorResponse(422, "STORAGE_QUOTA_EXCEEDED", "Kapasitas penyimpanan cloud sudah penuh. Hapus berkas lama atau beli add-on penyimpanan.");
    }
    savedCount = lockedCount + 1;
    renameSync(temporaryPath, storagePath);
    run(
      "INSERT INTO cloud_files(id,user_id,name,content_type,size_bytes,created_at,storage_key) VALUES(?,?,?,?,?,?,?)",
      storageKey, user.id, name, contentType, upload.size, new Date().toISOString(), storageKey,
    );
    db.exec("COMMIT");
    transactionOpen = false;
  } catch (issue) {
    if (transactionOpen) db.exec("ROLLBACK");
    try {
      await Promise.all([rm(temporaryPath, { force: true }), rm(storagePath, { force: true })]);
    } catch (cleanupIssue) {
      throw new AggregateError([issue, cleanupIssue], "Cloud file upload failed and its temporary file could not be removed.");
    }
    throw issue;
  }

  return NextResponse.json({
    file: { id: storageKey, name, content_type: contentType, size_bytes: upload.size },
    quota: {
      count: savedCount,
      max_files: limits.max_files,
      max_file_size_mb: limits.max_file_size_mb,
      is_free: Number(limits.is_free) === 1,
      base_max_files: limits.base_max_files,
      addon_files: limits.addon_files,
      base_storage_mb: limits.base_storage_mb,
      addon_storage_mb: limits.addon_storage_mb,
      storage_mb: limits.storage_mb,
      used_storage_bytes: fileBytes(user.id),
    },
  }, { status: 201 });
}
