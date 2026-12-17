/**
 * ElevenLabs — voz profissional do dono (oficial), server-side.
 *
 * Server-only: a chave vive em ELEVENLABS_API_KEY no servidor e nunca vai
 * para o client nem para log. Sem chave: nada é gerado; as rotas respondem
 * 409 nao-conectado (mesmo padrão de Upload-Post/Magnific).
 *
 * API real (doc oficial ElevenLabs):
 * - Narração com timestamps: POST /v1/text-to-speech/{voice_id}/with-timestamps
 *   header xi-api-key, body { text, model_id } → { audio_base64, alignment:
 *   { characters, character_start_times_seconds, character_end_times_seconds },
 *   normalized_alignment }. Convertemos o alignment para words palavra a
 *   palavra (legenda sincronizada dos Métodos 01/02).
 * - Vozes: GET /v1/voices → { voices: [{ voice_id, name, category, ... }] }.
 * - Assinatura/uso: GET /v1/user/subscription → { tier, character_count,
 *   character_limit, next_character_count_reset_unix, status }.
 * - SFX: POST /v1/sound-generation { text, duration_seconds (0.5–30),
 *   prompt_influence (0–1), model_id: "eleven_text_to_sound_v2" } →
 *   áudio binário (MP3). Devolvemos em base64 para o agente salvar.
 *
 * Voz oficial: "voz oficial da marca" (clone profissional),
 * voice_id SEU_VOICE_ID, modelo eleven_v4, configurações padrão da
 * voz e velocidade NATURAL — nunca acelerar. Por isso NÃO enviamos speed
 * nem voice_settings (o tts.py antigo dos métodos tinha speed 1.08 e
 * stability/similarity/style próprios; a regra aprovada posterior manda
 * velocidade natural + padrão da voz, e é ela que vale).
 *
 * Configurável por env: ELEVENLABS_API_BASE (default https://api.elevenlabs.io),
 * ELEVENLABS_VOICE_ID / ELEVENLABS_MODEL_ID (troca de padrão sem código;
 * o padrão continua sendo a oficial/eleven_v4).
 */

import { OFFICIAL_VOICE, voiceConfigFrom, type VoiceConfig } from "@/lib/voice";
import { getState, setState } from "@/lib/server/stateStore";

export const ELEVENLABS_JOBS_COLLECTION = "elevenlabs-jobs";
/** Teto de caracteres por chamada de narração (protege a cota da conta). */
export const NARRATION_MAX_CHARS = 5000;
export const SFX_MAX_CHARS = 1000;

const DEFAULT_API_BASE = "https://api.elevenlabs.io";

