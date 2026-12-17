/**
 * OpenReply — instância própria do dono (app Meta próprio, já conectada
 * e funcionando). NÃO é Zernio nem uma conexão nova a criar.
 *
 * Este módulo é server-only: nunca importe daqui em componente client.
 * O token de API (quando existir) vive só em variável de ambiente do
 * servidor e nunca é devolvido para o navegador — só o booleano
 * `hasApiToken`.
 *
 * Estado atual honesto:
 * - O login da instância já foi liberado pelo dono (cartão seguro/cofre)
 *   e o mapeamento autenticado (conta conectada, campanhas, inbox, logs,
 *   settings e existência de chave API/MCP) está em andamento.
 * - Sem `OPENREPLY_API_TOKEN`, o painel lê o estado real da instância
 *   (health) e monta a fila de campanhas prontas para criação lá dentro
 *   (`management: "login-liberado"`). A gestão completa dentro do painel
 *   destrava com o resultado do mapeamento e/ou um token de API gerado
 *   na própria instância.
 * - Com `OPENREPLY_API_TOKEN`, a escrita tenta a API de integração da
 *   instância dele (ver `queueCampaignsInOpenReply`). Essa rota de escrita
 *   depende da API que a instância dele expuser — se ela não existir ou
 *   responder erro, o erro real é devolvido; sucesso nunca é fingido.
 */

import { getState, persistenceInfo, setState } from "@/lib/server/stateStore";
import { MARCA } from "@/lib/marca";

const DEFAULT_BASE_URL = "https://SUA-INSTANCIA-OPENREPLY.exemplo";

/** URL base resolvida da instância (sem barra final). */

const OPENREPLY_BASE_URL: string = (
  process.env.OPENREPLY_BASE_URL?.trim() || DEFAULT_BASE_URL
).replace(/\/+$/, "");

export type OpenReplyManagement =
  | "login-liberado"
  | "api-configurada"
  /** valor legado do contrato inicial; hoje o login já está liberado */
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
  note: string;
  integrationsUrl: string;
  mcpUrl: string;
  logsUrl: string;
  /** Fatos verificados no mapeamento autenticado de 15/12/2026 (podem mudar na instância). */
  mapped: {
    mappedAt: string;
    connectedAccount: string;
    accountStatus: string;
    webhook: string;
    connectionKind: string;
    activeCampaignsNote: string;
    inboxNote: string;
    apiMcpNote: string;
  };
}

export interface OpenReplyCampaignInput {
  contentId: string | null;
  title: string;
  keyword: string;
  dm: string;
  postUrl: string;
}

function apiToken(): string {
  return (process.env.OPENREPLY_API_KEY?.trim() || process.env.OPENREPLY_API_TOKEN?.trim() || "");
}

export function hasOpenReplyApiToken(): boolean {
  return apiToken().length > 0;
}

/**
 * Normaliza um campo do /api/health para texto exibível sem inventar:
 * string passa como está, booleano vira "ok"/"erro", objeto com
 * status/state/ok é reduzido a esse valor, o resto vira null.
 */
function healthField(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "boolean") return value ? "ok" : "erro";
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return (
      healthField(record.status) ??
      healthField(record.state) ??
      healthField(record.ok) ??
      healthField(record.healthy)
    );
  }
  return null;
}

function parseHealth(payload: unknown): OpenReplyHealth | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;
  // Algumas instâncias aninham os checks em `checks`/`services`.
  const nested =
    record.checks && typeof record.checks === "object"
      ? (record.checks as Record<string, unknown>)
      : record.services && typeof record.services === "object"
        ? (record.services as Record<string, unknown>)
        : {};
  const pick = (key: string) => healthField(record[key] ?? nested[key]);
  const health: OpenReplyHealth = {
    status: pick("status"),
    database: pick("database"),
    redis: pick("redis"),
    queue: pick("queue"),
    worker: pick("worker"),
  };
  return Object.values(health).some((v) => v !== null) ? health : null;
}

/**
 * Estado real da instância: fetch server-side em /api/health, timeout de
 * 6s, sem cache. Reutilizável por /api/openreply e /api/integrations/status.
 */
