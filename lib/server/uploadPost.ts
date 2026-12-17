/**
 * Upload-Post — publicação multicanal (Instagram/TikTok/YouTube) server-side.
 *
 * Server-only: a chave vive em env do servidor e nunca vai para o client
 * nem para log. Este módulo só devolve booleans/resumos sem segredo.
 *
 * Endpoints confirmados na documentação oficial (docs.upload-post.com,
 * consultada em 2026-12-15):
 * - POST {base}/upload — upload de vídeo. Auth: `Authorization: Apikey <chave>`.
 *   Aceita JSON com os mesmos campos do form; em JSON, `video` precisa ser
 *   URL pública. Campos: `user` (perfil, obrigatório), `platform` (array,
 *   ex.: ["instagram","tiktok","youtube"]), `video`, `title` (obrigatório
 *   para YouTube), `description` (vira a legenda do Instagram),
 *   `scheduled_date` (ISO-8601 futuro, ≤365 dias; resposta 202 + `job_id`),
 *   `timezone` (IANA; interpreta o scheduled_date), `async_upload: true`
 *   (retorna na hora com `request_id`), `request_id` (id do cliente p/
 *   rastrear), `external_id` (id nosso, ecoado no status/webhook).
 *   Fonte: https://docs.upload-post.com/api/upload-video
 * - GET {base}/uploadposts/status?request_id=… | ?job_id=… — status agregado
 *   (`pending|queued|processing|in_progress|completed|failed|retryable|…`)
 *   e `results[]` por plataforma (`platform`, `success`, `status`
 *   queued/processing/completed/failed/retryable/skipped, `post_url`,
 *   `message`, `error_code`, `retried_in`). Fonte:
 *   https://docs.upload-post.com/api/upload-status
 * - POST {base}/uploadposts/posts/retry {request_id|job_id, scheduled_date?}
 *   — reenfileira SÓ as plataformas que falharam, reusando a mídia original
 *   (sem re-upload), sob um novo `request_id`. Se nada resta, 409
 *   `nothing_to_retry`. Fonte: https://docs.upload-post.com/api/retry-post
 * - Webhook `upload_completed` (1 evento por plataforma): payload com
 *   `event`, `request_id`, `job_id`, `external_id`, `profile_username`,
 *   `platform`, `result{success,url,post_id,error}`; assinatura HMAC-SHA256
 *   no header `X-Upload-Post-Signature: sha256=<hex>` sobre
 *   "<timestamp>.<raw body>" com o webhook_secret da conta, timestamp em
 *   `X-Upload-Post-Timestamp`, id de entrega em `X-Upload-Post-Delivery`.
 *   Fonte: https://docs.upload-post.com/api/webhooks
 *
 * Base padrão confirmada: https://api.upload-post.com/api (o /api faz parte
 * da base). Sobrescrevível por UPLOAD_POST_API_BASE se a conta usar outra.
 *
 * Env necessárias: UPLOAD_POST_API_KEY e UPLOAD_POST_USER (username do
 * perfil no Upload-Post com as contas conectadas). Sem elas, nada é
 * postado e as rotas respondem 409 "nao-conectado" — sucesso nunca é
 * fingido.
 */

import { getState, setState } from "@/lib/server/stateStore";

export const UPLOAD_POST_CHANNELS = ["instagram", "tiktok", "youtube"] as const;
export type UploadPostChannel = (typeof UPLOAD_POST_CHANNELS)[number];

/** Estado normalizado por canal para a Esteira (verde=postado). */
export type ChannelState =
  | "postado"
  | "agendado"
  | "processando"
  | "erro"
  | "nao-postado";

export interface ChannelResult {
  channel: string;
  state: ChannelState;
  success: boolean | null;
  postUrl: string | null;
  postId: string | null;
  message: string | null;
  error: string | null;
}

export interface UploadPostStatusInfo {
  configured: boolean;
  state: "nao-conectado" | "configurado";
  note: string;
  envNeeded: string[];
  missing: string[];
  apiBase: string;
}

const DEFAULT_API_BASE = "https://api.upload-post.com/api";
export const UPLOAD_POST_JOBS_COLLECTION = "upload-post-jobs";

