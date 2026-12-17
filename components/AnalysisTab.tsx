"use client";

import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import insightsJson from "@/data/insights.json";
import { CATEGORIES, engagement, formatNumber } from "@/lib/types";
import type { CategoryId, ContentItem } from "@/lib/types";
import { CategoryBadge } from "@/components/Badges";

interface ShareRow {
  label: string;
  value: number;
  share: number | null;
}
interface Metric {
  id: string;
  label: string;
  value: number | null;
  previous: number | null;
  change: string | null;
}
interface Insights {
  collectedAt: string;
  period: { label: string; since: string; until: string };
  profile: {
    username: string;
    name: string;
    bio: string;
    followers: number;
    following: number;
    posts: number;
    accountType: string;
    link: string;
    positioning: string;
  };
  account: { metrics: Metric[]; viewsByType: ShareRow[]; viewsByAudience: ShareRow[] };
  audience: {
    age: ShareRow[];
    gender: ShareRow[];
    cities: ShareRow[];
    countries: ShareRow[];
    languages: ShareRow[];
    note: string;
  };
  activeTimes: {
    blocks: { block: string; weekday: number; weekend: number }[];
    topSlots: { day: string; block: string; value: number }[];
    note: string;
  };
  posts: unknown[];
}

const insights = insightsJson as Insights;

function fmtDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function pct(n: number | null): string {
  if (n === null) return "—";
  return `${n.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

function fmtSigned(n: number | null): string {
  if (n === null) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${formatNumber(n)}`.replace("-", "−");
}

/* invert: para métricas em que subir é ruim (ex.: deixaram de seguir) */
function ChangeChip({ change, invert }: { change: string | null; invert?: boolean }) {
  if (!change || change === "0%") return <span className="change-chip flat">— vs. período anterior</span>;
  const up = change.startsWith("+");
  const good = invert ? !up : up;
  return (
    <span className={`change-chip ${good ? "up" : "down"}`}>
      {up ? "▲" : "▼"} {change.replace(".", ",").replace("-", "−")} vs. período anterior
    </span>
  );
}

function ShareBars({ rows, color }: { rows: ShareRow[]; color?: string }) {
  const max = Math.max(...rows.map((r) => r.share ?? 0), 1);
  return (
    <div className="bar-list">
      {rows.map((r) => (
        <div className="bar-row" key={r.label} title={`${r.label}: ${formatNumber(r.value)} (${pct(r.share)})`}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track" aria-hidden="true">
            <i style={{ width: `${((r.share ?? 0) / max) * 100}%`, background: color }} />
          </span>
          <strong className="bar-value bar-value-wide">{pct(r.share)}</strong>
        </div>
      ))}
    </div>
  );
}

/* Donut SVG reutilizável. Usa o share real quando existe; senão calcula do value.
   remainderLabel adiciona a fatia do restante até 100% (ex.: idiomas fora do top 3). */
