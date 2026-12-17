"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ContentItem, StatusId } from "@/lib/types";
import { STATUSES } from "@/lib/types";
import type { ChannelId, ChannelPost, ChannelPostState, EditProject, EsteiraMeta } from "@/lib/editor";
import {
  CHANNELS,
  PROJECT_STATUS_LABEL,
  emptyEsteiraMeta,
  loadEsteira,
  loadEsteiraFromServer,
  loadProjectsFromServer,
  loadProjects,
  saveEsteira,
} from "@/lib/editor";
import { CategoryBadge, StatusBadge } from "./Badges";
import ReviewReport, { ReviewBadge } from "./ReviewReport";
import { adminTokenHeaders } from "./IntegrationsCards";

/* ================= Colunas da esteira ================= */

type ColumnId = "ideia" | "producao" | "revisao" | "aprovacao" | "postado";

interface Column {
  id: ColumnId;
  label: string;
  description: string;
  statuses: StatusId[];
  /** status real aplicado ao mover um conteúdo para esta coluna */
  targetStatus: StatusId;
}

const COLUMNS: Column[] = [
  {
    id: "ideia",
    label: "Ideia",
    description: "Busca + geração prontas, aguardando sua 1ª aprovação. Aprovar dispara a edição.",
    statuses: ["ideia"],
    targetStatus: "ideia",
  },
  {
    id: "producao",
    label: "Produção",
    description: "Edição automática pelo Método 01 ou 02, conforme o tipo.",
    statuses: ["a-gravar", "em-edicao"],
    targetStatus: "a-gravar",
  },
  {
    id: "revisao",
    label: "Em revisão",
    description: "Gate do agente revisor: ele assiste ao vídeo final e confere a checklist. Só veredito aprovado libera para a sua aprovação; reprovado volta com correções.",
    statuses: ["em-revisao"],
    targetStatus: "em-revisao",
  },
  {
    id: "aprovacao",
    label: "Em aprovação",
    description: "Pacote completo (vídeo + capa + legenda) aguardando sua aprovação final.",
    statuses: ["gravado"],
    targetStatus: "gravado",
  },
  {
    id: "postado",
    label: "Postado",
    description: "Postado nos 3 canais, com confirmação por canal (Upload-Post quando conectado, ou marcação manual).",
    statuses: ["postado"],
    targetStatus: "postado",
  },
];

function columnOf(status: StatusId): Column {
  return COLUMNS.find((c) => c.statuses.includes(status)) ?? COLUMNS[0];
}

const CHANNEL_SHORT: Record<ChannelId, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
};

const CHANNEL_STATE_LABEL: Record<ChannelPostState, string> = {
  postado: "Postado",
  "nao-postado": "Não postado",
  agendado: "Agendado",
  erro: "Erro",
};

/* ================= Helpers ================= */

/** Meta local + confirmação do Upload-Post (requestId guardado neste aparelho). */
type EsteiraMetaExt = EsteiraMeta & {
  uploadPostRequestId?: string;
  uploadPostNote?: string;
  uploadPostAt?: string;
};

/** Completa metadados antigos/parciais do localStorage com os padrões. */
function normalizeMeta(raw: EsteiraMetaExt | undefined): EsteiraMetaExt {
  const base = emptyEsteiraMeta();
  if (!raw) return base;
  return {
    date: raw.date ?? "",
    time: raw.time ?? "",
    videoUrl: raw.videoUrl ?? "",
    coverUrl: raw.coverUrl ?? "",
    channels: {
      instagram: { ...base.channels.instagram, ...(raw.channels?.instagram ?? {}) },
      tiktok: { ...base.channels.tiktok, ...(raw.channels?.tiktok ?? {}) },
      youtube: { ...base.channels.youtube, ...(raw.channels?.youtube ?? {}) },
    },
    captionByChannel: raw.captionByChannel ?? {},
    packageApprovedAt: raw.packageApprovedAt ?? null,
    packageReadyAt: raw.packageReadyAt ?? null,
    approvedVideoUrl: raw.approvedVideoUrl ?? null,
    adjustmentNote: raw.adjustmentNote ?? null,
    adjustmentAt: raw.adjustmentAt ?? null,
    reviewVerdict: raw.reviewVerdict ?? null,
    reviewAt: raw.reviewAt ?? null,
    uploadPostJobId: raw.uploadPostJobId ?? "",
    isManual: raw.isManual ?? false,
    manualNote: raw.manualNote ?? "",
    uploadPostRequestId: raw.uploadPostRequestId ?? "",
    uploadPostNote: raw.uploadPostNote ?? "",
    uploadPostAt: raw.uploadPostAt ?? "",
  };
}

/** Só devolve a URL se for http(s) — evita renderizar esquema estranho colado no campo. */
function safeHttpUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/api/media/")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? trimmed : "";
  } catch {
    return "";
  }
}

