import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuthOrMcpToken } from "@/lib/server/auth";
import {
  listEditorProjects,
  persistenceInfo,
  upsertEditorProject,
} from "@/lib/server/stateStore";

/**
 * Fila do editor de vídeos (coleção "editor-projects" do stateStore).
 *
 * GET  /api/editor-projects?status=<status>
 *      → { projects, total, persistence }   (leitura aberta)
 * POST /api/editor-projects { id?, contentId, title, method, briefing, ... }
 *      → cria ou atualiza o projeto (id padrão: edicao-<contentId>), com as
 *        7 etapas padrão e histórico. 201 se criou, 200 se atualizou.
 *        Escrita: requireWriteAuth, aceitando também MCP_TOKEN via Bearer
 *        (credencial do agente editor). Sem PANEL_ADMIN_TOKEN, aberta.
 *
 * Atualização de etapa/status/saída: PATCH /api/editor-projects/<id>.
 * O agente também consome a fila pelas tools MCP list_editor_projects,
 * get_editor_project e update_editor_project.
 */

import { requestAdjustment } from "@/lib/server/contentsState";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const params = new URL(request.url).searchParams;
    const status = params.get("status");
    // Exclusividade: a fila pública (lida pelo vigia do Muse) não mostra projetos do Claude.
    // O painel pede ?editor=all; o executor do Claude lê o projeto pelo id.
    const editor = params.get("editor");
    let projects = await listEditorProjects();
    if (editor === "claude") projects = projects.filter((p) => p.editor === "claude");
    else if (editor !== "all") projects = projects.filter((p) => p.editor !== "claude");
    if (status) projects = projects.filter((p) => p.status === status);
    return NextResponse.json({
      projects,
      total: projects.length,
      persistence: persistenceInfo(),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Não foi possível ler a fila do editor." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const denied = requireWriteAuthOrMcpToken(request);
  if (denied) return denied;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Corpo inválido: esperado objeto do projeto { contentId, title, method, briefing }." },
        { status: 400 },
      );
    }
    const hasIdentity =
      (typeof body.id === "string" && body.id) ||
      (typeof body.contentId === "string" && body.contentId) ||
      (typeof body.title === "string" && body.title);
    if (!hasIdentity) {
      return NextResponse.json(
        { error: "Informe ao menos um de: id, contentId ou title." },
        { status: 400 },
      );
    }
    // "Ajuste de trecho" feito na tela do editor num projeto do Claude: vira pedido de
    // ajuste real (re-dispara o Claude), uma vez por ajuste — o navegador reenvia o
    // projeto inteiro a cada salvamento.
    const existing = typeof body.id === "string" ? (await listEditorProjects()).find((p) => p.id === body.id) : undefined;
    const cp = body.clientProject as { adjustments?: { id?: string; start?: string; end?: string; note?: string }[] } | undefined;
    const lastAdj = Array.isArray(cp?.adjustments) ? cp!.adjustments![cp!.adjustments!.length - 1] : undefined;
    const novoAjusteClaude =
      existing?.editor === "claude" &&
      existing.contentId &&
      body.status === "ajuste-solicitado" &&
      lastAdj?.id &&
      lastAdj.note &&
      lastAdj.id !== (existing as unknown as Record<string, unknown>).lastClaudeAdjustmentId;
    // Projeto do Claude: o servidor é a fonte de status, saída, briefing e revisão. A cópia
    // do navegador (reenviada a cada salvamento) só atualiza clientProject.
    if (existing?.editor === "claude" && body.clientProject) {
      for (const k of ["status", "output", "briefing", "method", "review", "editor"]) delete body[k];
    }
    const { project, created } = await upsertEditorProject(body);
    if (novoAjusteClaude && existing) {
      // ponytail: dois salvamentos simultâneos podem disparar duas vezes; serializar se acontecer.
      await requestAdjustment(existing.contentId!, `Trecho ${lastAdj!.start ?? "início"} – ${lastAdj!.end ?? "fim"}: ${lastAdj!.note}`);
      await upsertEditorProject({ id: existing.id, lastClaudeAdjustmentId: lastAdj!.id });
    }
    return NextResponse.json(
      { project, created, persistence: persistenceInfo() },
      { status: created ? 201 : 200 },
    );
  } catch (e) {
    if (e instanceof SyntaxError) {
      return NextResponse.json({ error: "Corpo inválido: esperado JSON." }, { status: 400 });
    }
    const status = (e as { status?: number })?.status ?? 500;
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Não foi possível gravar o projeto." },
      { status },
    );
  }
}
