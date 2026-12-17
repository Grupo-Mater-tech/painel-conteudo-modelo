"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useContentStore } from "@/lib/store";
import {
  CATEGORIES,
  STATUS_ORDER,
  engagement,
  formatNumber,
} from "@/lib/types";
import type { CategoryId, ContentItem, StatusId } from "@/lib/types";
import { ensureProjectForContent, loadEsteira, loadProjects, loadSettings, saveEsteira, emptyEsteiraMeta } from "@/lib/editor";
import { loadManualCampaigns, saveManualCampaigns } from "@/lib/automation";
import PatternGuide from "@/components/PatternGuide";
import AnalysisTab from "@/components/AnalysisTab";
import ContentSection from "@/components/ContentSection";
import EditorSection from "@/components/EditorSection";
import EsteiraTab from "@/components/EsteiraTab";
import IntegrationsCards from "@/components/IntegrationsCards";
import AutomationSection from "@/components/AutomationSection";
import { CategoryBadge, StatusBadge } from "@/components/Badges";
import { MARCA } from "@/lib/marca";

type Tab = "dashboard" | "analise" | "conteudo" | "edicao" | "esteira" | "automacao" | "mcp";

function NavIcon({ tab }: { tab: Tab }) {
  const paths: Record<Tab, React.ReactNode> = {
    dashboard: (
      <>
        <path d="M4 20V10" />
        <path d="M10 20V4" />
        <path d="M16 20v-7" />
        <path d="M22 20H2" />
      </>
    ),
    analise: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m21 21-4.3-4.3" />
        <path d="M8 13v-2" />
        <path d="M11 13V8" />
        <path d="M14 13v-3" />
      </>
    ),
    conteudo: (
      <>
        <path d="M9 18h6" />
        <path d="M10 22h4" />
        <path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.4 1 2.3h6c0-.9.4-1.8 1-2.3A7 7 0 0 0 12 2Z" />
      </>
    ),
    edicao: (
      <>
        <rect x="2" y="5" width="15" height="14" rx="3" />
        <path d="m17 10 5-3v10l-5-3" />
        <path d="m10 9-4 3 4 3V9Z" />
      </>
    ),
    esteira: (
      <>
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="M9 4v16" />
        <path d="M15 4v16" />
        <path d="M6 8h.01M12 12h.01M18 8h.01" />
      </>
    ),
    automacao: (
      <>
        <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5Z" />
        <path d="M8.5 10.5h7M8.5 13.5h4" />
      </>
    ),
    mcp: (
      <>
        <path d="M9 7V3" />
        <path d="M15 7V3" />
        <path d="M7 7h10v4a5 5 0 0 1-10 0V7Z" />
        <path d="M12 16v5" />
      </>
    ),
  };

  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[tab]}
    </svg>
  );
}

const TABS: { id: Tab; label: string; description: string }[] = [
  { id: "dashboard", label: "Dashboard", description: "Números da operação" },
  { id: "analise", label: "Análise Perfil", description: "Período, público e gráficos" },
  { id: "conteudo", label: "Conteúdo", description: "Ideias · Fontes · Buscas Virais" },
  { id: "edicao", label: "Edição de Vídeo", description: "Editor · Biblioteca · Configurações" },
  { id: "esteira", label: "Esteira", description: "Ideia → Produção → Em revisão → Aprovação → Postado" },
  { id: "automacao", label: "Automação / Comentários", description: "Comentário → DM · campanhas" },
  { id: "mcp", label: "MCP / Integração", description: "Upload-Post · Magnific · MCP" },
];