function Donut({
  rows,
  colors,
  remainderLabel,
  ariaLabel,
}: {
  rows: ShareRow[];
  colors: string[];
  remainderLabel?: string;
  ariaLabel: string;
}) {
  const totalValue = rows.reduce((s, r) => s + r.value, 0);
  const slices = rows.map((r, i) => ({
    label: r.label,
    value: r.value,
    share: r.share ?? (totalValue > 0 ? (r.value / totalValue) * 100 : 0),
    color: colors[i % colors.length],
  }));
  const covered = slices.reduce((s, x) => s + x.share, 0);
  if (remainderLabel && covered < 99.5) {
    slices.push({ label: remainderLabel, value: 0, share: 100 - covered, color: "#D8C9B4" });
  }
  const top = slices.reduce((a, b) => (b.share > a.share ? b : a), slices[0]);

  const R = 64;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const arcs = slices.map((s) => {
    const len = (s.share / 100) * C;
    const arc = { ...s, dash: Math.max(len - 2, 0), offset: -acc };
    acc += len;
    return arc;
  });

  return (
    <div className="donut-wrap">
      <div
        role="img"
        aria-label={`${ariaLabel}: ${slices.map((s) => `${s.label} ${pct(s.share)}`).join(", ")}`}
        style={{ position: "relative", width: 168, height: 168, flex: "0 0 auto", marginInline: "auto" }}
      >
        <svg width="168" height="168" viewBox="0 0 168 168" aria-hidden="true">
          <circle cx="84" cy="84" r={R} fill="none" strokeWidth="30" style={{ stroke: "var(--surface-warm)" }} />
          <g transform="rotate(-90 84 84)">
            {arcs.map((a) => (
              <circle
                key={a.label}
                cx="84"
                cy="84"
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth="30"
                strokeDasharray={`${a.dash} ${C - a.dash}`}
                strokeDashoffset={a.offset}
              />
            ))}
          </g>
        </svg>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: 0,
            display: "grid",
            placeContent: "center",
            textAlign: "center",
            pointerEvents: "none",
            padding: "0 34px",
          }}
        >
          <strong style={{ fontSize: 27, fontWeight: 880, lineHeight: 1.05, letterSpacing: "-0.04em" }}>
            {pct(top.share)}
          </strong>
          <span style={{ color: "var(--muted)", fontSize: 12, fontWeight: 700, lineHeight: 1.25 }}>{top.label}</span>
        </div>
      </div>
      <div className="donut-legend">
        {slices.map((s) => (
          <div className="li" key={s.label}>
            <span className="sw" style={{ background: s.color }} aria-hidden="true" />
            <span style={{ minWidth: 0 }}>
              {s.label}
              {s.value > 0 && (
                <span style={{ color: "var(--faint)", fontSize: 12.5 }}> · {formatNumber(s.value)}</span>
              )}
            </span>
            <strong>{pct(s.share)}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

const HASHTAG_SETS: { title: string; category: CategoryId | 0; tags: string }[] = [
  {
    title: "Posicionamento — IA & Cybersecurity",
    category: 0,
    tags: "#inteligenciaartificial #cybersecurity #segurancadigital #pentest #segurancadainformacao #hackingetico #ia #tecnologia #dicasdeia #inovacao",
  },
  {
    title: "Cat 1 · Tecnologia",
    category: 1,
    tags: "#inteligenciaartificial #ia #tecnologia #inovacao #futuro #chatgpt #openai #google #robos #novidades #tech #curiosidades",
  },
  {
    title: "Cat 2 · Repositórios e ferramentas",
    category: 2,
    tags: "#opensource #github #codigoaberto #programacao #desenvolvedor #ferramentas #automacao #produtividade #dev #tecnologia #ia",
  },
  {
    title: "Cat 3 · Prompts e tutoriais",
    category: 3,
    tags: "#prompts #chatgpt #promptengineering #dicasdeia #inteligenciaartificial #produtividade #tutorial #ia #ferramentasdeia #aprendaia",
  },
];

function HashtagSet({ title, category, tags }: (typeof HASHTAG_SETS)[number]) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tags);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = tags;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="hashtag-set">
      <div className="hashtag-head">
        <strong>{title}</strong>
        {category !== 0 && <CategoryBadge category={category} />}
      </div>
      <p className="hashtag-text">{tags}</p>
      <button className="btn copy-btn" type="button" onClick={copy}>
        {copied ? "Copiado ✓" : "Copiar hashtags"}
      </button>
    </div>
  );
}

/* Só os últimos 30 dias têm dado real coletado. Os outros períodos ficam
   marcados como "coleta em breve" — sem simular número nenhum. */
const PERIODS = [
  { id: "30d", label: "Últimos 30 dias", available: true },
  { id: "7d", label: "7 dias", available: false },
  { id: "90d", label: "90 dias", available: false },
  { id: "mes", label: "Este mês", available: false },
];

const KPI_METRIC_IDS = ["follows", "unfollows", "net_followers", "views", "viewers", "total_interactions"];

