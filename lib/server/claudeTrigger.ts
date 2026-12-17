/**
 * Gatilho do editor Claude (botão "Editar com Claude").
 *
 * O painel NÃO tem vigia para o Claude: cada clique dispara um workflow do
 * GitHub Actions (workflow_dispatch) que roda no PC do dono (runner
 * self-hosted). Lá o Claude Code edita pelo método do briefing, um segundo
 * Claude revisa e o pacote volta por /api/pipeline/package.
 *
 * Variáveis de ambiente (Vercel):
 *   CLAUDE_DISPATCH_TOKEN    token fine-grained do GitHub com "Actions: write" só no repo do editor
 *   CLAUDE_DISPATCH_REPO     "dono/repo" do editor (ex.: seu-usuario/editor-claude)
 *   CLAUDE_DISPATCH_WORKFLOW arquivo do workflow (padrão: editar.yml)
 *   CLAUDE_DISPATCH_REF      branch (padrão: main)
 * Sem elas o botão continua criando o projeto em "aguardando-claude", mas
 * avisa que o gatilho não está configurado (nada é disparado em silêncio).
 */

export interface ClaudeTriggerResult {
  ok: boolean;
  configured: boolean;
  at: string;
  reason: "producao" | "ajuste";
  error?: string;
  runsUrl?: string;
}

export function claudeTriggerConfigured(): boolean {
  return Boolean(process.env.CLAUDE_DISPATCH_TOKEN?.trim() && process.env.CLAUDE_DISPATCH_REPO?.trim());
}

export async function triggerClaude(input: {
  projectId: string;
  contentId: string;
  reason: "producao" | "ajuste";
}): Promise<ClaudeTriggerResult> {
  const at = new Date().toISOString();
  const token = process.env.CLAUDE_DISPATCH_TOKEN?.trim();
  const repo = process.env.CLAUDE_DISPATCH_REPO?.trim();
  if (!token || !repo) {
    return {
      ok: false,
      configured: false,
      at,
      reason: input.reason,
      error: "Gatilho do Claude não configurado no servidor (CLAUDE_DISPATCH_TOKEN e CLAUDE_DISPATCH_REPO).",
    };
  }
  const workflow = process.env.CLAUDE_DISPATCH_WORKFLOW?.trim() || "editar.yml";
  const ref = process.env.CLAUDE_DISPATCH_REF?.trim() || "main";
  const runsUrl = `https://github.com/${repo}/actions/workflows/${workflow}`;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ref,
        inputs: { projectId: input.projectId, contentId: input.contentId, reason: input.reason },
      }),
    });
    if (res.status === 204) return { ok: true, configured: true, at, reason: input.reason, runsUrl };
    const text = (await res.text().catch(() => "")).slice(0, 300);
    return { ok: false, configured: true, at, reason: input.reason, runsUrl, error: `GitHub respondeu ${res.status}: ${text}` };
  } catch (e) {
    return {
      ok: false,
      configured: true,
      at,
      reason: input.reason,
      runsUrl,
      error: `Falha ao chamar o GitHub: ${e instanceof Error ? e.message : "erro"}`,
    };
  }
}
