import { NextRequest, NextResponse } from "next/server";
import { SESSAO_COOKIE, segredoSessao, sessaoValida } from "@/lib/sessao";

/**
 * Senha de acesso às telas do painel. Só vale quando PANEL_ADMIN_TOKEN está
 * configurado. As rotas /api ficam de fora (agentes, mídia pública para postar,
 * webhooks) — a escrita nelas já exige o token ou esta mesma sessão.
 */
export async function middleware(req: NextRequest) {
  const segredo = segredoSessao();
  if (!segredo) return NextResponse.next();
  if (await sessaoValida(req.cookies.get(SESSAO_COOKIE)?.value, segredo)) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/entrar";
  url.search = `?volta=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/|_next/|entrar|favicon|.*\\.[a-zA-Z0-9]+$).*)"],
};