export async function getOpenReplyStatus(): Promise<OpenReplyStatus> {
  const baseUrl = OPENREPLY_BASE_URL;
  const hasApiToken = hasOpenReplyApiToken();
  const management: OpenReplyManagement = hasApiToken
    ? "api-configurada"
    : "login-liberado";
  const urls = {
    loginUrl: `${baseUrl}/login`,
    dashboardUrl: `${baseUrl}/dashboard`,
    campaignsUrl: `${baseUrl}/campaigns`,
  };
  const mapped = {
    mappedAt: "2026-12-15",
    connectedAccount: `${MARCA.handle}`,
    accountStatus: "Connected",
    webhook: "Ready",
    connectionKind: "app Meta próprio (campo Zernio vazio na instância)",
    activeCampaignsNote: "1 campanha ativa no mapeamento (palavra TESTE, 1 DM enviada)",
    inboxNote: "Inbox da instância não carregou no mapeamento (erro conhecido) — não espelhar até resolver",
    apiMcpNote: "API & MCP em /integrations: chave SOMENTE LEITURA (30/60/90 dias, mostrada 1x), MCP em /api/mcp e REST GET /api/v1/campaigns com Authorization: Bearer. Nenhuma chave pode criar/editar/pausar/excluir ou enviar mensagem.",
  };

  let reachable = false;
  let health: OpenReplyHealth | null = null;
  let failure: string | null = null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(`${baseUrl}/api/health`, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
      headers: { accept: "application/json" },
    });
    reachable = true;
    const payload: unknown = await response.json().catch(() => null);
    health = parseHealth(payload);
    if (!response.ok) {
      failure = `A instância respondeu HTTP ${response.status} no /api/health.`;
    } else if (!health) {
      failure =
        "A instância respondeu, mas o /api/health não trouxe os campos esperados (status, database, redis, queue, worker).";
    }
  } catch (error) {
    reachable = false;
    failure =
      error instanceof Error && error.name === "AbortError"
        ? "A instância não respondeu em 6 segundos."
        : "Não foi possível alcançar a instância a partir do servidor do painel.";
  } finally {
    clearTimeout(timer);
  }

  const note = failure
    ? failure
    : hasApiToken
      ? "Instância no ar e token de API configurado no servidor: o painel pode tentar criar as campanhas direto na instância."
      : `Instância no ar, ${MARCA.handle} conectado via app Meta próprio e login liberado. Falta gerar a chave em API & MCP (/integrations) e guardá-la como OPENREPLY_API_KEY no servidor para o painel espelhar campanhas/logs (API somente leitura; criação é por importação pausada) pela API/MCP da instância.`;

  return {
    baseUrl,
    reachable,
    health,
    checkedAt: new Date().toISOString(),
    ...urls,
    management,
    hasApiToken,
    note,
    integrationsUrl: `${baseUrl}/integrations`,
    mcpUrl: `${baseUrl}/api/mcp`,
    logsUrl: `${baseUrl}/dm-logs`,
    mapped,
  };
}

export interface OpenReplyQueueResult {
  /** true só quando a fila foi aceita (local) ou a instância confirmou */
  queued: boolean;
  mode: "aguardando-login" | "api-configurada";
  count: number;
  campaigns: (OpenReplyCampaignInput & {
    status: string;
    deepLink: string;
  })[];
  /** false no modo sem token: a fila não é persistida no servidor */
  persisted: boolean;
  persistence?: unknown;
  upstreamStatus: number | null;
  /** corpo real devolvido pela instância, quando houver chamada */
  result: unknown;
  error: string | null;
  note: string;
}

/**
 * Enfileira campanhas prontas (palavra-chave + DM) para o OpenReply.
 *
 * Sem token: devolve a fila montada com status "a-criar-no-openreply" e
 * deep link para /campaigns — nada é persistido nem fingido como criado;
 * a criação final acontece na instância, com o login já liberado.
 *
 * Com token: tenta POST ${base}/api/integrations/campaigns com Bearer.
 * ATENÇÃO: essa rota de escrita depende da API da instância dele — ela
 * pode não existir (o mapeamento autenticado vai confirmar). O resultado
 * ou o erro real da instância é devolvido como veio.
 */
