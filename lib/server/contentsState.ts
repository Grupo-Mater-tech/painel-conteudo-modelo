import { readContents } from "@/lib/serverStore";
import { getState, listEditorProjects, persistenceInfo, setState, upsertEditorProject } from "@/lib/server/stateStore";
import type { ProjectEditor } from "@/lib/server/stateStore";
import { triggerClaude } from "@/lib/server/claudeTrigger";
import {
  REVIEW_CHECKLIST,
  REVIEW_CHECKLIST_IDS,
  REVIEW_CHECKLIST_VERSION,
  REVIEW_EVIDENCE_REQUIRED_IDS,
  missingChecklistItems,
  reviewReleasesGate,
  type PipelineReview,
} from "@/lib/review";
import { OFFICIAL_VOICE } from "@/lib/voice";
import { queueCampaignsInOpenReply } from "@/lib/server/openreply";
import {
  UploadPostError,
  postVideo,
  recordUploadJob,
  uploadPostStatusInfo,
} from "@/lib/server/uploadPost";
import type {
  ContentItem,
  ContentPipelineInfo,
  PipelineJob,
  PipelineJobStatus,
  PipelineJobType,
  PipelineTimelineEvent,
  StatusId,
} from "@/lib/types";

export const VALID_STATUSES: StatusId[] = ["ideia", "a-gravar", "em-revisao", "gravado", "postado", "em-edicao"];
type Overrides = Record<string, Partial<ContentItem>>;

export async function listContents(): Promise<ContentItem[]> {
  const [overrides, created, deleted] = await Promise.all([
    getState<Overrides>("content-overrides", {}),
    getState<ContentItem[]>("content-created", []),
    getState<string[]>("content-deleted", []),
  ]);
  const base = readContents()
    .filter((c) => !deleted.includes(c.id))
    .map((c) => ({ ...c, ...(overrides[c.id] ?? {}) }));
  const extra = (Array.isArray(created) ? created : [])
    .filter((c) => !deleted.includes(c.id) && !base.some((b) => b.id === c.id))
    .map((c) => ({ ...c, ...(overrides[c.id] ?? {}) }));
  const all = [...base, ...extra];
  // Gate do revisor + andamento real: última revisão, projeto/etapas,
  // jobs pós-aprovação e linha do tempo com horários registrados.
  const [reviews, projects, esteira, events, jobs] = await Promise.all([
    getState<PipelineReview[]>("pipeline-reviews", []),
    listEditorProjects(),
    getState<Record<string, Record<string, unknown>>>("esteira", {}),
    getState<Record<string, unknown>[]>("pipeline-events", []),
    listPipelineJobs(),
  ]);
  const safeReviews = Array.isArray(reviews) ? reviews : [];
  const safeEvents = Array.isArray(events) ? events : [];
  return all.map((c) => {
    const review = latestReviewFor(safeReviews, c.id);
    const project =
      projects.find((p) => p.id === `edicao-${c.id}`) ??
      projects.find((p) => p.contentId === c.id) ??
      null;
    const meta = esteira[c.id] ?? {};
    const pkgVideo =
      project?.output?.videoUrl ??
      (typeof meta.videoUrl === "string" && meta.videoUrl ? meta.videoUrl : null);
    const pipeline = buildPipelineInfo({
      content: c,
      project,
      meta,
      review,
      events: safeEvents.filter((e) => e.contentId === c.id),
      jobs: jobs.filter((j) => j.contentId === c.id),
      packageVideoUrl: pkgVideo,
    });
    return {
      ...c,
      review,
      reviewGate: gateForVideo(safeReviews, c.id, pkgVideo).state,
      pipeline,
    };
  });
}

export async function patchContent(id: string, patch: Partial<ContentItem>) {
  const items = await listContents();
  const current = items.find((c) => c.id === id);
  if (!current) return null;
  const overrides = await getState<Overrides>("content-overrides", {});
  overrides[id] = { ...(overrides[id] ?? {}), ...patch };
  const persistence = await setState("content-overrides", overrides);
  return { item: { ...current, ...patch }, persistence: { ...persistenceInfo(), ...persistence } };
}

export async function createContent(item: ContentItem) {
  const items = await listContents();
  const existing = items.find((c) => c.id === item.id);
  if (existing) return { item: existing, created: false, persistence: persistenceInfo() };
  const created = await getState<ContentItem[]>("content-created", []);
  const persistence = await setState("content-created", [...created, item]);
  return { item, created: true, persistence: { ...persistenceInfo(), ...persistence } };
}

export async function deleteContent(id: string) {
  const deleted = await getState<string[]>("content-deleted", []);
  if (!deleted.includes(id)) await setState("content-deleted", [...deleted, id]);
  return { deleted: id, persistence: persistenceInfo() };
}

export async function recordPipelineEvent(event: Record<string, unknown>) {
  const events = await getState<Record<string, unknown>[]>("pipeline-events", []);
  const entry = { id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, at: new Date().toISOString(), ...event };
  await setState("pipeline-events", [...events.slice(-499), entry]);
  return entry;
}

/* ================= Jobs pós-aprovação + linha do tempo =================
 * Aprovar o pacote não é só um selo: enfileira os próximos passos reais
 * (campanha OpenReply pronta para importar/ativar, postagem/agendamento
 * Upload-Post quando conectado) numa coleção durável e idempotente.
 * Pedir ajuste devolve o projeto para a fila (ajuste-solicitado), que o
 * vigia já acorda. Nada aqui finge conexão que não existe.
 */

export async function listPipelineJobs(): Promise<PipelineJob[]> {
  const jobs = await getState<PipelineJob[]>("pipeline-jobs", []);
  return Array.isArray(jobs) ? jobs : [];
}

async function upsertPipelineJobs(incoming: PipelineJob[]): Promise<PipelineJob[]> {
  if (!incoming.length) return listPipelineJobs();
  const jobs = await listPipelineJobs();
  const byKey = new Map(jobs.map((j) => [j.dedupeKey, j]));
  for (const job of incoming) {
    const existing = byKey.get(job.dedupeKey);
    byKey.set(job.dedupeKey, {
      ...existing,
      ...job,
      id: existing?.id ?? job.id,
      createdAt: existing?.createdAt ?? job.createdAt,
      updatedAt: new Date().toISOString(),
    });
  }
  const next = [...byKey.values()].slice(-500);
  await setState("pipeline-jobs", next);
  return next;
}

function makeJob(input: {
  type: PipelineJobType;
  status: PipelineJobStatus;
  content: ContentItem;
  videoUrl: string | null;
  note: string;
  detail?: Record<string, unknown>;
  dedupeSuffix?: string;
}): PipelineJob {
  const now = new Date().toISOString();
  const dedupeKey = `${input.type}:${input.content.id}:${input.videoUrl ?? "sem-video"}${input.dedupeSuffix ? `:${input.dedupeSuffix}` : ""}`;
  return {
    id: `job-${dedupeHash(dedupeKey)}`,
    dedupeKey,
    type: input.type,
    status: input.status,
    contentId: input.content.id,
    title: input.content.title,
    videoUrl: input.videoUrl,
    note: input.note,
    detail: input.detail,
    createdAt: now,
    updatedAt: now,
  };
}

