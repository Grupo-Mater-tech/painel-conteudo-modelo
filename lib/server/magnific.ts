/**
 * Magnific (ex-Freepik) — geração de imagem/vídeo por IA, server-side.
 *
 * Server-only: a chave vive em MAGNIFIC_API_KEY no servidor e nunca vai
 * para o client nem para log. Geração consome créditos — quem chama passa
 * pelo gate de orçamento na rota (budgetApproved) antes de chegar aqui.
 *
 * Confirmado na documentação oficial (docs.magnific.com, consultada em
 * 2026-12-15):
 * - Base: https://api.magnific.com; auth por header `x-magnific-api-key`.
 *   (O host/header legados api.freepik.com / x-freepik-api-key seguem
 *   aceitos pela mesma chave; enviamos os dois headers para a base
 *   sobrescrita por env funcionar nos dois mundos.)
 * - Imagem (Mystic): POST /v1/ai/mystic {prompt, aspect_ratio, resolution,
 *   model} → {data:{task_id, status:"CREATED"}}. aspect_ratio usa presets
 *   (square_1_1, social_story_9_16, widescreen_16_9, classic_4_3,
 *   traditional_3_4…), resolution 1k|2k|4k (default 2k), model default
 *   "realism". Polling: GET /v1/ai/mystic/{task-id} até status COMPLETED
 *   (URLs geradas em data.generated) ou FAILED; estados CREATED →
 *   IN_PROGRESS → COMPLETED/FAILED.
 *   Fontes: https://docs.magnific.com/llms.txt (índice oficial: POST
 *   /v1/ai/mystic, GET /v1/ai/mystic/{task-id}, header x-magnific-api-key)
 * - Vídeo (Kling 3.0 Turbo text-to-video): POST
 *   /v1/ai/text-to-video/kling-v3-turbo-720p {prompt, aspect_ratio:
 *   "16:9"|"9:16"|"1:1", duration: "3".."15" (string, default "5")} →
 *   task_id. Polling no endpoint genérico do modo:
 *   GET /v1/ai/text-to-video/kling-v3-turbo/{task-id} (sem o sufixo de
 *   resolução). URL do MP4 retornada vale ~30 min — baixar/armazenar logo.
 *   Fonte: https://docs.magnific.com/api-reference/text-to-video/kling-v3-turbo/overview
 *
 * Configurável por env (troca de modelo sem mexer em código):
 * - MAGNIFIC_API_BASE (default https://api.magnific.com)
 * - MAGNIFIC_IMAGE_PATH (default /v1/ai/mystic; polling = path/{taskId})
 * - MAGNIFIC_VIDEO_PATH (default /v1/ai/text-to-video/kling-v3-turbo-720p;
 *   polling deriva removendo sufixo -720p/-1080p e anexando /{taskId} —
 *   se um path customizado tiver polling em outro lugar, o GET de status
 *   devolve o erro real da API, nunca um sucesso inventado)
 * - MAGNIFIC_IMAGE_RESOLUTION (default 2k)
 *
 * Sem MAGNIFIC_API_KEY: nada é gerado; a rota responde 409 nao-conectado.
 */

import { getState, setState } from "@/lib/server/stateStore";

export type MagnificKind = "image" | "video";
export type MagnificState = "processando" | "concluido" | "erro" | "desconhecido";

export interface MagnificStatusInfo {
  configured: boolean;
  state: "nao-conectado" | "configurado";
  note: string;
  envNeeded: string[];
  missing: string[];
  apiBase: string;
  imagePath: string;
  videoPath: string;
}

const DEFAULT_API_BASE = "https://api.magnific.com";
const DEFAULT_IMAGE_PATH = "/v1/ai/mystic";
const DEFAULT_VIDEO_PATH = "/v1/ai/text-to-video/kling-v3-turbo-720p";
export const MAGNIFIC_JOBS_COLLECTION = "magnific-jobs";

