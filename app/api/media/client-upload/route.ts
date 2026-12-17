import { NextRequest, NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { requireWriteAuthOrMcpToken } from "@/lib/server/auth";
import { blobConfigured } from "@/lib/server/stateStore";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";

/**
 * Upload DIRETO para o Blob privado (sem passar o arquivo pela função).
 * A rota /api/media/upload recebe o arquivo no corpo e esbarra no limite de
 * ~4,5 MB das funções da Vercel; um Reel tem 25–130 MB. Aqui o servidor só
 * emite um token de upload de curta duração e o agente envia o MP4/capa
 * direto ao Blob (multipart), recebendo de volta a URL tocável /api/media/<pathname>.
 *
 * Uso (Node, no agente):
 *   import { upload } from "@vercel/blob/client";
 *   const b = await upload("media/pacotes/<id>/video.mp4", file, {
 *     access: "private", handleUploadUrl: "<painel>/api/media/client-upload",
 *     multipart: true, headers: { Authorization: "Bearer <MCP_TOKEN>" } });
 * Só caminhos em media/ e tipos de vídeo/imagem; até 2 GB.
 */
export async function POST(request: NextRequest) {
  if (!blobConfigured()) return NextResponse.json({ error: "Blob não configurado no servidor" }, { status: 409 });
  const body = (await request.json().catch(() => null)) as HandleUploadBody | null;
  if (!body) return NextResponse.json({ error: "Corpo inválido" }, { status: 400 });
  // Pedido de token exige a mesma credencial do agente; o aviso de conclusão vem assinado pelo Blob.
  if (body.type === "blob.generate-client-token") {
    const denied = requireWriteAuthOrMcpToken(request); if (denied) return denied;
  }
  try {
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^media\/[a-z0-9/_.-]+$/i.test(pathname)) throw new Error("Caminho deve começar com media/ e não ter caracteres especiais");
        return {
          allowedContentTypes: ["video/mp4", "video/webm", "image/jpeg", "image/png", "image/webp"],
          maximumSizeInBytes: 2 * 1024 * 1024 * 1024,
          addRandomSuffix: true,
          allowOverwrite: false,
        };
      },
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "erro" }, { status: 400 });
  }
}
