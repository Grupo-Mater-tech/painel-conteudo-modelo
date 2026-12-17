import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import { sendToProduction } from "@/lib/server/contentsState";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  const denied = requireWriteAuth(request); if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  const contentId = typeof body.contentId === "string" ? body.contentId : "";
  if (!contentId) return NextResponse.json({ error: "contentId obrigatório" }, { status: 400 });
  // "editor": quem edita — "muse" (padrão, vigia do Muse) ou "claude" (gatilho do Claude no PC).
  const editor = body.editor === "claude" ? "claude" : "muse";
  // "estilo": método escolhido no clique. Arquivo Editorial (Método 05) só existe no Claude.
  const metodo = editor === "claude" && body.estilo === "arquivo-editorial" ? "Método 05 · Arquivo Editorial" : undefined;
  const result = await sendToProduction(contentId, typeof body.observation === "string" ? body.observation : undefined, editor, metodo);
  if (!result) return NextResponse.json({ error: "Conteúdo não encontrado" }, { status: 404 });
  return NextResponse.json(result, { status: result.projectCreated ? 201 : 200 });
}
