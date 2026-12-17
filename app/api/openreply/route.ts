import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import {
  getOpenReplyStatus,
  queueCampaignsInOpenReply,
  syncOpenReplyCampaigns,
  probeOpenReplyMcp,
  type OpenReplyCampaignInput,
} from "@/lib/server/openreply";

/**
 * Ponte do painel com a instância OpenReply própria do dono
 * (app Meta próprio, já conectada — não é Zernio nem conexão nova).
 *
 * GET  -> estado real da instância (health server-side, sem cache).
 * POST { action: "queue-campaigns", campaigns: [...] }
 *      -> sem OPENREPLY_API_TOKEN: 202 com a fila montada para criação
 *         dentro da instância (login já liberado, mapeamento em andamento);
 *         com token: tenta a API de integração da instância e devolve o
 *         resultado/erro real. A rota de escrita depende da API que a
 *         instância dele expuser — sucesso nunca é fingido.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

export async function GET() {
  const status = await getOpenReplyStatus();
  return NextResponse.json(status, { headers: NO_STORE });
}

function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

function validateCampaigns(
  raw: unknown,
): { campaigns: OpenReplyCampaignInput[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      error:
        "Envie ao menos uma campanha pronta (palavra-chave + DM) em `campaigns`.",
    };
  }
  if (raw.length > 100) {
    return { error: "Máximo de 100 campanhas por envio." };
  }
  const campaigns: OpenReplyCampaignInput[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") {
      return { error: `Campanha ${i + 1}: formato inválido.` };
    }
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const keyword =
      typeof item.keyword === "string" ? item.keyword.trim() : "";
    const dm = typeof item.dm === "string" ? item.dm.trim() : "";
    const postUrl =
      typeof item.postUrl === "string" ? item.postUrl.trim() : "";
    const contentId =
      typeof item.contentId === "string" && item.contentId.trim()
        ? item.contentId.trim()
        : null;
    if (!title) return { error: `Campanha ${i + 1}: título vazio.` };
    if (!keyword)
      return { error: `Campanha "${title}": palavra-chave vazia.` };
    if (!dm) return { error: `Campanha "${title}": texto da DM vazio.` };
    if (postUrl && !isHttpUrl(postUrl)) {
      return {
        error: `Campanha "${title}": o link do post precisa começar com http:// ou https://.`,
      };
    }
    campaigns.push({ contentId, title, keyword, dm, postUrl });
  }
  return { campaigns };
}

export async function POST(req: NextRequest) {
  const authResponse = requireWriteAuth(req);
  if (authResponse) return authResponse;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição não é JSON válido." },
      { status: 400, headers: NO_STORE },
    );
  }

  const action =
    body && typeof body === "object"
      ? (body as Record<string, unknown>).action
      : undefined;
  if (action === "sync-campaigns") {
    const sync = await syncOpenReplyCampaigns();
    return NextResponse.json(sync, { status: sync.ok ? 200 : sync.status, headers: NO_STORE });
  }
  if (action === "probe-mcp") {
    const probe = await probeOpenReplyMcp();
    return NextResponse.json(probe, { status: probe.ok ? 200 : probe.status, headers: NO_STORE });
  }
  if (action !== "queue-campaigns") {
    return NextResponse.json(
      { error: 'Ação desconhecida. Use queue-campaigns, sync-campaigns ou probe-mcp.' },
      { status: 400, headers: NO_STORE },
    );
  }

  const validated = validateCampaigns(
    (body as Record<string, unknown>).campaigns,
  );
  if ("error" in validated) {
    return NextResponse.json(
      { error: validated.error },
      { status: 400, headers: NO_STORE },
    );
  }

  const result = await queueCampaignsInOpenReply(validated.campaigns);

  return NextResponse.json(result, { status: 202, headers: NO_STORE });
}
