"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { MARCA } from "@/lib/marca";

/* ================= Contrato: GET /api/integrations/status ================= */

type Unknown = unknown;

interface IntegrationsStatus {
  openreply?: {
    baseUrl?: string;
    reachable?: boolean;
    health?: Unknown;
    management?: Unknown;
    hasApiToken?: boolean;
    note?: string;
    dashboardUrl?: string;
    campaignsUrl?: string;
  };
  uploadPost?: { configured?: boolean; state?: Unknown; note?: string; envNeeded?: Unknown };
  magnific?: { configured?: boolean; state?: Unknown; note?: string; envNeeded?: Unknown };
  elevenlabs?: {
    configured?: boolean;
    state?: Unknown;
    note?: string;
    envNeeded?: Unknown;
    voice?: { voiceName?: string; voiceId?: string; modelId?: string; speedRule?: string };
  };
  persistence?: { mode?: Unknown; durable?: boolean; note?: string; envNeeded?: Unknown };
  auth?: { writeProtectionEnabled?: boolean };
}

export const ADMIN_TOKEN_KEY = "painel-conteudo:admin-token";

/** Headers de escrita: token do painel salvo neste aparelho, se houver. */
export function adminTokenHeaders(): Record<string, string> {
  try {
    const token = window.localStorage.getItem(ADMIN_TOKEN_KEY)?.trim();
    if (!token) return {};
    return { Authorization: `Bearer ${token}`, "x-admin-token": token };
  } catch {
    return {};
  }
}

/* ================= Helpers de exibição honesta ================= */

