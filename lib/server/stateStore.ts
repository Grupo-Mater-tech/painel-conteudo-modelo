import fs from "fs";
import path from "path";

/**
 * Adapter de persistência de estado do painel (frente persistência).
 *
 * Dois modos, decididos pelas env vars — sem mudar nenhuma rota:
 *
 * 1. mode="kv", durable=true — quando existe um par de credenciais Redis REST:
 *      KV_REST_API_URL + KV_REST_API_TOKEN          (Vercel KV)
 *      ou UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (Upstash)
 *    Cada coleção vive na chave `painel:state:<collection>` (JSON), lida e
 *    escrita via REST (comando GET/SET em POST, formato Upstash/Vercel KV).
 *    É o modo durável de produção: sobrevive a deploy, restart e troca de
 *    instância serverless.
 *
 * 2. mode="local-efemero", durable=false — sem KV:
 *    - em dev (filesystem gravável): arquivo `data/state-<collection>.json`;
 *    - em serverless (filesystem somente leitura/efêmero): memória do
 *      processo como fallback.
 *    HONESTO: nesse modo o estado pode sumir entre instâncias, deploys e
 *    restarts. Serve para desenvolver e para não quebrar nada antes de o KV
 *    ser provisionado — não é persistência de verdade.
 *
 * `data/contents.json` e `data/sources.json` NÃO passam por aqui: o cron
 * continua alimentando os arquivos como hoje.
 */

export const STATE_COLLECTIONS = [
  "content-overrides",
  "content-created",
  "content-deleted",
  "pipeline-events",
  "pipeline-jobs",
  "editor-projects",
  "esteira",
  "fontes-adicionadas",
  "campanhas",
  "configuracoes",
  "broll",
  "upload-post-jobs",
  "magnific-jobs",
  "elevenlabs-jobs",
  "openreply-queue",
  "pipeline-reviews",
] as const;

export type StateCollection = (typeof STATE_COLLECTIONS)[number];

export function isStateCollection(value: string): value is StateCollection {
  return (STATE_COLLECTIONS as readonly string[]).includes(value);
}

function assertCollection(collection: string): asserts collection is StateCollection {
  if (!isStateCollection(collection)) {
    throw Object.assign(
      new Error(
        `Coleção inválida: "${collection}". Coleções aceitas: ${STATE_COLLECTIONS.join(", ")}.`,
      ),
      { status: 400 },
    );
  }
}

export interface PersistenceInfo {
  mode: "kv" | "blob" | "local-efemero";
  durable: boolean;
  note: string;
  envNeeded: string[];
  [key: string]: unknown;
}

interface KvConfig {
  url: string;
  token: string;
  source: "vercel-kv" | "upstash";
}

function kvConfig(): KvConfig | null {
  const kvUrl = process.env.KV_REST_API_URL?.trim();
  const kvToken = process.env.KV_REST_API_TOKEN?.trim();
  if (kvUrl && kvToken) {
    return { url: kvUrl.replace(/\/+$/, ""), token: kvToken, source: "vercel-kv" };
  }
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (upstashUrl && upstashToken) {
    return {
      url: upstashUrl.replace(/\/+$/, ""),
      token: upstashToken,
      source: "upstash",
    };
  }
  return null;
}

export function blobConfigured(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim());
}

export function persistenceInfo(): PersistenceInfo {
  if (blobConfigured()) {
    return {
      mode: "blob",
      durable: true,
      note: "Persistência durável via Vercel Blob privado (painel-conteudo-state), um JSON por coleção em state/<coleção>.json.",
      envNeeded: [],
    };
  }
  const kv = kvConfig();
  if (kv) {
    return {
      mode: "kv",
      durable: true,
      note:
        kv.source === "vercel-kv"
          ? "Persistência durável via Vercel KV (Redis REST), chave painel:state:<coleção>."
          : "Persistência durável via Upstash Redis REST, chave painel:state:<coleção>.",
      envNeeded: [],
    };
  }
  return {
    mode: "local-efemero",
    durable: false,
    note:
      "Sem KV configurado: estado em arquivo local data/state-<coleção>.json quando o filesystem é gravável (dev) e em memória do processo no serverless. Efêmero — pode sumir entre instâncias/deploys. Para durabilidade, configure um dos pares de env vars (Vercel KV ou Upstash).",
    envNeeded: [
      "KV_REST_API_URL",
      "KV_REST_API_TOKEN",
      "UPSTASH_REDIS_REST_URL",
      "UPSTASH_REDIS_REST_TOKEN",
    ],
  };
}

/* ---------------- Vercel Blob privado ---------------- */

