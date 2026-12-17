/**
 * Sessão de acesso ao painel (senha na tela /entrar).
 * Cookie `painel_sessao` = "<expira_em_ms>.<hmac-sha256 hex>", assinado com PANEL_ADMIN_TOKEN.
 * Web Crypto: roda igual no middleware (edge) e nas rotas (node).
 */
export const SESSAO_COOKIE = "painel_sessao";
export const SESSAO_DIAS = 30;

export function segredoSessao(): string | null {
  return process.env.PANEL_ADMIN_TOKEN?.trim() || null;
}

/** Senha da tela de entrada: PANEL_ACCESS_PASSWORD, ou o próprio PANEL_ADMIN_TOKEN. */
export function senhaAcesso(): string | null {
  return process.env.PANEL_ACCESS_PASSWORD?.trim() || segredoSessao();
}

async function hmac(segredo: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function criarSessao(segredo: string): Promise<string> {
  const exp = String(Date.now() + SESSAO_DIAS * 86400_000);
  return `${exp}.${await hmac(segredo, `painel:${exp}`)}`;
}

export async function sessaoValida(valor: string | undefined, segredo: string | null): Promise<boolean> {
  if (!valor || !segredo) return false;
  const [exp, sig] = valor.split(".");
  if (!exp || !sig || !(Number(exp) > Date.now())) return false;
  return iguais(sig, await hmac(segredo, `painel:${exp}`));
}

export async function senhaConfere(digitada: string, esperada: string): Promise<boolean> {
  // compara os hashes (tempo constante, sem vazar o tamanho)
  return iguais(await hmac("senha", digitada), await hmac("senha", esperada));
}