function apiBase(): string {
  return (process.env.UPLOAD_POST_API_BASE?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
}

function apiKey(): string | null {
  return process.env.UPLOAD_POST_API_KEY?.trim() || null;
}

function profileUser(): string | null {
  return process.env.UPLOAD_POST_USER?.trim() || null;
}

export function uploadPostStatusInfo(): UploadPostStatusInfo {
  const missing: string[] = [];
  if (!apiKey()) missing.push("UPLOAD_POST_API_KEY");
  if (!profileUser()) missing.push("UPLOAD_POST_USER");
  const configured = missing.length === 0;
  return {
    configured,
    state: configured ? "configurado" : "nao-conectado",
    note: configured
      ? "Upload-Post configurado (chave + perfil no servidor). Postagem real via API oficial; confira o estado por canal no status/webhook."
      : `Upload-Post não conectado: falta ${missing.join(" e ")} no servidor. Nada é postado até configurar a chave da conta e o username do perfil com Instagram/TikTok/YouTube conectados no Upload-Post.`,
    envNeeded: ["UPLOAD_POST_API_KEY", "UPLOAD_POST_USER"],
    missing,
    apiBase: apiBase(),
  };
}

export const UPLOAD_POST_INSTRUCOES = [
  "Criar conta em upload-post.com e conectar Instagram, TikTok e YouTube no perfil.",
  "Gerar a API key no dashboard do Upload-Post.",
  "Configurar no servidor (Vercel): UPLOAD_POST_API_KEY=<chave> e UPLOAD_POST_USER=<username do perfil>.",
  "Opcional: UPLOAD_POST_WEBHOOK_SECRET=<webhook_secret da conta> e apontar o webhook de notificações para /api/upload-post/webhook.",
];

export class UploadPostError extends Error {
  status: number;
  raw: Record<string, unknown> | null;
  constructor(message: string, status: number, raw: Record<string, unknown> | null) {
    super(message);
    this.status = status;
    this.raw = raw;
  }
}

type Json = Record<string, unknown>;

function asRecord(v: unknown): Json | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
}
function asString(v: unknown): string | null {
  return typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null;
}

/**
 * Resumo seguro da resposta upstream: só campos conhecidos, sem segredo e
 * sem dados pessoais (ex.: user_email do webhook nunca é ecoado).
 */
export function summarizeUploadRaw(raw: unknown): Json | null {
  const r = asRecord(raw);
  if (!r) return null;
  const out: Json = {};
  for (const k of [
    "success", "status", "request_id", "job_id", "external_id", "message",
    "error", "error_code", "completed", "total", "retried_platforms",
    "scheduled_date", "warnings",
  ]) {
    if (r[k] !== undefined) out[k] = r[k];
  }
  const results = extractResults(r);
  if (results.length) {
    out.results = results.map((e) => {
      const item: Json = { platform: e.platform };
      for (const k of ["success", "status", "message", "post_url", "url", "platform_post_id", "post_id", "error", "error_code", "skipped", "fallback_to_inbox"]) {
        if (e[k] !== undefined) item[k] = e[k];
      }
      return item;
    });
  }
  return out;
}

/** Normaliza `results` (array ou mapa por plataforma) em lista com platform. */
function extractResults(raw: Json): Json[] {
  const list: Json[] = [];
  const results = raw.results;
  if (Array.isArray(results)) {
    for (const e of results) {
      const rec = asRecord(e);
      if (rec) list.push(rec);
    }
  } else {
    const map = asRecord(results);
    if (map) {
      for (const [platform, e] of Object.entries(map)) {
        const rec = asRecord(e);
        if (rec) list.push({ platform, ...rec });
      }
    }
  }
  // Algumas respostas síncronas trazem o resultado por plataforma na raiz.
  if (!list.length) {
    for (const ch of UPLOAD_POST_CHANNELS) {
      const rec = asRecord(raw[ch]);
      if (rec) list.push({ platform: ch, ...rec });
    }
  }
  return list;
}