const EVENT_LABELS: Record<string, string> = {
  "send-to-production": "Ideia aprovada — entrou em produção",
  "package-held-review": "Pacote pronto — entrou em revisão",
  "package-ready": "Pacote liberado para aprovação",
  "review-approved": "Agente revisor aprovou",
  "review-rejected": "Agente revisor reprovou — voltou para correção",
  "package-approved": "Você aprovou o pacote",
  "approval-undone": "Aprovação desfeita",
  "adjustment-requested": "Você pediu ajuste — voltou para a fila",
  "upload-post-queued": "Postagem/agendamento disparado no Upload-Post",
  "upload-post-blocked": "Postagem aguardando conexão do Upload-Post",
  "openreply-queued": "Campanha OpenReply pronta para importar/ativar",
  posted: "Postado e confirmado nos canais",
};

function buildPipelineInfo(input: {
  content: ContentItem;
  project: Awaited<ReturnType<typeof listEditorProjects>>[number] | null;
  meta: Record<string, unknown>;
  review: PipelineReview | null;
  events: Record<string, unknown>[];
  jobs: PipelineJob[];
  packageVideoUrl: string | null;
}): ContentPipelineInfo {
  const { content, project, meta, review, events, jobs } = input;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const timeline: PipelineTimelineEvent[] = events
    .filter((e) => typeof e.at === "string")
    .map((e) => ({
      id: String(e.id ?? `${e.type}-${e.at}`),
      at: String(e.at),
      type: String(e.type ?? "evento"),
      label: EVENT_LABELS[String(e.type)] ?? String(e.type ?? "Atualização"),
      ...(typeof e.note === "string" && e.note ? { note: e.note } : {}),
    }));
  const seenTypes = new Set(timeline.map((e) => e.type));
  const push = (type: string, at: string | null, label: string, note?: string) => {
    // Evento real já registrado vence o sintético do mesmo tipo: sem duplicar.
    if (!at || seenTypes.has(type)) return;
    seenTypes.add(type);
    timeline.push({ id: `${type}-${at}`, at, type, label, ...(note ? { note } : {}) });
  };
  if (project?.createdAt) push("project-created", project.createdAt, "Projeto de edição criado na fila");
  if (review) {
    push(
      review.verdict === "aprovado" ? "review-approved" : "review-rejected",
      review.at,
      review.verdict === "aprovado" ? "Agente revisor aprovou" : "Agente revisor reprovou — voltou para correção",
      review.notes || undefined,
    );
  }
  if (seenTypes.has("package-held-review")) seenTypes.add("package-ready");
  push("package-ready", str(meta.packageReadyAt), content.status === "gravado" ? "Pacote pronto para sua aprovação" : "Pacote registrado");
  push("package-approved", str(meta.packageApprovedAt), "Você aprovou o pacote");
  push("adjustment-requested", str(meta.adjustmentAt), "Você pediu ajuste — voltou para a fila", str(meta.adjustmentNote) ?? undefined);
  timeline.sort((a, b) => a.at.localeCompare(b.at));
  return {
    projectId: project?.id ?? null,
    projectStatus: project?.status ?? null,
    projectUpdatedAt: project?.updatedAt ?? null,
    method: project?.method ?? null,
    stages: (project?.stages ?? []).map((s) => ({
      name: s.name,
      status: s.status,
      note: s.note ?? "",
      updatedAt: s.updatedAt,
    })),
    packageVideoUrl: input.packageVideoUrl,
    packageCoverUrl:
      project?.output?.coverUrl ?? str(meta.coverUrl),
    packageReadyAt: str(meta.packageReadyAt),
    packageApprovedAt: str(meta.packageApprovedAt),
    approvedVideoUrl: str(meta.approvedVideoUrl),
    adjustmentNote: str(meta.adjustmentNote),
    adjustmentAt: str(meta.adjustmentAt),
    jobs: [...jobs].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    timeline,
  };
}

function flowError(message: string, status = 400): Error {
  return Object.assign(new Error(message), { status });
}

/** Gatilho servidor atômico e idempotente: status + projeto + evento. */
/** Versão anterior deixa de valer: zera a aprovação e cancela postagens ainda não disparadas. */
async function invalidarVersaoAprovada(contentId: string, motivo: string, extra: Record<string, unknown> = {}) {
  const esteira = await getState<Record<string, Record<string, unknown>>>("esteira", {});
  esteira[contentId] = { ...(esteira[contentId] ?? {}), packageApprovedAt: null, approvedVideoUrl: null, ...extra };
  await setState("esteira", esteira);
  const pending = (await listPipelineJobs()).filter(
    (j) =>
      j.contentId === contentId &&
      ["aguardando-agente", "aguardando-post", "aguardando-conexao", "pronta-para-importar"].includes(j.status),
  );
  if (pending.length)
    await upsertPipelineJobs(
      pending.map((j) => ({ ...j, status: "cancelado" as PipelineJobStatus, note: `Cancelado: ${motivo}. Nova versão gera jobs novos.` })),
    );
}

export async function sendToProduction(contentId: string, observation?: string, editor: ProjectEditor = "muse", metodoEscolhido?: string) {
  const items = await listContents();
  const content = items.find((c) => c.id === contentId);
  if (!content) return null;
  const anterior = (await listEditorProjects()).find((p) => p.id === `edicao-${content.id}`);
  // Clique repetido no Claude com edição já em curso e gatilho aceito: não enfileira outra rodada.
  // Se o gatilho anterior falhou, o clique serve para disparar de novo.
  const prev = anterior as unknown as { claudeTrigger?: { ok?: boolean } } | undefined;
  if (
    editor === "claude" && anterior?.editor === "claude" &&
    ["aguardando-claude", "em-edicao"].includes(anterior.status) && prev?.claudeTrigger?.ok
  )
    return { ok: true, content, project: anterior, projectCreated: false, editor, trigger: prev.claudeTrigger, duplicate: true, persistence: persistenceInfo() };
  await invalidarVersaoAprovada(content.id, `reenviado para produção (${editor === "claude" ? "Claude" : "Muse"})`);
  const obs = (observation ?? content.observation ?? "").trim();
  const patched = await patchContent(contentId, {
    status: "a-gravar",
    ...(obs ? { observation: obs } : {}),
  });
  const method = metodoEscolhido ?? (content.category === 1 ? "Método 02 · Notícias" : "Método 01 · Ferramentas");
  const briefing = {
    tipo: "briefing-edicao-video",
    modo: "automatico-oficial",
    contentId: content.id,
    title: content.title,
    category: content.category,
    categoryName: content.categoryName,
    method,
    hook: content.hook,
    script: content.script,
    caption: content.caption,
    ctaKeyword: content.ctaKeyword,
    dm: content.dm,
    sourceHandle: content.sourceHandle,
    sourceUrl: content.sourceUrl,
    driveUrl: content.driveUrl,
    observation: obs || null,
    editor,
    voice: OFFICIAL_VOICE,
    expectedOutput: { format: "1080x1920 (9:16)", cover: true, caption: true, channels: ["instagram", "tiktok", "youtube"] },
  };
  const { project, created } = await upsertEditorProject({
    id: `edicao-${content.id}`,
    contentId: content.id,
    title: content.title,
    method,
    briefing,
    editor,
    status: editor === "claude" ? "aguardando-claude" : "aguardando-agente",
    ...(editor === "claude"
      ? { lastClaudeAdjustmentId: ((anterior as unknown as { clientProject?: { adjustments?: { id?: string }[] } })?.clientProject?.adjustments ?? []).slice(-1)[0]?.id ?? null }
      : {}),
  });
  // Botão do Claude: dispara o gatilho na hora (o Muse nem enxerga este projeto).
  const trigger = editor === "claude"
    ? await triggerClaude({ projectId: project.id, contentId: content.id, reason: "producao" })
    : null;
  if (trigger) await upsertEditorProject({ id: project.id, editor, claudeTrigger: trigger });
  const event = await recordPipelineEvent({
    type: "send-to-production",
    contentId: content.id,
    title: content.title,
    method,
    projectId: project.id,
    projectCreated: created,
    editor,
    ...(trigger ? { trigger } : {}),
  });
  return {
    ok: true,
    content: patched?.item ?? { ...content, status: "a-gravar" as StatusId },
    project,
    projectCreated: created,
    editor,
    trigger,
    event,
    persistence: persistenceInfo(),
  };
}