function apiBase(): string {
  return (process.env.MAGNIFIC_API_BASE?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
}
function imagePath(): string {
  const p = process.env.MAGNIFIC_IMAGE_PATH?.trim() || DEFAULT_IMAGE_PATH;
  return p.startsWith("/") ? p : `/${p}`;
}
function videoPath(): string {
  const p = process.env.MAGNIFIC_VIDEO_PATH?.trim() || DEFAULT_VIDEO_PATH;
  return p.startsWith("/") ? p : `/${p}`;
}
function apiKey(): string | null {
  return process.env.MAGNIFIC_API_KEY?.trim() || null;
}

export function magnificStatusInfo(): MagnificStatusInfo {
  const configured = Boolean(apiKey());
  return {
    configured,
    state: configured ? "configurado" : "nao-conectado",
    note: configured
      ? "Magnific configurado (chave no servidor). Geração real assíncrona com task_id + polling; cada geração consome créditos e exige orçamento aprovado."
      : "Magnific não conectado: falta MAGNIFIC_API_KEY no servidor. Nada é gerado (e nenhum crédito é gasto) até configurar a chave da API.",
    envNeeded: ["MAGNIFIC_API_KEY"],
    missing: configured ? [] : ["MAGNIFIC_API_KEY"],
    apiBase: apiBase(),
    imagePath: imagePath(),
    videoPath: videoPath(),
  };
}

export const MAGNIFIC_INSTRUCOES = [
  "Gerar a chave de API no dashboard de desenvolvedor da Magnific/Freepik (conta com créditos).",
  "Configurar no servidor (Vercel): MAGNIFIC_API_KEY=<chave>.",
  "Opcional: MAGNIFIC_API_BASE, MAGNIFIC_IMAGE_PATH e MAGNIFIC_VIDEO_PATH para trocar base/modelo sem mexer em código.",
];

export class MagnificError extends Error {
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

/** "9:16" → preset do Mystic; preset já pronto passa direto. */
function mysticAspectRatio(aspectRatio: string | null): string {
  const map: Record<string, string> = {
    "1:1": "square_1_1",
    "9:16": "social_story_9_16",
    "16:9": "widescreen_16_9",
    "4:3": "classic_4_3",
    "3:4": "traditional_3_4",
    "3:2": "standard_3_2",
    "2:3": "portrait_2_3",
  };
  if (!aspectRatio) return "social_story_9_16"; // Reels vertical por padrão
  return map[aspectRatio.trim()] ?? aspectRatio.trim();
}

function videoAspectRatio(aspectRatio: string | null): string {
  const allowed = ["16:9", "9:16", "1:1"];
  const v = aspectRatio?.trim();
  return v && allowed.includes(v) ? v : "9:16"; // Reels vertical por padrão
}

function generationPath(kind: MagnificKind): string {
  return kind === "image" ? imagePath() : videoPath();
}

function statusPath(kind: MagnificKind, taskId: string): string {
  let base = generationPath(kind);
  if (kind === "video") {
    // Kling v3 Turbo: status é genérico por modo, sem sufixo de resolução.
    base = base.replace(/-(720|1080)p$/i, "");
  }
  return `${base}/${encodeURIComponent(taskId)}`;
}

async function callApi(
  path: string,
  init: { method: "GET" | "POST"; body?: Json },
): Promise<{ status: number; data: Json }> {
  const key = apiKey();
  if (!key) throw new MagnificError("Magnific não configurado no servidor.", 409, null);
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method: init.method,
      headers: {
        "x-magnific-api-key": key,
        // Legado Freepik: mesma chave; permite MAGNIFIC_API_BASE apontando
        // para api.freepik.com sem trocar código.
        "x-freepik-api-key": key,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  } catch {
    throw new MagnificError(
      "Falha de rede ao chamar a API da Magnific. Se a tarefa tiver sido criada, ela não pôde ser confirmada aqui — não dispare de novo sem conferir (créditos).",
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
      asString(data.message) ?? asString(asRecord(data.error)?.message) ??
      asString(data.error) ?? `Magnific respondeu HTTP ${res.status}.`;
    throw new MagnificError(msg, res.status, summarizeMagnificRaw(data));
  }
  return { status: res.status, data };
}

function extractTaskId(data: Json): string | null {
  const inner = asRecord(data.data);
  return asString(inner?.task_id) ?? asString(data.task_id) ?? asString(inner?.id) ?? asString(data.id);
}

function extractRawStatus(data: Json): string | null {
  const inner = asRecord(data.data);
  return asString(inner?.status) ?? asString(data.status);
}

export function normalizeMagnificState(rawStatus: string | null): MagnificState {
  switch ((rawStatus ?? "").toUpperCase()) {
    case "COMPLETED":
    case "SUCCEEDED":
    case "SUCCESS":
      return "concluido";
    case "FAILED":
    case "ERROR":
      return "erro";
    case "CREATED":
    case "IN_PROGRESS":
    case "PROCESSING":
    case "PENDING":
    case "QUEUED":
      return "processando";
    default:
      return rawStatus ? "desconhecido" : "desconhecido";
  }
}

/** Coleta URLs de saída dos formatos documentados (generated/video_url/url). */
export function extractOutputUrls(data: Json): string[] {
  const urls: string[] = [];
  const push = (v: unknown) => {
    const s = asString(v);
    if (s && /^https?:\/\//.test(s) && !urls.includes(s)) urls.push(s);
  };
  const scan = (rec: Json | null) => {
    if (!rec) return;
    push(rec.video_url);
    push(rec.output_url);
    push(rec.url);
    const generated = rec.generated;
    if (Array.isArray(generated)) {
      for (const g of generated) {
        if (typeof g === "string") push(g);
        else {
          const gr = asRecord(g);
          push(gr?.url ?? gr?.video_url ?? gr?.output_url);
        }
      }
    } else {
      push(generated);
    }
  };
  scan(asRecord(data.data));
  scan(data);
  return urls;
}

/** Resumo seguro: status/task/outputs, sem ecoar payload inteiro. */
export function summarizeMagnificRaw(data: Json): Json {
  const inner = asRecord(data.data);
  const out: Json = {};
  const taskId = extractTaskId(data);
  if (taskId) out.task_id = taskId;
  const status = extractRawStatus(data);
  if (status) out.status = status;
  const urls = extractOutputUrls(data);
  if (urls.length) out.generated = urls;
  const msg = asString(data.message) ?? asString(inner?.message);
  if (msg) out.message = msg;
  const err = asString(data.error) ?? asString(asRecord(data.error)?.message);
  if (err) out.error = err;
  return out;
}

export interface MagnificCreateResult {
  httpStatus: number;
  taskId: string | null;
  rawStatus: string | null;
  state: MagnificState;
  outputUrl: string | null;
  raw: Json;
}

/** Dispara a geração assíncrona real (imagem Mystic ou vídeo Kling). */
export async function createGeneration(input: {
  kind: MagnificKind;
  prompt: string;
  aspectRatio: string | null;
  durationSeconds: number | null;
}): Promise<MagnificCreateResult> {
  const body: Json =
    input.kind === "image"
      ? {
          prompt: input.prompt,
          aspect_ratio: mysticAspectRatio(input.aspectRatio),
          resolution: process.env.MAGNIFIC_IMAGE_RESOLUTION?.trim() || "2k",
        }
      : {
          prompt: input.prompt,
          aspect_ratio: videoAspectRatio(input.aspectRatio),
          duration: String(
            Math.min(15, Math.max(3, Math.round(input.durationSeconds ?? 5))),
          ),
        };
  const { status, data } = await callApi(generationPath(input.kind), {
    method: "POST",
    body,
  });
  const rawStatus = extractRawStatus(data);
  const urls = extractOutputUrls(data);
  return {
    httpStatus: status,
    taskId: extractTaskId(data),
    rawStatus,
    state: normalizeMagnificState(rawStatus),
    outputUrl: urls[0] ?? null,
    raw: summarizeMagnificRaw(data),
  };
}

export interface MagnificPollResult {
  httpStatus: number;
  taskId: string;
  rawStatus: string | null;
  state: MagnificState;
  outputUrl: string | null;
  outputUrls: string[];
  raw: Json;
}

/** Polling real do status da tarefa (GET path/{taskId}). */
export async function getGenerationStatus(
  kind: MagnificKind,
  taskId: string,
): Promise<MagnificPollResult> {
  const { status, data } = await callApi(statusPath(kind, taskId), { method: "GET" });
  const rawStatus = extractRawStatus(data);
  const urls = extractOutputUrls(data);
  let state = normalizeMagnificState(rawStatus);
  // COMPLETED sem URL ainda não é entregável: mantém processando honesto.
  if (state === "concluido" && !urls.length) state = "processando";
  return {
    httpStatus: status,
    taskId: extractTaskId(data) ?? taskId,
    rawStatus,
    state,
    outputUrl: urls[0] ?? null,
    outputUrls: urls,
    raw: summarizeMagnificRaw(data),
  };
}

/* ------------------------------------------------------------------ */
/* Persistência (collection magnific-jobs via stateStore)              */
/* Shape: { jobs: [...] } — falha nunca finge sucesso.                 */
/* ------------------------------------------------------------------ */

async function readJobs(): Promise<Json[] | null> {
  try {
    const raw = asRecord(await getState(MAGNIFIC_JOBS_COLLECTION, { jobs: [] }));
    return Array.isArray(raw?.jobs) ? (raw.jobs as Json[]) : [];
  } catch {
    // Leitura falhou: quem grava NÃO sobrescreve o estado existente.
    return null;
  }
}

async function writeJobs(jobs: Json[]): Promise<boolean> {
  try {
    await setState(MAGNIFIC_JOBS_COLLECTION, { jobs: jobs.slice(0, 100) });
    return true;
  } catch {
    return false;
  }
}

export async function recordMagnificJob(job: Json): Promise<boolean> {
  const jobs = await readJobs();
  if (!jobs) return false;
  return writeJobs([job, ...jobs]);
}

export async function updateMagnificJob(
  taskId: string,
  patch: Json,
): Promise<boolean> {
  const jobs = await readJobs();
  if (!jobs || !jobs.some((j) => j.taskId === taskId)) return false;
  return writeJobs(
    jobs.map((j) =>
      j.taskId === taskId ? { ...j, ...patch, updatedAt: new Date().toISOString() } : j,
    ),
  );
}

export async function readMagnificJobs(): Promise<Json[]> {
  return (await readJobs()) ?? [];
}
