import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuthOrMcpToken } from "@/lib/server/auth";
import { gateForVideo, latestReviewFor, listReviews, registerReview } from "@/lib/server/contentsState";
import { persistenceInfo } from "@/lib/server/stateStore";
import { REVIEW_CHECKLIST } from "@/lib/review";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";

/**
 * Gate do agente revisor.
 * POST /api/pipeline/review { contentId|projectId, videoUrl?, verdict,
 *   checklist[11 itens {id,passed,note?}], notes?, corrections?[],
 *   framesChecked, transcriptionCheck?{termsChecked[],divergences[]},
 *   reviewer?, reviewId? } — idempotente.
 * Endurecido 2026-12-15 17:55: centralização/margens sem corte, zero
 * sobreposição tag×rosto/rótulo×texto/ficha×legenda (incl. transições)
 * e pronúncia por transcrição × roteiro são bloqueantes com evidência
 * (note) obrigatória; pronúncia passada exige transcriptionCheck sem
 * divergência. Aprovação na checklist antiga não libera o gate.
 * Aprovado do vídeo do pacote libera Em aprovação; reprovado segura em
 * Em revisão e devolve correções ao produtor (projeto ajuste-solicitado).
 * GET /api/pipeline/review?contentId= — histórico + checklist canônica.
 */
export async function POST(request: NextRequest) {
  const denied = requireWriteAuthOrMcpToken(request); if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  try {
    const result = await registerReview(body);
    return NextResponse.json(result, { status: result.deduped ? 200 : 201 });
  } catch (e) {
    const status = (e as { status?: number })?.status ?? 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : "erro" }, { status });
  }
}

export async function GET(request: NextRequest) {
  const contentId = new URL(request.url).searchParams.get("contentId") ?? "";
  const reviews = await listReviews();
  const mine = contentId ? reviews.filter((r) => r.contentId === contentId) : reviews;
  const latest = contentId ? latestReviewFor(reviews, contentId) : null;
  return NextResponse.json({
    reviews: mine,
    latest,
    gate: contentId && latest ? gateForVideo(reviews, contentId, latest.videoUrl) : null,
    checklist: REVIEW_CHECKLIST,
    persistence: persistenceInfo(),
  });
}