/* ================= Gate do agente revisor =================
 * Regra do dono (2026-12-15): antes de Em aprovação, um agente revisor
 * independente assiste/analisa o vídeo final e registra o veredito.
 * Pacote sem revisão aprovada fica em "Em revisão"; reprovado segura o
 * pacote e volta ao produtor com correções; só aprovado libera.
 * A revisão vale para um videoUrl exato — versão nova exige revisão nova.
 * Endurecimento 2026-12-15 17:55 (PLANO MUSK V2 aprovado com rosto
 * descentralizado/cortado, tag sobre rosto, rótulo sobre texto e "IA"
 * mal pronunciado): checklist de 11 itens, 3 bloqueantes com evidência
 * obrigatória + transcriptionCheck; aprovação na checklist antiga não
 * libera mais (pacote intacto, re-revisão obrigatória antes de postar).
 */

export async function listReviews(): Promise<PipelineReview[]> {
  const reviews = await getState<PipelineReview[]>("pipeline-reviews", []);
  return Array.isArray(reviews) ? reviews : [];
}

export function latestReviewFor(
  reviews: PipelineReview[],
  contentId: string,
  videoUrl?: string,
): PipelineReview | null {
  const mine = reviews.filter(
    (r) => r.contentId === contentId && (videoUrl === undefined || r.videoUrl === videoUrl),
  );
  return mine.length ? mine[mine.length - 1] : null;
}

async function currentPackageVideoUrl(contentId: string): Promise<string | null> {
  const projects = await listEditorProjects();
  const project = projects.find((p) => p.id === `edicao-${contentId}`);
  if (project?.output?.videoUrl) return project.output.videoUrl;
  const esteira = await getState<Record<string, Record<string, unknown>>>("esteira", {});
  const url = esteira[contentId]?.videoUrl;
  return typeof url === "string" && url ? url : null;
}

export type GateState = "aprovado" | "reprovado" | "aguardando-revisao";

export function gateForVideo(
  reviews: PipelineReview[],
  contentId: string,
  videoUrl: string | null,
): {
  state: GateState;
  released: boolean;
  review: PipelineReview | null;
  outdatedChecklist: boolean;
  missingChecklistItems: { id: string; label: string }[];
} {
  const review = videoUrl ? latestReviewFor(reviews, contentId, videoUrl) : null;
  if (reviewReleasesGate(review))
    return { state: "aprovado", released: true, review, outdatedChecklist: false, missingChecklistItems: [] };
  if (review?.verdict === "reprovado")
    return { state: "reprovado", released: false, review, outdatedChecklist: false, missingChecklistItems: missingChecklistItems(review) };
  // Aprovado na checklist antiga (pré-endurecimento) não libera mais:
  // pacote intacto, mas exige re-revisão nos itens novos antes de postar.
  const outdated = review?.verdict === "aprovado";
  return {
    state: "aguardando-revisao",
    released: false,
    review,
    outdatedChecklist: outdated,
    missingChecklistItems: outdated ? missingChecklistItems(review) : [],
  };
}

function gateNextStep(
  state: GateState,
  gate?: { outdatedChecklist?: boolean; missingChecklistItems?: { id: string }[] },
): string {
  if (state === "aprovado")
    return "Revisão aprovada registrada — pacote liberado para Em aprovação (dono).";
  if (state === "reprovado")
    return "Revisor reprovou: pacote segurado em Em revisão. Produtor corrige os itens do relatório, sobe a versão nova e registra o pacote de novo; depois o revisor revisa a versão nova.";
  if (gate?.outdatedChecklist)
    return `Aprovação anterior à checklist endurecida (${REVIEW_CHECKLIST.length} itens) não libera mais: o pacote está intacto, mas o revisor precisa re-revisar este mesmo vídeo conferindo os itens que faltam (${(gate.missingChecklistItems ?? []).map((i) => i.id).join(", ")}) e registrar o veredito novo em POST /api/pipeline/review antes de aprovar/postar.`;
  return "Pacote segurado em Em revisão: o agente revisor precisa assistir ao vídeo e registrar o veredito em POST /api/pipeline/review. Só veredito aprovado libera para Em aprovação.";
}

/**
 * Registra pacote final (vídeo+capa+legenda) PASSANDO PELO GATE:
 * com revisão aprovada deste videoUrl → Em aprovação; sem revisão ou
 * reprovado → fica em Em revisão (nunca chega ao dono sem revisor).
 */
