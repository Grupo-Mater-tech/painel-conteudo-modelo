"use client";

/**
 * Automação comentário → DM dentro da plataforma, ligada à instância
 * OpenReply própria do dono (app Meta próprio, já conectada e
 * funcionando — não é Zernio nem conexão nova). O login da instância já
 * foi liberado e o mapeamento da gestão interna está em andamento.
 *
 * As campanhas nascem dos conteúdos Cat 2/3 que já têm palavra-chave + DM
 * no roteiro e dos posts manuais (templates que o dono grava e posta
 * ele mesmo). Estado "pronta" = configurada no painel e pronta para ser
 * criada/armada no OpenReply. Nenhuma DM é fingida como enviada.
 */

import { getState, putState } from "./sync";

export type CampaignOrigin = "conteudo" | "manual";
export type CampaignState = "aguardando-post" | "pronta" | "pausada";

export interface Campaign {
  id: string;
  origin: CampaignOrigin;
  /** conteúdo de origem, quando nasce do pipeline */
  contentId: string | null;
  title: string;
  keyword: string;
  dmText: string;
  publicReply: string;
  buttonLabel: string;
  buttonUrl: string;
  followGate: boolean;
  /** link do post publicado (manual ou via Upload-Post) */
  postUrl: string;
  state: CampaignState;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignOverride {
  keyword?: string;
  dmText?: string;
  publicReply?: string;
  buttonLabel?: string;
  buttonUrl?: string;
  followGate?: boolean;
  postUrl?: string;
  paused?: boolean;
}

const LS_MANUAL = "painel-conteudo:campaigns-manual:v1";
const LS_OVERRIDES = "painel-conteudo:campaign-overrides:v1";

function readLS<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeLS(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sem armazenamento */
  }
}

export function loadManualCampaigns(): Campaign[] {
  return readLS<Campaign[]>(LS_MANUAL, []);
}
export function saveManualCampaigns(list: Campaign[]) {
  writeLS(LS_MANUAL, list);
  void (async () => { const cur = (await getState<{manual?:Campaign[];overrides?:unknown}>("campanhas")) ?? {}; await putState("campanhas", { ...cur, manual: list }, "campanhas"); })();
}
export async function loadCampaignsFromServer(): Promise<{ manual: Campaign[]; overrides: Record<string, CampaignOverride> } | null> { return getState("campanhas"); }
export function loadCampaignOverrides(): Record<string, CampaignOverride> {
  return readLS<Record<string, CampaignOverride>>(LS_OVERRIDES, {});
}
export function saveCampaignOverrides(map: Record<string, CampaignOverride>) {
  writeLS(LS_OVERRIDES, map);
  void (async () => { const cur = (await getState<{manual?:Campaign[];overrides?:unknown}>("campanhas")) ?? {}; await putState("campanhas", { ...cur, overrides: map }, "campanhas-overrides"); })();
}

export function campaignState(c: Pick<Campaign, "postUrl">, paused: boolean): CampaignState {
  if (paused) return "pausada";
  return c.postUrl.trim() ? "pronta" : "aguardando-post";
}

export const CAMPAIGN_STATE_LABEL: Record<CampaignState, string> = {
  "aguardando-post": "Aguardando o post",
  pronta: "Pronta — a criar no OpenReply",
  pausada: "Pausada",
};

/* ================= Ponte com a instância OpenReply =================
 * Tipos espelham o contrato de GET/POST /api/openreply (server-side em
 * lib/server/openreply.ts). O token de API nunca chega ao navegador —
 * aqui só existe o booleano `hasApiToken`. */

export type OpenReplyManagement =
  | "login-liberado"
  | "api-configurada"
  | "aguardando-login";

export interface OpenReplyHealth {
  status: string | null;
  database: string | null;
  redis: string | null;
  queue: string | null;
  worker: string | null;
}

export interface OpenReplyStatus {
  baseUrl: string;
  reachable: boolean;
  health: OpenReplyHealth | null;
  checkedAt: string;
  loginUrl: string;
  dashboardUrl: string;
  campaignsUrl: string;
  management: OpenReplyManagement;
  hasApiToken: boolean;
  integrationsUrl?: string;
  mcpUrl?: string;
  mapped?: Record<string,string>;
  note: string;
}

export interface OpenReplyQueueCampaign {
  contentId: string | null;
  title: string;
  keyword: string;
  dm: string;
  postUrl: string;
}

export interface OpenReplyQueuedCampaign extends OpenReplyQueueCampaign {
  status: string;
  deepLink: string;
}

export interface OpenReplyQueueResult {
  queued: boolean;
  mode: "aguardando-login" | "api-configurada";
  count: number;
  campaigns: OpenReplyQueuedCampaign[];
  persisted: boolean;
  upstreamStatus: number | null;
  result: unknown;
  error: string | null;
  note: string;
  importJson?: unknown;
  importUrl?: string;
}

/** Estado real da instância (health lido no servidor, sem cache). */
export async function fetchOpenReplyStatus(): Promise<OpenReplyStatus> {
  const response = await fetch("/api/openreply", {
    method: "GET",
    cache: "no-store",
    headers: { accept: "application/json" },
  });
  const data = (await response.json().catch(() => null)) as
    | OpenReplyStatus
    | { error?: string }
    | null;
  if (!response.ok || !data || !("baseUrl" in data)) {
    const message =
      data && "error" in data && data.error
        ? data.error
        : `O painel respondeu HTTP ${response.status} ao consultar o OpenReply.`;
    throw new Error(message);
  }
  return data;
}

/**
 * Manda as campanhas prontas para a fila do OpenReply. Devolve o corpo
 * real da API mesmo em erro (ex.: 401 da escrita, recusa da instância)
 * para a tela mostrar o que aconteceu — nunca finge sucesso.
 */
export async function queueOpenReplyCampaigns(
  campaigns: OpenReplyQueueCampaign[],
): Promise<{ httpStatus: number; data: OpenReplyQueueResult | { error: string } }> {
  const response = await fetch("/api/openreply", {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ action: "queue-campaigns", campaigns }),
  });
  const data = (await response.json().catch(() => null)) as
    | OpenReplyQueueResult
    | { error: string }
    | null;
  return {
    httpStatus: response.status,
    data: data ?? {
      error: `O painel respondeu HTTP ${response.status} sem detalhe ao enfileirar.`,
    },
  };
}
