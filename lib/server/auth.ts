import { createHash, createHmac, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";

/**
 * Autenticação de escrita do painel (frente persistência+segurança).
 *
 * Regra de ouro: SEM `PANEL_ADMIN_TOKEN` no ambiente, a escrita continua
 * ABERTA (retorna null) — para não trancar o cron diário, o MCP da outra IA
 * nem o uso atual enquanto o token não é configurado na Vercel.
 *
 * COM `PANEL_ADMIN_TOKEN` setada, toda escrita protegida exige o token em
 * um destes headers:
 *   Authorization: Bearer <token>
 *   x-panel-token: <token>
 *   x-admin-token: <token>   (header usado pela UI do painel)
 * Sem token válido → 401 JSON { error: "unauthorized", hint: "..." }.
 *
 * A fila do editor aceita TAMBÉM `MCP_TOKEN` (Bearer) quando setado, para o
 * agente editor consumir/atualizar projetos sem precisar do token do painel
 * (ver requireWriteAuthOrMcpToken).
 *
 * Leitura (GET) nunca passa por aqui: continua aberta.
 */

function configuredToken(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

/** true somente quando PANEL_ADMIN_TOKEN está setada (escrita protegida). */
export function writeProtectionEnabled(): boolean {
  return configuredToken("PANEL_ADMIN_TOKEN") !== null;
}

/** Extrai o token apresentado: Bearer, x-panel-token, x-admin-token (UI) ou x-mcp-token. */
function presentedTokens(req: NextRequest): string[] {
  const tokens: string[] = [];
  const authorization = req.headers.get("authorization");
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    if (match) tokens.push(match[1].trim());
  }
  const panelHeader = req.headers.get("x-panel-token");
  if (panelHeader) tokens.push(panelHeader.trim());
  const adminHeader = req.headers.get("x-admin-token");
  if (adminHeader) tokens.push(adminHeader.trim());
  const mcpHeader = req.headers.get("x-mcp-token");
  if (mcpHeader) tokens.push(mcpHeader.trim());
  return tokens.filter(Boolean);
}

/**
 * Comparação timing-safe: hasheia os dois lados (SHA-256) antes do
 * timingSafeEqual, para não vazar o tamanho do token nem lançar exceção
 * com tamanhos diferentes.
 */
function tokenMatches(presented: string, expected: string): boolean {
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function matchesConfigured(req: NextRequest, envName: string): boolean {
  const expected = configuredToken(envName);
  if (!expected) return false;
  return presentedTokens(req).some((presented) => tokenMatches(presented, expected));
}

/**
 * Literal: o request apresentou um PANEL_ADMIN_TOKEN válido?
 * Retorna false quando a proteção está desligada (não há token configurado
 * para validar). Para decidir se a escrita pode passar, use
 * requireWriteAuth / hasValidPanelToken.
 */
export function panelTokenMatches(req: NextRequest): boolean {
  return matchesConfigured(req, "PANEL_ADMIN_TOKEN") || sessaoDoNavegador(req);
}

/** Quem entrou pela tela /entrar grava pelo cookie de sessão (sem token manual). */
function sessaoDoNavegador(req: NextRequest): boolean {
  const segredo = configuredToken("PANEL_ADMIN_TOKEN");
  const valor = req.cookies.get("painel_sessao")?.value;
  if (!segredo || !valor) return false;
  const [exp, sig] = valor.split(".");
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  const esperado = createHmac("sha256", segredo).update(`painel:${exp}`).digest("hex");
  return sig.length === esperado.length && timingSafeEqual(Buffer.from(sig), Buffer.from(esperado));
}

/** Literal: o request apresentou um MCP_TOKEN válido? (false se não setado) */
export function mcpTokenMatches(req: NextRequest): boolean {
  return matchesConfigured(req, "MCP_TOKEN");
}

/**
 * A escrita está autorizada pelo token do painel?
 * - Proteção desligada (sem PANEL_ADMIN_TOKEN): true — nada a validar,
 *   escrita aberta por design (não tranca cron/MCP).
 * - Proteção ligada: true somente com token válido nos headers.
 */
export function hasValidPanelToken(req: NextRequest): boolean {
  if (!writeProtectionEnabled()) return true;
  return panelTokenMatches(req);
}

function unauthorized(hint: string): NextResponse {
  return NextResponse.json({ error: "unauthorized", hint }, { status: 401 });
}

/**
 * Gate de escrita. Retorna null quando pode passar, ou a NextResponse 401
 * pronta para a rota devolver.
 *
 * Uso: `const denied = requireWriteAuth(request); if (denied) return denied;`
 */
export function requireWriteAuth(req: NextRequest): NextResponse | null {
  if (!writeProtectionEnabled()) return null;
  if (panelTokenMatches(req)) return null;
  return unauthorized(
    "Escrita protegida: envie o token do painel em 'Authorization: Bearer <PANEL_ADMIN_TOKEN>' ou nos headers 'x-panel-token' / 'x-admin-token'.",
  );
}

/**
 * Gate de escrita da fila do editor: aceita o PANEL_ADMIN_TOKEN ou, quando
 * setado, o MCP_TOKEN via Bearer (credencial do agente editor). Sem
 * PANEL_ADMIN_TOKEN, continua aberto, igual ao requireWriteAuth.
 */
export function requireWriteAuthOrMcpToken(req: NextRequest): NextResponse | null {
  if (!writeProtectionEnabled()) return null;
  if (panelTokenMatches(req) || mcpTokenMatches(req)) return null;
  return unauthorized(
    "Escrita protegida: envie 'Authorization: Bearer <PANEL_ADMIN_TOKEN>' (ou <MCP_TOKEN>, para o agente editor) ou os headers 'x-panel-token' / 'x-admin-token'.",
  );
}