export async function registerPackage(input: {
  contentId: string;
  videoUrl: string;
  coverUrl?: string | null;
  caption?: string | null;
}) {
  const items = await listContents();
  const content = items.find((c) => c.id === input.contentId);
  if (!content) return null;
  const caption = input.caption?.trim() ? input.caption : content.caption;
  const reviews = await listReviews();
  const gate = gateForVideo(reviews, content.id, input.videoUrl);
  const status: StatusId =
    content.status === "postado" ? "postado" : gate.released ? "gravado" : "em-revisao";
  await patchContent(input.contentId, { status, caption });
  const { project } = await upsertEditorProject({
    id: `edicao-${content.id}`,
    contentId: content.id,
    title: content.title,
    method: content.category === 1 ? "Método 02 · Notícias" : "Método 01 · Ferramentas",
    status: gate.released
      ? "previa-pronta"
      : gate.state === "reprovado"
        ? "ajuste-solicitado"
        : "em-revisao",
    output: { videoUrl: input.videoUrl, coverUrl: input.coverUrl ?? null, caption },
    ...(gate.review ? { review: gate.review } : {}),
  });
  const esteira = await getState<Record<string, Record<string, unknown>>>("esteira", {});
  esteira[content.id] = {
    ...(esteira[content.id] ?? {}),
    videoUrl: input.videoUrl,
    coverUrl: input.coverUrl ?? "",
    packageApprovedAt: null,
    packageReadyAt: new Date().toISOString(),
    reviewVerdict: gate.review?.verdict ?? null,
    reviewAt: gate.review?.at ?? null,
  };
  await setState("esteira", esteira);
  const event = await recordPipelineEvent({
    type: gate.released ? "package-ready" : "package-held-review",
    contentId: content.id,
    title: content.title,
    projectId: project.id,
    gate: gate.state,
  });
  return {
    ok: true,
    gated: !gate.released,
    gate: { state: gate.state, released: gate.released, review: gate.review, outdatedChecklist: gate.outdatedChecklist, missingChecklistItems: gate.missingChecklistItems, nextStep: gateNextStep(gate.state, gate) },
    content: { ...content, status, caption, review: gate.review, reviewGate: gate.state },
    project,
    event,
    persistence: persistenceInfo(),
  };
}