function channelStateFromEntry(
  entry: Json,
  opts: { scheduled: boolean },
): { state: ChannelState; success: boolean | null } {
  const status = asString(entry.status)?.toLowerCase() ?? null;
  const success = typeof entry.success === "boolean" ? entry.success : null;
  const retried = asRecord(entry.retried_in);
  if (retried && retried.success === true) return { state: "postado", success: true };
  if (entry.skipped === true || status === "skipped") {
    return { state: "nao-postado", success: false };
  }
  if (status === "failed" || status === "retryable" || success === false) {
    // Em resposta de agendamento, success=false pode vir sem erro real;
    // só vira "erro" se houver status de falha ou mensagem de erro.
    if (opts.scheduled && !status && !entry.error && !entry.error_code) {
      return { state: "agendado", success: null };
    }
    return { state: "erro", success: false };
  }
  if (success === true || status === "completed") {
    if (entry.fallback_to_inbox === true) {
      // TikTok: foi para a caixa de entrada/rascunhos, ainda não está no ar.
      return { state: "processando", success: true };
    }
    return { state: "postado", success: true };
  }
  if (opts.scheduled) return { state: "agendado", success: null };
  return { state: "processando", success: null };
}

/**
 * Monta o estado por canal pedido a partir da resposta upstream. Canal sem
 * resultado ainda: agendado (se schedule) ou processando (async) — nunca
 * "postado" sem confirmação da API.
 */
export function normalizeChannels(
  raw: unknown,
  requested: string[],
  opts: { scheduled: boolean },
): ChannelResult[] {
  const r = asRecord(raw) ?? {};
  const byPlatform = new Map<string, Json>();
  for (const e of extractResults(r)) {
    const p = asString(e.platform)?.toLowerCase();
    if (p) byPlatform.set(p, e);
  }
  const topStatus = asString(r.status)?.toLowerCase() ?? null;
  return requested.map((channel) => {
    const entry = byPlatform.get(channel);
    if (!entry) {
      let state: ChannelState = opts.scheduled ? "agendado" : "processando";
      if (topStatus === "failed" || topStatus === "not_found") state = "erro";
      if (topStatus === "completed") state = "nao-postado";
      return {
        channel,
        state,
        success: null,
        postUrl: null,
        postId: null,
        message:
          state === "agendado"
            ? "Agendado no Upload-Post; aguardando o horário."
            : state === "processando"
              ? "Enviado ao Upload-Post; aguardando confirmação por canal (status/webhook)."
              : null,
        error: state === "erro" ? asString(r.message) ?? asString(r.error) : null,
      };
    }
    const { state, success } = channelStateFromEntry(entry, opts);
    const retried = asRecord(entry.retried_in);
    return {
      channel,
      state,
      success,
      postUrl:
        asString(entry.post_url) ?? asString(entry.url) ?? asString(retried?.post_url),
      postId: asString(entry.platform_post_id) ?? asString(entry.post_id),
      message:
        entry.fallback_to_inbox === true
          ? "TikTok entregou na caixa de entrada/rascunhos (limite diário); publicar pelo app do TikTok."
          : asString(entry.message),
      error:
        asString(entry.error) ??
        (state === "erro" ? asString(entry.message) ?? asString(entry.error_code) : null) ??
        (state === "nao-postado"
          ? asString(entry.skip_reason) ?? "Conta não conectada para este canal no perfil do Upload-Post."
          : null),
    };
  });
}

async function callApi(
  path: string,
  init: { method: "GET" | "POST"; body?: Json },
): Promise<{ status: number; data: Json }> {
  const key = apiKey();
  if (!key) throw new UploadPostError("Upload-Post não configurado no servidor.", 409, null);
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Apikey ${key}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  } catch {
    throw new UploadPostError(
      "Falha de rede ao chamar a API do Upload-Post. Nada foi confirmado como postado; consulte o status pelo request_id antes de reenviar.",
      502,
      null,
    );
  }
  const text = await res.text().catch(() => "");
  let data: Json = {};
  try {
    data = asRecord(JSON.parse(text)) ?? {};
  } catch {
    data = text ? { message: text.slice(0, 300) } : {};
  }
  if (!res.ok) {
    const msg =
      asString(data.message) ?? asString(data.error) ??
      `Upload-Post respondeu HTTP ${res.status}.`;
    throw new UploadPostError(msg, res.status, summarizeUploadRaw(data));
  }
  return { status: res.status, data };
}