function apiBase(): string {
  return (process.env.ELEVENLABS_API_BASE?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
}
function apiKey(): string | null {
  return process.env.ELEVENLABS_API_KEY?.trim() || null;
}

/** Voz padrão do servidor (oficial, salvo override por env). */
export function defaultVoice(): VoiceConfig {
  return voiceConfigFrom({
    voiceId: process.env.ELEVENLABS_VOICE_ID,
    modelId: process.env.ELEVENLABS_MODEL_ID,
  });
}

export interface ElevenLabsStatusInfo {
  configured: boolean;
  state: "nao-conectado" | "configurado";
  note: string;
  envNeeded: string[];
  missing: string[];
  apiBase: string;
  voice: VoiceConfig;
  narrationMaxChars: number;
}

export function elevenLabsStatusInfo(): ElevenLabsStatusInfo {
  const configured = Boolean(apiKey());
  const voice = defaultVoice();
  return {
    configured,
    state: configured ? "configurado" : "nao-conectado",
    note: configured
      ? `ElevenLabs configurado (chave no servidor). Voz padrão ${voice.voiceName} (${voice.voiceId}), modelo ${voice.modelId}, velocidade natural — nunca acelerar.`
      : `ElevenLabs não conectado: falta ELEVENLABS_API_KEY no servidor. A voz padrão já está definida (${voice.voiceName}, ${voice.voiceId}, ${voice.modelId}, velocidade natural), mas nada é gerado até a chave entrar.`,
    envNeeded: ["ELEVENLABS_API_KEY"],
    missing: configured ? [] : ["ELEVENLABS_API_KEY"],
    apiBase: apiBase(),
    voice,
    narrationMaxChars: NARRATION_MAX_CHARS,
  };
}

export const ELEVENLABS_INSTRUCOES = [
  "No celular, entrar em elevenlabs.io com a conta da voz oficial.",
  "Abrir as configurações da conta → API keys → criar uma chave (dê um nome tipo “Painel Conteúdo”).",
  "Não colar a chave no chat nem no painel: ela vai direto para o cofre/variável de ambiente ELEVENLABS_API_KEY no servidor, pelo caminho seguro com o Muse.",
  "Depois disso a plataforma puxa a voz oficial sozinha: narração com timestamps, SFX e conferência de caracteres restantes ligam automaticamente.",
];

export class ElevenLabsError extends Error {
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
function asNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Resumo seguro do erro: status/mensagem, nunca payload inteiro nem chave. */
function summarizeError(data: Json): Json {
  const detail = asRecord(data.detail);
  const out: Json = {};
  const status = asString(detail?.status) ?? asString(data.status);
  if (status) out.status = status;
  const message =
    asString(detail?.message) ?? asString(data.message) ?? asString(data.detail);
  if (message) out.message = message.slice(0, 300);
  return out;
}

async function callApi(
  path: string,
  init: { method: "GET" | "POST"; body?: Json; binary?: boolean; timeoutMs?: number },
): Promise<{ status: number; data: Json; audioBase64: string | null; contentType: string | null }> {
  const key = apiKey();
  if (!key) throw new ElevenLabsError("ElevenLabs não configurado no servidor.", 409, null);
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method: init.method,
      headers: {
        "xi-api-key": key,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.timeoutMs ?? 60_000),
      cache: "no-store",
    });
  } catch {
    throw new ElevenLabsError(
      "Falha de rede ao chamar a API da ElevenLabs. Se a geração tiver sido cobrada, ela não pôde ser confirmada aqui — confira o uso na conta antes de disparar de novo.",
      502,
      null,
    );
  }
  const contentType = res.headers.get("content-type");
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let data: Json = {};
    try {
      data = asRecord(JSON.parse(text)) ?? {};
    } catch {
      data = text ? { message: text.slice(0, 300) } : {};
    }
    const summary = summarizeError(data);
    throw new ElevenLabsError(
      asString(summary.message) ?? `ElevenLabs respondeu HTTP ${res.status}.`,
      res.status,
      summary,
    );
  }
  if (init.binary) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, data: {}, audioBase64: buf.toString("base64"), contentType };
  }
  const text = await res.text().catch(() => "");
  let data: Json = {};
  try {
    data = asRecord(JSON.parse(text)) ?? {};
  } catch {
    data = {};
  }
  return { status: res.status, data, audioBase64: null, contentType };
}

/* ================= Vozes + assinatura ================= */

export interface ElevenLabsVoice {
  voiceId: string;
  name: string;
  category: string | null;
  isOfficial: boolean;
}

export async function listVoices(): Promise<{
  voices: ElevenLabsVoice[];
  officialFound: boolean;
  official: VoiceConfig;
}> {
  const { data } = await callApi("/v1/voices", { method: "GET", timeoutMs: 30_000 });
  const raw = Array.isArray(data.voices) ? data.voices : [];
  const voices: ElevenLabsVoice[] = raw
    .map((v) => asRecord(v))
    .filter((v): v is Json => Boolean(v))
    .map((v) => ({
      voiceId: asString(v.voice_id) ?? "",
      name: asString(v.name) ?? "",
      category: asString(v.category),
      isOfficial: asString(v.voice_id) === OFFICIAL_VOICE.voiceId,
    }))
    .filter((v) => v.voiceId);
  return {
    voices,
    officialFound: voices.some((v) => v.isOfficial),
    official: defaultVoice(),
  };
}

