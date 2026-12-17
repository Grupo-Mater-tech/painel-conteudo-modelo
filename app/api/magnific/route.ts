import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import {
  MAGNIFIC_INSTRUCOES,
  MagnificError,
  createGeneration,
  getGenerationStatus,
  magnificStatusInfo,
  readMagnificJobs,
  recordMagnificJob,
  updateMagnificJob,
  type MagnificKind,
} from "@/lib/server/magnific";

export const dynamic = "force-dynamic";

/**
 * POST /api/magnific { kind:"image"|"video", prompt, aspectRatio?,
 *   durationSeconds?, creditsEstimate, budgetApproved, contentId? }
 * - budgetApproved !== true → 412 (gate de orçamento: nada é gerado,
 *   nenhum crédito é gasto).
 * - Sem MAGNIFIC_API_KEY → 409 nao-conectado.
 * - Com chave + orçamento: dispara a geração assíncrona real e devolve
 *   taskId/status; o job fica registrado em magnific-jobs.
 *
 * GET /api/magnific?taskId=&kind=image|video → polling real, normaliza
 * { status, state, outputUrl }. Sem taskId: estado da integração + jobs.
 * Atenção: a URL de saída (principalmente vídeo) expira rápido (~30 min
 * no Kling) — baixar/armazenar assim que concluir.
 */

function upstreamError(e: unknown, extra: Record<string, unknown> = {}) {
  if (e instanceof MagnificError) {
    const status = [400, 401, 403, 404, 409, 429].includes(e.status) ? e.status : 502;
    return NextResponse.json(
      { configured: true, state: "erro", error: e.message, raw: e.raw, ...extra },
      { status },
    );
  }
  return NextResponse.json(
    { configured: true, state: "erro", error: "Erro inesperado ao falar com a Magnific.", ...extra },
    { status: 500 },
  );
}

export async function POST(request: NextRequest) {
  const denied = await requireWriteAuth(request);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const kind: MagnificKind | null =
    body.kind === "image" || body.kind === "video" ? body.kind : null;
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const aspectRatio = typeof body.aspectRatio === "string" ? body.aspectRatio : null;
  const durationSeconds =
    typeof body.durationSeconds === "number" ? body.durationSeconds : null;
  const creditsEstimate =
    typeof body.creditsEstimate === "number" ? body.creditsEstimate : null;
  const contentId = typeof body.contentId === "string" && body.contentId ? body.contentId : null;

  if (!kind || !prompt) {
    return NextResponse.json(
      { error: 'kind ("image"|"video") e prompt são obrigatórios.' },
      { status: 400 },
    );
  }

  // Gate de orçamento ANTES de qualquer chamada: sem aprovação explícita,
  // nada é gerado e nenhum crédito é gasto.
  if (body.budgetApproved !== true) {
    return NextResponse.json(
      {
        configured: magnificStatusInfo().configured,
        state: "aguardando-orcamento",
        gate: "orcamento",
        kind,
        contentId,
        creditsEstimate,
        note: "Geração NÃO disparada: falta aprovação de orçamento (budgetApproved=true). Nenhum crédito foi gasto.",
      },
      { status: 412 },
    );
  }

  const info = magnificStatusInfo();
  if (!info.configured) {
    return NextResponse.json(
      {
        configured: false,
        state: "nao-conectado",
        kind,
        contentId,
        creditsEstimate,
        note: info.note,
        envNeeded: info.envNeeded,
        missing: info.missing,
        instrucoes: MAGNIFIC_INSTRUCOES,
      },
      { status: 409 },
    );
  }

  try {
    const result = await createGeneration({ kind, prompt, aspectRatio, durationSeconds });
    const persisted = result.taskId
      ? await recordMagnificJob({
          taskId: result.taskId,
          kind,
          contentId,
          prompt: prompt.slice(0, 500),
          aspectRatio,
          durationSeconds,
          creditsEstimate,
          status: result.rawStatus,
          state: result.state,
          outputUrl: result.outputUrl,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
      : false;
    return NextResponse.json(
      {
        configured: true,
        state: result.state,
        kind,
        contentId,
        taskId: result.taskId,
        status: result.rawStatus,
        outputUrl: result.outputUrl,
        creditsEstimate,
        persisted,
        raw: result.raw,
        note: result.taskId
          ? "Geração assíncrona disparada na Magnific. Faça polling em GET /api/magnific?taskId=…&kind=… até state=concluido; a URL de saída expira rápido, baixe/armazene logo."
          : "A Magnific respondeu sem task_id — geração não confirmada. Não dispare de novo sem conferir os créditos.",
      },
      { status: 202 },
    );
  } catch (e) {
    return upstreamError(e, { kind, contentId, creditsEstimate });
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const taskId = searchParams.get("taskId");
  const kindParam = searchParams.get("kind");
  const info = magnificStatusInfo();

  if (!taskId) {
    const jobs = await readMagnificJobs();
    return NextResponse.json({ ...info, jobs: jobs.slice(0, 20) });
  }
  if (kindParam !== "image" && kindParam !== "video") {
    return NextResponse.json(
      { error: 'kind deve ser "image" ou "video" para o polling.' },
      { status: 400 },
    );
  }
  if (!info.configured) {
    return NextResponse.json(
      {
        configured: false,
        state: "nao-conectado",
        taskId,
        kind: kindParam,
        note: info.note,
        envNeeded: info.envNeeded,
        missing: info.missing,
        instrucoes: MAGNIFIC_INSTRUCOES,
      },
      { status: 409 },
    );
  }

  try {
    const result = await getGenerationStatus(kindParam, taskId);
    const persisted = await updateMagnificJob(taskId, {
      status: result.rawStatus,
      state: result.state,
      outputUrl: result.outputUrl,
    });
    return NextResponse.json({
      configured: true,
      taskId: result.taskId,
      kind: kindParam,
      status: result.rawStatus,
      state: result.state,
      outputUrl: result.outputUrl,
      outputUrls: result.outputUrls,
      persisted,
      raw: result.raw,
      note:
        result.state === "concluido"
          ? "Concluído. A URL de saída expira rápido (vídeo ~30 min) — baixar/armazenar agora."
          : result.state === "erro"
            ? "A tarefa falhou na Magnific. Confira raw/status antes de tentar de novo (créditos)."
            : "Ainda processando na Magnific; continue o polling com intervalo (ex.: 5–10s).",
    });
  } catch (e) {
    return upstreamError(e, { taskId, kind: kindParam });
  }
}