async function blobGet(collection: StateCollection): Promise<{ found: boolean; value: unknown }> {
  const { get } = await import("@vercel/blob");
  const result = await get(`state/${collection}.json`, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return { found: false, value: null };
  const text = await new Response(result.stream).text();
  return { found: true, value: JSON.parse(text) as unknown };
}

async function blobSet(collection: StateCollection, value: unknown): Promise<void> {
  const { put } = await import("@vercel/blob");
  await put(`state/${collection}.json`, JSON.stringify(value ?? null), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 0,
  });
}

/* ---------------- KV (Redis REST) ---------------- */

function kvKey(collection: StateCollection): string {
  return `painel:state:${collection}`;
}

async function kvCommand(kv: KvConfig, command: unknown[]): Promise<unknown> {
  const res = await fetch(kv.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${kv.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`KV respondeu ${res.status} ao executar ${String(command[0])}.`);
  }
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data.error) throw new Error(`KV erro: ${data.error}`);
  return data.result ?? null;
}

/* ---------------- Local efêmero (arquivo dev + memória) ---------------- */

// globalThis para a memória sobreviver ao HMR em dev e ser compartilhada
// entre rotas do mesmo processo.
const memory: Map<string, unknown> =
  (globalThis as { __painelStateMemory?: Map<string, unknown> }).__painelStateMemory ??
  ((globalThis as { __painelStateMemory?: Map<string, unknown> }).__painelStateMemory =
    new Map());

function localFilePath(collection: StateCollection): string {
  return path.join(process.cwd(), "data", `state-${collection}.json`);
}

function readLocalFile(collection: StateCollection): { found: boolean; value: unknown } {
  try {
    const raw = fs.readFileSync(localFilePath(collection), "utf-8");
    return { found: true, value: JSON.parse(raw) as unknown };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      return { found: false, value: null };
    }
    // JSON corrompido ou erro de leitura: não fingir que está vazio
    // (sobrescrever depois apagaria o estado sem aviso).
    throw new Error(
      `Não foi possível ler data/state-${collection}.json: ${(e as Error).message}`,
    );
  }
}

function writeLocalFile(collection: StateCollection, value: unknown): boolean {
  try {
    const file = localFilePath(collection);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf-8");
    return true;
  } catch {
    // Filesystem somente leitura (serverless): cai para a memória.
    return false;
  }
}