function reviewError(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

function dedupeHash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export interface RegisterReviewInput {
  contentId?: string;
  projectId?: string;
  videoUrl?: string;
  verdict?: string;
  checklist?: unknown;
  notes?: string;
  corrections?: unknown;
  framesChecked?: unknown;
  transcriptionCheck?: unknown;
  reviewer?: string;
  reviewId?: string;
}

/**
 * Registra o veredito do agente revisor (idempotente) e aplica o gate:
 * aprovado do vídeo do pacote → Em aprovação; reprovado → segura em
 * Em revisão + projeto em ajuste-solicitado (vigia acorda o produtor).
 * Lança erro status=400 com o caminho certo quando o payload é inválido.
 */
export async function registerReview(input: RegisterReviewInput) {
  // Resolve o conteúdo (contentId direto ou via projectId edicao-<contentId>).
  let contentId = typeof input.contentId === "string" ? input.contentId.trim() : "";
  const projectIdInput = typeof input.projectId === "string" ? input.projectId.trim() : "";
  if (!contentId && projectIdInput) {
    const projects = await listEditorProjects();
    const project = projects.find((p) => p.id === projectIdInput);
    contentId =
      project?.contentId ??
      (projectIdInput.startsWith("edicao-") ? projectIdInput.slice("edicao-".length) : "");
  }
  if (!contentId)
    throw reviewError("Informe contentId (ou projectId no formato edicao-<contentId>).");
  const items = await listContents();
  const content = items.find((c) => c.id === contentId);
  if (!content)
    throw Object.assign(new Error(`Conteúdo não encontrado: ${contentId}`), { status: 404 });
  const projectId = projectIdInput || `edicao-${content.id}`;

  const verdict = input.verdict;
  if (verdict !== "aprovado" && verdict !== "reprovado")
    throw reviewError('verdict obrigatório: "aprovado" ou "reprovado".');

  const packageVideoUrl = await currentPackageVideoUrl(content.id);
  const videoUrl =
    (typeof input.videoUrl === "string" && input.videoUrl.trim()) || packageVideoUrl || "";
  if (!videoUrl)
    throw reviewError(
      "videoUrl obrigatório: informe o vídeo revisado ou registre o pacote antes (POST /api/pipeline/package) para revisar o vídeo do pacote.",
    );

  // Checklist objetiva: os 11 itens canônicos, todos, com passed booleano.
  if (!Array.isArray(input.checklist))
    throw reviewError(
      `checklist obrigatória: array com os ${REVIEW_CHECKLIST.length} itens (${REVIEW_CHECKLIST_IDS.join(", ")}), cada um {id, passed, note?}.`,
    );
  const byId = new Map<string, { passed: boolean; note?: string; label?: string }>();
  for (const raw of input.checklist as Record<string, unknown>[]) {
    if (!raw || typeof raw.id !== "string" || typeof raw.passed !== "boolean")
      throw reviewError("Cada item da checklist precisa de {id: string, passed: boolean, note?}.");
    if (byId.has(raw.id))
      throw reviewError(`Item duplicado na checklist: ${raw.id}. Cada item uma vez só.`);
    byId.set(raw.id, {
      passed: raw.passed,
      note: typeof raw.note === "string" ? raw.note : undefined,
      label: typeof raw.label === "string" ? raw.label : undefined,
    });
  }
  const missing = REVIEW_CHECKLIST_IDS.filter((id) => !byId.has(id));
  if (missing.length)
    throw reviewError(
      `Checklist incompleta — faltam: ${missing.join(", ")}. O revisor confere os ${REVIEW_CHECKLIST.length} itens sempre.`,
    );
  // Itens bloqueantes do endurecimento exigem evidência escrita (note):
  // passou ou falhou, o revisor diz o que conferiu (planos/timestamps/termos).
  const semEvidencia = REVIEW_EVIDENCE_REQUIRED_IDS.filter(
    (id) => !(byId.get(id)?.note ?? "").trim(),
  );
  if (semEvidencia.length)
    throw reviewError(
      `Evidência obrigatória (note) nos itens bloqueantes: faltou note em ${semEvidencia.join(", ")}. ` +
        "Centralização/sobreposição: cite planos e timestamps conferidos (inclusive transições). " +
        "Pronúncia: cite a transcrição automática comparada ao roteiro e os termos conferidos.",
    );
  // Pronúncia: transcriptionCheck estruturado é obrigatório para marcar
  // o item como passado — sem transcrição × roteiro, não há aprovação.
  const tcRaw =
    input.transcriptionCheck && typeof input.transcriptionCheck === "object"
      ? (input.transcriptionCheck as Record<string, unknown>)
      : null;
  const termsChecked = Array.isArray(tcRaw?.termsChecked)
    ? tcRaw.termsChecked.filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
    : [];
  const divergences = Array.isArray(tcRaw?.divergences)
    ? tcRaw.divergences.filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
    : [];
  const transcriptionCheck =
    termsChecked.length || divergences.length
      ? {
          termsChecked,
          divergences,
          ...(typeof tcRaw?.method === "string" && tcRaw.method.trim()
            ? { method: tcRaw.method.trim() }
            : {}),
        }
      : undefined;
  if (byId.get("pronuncia-transcricao")?.passed) {
    if (!termsChecked.length)
      throw reviewError(
        'pronuncia-transcricao passou exige transcriptionCheck {termsChecked: ["IA", "nome próprio", "número"...], divergences: []}: transcreva o áudio final (ASR), compare ao roteiro (siglas, nomes próprios, números) e liste os termos conferidos.',
      );
    if (divergences.length)
      throw reviewError(
        `pronuncia-transcricao com divergência na transcrição (${divergences.join("; ")}) não pode passar: veredito reprovado, regenerar a narração e revisar a versão nova.`,
      );
  }
  const checklist = [
    ...REVIEW_CHECKLIST.map((def) => ({
      id: def.id,
      label: def.label,
      passed: byId.get(def.id)!.passed,
      ...(byId.get(def.id)!.note ? { note: byId.get(def.id)!.note } : {}),
    })),
    ...[...byId.entries()]
      .filter(([id]) => !REVIEW_CHECKLIST_IDS.includes(id))
      .map(([id, v]) => ({ id, label: v.label ?? id, passed: v.passed, ...(v.note ? { note: v.note } : {}) })),
  ];
  const failed = checklist.filter((c) => !c.passed);
  if (verdict === "aprovado" && failed.length)
    throw reviewError(
      `Veredito aprovado com item falhado (${failed.map((f) => f.id).join(", ")}): ou corrige e revisa de novo, ou o veredito é reprovado com as correções.`,
    );
  if (verdict === "reprovado" && failed.length === 0)
    throw reviewError(
      "Veredito reprovado exige ao menos um item da checklist com passed=false (o que exatamente falhou).",
    );

  const framesChecked = input.framesChecked;
  const framesOk =
    (typeof framesChecked === "number" && framesChecked > 0) ||
    (Array.isArray(framesChecked) && framesChecked.length > 0);
  if (!framesOk)
    throw reviewError(
      "framesChecked obrigatório: quantos frames você conferiu (número > 0) ou a lista de timestamps conferidos — o revisor tem que ter olhado o vídeo.",
    );

  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  const corrections = Array.isArray(input.corrections)
    ? input.corrections.filter((c): c is string => typeof c === "string" && Boolean(c.trim()))
    : typeof input.corrections === "string" && input.corrections.trim()
      ? [input.corrections.trim()]
      : [];
  if (verdict === "reprovado" && corrections.length === 0 && !notes)
    throw reviewError(
      "Reprovado exige corrections[] (o que o produtor tem que corrigir, item a item) ou notes explicando.",
    );

  // Idempotência: reviewId do chamador ou hash do conteúdo da revisão.
  const dedupeKey =
    (typeof input.reviewId === "string" && input.reviewId.trim()) ||
    `auto-${dedupeHash(JSON.stringify({ contentId: content.id, videoUrl, verdict, checklist, notes, corrections, transcriptionCheck }))}`;
  const reviews = await listReviews();
  const existing = reviews.find((r) => r.id === dedupeKey && r.contentId === content.id);
  const review: PipelineReview =
    existing ??
    ({
      id: dedupeKey,
      contentId: content.id,
      projectId,
      videoUrl,
      verdict,
      checklist,
      notes,
      corrections,
      framesChecked: framesChecked as number | string[],
      checklistVersion: REVIEW_CHECKLIST_VERSION,
      ...(transcriptionCheck ? { transcriptionCheck } : {}),
      reviewer: (typeof input.reviewer === "string" && input.reviewer.trim()) || "agente-revisor",
      at: new Date().toISOString(),
    } as PipelineReview);
  if (!existing) await setState("pipeline-reviews", [...reviews.slice(-499), review]);

  // Aplica o gate (idempotente também no retry).
  const matchesPackage = packageVideoUrl !== null && packageVideoUrl === videoUrl;
  const released = verdict === "aprovado" && matchesPackage;
  let status: StatusId = content.status;
  if (content.status !== "postado") {
    if (released) status = "gravado";
    else if (verdict === "reprovado") status = "em-revisao";
    else if (content.status !== "gravado") status = "em-revisao"; // aprovado, aguardando o pacote deste vídeo
  }
  if (status !== content.status) await patchContent(content.id, { status });

  const { project } = await upsertEditorProject({
    id: projectId,
    contentId: content.id,
    title: content.title,
    method: content.category === 1 ? "Método 02 · Notícias" : "Método 01 · Ferramentas",
    status: released ? "previa-pronta" : verdict === "reprovado" ? "ajuste-solicitado" : "em-revisao",
    review,
    ...(packageVideoUrl ? {} : { output: { videoUrl, coverUrl: null, caption: content.caption } }),
  });

  const esteira = await getState<Record<string, Record<string, unknown>>>("esteira", {});
  esteira[content.id] = {
    ...(esteira[content.id] ?? {}),
    reviewVerdict: verdict,
    reviewAt: review.at,
  };
  await setState("esteira", esteira);

  const event = existing
    ? null
    : await recordPipelineEvent({
        type: verdict === "aprovado" ? "review-approved" : "review-rejected",
        contentId: content.id,
        title: content.title,
        projectId,
        reviewId: review.id,
        released,
      });

  const gateState: GateState = released
    ? "aprovado"
    : verdict === "reprovado"
      ? "reprovado"
      : "aguardando-revisao";
  return {
    ok: true,
    deduped: Boolean(existing),
    review,
    gate: {
      state: gateState,
      released,
      review,
      outdatedChecklist: false,
      missingChecklistItems: missingChecklistItems(review),
      nextStep: released
        ? gateNextStep("aprovado")
        : verdict === "aprovado"
          ? "Revisão aprovada registrada para este videoUrl. Registre o pacote com este mesmo videoUrl (POST /api/pipeline/package) e ele entra direto em Em aprovação."
          : gateNextStep("reprovado"),
    },
    content: { ...content, status, review, reviewGate: gateState },
    project,
    event,
    persistence: persistenceInfo(),
  };
}

/**
 * Trava da transição manual para Em aprovação (PATCH de status):
 * sem revisão aprovada do vídeo do pacote, não entra. Quem já está em
 * Em aprovação/Postado (pacote anterior ao gate) não é rebaixado por isto.
 */
export async function assertCanEnterApproval(contentId: string) {
  const items = await listContents();
  const content = items.find((c) => c.id === contentId);
  if (!content)
    throw Object.assign(new Error("Conteúdo não encontrado"), { status: 404 });
  if (content.status === "gravado" || content.status === "postado") return content;
  const packageVideoUrl = await currentPackageVideoUrl(contentId);
  const gate = gateForVideo(await listReviews(), contentId, packageVideoUrl);
  if (!gate.released)
    throw Object.assign(
      new Error(
        `Gate do revisor: este pacote ainda não tem revisão aprovada na checklist atual de ${REVIEW_CHECKLIST.length} itens (${gate.state}${gate.outdatedChecklist ? ", aprovação antiga não libera mais" : ""}). Ele fica em Em revisão até o agente revisor assistir ao vídeo e registrar veredito aprovado em POST /api/pipeline/review — só então entra em Em aprovação.`,
      ),
      { status: 409 },
    );
  return content;
}

/* ================= Aprovação final que dispara o resto ================= */

type ChannelId = "instagram" | "tiktok" | "youtube";
const CHANNEL_IDS: ChannelId[] = ["instagram", "tiktok", "youtube"];

interface EsteiraChannel {
  selected: boolean;
  state: string;
  manual: boolean;
  url: string;
  confirmedAt: string | null;
}

function normalizeChannelsMeta(raw: unknown): Record<ChannelId, EsteiraChannel> {
  const base = (raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown>>;
  const out = {} as Record<ChannelId, EsteiraChannel>;
  for (const id of CHANNEL_IDS) {
    const c = base[id] ?? {};
    out[id] = {
      selected: c.selected !== false,
      state: typeof c.state === "string" ? c.state : "nao-postado",
      manual: c.manual === true,
      url: typeof c.url === "string" ? c.url : "",
      confirmedAt: typeof c.confirmedAt === "string" ? c.confirmedAt : null,
    };
  }
  return out;
}

export interface ApprovePackageInput {
  contentId: string;
  channels?: string[];
  date?: string;
  time?: string;
  caption?: string;
  captionByChannel?: Record<string, string>;
  origin?: string;
}

/**
 * Aprovação final do dono: registra, enfileira campanha OpenReply
 * (quando há palavra-chave) e dispara/agenda a postagem no Upload-Post
 * quando conectado. Sem conexão, o job fica aguardando-conexao com o
 * motivo exato — nada é fingido como postado. Idempotente por
 * conteúdo+videoUrl: clique duplo não posta duas vezes.
 */
export async function approvePackage(input: ApprovePackageInput) {
  const items = await listContents();
  const content = items.find((c) => c.id === input.contentId);
  if (!content) throw flowError("Conteúdo não encontrado", 404);
  if (content.status !== "gravado" && content.status !== "postado")
    throw flowError(
      `Este pacote ainda não está em Em aprovação (status atual: ${content.status}). Ele só pode ser aprovado depois de passar pelo agente revisor.`,
      409,
    );
  if (content.reviewGate !== "aprovado")
    throw flowError(
      "Gate do revisor: este vídeo ainda não tem revisão aprovada na checklist atual (11 itens, com centralização, zero sobreposição tag×rosto/rótulo×texto e pronúncia por transcrição), então a aprovação final/postagem fica travada até o agente revisor liberar o pacote. Aprovação antiga não vale mais.",
      409,
    );
  const videoUrl = content.pipeline?.packageVideoUrl ?? (await currentPackageVideoUrl(content.id));
  if (!videoUrl) throw flowError("Pacote sem vídeo anexado — não há o que aprovar/postar.", 409);

  const esteira = await getState<Record<string, Record<string, unknown>>>("esteira", {});
  const meta: Record<string, unknown> = { ...(esteira[content.id] ?? {}) };
  const channelsMeta = normalizeChannelsMeta(meta.channels);
  const requested = Array.isArray(input.channels)
    ? CHANNEL_IDS.filter((id) => input.channels!.includes(id))
    : CHANNEL_IDS.filter((id) => channelsMeta[id].selected);
  const isManual = meta.isManual === true;
  if (!isManual && requested.length === 0)
    throw flowError("Selecione pelo menos um canal (Instagram, TikTok ou YouTube) para aprovar e disparar a postagem.", 400);
  for (const id of CHANNEL_IDS) channelsMeta[id].selected = requested.includes(id);

  const caption = typeof input.caption === "string" && input.caption.trim() ? input.caption : content.caption;
  if (caption !== content.caption) await patchContent(content.id, { caption });
  const date = typeof input.date === "string" ? input.date : typeof meta.date === "string" ? meta.date : "";
  const time = typeof input.time === "string" ? input.time : typeof meta.time === "string" ? meta.time : "";
  const alreadyApproved =
    typeof meta.packageApprovedAt === "string" && meta.approvedVideoUrl === videoUrl;
  const approvedAt = alreadyApproved ? String(meta.packageApprovedAt) : new Date().toISOString();

  const existingJobs = (await listPipelineJobs()).filter((j) => j.contentId === content.id);
  const jobsToSave: PipelineJob[] = [];
  const notes: string[] = [];

  // 1) Campanha OpenReply nasce da palavra-chave + DM do conteúdo.
  if (content.ctaKeyword && content.dm) {
    const postUrl = channelsMeta.instagram.url || "";
    const queued = await queueCampaignsInOpenReply([
      {
        contentId: content.id,
        title: content.title,
        keyword: content.ctaKeyword,
        dm: content.dm,
        postUrl,
      },
    ]);
    const existing = existingJobs.find(
      (j) => j.type === "openreply-campaign" && j.videoUrl === videoUrl && j.status !== "cancelado",
    );
    jobsToSave.push(
      makeJob({
        type: "openreply-campaign",
        status: existing?.status === "concluido" ? "concluido" : "aguardando-agente",
        content,
        videoUrl,
        note: postUrl
          ? `Campanha "${content.ctaKeyword}" na fila: agente importa/ativa no OpenReply ligada ao post publicado.`
          : `Campanha "${content.ctaKeyword}" pronta na fila: agente importa pausada no OpenReply e ativa quando o post estiver no ar.`,
        detail: {
          keyword: content.ctaKeyword,
          importUrl: queued.importUrl,
          importJson: queued.importJson,
          persisted: queued.persisted,
          postUrl: postUrl || null,
        },
      }),
    );
    notes.push(`Campanha ${content.ctaKeyword} enfileirada para o OpenReply (import pausado; ativa com o post no ar).`);
    if (!existing)
      await recordPipelineEvent({ type: "openreply-queued", contentId: content.id, title: content.title, keyword: content.ctaKeyword });
  }

  // 2) Postagem/agendamento Upload-Post (ou job honesto aguardando conexão).
  let nextStatus: StatusId = content.status;
  if (isManual) {
    jobsToSave.push(
      makeJob({
        type: "upload-post",
        status: "cancelado",
        content,
        videoUrl,
        note: "Trilha manual: você mesmo posta no app para escolher a música — Upload-Post não entra.",
      }),
    );
    notes.push("Trilha manual: postagem fica com você no app; a campanha já foi enfileirada.");
  } else {
    const existingUpload = existingJobs.find(
      (j) => j.type === "upload-post" && j.videoUrl === videoUrl && j.status !== "cancelado",
    );
    const alreadySent =
      existingUpload &&
      ["processando", "agendado", "concluido"].includes(existingUpload.status);
    const uncertain = existingUpload?.detail?.uncertain === true;
    if (alreadySent || uncertain) {
      notes.push(
        uncertain
          ? "Postagem já disparada uma vez e o resultado ficou incerto — confira a confirmação por canal antes de reenviar (nada foi duplicado)."
          : "Postagem já disparada para esta versão do vídeo — clique repetido não posta duas vezes.",
      );
    } else {
      const info = uploadPostStatusInfo();
      const scheduledAt =
        date && time ? new Date(`${date}T${time}:00-03:00`) : null;
      const futureSchedule =
        scheduledAt && !Number.isNaN(scheduledAt.getTime()) && scheduledAt.getTime() > Date.now() + 60_000
          ? scheduledAt.toISOString()
          : null;
      if (!info.configured) {
        jobsToSave.push(
          makeJob({
            type: "upload-post",
            status: "aguardando-conexao",
            content,
            videoUrl,
            note: `Aprovado e pronto para ${futureSchedule ? `agendar (${date} ${time})` : "postar"} em ${requested.join(", ")}, mas o Upload-Post não está conectado: falta ${info.missing.join(" e ")} no servidor. Assim que conectar, aprovar de novo dispara sem refazer o pacote.`,
            detail: { channels: requested, scheduledAt: futureSchedule, missing: info.missing },
          }),
        );
        notes.push("Upload-Post não conectado: postagem ficou enfileirada aguardando conexão, nada foi postado.");
        if (existingUpload?.status !== "aguardando-conexao")
          await recordPipelineEvent({ type: "upload-post-blocked", contentId: content.id, title: content.title, missing: info.missing });
      } else {
        const absoluteVideo = /^https?:\/\//.test(videoUrl)
          ? videoUrl
          : `${(input.origin ?? "").replace(/\/+$/, "")}${videoUrl.startsWith("/") ? "" : "/"}${videoUrl}`;
        try {
          // Legenda por canal diferente = uma chamada por canal; igual = uma só.
          const captionFor = (id: ChannelId) =>
            input.captionByChannel?.[id]?.trim() || caption;
          const distinct = new Set(requested.map(captionFor));
          const groups: { channels: ChannelId[]; caption: string }[] =
            distinct.size <= 1
              ? [{ channels: requested, caption }]
              : requested.map((id) => ({ channels: [id], caption: captionFor(id) }));
          const channelResults: { channel: string; state: string; postUrl: string | null; message: string | null; error: string | null }[] = [];
          const requestIds: (string | null)[] = [];
          const jobIds: (string | null)[] = [];
          for (const group of groups) {
            const result = await postVideo({
              contentId: content.id,
              videoUrl: absoluteVideo,
              title: content.title,
              caption: group.caption,
              channels: group.channels,
              scheduledAt: futureSchedule,
            });
            requestIds.push(result.requestId);
            jobIds.push(result.jobId);
            channelResults.push(...result.channels);
            await recordUploadJob({
              contentId: content.id,
              action: futureSchedule ? "schedule" : "post",
              requestId: result.requestId,
              jobId: result.jobId,
              channels: result.channels,
              scheduledAt: futureSchedule,
              videoUrl: absoluteVideo,
              title: content.title,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          }
          const now = new Date().toISOString();
          for (const r of channelResults) {
            const id = r.channel as ChannelId;
            if (!CHANNEL_IDS.includes(id)) continue;
            channelsMeta[id] = {
              ...channelsMeta[id],
              selected: true,
              state: r.state === "processando" ? "agendado" : r.state,
              manual: false,
              url: r.postUrl || channelsMeta[id].url,
              confirmedAt: r.state === "postado" ? now : channelsMeta[id].confirmedAt,
            };
          }
          meta.uploadPostRequestId = requestIds.find(Boolean) ?? "";
          meta.uploadPostJobId = jobIds.find(Boolean) ?? "";
          meta.uploadPostAt = now;
          meta.uploadPostNote = channelResults
            .map((r) => `${r.channel}: ${r.state}${r.error ? ` — ${r.error}` : r.message ? ` — ${r.message}` : ""}`)
            .join(" · ");
          const allPosted = requested.every((id) => channelsMeta[id].state === "postado");
          const anyError = channelResults.some((r) => r.state === "erro");
          const anyProcessing = channelResults.some((r) => r.state === "processando");
          const jobStatus: PipelineJobStatus = allPosted
            ? "concluido"
            : anyError
              ? "erro"
              : anyProcessing
                ? "processando"
                : "agendado";
          jobsToSave.push(
            makeJob({
              type: "upload-post",
              status: jobStatus,
              content,
              videoUrl,
              note: allPosted
                ? "Postado e confirmado em todos os canais selecionados."
                : futureSchedule
                  ? `Agendado no Upload-Post para ${date} ${time} em ${requested.join(", ")}; confirmação por canal chega por status/webhook.`
                  : `Postagem disparada no Upload-Post em ${requested.join(", ")}; aguardando confirmação por canal.`,
              detail: { channels: requested, scheduledAt: futureSchedule, requestIds, jobIds, channelResults },
            }),
          );
          notes.push(
            allPosted
              ? "Postado e confirmado em todos os canais."
              : futureSchedule
                ? `Agendado para ${date} ${time} — confirmação por canal na Esteira.`
                : "Postagem disparada — confirmação por canal na Esteira.",
          );
          await recordPipelineEvent({
            type: allPosted ? "posted" : "upload-post-queued",
            contentId: content.id,
            title: content.title,
            channels: requested,
            scheduledAt: futureSchedule,
          });
          if (allPosted) nextStatus = "postado";
        } catch (e) {
          const status = e instanceof UploadPostError ? e.status : 502;
          const uncertainError = status >= 500;
          jobsToSave.push(
            makeJob({
              type: "upload-post",
              status: uncertainError ? "processando" : "erro",
              content,
              videoUrl,
              note: uncertainError
                ? `Falha de rede/servidor ao disparar no Upload-Post (${e instanceof Error ? e.message : "erro"}). Resultado incerto: confira a confirmação antes de reenviar.`
                : `Upload-Post recusou a postagem: ${e instanceof Error ? e.message : "erro"}. Corrija e aprove de novo para tentar outra vez.`,
              detail: { channels: requested, scheduledAt: futureSchedule, uncertain: uncertainError, httpStatus: status },
            }),
          );
          notes.push("A aprovação ficou registrada, mas o disparo no Upload-Post falhou — veja o job no card.");
        }
      }
    }
  }

  esteira[content.id] = {
    ...meta,
    date,
    time,
    channels: channelsMeta,
    captionByChannel: input.captionByChannel ?? meta.captionByChannel ?? {},
    packageApprovedAt: approvedAt,
    approvedVideoUrl: videoUrl,
    adjustmentNote: null,
    adjustmentAt: null,
  };
  await setState("esteira", esteira);
  const allJobs = await upsertPipelineJobs(jobsToSave);
  if (!alreadyApproved)
    await recordPipelineEvent({ type: "package-approved", contentId: content.id, title: content.title, videoUrl });
  if (nextStatus !== content.status) await patchContent(content.id, { status: nextStatus });

  const fresh = (await listContents()).find((c) => c.id === content.id) ?? content;
  return {
    ok: true,
    deduped: alreadyApproved,
    content: fresh,
    jobs: allJobs.filter((j) => j.contentId === content.id),
    notes,
    persistence: persistenceInfo(),
  };
}

/** Pedir ajuste: observação volta o projeto para a fila e o vigia acorda o agente. */
export async function requestAdjustment(contentId: string, note: string) {
  const clean = (note ?? "").trim();
  if (!clean) throw flowError("Escreva o que precisa ajustar para o agente corrigir sem você chamar no chat.", 400);
  const items = await listContents();
  const content = items.find((c) => c.id === contentId);
  if (!content) throw flowError("Conteúdo não encontrado", 404);
  if (content.status === "postado")
    throw flowError("Este conteúdo já está postado — ajuste de vídeo não volta para a fila.", 409);
  const now = new Date().toISOString();
  const projects = await listEditorProjects();
  const project = projects.find((p) => p.id === `edicao-${content.id}`) ?? projects.find((p) => p.contentId === content.id);
  const briefing: Record<string, unknown> =
    project?.briefing && typeof project.briefing === "object"
      ? { ...(project.briefing as Record<string, unknown>) }
      : { contentId: content.id, title: content.title, script: content.script, caption: content.caption, ctaKeyword: content.ctaKeyword, dm: content.dm };
  const adjustments = Array.isArray(briefing.adjustments) ? briefing.adjustments : [];
  briefing.adjustments = [...adjustments, { note: clean, at: now, requestedBy: "dono" }];
  briefing.adjustmentNote = clean;
  briefing.observation = clean;
  // Ajuste volta para QUEM editou: projeto do Claude re-dispara o gatilho do Claude.
  const isClaude = project?.editor === "claude";
  const projectId = project?.id ?? `edicao-${content.id}`;
  await upsertEditorProject({
    id: projectId,
    contentId: content.id,
    title: content.title,
    method: project?.method ?? (content.category === 1 ? "Método 02 · Notícias" : "Método 01 · Ferramentas"),
    briefing,
    status: isClaude ? "aguardando-claude" : "ajuste-solicitado",
    adjustmentNote: clean,
    adjustmentAt: now,
  });
  const trigger = isClaude ? await triggerClaude({ projectId, contentId: content.id, reason: "ajuste" }) : null;
  if (trigger) await upsertEditorProject({ id: projectId, claudeTrigger: trigger });
  await invalidarVersaoAprovada(content.id, `você pediu ajuste (${clean})`, { adjustmentNote: clean, adjustmentAt: now });
  await patchContent(content.id, { status: "a-gravar", observation: clean });
  const event = await recordPipelineEvent({
    type: "adjustment-requested",
    contentId: content.id,
    title: content.title,
    note: clean,
  });
  const fresh = (await listContents()).find((c) => c.id === content.id) ?? content;
  return { ok: true, content: fresh, event, editor: isClaude ? "claude" : "muse", trigger, persistence: persistenceInfo() };
}

/** Desfaz a aprovação só enquanto nada foi disparado para fora. */
export async function undoApproval(contentId: string) {
  const items = await listContents();
  const content = items.find((c) => c.id === contentId);
  if (!content) throw flowError("Conteúdo não encontrado", 404);
  const jobs = (await listPipelineJobs()).filter((j) => j.contentId === content.id);
  const sent = jobs.find(
    (j) => j.type === "upload-post" && ["processando", "agendado", "concluido"].includes(j.status),
  );
  if (sent)
    throw flowError(
      "A postagem já foi disparada/agendada no Upload-Post, então a aprovação não pode ser desfeita aqui — cancele no Upload-Post se precisar.",
      409,
    );
  const esteira = await getState<Record<string, Record<string, unknown>>>("esteira", {});
  esteira[content.id] = {
    ...(esteira[content.id] ?? {}),
    packageApprovedAt: null,
    approvedVideoUrl: null,
  };
  await setState("esteira", esteira);
  const pending = jobs.filter((j) =>
    ["aguardando-agente", "aguardando-post", "aguardando-conexao", "pronta-para-importar", "erro"].includes(j.status),
  );
  if (pending.length)
    await upsertPipelineJobs(
      pending.map((j) => ({ ...j, status: "cancelado" as PipelineJobStatus, note: "Cancelado: aprovação desfeita antes do disparo." })),
    );
  await recordPipelineEvent({ type: "approval-undone", contentId: content.id, title: content.title });
  const fresh = (await listContents()).find((c) => c.id === content.id) ?? content;
  return { ok: true, content: fresh, persistence: persistenceInfo() };
}

/**
 * Webhook do Upload-Post confirmou um canal: reflete na Esteira, no job
 * e, quando todos os canais selecionados confirmam, move o card para
 * Postado. Instagram postado também arma a ativação da campanha.
 */
export async function applyUploadWebhook(event: Record<string, unknown>) {
  const contentId = typeof event.contentId === "string" ? event.contentId : "";
  const channel = typeof event.channel === "string" ? (event.channel as ChannelId) : null;
  const state = typeof event.state === "string" ? event.state : "";
  if (!contentId || !channel || !CHANNEL_IDS.includes(channel) || !state) return { applied: false };
  const items = await listContents();
  const content = items.find((c) => c.id === contentId);
  if (!content) return { applied: false };
  const esteira = await getState<Record<string, Record<string, unknown>>>("esteira", {});
  const meta: Record<string, unknown> = { ...(esteira[content.id] ?? {}) };
  const channelsMeta = normalizeChannelsMeta(meta.channels);
  const now = new Date().toISOString();
  channelsMeta[channel] = {
    ...channelsMeta[channel],
    selected: true,
    state,
    manual: false,
    url: typeof event.postUrl === "string" && event.postUrl ? event.postUrl : channelsMeta[channel].url,
    confirmedAt: state === "postado" ? now : channelsMeta[channel].confirmedAt,
  };
  meta.channels = channelsMeta;
  meta.uploadPostAt = now;
  meta.uploadPostNote = `${channel}: ${state}${typeof event.error === "string" && event.error ? ` — ${event.error}` : ""} (webhook)`;
  esteira[content.id] = meta;
  await setState("esteira", esteira);

  const jobs = (await listPipelineJobs()).filter((j) => j.contentId === content.id);
  const uploadJob = jobs.find((j) => j.type === "upload-post" && j.status !== "cancelado");
  const selected = CHANNEL_IDS.filter((id) => channelsMeta[id].selected);
  const allPosted = selected.length > 0 && selected.every((id) => channelsMeta[id].state === "postado");
  const anyError = selected.some((id) => channelsMeta[id].state === "erro");
  if (uploadJob) {
    await upsertPipelineJobs([
      {
        ...uploadJob,
        status: allPosted ? "concluido" : anyError ? "erro" : "processando",
        note: allPosted
          ? "Postado e confirmado em todos os canais selecionados (webhook)."
          : `Confirmação recebida: ${channel} = ${state}. Aguardando os demais canais.`,
        detail: { ...(uploadJob.detail ?? {}), lastWebhook: event },
      },
    ]);
  }
  if (channel === "instagram" && state === "postado" && content.ctaKeyword) {
    const campaign = jobs.find((j) => j.type === "openreply-campaign" && j.status !== "cancelado");
    if (campaign) {
      await upsertPipelineJobs([
        {
          ...campaign,
          status: "aguardando-agente",
          note: `Post no ar: ativar a campanha "${content.ctaKeyword}" no OpenReply ligada a este post.`,
          detail: { ...(campaign.detail ?? {}), postUrl: channelsMeta.instagram.url || null },
        },
      ]);
    }
  }
  if (allPosted && content.status !== "postado") {
    await patchContent(content.id, { status: "postado" });
    await recordPipelineEvent({ type: "posted", contentId: content.id, title: content.title, channels: selected });
  }
  return { applied: true, allPosted };
}