export interface PostVideoInput {
  contentId: string | null;
  videoUrl: string;
  title: string;
  caption: string;
  channels: string[];
  scheduledAt: string | null;
}

export interface UploadPostResult {
  httpStatus: number;
  requestId: string | null;
  jobId: string | null;
  channels: ChannelResult[];
  raw: Json | null;
}

/** POST /upload com video por URL pública (JSON), async ou agendado. */
export async function postVideo(input: PostVideoInput): Promise<UploadPostResult> {
  const user = profileUser();
  if (!user) throw new UploadPostError("UPLOAD_POST_USER não configurado.", 409, null);
  const scheduled = Boolean(input.scheduledAt);
  const requestId = crypto.randomUUID();
  const body: Json = {
    user,
    platform: input.channels,
    video: input.videoUrl,
    title: input.title,
    description: input.caption,
    request_id: requestId,
  };
  if (input.contentId) body.external_id = input.contentId.slice(0, 255);
  if (scheduled && input.scheduledAt) {
    body.scheduled_date = input.scheduledAt;
    // Sem offset no ISO, interpreta no fuso do dono; com Z/offset, a API
    // usa o instante como veio (timezone reinterpretaria a data).
    if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(input.scheduledAt.trim())) {
      body.timezone = "America/Sao_Paulo";
    }
  } else {
    body.async_upload = true;
  }
  const { status, data } = await callApi("/upload", { method: "POST", body });
  return {
    httpStatus: status,
    requestId: asString(data.request_id) ?? requestId,
    jobId: asString(data.job_id),
    channels: normalizeChannels(data, input.channels, { scheduled }),
    raw: summarizeUploadRaw(data),
  };
}

/** GET /uploadposts/status por request_id (async) ou job_id (agendado). */
export async function getUploadStatus(input: {
  requestId: string | null;
  jobId: string | null;
  channels: string[];
}): Promise<UploadPostResult & { upstreamStatus: string | null }> {
  const qs = input.requestId
    ? `request_id=${encodeURIComponent(input.requestId)}`
    : `job_id=${encodeURIComponent(input.jobId ?? "")}`;
  const { status, data } = await callApi(`/uploadposts/status?${qs}`, { method: "GET" });
  const upstreamStatus = asString(data.status);
  const scheduled =
    Boolean(input.jobId) &&
    ["pending", "queued"].includes(upstreamStatus?.toLowerCase() ?? "");
  const requested = input.channels.length
    ? input.channels
    : [...new Set(extractResults(data).map((e) => asString(e.platform)?.toLowerCase()).filter(Boolean) as string[])];
  return {
    httpStatus: status,
    requestId: asString(data.request_id) ?? input.requestId,
    jobId: asString(data.job_id) ?? input.jobId,
    upstreamStatus,
    channels: normalizeChannels(data, requested, { scheduled }),
    raw: summarizeUploadRaw(data),
  };
}

/**
 * POST /uploadposts/posts/retry — a API reenfileira só as plataformas que
 * falharam (não aceita filtro de canais; quem já postou não posta de novo).
 */
export async function retryUpload(input: {
  requestId: string | null;
  jobId: string | null;
  scheduledAt: string | null;
  channels: string[];
}): Promise<UploadPostResult> {
  const body: Json = {};
  if (input.requestId) body.request_id = input.requestId;
  if (input.jobId) body.job_id = input.jobId;
  if (input.scheduledAt) body.scheduled_date = input.scheduledAt;
  const { status, data } = await callApi("/uploadposts/posts/retry", {
    method: "POST",
    body,
  });
  const retried = Array.isArray(data.retried_platforms)
    ? (data.retried_platforms.filter((p) => typeof p === "string") as string[])
    : [];
  const requested = input.channels.length ? input.channels : retried;
  const channels = normalizeChannels(data, requested, {
    scheduled: Boolean(input.scheduledAt),
  }).map((c) =>
    retried.length && !retried.includes(c.channel) && c.state === "processando"
      ? { ...c, state: "nao-postado" as ChannelState, message: "Não reenviado: este canal não estava entre os que falharam." }
      : c,
  );
  return {
    httpStatus: status,
    requestId: asString(data.request_id),
    jobId: asString(data.job_id) ?? input.jobId,
    channels,
    raw: summarizeUploadRaw(data),
  };
}

