import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import {
  approvePackage,
  listPipelineJobs,
  requestAdjustment,
  undoApproval,
} from "@/lib/server/contentsState";
import { persistenceInfo } from "@/lib/server/stateStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Aprovação final que dispara o resto do fluxo.
 *
 * POST { action:"approve", contentId, channels?, date?, time?, caption?,
 *        captionByChannel? }
 *   Registra a aprovação (gate do revisor obrigatório), enfileira a
 *   campanha OpenReply quando há palavra-chave e dispara/agenda a
 *   postagem no Upload-Post quando conectado. Sem conexão, o job fica
 *   aguardando-conexao com o motivo — nada é fingido como postado.
 *   Idempotente por conteúdo+videoUrl.
 * POST { action:"request-adjustment", contentId, note }
 *   Observação dele volta o projeto para a fila (ajuste-solicitado);
 *   o vigia acorda o agente para corrigir.
 * POST { action:"undo", contentId }
 *   Desfaz a aprovação enquanto nada foi disparado para fora.
 * GET ?contentId= → jobs pós-aprovação.
 */
export async function POST(request: NextRequest) {
  const denied = requireWriteAuth(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const action = typeof body.action === "string" ? body.action : "approve";
  const contentId = typeof body.contentId === "string" ? body.contentId : "";
  if (!contentId) return NextResponse.json({ error: "contentId obrigatório" }, { status: 400 });
  try {
    if (action === "approve") {
      const result = await approvePackage({
        contentId,
        channels: Array.isArray(body.channels) ? (body.channels as string[]) : undefined,
        date: typeof body.date === "string" ? body.date : undefined,
        time: typeof body.time === "string" ? body.time : undefined,
        caption: typeof body.caption === "string" ? body.caption : undefined,
        captionByChannel:
          body.captionByChannel && typeof body.captionByChannel === "object"
            ? (body.captionByChannel as Record<string, string>)
            : undefined,
        origin: new URL(request.url).origin,
      });
      return NextResponse.json(result);
    }
    if (action === "request-adjustment") {
      const result = await requestAdjustment(contentId, String(body.note ?? ""));
      return NextResponse.json(result);
    }
    if (action === "undo") {
      const result = await undoApproval(contentId);
      return NextResponse.json(result);
    }
    return NextResponse.json(
      { error: 'action deve ser "approve", "request-adjustment" ou "undo".' },
      { status: 400 },
    );
  } catch (e) {
    const status = (e as { status?: number })?.status ?? 500;
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Erro no fluxo de aprovação." },
      { status },
    );
  }
}

export async function GET(request: NextRequest) {
  const contentId = new URL(request.url).searchParams.get("contentId") ?? "";
  const jobs = await listPipelineJobs();
  return NextResponse.json({
    jobs: contentId ? jobs.filter((j) => j.contentId === contentId) : jobs,
    persistence: persistenceInfo(),
  });
}
