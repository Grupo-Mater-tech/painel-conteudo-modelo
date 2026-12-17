"use client";
import { FormEvent, useState } from "react";

export default function Entrar() {
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro("");
    const r = await fetch("/api/auth/entrar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ senha }),
    }).catch(() => null);
    if (r?.ok) {
      const volta = new URLSearchParams(window.location.search).get("volta") || "/";
      window.location.replace(volta.startsWith("/") && !volta.startsWith("//") ? volta : "/");
      return;
    }
    setEnviando(false);
    setErro(r?.status === 401 ? "Senha incorreta." : "Não consegui falar com o servidor. Tente de novo.");
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#0b0d12", color: "#e8eaf0", fontFamily: "system-ui, sans-serif", padding: 24 }}>
      <form onSubmit={entrar} style={{ width: "100%", maxWidth: 360, display: "grid", gap: 14, background: "#141821", border: "1px solid #232a38", borderRadius: 16, padding: 28 }}>
        <h1 style={{ margin: 0, fontSize: 22 }}>Painel de conteúdo</h1>
        <p style={{ margin: 0, color: "#9aa3b5", fontSize: 14 }}>Acesso restrito. Digite a senha do painel.</p>
        <label htmlFor="senha" style={{ fontSize: 13, color: "#9aa3b5" }}>Senha</label>
        <input id="senha" type="password" autoComplete="current-password" autoFocus required value={senha} onChange={(e) => setSenha(e.target.value)}
          style={{ padding: "12px 14px", borderRadius: 10, border: "1px solid #2c3446", background: "#0b0d12", color: "inherit", fontSize: 16 }} />
        {erro && <p role="alert" style={{ margin: 0, color: "#ff7a7a", fontSize: 14 }}>{erro}</p>}
        <button type="submit" disabled={enviando}
          style={{ padding: "12px 14px", borderRadius: 10, border: 0, background: "#3b82f6", color: "#fff", fontSize: 16, fontWeight: 600, cursor: "pointer", opacity: enviando ? 0.6 : 1 }}>
          {enviando ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}
