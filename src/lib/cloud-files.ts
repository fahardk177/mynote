import path from "node:path";
import { one } from "@/lib/db";

export function cloudFilesDirectory() {
  return path.resolve(/*turbopackIgnore: true*/ process.env.USER_FILES_DIR ?? path.join(process.cwd(), "data", "user-files"));
}

export function cloudFilePath(storageKey: string) {
  if (!/^[\da-f-]{36}$/i.test(storageKey)) throw new Error("Invalid cloud file storage key.");
  return path.join(cloudFilesDirectory(), /*turbopackIgnore: true*/ storageKey);
}

export function cloudFilesMaintenanceEnabled() {
  return one<{ value: string }>("SELECT value FROM system_settings WHERE key='maintenance'")?.value === "true";
}
