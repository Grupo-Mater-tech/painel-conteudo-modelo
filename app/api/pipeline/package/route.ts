import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuthOrMcpToken } from "@/lib/server/auth";
import { registerPackage, registerReview } from "@/lib/server/contentsState";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";

/**
 * Registra o pacote final PASSANDO PELO GATE do revisor:
 * sem revisão aprovada deste videoUrl, o pacote fica em Em revisão
 * (resposta gated:true) — não entra em Em aprovação.
 * Aceita review inline opcional {review:{verdict,checklist,...}} do
 * agente revisor, registrada antes do pacote com o mesmo videoUrl.
 */
export async function POST(request: NextRequest) {
  const denied = requireWriteAuthOrMcpToken(request); if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  if (!body.contentId || !body.videoUrl) return NextResponse.json({ error: "contentId e videoUrl obrigatórios" }, { status: 400 });
  try {
    if (body.review && typeof body.review === "object") {
      await registerReview({ ...body.review, contentId: String(body.contentId), videoUrl: String(body.videoUrl) });
    }
  } catch (e) {
    const status = (e as { status?: number })?.status ?? 500;
    return NextResponse.json({ error: `Revisão inline recusada: ${e instanceof Error ? e.message : "erro"}` }, { status });
  }
  const result = await registerPackage({ contentId: String(body.contentId), videoUrl: String(body.videoUrl), coverUrl: body.coverUrl ?? null, caption: body.caption ?? null });
  if (!result) return NextResponse.json({ error: "Conteúdo não encontrado" }, { status: 404 });
  return NextResponse.json(result);
}
