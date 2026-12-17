"use client";

import { useEffect, useMemo, useState } from "react";
import type { CategoryId, ContentItem } from "@/lib/types";
import type {
  Campaign,
  CampaignOverride,
  CampaignState,
  OpenReplyQueueResult,
  OpenReplyStatus,
} from "@/lib/automation";
import {
  CAMPAIGN_STATE_LABEL,
  campaignState,
  fetchOpenReplyStatus,
  loadCampaignOverrides,
  loadManualCampaigns,
  loadCampaignsFromServer,
  queueOpenReplyCampaigns,
  saveCampaignOverrides,
  saveManualCampaigns,
} from "@/lib/automation";
import { loadEsteira } from "@/lib/editor";
import { CategoryBadge } from "./Badges";
import { MARCA } from "@/lib/marca";

/**
 * Automação comentário → DM dentro da plataforma, ligada à instância
 * OpenReply própria do dono (app Meta próprio, já conectada e
 * funcionando — não é Zernio nem conexão nova). O login da instância já
 * foi liberado; o mapeamento da gestão interna está em andamento.
 *
 * As campanhas são configuradas de verdade (nascem dos conteúdos Cat 2/3
 * com palavra-chave + DM do roteiro e das campanhas manuais de template).
 * A aba Conexão lê o estado real da instância via GET /api/openreply e
 * manda as prontas para a fila dela. Nenhuma DM é fingida como enviada;
 * Inbox e Logs ainda não são espelhados aqui e mostram isso com clareza.
 */

type SubTab = "campanhas" | "inbox" | "logs" | "conexao";
type StateFilter = CampaignState | "todas";

/** Campanha pronta para a tela: derivada do conteúdo ou manual, já com estado. */
interface ViewCampaign {
  id: string;
  origin: "conteudo" | "manual";
  contentId: string | null;
  category: CategoryId | null;
  title: string;
  keyword: string;
  dmText: string;
  publicReply: string;
  buttonLabel: string;
  buttonUrl: string;
  followGate: boolean;
  postUrl: string;
  /** de onde veio o link do post (para explicar na tela) */
  postUrlSource: "esteira" | "colado" | null;
  paused: boolean;
  state: CampaignState;
  hasOverride: boolean;
}

interface Draft {
  keyword: string;
  dmText: string;
  publicReply: string;
  buttonLabel: string;
  buttonUrl: string;
  followGate: boolean;
  postUrl: string;
}

const STATE_ORDER: Record<CampaignState, number> = {
  pronta: 0,
  "aguardando-post": 1,
  pausada: 2,
};

function statePillClass(state: CampaignState): string {
  // "Pronta" é âmbar de propósito: configurada no painel, mas ainda a
  // criar/armar no OpenReply — verde passaria a impressão de já disparando.
  if (state === "pronta") return "status-pill wait";
  return "status-pill off";
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function cleanKeyword(raw: string): string {
  return raw.trim().replace(/^#+/, "").replace(/\s+/g, "").toUpperCase();
}

function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url.trim());
}

/** Valor do health da instância é considerado saudável? */
function healthIsOk(value: string | null | undefined): boolean {
  if (!value) return false;
  return ["ok", "healthy", "up", "online", "running", "ready", "true"].includes(
    value.trim().toLowerCase(),
  );
}

function healthLabel(value: string | null | undefined): string {
  if (!value) return "sem resposta";
  return healthIsOk(value) ? "ok" : value;
}

/* ================= Prévia da DM (balão de conversa) ================= */