function clone<T>(value: T): T {
  if (value === null || value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

/* ---------------- API pública ---------------- */

/**
 * Lê o estado de uma coleção. Se nunca foi gravado, devolve `fallback`
 * (clonado). Coleção fora da whitelist lança erro com status 400.
 * Erro de KV/arquivo corrompido lança — nunca devolve fallback fingindo
 * que o estado está vazio.
 */
export async function getState<T>(collection: string, fallback: T): Promise<T> {
  assertCollection(collection);
  if (blobConfigured()) {
    const r = await blobGet(collection);
    return r.found ? (clone(r.value) as T) : clone(fallback);
  }
  const kv = kvConfig();
  if (kv) {
    const result = await kvCommand(kv, ["GET", kvKey(collection)]);
    if (result === null || result === undefined) return clone(fallback);
    if (typeof result === "string") {
      try {
        return JSON.parse(result) as T;
      } catch {
        throw new Error(`Estado da coleção "${collection}" no KV não é JSON válido.`);
      }
    }
    return result as T;
  }

  if (memory.has(collection)) return clone(memory.get(collection)) as T;
  const local = readLocalFile(collection);
  if (local.found) {
    memory.set(collection, clone(local.value));
    return clone(local.value) as T;
  }
  return clone(fallback);
}

/**
 * Grava o estado inteiro de uma coleção (substitui o valor anterior).
 * Retorna o modo/durabilidade efetivos da gravação.
 */
export async function setState(
  collection: string,
  value: unknown,
): Promise<{ mode: PersistenceInfo["mode"]; durable: boolean }> {
  assertCollection(collection);
  if (blobConfigured()) {
    await blobSet(collection, value);
    return { mode: "blob", durable: true };
  }
  const kv = kvConfig();
  if (kv) {
    await kvCommand(kv, ["SET", kvKey(collection), JSON.stringify(value ?? null)]);
    return { mode: "kv", durable: true };
  }
  memory.set(collection, clone(value));
  writeLocalFile(collection, value);
  return { mode: "local-efemero", durable: false };
}

/* ============================================================
 * Fila do editor (coleção "editor-projects", array de projetos)
 *
 * Vive aqui porque é estado persistido pelo adapter acima e é consumida
 * por três superfícies: /api/editor-projects, /api/editor-projects/[id]
 * e as tools MCP (list/get/update_editor_project + start_editing).
 * ============================================================ */

export const EDITOR_STAGE_NAMES = [
  "Recebido",
  "Voz/transcrição",
  "Composição",
  "Prévia",
  "Render",
  "Mixagem",
  "Entrega",
] as const;

export type EditorStageStatus = "pendente" | "em-andamento" | "concluida" | "erro";

export const EDITOR_STAGE_STATUSES: EditorStageStatus[] = [
  "pendente",
  "em-andamento",
  "concluida",
  "erro",
];

/** Status geral do projeto (alinhado ao ProjectStatus de lib/editor.ts + erro). */
export type EditorProjectStatus =
  | "rascunho"
  | "aguardando-agente"
  | "aguardando-claude"
  | "em-edicao"
  | "em-revisao"
  | "previa-pronta"
  | "ajuste-solicitado"
  | "entregue"
  | "erro";

export const EDITOR_PROJECT_STATUSES: EditorProjectStatus[] = [
  "rascunho",
  "aguardando-agente",
  "aguardando-claude",
  "em-edicao",
  "em-revisao",
  "previa-pronta",
  "ajuste-solicitado",
  "entregue",
  "erro",
];

/** Quem edita o projeto: o botão escolhido no painel. Só o dono do projeto é disparado. */
export type ProjectEditor = "muse" | "claude";

/**
 * Trava de exclusividade: projeto do Claude nunca entra nos status que o
 * vigia do Muse consome ("aguardando-agente" e "ajuste-solicitado").
 * Pedido de ajuste do dono chega aqui já como "aguardando-claude" (e
 * dispara o gatilho); reprovação do revisor fica segurada em "em-revisao".
 */
function exclusiveStatus(editor: unknown, status: EditorProjectStatus): EditorProjectStatus {
  if (editor !== "claude") return status;
  if (status === "aguardando-agente") return "aguardando-claude";
  if (status === "ajuste-solicitado") return "em-revisao";
  return status;
}

export interface EditorStage {
  name: string;
  status: EditorStageStatus;
  note: string;
  updatedAt: string;
}

export interface EditorProjectOutput {
  videoUrl: string | null;
  coverUrl: string | null;
  caption: string | null;
}

export interface EditorProjectHistoryEntry {
  at: string;
  event: string;
  note?: string;
  stageIndex?: number;
  stageStatus?: EditorStageStatus;
  status?: EditorProjectStatus;
}

export interface EditorProject {
  id: string;
  contentId: string | null;
  title: string;
  method: string | null;
  briefing: unknown;
  status: EditorProjectStatus;
  stages: EditorStage[];
  output: EditorProjectOutput;
  history: EditorProjectHistoryEntry[];
  createdAt: string;
  updatedAt: string;
  /** Campos extras do cliente (estilos, identidade, canais, ajustes...) são preservados. */
  [key: string]: unknown;
}

function validationError(message: string): Error {
  return Object.assign(new Error(message), { status: 400 });
}

export function defaultEditorStages(now = new Date().toISOString()): EditorStage[] {
  return EDITOR_STAGE_NAMES.map((name) => ({
    name,
    status: "pendente" as EditorStageStatus,
    note: "",
    updatedAt: now,
  }));
}

function normalizeStages(input: unknown, now: string): EditorStage[] {
  if (!Array.isArray(input) || input.length === 0) return defaultEditorStages(now);
  return EDITOR_STAGE_NAMES.map((name, i) => {
    const raw = (input[i] ?? {}) as Record<string, unknown>;
    const status = EDITOR_STAGE_STATUSES.includes(raw.status as EditorStageStatus)
      ? (raw.status as EditorStageStatus)
      : "pendente";
    return {
      name: typeof raw.name === "string" && raw.name ? raw.name : name,
      status,
      note: typeof raw.note === "string" ? raw.note : "",
      updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : now,
    };
  });
}

function normalizeOutput(input: unknown): EditorProjectOutput {
  const raw = (input ?? {}) as Record<string, unknown>;
  const pick = (key: string): string | null =>
    typeof raw[key] === "string" && raw[key] ? (raw[key] as string) : null;
  return { videoUrl: pick("videoUrl"), coverUrl: pick("coverUrl"), caption: pick("caption") };
}

export async function listEditorProjects(): Promise<EditorProject[]> {
  const projects = await getState<unknown>("editor-projects", []);
  return Array.isArray(projects) ? (projects as EditorProject[]) : [];
}

async function saveEditorProjects(projects: EditorProject[]) {
  return setState("editor-projects", projects);
}

export interface UpsertEditorProjectInput {
  id?: string;
  contentId?: string | null;
  title?: string;
  method?: string | null;
  briefing?: unknown;
  status?: string;
  stages?: unknown;
  output?: unknown;
  [key: string]: unknown;
}

/**
 * Cria ou atualiza um projeto da fila.
 * - id: o informado, ou `edicao-<contentId>`, ou gerado.
 * - Projeto existente: atualiza title/method/briefing/contentId/status e
 *   campos extras; NÃO reseta etapas nem histórico (re-disparar
 *   start_editing não apaga o progresso do agente), salvo se `stages`
 *   vier explicitamente no input.
 */
export async function upsertEditorProject(
  input: UpsertEditorProjectInput,
): Promise<{ project: EditorProject; created: boolean }> {
  const now = new Date().toISOString();
  const contentId =
    typeof input.contentId === "string" && input.contentId ? input.contentId : null;
  const id =
    typeof input.id === "string" && input.id
      ? input.id
      : contentId
        ? `edicao-${contentId}`
        : `edicao-${Date.now().toString(36)}`;

  if (
    input.status !== undefined &&
    !EDITOR_PROJECT_STATUSES.includes(input.status as EditorProjectStatus)
  ) {
    throw validationError(
      `status inválido: "${String(input.status)}". Use: ${EDITOR_PROJECT_STATUSES.join(", ")}.`,
    );
  }

  const projects = await listEditorProjects();
  const idx = projects.findIndex((p) => p.id === id);
  const { stages: inputStages, output: inputOutput, ...rest } = input;

  if (idx === -1) {
    const project: EditorProject = {
      ...rest,
      id,
      contentId,
      title: typeof input.title === "string" && input.title ? input.title : "Sem título",
      method: typeof input.method === "string" && input.method ? input.method : null,
      briefing: input.briefing ?? null,
      status: exclusiveStatus(input.editor, (input.status as EditorProjectStatus) ?? "aguardando-agente"),
      stages: normalizeStages(inputStages, now),
      output: normalizeOutput(inputOutput),
      history: [{ at: now, event: "criado", status: exclusiveStatus(input.editor, (input.status as EditorProjectStatus) ?? "aguardando-agente") }],
      createdAt: now,
      updatedAt: now,
    };
    projects.push(project);
    await saveEditorProjects(projects);
    return { project, created: true };
  }

  const existing = projects[idx];
  const updated: EditorProject = {
    ...existing,
    ...rest,
    // Revisão do gate é do servidor: upsert do cliente sem "review" nunca apaga o veredito.
    ...(rest.review === undefined && existing.review !== undefined
      ? { review: existing.review }
      : {}),
    id: existing.id,
    contentId: contentId ?? existing.contentId,
    title:
      typeof input.title === "string" && input.title ? input.title : existing.title,
    method:
      typeof input.method === "string" && input.method ? input.method : existing.method,
    briefing: input.briefing !== undefined ? input.briefing : existing.briefing,
    status: exclusiveStatus(rest.editor ?? existing.editor, (input.status as EditorProjectStatus) ?? existing.status),
    stages:
      inputStages !== undefined
        ? normalizeStages(inputStages, now)
        : normalizeStages(existing.stages, existing.updatedAt ?? now),
    output:
      inputOutput !== undefined ? normalizeOutput(inputOutput) : normalizeOutput(existing.output),
    history: [
      ...(Array.isArray(existing.history) ? existing.history : []),
      { at: now, event: "atualizado", status: input.status ? exclusiveStatus((rest.editor ?? existing.editor) as ProjectEditor | undefined, input.status as EditorProjectStatus) : existing.status },
    ],
    createdAt: existing.createdAt ?? now,
    updatedAt: now,
  };
  projects[idx] = updated;
  await saveEditorProjects(projects);
  return { project: updated, created: false };
}

export interface PatchEditorProjectInput {
  stageIndex?: number;
  stageStatus?: string;
  status?: string;
  note?: string;
  output?: Partial<EditorProjectOutput> | Record<string, unknown>;
  title?: string;
  method?: string | null;
  briefing?: unknown;
  [key: string]: unknown;
}

/**
 * Deriva o status geral a partir das etapas quando o PATCH não informa
 * `status` explicitamente: erro em etapa → "erro"; Entrega concluída →
 * "entregue"; Prévia concluída → "previa-pronta"; alguma etapa em andamento
 * ou concluída → "em-edicao". Status manual (ajuste-solicitado, rascunho)
 * não é sobrescrito pela derivação, exceto por erro/entrega.
 */
function deriveProjectStatus(project: EditorProject): EditorProjectStatus {
  const stages = project.stages;
  if (stages.some((s) => s.status === "erro")) return "erro";
  if (stages[stages.length - 1]?.status === "concluida") return "entregue";
  if (project.status === "ajuste-solicitado" || project.status === "rascunho") {
    return project.status;
  }
  if (stages[3]?.status === "concluida") return "previa-pronta";
  if (stages.some((s) => s.status === "em-andamento" || s.status === "concluida")) {
    return "em-edicao";
  }
  return project.status;
}

/**
 * Atualiza um projeto da fila (etapa, status, nota, saída). Retorna null
 * se o id não existe; lança erro status=400 para entrada inválida.
 */
export async function patchEditorProject(
  id: string,
  patch: PatchEditorProjectInput,
): Promise<EditorProject | null> {
  const projects = await listEditorProjects();
  const idx = projects.findIndex((p) => p.id === id);
  if (idx === -1) return null;

  const now = new Date().toISOString();
  const project: EditorProject = {
    ...projects[idx],
    stages: normalizeStages(projects[idx].stages, projects[idx].updatedAt ?? now),
    output: normalizeOutput(projects[idx].output),
    history: Array.isArray(projects[idx].history) ? [...projects[idx].history] : [],
  };

  let stageIndex: number | undefined;
  if (patch.stageIndex !== undefined && patch.stageIndex !== null) {
    stageIndex = Number(patch.stageIndex);
    if (!Number.isInteger(stageIndex) || stageIndex < 0 || stageIndex >= EDITOR_STAGE_NAMES.length) {
      throw validationError(
        `stageIndex inválido: ${String(patch.stageIndex)}. Use 0–${EDITOR_STAGE_NAMES.length - 1} (${EDITOR_STAGE_NAMES.join(" · ")}).`,
      );
    }
  }

  let stageStatus: EditorStageStatus | undefined;
  if (patch.stageStatus !== undefined && patch.stageStatus !== null) {
    if (!EDITOR_STAGE_STATUSES.includes(patch.stageStatus as EditorStageStatus)) {
      throw validationError(
        `stageStatus inválido: "${String(patch.stageStatus)}". Use: ${EDITOR_STAGE_STATUSES.join(", ")}.`,
      );
    }
    stageStatus = patch.stageStatus as EditorStageStatus;
    if (stageIndex === undefined) {
      throw validationError("stageStatus exige stageIndex (qual etapa atualizar).");
    }
  }

  if (
    patch.status !== undefined &&
    patch.status !== null &&
    !EDITOR_PROJECT_STATUSES.includes(patch.status as EditorProjectStatus)
  ) {
    throw validationError(
      `status inválido: "${String(patch.status)}". Use: ${EDITOR_PROJECT_STATUSES.join(", ")}.`,
    );
  }

  const note = typeof patch.note === "string" ? patch.note : undefined;

  if (stageIndex !== undefined) {
    const stage = project.stages[stageIndex];
    if (stageStatus) stage.status = stageStatus;
    if (note !== undefined) stage.note = note;
    stage.updatedAt = now;
  }

  if (typeof patch.title === "string" && patch.title) project.title = patch.title;
  if (patch.method !== undefined) {
    project.method = typeof patch.method === "string" && patch.method ? patch.method : null;
  }
  if (patch.briefing !== undefined) project.briefing = patch.briefing;

  if (patch.output !== undefined && patch.output !== null) {
    const incoming = normalizeOutput(patch.output);
    project.output = {
      videoUrl: incoming.videoUrl ?? project.output.videoUrl,
      coverUrl: incoming.coverUrl ?? project.output.coverUrl,
      caption: incoming.caption ?? project.output.caption,
    };
  }

  if (patch.status !== undefined && patch.status !== null) {
    project.status = exclusiveStatus(project.editor, patch.status as EditorProjectStatus);
  } else if (stageStatus) {
    project.status = deriveProjectStatus(project);
  }

  project.updatedAt = now;
  project.history.push({
    at: now,
    event:
      stageIndex !== undefined
        ? `etapa-${stageIndex}-${stageStatus ?? "nota"}`
        : patch.output
          ? "saida-atualizada"
          : "atualizado",
    ...(note !== undefined ? { note } : {}),
    ...(stageIndex !== undefined ? { stageIndex } : {}),
    ...(stageStatus ? { stageStatus } : {}),
    status: project.status,
  });

  projects[idx] = project;
  await saveEditorProjects(projects);
  return project;
}
