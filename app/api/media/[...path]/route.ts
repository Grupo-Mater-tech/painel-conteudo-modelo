import { NextRequest, NextResponse } from "next/server";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
/** Proxy de leitura do Blob privado para o player tocar na plataforma. */
export async function GET(request: NextRequest, { params }: { params: { path: string[] } }) {
  const pathname = params.path.map(decodeURIComponent).join("/");
  if (!pathname.startsWith("media/")) return NextResponse.json({ error: "não encontrado" }, { status: 404 });
  const { get } = await import("@vercel/blob");
  const result = await get(pathname, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return NextResponse.json({ error: "não encontrado" }, { status: 404 });
  const headers = new Headers();
  headers.set("content-type", result.blob.contentType && result.blob.contentType !== "application/octet-stream" ? result.blob.contentType : pathname.endsWith(".mp4") ? "video/mp4" : pathname.endsWith(".jpg") ? "image/jpeg" : pathname.endsWith(".png") ? "image/png" : "application/octet-stream");
  headers.set("cache-control", "private, max-age=3600");
  if (result.blob.size) headers.set("content-length", String(result.blob.size));
  return new Response(result.stream, { headers });
}
