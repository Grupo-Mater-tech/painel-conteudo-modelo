import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuthOrMcpToken } from "@/lib/server/auth";
import { blobConfigured } from "@/lib/server/stateStore";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
/** Agente sobe o MP4/capa final para o Blob privado e recebe URL tocável na plataforma. */
export async function POST(request: NextRequest) {
  const denied = requireWriteAuthOrMcpToken(request); if (denied) return denied;
  if (!blobConfigured()) return NextResponse.json({ error: "Blob não configurado no servidor" }, { status: 409 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Envie multipart com campo file" }, { status: 400 });
  const folder = String(form?.get("folder") ?? "pacotes").replace(/[^a-z0-9/_-]/gi, "");
  const name = file.name.replace(/[^a-z0-9._-]/gi, "-");
  const pathname = `media/${folder}/${Date.now().toString(36)}-${name}`;
  const { put } = await import("@vercel/blob");
  const blob = await put(pathname, file, { access: "private", addRandomSuffix: false, contentType: file.type && file.type !== "application/octet-stream" ? file.type : name.endsWith(".mp4") ? "video/mp4" : name.endsWith(".webm") ? "video/webm" : name.endsWith(".jpg") || name.endsWith(".jpeg") ? "image/jpeg" : name.endsWith(".png") ? "image/png" : "application/octet-stream" });
  return NextResponse.json({ ok: true, pathname, mediaUrl: `/api/media/${pathname}`, size: file.size, contentType: file.type, blobUrl: blob.url }, { status: 201 });
}
