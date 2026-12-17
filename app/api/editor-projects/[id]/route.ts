import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuthOrMcpToken } from "@/lib/server/auth";
import {
  listEditorProjects,
  patchEditorProject,
  persistenceInfo,
} from "@/lib/server/stateStore";

/**
 * Um projeto da fila do editor.
 *
 * GET   /api/editor-projects/<id> → { project, persistence } (leitura aberta)
 * PATCH /api/editor-projects/<id>
 *       { stageIndex?, stageStatus?, status?, note?,
 *         output?: { videoUrl, coverUrl, caption } }
 *       Atualiza a etapa (0 Recebido · 1 Voz/transcrição · 2 Composição ·
 *       3 Prévia · 4 Render · 5 Mixagem · 6 Entrega), o status geral
 *       (derivado das etapas quando não informado), a nota e a saída, e
 *       registra tudo no histórico do projeto.
 *       Escrita: requireWriteAuth, aceitando também MCP_TOKEN via Bearer
 *       (é assim que o agente editor reporta progresso). Sem
 *       PANEL_ADMIN_TOKEN, aberta.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const projects = await listEditorProjects();
    const project = projects.find((p) => p.id === params.id);
    if (!project) {
      return NextResponse.json({ error: "Projeto não encontrado na fila do editor." }, { status: 404 });
    }
    return NextResponse.json({ project, persistence: persistenceInfo() });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Não foi possível ler a fila do editor." },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  const denied = requireWriteAuthOrMcpToken(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Corpo inválido: esperado objeto JSON." }, { status: 400 });
    }
    const project = await patchEditorProject(params.id, body);
    if (!project) {
      return NextResponse.json({ error: "Projeto não encontrado na fila do editor." }, { status: 404 });
    }
    return NextResponse.json({ project, persistence: persistenceInfo() });
  } catch (e) {
    if (e instanceof SyntaxError) {
      return NextResponse.json({ error: "Corpo inválido: esperado JSON." }, { status: 400 });
    }
    const status = (e as { status?: number })?.status ?? 500;
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Não foi possível atualizar o projeto." },
      { status },
    );
  }
}