/** Normaliza um evento de webhook (upload_completed e afins) sem PII. */
export function normalizeWebhookEvent(payload: unknown): Json {
  const p = asRecord(payload) ?? {};
  const result = asRecord(p.result) ?? {};
  const success =
    typeof result.success === "boolean"
      ? result.success
      : typeof p.success === "boolean"
        ? p.success
        : null;
  const event = asString(p.event) ?? "desconhecido";
  const channel = asString(p.platform)?.toLowerCase() ?? null;
  let state: ChannelState | null = null;
  if (event === "upload_completed" && channel) {
    state = success === true ? "postado" : success === false ? "erro" : "processando";
  }
  return {
    event,
    requestId: asString(p.request_id),
    jobId: asString(p.job_id),
    contentId: asString(p.external_id),
    profileUsername: asString(p.profile_username),
    channel,
    state,
    success,
    postUrl: asString(result.url) ?? asString(result.post_url),
    postId: asString(result.post_id) ?? asString(result.publish_id),
    error: asString(result.error),
    mediaType: asString(p.media_type),
    title: asString(p.title),
    createdAt: asString(p.created_at),
    receivedAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Persistência (collection upload-post-jobs via stateStore)           */
/* Shape: { jobs: [...], events: [...], lastEvent: {...}|null }        */
/* Falha de persistência nunca finge sucesso: retorna persisted=false. */
/* ------------------------------------------------------------------ */

interface UploadJobsState {
  jobs: Json[];
  events: Json[];
  lastEvent: Json | null;
}

async function readJobsState(): Promise<UploadJobsState | null> {
  try {
    const raw = asRecord(
      await getState(UPLOAD_POST_JOBS_COLLECTION, {
        jobs: [],
        events: [],
        lastEvent: null,
      }),
    );
    return {
      jobs: Array.isArray(raw?.jobs) ? (raw.jobs as Json[]) : [],
      events: Array.isArray(raw?.events) ? (raw.events as Json[]) : [],
      lastEvent: asRecord(raw?.lastEvent),
    };
  } catch {
    // Leitura falhou: quem grava NÃO sobrescreve o estado existente.
    return null;
  }
}

async function writeJobsState(state: UploadJobsState): Promise<boolean> {
  try {
    await setState(UPLOAD_POST_JOBS_COLLECTION, state);
    return true;
  } catch {
    return false;
  }
}

export async function recordUploadJob(job: Json): Promise<boolean> {
  const state = await readJobsState();
  if (!state) return false;
  state.jobs = [job, ...state.jobs].slice(0, 100);
  return writeJobsState(state);
}

export async function recordWebhookEvent(
  event: Json,
): Promise<{ persisted: boolean; duplicate: boolean }> {
  const state = await readJobsState();
  if (!state) return { persisted: false, duplicate: false };
  const deliveryId = asString(event.deliveryId);
  if (deliveryId && state.events.some((e) => e.deliveryId === deliveryId)) {
    return { persisted: true, duplicate: true };
  }
  state.events = [event, ...state.events].slice(0, 50);
  state.lastEvent = event;
  // Reflete o resultado do canal no job correspondente, se existir.
  const key = asString(event.requestId) ?? asString(event.jobId);
  if (key && event.channel && event.state) {
    state.jobs = state.jobs.map((job) => {
      if (job.requestId !== key && job.jobId !== key) return job;
      const channels = Array.isArray(job.channels) ? (job.channels as Json[]) : [];
      return {
        ...job,
        channels: channels.map((c) =>
          c.channel === event.channel
            ? { ...c, state: event.state, success: event.success, postUrl: event.postUrl ?? c.postUrl, postId: event.postId ?? c.postId, error: event.error ?? null }
            : c,
        ),
        updatedAt: new Date().toISOString(),
      };
    });
  }
  return { persisted: await writeJobsState(state), duplicate: false };
}

export async function readUploadJobs(): Promise<UploadJobsState> {
  return (await readJobsState()) ?? { jobs: [], events: [], lastEvent: null };
}