function summarize(value: Unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "sim" : "não";
  if (typeof value === "number") return String(value);
  if (typeof value === "object") {
    const obj = value as Record<string, Unknown>;
    const parts: string[] = [];
    for (const key of ["status", "state", "ok", "healthy", "message", "detail", "mode", "version"]) {
      const v = obj[key];
      if (v !== undefined && v !== null && v !== "") {
        parts.push(`${key}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
      }
    }
    if (parts.length) return parts.join(" · ");
    try {
      const json = JSON.stringify(value);
      return json.length > 160 ? `${json.slice(0, 159)}…` : json;
    } catch {
      return "";
    }
  }
  return String(value);
}

function envList(value: Unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === "string"
          ? item
          : item && typeof item === "object"
            ? String((item as Record<string, Unknown>).name ?? (item as Record<string, Unknown>).key ?? "")
            : "",
      )
      .filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) return value.split(/[\s,]+/).filter(Boolean);
  return [];
}

function safeHttpUrl(url: string | undefined): string {
  if (!url) return "";
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? url.trim() : "";
  } catch {
    return "";
  }
}

type SealKind = "ok" | "wait" | "off";

function Seal({ kind, label }: { kind: SealKind; label: string }) {
  return (
    <span className={`status-pill ${kind}`} style={{ flexShrink: 0 }}>
      <span className="dot" aria-hidden="true" />
      {label}
    </span>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul style={{ margin: "8px 0 0", paddingLeft: 20 }}>
      {items.map((line) => (
        <li key={line} style={{ marginBottom: 6, overflowWrap: "anywhere" }}>
          {line}
        </li>
      ))}
    </ul>
  );
}

function EnvVars({ vars, fallback }: { vars: string[]; fallback: string }) {
  return (
    <p className="section-sub" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
      <strong>Variáveis no servidor:</strong>{" "}
      {vars.length ? vars.map((v) => <code key={v} style={{ marginRight: 8 }}>{v}</code>) : fallback}{" "}
      Elas moram no servidor (Vercel), nunca neste painel e nunca coladas no chat — o caminho é o
      cartão seguro / configuração do servidor com o Muse.
    </p>
  );
}

interface CardProps {
  id: string;
  name: string;
  seal: ReactNode;
  tagline: string;
  worksTitle: string;
  works: string[];
  missing?: string;
  steps: { title: string; detail: string }[];
  actions?: ReactNode;
  children?: ReactNode;
}

function ConnectionCard({ id, name, seal, tagline, worksTitle, works, missing, steps, actions, children }: CardProps) {
  const [open, setOpen] = useState(false);
  const stepsId = `como-conectar-${id}`;
  return (
    <section className="card" aria-label={name} style={{ minWidth: 0 }}>
      <div
        className="integration-head"
        style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between" }}
      >
        <h2 className="section-title" style={{ marginBottom: 0, minWidth: 0, overflowWrap: "anywhere" }}>
          {name}
        </h2>
        {seal}
      </div>

      <p className="section-sub" style={{ marginTop: 10, overflowWrap: "anywhere" }}>
        {tagline}
      </p>

      <h3 className="subsection-title spaced">{worksTitle}</h3>
      <Bullets items={works} />

      {missing && (
        <div className="note" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
          <strong>O que falta:</strong> {missing}
        </div>
      )}

      {children}

      <div className="row-actions" style={{ marginTop: 18 }}>
        <button
          type="button"
          className="btn"
          aria-expanded={open}
          aria-controls={stepsId}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Fechar passo a passo" : "Passo a passo pelo celular"}
        </button>
        {actions}
      </div>

      {open && (
        <ol className="step-list" id={stepsId} style={{ marginTop: 14 }}>
          {steps.map((step, index) => (
            <li key={step.title}>
              <span className="step-dot" aria-hidden="true">
                {index + 1}
              </span>
              <div className="step-body">
                <strong>{step.title}</strong>
                <p>{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/* ================= Central de conexões ================= */

export default function IntegrationsCards() {
  const [status, setStatus] = useState<IntegrationsStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);

  const [tokenDraft, setTokenDraft] = useState("");
  const [tokenSaved, setTokenSaved] = useState(false);
  const [tokenMsg, setTokenMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [voiceTest, setVoiceTest] = useState("");
  const [voiceTesting, setVoiceTesting] = useState(false);

  const verify = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/integrations/status", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as IntegrationsStatus;
      setStatus(data);
      setCheckedAt(new Date());
    } catch (err) {
      setStatus(null);
      setError(
        `Não consegui verificar agora (${err instanceof Error ? err.message : "erro de rede"}). ` +
          "Os selos abaixo ficam como “não verificado” — nada aqui finge conexão. Toque em “Verificar agora” para tentar de novo.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void verify();
    try {
      setTokenSaved(Boolean(window.localStorage.getItem(ADMIN_TOKEN_KEY)?.trim()));
    } catch {
      setTokenSaved(false);
    }
  }, [verify]);

  const saveToken = () => {
    const token = tokenDraft.trim();
    if (!token) return;
    try {
      window.localStorage.setItem(ADMIN_TOKEN_KEY, token);
      setTokenSaved(true);
      setTokenDraft("");
      setTokenMsg("Token salvo só neste aparelho. As escritas do painel (ex.: postar na Esteira) passam a enviá-lo ao servidor.");
    } catch {
      setTokenMsg("Este navegador bloqueou o armazenamento local — o token não foi salvo.");
    }
  };

  const removeToken = () => {
    try {
      window.localStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch {
      /* segue */
    }
    setTokenSaved(false);
    setTokenDraft("");
    setTokenMsg("Token removido deste aparelho.");
  };

  const mcpUrl =
    typeof window !== "undefined" ? `${window.location.origin}/api/mcp` : "/api/mcp";

  const copyMcp = async () => {
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 4000);
    } catch {
      setCopied(false);
    }
  };

  /* ---- estados derivados (só do que a API respondeu) ---- */
  const or = status?.openreply;
  const orDashboard = safeHttpUrl(or?.dashboardUrl) || safeHttpUrl(or?.baseUrl);
  const orCampaigns = safeHttpUrl(or?.campaignsUrl);
  const orSeal: { kind: SealKind; label: string } = !status
    ? { kind: "wait", label: loading ? "Verificando…" : "Não verificado" }
    : or?.reachable
      ? { kind: "ok", label: or.hasApiToken ? "Verificado · gestão interna liberada" : "Verificado · no ar" }
      : { kind: "off", label: "Instância não respondeu" };

  const up = status?.uploadPost;
  const upSeal: { kind: SealKind; label: string } = !status
    ? { kind: "wait", label: loading ? "Verificando…" : "Não verificado" }
    : up?.configured
      ? { kind: "ok", label: "Configurado no servidor" }
      : { kind: "off", label: "Não conectado" };

  const mg = status?.magnific;
  const mgSeal: { kind: SealKind; label: string } = !status
    ? { kind: "wait", label: loading ? "Verificando…" : "Não verificado" }
    : mg?.configured
      ? { kind: "ok", label: "Configurado no servidor" }
      : { kind: "off", label: "Não conectado" };

  const el = status?.elevenlabs;
  const elSeal: { kind: SealKind; label: string } = !status
    ? { kind: "wait", label: loading ? "Verificando…" : "Não verificado" }
    : el?.configured
      ? { kind: "ok", label: "Configurado no servidor" }
      : { kind: "off", label: "Não conectado" };

  const testVoice = async () => {
    setVoiceTesting(true);
    setVoiceTest("");
    try {
      const res = await fetch("/api/elevenlabs?action=probe", { cache: "no-store" });
      const data = (await res.json()) as {
        note?: string;
        voices?: { ok?: boolean; officialFound?: boolean; total?: number; error?: string };
        subscription?: {
          ok?: boolean;
          error?: string;
          subscription?: { charactersRemaining?: number | null; characterLimit?: number | null };
        };
      };
      if (res.status === 409) {
        setVoiceTest(data.note ?? "ElevenLabs ainda não conectado: falta a chave no servidor.");
      } else if (!res.ok) {
        setVoiceTest(`Teste respondeu HTTP ${res.status} — nada foi gerado nem cobrado.`);
      } else {
        const parts: string[] = [];
        parts.push(
          data.voices?.ok
            ? data.voices.officialFound
              ? `Voz oficial encontrada na conta (${data.voices.total ?? 0} vozes).`
              : "Chave responde, mas a voz oficial não apareceu nesta conta — confira se a chave é da conta dona do clone."
            : `Vozes: ${data.voices?.error ?? "não respondeu"}.`,
        );
        const sub = data.subscription?.subscription;
        parts.push(
          data.subscription?.ok
            ? `Caracteres restantes: ${sub?.charactersRemaining ?? "—"} de ${sub?.characterLimit ?? "—"}.`
            : `Assinatura: ${data.subscription?.error ?? "não respondeu"}.`,
        );
        setVoiceTest(parts.join(" "));
      }
    } catch {
      setVoiceTest("Não consegui testar agora (rede). Nada foi gerado nem cobrado.");
    } finally {
      setVoiceTesting(false);
    }
  };

  const pe = status?.persistence;
  const peSeal: { kind: SealKind; label: string } = !status
    ? { kind: "wait", label: loading ? "Verificando…" : "Não verificado" }
    : pe?.durable
      ? { kind: "ok", label: "Durável" }
      : { kind: "wait", label: "Ainda não durável" };

  const writeProtection = status?.auth?.writeProtectionEnabled;
  const mcpSeal: { kind: SealKind; label: string } = !status
    ? { kind: "wait", label: loading ? "Verificando…" : "Não verificado" }
    : writeProtection
      ? { kind: "ok", label: "MCP no ar · escrita protegida" }
      : { kind: "wait", label: "MCP no ar · escrita sem senha" };

  const noteLine = (note?: string, extra?: Unknown) => {
    const parts = [note?.trim(), summarize(extra)].filter(Boolean);
    return parts.length ? parts.join(" — ") : "";
  };

  return (
    <>
      <div className="function-note">
        <div style={{ minWidth: 0 }}>
          <p>
            <strong>Central de conexões:</strong> o estado de cada card vem da verificação real do
            servidor (<code>/api/integrations/status</code>), não de texto fixo.{" "}
            {checkedAt
              ? `Última verificação às ${checkedAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}.`
              : loading
                ? "Verificando agora…"
                : ""}
          </p>
          {error && (
            <p className="hint" role="alert" style={{ overflowWrap: "anywhere" }}>
              {error}
            </p>
          )}
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button type="button" className="btn btn-primary" onClick={() => void verify()} disabled={loading}>
              {loading ? "Verificando…" : "Verificar agora"}
            </button>
          </div>
        </div>
      </div>

      {/* ---------- 1. OpenReply ---------- */}
      <ConnectionCard
        id="openreply"
        name="OpenReply · comentário → DM"
        seal={<Seal {...orSeal} />}
        tagline="Sua instância já está conectada e funcionando com o seu app Meta próprio — é ela que manda a DM quando alguém comenta a palavra-chave. Aqui não se cria conexão nova nem se troca o caminho: é a mesma instância, gerenciada de dentro do painel."
        worksTitle="O que já funciona"
        works={[
          or?.reachable
            ? `Instância respondendo${summarize(or.health) ? ` (health: ${summarize(or.health)})` : ""}${or.baseUrl ? ` em ${or.baseUrl}` : ""}.`
            : "A automação comentário → DM roda na sua instância com app Meta próprio (o painel só não confirmou o health nesta verificação).",
          "Campanhas por palavra-chave (ex.: CURSOR, F1) nascem do conteúdo aprovado e disparam a DM do kit.",
          or?.hasApiToken
            ? "Chave de leitura presente no servidor: campanhas/mensagens/links da instância são espelhados aqui. A API não escreve — campanha nova entra por importação pausada."
            : "Dashboard e campanhas da instância abertos pelos botões abaixo, direto no celular.",
        ]}
        missing={
          status && or?.hasApiToken
            ? undefined
            : "para gerenciar campanhas/comentários/logs de dentro do painel, falta o acesso de gestão da sua instância: login pelo cartão seguro ou o token de API dela guardado no servidor. Sem isso, a automação continua rodando lá — só a gestão fica no dashboard dela."
        }
        steps={[
          {
            title: "Abrir o dashboard da sua instância",
            detail: `Pelo botão abaixo, no celular. Confira se a conta ${MARCA.handle} aparece conectada — ela já está, pelo seu app Meta. Não crie conexão nova.`,
          },
          {
            title: "Conferir as campanhas",
            detail: "Em “Abrir campanhas”, veja as palavras-chave ativas e os logs de DM. É a mesma gestão que vai aparecer dentro do painel.",
          },
          {
            title: "Gerar chave de leitura de 90 dias (API & MCP)",
            detail:
              "Na instância, API & MCP → New key, nome “Painel Conteúdo”, 90 dias. A chave aparece uma vez: ela vai direto pro cofre/env do servidor pelo caminho seguro — nunca cola aqui no painel nem no chat.",
          },
          {
            title: "Verificar de novo aqui",
            detail: "Depois de liberar, toque em “Verificar agora”: o selo passa a “gestão interna liberada” quando o servidor enxergar o token.",
          },
        ]}
        actions={
          <>
            {orDashboard && (
              <a className="btn" href={orDashboard} target="_blank" rel="noopener noreferrer">
                Abrir dashboard
              </a>
            )}
            {orCampaigns && (
              <a className="btn" href={orCampaigns} target="_blank" rel="noopener noreferrer">
                Abrir campanhas
              </a>
            )}
          </>
        }
      >
        {(noteLine(or?.note, or?.management) || or?.baseUrl) && (
          <p className="section-sub" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
            {or?.baseUrl && (
              <>
                <strong>Instância:</strong> <code>{or.baseUrl}</code>{" "}
              </>
            )}
            {noteLine(or?.note, or?.management)}
          </p>
        )}
      </ConnectionCard>

      {/* ---------- 2. Upload-Post ---------- */}
      <ConnectionCard
        id="upload-post"
        name="Upload-Post · postar nos 3 canais"
        seal={<Seal {...upSeal} />}
        tagline="Publica e agenda o vídeo pronto no Instagram, TikTok e YouTube de uma vez — é ele que alimenta o verde/vermelho/amarelo dos canais na Esteira."
        worksTitle={up?.configured ? "O que já funciona" : "O que destrava quando conectar"}
        works={
          up?.configured
            ? [
                "Chave presente no servidor: na Esteira, pacote aprovado com vídeo ganha “Postar agora nos canais” e “Agendar”.",
                "Confirmação real por canal (postado com link, agendado/processando ou erro) pelo botão “Atualizar confirmação”.",
                "A marcação manual continua disponível como reserva, inclusive para template.",
              ]
            : [
                "Postar ou agendar direto da Esteira, com data, hora e legenda por canal.",
                "Confirmação automática por plataforma — o verde/vermelho de cada canal sem marcar na mão.",
                "Enquanto não conecta, a Esteira segue com a marcação manual (selo “manual”), sem fingir confirmação.",
              ]
        }
        missing={
          status && !up?.configured
            ? "sua conta no Upload-Post com as redes conectadas e a chave de API guardada no servidor do painel. Preço real: Free US$ 0 até 10 uploads/mês, mas sem TikTok; Basic US$ 24/mês (US$ 16/mês no anual), ilimitado e com TikTok — o Basic basta."
            : undefined
        }
        steps={[
          {
            title: "Criar a conta no Upload-Post",
            detail: "Em upload-post.com, pelo celular. Começa no Free para testar; para o TikTok entrar, assina o Basic. O Instagram precisa ser Business ou Creator.",
          },
          {
            title: "Conectar suas redes no dashboard deles",
            detail: "Instagram, TikTok e YouTube uma vez só, pelo login oficial de cada rede (OAuth) dentro do site deles. Nada de senha aqui no painel. A conexão expira em ~60 dias — reconectar lá é rapidinho.",
          },
          {
            title: "Gerar a chave de API lá dentro",
            detail: "No dashboard deles você gera a chave que o servidor do painel vai usar para publicar por você.",
          },
          {
            title: "Me avisar que gerou — sem colar a chave no chat",
            detail: "Não cola a chave aqui nem em chat aberto. Me avisa que ela existe que eu te passo o caminho seguro para ela ir direto para a variável de ambiente no servidor.",
          },
          {
            title: "Verificar de novo aqui",
            detail: "Toque em “Verificar agora”: com a chave no servidor, o selo vira “Configurado” e os botões de postar da Esteira passam a funcionar de verdade.",
          },
        ]}
        actions={
          <a className="btn" href="https://www.upload-post.com" target="_blank" rel="noopener noreferrer">
            Abrir upload-post.com
          </a>
        }
      >
        {noteLine(up?.note, up?.state) && (
          <p className="section-sub" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
            {noteLine(up?.note, up?.state)}
          </p>
        )}
        <EnvVars
          vars={envList(up?.envNeeded)}
          fallback="a chave de API do Upload-Post (o nome exato aparece aqui quando a verificação responder)."
        />
      </ConnectionCard>

      {/* ---------- 3. Magnific ---------- */}
      <ConnectionCard
        id="magnific"
        name="Magnific AI · visual do Método 02"
        seal={<Seal {...mgSeal} />}
        tagline="O motor visual do seu Método 02 Notícias: gera e melhora as imagens e vídeos que entram nos Reels e no B-roll da Biblioteca."
        worksTitle={mg?.configured ? "O que já funciona" : "O que destrava quando conectar"}
        works={
          mg?.configured
            ? [
                "Chave presente no servidor: a geração (imagem, upscale e vídeo) pode ser chamada pelo fluxo do painel.",
                "Tudo consome os créditos da sua conta Magnific, sem carteira separada.",
              ]
            : [
                "Imagem por texto (Mystic) e upscale direto do fluxo de edição.",
                "Vídeo por texto ou a partir de imagem (Kling, Seedance) para o B-roll da Biblioteca.",
                "Áudio gerado pela mesma conta, sem abrir outra ferramenta.",
              ]
        }
        missing={
          status && !mg?.configured
            ? "plano pago no Magnific (a API é só para plano pago: Premium US$ 20/mês já destrava; Plus US$ 45/mês, Pro US$ 110/mês) e a chave de API guardada no servidor do painel."
            : undefined
        }
        steps={[
          {
            title: "Assinar um plano pago no Magnific",
            detail: "Em magnific.com, pelo celular. Sem plano pago não tem API — o Premium já destrava.",
          },
          {
            title: "Gerar a chave nas configurações da organização",
            detail: "Settings da organização → API Keys. A chave e o segredo de webhook aparecem uma única vez — se perder, gera outra.",
          },
          {
            title: "Me avisar que gerou — sem colar a chave no chat",
            detail: "Não cola a chave aqui nem em chat aberto. Me avisa que ela existe que eu te passo o caminho seguro para ela ir direto para a variável de ambiente no servidor.",
          },
          {
            title: "Verificar de novo aqui",
            detail: "Toque em “Verificar agora”: com a chave no servidor, o selo vira “Configurado”. A geração é assíncrona: o painel pede, espera ficar pronto e mostra o resultado.",
          },
        ]}
        actions={
          <a className="btn" href="https://www.magnific.com" target="_blank" rel="noopener noreferrer">
            Abrir magnific.com
          </a>
        }
      >
        {noteLine(mg?.note, mg?.state) && (
          <p className="section-sub" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
            {noteLine(mg?.note, mg?.state)}
          </p>
        )}
        <EnvVars
          vars={envList(mg?.envNeeded)}
          fallback="a chave de API do Magnific (e o segredo de webhook, se o servidor pedir) — os nomes exatos aparecem aqui quando a verificação responder."
        />
      </ConnectionCard>


      {/* ---------- ElevenLabs ---------- */}
      <ConnectionCard
        id="elevenlabs"
        name="ElevenLabs · sua voz profissional"
        seal={<Seal {...elSeal} />}
        tagline={`É daqui que a plataforma puxa a sua voz: ${el?.voice?.voiceName ?? MARCA.vozNome} (${el?.voice?.voiceId ?? MARCA.vozId}), modelo ${el?.voice?.modelId ?? "eleven_v4"}, velocidade natural — nunca acelerar. Método 01 e 02 automáticos e o editor livre já nascem com ela.`}
        worksTitle={el?.configured ? "O que já funciona" : "O que destrava quando conectar"}
        works={
          el?.configured
            ? [
                "Chave presente no servidor: narração na voz oficial com o tempo de cada palavra, para a legenda sincronizada dos métodos.",
                "Efeitos sonoros dos métodos (whoosh, impact, pop, ding, stamp, riser, type, reveal) gerados pela mesma conta.",
                "Botão “Testar voz oficial” confere se o clone está na conta e quantos caracteres restam — sem gerar áudio nem gastar cota.",
              ]
            : [
                "Narração automática na sua voz profissional, com timestamps palavra por palavra para legenda e cenas.",
                "SFX dos métodos gerados na mesma conta, sem abrir outra ferramenta.",
                "Enquanto a chave não entra, o briefing já registra voz, modelo e o pós de grave/loudnorm — só a geração espera.",
              ]
        }
        missing={
          status && !el?.configured
            ? "a chave de API da sua conta ElevenLabs (a dona do clone de voz) guardada no servidor do painel. A voz e o modelo já estão definidos; falta só a chave."
            : undefined
        }
        steps={[
          {
            title: "Entrar na ElevenLabs pelo celular",
            detail: "Em elevenlabs.io, com a mesma conta onde está o clone oficial da marca.",
          },
          {
            title: "Criar a chave de API",
            detail: "Configurações da conta → API keys → criar chave, com um nome tipo “Painel Conteúdo”.",
          },
          {
            title: "Me avisar que gerou — sem colar a chave no chat",
            detail: "Não cola a chave aqui nem em chat aberto. Me avisa que ela existe que eu te passo o caminho seguro para ela ir direto para a variável de ambiente no servidor.",
          },
          {
            title: "Testar aqui",
            detail: "Toque em “Testar voz oficial”: ele confirma o clone na conta e os caracteres restantes, sem gerar áudio. Depois, “Verificar agora” vira o selo para configurado.",
          },
        ]}
        actions={
          <>
            <button type="button" className="btn" onClick={() => void testVoice()} disabled={voiceTesting}>
              {voiceTesting ? "Testando…" : "Testar voz oficial"}
            </button>
            <a className="btn" href="https://elevenlabs.io" target="_blank" rel="noopener noreferrer">
              Abrir elevenlabs.io
            </a>
          </>
        }
      >
        {noteLine(el?.note, el?.state) && (
          <p className="section-sub" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
            {noteLine(el?.note, el?.state)}
          </p>
        )}
        {voiceTest && (
          <p className="note" role="status" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
            {voiceTest}
          </p>
        )}
        <EnvVars
          vars={envList(el?.envNeeded)}
          fallback="a chave de API da ElevenLabs (o nome exato aparece aqui quando a verificação responder)."
        />
      </ConnectionCard>

      {/* ---------- 4. Persistência / Banco ---------- */}
      <ConnectionCard
        id="persistencia"
        name="Persistência · banco do painel"
        seal={<Seal {...peSeal} />}
        tagline="Onde o painel guarda conteúdos, aprovações, esteira e campanhas. Durável = sobrevive a redeploy e aparece igual em qualquer aparelho; sem isso, parte do estado vive só neste navegador."
        worksTitle={pe?.durable ? "O que já funciona" : "Como está hoje"}
        works={
          pe?.durable
            ? [
                `Modo atual: ${summarize(pe.mode) || "banco durável"}. Aprovações e estados não se perdem entre aparelhos nem em redeploy.`,
                "O cron diário, o MCP e a Esteira enxergam o mesmo estado.",
              ]
            : [
                `Modo atual: ${summarize(pe?.mode) || "não verificado"}. O que você marca na Esteira/Editor fica salvo neste aparelho (localStorage).`,
                "Nada some do seu celular, mas trocar de aparelho ou limpar o navegador perde esse estado local.",
              ]
        }
        missing={
          status && !pe?.durable
            ? "um banco durável ligado ao servidor do painel (a credencial entra como variável de ambiente no servidor, pelo caminho seguro). Eu preparo a migração; de você só preciso a aprovação e, se o provedor pedir, o login pelo cartão seguro."
            : undefined
        }
        steps={[
          {
            title: "Aprovar a criação do banco",
            detail: "Me diz “pode criar” que eu preparo tudo do lado do servidor, sem terminal para você.",
          },
          {
            title: "Login só se o provedor pedir",
            detail: "Se precisar entrar numa conta, é pelo cartão seguro no celular — nunca senha colada no chat.",
          },
          {
            title: "Migração e conferência",
            detail: "Eu migro o estado atual, redeployo e você toca em “Verificar agora”: o selo tem que virar “Durável”.",
          },
        ]}
      >
        {pe?.note && (
          <p className="section-sub" style={{ marginTop: 14, overflowWrap: "anywhere" }}>
            {pe.note}
          </p>
        )}
        <EnvVars
          vars={envList(pe?.envNeeded)}
          fallback="a credencial do banco (o nome exato aparece aqui quando a verificação responder)."
        />
      </ConnectionCard>

      {/* ---------- 5. MCP + segurança ---------- */}
      <ConnectionCard
        id="mcp-seguranca"
        name="MCP do painel + senha de escrita"
        seal={<Seal {...mcpSeal} />}
        tagline="O MCP é como a sua outra IA puxa os conteúdos aprovados (roteiro, legenda, palavra-chave e DM) e devolve o pacote editado. A senha de escrita protege as ações que mudam estado — postar, aprovar, salvar — para ninguém além de você disparar isso."
        worksTitle="O que já funciona"
        works={[
          `Endpoint no ar: POST ${mcpUrl} (GET lista as ferramentas disponíveis).`,
          writeProtection
            ? "Proteção de escrita ligada no servidor: as escritas exigem o token do painel salvo abaixo, neste aparelho."
            : status
              ? "Proteção de escrita ainda desligada no servidor: as escritas não exigem senha por enquanto. O campo abaixo já deixa o token pronto para quando ligar."
              : "A verificação não respondeu, então não dá para afirmar se a proteção de escrita está ligada — toque em “Verificar agora”.",
          tokenSaved
            ? "Token do painel salvo neste aparelho: as escritas daqui já o enviam ao servidor."
            : "Nenhum token salvo neste aparelho ainda.",
        ]}
        missing={
          status && !writeProtection
            ? "ligar a proteção de escrita no servidor (eu configuro a variável de ambiente pelo caminho seguro e te entrego o token para colar só no campo abaixo, neste aparelho)."
            : status && writeProtection && !tokenSaved
              ? "colar o token do painel no campo abaixo, neste aparelho — sem ele o servidor recusa as escritas daqui."
              : undefined
        }
        steps={[
          {
            title: "Copiar a URL do MCP",
            detail: "Pelo botão abaixo e colar na configuração da sua outra IA. É só a URL — nenhum segredo vai junto.",
          },
          {
            title: "Token do painel neste aparelho",
            detail:
              "Quando a proteção estiver ligada, cole o token no campo abaixo e toque em “Salvar token neste aparelho”. Ele fica só no navegador deste celular e é enviado nas escritas (ex.: postar na Esteira). Não é a chave do Upload-Post, do Magnific, da ElevenLabs nem do OpenReply — essas nunca entram aqui.",
          },
          {
            title: "Trocou de celular ou vazou?",
            detail: "Remove o token aqui, me avisa e eu giro um novo no servidor. O antigo para de valer na hora.",
          },
        ]}
        actions={
          <button type="button" className="btn" onClick={() => void copyMcp()}>
            {copied ? "URL do MCP copiada" : "Copiar URL do MCP"}
          </button>
        }
      >
        <div className="field-grid" style={{ marginTop: 16 }}>
          <label className="wide">
            Token do painel (senha de escrita) — só neste aparelho
            <input
              type="password"
              autoComplete="off"
              placeholder={tokenSaved ? "Token já salvo — cole outro para substituir" : "Cole o token do painel"}
              value={tokenDraft}
              onChange={(e) => setTokenDraft(e.target.value)}
            />
          </label>
          <div className="wide row-actions">
            <button type="button" className="btn btn-primary" disabled={!tokenDraft.trim()} onClick={saveToken}>
              Salvar token neste aparelho
            </button>
            {tokenSaved && (
              <button type="button" className="btn" onClick={removeToken}>
                Remover token deste aparelho
              </button>
            )}
            <span className={`status-pill ${tokenSaved ? "ok" : "off"}`}>
              <span className="dot" aria-hidden="true" />
              {tokenSaved ? "Token salvo neste aparelho" : "Sem token neste aparelho"}
            </span>
          </div>
        </div>
        {tokenMsg && (
          <p className="hint" role="status" style={{ overflowWrap: "anywhere" }}>
            {tokenMsg}
          </p>
        )}
        <p className="hint" style={{ overflowWrap: "anywhere" }}>
          O token fica no armazenamento local deste navegador (chave{" "}
          <code>painel-conteudo:admin-token</code>) e só é enviado ao servidor do próprio painel
          nas ações de escrita. Nunca cole aqui chave de serviço externo, e nunca mande o token no
          chat.
        </p>
      </ConnectionCard>

      <section className="card" aria-label="Como as chaves são guardadas">
        <h2 className="section-title">Como as chaves são guardadas</h2>
        <Bullets
          items={[
            "Chave de serviço (Upload-Post, Magnific, ElevenLabs, OpenReply, banco) mora como variável de ambiente no servidor (Vercel), fora do código e fora do navegador.",
            "Quem chama esses serviços é o servidor do painel, não o seu celular — por isso não existe campo para colar essas chaves nesta página.",
            "Aqui você só vê estado (verificado, configurado, não conectado) e resultado. A chave em si nunca aparece.",
            "O único segredo que mora neste aparelho é o token do painel, e ele só serve para autorizar as suas escritas.",
            "Se algo vazar, revoga e gera outro no serviço — e me avisa para girar no servidor.",
          ]}
        />
      </section>
    </>
  );
}