function isPlayableVideo(url: string): boolean {
  return /\.(mp4|webm|mov)(\?|#|$)/i.test(url);
}

function truncate(text: string, max: number): string {
  const clean = text.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function formatSchedule(meta: EsteiraMeta): string | null {
  if (!meta.date && !meta.time) return null;
  if (!meta.date) return `às ${meta.time}`;
  const [y, m, d] = meta.date.split("-").map(Number);
  if (!y || !m || !d) return meta.time ? `${meta.date} · ${meta.time}` : meta.date;
  const weekday = new Date(y, m - 1, d).toLocaleDateString("pt-BR", { weekday: "short" });
  const datePart = `${weekday} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
  return meta.time ? `${datePart} · ${meta.time}` : datePart;
}

function formatMarkedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Pico real do público dele: segunda-feira, 18h–21h.
 * Preenche a próxima segunda às 18:30 (se hoje for segunda e ainda não
 * tiver passado das 18:30, usa hoje).
 */
function nextPeakSlot(): { date: string; time: string } {
  const now = new Date();
  const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 30, 0, 0);
  const daysUntilMonday = (8 - candidate.getDay()) % 7; // 0 = hoje é segunda
  candidate.setDate(candidate.getDate() + daysUntilMonday);
  if (candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 7);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${candidate.getFullYear()}-${pad(candidate.getMonth() + 1)}-${pad(candidate.getDate())}`,
    time: "18:30",
  };
}

/* ================= Componente principal ================= */

interface Props {
  contents: ContentItem[];
  /** deep link ?aba=esteira&conteudo=<id>: abre direto no detalhe/player */
  initialContentId?: string | null;
  onConsumeInitial?: () => void;
  /** incrementa para focar/rolar até a coluna Em aprovação */
  focusApprovalSignal?: number;
  onSetStatus: (id: string, status: StatusId, editor?: "muse" | "claude", estilo?: "arquivo-editorial") => void;
  onPatchCaption: (id: string, caption: string) => void;
  onEditVideo: (contentId: string) => void;
  onCreateManual?: (input: ManualVideoInput) => Promise<void>;
  /** recarrega conteúdos do servidor na hora (após aprovar/ajustar) */
  onRefresh?: () => Promise<boolean>;
}

export interface ManualVideoInput {
  title: string;
  keyword: string;
  caption: string;
  dmText: string;
  postUrl: string;
}

export default function EsteiraTab({ contents, initialContentId, onConsumeInitial, focusApprovalSignal, onSetStatus, onPatchCaption, onEditVideo, onCreateManual, onRefresh }: Props) {
  const [metas, setMetas] = useState<Record<string, EsteiraMeta>>({});
  const [projects, setProjects] = useState<EditProject[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState<ManualVideoInput>({ title: "", keyword: "", caption: "", dmText: "", postUrl: "" });
  const [manualSaving, setManualSaving] = useState(false);
  const [manualDone, setManualDone] = useState("");
  const columnRefs = useRef<Partial<Record<ColumnId, HTMLElement | null>>>({});
  const lastPatchRef = useRef<Record<string, number>>({});

  // localStorage só existe no navegador: carrega depois da montagem
  // para não divergir do HTML renderizado no servidor. Depois, polling
  // curto: pacote/canais/jobs novos aparecem sem recarregar a página.
  useEffect(() => {
    setMetas(loadEsteira());
    setProjects(loadProjects());
    const syncFromServer = () => {
      void loadEsteiraFromServer().then((remote) => {
        if (!remote) return;
        setMetas((prev) => {
          const next = { ...prev };
          for (const [id, meta] of Object.entries(remote)) {
            // Não atropela o que ele acabou de digitar neste aparelho.
            if (Date.now() - (lastPatchRef.current[id] ?? 0) > 10_000) next[id] = meta;
          }
          return next;
        });
      });
      void loadProjectsFromServer().then((remote) => {
        if (!remote.length) return;
        setProjects((prev) => {
          const byId = new Map(prev.map((x) => [x.id, x]));
          for (const r of remote) byId.set(r.id, r);
          return [...byId.values()];
        });
      });
    };
    syncFromServer();
    const timer = window.setInterval(() => {
      if (!document.hidden) syncFromServer();
    }, 8_000);
    return () => window.clearInterval(timer);
  }, []);

  const selected = selectedId ? contents.find((c) => c.id === selectedId) ?? null : null;

  // Deep link: abre o detalhe assim que o conteúdo existir na lista
  // (os conteúdos chegam da API depois da montagem).
  useEffect(() => {
    if (!initialContentId) return;
    if (contents.some((c) => c.id === initialContentId)) {
      setSelectedId(initialContentId);
      onConsumeInitial?.();
    }
  }, [initialContentId, contents, onConsumeInitial]);

  // Banner/badge mandou focar Em aprovação: rola até a coluna destacada.
  useEffect(() => {
    if (!focusApprovalSignal) return;
    const el = columnRefs.current.aprovacao;
    if (el) {
      const t = window.setTimeout(
        () => el.scrollIntoView({ behavior: "smooth", block: "start" }),
        60,
      );
      return () => window.clearTimeout(t);
    }
  }, [focusApprovalSignal]);

  // URL sempre compartilhável: detalhe aberto = ?aba=esteira&conteudo=<id>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("aba") !== "esteira" && !selectedId) return;
    params.set("aba", "esteira");
    if (selectedId) {
      params.set("conteudo", selectedId);
      params.delete("coluna");
    } else {
      params.delete("conteudo");
    }
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }, [selectedId]);

  // Fecha com Esc e trava a rolagem do fundo enquanto o detalhe está aberto.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedId(null);
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [selected]);

  const getMeta = (id: string): EsteiraMetaExt => normalizeMeta(metas[id] as EsteiraMetaExt | undefined);

  const patchMeta = (id: string, patch: Partial<EsteiraMetaExt>) => {
    lastPatchRef.current[id] = Date.now();
    const next = { ...metas, [id]: { ...getMeta(id), ...patch } };
    setMetas(next);
    saveEsteira(next);
  };

  const patchChannel = (id: string, channelId: ChannelId, patch: Partial<ChannelPost>) => {
    const meta = getMeta(id);
    patchMeta(id, {
      channels: { ...meta.channels, [channelId]: { ...meta.channels[channelId], ...patch } },
    });
  };

  const refreshFlow = async () => {
    await onRefresh?.();
    const [remoteMetas, remoteProjects] = await Promise.all([
      loadEsteiraFromServer(),
      loadProjectsFromServer(),
    ]);
    if (remoteMetas) setMetas((prev) => ({ ...prev, ...remoteMetas }));
    if (remoteProjects.length)
      setProjects((prev) => {
        const byId = new Map(prev.map((x) => [x.id, x]));
        for (const r of remoteProjects) byId.set(r.id, r);
        return [...byId.values()];
      });
  };

  const openDetail = (id: string) => {
    // Recarrega os projetos de edição: um vídeo pode ter sido entregue
    // pelo Editor desde que esta aba foi aberta.
    setProjects(loadProjects());
    setSelectedId(id);
  };

  const byColumn = useMemo(() => {
    const map = new Map<ColumnId, ContentItem[]>(COLUMNS.map((c) => [c.id, []]));
    for (const content of contents) map.get(columnOf(content.status).id)?.push(content);
    // Em aprovação: vídeos reais primeiro, demonstração removível por último.
    const aprovacao = map.get("aprovacao");
    if (aprovacao) {
      aprovacao.sort((a, b) =>
        a.id === "teste-gatilho-removivel" ? 1 : b.id === "teste-gatilho-removivel" ? -1 : 0,
      );
    }
    return map;
  }, [contents]);

  /** Capa/vídeo do pacote: meta da Esteira primeiro, saída do projeto depois. */
  const packageMedia = (content: ContentItem) => {
    const meta = getMeta(content.id);
    const linked = projects
      .filter((pr) => pr.briefing.contentId === content.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      coverUrl:
        safeHttpUrl(meta.coverUrl) ||
        safeHttpUrl(linked.find((pr) => pr.output.coverUrl)?.output.coverUrl ?? ""),
      videoUrl:
        safeHttpUrl(meta.videoUrl) ||
        safeHttpUrl(linked.find((pr) => pr.output.videoUrl)?.output.videoUrl ?? ""),
    };
  };

  const approvalItems = (byColumn.get("aprovacao") ?? []).filter(
    (c) => c.id !== "teste-gatilho-removivel",
  );

  const scrollToColumn = (id: ColumnId) => {
    columnRefs.current[id]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div>
      <h2 className="section-title">Esteira</h2>
      <p className="section-sub">
        O pipeline oficial: busca e geração viram Ideia; você aprova e a edição começa sozinha
        pelo Método 01 ou 02; o pacote (vídeo + capa + legenda) passa pelo agente revisor em
        Em revisão e só com veredito aprovado chega para sua aprovação final; aprovado por você,
        posta nos 3 canais. Toque num card para abrir tudo.
      </p>

      {approvalItems.length > 0 && (
        <section className="approval-banner approval-hero" aria-label="Vídeos aguardando aprovação">
          <div className="approval-banner-copy">
            <p className="approval-banner-kicker">Pronto para você assistir</p>
            <h2>
              🎬 {approvalItems.length}{" "}
              {approvalItems.length === 1 ? "vídeo aguardando" : "vídeos aguardando"} sua
              aprovação
            </h2>
            <p>Toque num vídeo para abrir o player e aprovar o pacote completo.</p>
          </div>
          <div className="approval-hero-grid">
            {approvalItems.map((content) => {
              const { coverUrl } = packageMedia(content);
              return (
                <button
                  key={content.id}
                  type="button"
                  className="approval-hero-card"
                  onClick={() => openDetail(content.id)}
                  aria-label={`Assistir e aprovar ${content.title}`}
                >
                  <span className="approval-hero-cover">
                    {coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={coverUrl} alt={`Capa de ${content.title}`} />
                    ) : (
                      <span className="approval-hero-nocover">🎬</span>
                    )}
                    <span className="play-badge" aria-hidden="true">▶</span>
                  </span>
                  <span className="approval-hero-title">{content.title}</span>
                  <span className="approval-hero-cta">▶ Assistir e aprovar</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <nav className="esteira-anchors" aria-label="Ir direto para uma coluna da esteira">
        {COLUMNS.map((column) => {
          const count = (byColumn.get(column.id) ?? []).length;
          const isApproval = column.id === "aprovacao";
          return (
            <button
              key={column.id}
              type="button"
              className={`esteira-anchor${isApproval ? " is-approval" : ""}`}
              onClick={() => scrollToColumn(column.id)}
            >
              {isApproval ? "🎬 " : ""}
              {column.label}
              <span className="esteira-anchor-count">{count}</span>
            </button>
          );
        })}
      </nav>

      <div className="function-note">
        <div>
          <p>
            <strong>Confirmação por canal:</strong> se o Upload-Post estiver conectado no
            servidor, o detalhe do card posta/agenda e confirma cada canal de verdade (verde =
            postado, amarelo = agendado/processando, vermelho = erro/não postado). Se não estiver
            conectado, nada é postado sozinho e vale a sua marcação manual (selo
            &ldquo;manual&rdquo;) — o estado real da conexão fica na aba MCP/Integração.
          </p>
          <p className="hint">
            Data, hora, canais e URLs são gravados no servidor (Blob durável) com confirmação de recebimento.
          </p>
        </div>
      </div>


      {onCreateManual && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div className="integration-head">
            <div>
              <h3 className="subsection-title">Vídeo de template (trilha manual)</h3>
              <p className="section-sub" style={{ margin: 0 }}>
                Template você mesmo grava e posta para escolher a música no app — não passa pelo
                editor automático nem pelo Upload-Post. Registre aqui: o card entra na Esteira e a
                campanha comentário → DM já nasce configurada em Automação / Comentários.
              </p>
            </div>
            <button type="button" className="btn" onClick={() => setManualOpen(!manualOpen)}>
              {manualOpen ? "Fechar" : "Registrar vídeo manual"}
            </button>
          </div>
          {manualDone && <p className="success" style={{ marginTop: 12 }}>{manualDone}</p>}
          {manualOpen && (
            <div className="field-grid" style={{ marginTop: 16 }}>
              <label>
                Título do template
                <input value={manual.title} onChange={(e) => setManual({ ...manual, title: e.target.value })} placeholder="Ex.: CURSOR — astronauta Orbita" />
              </label>
              <label>
                Palavra-chave do comentário
                <input value={manual.keyword} onChange={(e) => setManual({ ...manual, keyword: e.target.value.toUpperCase() })} placeholder="Ex.: CURSOR" />
              </label>
              <label className="wide">
                Legenda do post
                <textarea rows={3} value={manual.caption} onChange={(e) => setManual({ ...manual, caption: e.target.value })} placeholder="Comenta CURSOR que eu te mando o prompt completo + o projeto" />
              </label>
              <label className="wide">
                Texto da DM automática
                <textarea rows={3} value={manual.dmText} onChange={(e) => setManual({ ...manual, dmText: e.target.value })} placeholder="Oi, {username}! Aqui está o prompt completo + o projeto: ..." />
              </label>
              <label className="wide">
                Link do post (cole depois de postar — pode deixar vazio por enquanto)
                <input value={manual.postUrl} onChange={(e) => setManual({ ...manual, postUrl: e.target.value })} placeholder="https://www.instagram.com/reel/..." />
              </label>
              <div className="wide row-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={manualSaving || !manual.title.trim() || !manual.keyword.trim()}
                  onClick={async () => {
                    setManualSaving(true);
                    await onCreateManual({ ...manual, keyword: manual.keyword.trim().toUpperCase() });
                    setManualSaving(false);
                    setManualOpen(false);
                    setManual({ title: "", keyword: "", caption: "", dmText: "", postUrl: "" });
                    setManualDone("Vídeo manual registrado na Esteira e campanha criada em Automação / Comentários.");
                    window.setTimeout(() => setManualDone(""), 8000);
                  }}
                >
                  {manualSaving ? "Registrando…" : "Registrar e armar a campanha"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="row-actions" aria-label="Legenda dos estados por canal" style={{ marginBottom: 18 }}>
        <span className="channel-pill postado">
          <span className="dot" aria-hidden="true" /> Verde = postado
        </span>
        <span className="channel-pill nao-postado">
          <span className="dot" aria-hidden="true" /> Vermelho = não postado / erro
        </span>
        <span className="channel-pill agendado">
          <span className="dot" aria-hidden="true" /> Amarelo = agendado / processando
        </span>
        <span className="channel-pill off">
          <span className="dot" aria-hidden="true" /> Cinza = canal não selecionado
        </span>
      </div>

      <div className="kanban">
        {COLUMNS.map((column) => {
          const items = byColumn.get(column.id) ?? [];
          return (
            <section
              key={column.id}
              ref={(el) => {
                columnRefs.current[column.id] = el;
              }}
              className={`kanban-col kanban-col-${column.id}${column.id === "aprovacao" && items.length > 0 ? " has-approval" : ""}`}
              aria-label={`Coluna ${column.label}`}
            >
              <h3>
                {column.id === "aprovacao" ? "🎬 " : ""}
                {column.label}
                <span className="count">{items.length}</span>
              </h3>
              <p className="hook-mini" style={{ marginBottom: 14 }}>
                {column.description}
              </p>
              {items.length === 0 ? (
                <p className="kanban-empty">Nada aqui por enquanto.</p>
              ) : (
                items.map((content) => (
                  <EsteiraCard
                    key={content.id}
                    content={content}
                    meta={getMeta(content.id)}
                    coverUrl={packageMedia(content).coverUrl}
                    hasVideo={Boolean(packageMedia(content).videoUrl)}
                    onOpen={() => openDetail(content.id)}
                  />
                ))
              )}
            </section>
          );
        })}
      </div>

      {selected && (
        <div
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedId(null);
          }}
        >
          <EsteiraDetail
            key={selected.id}
            content={selected}
            meta={getMeta(selected.id)}
            projects={projects}
            onClose={() => setSelectedId(null)}
            onSetStatus={onSetStatus}
            onPatchCaption={onPatchCaption}
            onEditVideo={(contentId) => {
              setSelectedId(null);
              onEditVideo(contentId);
            }}
            onPatchMeta={(patch) => patchMeta(selected.id, patch)}
            onPatchChannel={(channelId, patch) => patchChannel(selected.id, channelId, patch)}
            onFlowDone={refreshFlow}
          />
        </div>
      )}
    </div>
  );
}

/* ================= Card ================= */

function EsteiraCard({
  content,
  meta,
  coverUrl,
  hasVideo,
  onOpen,
}: {
  content: ContentItem;
  meta: EsteiraMeta;
  coverUrl?: string;
  hasVideo?: boolean;
  onOpen: () => void;
}) {
  const schedule = formatSchedule(meta);
  const isApproval = content.status === "gravado";
  const isReview = content.status === "em-revisao";
  const isDemo = content.id === "teste-gatilho-removivel";
  return (
    <button
      type="button"
      className={`kanban-card${isApproval ? " is-approval" : ""}`}
      onClick={onOpen}
      aria-label={
        isApproval
          ? `Assistir e aprovar ${content.title}`
          : `Abrir ${content.title} na esteira`
      }
    >
      {(isApproval || isReview) && (
        <span className="kanban-cover">
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={coverUrl} alt={`Capa de ${content.title}`} />
          ) : (
            <span className="approval-hero-nocover">🎬</span>
          )}
          <span className="play-badge" aria-hidden="true">▶</span>
          {isDemo && <span className="demo-tag">demonstração removível</span>}
        </span>
      )}
      <h4>{content.title}</h4>
      <span className="badges-row">
        <CategoryBadge category={content.category} />
        {content.status === "em-edicao" && <StatusBadge status={content.status} />}
        {(isReview || isApproval || content.review) && (
          <ReviewBadge review={content.review} gate={content.reviewGate} />
        )}
        {content.ctaKeyword && (
          <span className="badge cta-badge">Comenta {content.ctaKeyword}</span>
        )}
      </span>
      {content.hook && <p>{truncate(content.hook, 140)}</p>}
      {content.pipeline?.projectStatus && content.status !== "postado" && (
        <div className="sched-line">
          {content.pipeline.packageApprovedAt
            ? "✅ Pacote aprovado por você"
            : `Andamento: ${PROJECT_STATUS_LABEL[content.pipeline.projectStatus as keyof typeof PROJECT_STATUS_LABEL] ?? content.pipeline.projectStatus}`}
          {(() => {
            const current = content.pipeline.stages.find((s) => s.status === "em-andamento");
            return current ? ` · etapa atual: ${current.name}` : "";
          })()}
        </div>
      )}
      {(content.pipeline?.jobs ?? []).some((j) =>
        ["aguardando-agente", "aguardando-conexao", "processando", "agendado"].includes(j.status),
      ) && (
        <div className="sched-line">
          ⏳ {(content.pipeline?.jobs ?? []).filter((j) =>
            ["aguardando-agente", "aguardando-conexao", "processando", "agendado"].includes(j.status),
          ).length} próximo(s) passo(s) em andamento
        </div>
      )}
      {schedule && <div className="sched-line">Agendado: {schedule}</div>}
      {isApproval && (
        <span className="watch-approve-btn">
          ▶ {hasVideo ? "Assistir e aprovar" : "Abrir pacote"}
        </span>
      )}
      {isReview && (
        <span className="watch-approve-btn">
          🔎 {content.reviewGate === "reprovado" ? "Reprovado — ver correções" : "Com o agente revisor"}
        </span>
      )}
      <span className="channel-row">
        {CHANNELS.map(({ id }) => {
          const channel = meta.channels[id];
          const stateClass = channel.selected ? channel.state : "off";
          const label = channel.selected
            ? `${CHANNEL_SHORT[id]}: ${CHANNEL_STATE_LABEL[channel.state]}${channel.manual ? " (manual)" : ""}`
            : `${CHANNEL_SHORT[id]}: não selecionado`;
          return (
            <span key={id} className={`channel-pill ${stateClass}`} title={label}>
              <span className="dot" aria-hidden="true" />
              {CHANNEL_SHORT[id]}
              {channel.selected && channel.manual ? " · manual" : ""}
            </span>
          );
        })}
      </span>
    </button>
  );
}

/* ================= Linha do tempo / andamento ================= */

const JOB_STATUS_LABEL: Record<string, string> = {
  "aguardando-agente": "aguardando o agente",
  "aguardando-post": "aguardando o post",
  "aguardando-conexao": "aguardando conexão",
  "pronta-para-importar": "pronta para importar",
  processando: "processando",
  agendado: "agendado",
  concluido: "concluído",
  erro: "erro",
  cancelado: "cancelado",
};

const JOB_TYPE_LABEL: Record<string, string> = {
  "openreply-campaign": "💬 Campanha OpenReply",
  "upload-post": "🚀 Postagem Upload-Post",
  "agent-next-step": "🤖 Próximo passo do agente",
};

function PipelineTimeline({ content }: { content: ContentItem }) {
  const pipeline = content.pipeline;
  const steps = ["Ideia", "Produção", "Em revisão", "Em aprovação", "Postado"];
  const currentIndex =
    content.status === "postado"
      ? 4
      : content.status === "gravado"
        ? 3
        : content.status === "em-revisao"
          ? 2
          : content.status === "a-gravar" || content.status === "em-edicao"
            ? 1
            : 0;
  const currentStage = pipeline?.stages.find((s) => s.status === "em-andamento");
  const doneStages = pipeline?.stages.filter((s) => s.status === "concluida").length ?? 0;
  return (
    <div>
      <ol className="flow-steps" aria-label="Etapas do fluxo">
        {steps.map((label, i) => (
          <li key={label} className={i < currentIndex ? "done" : i === currentIndex ? "current" : ""}>
            <span className="flow-step-dot" aria-hidden="true">{i < currentIndex ? "✓" : i + 1}</span>
            <span>{label}</span>
          </li>
        ))}
      </ol>
      {pipeline?.projectStatus && (
        <p className="hint">
          Projeto: {PROJECT_STATUS_LABEL[pipeline.projectStatus as keyof typeof PROJECT_STATUS_LABEL] ?? pipeline.projectStatus}
          {pipeline.method ? ` · ${pipeline.method}` : ""}
          {pipeline.stages.length > 0 &&
            ` · edição ${doneStages}/${pipeline.stages.length} etapas concluídas${currentStage ? `, agora em ${currentStage.name}` : ""}`}
          {pipeline.projectUpdatedAt &&
            ` · última atualização ${new Date(pipeline.projectUpdatedAt).toLocaleString("pt-BR")}`}
          . Sem previsão inventada: o andamento é o que o agente registrou de verdade.
        </p>
      )}
      {pipeline && pipeline.stages.length > 0 && (
        <ul className="stage-list">
          {pipeline.stages.map((stage) => (
            <li key={stage.name} className={`stage-${stage.status}`}>
              <span aria-hidden="true">
                {stage.status === "concluida" ? "✓" : stage.status === "em-andamento" ? "●" : stage.status === "erro" ? "✕" : "○"}
              </span>
              <span>
                {stage.name}
                {stage.note ? <small> — {stage.note}</small> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
      {pipeline && pipeline.jobs.length > 0 && (
        <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
          {pipeline.jobs.map((job) => (
            <div key={job.id} className="script-box" style={{ marginTop: 0 }}>
              <strong>{JOB_TYPE_LABEL[job.type] ?? job.type}</strong>{" "}
              <span className="badge cta-badge">{JOB_STATUS_LABEL[job.status] ?? job.status}</span>
              <p className="hint" style={{ marginTop: 6 }}>{job.note}</p>
              <p className="hint">Atualizado em {new Date(job.updatedAt).toLocaleString("pt-BR")}</p>
            </div>
          ))}
        </div>
      )}
      {pipeline && pipeline.timeline.length > 0 && (
        <ol className="timeline-list">
          {pipeline.timeline.map((event) => (
            <li key={event.id}>
              <time>{new Date(event.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</time>
              <span>
                {event.label}
                {event.note ? <small> — {event.note}</small> : null}
              </span>
            </li>
          ))}
        </ol>
      )}
      {!pipeline && (
        <p className="hint">Andamento detalhado aparece quando o conteúdo entra em produção.</p>
      )}
    </div>
  );
}

/* ================= Detalhe ================= */

interface DetailProps {
  content: ContentItem;
  meta: EsteiraMetaExt;
  projects: EditProject[];
  onClose: () => void;
  onSetStatus: (id: string, status: StatusId, editor?: "muse" | "claude", estilo?: "arquivo-editorial") => void;
  onPatchCaption: (id: string, caption: string) => void;
  onEditVideo: (contentId: string) => void;
  onPatchMeta: (patch: Partial<EsteiraMetaExt>) => void;
  onPatchChannel: (channelId: ChannelId, patch: Partial<ChannelPost>) => void;
  onFlowDone?: () => Promise<void>;
}

function EsteiraDetail({
  content,
  meta,
  projects,
  onClose,
  onSetStatus,
  onPatchCaption,
  onEditVideo,
  onPatchMeta,
  onPatchChannel,
  onFlowDone,
}: DetailProps) {
  const [captionDraft, setCaptionDraft] = useState(content.caption);
  const [captionSaved, setCaptionSaved] = useState(false);
  const [publishBusy, setPublishBusy] = useState<"" | "post" | "schedule" | "status" | "retry">("");
  const [publishMsg, setPublishMsg] = useState("");
  const [flowBusy, setFlowBusy] = useState<"" | "approve" | "undo" | "adjust">("");
  const [flowMsg, setFlowMsg] = useState("");
  const [adjustmentNote, setAdjustmentNote] = useState("");

  const column = columnOf(content.status);
  const columnIndex = COLUMNS.findIndex((c) => c.id === column.id);
  const previousColumn = columnIndex > 0 ? COLUMNS[columnIndex - 1] : null;
  const nextColumn = columnIndex < COLUMNS.length - 1 ? COLUMNS[columnIndex + 1] : null;

  // Vídeo/capa: URL colada aqui tem prioridade; senão, a saída do projeto
  // de edição ligado a este conteúdo (briefing.contentId).
  const linkedProjects = projects
    .filter((p) => p.briefing.contentId === content.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const projectVideoUrl = linkedProjects.find((p) => p.output.videoUrl)?.output.videoUrl ?? "";
  const projectCoverUrl = linkedProjects.find((p) => p.output.coverUrl)?.output.coverUrl ?? "";
  const videoUrl = safeHttpUrl(meta.videoUrl) || safeHttpUrl(projectVideoUrl);
  const coverUrl = safeHttpUrl(meta.coverUrl) || safeHttpUrl(projectCoverUrl);
  const videoFromProject = !safeHttpUrl(meta.videoUrl) && Boolean(safeHttpUrl(projectVideoUrl));

  const selectedChannels = CHANNELS.filter(({ id }) => meta.channels[id].selected);
  const allSelectedPosted =
    selectedChannels.length > 0 &&
    selectedChannels.every(({ id }) => meta.channels[id].state === "postado");
  const anyManualPosted = selectedChannels.some(
    ({ id }) => meta.channels[id].state === "postado" && meta.channels[id].manual,
  );

  const markChannel = (channelId: ChannelId, state: ChannelPostState) => {
    onPatchChannel(channelId, {
      state,
      manual: true,
      confirmedAt: state === "postado" ? new Date().toISOString() : null,
    });
  };

  const suggestPeak = () => {
    const slot = nextPeakSlot();
    onPatchMeta({ date: slot.date, time: slot.time });
  };


  /* ----- Publicação via Upload-Post (POST /api/upload-post) ----- */
  const selectedChannelIds = selectedChannels.map(({ id }) => id);
  const anyChannelError = selectedChannels.some(({ id }) => meta.channels[id].state === "erro");
  const uploadJob = (content.pipeline?.jobs ?? []).find(
    (j) => j.type === "upload-post" && j.status !== "cancelado",
  );
  const uploadAlreadySent = Boolean(
    uploadJob && ["processando", "agendado", "concluido"].includes(uploadJob.status),
  );
  const canPublish =
    Boolean(meta.packageApprovedAt) && Boolean(videoUrl) && !meta.isManual && !uploadAlreadySent;

  /** Aprovar/ajustar/desfazer pelo servidor — é ele quem enfileira o resto. */
  const callFlow = async (action: "approve" | "undo" | "request-adjustment") => {
    if (flowBusy) return;
    if (action === "request-adjustment" && !adjustmentNote.trim()) {
      setFlowMsg("Escreva o que precisa ajustar — sua observação volta com o projeto para a fila do agente.");
      return;
    }
    setFlowBusy(action === "request-adjustment" ? "adjust" : action);
    setFlowMsg("");
    try {
      const res = await fetch("/api/pipeline/approval", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminTokenHeaders() },
        body: JSON.stringify({
          action,
          contentId: content.id,
          channels: selectedChannelIds,
          date: meta.date,
          time: meta.time,
          caption: captionDraft,
          captionByChannel: meta.captionByChannel,
          note: adjustmentNote.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        notes?: string[];
        editor?: string;
        trigger?: { ok?: boolean; error?: string } | null;
      };
      if (!res.ok) {
        setFlowMsg(data.error ?? `O servidor recusou (${res.status}). Nada foi disparado.`);
        return;
      }
      setFlowMsg(
        action === "approve"
          ? `✅ Pacote aprovado e próximos passos disparados. ${(data.notes ?? []).join(" ")}`
          : action === "request-adjustment"
            ? data.editor === "claude"
              ? data.trigger?.ok
                ? "↩️ Ajuste registrado e enviado ao Claude: ele corrige, o revisor confere e a versão nova volta para sua aprovação."
                : `⚠️ Ajuste registrado, mas o gatilho do Claude falhou: ${data.trigger?.error ?? "sem resposta"}. Use "Editar com Claude" para disparar de novo.`
              : "↩️ Ajuste registrado: o projeto voltou para a fila e o vigia acorda o agente para corrigir — você não precisa chamar no chat. A versão nova passa pelo revisor antes de voltar para sua aprovação."
            : "Aprovação desfeita e próximos passos cancelados.",
      );
      if (action === "request-adjustment") setAdjustmentNote("");
      await onFlowDone?.();
    } catch {
      setFlowMsg("Não consegui falar com o servidor agora — nada foi aprovado/disparado. Tente de novo quando a conexão voltar.");
    } finally {
      setFlowBusy("");
    }
  };

  const applyUploadPostResult = (
    data: {
      requestId?: string;
      channels?: Partial<Record<ChannelId, { state?: string; url?: string; message?: string; error?: string }>>;
    },
    fallbackNote: string,
  ) => {
    const now = new Date().toISOString();
    const nextChannels = { ...meta.channels };
    const lines: string[] = [];
    for (const id of selectedChannelIds) {
      const result = data.channels?.[id];
      if (!result?.state) continue;
      const mapped: ChannelPostState =
        result.state === "postado"
          ? "postado"
          : result.state === "agendado" || result.state === "processando"
            ? "agendado"
            : result.state === "erro"
              ? "erro"
              : "nao-postado";
      nextChannels[id] = {
        ...nextChannels[id],
        state: mapped,
        manual: false,
        url: safeHttpUrl(result.url ?? "") || nextChannels[id].url,
        confirmedAt: mapped === "postado" ? now : nextChannels[id].confirmedAt,
      };
      const label =
        result.state === "processando"
          ? "processando (amarelo até confirmar)"
          : CHANNEL_STATE_LABEL[mapped].toLowerCase();
      lines.push(
        `${CHANNEL_SHORT[id]}: ${label}${result.message || result.error ? ` — ${result.message || result.error}` : ""}`,
      );
    }
    const note = lines.length ? lines.join(" · ") : fallbackNote;
    onPatchMeta({
      channels: nextChannels,
      uploadPostRequestId: data.requestId || meta.uploadPostRequestId || "",
      uploadPostNote: note,
      uploadPostAt: now,
    });
    setPublishMsg(note);
  };

  const callUploadPost = async (action: "post" | "schedule" | "status" | "retry") => {
    if (publishBusy) return;
    if (selectedChannelIds.length === 0) {
      setPublishMsg("Selecione pelo menos um canal acima antes de postar.");
      return;
    }
    let scheduledAt: string | undefined;
    if (action === "schedule") {
      if (!meta.date || !meta.time) {
        setPublishMsg("Para agendar, preencha data e hora acima (ou toque em “Sugerir pico do público”).");
        return;
      }
      const when = new Date(`${meta.date}T${meta.time}:00`);
      if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
        setPublishMsg("A data/hora do agendamento precisa estar no futuro — ajuste acima e tente de novo.");
        return;
      }
      scheduledAt = when.toISOString();
    }
    setPublishBusy(action);
    setPublishMsg("");
    try {
      const res = await fetch("/api/upload-post", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminTokenHeaders() },
        body: JSON.stringify({
          action,
          contentId: content.id,
          videoUrl,
          title: content.title,
          caption: captionDraft,
          channels: selectedChannelIds,
          ...(scheduledAt ? { scheduledAt } : {}),
          ...(meta.uploadPostRequestId ? { requestId: meta.uploadPostRequestId } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        configured?: boolean;
        requestId?: string;
        channels?: Partial<Record<ChannelId, { state?: string; url?: string; message?: string; error?: string }>>;
        note?: string;
        message?: string;
        error?: string;
      };
      if (res.status === 409 || data.configured === false) {
        // Sem chave no servidor: nada foi postado; marcação manual continua valendo.
        setPublishMsg(
          `Upload-Post não conectado no servidor${data.note || data.message ? ` — ${data.note || data.message}` : ""}. ` +
            "Nada foi postado automaticamente e os estados acima não mudaram: siga com a marcação manual " +
            "ou conecte na aba MCP/Integração (passo a passo pelo celular) e tente de novo.",
        );
        return;
      }
      if (!res.ok) {
        setPublishMsg(
          res.status === 401 || res.status === 403
            ? "O servidor recusou a escrita (senha do painel). Salve o token do painel na aba MCP/Integração, neste aparelho, e tente de novo. Nada foi postado."
            : `O servidor respondeu erro (${res.status})${data.error || data.message ? `: ${data.error || data.message}` : ""}. Nada foi confirmado — confira os canais acima e tente de novo.`,
        );
        return;
      }
      applyUploadPostResult(
        data,
        action === "schedule"
          ? "Agendamento enviado ao Upload-Post. Toque em “Atualizar confirmação” para ver o estado por canal."
          : "Pedido enviado ao Upload-Post. Toque em “Atualizar confirmação” para ver o estado por canal.",
      );
    } catch {
      setPublishMsg(
        "Não consegui falar com o servidor do painel agora (rede). Nada foi confirmado — os estados acima não mudaram; tente de novo quando a conexão voltar.",
      );
    } finally {
      setPublishBusy("");
    }
  };

  const driveUrl = content.driveUrl ? safeHttpUrl(content.driveUrl) : "";
  const sourceUrl = content.sourceUrl ? safeHttpUrl(content.sourceUrl) : "";

  return (
    <div className="modal-sheet" role="dialog" aria-modal="true" aria-label={`Detalhe de ${content.title}`}>
      <div className="modal-head">
        <div>
          <div className="badges-row" style={{ marginTop: 0, marginBottom: 8 }}>
            <CategoryBadge category={content.category} />
            <StatusBadge status={content.status} />
            <span className="badge" style={{ border: "1px solid var(--line-strong)" }}>
              Coluna: {column.label}
            </span>
            {content.ctaKeyword && (
              <span className="badge cta-badge">Comenta {content.ctaKeyword}</span>
            )}
          </div>
          <h2 style={{ marginBottom: 4 }}>{content.title}</h2>
          {content.hook && <p className="section-sub" style={{ margin: 0 }}>{content.hook}</p>}
        </div>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Fechar detalhe">
          ×
        </button>
      </div>

      <h3 className="subsection-title" style={{ marginTop: 16 }}>Andamento</h3>
      <PipelineTimeline content={content} />

      <div className="detail-grid" style={{ marginTop: 16 }}>
        {/* ---------- Vídeo e capa ---------- */}
        <div>
          <h3 className="subsection-title">Vídeo</h3>
          <div className="video-frame">
            {videoUrl && isPlayableVideo(videoUrl) ? (
              <video controls playsInline preload="metadata" src={videoUrl} poster={coverUrl || undefined} />
            ) : videoUrl ? (
              <div className="video-empty">
                <p>URL de vídeo anexada, mas ela não é um arquivo .mp4 direto para tocar aqui.</p>
                <p>
                  <a href={videoUrl} target="_blank" rel="noreferrer">
                    Abrir vídeo
                  </a>
                </p>
              </div>
            ) : coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl} alt={`Capa de ${content.title}`} />
            ) : (
              <div className="video-empty">
                Vídeo ainda não anexado — edite pelo Editor de Vídeos ou cole a URL abaixo.
              </div>
            )}
          </div>
          {videoFromProject && (
            <p className="hint">Vídeo vindo do projeto de edição ligado a este conteúdo.</p>
          )}
          {!videoUrl && linkedProjects.length > 0 && (
            <p className="hint">
              Há um projeto de edição ligado a este conteúdo (
              {PROJECT_STATUS_LABEL[linkedProjects[0].status]}), mas ele ainda não entregou vídeo.
            </p>
          )}
          {!videoUrl && coverUrl && <p className="hint">Mostrando a capa — o vídeo ainda não foi anexado.</p>}

          <div className="field-grid" style={{ marginTop: 14 }}>
            <label className="wide">
              URL do vídeo (.mp4)
              <input
                type="url"
                inputMode="url"
                placeholder="https://…/video.mp4"
                value={meta.videoUrl}
                onChange={(e) => onPatchMeta({ videoUrl: e.target.value })}
              />
            </label>
            <label className="wide">
              URL da capa
              <input
                type="url"
                inputMode="url"
                placeholder="https://…/capa.jpg"
                value={meta.coverUrl}
                onChange={(e) => onPatchMeta({ coverUrl: e.target.value })}
              />
            </label>
          </div>
          <div className="row-actions" style={{ marginTop: 14 }}>
            <button type="button" className="btn btn-primary" onClick={() => onEditVideo(content.id)}>
              Editar vídeo
            </button>
          </div>
        </div>

        {/* ---------- Agenda e canais ---------- */}
        <div>
          <h3 className="subsection-title">Data e hora</h3>
          <div className="field-grid">
            <label>
              Data
              <input
                type="date"
                value={meta.date}
                onChange={(e) => onPatchMeta({ date: e.target.value })}
              />
            </label>
            <label>
              Hora
              <input
                type="time"
                value={meta.time}
                onChange={(e) => onPatchMeta({ time: e.target.value })}
              />
            </label>
          </div>
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={suggestPeak}>
              Sugerir pico do público
            </button>
          </div>
          <p className="hint">
            Seu pico é segunda-feira, das 18h às 21h. O botão preenche a próxima segunda às 18:30
            — ajuste se quiser outro horário.
          </p>

          <h3 className="subsection-title spaced">Canais</h3>
          <div className="note" style={{ marginBottom: 14 }}>
            Se o Upload-Post estiver conectado, a confirmação de cada canal vem dele (botões
            &ldquo;Postar agora&rdquo;/&ldquo;Agendar&rdquo; abaixo, com o pacote aprovado e o
            vídeo anexado). Se não estiver, marque o estado de cada canal na mão — fica com o
            selo &ldquo;manual&rdquo; e nada é postado sozinho.
          </div>

          <div style={{ display: "grid", gap: 12 }}>
            {CHANNELS.map(({ id, name, format }) => {
              const channel = meta.channels[id];
              const postUrl = safeHttpUrl(channel.url);
              return (
                <div key={id} className="script-box" style={{ marginTop: 0 }}>
                  <div
                    className="row-actions"
                    style={{ justifyContent: "space-between", alignItems: "flex-start" }}
                  >
                    <div>
                      <strong>{name}</strong>
                      <div className="hint" style={{ marginTop: 2 }}>{format}</div>
                    </div>
                    <button
                      type="button"
                      className={`toggle-btn${channel.selected ? " selected" : ""}`}
                      aria-pressed={channel.selected}
                      onClick={() => onPatchChannel(id, { selected: !channel.selected })}
                    >
                      {channel.selected ? "Canal selecionado" : "Selecionar canal"}
                    </button>
                  </div>

                  <div className="row-actions" style={{ marginTop: 12 }}>
                    <span className={`channel-pill ${channel.selected ? channel.state : "off"}`}>
                      <span className="dot" aria-hidden="true" />
                      {channel.selected ? CHANNEL_STATE_LABEL[channel.state] : "Não selecionado"}
                    </span>
                    {channel.selected && channel.manual && (
                      <span className="badge cta-badge">manual</span>
                    )}
                    {channel.selected && channel.state === "postado" && channel.confirmedAt && (
                      <span className="hint" style={{ margin: 0 }}>
                        {channel.manual ? "Marcado manualmente em " : "Confirmado em "}
                        {formatMarkedAt(channel.confirmedAt)}
                      </span>
                    )}
                  </div>

                  <label className="form-label" style={{ marginTop: 12 }}>
                    URL do post
                    <input
                      type="url"
                      inputMode="url"
                      placeholder="Cole o link depois de postar"
                      value={channel.url}
                      onChange={(e) => onPatchChannel(id, { url: e.target.value })}
                    />
                  </label>
                  {postUrl && (
                    <p className="hint">
                      <a href={postUrl} target="_blank" rel="noreferrer">
                        Abrir post no {CHANNEL_SHORT[id]}
                      </a>
                    </p>
                  )}

                  <div className="row-actions" style={{ marginTop: 12 }}>
                    <button
                      type="button"
                      className="btn"
                      disabled={!channel.selected || channel.state === "postado"}
                      onClick={() => markChannel(id, "postado")}
                    >
                      Marcar postado (manual)
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={!channel.selected || channel.state === "nao-postado"}
                      onClick={() => markChannel(id, "nao-postado")}
                    >
                      Marcar não postado
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={!channel.selected || channel.state === "agendado"}
                      onClick={() => markChannel(id, "agendado")}
                    >
                      Marcar agendado
                    </button>
                  </div>
                  {!channel.selected && (
                    <p className="hint">Selecione o canal para marcar o estado dele.</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ---------- Relatório do agente revisor (gate) ---------- */}
      <h3 className="subsection-title spaced">Revisão do agente revisor</h3>
      <ReviewReport review={content.review} gate={content.reviewGate} currentVideoUrl={videoUrl} />

      {/* ---------- Legenda ---------- */}
      <h3 className="subsection-title spaced">Legenda do post</h3>
      <label className="form-label">
        Legenda principal
        <textarea
          rows={6}
          value={captionDraft}
          onChange={(e) => {
            setCaptionDraft(e.target.value);
            setCaptionSaved(false);
          }}
        />
      </label>
      <div className="row-actions" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={captionDraft === content.caption}
          onClick={() => {
            onPatchCaption(content.id, captionDraft);
            setCaptionSaved(true);
          }}
        >
          Salvar legenda
        </button>
        <span className="hint" style={{ margin: 0 }}>
          {captionSaved && captionDraft === content.caption
            ? "Legenda salva."
            : `${captionDraft.length} caracteres`}
        </span>
      </div>

      <details className="techniques">
        <summary>Legenda adaptada por canal (opcional)</summary>
        <p className="hint" style={{ marginTop: 10 }}>
          Se deixar vazio, vale a legenda principal. O que você escrever aqui salva automaticamente
          neste aparelho.
        </p>
        <div style={{ display: "grid", gap: 13, marginTop: 12 }}>
          {CHANNELS.map(({ id, name }) => (
            <label key={id} className="form-label">
              {name}
              <textarea
                rows={3}
                placeholder={`Versão da legenda para o ${CHANNEL_SHORT[id]} (opcional)`}
                value={meta.captionByChannel[id] ?? ""}
                onChange={(e) =>
                  onPatchMeta({
                    captionByChannel: { ...meta.captionByChannel, [id]: e.target.value },
                  })
                }
              />
            </label>
          ))}
        </div>
      </details>

      {/* ---------- Roteiro e DM ---------- */}
      <details className="techniques">
        <summary>Roteiro{content.dm ? " e DM da palavra-chave" : ""}</summary>
        <div className="script-box">
          <section>
            <h4>Roteiro</h4>
            <pre>{content.script || "Roteiro ainda não preenchido."}</pre>
          </section>
          {content.dm && (
            <section>
              <h4>DM{content.ctaKeyword ? ` — palavra-chave ${content.ctaKeyword}` : ""}</h4>
              <pre>{content.dm}</pre>
            </section>
          )}
          {content.sourceHandle && (
            <section>
              <h4>Fonte</h4>
              <pre>{content.sourceHandle}</pre>
            </section>
          )}
        </div>
      </details>

      {/* ---------- Aprovação final que dispara o resto ---------- */}
      {column.id === "aprovacao" && (
        <div className="note" style={{ marginTop: 18 }}>
          <p style={{ marginBottom: 10 }}>
            <strong>Aprovação final do pacote:</strong> confira o vídeo, a capa e a legenda acima,
            ajuste data/hora e canais, e aprove.{" "}
            {meta.packageApprovedAt
              ? `Pacote aprovado em ${new Date(meta.packageApprovedAt).toLocaleString("pt-BR")} e próximos passos já disparados (veja os jobs em Andamento). Aprovar de novo não duplica postagem nem campanha.`
              : "Ao aprovar, o resto anda sozinho: a campanha do OpenReply é enfileirada pronta para importar/ativar e a postagem é disparada ou agendada no Upload-Post quando ele estiver conectado. Sem conexão, fica enfileirado aguardando — nada é fingido como postado."}
          </p>
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={Boolean(flowBusy)}
              onClick={() => void callFlow("approve")}
            >
              {flowBusy === "approve"
                ? "Aprovando e disparando…"
                : meta.packageApprovedAt
                  ? "Aprovar de novo / disparar o que falta"
                  : "✅ Aprovar e disparar próximos passos"}
            </button>
            {meta.packageApprovedAt && (
              <button
                type="button"
                className="btn"
                disabled={Boolean(flowBusy)}
                onClick={() => void callFlow("undo")}
              >
                {flowBusy === "undo" ? "Desfazendo…" : "Desfazer aprovação"}
              </button>
            )}
          </div>
          <label className="form-label" style={{ marginTop: 14 }}>
            Pedir ajuste (volta para a fila do agente)
            <textarea
              rows={3}
              value={adjustmentNote}
              onChange={(e) => setAdjustmentNote(e.target.value)}
              placeholder="Ex.: a cena final ficou vazia, preenche o quadro e desce a legenda"
            />
          </label>
          <div className="row-actions" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn"
              disabled={Boolean(flowBusy) || !adjustmentNote.trim()}
              onClick={() => void callFlow("request-adjustment")}
            >
              {flowBusy === "adjust" ? "Enviando ajuste…" : "↩️ Pedir ajuste e voltar para produção"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (window.confirm(`Mandar "${content.title}" para o CLAUDE editar? O gatilho dispara a edição no PC e o vídeo volta para Em aprovação.`))
                  onSetStatus(content.id, "a-gravar", "claude");
              }}
            >
              🤖 Editar com Claude
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (window.confirm(`Mandar "${content.title}" para o CLAUDE editar no estilo ARQUIVO EDITORIAL (Método 05)?`))
                  onSetStatus(content.id, "a-gravar", "claude", "arquivo-editorial");
              }}
            >
              🗞️ Claude · Arquivo Editorial
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (window.confirm(`Mandar "${content.title}" para o MUSE editar?`)) onSetStatus(content.id, "a-gravar", "muse");
              }}
            >
              Editar com Muse
            </button>
            <button type="button" className="btn" onClick={() => onEditVideo(content.id)}>
              Abrir no editor
            </button>
          </div>
          {flowMsg && (
            <p className="hint" role="status" style={{ marginTop: 10, overflowWrap: "anywhere" }}>
              {flowMsg}
            </p>
          )}
        </div>
      )}

      {/* ---------- Postar nos canais (Upload-Post) ---------- */}
      <div className="note" style={{ marginTop: 18 }}>
        <p style={{ marginBottom: 10 }}>
          <strong>Postar nos canais:</strong>{" "}
          {meta.isManual
            ? "vídeo de template segue a trilha manual — você mesmo posta no app para escolher a música, e marca o estado de cada canal acima. O Upload-Post não entra aqui."
            : !meta.packageApprovedAt
              ? "aprove o pacote final (vídeo + capa + legenda) para liberar a postagem. Sem aprovação, nenhum botão posta nada."
              : !videoUrl
                ? "pacote aprovado, mas ainda falta o vídeo: anexe a URL do .mp4 acima (ou entregue pelo Editor) para liberar “Postar agora” e “Agendar”."
                : `pacote aprovado e vídeo anexado — posta ou agenda nos canais selecionados (${selectedChannels.map(({ id }) => CHANNEL_SHORT[id]).join(", ") || "nenhum selecionado"}) com a legenda principal acima. Se o Upload-Post não estiver conectado no servidor, a resposta avisa na hora e nada é postado.`}
        </p>
        {(canPublish || meta.uploadPostRequestId) && (
          <div className="row-actions">
            {canPublish && (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={Boolean(publishBusy) || selectedChannelIds.length === 0}
                  onClick={() => void callUploadPost("post")}
                >
                  {publishBusy === "post" ? "Postando…" : "Postar agora nos canais"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={Boolean(publishBusy) || selectedChannelIds.length === 0}
                  onClick={() => void callUploadPost("schedule")}
                >
                  {publishBusy === "schedule" ? "Agendando…" : "Agendar"}
                </button>
              </>
            )}
            {meta.uploadPostRequestId && (
              <button
                type="button"
                className="btn"
                disabled={Boolean(publishBusy)}
                onClick={() => void callUploadPost("status")}
              >
                {publishBusy === "status" ? "Atualizando…" : "Atualizar confirmação"}
              </button>
            )}
            {meta.uploadPostRequestId && anyChannelError && (
              <button
                type="button"
                className="btn"
                disabled={Boolean(publishBusy)}
                onClick={() => void callUploadPost("retry")}
              >
                {publishBusy === "retry" ? "Repetindo…" : "Repetir canais com erro"}
              </button>
            )}
          </div>
        )}
        {canPublish && (
          <p className="hint">
            “Agendar” usa a data e a hora preenchidas acima. Verde = postado, amarelo =
            agendado/processando, vermelho = erro/não postado — sempre pela resposta real do
            Upload-Post, nunca por chute. A marcação manual de cada canal continua disponível
            como reserva.
          </p>
        )}
        {(publishMsg || meta.uploadPostNote) && (
          <p className="hint" role="status" style={{ overflowWrap: "anywhere" }}>
            {publishMsg ||
              `Última confirmação do Upload-Post${meta.uploadPostAt ? ` em ${formatMarkedAt(meta.uploadPostAt)}` : ""}: ${meta.uploadPostNote}`}
          </p>
        )}
        {meta.uploadPostRequestId && (
          <p className="hint" style={{ overflowWrap: "anywhere" }}>
            Pedido no Upload-Post: <code>{meta.uploadPostRequestId}</code> (guardado neste
            aparelho para “Atualizar confirmação”).
          </p>
        )}
      </div>

      {/* ---------- Sugestão e ações ---------- */}
      {allSelectedPosted && content.status !== "postado" && (
        <div className="note" style={{ marginTop: 18 }}>
          <p style={{ marginBottom: 10 }}>
            Os {selectedChannels.length}{" "}
            {selectedChannels.length === 1 ? "canal selecionado está" : "canais selecionados estão"}{" "}
            marcados como postados
            {anyManualPosted ? " (marcação manual, sem confirmação do Upload-Post)" : ""}. Quer
            mover este conteúdo para a coluna Postado?
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onSetStatus(content.id, "postado")}
          >
            Mover para Postado
          </button>
        </div>
      )}
      {content.status === "postado" && !allSelectedPosted && selectedChannels.length > 0 && (
        <div className="note" style={{ marginTop: 18 }}>
          Este conteúdo está na coluna Postado, mas nem todo canal selecionado está marcado como
          postado — confira os canais acima.
        </div>
      )}

      <div className="row-actions" style={{ marginTop: 20 }}>
        {previousColumn && (
          <button
            type="button"
            className="btn"
            onClick={() => onSetStatus(content.id, previousColumn.targetStatus)}
          >
            Voltar para {previousColumn.label}
          </button>
        )}
        {nextColumn &&
          (nextColumn.id === "aprovacao" && content.reviewGate !== "aprovado" ? (
            <span className="hint" style={{ margin: 0 }}>
              🔎 Só entra em Em aprovação com veredito aprovado do agente revisor — o gate segura
              o pacote em Em revisão até lá.
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onSetStatus(content.id, nextColumn.targetStatus)}
            >
              Avançar para {nextColumn.label}
            </button>
          ))}
        {driveUrl && (
          <a className="btn" href={driveUrl} target="_blank" rel="noreferrer">
            Abrir no Drive
          </a>
        )}
        {sourceUrl && (
          <a className="btn" href={sourceUrl} target="_blank" rel="noreferrer">
            Abrir fonte
          </a>
        )}
        <button type="button" className="btn" onClick={onClose}>
          Fechar
        </button>
      </div>
      <p className="hint">
        Status atual: {STATUSES[content.status].label} (coluna {column.label}). Avançar/voltar
        muda o status real do conteúdo. Data, hora, canais e URLs ficam salvos neste aparelho até
        a persistência durável (Fase 2).
      </p>
    </div>
  );
}