export default function AnalysisTab({ contents }: { contents: ContentItem[] }) {
  const { profile, account, audience, activeTimes } = insights;
  const [periodNotice, setPeriodNotice] = useState<string | null>(null);

  const byId = (id: string): Metric =>
    account.metrics.find((m) => m.id === id) ?? { id, label: id, value: null, previous: null, change: null };

  const follows = byId("follows");
  const unfollows = byId("unfollows");
  const netFollowers = byId("net_followers");
  const views = byId("views");
  const viewers = byId("viewers");
  const interactions = byId("total_interactions");
  const restMetrics = account.metrics.filter((m) => !KPI_METRIC_IDS.includes(m.id));

  const nonFollowers = account.viewsByAudience.find((r) => r.label === "Não seguidores");

  const keywords = useMemo(
    () =>
      contents
        .filter((c) => c.ctaKeyword)
        .sort((a, b) => (b.refComments ?? 0) - (a.refComments ?? 0)),
    [contents],
  );

  const catTotals = useMemo(() => {
    return ([1, 2, 3] as CategoryId[]).map((cat) => {
      const sub = contents.filter((c) => c.category === cat);
      const likes = sub.reduce((s, c) => s + (c.refLikes ?? 0), 0);
      const comments = sub.reduce((s, c) => s + (c.refComments ?? 0), 0);
      return { cat, count: sub.length, likes, comments, total: likes + comments };
    });
  }, [contents]);

  const topRefs = useMemo(
    () => [...contents].sort((a, b) => engagement(b) - engagement(a)).slice(0, 8),
    [contents],
  );
  const maxRef = Math.max(...topRefs.map(engagement), 1);
  const maxCatTotal = Math.max(...catTotals.map((c) => c.total), 1);

  const maxActive = Math.max(...activeTimes.blocks.flatMap((b) => [b.weekday, b.weekend]), 1);
  const peakSlot = activeTimes.topSlots.reduce(
    (a, b) => (b.value > a.value ? b : a),
    activeTimes.topSlots[0],
  );
  const weekendPeak = activeTimes.blocks.reduce(
    (a, b) => (b.weekend > a.weekend ? b : a),
    activeTimes.blocks[0],
  );

  const periodRange = `${fmtDate(insights.period.since)} a ${fmtDate(insights.period.until)}`;
  const collected = fmtDate(insights.collectedAt);

  const kpis: { label: string; value: string; foot: ReactNode }[] = [
    {
      label: "Seguidores atuais",
      value: formatNumber(profile.followers),
      foot: <span className="change-chip flat">foto da coleta de {collected}</span>,
    },
    {
      label: "Novos seguidores no período",
      value: fmtSigned(follows.value),
      foot: <ChangeChip change={follows.change} />,
    },
    {
      label: "Perda — deixaram de seguir",
      value: fmtSigned(unfollows.value === null ? null : -unfollows.value),
      foot: <ChangeChip change={unfollows.change} invert />,
    },
    {
      label: "Saldo de seguidores no período",
      value: fmtSigned(netFollowers.value),
      foot: <ChangeChip change={netFollowers.change} />,
    },
    {
      label: "Posts no feed",
      value: formatNumber(profile.posts),
      foot: <span className="change-chip flat">feed limpo em {collected} — nova fase</span>,
    },
    {
      label: "Visualizações",
      value: formatNumber(views.value),
      foot: <ChangeChip change={views.change} />,
    },
    {
      label: "Contas alcançadas",
      value: formatNumber(viewers.value),
      foot: <ChangeChip change={viewers.change} />,
    },
    {
      label: "Engajamento (interações)",
      value: formatNumber(interactions.value),
      foot: <ChangeChip change={interactions.change} />,
    },
  ];

  return (
    <>
      <header className="page-head">
        <p className="page-kicker">Análise do perfil · público · horários · palavras-chave · hashtags</p>
        <h1>Análise Perfil</h1>
        <p>
          Números reais do Instagram do @{profile.username}, coletados pela Muse.{" "}
          <strong>Período exibido: {insights.period.label.toLowerCase()} ({periodRange})</strong> · coleta de{" "}
          {collected}. Não é tempo real — a Muse atualiza esta aba nas varreduras.
        </p>
      </header>

      {/* ---------- Seletor de período ---------- */}
      <div className="period-row" role="group" aria-label="Período da análise">
        {PERIODS.map((p) =>
          p.available ? (
            <button
              key={p.id}
              type="button"
              className="toggle-btn selected"
              aria-pressed="true"
              onClick={() => setPeriodNotice(null)}
            >
              {p.label}
            </button>
          ) : (
            <button
              key={p.id}
              type="button"
              className="toggle-btn"
              aria-disabled="true"
              title="Ainda sem coleta para este período"
              style={{ opacity: 0.62, cursor: "not-allowed" }}
              onClick={() => setPeriodNotice(p.label)}
            >
              {p.label}
              <span
                style={{
                  marginLeft: 8,
                  padding: "2px 8px",
                  borderRadius: 999,
                  background: "var(--surface-warm)",
                  color: "var(--muted)",
                  fontSize: 10.5,
                  fontWeight: 850,
                  letterSpacing: "0.03em",
                  textTransform: "uppercase",
                  whiteSpace: "nowrap",
                }}
              >
                coleta em breve
              </span>
            </button>
          ),
        )}
      </div>
      <div className="function-note" role="status">
        <p>
          {periodNotice ? (
            <>
              <strong>“{periodNotice}” ainda não tem coleta</strong> — por isso está marcado como “coleta em
              breve” e nada muda aqui embaixo: os números continuam sendo os dos{" "}
              <strong>últimos 30 dias ({periodRange})</strong>, coleta de {collected}. Nada nesta aba é estimado
              ou simulado.
            </>
          ) : (
            <>
              <strong>Hoje só os últimos 30 dias têm dado real</strong> ({periodRange}, coleta de {collected}).
              7 dias, 90 dias e este mês entram quando a coleta passar a guardar snapshots por período — até lá,
              ficam marcados como “coleta em breve”, sem número inventado.
            </>
          )}
        </p>
      </div>

      {/* ---------- Perfil ---------- */}
      <div className="card profile-card">
        <div className="profile-head">
          <span className="avatar avatar-lg" aria-hidden="true">GK</span>
          <div className="profile-id">
            <h2 className="section-title">{profile.name}</h2>
            <p className="profile-handle">
              @{profile.username} · {profile.accountType}
            </p>
            <p className="profile-bio">{profile.bio}</p>
            <p className="hook-mini">
              <strong>Posicionamento:</strong> {profile.positioning}
            </p>
            <p className="hook-mini">
              Link da bio:{" "}
              <a href={profile.link} target="_blank" rel="noreferrer">
                {profile.link.replace("https://", "")}
              </a>
            </p>
          </div>
        </div>
        <div className="grid-3 profile-stats">
          <div className="stat">
            <div className="num">{formatNumber(profile.followers)}</div>
            <div className="lbl">seguidores</div>
          </div>
          <div className="stat">
            <div className="num">{formatNumber(profile.following)}</div>
            <div className="lbl">seguindo</div>
          </div>
          <div className="stat">
            <div className="num">{formatNumber(profile.posts)}</div>
            <div className="lbl">posts no feed (arquivados em 13/12 — feed limpo pra nova fase)</div>
          </div>
        </div>
      </div>

      {/* ---------- Resumo do período ---------- */}
      <div className="card">
        <h2 className="section-title">Resumo do período — últimos 30 dias</h2>
        <p className="section-sub">
          {periodRange} · coleta de {collected}. Mesmo sem postar Reels no período, a conta cresceu em alcance e
          engajamento — o conteúdo antigo e os Stories seguraram a audiência. O saldo de seguidores ficou
          negativo: entrou gente nova, mas saiu mais.
        </p>
        <div className="kpi-grid" style={{ marginTop: 20 }}>
          {kpis.map((k) => (
            <div className="metric-stat" key={k.label}>
              <div className="num">{k.value}</div>
              <div className="lbl">{k.label}</div>
              {k.foot}
            </div>
          ))}
        </div>

        <h3 className="subsection-title">Demais métricas do período</h3>
        <ul className="mini-list metric-rest">
          {restMetrics.map((m) => (
            <li key={m.id}>
              <div className="row">
                <span>{m.label}</span>
                <span className="metric-rest-value">
                  <strong>{formatNumber(m.value)}</strong> <ChangeChip change={m.change} />
                </span>
              </div>
            </li>
          ))}
        </ul>

        <div className="grid-2 analysis-subgrid">
          <div>
            <h3 className="subsection-title">Visualizações por tipo de conteúdo</h3>
            <p className="section-sub" style={{ marginBottom: 14 }}>
              De onde vieram as {formatNumber(views.value)} visualizações do período.
            </p>
            <Donut
              rows={account.viewsByType}
              colors={["#0B2A5B", "#7C3AED", "#1D6FF2"]}
              ariaLabel="Visualizações por tipo de conteúdo"
            />
          </div>
          <div>
            <h3 className="subsection-title">Quem viu: seguidores × não seguidores</h3>
            <p className="section-sub" style={{ marginBottom: 14 }}>
              Quem assistiu ao conteúdo no período.
            </p>
            <Donut
              rows={account.viewsByAudience}
              colors={["#2563EB", "#D97706"]}
              ariaLabel="Visualizações por tipo de público"
            />
            <p className="hook-mini" style={{ marginTop: 14 }}>
              {pct(nonFollowers?.share ?? null)} das visualizações vieram de quem ainda não segue — sinal de que o
              conteúdo alcança gente nova, que é exatamente o que os Reels diários vão amplificar.
            </p>
          </div>
        </div>
      </div>

      {/* ---------- Público ---------- */}
      <div className="card">
        <h2 className="section-title">Público</h2>
        <p className="section-sub">
          Adulto, majoritariamente de Minas Gerais e do Sudeste — perfil que combina com IA aplicada e segurança
          para empresas. {audience.note}
        </p>

        <div className="grid-2 analysis-subgrid">
          <div>
            <h3 className="subsection-title">Gênero</h3>
            <p className="section-sub" style={{ marginBottom: 14 }}>Seguidores com gênero conhecido.</p>
            <Donut rows={audience.gender} colors={["#1D6FF2", "#0891B2"]} ariaLabel="Gênero do público" />
          </div>
          <div>
            <h3 className="subsection-title">Idiomas</h3>
            <p className="section-sub" style={{ marginBottom: 14 }}>
              Idioma principal dos seguidores — português domina com folga.
            </p>
            <Donut
              rows={audience.languages}
              colors={["#0B2A5B", "#1D6FF2", "#D97706"]}
              remainderLabel="Outros idiomas (restante)"
              ariaLabel="Idiomas do público"
            />
          </div>
        </div>

        <div className="grid-2 analysis-subgrid">
          <div>
            <h3 className="subsection-title">Faixa de idade</h3>
            <ShareBars rows={audience.age} />
          </div>
          <div>
            <h3 className="subsection-title">Principais cidades</h3>
            <ShareBars rows={audience.cities} color="#2563EB" />
          </div>
        </div>

        <h3 className="subsection-title spaced">Países</h3>
        <ShareBars rows={audience.countries} color="#D97706" />
        <p className="hook-mini" style={{ marginTop: 12 }}>
          Belo Horizonte concentra {pct(audience.cities[0]?.share ?? null)} do público conhecido e o Brasil,{" "}
          {pct(audience.countries[0]?.share ?? null)} — conteúdo em português, com pé no Sudeste, está mirando no
          público certo.
        </p>
      </div>

      {/* ---------- Horários ---------- */}
      <div className="card">
        <h2 className="section-title">Horários</h2>
        <p className="section-sub">
          {activeTimes.note} Cada grupo é um bloco de 3 horas a partir do horário indicado; o bloco{" "}
          <strong>18h–21h</strong> está destacado.
        </p>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            alignItems: "center",
            justifyContent: "space-between",
            margin: "18px 0 6px",
          }}
        >
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 13, fontWeight: 700 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 4, background: "#0B2A5B" }} />
              Dias úteis
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 4, background: "#2563EB" }} />
              Fim de semana
            </span>
          </div>
          <span className="badge slot-chip" style={{ borderColor: "#0B2A5B", fontWeight: 850 }}>
            Pico: {peakSlot.day.toLowerCase()}, {peakSlot.block} · {formatNumber(peakSlot.value)} ativos
          </span>
        </div>

        <div
          role="img"
          aria-label={`Seguidores ativos por bloco de horário. Pico em dias úteis no bloco 18h–21h; maior slot: ${peakSlot.day}, ${peakSlot.block}, ${formatNumber(peakSlot.value)} ativos.`}
          style={{ display: "flex", gap: 6, alignItems: "stretch" }}
        >
          {activeTimes.blocks.map((b) => {
            const isPeakBlock = b.block === "18h–21h";
            return (
              <div
                key={b.block}
                title={`${b.block} — dias úteis: ${formatNumber(b.weekday)} ativos · fim de semana: ${formatNumber(b.weekend)} ativos`}
                style={{
                  flex: 1,
                  minWidth: 0,
                  display: "flex",
                  flexDirection: "column",
                  padding: "8px 2px 6px",
                  borderRadius: 12,
                  background: isPeakBlock ? "rgba(229, 72, 77, 0.10)" : "transparent",
                }}
              >
                <div
                  style={{
                    height: 152,
                    display: "flex",
                    alignItems: "flex-end",
                    justifyContent: "center",
                    gap: 3,
                    borderBottom: "1px solid var(--line-strong)",
                    paddingBottom: 0,
                  }}
                >
                  <div
                    style={{
                      flex: 1,
                      maxWidth: 16,
                      minWidth: 0,
                      height: "100%",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "flex-end",
                    }}
                  >
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: isPeakBlock ? 900 : 700,
                        color: isPeakBlock ? "#0B2A5B" : "var(--muted)",
                        lineHeight: 1.2,
                        marginBottom: 3,
                      }}
                    >
                      {formatNumber(b.weekday)}
                    </span>
                    <span
                      aria-hidden="true"
                      style={{
                        display: "block",
                        width: "100%",
                        height: Math.max((b.weekday / maxActive) * 126, 3),
                        borderRadius: "5px 5px 0 0",
                        background: "#0B2A5B",
                        opacity: isPeakBlock ? 1 : 0.55,
                      }}
                    />
                  </div>
                  <div
                    style={{
                      flex: 1,
                      maxWidth: 16,
                      minWidth: 0,
                      height: "100%",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "flex-end",
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        display: "block",
                        width: "100%",
                        height: Math.max((b.weekend / maxActive) * 126, 3),
                        borderRadius: "5px 5px 0 0",
                        background: "#2563EB",
                        opacity: isPeakBlock ? 1 : 0.55,
                      }}
                    />
                  </div>
                </div>
                <span
                  style={{
                    marginTop: 7,
                    textAlign: "center",
                    fontSize: 11,
                    fontWeight: isPeakBlock ? 900 : 700,
                    color: isPeakBlock ? "#0B2A5B" : "var(--muted)",
                    whiteSpace: "nowrap",
                  }}
                >
                  {b.block.split("–")[0]}
                </span>
              </div>
            );
          })}
        </div>
        <p className="hook-mini">
          Números sobre as colunas vermelhas = seguidores ativos em dias úteis (média do período). Passe o dedo ou
          o mouse sobre um bloco para ver também o fim de semana.
        </p>

        <div className="slot-chips">
          {activeTimes.topSlots.map((s, i) => (
            <span
              className="badge slot-chip"
              key={`${s.day}-${s.block}`}
              style={i === 0 ? { borderColor: "#0B2A5B", fontWeight: 850 } : undefined}
            >
              {s.day} · {s.block} · {formatNumber(s.value)} ativos
            </span>
          ))}
        </div>
        <p className="hook-mini">
          <strong>Melhores horários para postar:</strong> dias úteis entre <strong>18h e 21h</strong>, com pico de{" "}
          <strong>
            {peakSlot.day.toLowerCase()} ({formatNumber(peakSlot.value)} ativos)
          </strong>{" "}
          e o almoço (<strong>12h–15h</strong>) como segundo melhor bloco. No fim de semana o pico também é à
          noite, no bloco {weekendPeak.block} ({formatNumber(weekendPeak.weekend)} ativos).
        </p>
      </div>

      {/* ---------- Série histórica (honesto) ---------- */}
      <div className="card">
        <h2 className="section-title">Série histórica — o que a coleta passará a guardar</h2>
        <p className="section-sub">
          Hoje esta aba é uma foto só: a coleta de {collected}, dos últimos 30 dias ({periodRange}). Para comparar
          períodos de verdade — 7 dias, 90 dias, mês fechado — a coleta passará a guardar snapshots. Sem data
          prometida: cada item entra aqui quando o primeiro snapshot existir, nunca com número estimado.
        </p>
        {[
          {
            title: "Snapshot semanal e mensal de seguidores",
            desc: "Seguidores atuais, novos, perda e saldo guardados a cada coleta, para ver o crescimento mês a mês.",
          },
          {
            title: "Alcance, visualizações e engajamento por período",
            desc: "Os mesmos indicadores de hoje, salvos por recorte (7, 30 e 90 dias e mês fechado) para o seletor de período funcionar com dado real.",
          },
          {
            title: "Métricas de cada post publicado",
            desc: "Visualizações, alcance, salvamentos e compartilhamentos por post, alimentando o ranking da Análise dos posts abaixo.",
          },
          {
            title: "Comparação período × período anterior",
            desc: "Variações calculadas sobre snapshots coletados, não sobre estimativa — o “vs. período anterior” de hoje vem do próprio Instagram.",
          },
        ].map((item) => (
          <div className="check-row" key={item.title}>
            <span className="check-ico" aria-hidden="true">◷</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <strong style={{ display: "block", fontSize: 15 }}>{item.title}</strong>
              <p style={{ margin: "2px 0 0", color: "var(--muted)", fontSize: 13.5 }}>{item.desc}</p>
            </div>
            <span className="status-pill wait" style={{ flex: "0 0 auto" }}>
              <span className="dot" aria-hidden="true" />
              coleta em breve
            </span>
          </div>
        ))}
      </div>

      {/* ---------- Palavras-chave ---------- */}
      <div className="card">
        <h2 className="section-title">Melhores palavras-chave</h2>
        <p className="section-sub">
          As palavras de CTA dos conteúdos Cat 2 e Cat 3, ordenadas pelos comentários do post de referência — é o
          melhor termômetro de quanta gente comenta para receber a DM. Prompts (Cat 3) lideram com folga: são os
          conteúdos que mais geram comentário.
        </p>
        <ul className="mini-list">
          {keywords.slice(0, 10).map((c, i) => (
            <li key={c.id}>
              <div className="row">
                <span className="rank-title">
                  <span className="rank-number">{String(i + 1).padStart(2, "0")}</span>
                  <span className="badge cta-badge">Comenta {c.ctaKeyword}</span>
                  <strong>{c.title}</strong>
                </span>
                <span className="eng-chip">{formatNumber(c.refComments)} comentários na referência</span>
              </div>
              <div className="badges-row">
                <CategoryBadge category={c.category} />
                <span className="lot-tag">
                  referência {c.sourceHandle ?? "—"} · {formatNumber(c.refLikes)} curtidas
                </span>
              </div>
            </li>
          ))}
        </ul>
        <p className="hook-mini">
          Leitura prática: palavra curta, ligada ao benefício (PROVA, MESTRE, ESTILO, JOGOS) comenta muito mais que
          nome de ferramenta. Nos próximos roteiros Cat 2/3, preferir palavra de benefício quando der.
        </p>
      </div>

      {/* ---------- Hashtags ---------- */}
      <div className="card">
        <h2 className="section-title">Hashtags</h2>
        <p className="section-sub">
          Conjuntos prontos para copiar, alinhados ao posicionamento IA + cybersecurity e aos temas reais dos{" "}
          {contents.length} conteúdos do painel. Use o conjunto da categoria + 2 ou 3 hashtags do tema específico
          do vídeo. Hashtag ajuda a classificar o conteúdo — não é promessa de alcance; quem manda é o gancho e a
          retenção.
        </p>
        <div className="grid-2 analysis-subgrid">
          {HASHTAG_SETS.map((s) => (
            <HashtagSet key={s.title} {...s} />
          ))}
        </div>
      </div>

      {/* ---------- Análise dos posts ---------- */}
      <div className="card">
        <h2 className="section-title">Análise dos posts</h2>
        {insights.posts.length === 0 ? (
          <div className="empty-state">
            <strong>Nenhum post no feed ainda.</strong>
            <p>
              Você arquivou os 14 posts antigos em 13/12/2026 para começar a nova fase do zero. Assim que os
              primeiros Reels entrarem, o ranking de visualizações, alcance, salvamentos e compartilhamentos
              aparece aqui, atualizado pela Muse.
            </p>
          </div>
        ) : null}

        <h3 className="subsection-title spaced">O que funciona nas referências (guia para os próximos roteiros)</h3>
        <p className="section-sub">
          Engajamento somado dos posts de referência dos {contents.length} conteúdos do painel, por categoria.
        </p>
        <div className="bar-list">
          {catTotals.map(({ cat, count, likes, comments, total }) => (
            <div className="bar-row" key={cat}>
              <span className="bar-label">
                <CategoryBadge category={cat} />
              </span>
              <span className="bar-track" aria-hidden="true">
                <i style={{ width: `${(total / maxCatTotal) * 100}%`, background: CATEGORIES[cat].color }} />
              </span>
              <strong className="bar-value bar-value-wide">{formatNumber(total)}</strong>
              <span className="bar-note">
                {count} conteúdos · {formatNumber(likes)} curtidas · {formatNumber(comments)} comentários nas
                referências
              </span>
            </div>
          ))}
        </div>
        <p className="hook-mini">
          <strong>Leitura:</strong> Tecnologia (Cat 1) é a máquina de alcance — muitas curtidas, assunto que todo
          mundo entende e compartilha. Prompts (Cat 3) é a máquina de comentários — é onde a palavra-chave rende.
          Repositórios (Cat 2) tem público menor, mas é o mais qualificado (dev e dono de empresa), o que conversa
          direto com pentest e segurança para empresas.
        </p>

        <h3 className="subsection-title spaced">Referências mais fortes do painel</h3>
        <ul className="mini-list">
          {topRefs.map((c, i) => (
            <li key={c.id}>
              <div className="row">
                <span className="rank-title">
                  <span className="rank-number">{String(i + 1).padStart(2, "0")}</span>
                  <strong>{c.title}</strong>
                </span>
                <span className="eng-chip">engajamento {formatNumber(engagement(c))}</span>
              </div>
              <div className="badges-row">
                <CategoryBadge category={c.category} />
                {c.ctaKeyword && <span className="badge cta-badge">Comenta {c.ctaKeyword}</span>}
                <span className="lot-tag">
                  {c.sourceHandle ?? "—"} · {formatNumber(c.refLikes)} curtidas · {formatNumber(c.refComments)}{" "}
                  comentários
                </span>
              </div>
              <div className="ref-bar" aria-hidden="true">
                <i style={{ width: `${(engagement(c) / maxRef) * 100}%`, background: CATEGORIES[c.category].color }} />
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="notice-box">
        Fonte: Instagram (perfil e insights da conta de @{profile.username}), coleta de {collected}, período de{" "}
        {periodRange}, mais os posts de referência dos conteúdos do painel. Atualizado pela Muse nas varreduras —
        não é tempo real. Demografia e horários são os retornados pela plataforma para os seguidores com dados
        conhecidos; percentuais de fatias “restante” são só o complemento até 100%. Períodos sem coleta ficam
        marcados como “coleta em breve” em vez de mostrar número estimado.
      </div>
    </>
  );
}