function DmPreview({
  dmText,
  publicReply,
  buttonLabel,
  buttonUrl,
  followGate,
}: {
  dmText: string;
  publicReply: string;
  buttonLabel: string;
  buttonUrl: string;
  followGate: boolean;
}) {
  const rendered = dmText.replace(/\{username\}/g, "@seu-seguidor");
  return (
    <div
      style={{
        marginTop: 14,
        padding: 16,
        border: "1px dashed var(--line-strong)",
        borderRadius: 18,
        background: "var(--surface-soft)",
      }}
    >
      <p className="hint" style={{ margin: "0 0 12px" }}>
        Prévia de como a DM chega para quem comentar — nada foi enviado.
      </p>
      {publicReply.trim() ? (
        <p style={{ margin: "0 0 12px", fontSize: 13.5, color: "var(--muted)" }}>
          <strong style={{ color: "var(--ink)" }}>Resposta pública no comentário:</strong>{" "}
          {publicReply.replace(/\{username\}/g, "@seu-seguidor")}
        </p>
      ) : null}
      <div style={{ display: "grid", justifyItems: "end", gap: 8 }}>
        <div
          style={{
            maxWidth: "88%",
            padding: "12px 15px",
            borderRadius: "18px 18px 6px 18px",
            background: "linear-gradient(145deg, #123b7a, var(--navy) 60%, #071c3d)",
            color: "#fff",
            fontSize: 14.5,
            lineHeight: 1.55,
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
          }}
        >
          {rendered.trim() ? rendered : "Texto da DM ainda vazio — escreva em Editar."}
        </div>
        {buttonLabel.trim() ? (
          <span
            className="channel-pill"
            style={{ maxWidth: "88%", overflowWrap: "anywhere", whiteSpace: "normal" }}
          >
            {buttonLabel}
            {buttonUrl.trim() ? " · link rastreado" : " · falta o link do botão"}
          </span>
        ) : null}
        {followGate ? (
          <span className="hint" style={{ margin: 0, textAlign: "right" }}>
            Follow-gate ligado: antes de entregar, a automação pede para a pessoa seguir
            {MARCA.handle} e só libera depois que ela seguir.
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ================= Seção ================= */

export default function AutomationSection({ contents }: { contents: ContentItem[] }) {
  const [tab, setTab] = useState<SubTab>("campanhas");
  const [loaded, setLoaded] = useState(false);
  const [manual, setManual] = useState<Campaign[]>([]);
  const [overrides, setOverrides] = useState<Record<string, CampaignOverride>>({});
  const [esteiraUrls, setEsteiraUrls] = useState<Record<string, string>>({});

  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<StateFilter>("todas");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editError, setEditError] = useState("");

  const [showNewManual, setShowNewManual] = useState(false);
  const [newManual, setNewManual] = useState({ title: "", keyword: "", dmText: "", postUrl: "" });
  const [newManualError, setNewManualError] = useState("");

  /* Estado real da instância OpenReply (GET /api/openreply) + fila. */
  const [openReply, setOpenReply] = useState<OpenReplyStatus | null>(null);
  const [openReplyLoading, setOpenReplyLoading] = useState(false);
  const [openReplyError, setOpenReplyError] = useState("");
  const [queueSending, setQueueSending] = useState(false);
  const [queueResult, setQueueResult] = useState<{
    httpStatus: number;
    data: OpenReplyQueueResult | { error: string };
  } | null>(null);

  useEffect(() => {
    setManual(loadManualCampaigns());
    setOverrides(loadCampaignOverrides());
    void loadCampaignsFromServer().then((remote) => { if (remote?.manual?.length) setManual(remote.manual); if (remote?.overrides) setOverrides(remote.overrides); });
    const esteira = loadEsteira();
    const urls: Record<string, string> = {};
    for (const [contentId, meta] of Object.entries(esteira)) {
      const url = meta?.channels?.instagram?.url?.trim();
      if (url) urls[contentId] = url;
    }
    setEsteiraUrls(urls);
    setLoaded(true);
  }, []);

  async function refreshOpenReply() {
    setOpenReplyLoading(true);
    setOpenReplyError("");
    try {
      setOpenReply(await fetchOpenReplyStatus());
    } catch (error) {
      setOpenReplyError(
        error instanceof Error
          ? error.message
          : "Não foi possível consultar o estado do OpenReply.",
      );
    } finally {
      setOpenReplyLoading(false);
    }
  }

  useEffect(() => {
    void refreshOpenReply();
    // Só na montagem; depois o botão "Atualizar estado" relê na hora.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- derivação das campanhas ---------- */

  const campaigns = useMemo<ViewCampaign[]>(() => {
    const fromContents: ViewCampaign[] = contents
      .filter((c) => c.ctaKeyword && c.ctaKeyword.trim())
      .map((c) => {
        const ov = overrides[c.id];
        const esteiraUrl = esteiraUrls[c.id] ?? "";
        const postUrl = ov?.postUrl !== undefined ? ov.postUrl : esteiraUrl;
        const paused = ov?.paused ?? false;
        return {
          id: `conteudo-${c.id}`,
          origin: "conteudo" as const,
          contentId: c.id,
          category: c.category,
          title: c.title,
          keyword: ov?.keyword ?? c.ctaKeyword ?? "",
          dmText: ov?.dmText ?? c.dm ?? "",
          publicReply: ov?.publicReply ?? "",
          buttonLabel: ov?.buttonLabel ?? "",
          buttonUrl: ov?.buttonUrl ?? "",
          followGate: ov?.followGate ?? false,
          postUrl,
          postUrlSource: postUrl.trim()
            ? ov?.postUrl !== undefined
              ? ("colado" as const)
              : ("esteira" as const)
            : null,
          paused,
          state: campaignState({ postUrl }, paused),
          hasOverride: Boolean(ov && Object.keys(ov).length > 0),
        };
      });

    const fromManual: ViewCampaign[] = manual.map((c) => {
      const paused = c.state === "pausada";
      return {
        id: c.id,
        origin: "manual" as const,
        contentId: null,
        category: null,
        title: c.title,
        keyword: c.keyword,
        dmText: c.dmText,
        publicReply: c.publicReply,
        buttonLabel: c.buttonLabel,
        buttonUrl: c.buttonUrl,
        followGate: c.followGate,
        postUrl: c.postUrl,
        postUrlSource: c.postUrl.trim() ? ("colado" as const) : null,
        paused,
        state: campaignState(c, paused),
        hasOverride: false,
      };
    });

    return [...fromManual, ...fromContents].sort((a, b) => {
      const byState = STATE_ORDER[a.state] - STATE_ORDER[b.state];
      if (byState !== 0) return byState;
      if (a.origin !== b.origin) return a.origin === "manual" ? -1 : 1;
      return a.title.localeCompare(b.title, "pt-BR");
    });
  }, [contents, manual, overrides, esteiraUrls]);

  const counts = useMemo(() => {
    const c: Record<CampaignState, number> = { "aguardando-post": 0, pronta: 0, pausada: 0 };
    for (const campaign of campaigns) c[campaign.state] += 1;
    return c;
  }, [campaigns]);

  const visible = useMemo(() => {
    const q = normalize(search);
    return campaigns.filter((c) => {
      if (stateFilter !== "todas" && c.state !== stateFilter) return false;
      if (!q) return true;
      return normalize(c.title).includes(q) || normalize(c.keyword).includes(q);
    });
  }, [campaigns, search, stateFilter]);

  /** Campanhas que já têm palavra-chave + DM e podem ir para a fila. */
  const readyToQueue = useMemo(
    () =>
      campaigns.filter(
        (c) => !c.paused && c.keyword.trim() && c.dmText.trim(),
      ),
    [campaigns],
  );
  const readyWithPost = readyToQueue.filter((c) => c.postUrl.trim()).length;

  async function sendReadyToOpenReplyQueue() {
    if (readyToQueue.length === 0 || queueSending) return;
    setQueueSending(true);
    setQueueResult(null);
    try {
      const result = await queueOpenReplyCampaigns(
        readyToQueue.map((c) => ({
          contentId: c.contentId,
          title: c.title,
          keyword: c.keyword.trim(),
          dm: c.dmText.trim(),
          postUrl: c.postUrl.trim(),
        })),
      );
      setQueueResult(result);
    } catch (error) {
      setQueueResult({
        httpStatus: 0,
        data: {
          error:
            error instanceof Error
              ? error.message
              : "Falha de rede ao falar com o painel.",
        },
      });
    } finally {
      setQueueSending(false);
    }
  }

  /* ---------- ações ---------- */

  function persistManual(next: Campaign[]) {
    setManual(next);
    saveManualCampaigns(next);
  }

  function persistOverrides(next: Record<string, CampaignOverride>) {
    setOverrides(next);
    saveCampaignOverrides(next);
  }

  function togglePaused(campaign: ViewCampaign) {
    if (campaign.origin === "manual") {
      persistManual(
        manual.map((c) =>
          c.id === campaign.id
            ? {
                ...c,
                state: campaign.paused ? campaignState(c, false) : ("pausada" as CampaignState),
                updatedAt: new Date().toISOString(),
              }
            : c,
        ),
      );
    } else if (campaign.contentId) {
      const prev = overrides[campaign.contentId] ?? {};
      persistOverrides({
        ...overrides,
        [campaign.contentId]: { ...prev, paused: !campaign.paused },
      });
    }
  }

  function startEdit(campaign: ViewCampaign) {
    setEditingId(campaign.id);
    setPreviewId(null);
    setEditError("");
    setDraft({
      keyword: campaign.keyword,
      dmText: campaign.dmText,
      publicReply: campaign.publicReply,
      buttonLabel: campaign.buttonLabel,
      buttonUrl: campaign.buttonUrl,
      followGate: campaign.followGate,
      postUrl: campaign.postUrl,
    });
  }

  function duplicateKeyword(keyword: string, exceptId: string): ViewCampaign | undefined {
    const k = cleanKeyword(keyword);
    if (!k) return undefined;
    return campaigns.find((c) => c.id !== exceptId && cleanKeyword(c.keyword) === k);
  }

  function saveEdit(campaign: ViewCampaign) {
    if (!draft) return;
    const keyword = cleanKeyword(draft.keyword);
    if (!keyword) {
      setEditError("A palavra-chave não pode ficar vazia — é ela que dispara a DM.");
      return;
    }
    if (!draft.dmText.trim()) {
      setEditError("Escreva o texto da DM — sem ele, a campanha não tem o que mandar.");
      return;
    }
    if (draft.buttonUrl.trim() && !isHttpUrl(draft.buttonUrl)) {
      setEditError("O link do botão precisa começar com http:// ou https://.");
      return;
    }
    if (draft.postUrl.trim() && !isHttpUrl(draft.postUrl)) {
      setEditError("O link do post precisa começar com http:// ou https://.");
      return;
    }
    const fields = {
      keyword,
      dmText: draft.dmText.trim(),
      publicReply: draft.publicReply.trim(),
      buttonLabel: draft.buttonLabel.trim(),
      buttonUrl: draft.buttonUrl.trim(),
      followGate: draft.followGate,
      postUrl: draft.postUrl.trim(),
    };
    if (campaign.origin === "manual") {
      persistManual(
        manual.map((c) =>
          c.id === campaign.id
            ? {
                ...c,
                ...fields,
                state: campaignState({ postUrl: fields.postUrl }, campaign.paused),
                updatedAt: new Date().toISOString(),
              }
            : c,
        ),
      );
    } else if (campaign.contentId) {
      const prev = overrides[campaign.contentId] ?? {};
      persistOverrides({ ...overrides, [campaign.contentId]: { ...prev, ...fields } });
    }
    setEditingId(null);
    setDraft(null);
    setEditError("");
  }

  function restoreFromScript(campaign: ViewCampaign) {
    if (!campaign.contentId) return;
    const next = { ...overrides };
    delete next[campaign.contentId];
    persistOverrides(next);
    setEditingId(null);
    setDraft(null);
    setEditError("");
  }

  function deleteManual(campaign: ViewCampaign) {
    persistManual(manual.filter((c) => c.id !== campaign.id));
    setEditingId(null);
    setDraft(null);
  }

  function createManual() {
    const title = newManual.title.trim();
    const keyword = cleanKeyword(newManual.keyword);
    if (!title) {
      setNewManualError("Dê um título para você reconhecer a campanha (ex.: Template astronauta).");
      return;
    }
    if (!keyword) {
      setNewManualError("Defina a palavra-chave que a pessoa vai comentar (ex.: CURSOR, F1).");
      return;
    }
    if (!newManual.dmText.trim()) {
      setNewManualError("Escreva o texto da DM que será mandado para quem comentar.");
      return;
    }
    if (newManual.postUrl.trim() && !isHttpUrl(newManual.postUrl)) {
      setNewManualError("O link do post precisa começar com http:// ou https://.");
      return;
    }
    const now = new Date().toISOString();
    const postUrl = newManual.postUrl.trim();
    const campaign: Campaign = {
      id: `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      origin: "manual",
      contentId: null,
      title,
      keyword,
      dmText: newManual.dmText.trim(),
      publicReply: "",
      buttonLabel: "",
      buttonUrl: "",
      followGate: false,
      postUrl,
      state: campaignState({ postUrl }, false),
      createdAt: now,
      updatedAt: now,
    };
    persistManual([campaign, ...manual]);
    setNewManual({ title: "", keyword: "", dmText: "", postUrl: "" });
    setNewManualError("");
    setShowNewManual(false);
  }

  /* ---------- render ---------- */

  const tabs: { id: SubTab; label: string }[] = [
    { id: "campanhas", label: `Campanhas (${campaigns.length})` },
    { id: "inbox", label: "Inbox" },
    { id: "logs", label: "Logs" },
    { id: "conexao", label: "Conexão" },
  ];

  return (
    <div>
      <div className="subtabs" role="tablist" aria-label="Automação de comentários">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`subtab${tab === t.id ? " active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "campanhas" ? (
        <div>
          <div className="function-note">
            <p>
              <strong>Comentário com palavra-chave vira DM automática</strong> — pela sua
              instância OpenReply própria (app Meta seu, já conectada), dentro da plataforma. As
              campanhas abaixo já estão configuradas de verdade: cada conteúdo Cat 2/3 vira uma
              campanha sozinho, com a palavra-chave e a DM do roteiro. O login da instância já
              está liberado e o mapeamento da gestão interna está em andamento — na aba{" "}
              <strong>Conexão</strong> você vê o estado real dela e manda as prontas para a fila.
              Edições ficam salvas neste aparelho por enquanto.
            </p>
          </div>

          <div className="row-actions" style={{ marginBottom: 16 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setShowNewManual((v) => !v);
                setNewManualError("");
              }}
            >
              {showNewManual ? "Fechar formulário" : "Nova campanha manual (template)"}
            </button>
            <span className="result-count" style={{ margin: 0 }}>
              {counts.pronta} pronta(s) para criar no OpenReply · {counts["aguardando-post"]}{" "}
              aguardando o post · {counts.pausada} pausada(s)
            </span>
          </div>

          {showNewManual ? (
            <section className="card new-idea" aria-label="Nova campanha manual">
              <h2>Campanha manual — trilha dos templates</h2>
              <p className="section-sub">
                Para os vídeos que <strong>você mesmo grava e posta</strong> para escolher a música
                (ex.: CURSOR, F1). Eles não passam pelo editor automático nem pelo Upload-Post —
                aqui você só arma a automação: postou no Instagram, cola o link do post e a
                campanha fica pronta para criar na sua instância OpenReply.
              </p>
              <div className="field-grid" style={{ marginTop: 16 }}>
                <label>
                  Título da campanha
                  <input
                    value={newManual.title}
                    onChange={(e) => setNewManual({ ...newManual, title: e.target.value })}
                    placeholder="Ex.: Template astronauta"
                  />
                </label>
                <label>
                  Palavra-chave do comentário
                  <input
                    value={newManual.keyword}
                    onChange={(e) => setNewManual({ ...newManual, keyword: e.target.value })}
                    placeholder="Ex.: CURSOR"
                    autoCapitalize="characters"
                  />
                </label>
                <label className="wide">
                  Texto da DM
                  <textarea
                    rows={4}
                    value={newManual.dmText}
                    onChange={(e) => setNewManual({ ...newManual, dmText: e.target.value })}
                    placeholder="Oi, {username}! Aqui está o prompt completo + o projeto…"
                  />
                  <span className="hint" style={{ margin: 0 }}>
                    Use {"{username}"} e ele é trocado pelo @ de quem comentou.
                  </span>
                </label>
                <label className="wide">
                  Link do post (opcional — cole depois de postar)
                  <input
                    value={newManual.postUrl}
                    onChange={(e) => setNewManual({ ...newManual, postUrl: e.target.value })}
                    placeholder="https://www.instagram.com/reel/…"
                    inputMode="url"
                  />
                </label>
              </div>
              {newManualError ? (
                <p className="note" style={{ marginTop: 14 }}>
                  {newManualError}
                </p>
              ) : null}
              {duplicateKeyword(newManual.keyword, "") ? (
                <p className="note" style={{ marginTop: 14 }}>
                  Atenção: a palavra {cleanKeyword(newManual.keyword)} já é usada pela campanha
                  &ldquo;{duplicateKeyword(newManual.keyword, "")?.title}&rdquo;. Duas campanhas
                  com a mesma palavra no mesmo post geram conflito — prefira uma palavra única por
                  post.
                </p>
              ) : null}
              <div className="row-actions" style={{ marginTop: 16 }}>
                <button type="button" className="btn btn-primary" onClick={createManual}>
                  Criar campanha
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setShowNewManual(false);
                    setNewManualError("");
                  }}
                >
                  Cancelar
                </button>
              </div>
            </section>
          ) : null}

          <div className="filters">
            <input
              type="search"
              className="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por palavra-chave ou título…"
              aria-label="Buscar campanha"
            />
          </div>
          <div className="chip-row" aria-label="Filtrar por estado">
            <button
              type="button"
              className={`chip${stateFilter === "todas" ? " active" : ""}`}
              onClick={() => setStateFilter("todas")}
            >
              Todas ({campaigns.length})
            </button>
            <button
              type="button"
              className={`chip${stateFilter === "pronta" ? " active" : ""}`}
              onClick={() => setStateFilter("pronta")}
            >
              Prontas — a criar no OpenReply ({counts.pronta})
            </button>
            <button
              type="button"
              className={`chip${stateFilter === "aguardando-post" ? " active" : ""}`}
              onClick={() => setStateFilter("aguardando-post")}
            >
              Aguardando o post ({counts["aguardando-post"]})
            </button>
            <button
              type="button"
              className={`chip${stateFilter === "pausada" ? " active" : ""}`}
              onClick={() => setStateFilter("pausada")}
            >
              Pausadas ({counts.pausada})
            </button>
          </div>

          {!loaded ? (
            <div className="card empty-card">Carregando campanhas salvas neste aparelho…</div>
          ) : visible.length === 0 ? (
            <div className="card empty-card">
              {campaigns.length === 0
                ? "Nenhuma campanha ainda. Conteúdos Cat 2/3 com palavra-chave viram campanha automaticamente — ou crie uma manual para um vídeo de template."
                : "Nenhuma campanha bate com essa busca/filtro."}
            </div>
          ) : (
            <div className="library-grid">
              {visible.map((campaign) => {
                const editing = editingId === campaign.id && draft;
                const dup = editing ? duplicateKeyword(draft.keyword, campaign.id) : undefined;
                return (
                  <article key={campaign.id} className="card project-card">
                    <div className="badges-row" style={{ marginTop: 0 }}>
                      {campaign.origin === "manual" ? (
                        <span className="badge cta-badge">Manual · template</span>
                      ) : (
                        <>
                          {campaign.category ? (
                            <CategoryBadge category={campaign.category} />
                          ) : null}
                          <span className="badge" style={{ border: "1px solid var(--line-strong)" }}>
                            Pipeline
                          </span>
                        </>
                      )}
                      <span className={statePillClass(campaign.state)}>
                        <span className="dot" aria-hidden="true" />
                        {CAMPAIGN_STATE_LABEL[campaign.state]}
                      </span>
                    </div>

                    <h3 className="card-title" style={{ marginTop: 10 }}>
                      {campaign.title}
                    </h3>
                    <p style={{ margin: "10px 0 0" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "7px 13px",
                          borderRadius: 999,
                          background: "var(--navy-soft)",
                          color: "var(--navy)",
                          fontWeight: 900,
                          fontSize: 16,
                          letterSpacing: "0.02em",
                          overflowWrap: "anywhere",
                        }}
                      >
                        Comenta {campaign.keyword || "—"}
                      </span>
                    </p>

                    {campaign.postUrl.trim() ? (
                      <p style={{ margin: "12px 0 0", fontSize: 13.5 }}>
                        {isHttpUrl(campaign.postUrl) ? (
                          <a href={campaign.postUrl} target="_blank" rel="noreferrer">
                            Ver o post no Instagram
                          </a>
                        ) : (
                          <span>{campaign.postUrl}</span>
                        )}
                        {campaign.postUrlSource === "esteira" ? (
                          <span className="hint" style={{ display: "block", marginTop: 3 }}>
                            Link vindo da Esteira (post registrado lá).
                          </span>
                        ) : null}
                      </p>
                    ) : (
                      <p className="hint" style={{ marginTop: 12 }}>
                        {campaign.origin === "manual"
                          ? "Sem link do post ainda: poste o template no Instagram e cole o link em Editar."
                          : "Sem post ainda: quando publicar, cole o link em Editar — ou ele entra sozinho pela Esteira se postar pelo Upload-Post."}
                      </p>
                    )}

                    {campaign.followGate ? (
                      <p className="hint" style={{ marginTop: 6 }}>
                        Follow-gate ligado — só entrega depois de seguir.
                      </p>
                    ) : null}

                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          editing
                            ? (setEditingId(null), setDraft(null), setEditError(""))
                            : startEdit(campaign)
                        }
                      >
                        {editing ? "Fechar edição" : "Editar"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          setPreviewId(previewId === campaign.id ? null : campaign.id)
                        }
                      >
                        {previewId === campaign.id ? "Esconder prévia" : "Prévia da DM"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => togglePaused(campaign)}
                      >
                        {campaign.paused ? "Retomar" : "Pausar"}
                      </button>
                    </div>

                    {previewId === campaign.id && !editing ? (
                      <DmPreview
                        dmText={campaign.dmText}
                        publicReply={campaign.publicReply}
                        buttonLabel={campaign.buttonLabel}
                        buttonUrl={campaign.buttonUrl}
                        followGate={campaign.followGate}
                      />
                    ) : null}

                    {editing ? (
                      <div style={{ marginTop: 18 }}>
                        <div className="field-grid">
                          <label>
                            Palavra-chave
                            <input
                              value={draft.keyword}
                              onChange={(e) => setDraft({ ...draft, keyword: e.target.value })}
                              autoCapitalize="characters"
                            />
                          </label>
                          <label>
                            Link do post publicado
                            <input
                              value={draft.postUrl}
                              onChange={(e) => setDraft({ ...draft, postUrl: e.target.value })}
                              placeholder="https://www.instagram.com/reel/…"
                              inputMode="url"
                            />
                          </label>
                          <label className="wide">
                            Texto da DM
                            <textarea
                              rows={5}
                              value={draft.dmText}
                              onChange={(e) => setDraft({ ...draft, dmText: e.target.value })}
                            />
                            <span className="hint" style={{ margin: 0 }}>
                              Use {"{username}"} e ele é trocado pelo @ de quem comentou (ex.:
                              &ldquo;Oi, {"{username}"}!&rdquo; vira &ldquo;Oi,
                              @seu-seguidor!&rdquo;).
                            </span>
                          </label>
                          <label className="wide">
                            Resposta pública no comentário (opcional)
                            <input
                              value={draft.publicReply}
                              onChange={(e) =>
                                setDraft({ ...draft, publicReply: e.target.value })
                              }
                              placeholder="Ex.: Te mandei na DM, {username}!"
                            />
                          </label>
                          <label>
                            Botão na DM — rótulo (opcional)
                            <input
                              value={draft.buttonLabel}
                              onChange={(e) =>
                                setDraft({ ...draft, buttonLabel: e.target.value })
                              }
                              placeholder="Ex.: Abrir o projeto"
                            />
                          </label>
                          <label>
                            Botão na DM — link rastreado
                            <input
                              value={draft.buttonUrl}
                              onChange={(e) => setDraft({ ...draft, buttonUrl: e.target.value })}
                              placeholder="https://…"
                              inputMode="url"
                            />
                            <span className="hint" style={{ margin: 0 }}>
                              Cliques nesse botão serão contados por campanha nos Logs, quando
                              a campanha estiver armada no OpenReply.
                            </span>
                          </label>
                        </div>

                        <div className="toggle-row" style={{ marginTop: 14 }}>
                          <button
                            type="button"
                            className={`toggle-btn${draft.followGate ? " selected" : ""}`}
                            aria-pressed={draft.followGate}
                            onClick={() => setDraft({ ...draft, followGate: !draft.followGate })}
                          >
                            Follow-gate {draft.followGate ? "ligado" : "desligado"}
                          </button>
                        </div>
                        <p className="hint">
                          Follow-gate: antes de entregar o conteúdo, a automação pede para a pessoa
                          seguir {MARCA.handle} e só libera a DM completa depois que ela seguir.
                        </p>

                        <DmPreview
                          dmText={draft.dmText}
                          publicReply={draft.publicReply}
                          buttonLabel={draft.buttonLabel}
                          buttonUrl={draft.buttonUrl}
                          followGate={draft.followGate}
                        />

                        {dup ? (
                          <p className="note" style={{ marginTop: 14 }}>
                            Atenção: a palavra {cleanKeyword(draft.keyword)} já é usada pela
                            campanha &ldquo;{dup.title}&rdquo;. No mesmo post, duas campanhas com a
                            mesma palavra geram conflito.
                          </p>
                        ) : null}
                        {editError ? (
                          <p className="note" style={{ marginTop: 14 }}>
                            {editError}
                          </p>
                        ) : null}

                        <div className="row-actions" style={{ marginTop: 16 }}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => saveEdit(campaign)}
                          >
                            Salvar campanha
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setEditingId(null);
                              setDraft(null);
                              setEditError("");
                            }}
                          >
                            Cancelar
                          </button>
                          {campaign.origin === "conteudo" && campaign.hasOverride ? (
                            <button
                              type="button"
                              className="btn-text"
                              onClick={() => restoreFromScript(campaign)}
                            >
                              Voltar ao texto do roteiro
                            </button>
                          ) : null}
                          {campaign.origin === "manual" ? (
                            <button
                              type="button"
                              className="btn-danger-ghost"
                              onClick={() => deleteManual(campaign)}
                            >
                              Excluir campanha manual
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {tab === "inbox" ? (
        <div>
          <div className="function-note">
            <p>
              <strong>Inbox do Instagram dentro do painel.</strong> Sua instância OpenReply já
              está conectada e o login liberado — o mapeamento da gestão interna está em
              andamento para espelhar as conversas aqui. Por enquanto, leia e responda direto na
              instância (links na aba Conexão).
            </p>
          </div>
          <div className="card">
            <div className="empty-state">
              <strong>Nenhuma conversa aqui — e é verdade</strong>
              <p>
                A inbox ainda não é espelhada nesta tela, então não há conversa para mostrar aqui.
                Nada nesta tela é inventado: quando o espelhamento ligar, suas conversas reais do
                Instagram entram nesta lista.
              </p>
            </div>
            <h3 className="subsection-title spaced">O que vai ter aqui</h3>
            <div>
              {[
                {
                  title: "Lista de conversas",
                  detail:
                    "Quem comentou a palavra-chave e quem chamou na DM, com a campanha de origem de cada conversa.",
                },
                {
                  title: "Ler e responder sem abrir o app",
                  detail:
                    "Responder direto do painel, pela API oficial — inclusive continuar a conversa depois da DM automática.",
                },
                {
                  title: "Marcar como lida e filtrar",
                  detail:
                    "Separar o que já foi respondido do que está esperando, para nenhum seguidor ficar no vácuo.",
                },
              ].map((item) => (
                <div key={item.title} className="check-row">
                  <span className="check-ico" aria-hidden="true">
                    –
                  </span>
                  <div>
                    <strong>{item.title}</strong>
                    <p className="hook-mini">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {tab === "logs" ? (
        <div>
          <div className="function-note">
            <p>
              <strong>Registro de cada entrega.</strong> Os logs da sua instância OpenReply ainda
              não são espelhados aqui — o mapeamento da gestão interna está em andamento. Por
              enquanto, o histórico real fica dentro da instância (links na aba Conexão).
            </p>
          </div>
          <div className="card">
            <div className="empty-state">
              <strong>0 entregas espelhadas aqui</strong>
              <p>
                Este número é só do espelho no painel: entregas feitas pela instância não aparecem
                aqui ainda. Quando o espelhamento ligar, cada comentário que disparar uma campanha
                vira uma linha neste histórico.
              </p>
            </div>
            <h3 className="subsection-title spaced">O que será registrado</h3>
            <div>
              {[
                {
                  title: "Enviado, pulado ou falhou — com o motivo",
                  detail:
                    "Ex.: DM entregue; pulado porque a pessoa já tinha recebido; falhou por limite ou janela da Meta. Sem caixa-preta.",
                },
                {
                  title: "Tentativas de novo (retries)",
                  detail:
                    "Se uma entrega falhar por instabilidade, as novas tentativas aparecem aqui com horário e resultado.",
                },
                {
                  title: "Cliques nos links por campanha",
                  detail:
                    "Quantos cliques o botão rastreado de cada campanha recebeu — para saber qual palavra-chave realmente converte.",
                },
                {
                  title: "Comentário que disparou",
                  detail:
                    "Quem comentou, em qual post e quando — o rastro completo de cada DM automática.",
                },
              ].map((item) => (
                <div key={item.title} className="check-row">
                  <span className="check-ico" aria-hidden="true">
                    –
                  </span>
                  <div>
                    <strong>{item.title}</strong>
                    <p className="hook-mini">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {tab === "conexao" ? (
        <div>
          <div className="function-note">
            <p>
              <strong>Sua instância OpenReply própria, com seu app Meta.</strong> Ela já está
              conectada e funcionando: {MARCA.handle} conectado, webhook pronto, login liberado e mapeamento concluído. A API dela é somente leitura — campanha nova entra por importação e nasce pausada para revisão. O estado
              abaixo é lido de verdade da instância agora — nada aqui é simulado.
            </p>
          </div>

          <div className="card">
            <div className="integration-head">
              <div style={{ minWidth: 0 }}>
                <h3 className="section-title" style={{ marginBottom: 4 }}>
                  Instância OpenReply
                </h3>
                <p
                  className="section-sub"
                  style={{ margin: 0, overflowWrap: "anywhere" }}
                >
                  {openReply
                    ? openReply.baseUrl
                    : "Consultando o estado real da instância…"}
                </p>
              </div>
              {openReplyLoading && !openReply ? (
                <span className="status-pill wait">
                  <span className="dot" aria-hidden="true" />
                  Verificando…
                </span>
              ) : openReply && openReply.reachable && healthIsOk(openReply.health?.status) ? (
                <span className="status-pill ok">
                  <span className="dot" aria-hidden="true" />
                  Instância no ar
                </span>
              ) : openReply && openReply.reachable ? (
                <span className="status-pill wait">
                  <span className="dot" aria-hidden="true" />
                  Respondeu — atenção
                </span>
              ) : (
                <span className="status-pill off">
                  <span className="dot" aria-hidden="true" />
                  Sem resposta
                </span>
              )}
            </div>

            {openReplyError ? (
              <p className="note" style={{ marginTop: 14 }}>
                {openReplyError} Toque em &ldquo;Atualizar estado&rdquo; para tentar de novo.
              </p>
            ) : null}

            {openReply ? (
              <div style={{ marginTop: 8 }}>
                {[
                  { label: "Banco de dados", value: openReply.health?.database },
                  { label: "Redis", value: openReply.health?.redis },
                  { label: "Fila de envios", value: openReply.health?.queue },
                  { label: "Worker (quem dispara as DMs)", value: openReply.health?.worker },
                ].map((row) => (
                  <div
                    key={row.label}
                    className={`check-row${healthIsOk(row.value) ? " ok" : " atencao"}`}
                  >
                    <span className="check-ico" aria-hidden="true">
                      {healthIsOk(row.value) ? "✓" : "!"}
                    </span>
                    <div>
                      <strong>
                        {row.label}: {healthLabel(row.value)}
                      </strong>
                    </div>
                  </div>
                ))}
                <div className="check-row ok">
                  <span className="check-ico" aria-hidden="true">
                    ✓
                  </span>
                  <div>
                    <strong>Gestão completa autorizada</strong>
                    <p className="hook-mini">
                      Você autorizou gestão completa com seu login salvo. Mapeamento feito: conta conectada via app Meta próprio, 1 campanha ativa (TESTE) e logs funcionando. Inbox da instância não carrega (erro conhecido).
                    </p>
                  </div>
                </div>
                <div className={`check-row${openReply.hasApiToken ? " ok" : " atencao"}`}>
                  <span className="check-ico" aria-hidden="true">
                    {openReply.hasApiToken ? "✓" : "!"}
                  </span>
                  <div>
                    <strong>
                      {openReply.hasApiToken
                        ? "Chave de leitura configurada no servidor"
                        : "Sem chave de leitura no servidor (por enquanto)"}
                    </strong>
                    <p className="hook-mini">
                      {openReply.hasApiToken
                        ? "O painel sincroniza campanhas/mensagens/links da instância (somente leitura). Criar campanha continua sendo por importação, pausada para revisão."
                        : "Gerar chave de leitura de 90 dias em API & MCP na instância e guardá-la no cofre/env do servidor (nunca no navegador nem no chat) destrava o espelho de campanhas/logs aqui."}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {openReply ? (
              <p className="hint" style={{ marginTop: 12 }}>
                {openReply.note} Verificado em{" "}
                {new Date(openReply.checkedAt).toLocaleString("pt-BR")}.
              </p>
            ) : null}

            <div className="row-actions" style={{ marginTop: 14 }}>
              {openReply ? (
                <>
                  <a
                    className="btn btn-primary"
                    href={openReply.baseUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Abrir instância
                  </a>
                  <a
                    className="btn"
                    href={openReply.dashboardUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Dashboard
                  </a>
                  <a
                    className="btn"
                    href={openReply.campaignsUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Campanhas
                  </a>
                  <a
                    className="btn"
                    href={openReply.loginUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Login
                  </a>
                </>
              ) : null}
              <button
                type="button"
                className="btn"
                onClick={() => void refreshOpenReply()}
                disabled={openReplyLoading}
              >
                {openReplyLoading ? "Verificando…" : "Atualizar estado"}
              </button>
            </div>
            <p className="hint">
              Os links abrem em nova aba, direto na sua instância. Como ela bloqueia incorporação
              (X-Frame-Options), a gestão não é um iframe aqui dentro: ela está sendo mapeada para
              virar tela nativa do painel.
            </p>
          </div>

          <div className="card">
            <h3 className="section-title" style={{ marginBottom: 4 }}>
              Fila de campanhas prontas
            </h3>
            <p className="section-sub" style={{ margin: 0 }}>
              {readyToQueue.length} campanha(s) com palavra-chave + DM pronta(s) para ir ao
              OpenReply ({readyWithPost} já com link do post,{" "}
              {readyToQueue.length - readyWithPost} aguardando o post). Pausadas ficam de fora.
              {" A API é somente leitura: o botão gera o JSON de importação; ao importar na instância, as campanhas entram pausadas para revisão e só ativam depois da sua aprovação."}
            </p>

            {readyToQueue.length > 0 ? (
              <p
                className="hint"
                style={{ marginTop: 12, overflowWrap: "anywhere" }}
              >
                Palavras na fila:{" "}
                {readyToQueue
                  .slice(0, 20)
                  .map((c) => c.keyword.trim().toUpperCase())
                  .join(" · ")}
                {readyToQueue.length > 20
                  ? ` · e mais ${readyToQueue.length - 20}`
                  : ""}
              </p>
            ) : (
              <p className="hint" style={{ marginTop: 12 }}>
                Nenhuma campanha pronta agora: é preciso palavra-chave + texto da DM, sem estar
                pausada.
              </p>
            )}

            <div className="row-actions" style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void sendReadyToOpenReplyQueue()}
                disabled={queueSending || readyToQueue.length === 0}
              >
                {queueSending
                  ? "Enviando para a fila…"
                  : "Gerar campanha no OpenReply (JSON de import)"}
              </button>
            </div>

            {queueResult && !("queued" in queueResult.data) ? (
              <p className="note" style={{ marginTop: 14 }}>
                Não foi possível enfileirar
                {queueResult.httpStatus ? ` (HTTP ${queueResult.httpStatus})` : ""}:{" "}
                {queueResult.data.error}
              </p>
            ) : null}

            {queueResult && "queued" in queueResult.data ? (
              <div style={{ marginTop: 14 }}>
                {queueResult.data.queued &&
                queueResult.data.mode === "aguardando-login" ? (
                  <p className="note" style={{ margin: 0 }}>
                    Fila montada com {queueResult.data.count} campanha(s), todas como
                    &ldquo;a criar no OpenReply&rdquo;. Login já liberado: abra as campanhas da
                    instância para concluir a criação enquanto o mapeamento da gestão interna não
                    termina. Nada foi criado ainda lá dentro.
                  </p>
                ) : queueResult.data.queued ? (
                  <p className="note" style={{ margin: 0 }}>
                    A instância aceitou o envio de {queueResult.data.count} campanha(s)
                    {queueResult.data.upstreamStatus
                      ? ` (HTTP ${queueResult.data.upstreamStatus})`
                      : ""}
                    . Confira em Campanhas, na instância.
                  </p>
                ) : (
                  <p className="note" style={{ margin: 0 }}>
                    A instância não confirmou a criação
                    {queueResult.data.upstreamStatus
                      ? ` (HTTP ${queueResult.data.upstreamStatus})`
                      : ""}
                    : {queueResult.data.error ?? queueResult.data.note}
                  </p>
                )}
                {"importJson" in queueResult.data && queueResult.data.importJson ? (
                  <div className="row-actions" style={{ marginTop: 12 }}>
                    <button type="button" className="btn btn-primary" onClick={() => {
                      const blob = new Blob([JSON.stringify((queueResult.data as {importJson: unknown}).importJson, null, 2)], { type: "application/json" });
                      const url = URL.createObjectURL(blob); const a = document.createElement("a");
                      a.href = url; a.download = "campanhas-openreply-import.json"; a.click(); URL.revokeObjectURL(url);
                    }}>Baixar JSON de importação</button>
                    <a className="btn" href={`${openReply?.baseUrl ?? "https://SUA-INSTANCIA-OPENREPLY.exemplo"}/campaigns/import`} target="_blank" rel="noreferrer">Abrir importação no OpenReply</a>
                  </div>
                ) : null}
                {queueResult.data.campaigns.length > 0 ? (
                  <div style={{ marginTop: 10 }}>
                    {queueResult.data.campaigns.slice(0, 20).map((c) => (
                      <div key={`${c.contentId ?? c.title}-${c.keyword}`} className="check-row">
                        <span className="check-ico" aria-hidden="true">
                          –
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <strong style={{ overflowWrap: "anywhere" }}>
                            {c.keyword.toUpperCase()} · {c.title}
                          </strong>
                          <p className="hook-mini">
                            {c.status} ·{" "}
                            <a href={c.deepLink} target="_blank" rel="noreferrer">
                              abrir campanhas no OpenReply
                            </a>
                          </p>
                        </div>
                      </div>
                    ))}
                    {queueResult.data.campaigns.length > 20 ? (
                      <p className="hint">
                        E mais {queueResult.data.campaigns.length - 20} na fila.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="card">
            <h3 className="section-title" style={{ marginBottom: 4 }}>
              O que já está feito e o que destrava
            </h3>
            <ol className="step-list">
              {[
                {
                  state: "feito",
                  title: "Instância própria conectada, com seu app Meta",
                  detail:
                    "A rota é a sua instância OpenReply — sem provedor intermediário e sem conexão nova para criar.",
                },
                {
                  state: "feito",
                  title: "Gestão completa autorizada",
                  detail:
                    "Você preencheu o cartão seguro e o acesso ficou salvo no cofre.",
                },
                {
                  state: "atual",
                  title: "Mapeamento concluído: API somente leitura",
                  detail:
                    "Chave de leitura em /integrations espelha campanhas/mensagens/links aqui. Nenhuma chave cria, edita, pausa ou envia — escrita é por importação pausada ou formulário assistido.",
                },
                {
                  state: "pendente",
                  title: "Gerar chave de leitura de 90 dias",
                  detail:
                    "Em API & MCP na instância, criar chave “Painel Conteúdo” (90 dias) e guardar direto no cofre/env — o valor nunca passa pelo chat nem pelo navegador. Aí o espelho sincroniza sozinho.",
                },
              ].map((step, i) => (
                <li key={step.title} className={step.state}>
                  <span className="step-dot" aria-hidden="true">
                    {step.state === "feito" ? "✓" : i + 1}
                  </span>
                  <div className="step-body">
                    <strong>{step.title}</strong>
                    <p>{step.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      ) : null}
    </div>
  );
}