export default function Home() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [editContentId, setEditContentId] = useState<string | null>(null);
  const [freeEditContentId, setFreeEditContentId] = useState<string | null>(null);
  const [pipelineNote, setPipelineNote] = useState("");
  const [projectCount, setProjectCount] = useState(0);
  const [esteiraContentId, setEsteiraContentId] = useState<string | null>(null);
  const [focusApprovalSignal, setFocusApprovalSignal] = useState(0);
  const [toasts, setToasts] = useState<{ id: string; contentId: string; title: string; message: string }[]>([]);
  const [notifyPermission, setNotifyPermission] = useState<string>("default");
  const approvalBaselineRef = useRef<Set<string> | null>(null);
  const store = useContentStore();
  const { contents, sources, apiOnline, syncNote } = store;

  useEffect(() => {
    // Token do painel (se salvo neste aparelho) vai nas escritas /api/*
    const originalFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      try {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
        const token = window.localStorage.getItem("painel-conteudo:admin-token")?.trim();
        if (token && method !== "GET" && url.includes("/api/")) {
          const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
          if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
          headers.set("x-admin-token", token);
          return originalFetch(input, { ...init, headers });
        }
      } catch { /* segue sem token */ }
      return originalFetch(input, init);
    };
    const savedTheme = window.localStorage.getItem("painel-conteudo-theme");
    if (savedTheme === "dark" || savedTheme === "light") {
      setTheme(savedTheme);
      document.documentElement.dataset.theme = savedTheme;
    }
    setProjectCount(loadProjects().length);
  }, [tab]);

  // Deep link: ?aba=esteira&conteudo=corvo abre direto no detalhe/player;
  // ?aba=esteira&coluna=aprovacao abre a Esteira focada em Em aprovação.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const aba = params.get("aba");
    const conteudo = params.get("conteudo");
    const coluna = params.get("coluna");
    if (conteudo) {
      setEsteiraContentId(conteudo);
      setTab("esteira");
    } else if (aba && TABS.some((t) => t.id === aba)) {
      setTab(aba as Tab);
      if (aba === "esteira" && coluna === "aprovacao") {
        setFocusApprovalSignal((n) => n + 1);
      }
    }
    // só na abertura da página
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  const syncUrl = (nextTab: Tab, conteudo?: string | null, coluna?: string | null) => {
    const params = new URLSearchParams();
    params.set("aba", nextTab);
    if (conteudo) params.set("conteudo", conteudo);
    if (coluna) params.set("coluna", coluna);
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  };

  const chooseTab = (nextTab: Tab) => {
    setTab(nextTab);
    setMenuOpen(false);
    syncUrl(nextTab);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** Pacotes prontos aguardando aprovação final (a demo removível não conta). */
  const approvalItems = contents.filter(
    (c) => c.status === "gravado" && c.id !== "teste-gatilho-removivel",
  );

  /** Banner/badge → Esteira já focada na coluna Em aprovação. */
  const openApproval = () => {
    setTab("esteira");
    setMenuOpen(false);
    setFocusApprovalSignal((n) => n + 1);
    syncUrl("esteira", null, "aprovacao");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  /** Banner → direto no detalhe/player daquele vídeo. */
  const openApprovalVideo = (contentId: string) => {
    setEsteiraContentId(contentId);
    setTab("esteira");
    setMenuOpen(false);
    syncUrl("esteira", contentId);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  useEffect(() => {
    if ("Notification" in window) setNotifyPermission(Notification.permission);
  }, []);

  const enableNotifications = async () => {
    if (!("Notification" in window)) {
      setPipelineNote("Este navegador não suporta notificação — o aviso continua aparecendo dentro da plataforma e no chat.");
      return;
    }
    const permission = await Notification.requestPermission();
    setNotifyPermission(permission);
    setPipelineNote(
      permission === "granted"
        ? "🔔 Avisos ativados: quando um vídeo ficar pronto para aprovação, você é avisado mesmo com a aba em segundo plano."
        : "Avisos não ativados neste navegador — o toast dentro da plataforma e o aviso no chat continuam valendo.",
    );
    window.setTimeout(() => setPipelineNote(""), 10000);
  };

  /**
   * Finalização em tempo real: o polling traz o status novo e aqui a
   * transição para Em aprovação vira toast + notificação do navegador
   * (se ele ativou). A primeira sincronização é a linha de base — pacote
   * que já estava lá não gera aviso repetido ao abrir a página.
   */
  useEffect(() => {
    if (!store.lastSyncAt) return;
    const keyOf = (c: ContentItem) =>
      `${c.id}|${c.pipeline?.packageVideoUrl ?? c.review?.videoUrl ?? c.review?.id ?? c.status}`;
    const current = contents.filter(
      (c) => c.status === "gravado" && c.id !== "teste-gatilho-removivel" && !c.id.startsWith("teste-"),
    );
    if (approvalBaselineRef.current === null) {
      approvalBaselineRef.current = new Set(current.map(keyOf));
      return;
    }
    const fresh = current.filter((c) => !approvalBaselineRef.current!.has(keyOf(c)));
    for (const c of current) approvalBaselineRef.current.add(keyOf(c));
    if (!fresh.length) return;
    setToasts((prev) => [
      ...fresh.map((c) => ({
        id: keyOf(c),
        contentId: c.id,
        title: c.title,
        message: `🎬 ${c.title} pronto para aprovação`,
      })),
      ...prev,
    ].slice(0, 4));
    for (const c of fresh) {
      if ("Notification" in window && Notification.permission === "granted") {
        const notification = new Notification(`🎬 ${c.title} pronto para aprovação`, {
          body: "O pacote passou pelo agente revisor e está na Esteira esperando você assistir e aprovar.",
          tag: keyOf(c),
        });
        notification.onclick = () => {
          window.focus();
          openApprovalVideo(c.id);
          notification.close();
        };
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contents, store.lastSyncAt]);

  useEffect(() => {
    if (!toasts.length) return;
    const timer = window.setTimeout(() => setToasts((prev) => prev.slice(0, -1)), 14000);
    return () => window.clearTimeout(timer);
  }, [toasts]);

  const toggleTheme = () => {
    const nextTheme = theme === "light" ? "dark" : "light";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem("painel-conteudo-theme", nextTheme);
  };

  /** Abre o editor já com o projeto deste conteúdo (cria se não existir). */
  const openEditorFor = (contentId: string) => {
    setEditContentId(contentId);
    chooseTab("edicao");
  };

  /** Card de ideia → editor LIVRE a partir daquele roteiro (não o automático). */
  const openFreeEditorFor = (contentId: string) => {
    setFreeEditContentId(contentId);
    chooseTab("edicao");
  };

  /**
   * Pipeline oficial: aprovar a ideia (Ideia → Produção) dispara a edição
   * automaticamente — o projeto nasce preenchido pelo Método 01 ou 02.
   */
  const handleSetStatus = async (id: string, status: StatusId, editor: "muse" | "claude" = "muse", estilo?: "arquivo-editorial") => {
    const content = contents.find((c) => c.id === id);
    if (content && (status === "a-gravar" || status === "em-edicao")) {
      // Gatilho servidor atômico: status + projeto na fila + evento, com ack.
      const { sendWithAck } = await import("@/lib/sync");
      const ack = await sendWithAck("/api/pipeline/production", "POST",
        { contentId: id, observation: content.observation ?? "", editor, ...(estilo ? { estilo } : {}) }, `producao:${id}:${editor}${estilo ? `:${estilo}` : ""}`);
      if (ack.ok) {
        ensureProjectForContent({ ...content, status: "a-gravar" }, loadSettings());
        setProjectCount(loadProjects().length);
        const metodo = estilo === "arquivo-editorial" ? "Método 05 · Arquivo Editorial" : content.category === 1 ? "Método 02 · Notícias" : "Método 01 · Ferramentas";
        const trigger = (ack.data as { trigger?: { ok?: boolean; error?: string } } | undefined)?.trigger;
        setPipelineNote(
          editor === "claude"
            ? trigger?.ok
              ? `✅ "${content.title}" foi para o Claude pelo ${metodo}: o gatilho disparou a edição no PC. Ele revisa e devolve em Em aprovação.`
              : `⚠ "${content.title}" está na fila do Claude, mas o gatilho não disparou: ${trigger?.error ?? "sem resposta do servidor"}`
            : `✅ "${content.title}" chegou ao servidor e entrou na fila do Muse pelo ${metodo} — o vigia acorda o agente em até 1 minuto.`,
        );
        await store.setStatus(id, "a-gravar");
      } else {
        setPipelineNote(`⚠ "${content.title}" ainda NÃO chegou ao servidor. Ficou na fila de envio deste aparelho e tenta de novo sozinho — não feche a aba ainda.`);
      }
      window.setTimeout(() => setPipelineNote(""), 12000);
      return ack.ok;
    }
    return store.setStatus(id, status);
  };


  /**
   * Trilha manual (templates): ele grava e posta ele mesmo para escolher a
   * música. Aqui só registramos na Esteira e armamos a campanha comentário→DM.
   */
  const handleCreateManual = async (input: {
    title: string;
    keyword: string;
    caption: string;
    dmText: string;
    postUrl: string;
  }) => {
    const item = await store.createContent({
      title: input.title,
      hook: `Template manual — comenta ${input.keyword} para receber na DM.`,
      category: 2,
      sourceUrl: input.postUrl || "",
      sourceHandle: `${MARCA.handle}`,
    });
    await store.applyPatch(item.id, {
      caption: input.caption,
      dm: input.dmText || null,
      ctaKeyword: input.keyword,
      status: input.postUrl ? "postado" : "a-gravar",
    });
    const metas = loadEsteira();
    const meta = metas[item.id] ?? emptyEsteiraMeta();
    meta.isManual = true;
    meta.manualNote = "Template manual: gravado e postado pelo dono (escolha da música no app).";
    if (input.postUrl) {
      meta.channels.instagram = {
        selected: true,
        state: "postado",
        manual: true,
        url: input.postUrl,
        confirmedAt: new Date().toISOString(),
      };
    }
    metas[item.id] = meta;
    saveEsteira(metas);
    const now = new Date().toISOString();
    saveManualCampaigns([
      {
        id: `campanha-manual-${Date.now().toString(36)}`,
        origin: "manual",
        contentId: item.id,
        title: input.title,
        keyword: input.keyword,
        dmText: input.dmText,
        publicReply: "",
        buttonLabel: "",
        buttonUrl: "",
        followGate: false,
        postUrl: input.postUrl,
        state: input.postUrl ? "pronta" : "aguardando-post",
        createdAt: now,
        updatedAt: now,
      },
      ...loadManualCampaigns(),
    ]);
  };

  return (
    <div className="shell">
      <header className="mobile-topbar">
        <button
          className="menu-button"
          type="button"
          aria-label="Abrir menu"
          aria-expanded={menuOpen}
          aria-controls="painel-menu"
          onClick={() => setMenuOpen(true)}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <div className="mobile-brand">
          <span className="avatar" aria-hidden="true">GK</span>
          <span className="mobile-brand-copy">
            <strong>{MARCA.handle}</strong>
            <span>Painel de conteúdo</span>
          </span>
        </div>
        {approvalItems.length > 0 && (
          <button type="button" className="approval-pill" onClick={openApproval}>
            🎬 {approvalItems.length} para aprovar
          </button>
        )}
      </header>

      <button
        className={`drawer-overlay ${menuOpen ? "open" : ""}`}
        type="button"
        aria-label="Fechar menu"
        aria-hidden={!menuOpen}
        tabIndex={menuOpen ? 0 : -1}
        onClick={() => setMenuOpen(false)}
      />

      <aside id="painel-menu" className={`sidebar ${menuOpen ? "open" : ""}`} aria-label="Menu do painel">
        <div className="brand">
          <span className="avatar" aria-hidden="true">GK</span>
          <span className="brand-copy">
            <strong>{MARCA.handle}</strong>
            <span>Painel de conteúdo</span>
          </span>
          <button className="drawer-close" type="button" aria-label="Fechar menu" onClick={() => setMenuOpen(false)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        <nav aria-label="Seções do painel">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`nav-btn ${tab === t.id ? "active" : ""}`}
              aria-current={tab === t.id ? "page" : undefined}
              onClick={() => chooseTab(t.id)}
            >
              <span className="nav-icon"><NavIcon tab={t.id} /></span>
              <span className="nav-copy">
                <span className="nav-label">{t.label}</span>
                <span className="nav-description">{t.description}</span>
              </span>
              {t.id === "edicao" && projectCount > 0 && <span className="nav-count">{projectCount}</span>}
              {t.id === "esteira" && approvalItems.length > 0 && (
                <span className="nav-count nav-count-approval" title="Vídeos aguardando sua aprovação">
                  🎬 {approvalItems.length}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="connection-line">
            <span
              className="status-dot"
              style={{ background: apiOnline === false ? "#f59e0b" : "#22c55e" }}
            />
            <span>
              {apiOnline === false
                ? "Modo offline — localStorage"
                : apiOnline
                  ? "API conectada"
                  : "Conectando…"}
            </span>
          </div>
          <div className="sidebar-counts">
            {contents.length} conteúdos · {sources.length} fontes
            {store.lastSyncAt && (
              <> · atualizado às {new Date(store.lastSyncAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</>
            )}
          </div>
          <button className="theme-toggle" type="button" onClick={() => void enableNotifications()}>
            <span aria-hidden="true">🔔</span>
            <span>
              <strong>{notifyPermission === "granted" ? "Avisos ativados" : "Ativar avisos"}</strong>
              <small>
                {notifyPermission === "granted"
                  ? "Você é avisado quando um vídeo ficar pronto"
                  : notifyPermission === "denied"
                    ? "Bloqueado no navegador — libere nas permissões do site"
                    : "Aviso quando um vídeo ficar pronto para aprovar"}
              </small>
            </span>
          </button>
          <button className="theme-toggle" type="button" onClick={toggleTheme} aria-label="Alternar tema claro e escuro">
            {theme === "light" ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            )}
            <span>
              <strong>Tema {theme === "light" ? "claro" : "escuro"}</strong>
              <small>Toque para {theme === "light" ? "escurecer" : "clarear"}</small>
            </span>
          </button>
        </div>
      </aside>

      <main className="main">
        {syncNote && <div className="sync-note">{syncNote}</div>}
        {pipelineNote && <div className="sync-note" role="status">{pipelineNote}</div>}
        {tab === "dashboard" && (
          <Dashboard
            contents={contents}
            sources={store.sources}
            onGoIdeas={() => chooseTab("conteudo")}
            onGoEsteira={() => chooseTab("esteira")}
            approvalItems={approvalItems}
            onOpenApproval={openApproval}
            onOpenApprovalVideo={openApprovalVideo}
            onGoEdicao={() => chooseTab("edicao")}
          />
        )}
        {tab === "analise" && <AnalysisTab contents={contents} />}
        {tab === "conteudo" && (
          <>
            <header className="page-head">
              <p className="page-kicker">Busca → geração → aprovação</p>
              <h1>Conteúdo</h1>
              <p>
                Três funções, sem confusão: <strong>Fontes</strong> é quem a gente vigia,{" "}
                <strong>Buscas Virais</strong> é a matéria-prima ranqueada e <strong>Ideias</strong>{" "}
                já é o seu roteiro pronto para aprovar. Aprovou a ideia, a edição começa sozinha.
              </p>
            </header>
            <ContentSection
              store={{ ...store, setStatus: handleSetStatus }}
              onEditVideo={openFreeEditorFor}
            />
          </>
        )}
        {tab === "edicao" && (
          <>
            <header className="page-head">
              <p className="page-kicker">Automático oficial · editor livre · seus estilos</p>
              <h1>Edição de Vídeo</h1>
              <p>
                Dois caminhos: aprovou um conteúdo, ele edita sozinho pelo Método 01 ou 02 do
                tipo. No Editor de Vídeos, você edita um vídeo no seu estilo, escolhendo
                formato, cor, legenda, identidade, CTA e velocidade.
              </p>
            </header>
            <EditorSection
              contents={contents}
              initialContentId={editContentId}
              onConsumeInitial={() => setEditContentId(null)}
              initialFreeContentId={freeEditContentId}
              onConsumeFreeInitial={() => setFreeEditContentId(null)}
            />
          </>
        )}
        {tab === "esteira" && (
          <EsteiraTab
            contents={contents}
            initialContentId={esteiraContentId}
            onConsumeInitial={() => setEsteiraContentId(null)}
            focusApprovalSignal={focusApprovalSignal}
            onSetStatus={handleSetStatus}
            onPatchCaption={(id, caption) => store.applyPatch(id, { caption })}
            onEditVideo={openEditorFor}
            onCreateManual={handleCreateManual}
            onRefresh={store.refresh}
          />
        )}
        {tab === "automacao" && (
          <>
            <header className="page-head">
              <p className="page-kicker">Comentário → DM</p>
              <h1>Automação / Comentários</h1>
              <p>
                Quem comenta a palavra-chave recebe a DM automaticamente — a campanha nasce do
                próprio conteúdo (palavra e DM já vêm do roteiro) e dos templates que você posta
                na mão. Falta só conectar a conta para armar o disparo.
              </p>
            </header>
            <AutomationSection contents={contents} />
          </>
        )}
        {tab === "mcp" && <McpTab />}
      </main>

      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className="toast-card">
              <button
                type="button"
                className="toast-main"
                onClick={() => {
                  setToasts((prev) => prev.filter((t) => t.id !== toast.id));
                  openApprovalVideo(toast.contentId);
                }}
              >
                <strong>{toast.message}</strong>
                <span>Toque para assistir e aprovar na Esteira</span>
              </button>
              <button
                type="button"
                className="toast-close"
                aria-label="Fechar aviso"
                onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ================= Dashboard ================= */

function Dashboard({
  contents,
  sources,
  onGoIdeas,
  onGoEsteira,
  onGoEdicao,
  approvalItems,
  onOpenApproval,
  onOpenApprovalVideo,
}: {
  contents: ContentItem[];
  sources: ReturnType<typeof useContentStore>["sources"];
  onGoIdeas: () => void;
  onGoEsteira: () => void;
  onGoEdicao: () => void;
  approvalItems: ContentItem[];
  onOpenApproval: () => void;
  onOpenApprovalVideo: (contentId: string) => void;
}) {
  const byCategory = useMemo(() => {
    const c: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    contents.forEach((x) => c[x.category]++);
    return c;
  }, [contents]);
  const byStatus = useMemo(() => {
    const s: Record<string, number> = {};
    contents.forEach((x) => (s[x.status] = (s[x.status] ?? 0) + 1));
    return s;
  }, [contents]);
  const queue = useMemo(
    () =>
      contents
        .filter((c) => c.status === "ideia")
        .sort((a, b) => engagement(b) - engagement(a))
        .slice(0, 5),
    [contents],
  );
  const tierA = useMemo(
    () => sources.filter((s) => s.tier === "A").sort((a, b) => b.savedPosts - a.savedPosts).slice(0, 8),
    [sources],
  );

  return (
    <>
      <header className="page-head">
        <p className="page-kicker">Analytics</p>
        <h1>Dashboard</h1>
        <p>Números e gráficos da operação de Reels do {MARCA.handle} — 3 tipos, 1 padrão de roteiro.</p>
      </header>

      {approvalItems.length > 0 && (
        <section className="approval-banner" aria-label="Vídeos aguardando aprovação">
          <div className="approval-banner-copy">
            <p className="approval-banner-kicker">Pronto para você assistir</p>
            <h2>
              🎬 {approvalItems.length}{" "}
              {approvalItems.length === 1 ? "vídeo aguardando" : "vídeos aguardando"} sua
              aprovação
            </h2>
            <p>
              O pacote completo (vídeo + capa + legenda) já está na Esteira, em{" "}
              <strong>Em aprovação</strong>. Toque num título para abrir direto no player.
            </p>
          </div>
          <div className="approval-banner-actions">
            {approvalItems.map((c) => (
              <button
                key={c.id}
                type="button"
                className="approval-video-btn"
                onClick={() => onOpenApprovalVideo(c.id)}
              >
                ▶ Assistir {c.title}
              </button>
            ))}
            <button type="button" className="btn approval-all-btn" onClick={onOpenApproval}>
              Ver todos em Em aprovação →
            </button>
          </div>
        </section>
      )}

      <div className="grid-4">
        <div className="stat">
          <div className="num">{contents.length}</div>
          <div className="lbl">conteúdos no total</div>
        </div>
        {([1, 2, 3] as CategoryId[]).map((cat) => (
          <div className="stat" key={cat}>
            <div className="num" style={{ color: CATEGORIES[cat].color }}>
              {byCategory[cat]}
            </div>
            <div className="lbl">{CATEGORIES[cat].short}</div>
            <div className="bar">
              <i
                style={{
                  width: `${contents.length ? (byCategory[cat] / contents.length) * 100 : 0}%`,
                  background: CATEGORIES[cat].color,
                }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="grid-2">
        <div className="card analytics-card">
          <h2 className="section-title">Distribuição por status</h2>
          <p className="section-sub">Onde cada conteúdo está na esteira agora.</p>
          <div className="bar-list">
            {STATUS_ORDER.concat(["em-edicao"] as StatusId[]).map((s) => (
              <div className="bar-row" key={s}>
                <span className="bar-label"><StatusBadge status={s} /></span>
                <span className="bar-track" aria-hidden="true">
                  <i style={{ width: `${contents.length ? ((byStatus[s] ?? 0) / contents.length) * 100 : 0}%` }} />
                </span>
                <strong className="bar-value">{byStatus[s] ?? 0}</strong>
              </div>
            ))}
          </div>

          <h2 className="section-title spaced">Distribuição por tipo</h2>
          <p className="section-sub">Cada tipo tem cor, padrão de roteiro e final próprios.</p>
          <div className="bar-list">
            {([1, 2, 3] as CategoryId[]).map((cat) => (
              <div className="bar-row" key={cat}>
                <span className="bar-label"><CategoryBadge category={cat} /></span>
                <span className="bar-track" aria-hidden="true">
                  <i
                    style={{
                      width: `${contents.length ? (byCategory[cat] / contents.length) * 100 : 0}%`,
                      background: CATEGORIES[cat].color,
                    }}
                  />
                </span>
                <strong className="bar-value">{byCategory[cat]}</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="card analytics-card">
          <h2 className="section-title">O que mais funcionou</h2>
          <p className="section-sub">Próximos da fila, ordenados pelo engajamento da referência.</p>
          <ul className="mini-list">
            {queue.map((c, index) => (
              <li key={c.id}>
                <div className="row">
                  <span className="rank-title">
                    <span className="rank-number">{String(index + 1).padStart(2, "0")}</span>
                    <strong>{c.title}</strong>
                  </span>
                  <span className="eng-chip">🔥 {formatNumber(engagement(c))}</span>
                </div>
                <div className="badges-row">
                  <CategoryBadge category={c.category} />
                  {c.ctaKeyword && <span className="badge cta-badge">Comenta {c.ctaKeyword}</span>}
                </div>
                <p className="hook-mini">“{c.hook.slice(0, 120)}…”</p>
              </li>
            ))}
          </ul>
          <button className="btn btn-primary" onClick={onGoIdeas}>
            Ir para Conteúdo → Ideias
          </button>
        </div>
      </div>

      <div className="card">
        <h2 className="section-title">
          Fontes Tier A — monitorar todo dia
        </h2>
        <p className="section-sub">
          {sources.filter((s) => s.tier === "A").length} fontes Tier A ·{" "}
          {sources.filter((s) => s.tier === "B").length} Tier B (2–3x por semana) ·{" "}
          {sources.length} no total.
        </p>
        <ul className="mini-list">
          {tierA.map((s) => (
            <li key={s.handle}>
              <div className="row">
                <a href={s.url} target="_blank" rel="noreferrer">
                  <strong>{s.handle}</strong>
                </a>
                <span>
                  <CategoryBadge category={s.category} /> · {s.savedPosts} salvos
                </span>
              </div>
              <p className="hook-mini">{s.why}</p>
            </li>
          ))}
        </ul>
      </div>


      <div className="card">
        <h2 className="section-title">O pipeline da plataforma</h2>
        <p className="section-sub">
          Busca nas fontes → geração da ideia com roteiro → você aprova → edição automática pelo
          Método 01 (Ferramentas) ou 02 (Notícias) → pacote vídeo + capa + legenda para sua
          aprovação final → postagem nos 3 canais via Upload-Post.
        </p>
        <div className="row-actions">
          <button className="btn btn-primary" onClick={onGoEsteira}>Abrir a Esteira</button>
          <button className="btn" onClick={onGoEdicao}>Abrir o Editor de Vídeos</button>
        </div>
      </div>

      <PatternGuide />
    </>
  );
}


/* ================= MCP / Integração ================= */

function McpTab() {
  const [base, setBase] = useState("");
  useEffect(() => {
    setBase(window.location.origin);
  }, []);

  const curlList = `curl -s ${base || "https://SEU-DOMINIO.vercel.app"}/api/mcp \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_contents","arguments":{"category":2,"status":"ideia"}}}'`;

  const curlGet = `curl -s ${base || "https://SEU-DOMINIO.vercel.app"}/api/mcp \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_content","arguments":{"id":"strata"}}}'`;

  const curlEdit = `curl -s ${base || "https://SEU-DOMINIO.vercel.app"}/api/mcp \\
  -H 'Content-Type: application/json' \\
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"mark_editing","arguments":{"id":"strata"}}}'`;

  return (
    <>
      <header className="page-head">
        <p className="page-kicker">Integração</p>
        <h1>MCP / Integração</h1>
        <p>
          As conexões da plataforma num lugar só: Upload-Post (postagem multicanal da Esteira),
          Magnific AI (visual do Método 02 e B-roll) e o MCP do próprio painel, que é como a
          outra IA lê os conteúdos e pega roteiro + legenda + DM.
        </p>
      </header>

      <IntegrationsCards />

      <div className="card">
        <h2 className="section-title">Endpoint MCP do painel</h2>
        <p>
          <code>POST /api/mcp</code>
          {base && (
            <>
              {" "}· base atual: <code>{base}</code>
            </>
          )}
        </p>
        <p className="section-sub">
          Responde a <code>initialize</code>, <code>tools/list</code> e <code>tools/call</code>.
          Também aceita <code>GET /api/mcp</code> para ver as ferramentas disponíveis.
        </p>
      </div>

      <div className="card">
        <h2 className="section-title">Ferramentas</h2>
        <div className="table-wrap"><table className="tool-table">
          <thead>
            <tr>
              <th>Ferramenta</th>
              <th>O que faz</th>
              <th>Argumentos</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><code>list_contents</code></td>
              <td>Lista os conteúdos, com filtros.</td>
              <td><code>category</code> (1, 2 ou 3) · <code>status</code> (ideia, a-gravar, em-revisao, gravado, postado, em-edicao)</td>
            </tr>
            <tr>
              <td><code>get_content</code></td>
              <td>Retorna um conteúdo completo: roteiro, legenda, DM, CTA, fonte e Drive.</td>
              <td><code>id</code> (ex.: strata, apocalipse)</td>
            </tr>
            <tr>
              <td><code>start_editing</code></td>
              <td>Pipeline oficial: gera o briefing estruturado de edição (Método 01 ou 02 conforme a categoria) e marca “em edição”.</td>
              <td><code>id</code> do conteúdo aprovado</td>
            </tr>
            <tr>
              <td><code>mark_editing</code></td>
              <td>Marca o conteúdo como “em edição” e devolve o pacote completo para a outra IA editar.</td>
              <td><code>id</code></td>
            </tr>
          </tbody>
        </table></div>
      </div>

      <div className="card">
        <h2 className="section-title">Exemplos de chamada (curl)</h2>
        <h4>Listar conteúdos da Cat 2 em Ideia</h4>
        <div className="code-block">{curlList}</div>
        <h4>Pegar o roteiro completo de um conteúdo</h4>
        <div className="code-block">{curlGet}</div>
        <h4>Marcar um conteúdo como “em edição”</h4>
        <div className="code-block">{curlEdit}</div>
        <p className="section-sub">
          Fluxo sugerido para a outra IA: <code>list_contents</code> → <code>get_content</code> →{" "}
          <code>mark_editing</code> → editar → <code>PATCH /api/contents/[id]</code> com o roteiro
          novo e status <code>a-gravar</code>.
        </p>
      </div>

      <div className="card">
        <h2 className="section-title">API REST do painel</h2>
        <div className="table-wrap"><table className="tool-table">
          <tbody>
            <tr><td><code>GET /api/contents?category=&amp;status=</code></td><td>Lista todos os conteúdos (com filtros).</td></tr>
            <tr><td><code>GET /api/contents/[id]</code></td><td>Um conteúdo.</td></tr>
            <tr><td><code>PATCH /api/contents/[id]</code></td><td>Atualiza status, título, gancho, roteiro, legenda ou CTA. Persiste em data/contents.json.</td></tr>
            <tr><td><code>POST /api/contents</code></td><td>Cria uma ideia nova.</td></tr>
            <tr><td><code>DELETE /api/contents/[id]</code></td><td>Exclui um conteúdo.</td></tr>
            <tr><td><code>GET /api/sources?category=&amp;tier=&amp;type=</code></td><td>Lista as 184 fontes.</td></tr>
          </tbody>
        </table></div>
        <p className="section-sub mcp-note">
          Persistência: o JSON no repo é a fonte de dados (o cron diário do Muse alimenta esse
          JSON). No navegador, aprovações e edições ficam também no localStorage e são sincronizadas
          com o JSON via API quando houver mudança. Se a API falhar (modo estático), o app segue
          funcionando com o JSON embutido + localStorage.
        </p>
      </div>
    </>
  );
}