export interface ElevenLabsSubscription {
  tier: string | null;
  status: string | null;
  characterCount: number | null;
  characterLimit: number | null;
  charactersRemaining: number | null;
  nextResetUnix: number | null;
  nextResetAt: string | null;
}

export async function getSubscription(): Promise<ElevenLabsSubscription> {
  const { data } = await callApi("/v1/user/subscription", {
    method: "GET",
    timeoutMs: 30_000,
  });
  const count = asNumber(data.character_count);
  const limit = asNumber(data.character_limit);
  const reset = asNumber(data.next_character_count_reset_unix);
  return {
    tier: asString(data.tier),
    status: asString(data.status),
    characterCount: count,
    characterLimit: limit,
    charactersRemaining:
      count !== null && limit !== null ? Math.max(0, limit - count) : null,
    nextResetUnix: reset,
    nextResetAt: reset ? new Date(reset * 1000).toISOString() : null,
  };
}

/* ================= Narração com timestamps ================= */

export interface NarrationWord {
  word: string;
  start: number;
  end: number;
}

/**
 * alignment caractere a caractere → palavras com tempos (words.json dos
 * métodos). Agrupa por espaços; pontuação fica grudada na palavra.
 */
export function alignmentToWords(alignment: unknown): NarrationWord[] {
  const rec = asRecord(alignment);
  const chars = Array.isArray(rec?.characters) ? rec.characters : [];
  const starts = Array.isArray(rec?.character_start_times_seconds)
    ? rec.character_start_times_seconds
    : [];
  const ends = Array.isArray(rec?.character_end_times_seconds)
    ? rec.character_end_times_seconds
    : [];
  const words: NarrationWord[] = [];
  let current = "";
  let start: number | null = null;
  let end = 0;
  const flush = () => {
    if (current && start !== null) words.push({ word: current, start, end });
    current = "";
    start = null;
  };
  chars.forEach((c, i) => {
    const ch = typeof c === "string" ? c : "";
    const s = asNumber(starts[i]);
    const e = asNumber(ends[i]);
    if (!ch || /\s/.test(ch)) {
      flush();
      return;
    }
    if (start === null) start = s ?? end;
    current += ch;
    if (e !== null) end = e;
    else if (s !== null) end = s;
  });
  flush();
  return words;
}

export interface NarrationResult {
  voice: VoiceConfig;
  characters: number;
  audioBase64: string;
  audioFormat: string;
  words: NarrationWord[];
  durationSeconds: number | null;
}

/**
 * Gera a narração na voz (padrão oficial) com timestamps.
 * Só text + model_id: sem speed, sem voice_settings (regra aprovada).
 */
export async function generateNarration(input: {
  text: string;
  voiceId?: string | null;
  voiceName?: string | null;
  modelId?: string | null;
}): Promise<NarrationResult> {
  const voice = voiceConfigFrom({
    voiceName: input.voiceName,
    voiceId: input.voiceId || process.env.ELEVENLABS_VOICE_ID,
    modelId: input.modelId || process.env.ELEVENLABS_MODEL_ID,
  });
  const { data } = await callApi(
    `/v1/text-to-speech/${encodeURIComponent(voice.voiceId)}/with-timestamps`,
    {
      method: "POST",
      body: { text: input.text, model_id: voice.modelId },
      timeoutMs: 120_000,
    },
  );
  const audioBase64 = asString(data.audio_base64);
  if (!audioBase64) {
    throw new ElevenLabsError(
      "A ElevenLabs respondeu sem áudio (audio_base64 vazio) — geração não confirmada. Confira o uso na conta antes de tentar de novo.",
      502,
      summarizeError(data),
    );
  }
  const words = alignmentToWords(data.alignment ?? data.normalized_alignment);
  return {
    voice,
    characters: input.text.length,
    audioBase64,
    audioFormat: "mp3",
    words,
    durationSeconds: words.length ? words[words.length - 1].end : null,
  };
}

