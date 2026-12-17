import { NextRequest, NextResponse } from "next/server";
import { SESSAO_COOKIE, SESSAO_DIAS, criarSessao, segredoSessao, senhaAcesso, senhaConfere } from "@/lib/sessao";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const segredo = segredoSessao();
  const esperada = senhaAcesso();
  if (!segredo || !esperada) return NextResponse.json({ ok: true, aberto: true });
  const body = (await req.json().catch(() => ({}))) as { senha?: unknown };
  const senha = typeof body.senha === "string" ? body.senha.trim() : "";
  if (!senha || !(await senhaConfere(senha, esperada))) {
    await new Promise((r) => setTimeout(r, 800)); // freia tentativa em massa
    return NextResponse.json({ ok: false, error: "Senha incorreta." }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSAO_COOKIE, await criarSessao(segredo), {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: SESSAO_DIAS * 86400,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSAO_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