export async function queueCampaignsInOpenReply(
  campaigns: OpenReplyCampaignInput[],
): Promise<OpenReplyQueueResult & { importJson: unknown; importUrl: string }> {
  const deepLink = `${OPENREPLY_BASE_URL}/campaigns`;
  const importUrl = `${OPENREPLY_BASE_URL}/campaigns/import`;
  // A API da instância é SOMENTE LEITURA: escrita de campanha nova é via
  // Import JSON em /campaigns/import (entra PAUSADA para revisão) ou
  // formulário assistido com login salvo. Nunca prometemos criação via API.
  const importJson = {
    source: "painel-conteudo",
    exportedAt: new Date().toISOString(),
    campaigns: campaigns.map((c) => ({
      name: c.title,
      title: c.title,
      keywords: [c.keyword],
      keyword: c.keyword,
      matchType: "partial",
      scope: c.postUrl ? "specific_post" : "any_post",
      postUrl: c.postUrl || null,
      privateReply: c.dm,
      dmMessage: c.dm,
      message: c.dm,
      status: "paused",
      active: false,
      contentId: c.contentId,
    })),
  };
  const queueKey = (c: OpenReplyCampaignInput) => `${c.contentId ?? c.title}|${c.keyword.toUpperCase()}|${c.postUrl}`;
  const existing = await getState<Record<string, unknown>[]>("openreply-queue", []);
  const byKey = new Map(existing.map((e) => [String(e.key ?? ""), e]));
  for (const c of campaigns) byKey.set(queueKey(c), { key: queueKey(c), ...c, status: "a-importar-pausada", queuedAt: new Date().toISOString() });
  const saved = await setState("openreply-queue", [...byKey.values()]);
  return {
    queued: true,
    mode: hasOpenReplyApiToken() ? "api-configurada" : "aguardando-login",
    count: campaigns.length,
    campaigns: campaigns.map((c) => ({ ...c, status: "a-importar-pausada", deepLink })),
    persisted: saved.durable,
    persistence: persistenceInfo(),
    upstreamStatus: null,
    result: { importUrl, note: "JSON de import gerado; campanha entra pausada e só ativa após revisão na instância." },
    error: null,
    note: "Fila gravada no servidor do painel. API do OpenReply é somente leitura — campanha nova entra por Import JSON em /campaigns/import (pausada para revisão) ou formulário assistido com login salvo. Nada foi criado automaticamente na instância.",
    importJson,
    importUrl,
  };
}

/** Leitura/espelho: GET /api/v1/campaigns com Bearer (chave somente leitura). */
export async function syncOpenReplyCampaigns() {
  const key = apiToken();
  if (!key) return { ok:false, status:409, configured:false, campaigns:[] as unknown[], error:"OPENREPLY_API_KEY não configurada (gerar chave de leitura 90 dias em /integrations e guardar no cofre/env)", note:"Sem chave, campanhas/logs são vistos no painel do OpenReply (deep link)." };
  const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),10000);
  try {
    const r=await fetch(`${OPENREPLY_BASE_URL}/api/v1/campaigns`,{cache:"no-store",signal:controller.signal,headers:{accept:"application/json",authorization:`Bearer ${key}`}});
    const text=await r.text().catch(()=> ""); let data:unknown=null; try{data=text?JSON.parse(text):null}catch{data=text.slice(0,4000)}
    const campaigns=Array.isArray(data)?data:(data&&typeof data==="object"&&Array.isArray((data as any).campaigns)?(data as any).campaigns:(data&&typeof data==="object"&&Array.isArray((data as any).data)?(data as any).data:[]));
    return { ok:r.ok, status:r.status, configured:true, campaigns, raw:data, error:r.ok?null:`HTTP ${r.status}`, note:r.ok?"Campanhas sincronizadas da instância (somente leitura).":"A instância recusou a leitura — confira validade/escopo da chave." };
  } catch(e){ return { ok:false,status:502,configured:true,campaigns:[] as unknown[],error:e instanceof Error?e.message:"falha de rede",note:"Não foi possível sincronizar agora." }; }
  finally{clearTimeout(timer)}
}

/** Cliente MCP (JSON-RPC) da instância dele: /api/mcp autenticado por chave. */
export async function openReplyMcpCall(method: string, params: Record<string, unknown> = {}) {
  const key = apiToken();
  if (!key) return { ok: false, status: 409, error: "OPENREPLY_API_KEY não configurada no servidor", result: null as unknown };
  const attempts: Record<string,string>[] = [
    { authorization: `Bearer ${key}` },
  ];
  let last: { ok: boolean; status: number; error: string | null; result: unknown } = { ok:false, status:502, error:"sem resposta", result:null };
  for (const auth of attempts) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const r = await fetch(`${OPENREPLY_BASE_URL}/api/mcp`, {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...auth },
        body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
      });
      const text = await r.text().catch(() => "");
      let result: unknown = null;
      try { result = text ? JSON.parse(text) : null; } catch { result = text.slice(0, 4000); }
      last = { ok: r.ok, status: r.status, error: r.ok ? null : `HTTP ${r.status}`, result };
      if (r.ok) return last;
      if (r.status !== 401 && r.status !== 403) return last;
    } catch (e) {
      last = { ok:false, status:502, error: e instanceof Error ? e.message : "falha de rede", result:null };
    } finally { clearTimeout(timer); }
  }
  return last;
}

export async function probeOpenReplyMcp() {
  const listed = await openReplyMcpCall("tools/list");
  const result = listed.result as { result?: { tools?: { name?: string; description?: string }[] } } | null;
  const tools = result?.result?.tools?.map((t) => ({ name: t.name ?? "", description: t.description ?? "" })) ?? [];
  return { ...listed, tools, writeTools: tools.filter((t) => /campaign/i.test(t.name) && /(create|upsert|update|new)/i.test(t.name)).map((t) => t.name) };
}