/* ================= SFX ================= */

/** Presets de SFX dos Métodos 01/02 (descrição pronta para a API). */
export const SFX_PRESETS: Record<string, { description: string; durationSeconds: number }> = {
  whoosh: { description: "Short soft whoosh transition, clean and modern", durationSeconds: 1 },
  impact: { description: "Deep cinematic impact hit with short tail", durationSeconds: 1.5 },
  pop: { description: "Clean UI pop sound, short and friendly", durationSeconds: 0.5 },
  ding: { description: "Bright notification ding, single bell tone", durationSeconds: 1 },
  stamp: { description: "Rubber stamp thud on paper, punchy", durationSeconds: 1 },
  riser: { description: "Tension riser building up to a reveal, electronic", durationSeconds: 2.5 },
  type: { description: "Fast keyboard typing, mechanical keys", durationSeconds: 2 },
  reveal: { description: "Magical reveal shimmer with soft sparkle", durationSeconds: 2 },
};

export interface SfxResult {
  preset: string | null;
  description: string;
  durationSeconds: number | null;
  promptInfluence: number;
  modelId: string;
  audioBase64: string;
  audioFormat: string;
}

export async function generateSfx(input: {
  preset?: string | null;
  description?: string | null;
  durationSeconds?: number | null;
  promptInfluence?: number | null;
}): Promise<SfxResult> {
  const preset = input.preset ? SFX_PRESETS[input.preset.toLowerCase()] : undefined;
  const description = (input.description?.trim() || preset?.description || "").slice(0, SFX_MAX_CHARS);
  const durationSeconds =
    input.durationSeconds ?? preset?.durationSeconds ?? null;
  const promptInfluence = Math.min(1, Math.max(0, input.promptInfluence ?? 0.3));
  const modelId = "eleven_text_to_sound_v2";
  const body: Json = { text: description, prompt_influence: promptInfluence, model_id: modelId };
  if (durationSeconds !== null) {
    body.duration_seconds = Math.min(30, Math.max(0.5, durationSeconds));
  }
  const { audioBase64 } = await callApi("/v1/sound-generation", {
    method: "POST",
    body,
    binary: true,
    timeoutMs: 120_000,
  });
  if (!audioBase64) {
    throw new ElevenLabsError(
      "A ElevenLabs respondeu sem áudio de SFX — geração não confirmada. Confira o uso na conta antes de tentar de novo.",
      502,
      null,
    );
  }
  return {
    preset: preset ? (input.preset as string).toLowerCase() : null,
    description,
    durationSeconds: typeof body.duration_seconds === "number" ? body.duration_seconds : null,
    promptInfluence,
    modelId,
    audioBase64,
    audioFormat: "mp3",
  };
}

/* ------------------------------------------------------------------ */
/* Registro de uso (collection elevenlabs-jobs via stateStore)         */
/* Só metadados: nunca áudio, nunca texto inteiro, nunca chave.        */
/* ------------------------------------------------------------------ */

async function readJobs(): Promise<Json[] | null> {
  try {
    const raw = asRecord(await getState(ELEVENLABS_JOBS_COLLECTION, { jobs: [] }));
    return Array.isArray(raw?.jobs) ? (raw.jobs as Json[]) : [];
  } catch {
    return null;
  }
}

export async function recordElevenLabsJob(job: Json): Promise<boolean> {
  const jobs = await readJobs();
  if (!jobs) return false;
  try {
    await setState(ELEVENLABS_JOBS_COLLECTION, { jobs: [job, ...jobs].slice(0, 100) });
    return true;
  } catch {
    return false;
  }
}

export async function readElevenLabsJobs(): Promise<Json[]> {
  return (await readJobs()) ?? [];
}
