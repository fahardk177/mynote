import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const contentTypes: Record<string, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params;
  const match = /^([0-9a-f-]{36})\.(png|jpg|webp)$/.exec(filename);
  if (!match) return new NextResponse(null, { status: 404 });
  const directory = path.join(process.cwd(), "data", "theme-previews");
  try {
    const image = await readFile(path.join(directory, filename));
    return new NextResponse(image, {
      headers: {
        "Content-Type": contentTypes[match[2]],
        "Content-Length": String(image.byteLength),
        "Cache-Control": "public, max-age=86400, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return new NextResponse(null, { status: 404 });
    throw error;
  }
}
