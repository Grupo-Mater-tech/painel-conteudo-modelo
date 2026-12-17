"use client";

import { useEffect, useMemo, useState } from "react";
import type { useContentStore } from "@/lib/store";
import {
  CATEGORIES,
  STATUSES,
  STATUS_ORDER,
  engagement,
  formatNumber,
} from "@/lib/types";
import type { CategoryId, ContentItem, SourceItem, StatusId } from "@/lib/types";
import {
  loadAddedSources,
  loadAddedSourcesFromServer,
  saveAddedSources,
  type AddedSource,
} from "@/lib/editor";
import ContentCard from "./ContentCard";
import PatternGuide from "./PatternGuide";
import { CategoryBadge, StatusBadge } from "./Badges";

type SubTab = "ideias" | "fontes" | "virais";
type Store = ReturnType<typeof useContentStore>;

/**
 * Aba CONTEÚDO — 3 subabas, cada uma com UMA função:
 *  - Fontes        = quem monitoramos (matéria-prima bruta entra por aqui)
 *  - Buscas Virais = posts DOS OUTROS ranqueados por engajamento (matéria-prima)
 *  - Ideias        = já virou roteiro do dono no padrão de roteiro (aprovável)
 * Fluxo: Fontes → Buscas Virais → Ideias.
 */
export default function ContentSection({
  store,
  onEditVideo,
}: {
  store: Store;
  onEditVideo: (contentId: string) => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>("ideias");

  // Busca/filtros de Ideias ficam aqui para "Ver a ideia" (Buscas Virais)
  // conseguir trocar de subaba já filtrando pelo título.
  const [ideasQuery, setIdeasQuery] = useState("");
  const [ideasCat, setIdeasCat] = useState<"all" | CategoryId>("all");
  const [ideasStatus, setIdeasStatus] = useState<"all" | StatusId>("all");

  // Fontes adicionadas pelo dono (localStorage — ver lib/editor.ts).
  // Carrega depois da montagem para não divergir do HTML do servidor.
  const [addedSources, setAddedSources] = useState<AddedSource[]>([]);
  useEffect(() => {
    setAddedSources(loadAddedSources());
    void loadAddedSourcesFromServer().then((remote) => { if (remote?.length) setAddedSources(remote); });
  }, []);

  const updateAddedSources = (next: AddedSource[]) => {
    setAddedSources(next);
    saveAddedSources(next);
  };

  const viralCount = useMemo(
    () => store.contents.filter((c) => engagement(c) > 0).length,
    [store.contents],
  );
  const sourcesTotal = store.sources.length + addedSources.length;

  const seeIdea = (content: ContentItem) => {
    setIdeasQuery(content.title);
    setIdeasCat("all");
    setIdeasStatus("all");
    setSubTab("ideias");
  };

  const subTabs: { id: SubTab; label: string; count: number }[] = [
    { id: "ideias", label: "Ideias", count: store.contents.length },
    { id: "fontes", label: "Fontes", count: sourcesTotal },
    { id: "virais", label: "Buscas Virais", count: viralCount },
  ];

  return (
    <>
      <div className="subtabs" role="tablist" aria-label="Conteúdo: ideias, fontes e buscas virais">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={subTab === t.id}
            className={`subtab ${subTab === t.id ? "active" : ""}`}
            onClick={() => setSubTab(t.id)}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      {subTab === "ideias" && (
        <IdeasPanel
          store={store}
          onEditVideo={onEditVideo}
          query={ideasQuery}
          setQuery={setIdeasQuery}
          catFilter={ideasCat}
          setCatFilter={setIdeasCat}
          statusFilter={ideasStatus}
          setStatusFilter={setIdeasStatus}
        />
      )}
      {subTab === "fontes" && (
        <SourcesPanel
          sources={store.sources}
          addedSources={addedSources}
          onUpdateAdded={updateAddedSources}
        />
      )}
      {subTab === "virais" && (
        <ViralsPanel contents={store.contents} onSeeIdea={seeIdea} />
      )}
    </>
  );
}

/* ================= Ideias =================
   Já é do dono: roteiro no padrão de roteiro, aprovável. */

function IdeasPanel({
  store,
  onEditVideo,
  query,
  setQuery,
  catFilter,
  setCatFilter,
  statusFilter,
  setStatusFilter,
}: {
  store: Store;
  onEditVideo: (contentId: string) => void;
  query: string;
  setQuery: (q: string) => void;
  catFilter: "all" | CategoryId;
  setCatFilter: (c: "all" | CategoryId) => void;
  statusFilter: "all" | StatusId;
  setStatusFilter: (s: "all" | StatusId) => void;
}) {
  const { contents, setStatus, applyPatch, deleteContent, createContent } = store;
  const [newIdeaMsg, setNewIdeaMsg] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contents.filter((c) => {
      if (catFilter !== "all" && c.category !== catFilter) return false;
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (q && !(c.title.toLowerCase().includes(q) || c.hook.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [contents, catFilter, statusFilter, query]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusId, number> = {
      ideia: 0,
      "a-gravar": 0,
      "em-revisao": 0,
      gravado: 0,
      postado: 0,
      "em-edicao": 0,
    };
    contents.forEach((content) => counts[content.status]++);
    return counts;
  }, [contents]);

  const hasActiveSearch = query.trim() !== "" || catFilter !== "all" || statusFilter !== "all";

  return (
    <div role="tabpanel" aria-label="Ideias">
      <div className="function-note">
        <p>
          <strong>Ideias = já é seu.</strong> Cada card aqui já virou roteiro seu no padrão de
          roteiro — é onde você aprova, edita ou descarta. Não confunda com{" "}
          <strong>Buscas Virais</strong>, que ainda é o post dos outros servindo de
          matéria-prima. Pipeline: Ideia → Produção → Em revisão (agente revisor) → Em aprovação → Postado. Enviar para produção aprova e dispara a edição automática pelo método do tipo.
        </p>
      </div>

      <NewIdeaForm
        onCreate={async (input) => {
          await createContent(input);
          setNewIdeaMsg(`Ideia “${input.title}” criada com status Ideia.`);
          setTimeout(() => setNewIdeaMsg(""), 6000);
        }}
      />
      {newIdeaMsg && <p className="success">{newIdeaMsg}</p>}

      <div className="status-tabs" role="tablist" aria-label="Filtrar por status">
        <button
          type="button"
          role="tab"
          aria-selected={statusFilter === "all"}
          className={`status-tab ${statusFilter === "all" ? "active" : ""}`}
          onClick={() => setStatusFilter("all")}
        >
          Todas ({contents.length})
        </button>
        {STATUS_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            role="tab"
            aria-selected={statusFilter === status}
            className={`status-tab ${statusFilter === status ? "active" : ""}`}
            onClick={() => setStatusFilter(status)}
          >
            {STATUSES[status].label} ({statusCounts[status]})
          </button>
        ))}
        {statusCounts["em-edicao"] > 0 && (
          <button
            type="button"
            role="tab"
            aria-selected={statusFilter === "em-edicao"}
            className={`status-tab ${statusFilter === "em-edicao" ? "active" : ""}`}
            onClick={() => setStatusFilter("em-edicao")}
          >
            Em edição ({statusCounts["em-edicao"]})
          </button>
        )}
      </div>

      <div className="filters">
        <label className="search-wrap">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            className="search"
            placeholder="Buscar por título ou gancho…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      <div className="chip-row" aria-label="Filtrar por tipo">
        <button type="button" className={`chip ${catFilter === "all" ? "active" : ""}`} onClick={() => setCatFilter("all")}>
          Todos os tipos
        </button>
        {([1, 2, 3] as CategoryId[]).map((cat) => (
          <button
            key={cat}
            type="button"
            className={`chip cat-${cat} ${catFilter === cat ? "active" : ""}`}
            onClick={() => setCatFilter(cat)}
          >
            {CATEGORIES[cat].short}
          </button>
        ))}
      </div>

      <p className="result-count">
        {filtered.length} de {contents.length} conteúdos
        {hasActiveSearch && (
          <>
            {" · "}
            <button
              type="button"
              className="btn-text"
              style={{ minHeight: 0, padding: 0 }}
              onClick={() => {
                setQuery("");
                setCatFilter("all");
                setStatusFilter("all");
              }}
            >
              Limpar busca e filtros
            </button>
          </>
        )}
      </p>

      <div className="content-grid">
        {filtered.map((c, index) => (
          <div
            key={c.id}
            style={{
              display: "grid",
              gridTemplateRows: "1fr",
              gap: 10,
              minWidth: 0,
            }}
          >
            <ContentCard
              content={c}
              index={index}
              onSetStatus={setStatus}
              onPatch={applyPatch}
              onDelete={deleteContent}
              onEditFreeVideo={onEditVideo}
            />
          </div>
        ))}
      </div>
      {filtered.length === 0 && (
        <div className="card empty-card">
          <p>Nenhum conteúdo encontrado com esses filtros.</p>
        </div>
      )}

      <PatternGuide />
    </div>
  );
}

function NewIdeaForm({
  onCreate,
}: {
  onCreate: (input: {
    title: string;
    hook: string;
    category: 1 | 2 | 3;
    sourceUrl: string;
    sourceHandle?: string | null;
  }) => Promise<void>;
}) {
  const [link, setLink] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<1 | 2 | 3>(1);
  const [hook, setHook] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!link.trim() || !title.trim()) return;
    setSaving(true);
    let handle: string | null = null;
    const m = link.match(/instagram\.com\/([A-Za-z0-9._]+)/);
    if (m) handle = `@${m[1]}`;
    await onCreate({
      title: title.trim(),
      hook: hook.trim() || "Gancho a escrever — ver o reel de referência.",
      category,
      sourceUrl: link.trim(),
      sourceHandle: handle,
    });
    setLink("");
    setTitle("");
    setHook("");
    setSaving(false);
  };

  return (
    <section className="card new-idea">
      <div className="new-idea-heading">
        <span className="new-idea-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
            <path d="m12 3 1.7 4.6L18 9l-4.3 1.4L12 15l-1.7-4.6L6 9l4.3-1.4L12 3Z" />
            <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" />
          </svg>
        </span>
        <div>
          <h2>Viu um reel e quer uma versão sua?</h2>
          <p className="section-sub">
            Cole o link aqui — ele vira uma ideia nova com status <strong>Ideia</strong>. Depois o
            Muse pesquisa, valida a fonte original e escreve o roteiro no padrão de roteiro.
          </p>
        </div>
      </div>
      <div className="fields">
        <div className="wide">
          <label className="field-label" htmlFor="new-idea-link">Link do reel</label>
          <div className="link-input">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
              <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
            </svg>
            <input
              id="new-idea-link"
              type="url"
              placeholder="https://www.instagram.com/reel/..."
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </div>
        </div>
        <input
          type="text"
          placeholder="Título da ideia (ex.: ROBÔ COZINHEIRO)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <select value={String(category)} onChange={(e) => setCategory(Number(e.target.value) as 1 | 2 | 3)} aria-label="Categoria da nova ideia">
          <option value="1">Cat 1 · Tecnologia</option>
          <option value="2">Cat 2 · Repositórios</option>
          <option value="3">Cat 3 · Prompts</option>
        </select>
        <div className="wide">
          <input
            type="text"
            placeholder="Gancho (opcional — 1 frase que dói)"
            value={hook}
            onChange={(e) => setHook(e.target.value)}
          />
        </div>
        <div className="wide">
          <button className="btn btn-primary" onClick={submit} disabled={saving || !link.trim() || !title.trim()}>
            {saving ? "Salvando…" : "＋ Salvar como ideia"}
          </button>
        </div>
      </div>
    </section>
  );
}

/* ================= Fontes =================
   Quem monitoramos. Daqui saem os posts que vão para Buscas Virais. */

/** Caminhos do Instagram que NÃO são perfil (link de post/reel/etc.). */
const IG_RESERVED = new Set([
  "reel", "reels", "p", "tv", "stories", "explore", "accounts",
  "direct", "inbox", "notifications", "about", "developer",
]);

/**
 * Normaliza "@perfil", "perfil" ou URL do Instagram para o handle puro
 * (sem @, minúsculo). Retorna { handle } ou { error } com mensagem pronta.
 */
function normalizeHandle(raw: string): { handle: string } | { error: string } {
  const value = raw.trim();
  if (!value) return { error: "Cole um @perfil ou o link do perfil." };

  let candidate = value;
  const urlMatch = value.match(/instagram\.com\/([^/?#\s]+)/i);
  if (urlMatch) {
    candidate = urlMatch[1];
  } else if (/^https?:\/\//i.test(value) || value.includes("/")) {
    return { error: "Isso não parece um perfil do Instagram. Cole o @perfil ou o link do perfil (instagram.com/perfil)." };
  }

  candidate = candidate.replace(/^@+/, "").replace(/\/+$/, "").toLowerCase();

  if (IG_RESERVED.has(candidate)) {
    return { error: "Isso é link de post/reel, não de perfil. Cole o @perfil ou o link do perfil (instagram.com/perfil)." };
  }
  if (!/^[a-z0-9._]{1,30}$/.test(candidate) || candidate.startsWith(".") || candidate.endsWith(".")) {
    return { error: "Perfil inválido — use só letras, números, ponto e underline, sem espaços (ex.: @perfil.ia)." };
  }
  return { handle: candidate };
}

function AddSourceForm({
  sources,
  addedSources,
  onUpdateAdded,
}: {
  sources: SourceItem[];
  addedSources: AddedSource[];
  onUpdateAdded: (next: AddedSource[]) => void;
}) {
  const [profile, setProfile] = useState("");
  const [category, setCategory] = useState<CategoryId>(1);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "erro"; text: string } | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeHandle(profile);
    if ("error" in normalized) {
      setFeedback({ kind: "erro", text: normalized.error });
      return;
    }
    const handle = `@${normalized.handle}`;

    if (normalized.handle === "perfil.referencia") {
      setFeedback({
        kind: "erro",
        text: "@perfil.referencia é espelho SÓ da estrutura do roteiro — nunca fonte de ideias. Ela não entra no monitoramento.",
      });
      return;
    }

    const existing = sources.find((s) => s.handle.toLowerCase() === handle);
    if (existing) {
      setFeedback({
        kind: "erro",
        text: `${handle} já está nas ${sources.length} fontes monitoradas (${CATEGORIES[existing.category].short} · Tier ${existing.tier}). Não precisa adicionar de novo.`,
      });
      return;
    }
    if (addedSources.some((s) => s.handle.toLowerCase() === handle)) {
      setFeedback({
        kind: "erro",
        text: `${handle} já está na sua lista de adicionadas, aguardando entrar no monitoramento.`,
      });
      return;
    }

    const added: AddedSource = {
      handle,
      url: `https://www.instagram.com/${normalized.handle}/`,
      category,
      addedAt: new Date().toISOString(),
      status: "aguardando-cron",
      note: note.trim(),
    };
    onUpdateAdded([added, ...addedSources]);
    setProfile("");
    setNote("");
    setFeedback({
      kind: "ok",
      text: `${handle} salvo em “Adicionadas por você” (${CATEGORIES[category].short}), aguardando entrar no monitoramento.`,
    });
  };

  return (
    <section className="card new-idea">
      <h2 className="section-title">Colar perfil para rastrear</h2>
      <p className="section-sub">
        Achou um perfil bom de IA/tecnologia? Cole aqui que ele entra na fila de
        monitoramento — os posts virais dele passam a alimentar as Buscas Virais.
      </p>
      <form onSubmit={submit}>
        <div className="field-grid" style={{ marginTop: 16 }}>
          <label className="wide">
            Perfil do Instagram
            <input
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="@perfil ou https://www.instagram.com/perfil/"
              value={profile}
              onChange={(e) => setProfile(e.target.value)}
            />
          </label>
          <label>
            Categoria
            <select
              value={String(category)}
              onChange={(e) => setCategory(Number(e.target.value) as CategoryId)}
            >
              <option value="1">Cat 1 · Tecnologia</option>
              <option value="2">Cat 2 · Repositórios</option>
              <option value="3">Cat 3 · Prompts</option>
            </select>
          </label>
          <label>
            Nota (opcional)
            <input
              type="text"
              placeholder="Por que esse perfil?"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="wide">
            <button type="submit" className="btn btn-primary" disabled={!profile.trim()}>
              ＋ Adicionar para rastrear
            </button>
          </div>
        </div>
      </form>
      {feedback && (
        <p
          role={feedback.kind === "erro" ? "alert" : "status"}
          style={{
            margin: "14px 0 0",
            fontWeight: 720,
            color: feedback.kind === "erro" ? "var(--red-dark)" : "#15803d",
          }}
        >
          {feedback.text}
        </p>
      )}
    </section>
  );
}

function SourcesPanel({
  sources,
  addedSources,
  onUpdateAdded,
}: {
  sources: SourceItem[];
  addedSources: AddedSource[];
  onUpdateAdded: (next: AddedSource[]) => void;
}) {
  const [catFilter, setCatFilter] = useState<"all" | CategoryId>("all");
  const [tierFilter, setTierFilter] = useState<"all" | "A" | "B">("all");
  const [query, setQuery] = useState("");

  const izabela = sources.find((s) => s.handle === "@perfil.referencia");
  const webSources = sources.filter((s) => s.type === "web");
  const igSources = sources.filter((s) => s.type === "instagram");
  const total = sources.length + addedSources.length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return igSources.filter((s) => {
      if (catFilter !== "all" && s.category !== catFilter) return false;
      if (tierFilter !== "all" && s.tier !== tierFilter) return false;
      if (q && !(s.handle.toLowerCase().includes(q) || s.why.toLowerCase().includes(q))) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources, catFilter, tierFilter, query]);

  const counts = useMemo(() => {
    const c: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    sources.forEach((s) => c[s.category]++);
    return c;
  }, [sources]);

  return (
    <div role="tabpanel" aria-label="Fontes">
      <div className="function-note">
        <p>
          <strong>Fontes = quem a gente vigia.</strong> São os perfis monitorados que
          alimentam as <strong>Buscas Virais</strong> — aqui não tem post nem roteiro, só a
          lista de quem olhar. {total} fontes no total ({sources.length} já monitoradas
          {addedSources.length > 0 ? ` + ${addedSources.length} adicionada${addedSources.length > 1 ? "s" : ""} por você` : ""}):
          {" "}{counts[1]} de Tecnologia · {counts[2]} de Repositórios · {counts[3]} de
          Prompts. Tier A = monitorar todo dia · Tier B = 2–3x por semana.
        </p>
      </div>

      <AddSourceForm
        sources={sources}
        addedSources={addedSources}
        onUpdateAdded={onUpdateAdded}
      />

      <section className="card">
        <h2 className="section-title">Adicionadas por você ({addedSources.length})</h2>
        <p className="section-sub">
          Fica salvo neste aparelho por enquanto: o cron diário passa a varrer cada perfil
          quando a fonte for incorporada ao monitoramento (a Fase 2 torna isso durável).
          Até lá, o selo mostra que ainda está aguardando.
        </p>
        {addedSources.length === 0 ? (
          <p style={{ margin: "12px 0 0", color: "var(--muted)" }}>
            Nenhum perfil adicionado ainda — cole o primeiro no formulário acima.
          </p>
        ) : (
          addedSources.map((s) => (
            <div className="source-row" key={s.handle}>
              <div className="source-main">
                <div className="source-title-line">
                  <a href={s.url} target="_blank" rel="noreferrer">
                    <strong>{s.handle}</strong>
                  </a>
                  <CategoryBadge category={s.category} />
                  <span className="status-pill wait">
                    <span className="dot" aria-hidden="true" />
                    aguardando entrar no monitoramento
                  </span>
                </div>
                {s.note && <p className="why">{s.note}</p>}
                <p className="example">
                  Adicionada em{" "}
                  {new Date(s.addedAt).toLocaleDateString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                  })}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-danger-ghost"
                onClick={() =>
                  onUpdateAdded(addedSources.filter((x) => x.handle !== s.handle))
                }
                aria-label={`Remover ${s.handle} das fontes adicionadas`}
              >
                Remover
              </button>
            </div>
          ))
        )}
      </section>

      {izabela && (
        <section className="card izabela-highlight">
          <h3>@perfil.referencia — espelho da estrutura, nunca fonte de ideias</h3>
          <p>
            <strong>
              Espelho SÓ da estrutura do roteiro — NUNCA fonte de ideias.
            </strong>{" "}
            {izabela.why} Antes de roteirizar, conferir se o assunto já apareceu num vídeo dela —
            se sim, descartar. As ideias vêm de outras fontes mundiais validadas.
          </p>
          <a href={izabela.url} target="_blank" rel="noreferrer">
            instagram.com/perfil.referencia ↗
          </a>
        </section>
      )}

      <section className="card">
        <h2 className="section-title">Fontes web</h2>
        <p className="section-sub">Monitoramento fora do Instagram — GitHub Trending e Product Hunt.</p>
        {webSources.map((s) => (
          <div className="source-row" key={s.handle}>
            <div className="source-main">
              <div className="source-title-line">
                <a href={s.url} target="_blank" rel="noreferrer">
                  <strong>{s.handle}</strong>
                </a>
                <span className={`tier-tag tier-${s.tier}`}>Tier {s.tier}</span>
                <CategoryBadge category={s.category} />
              </div>
              <p className="why">{s.why}</p>
              <p className="example">{s.example}</p>
            </div>
          </div>
        ))}
      </section>

      <div className="filters">
        <label className="search-wrap">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            className="search"
            placeholder="Buscar fonte por @perfil ou motivo…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select value={String(catFilter)} onChange={(e) => setCatFilter(e.target.value === "all" ? "all" : (Number(e.target.value) as CategoryId))} aria-label="Filtrar fontes por categoria">
          <option value="all">Todas as categorias</option>
          <option value="1">Cat 1 · Tecnologia ({counts[1]})</option>
          <option value="2">Cat 2 · Repositórios ({counts[2]})</option>
          <option value="3">Cat 3 · Prompts ({counts[3]})</option>
        </select>
        <select value={tierFilter} onChange={(e) => setTierFilter(e.target.value as "all" | "A" | "B")} aria-label="Filtrar fontes por tier">
          <option value="all">Tier A e B</option>
          <option value="A">Tier A — todo dia</option>
          <option value="B">Tier B — 2–3x/semana</option>
        </select>
      </div>

      <p className="section-sub">{filtered.length} fontes no Instagram com esses filtros.</p>

      <div className="card">
        {filtered.map((s) => (
          <div className="source-row" key={s.handle}>
            <div className="source-main">
              <div className="source-title-line">
                <a href={s.url} target="_blank" rel="noreferrer">
                  <strong>{s.handle}</strong>
                </a>
                <span className={`tier-tag tier-${s.tier}`}>Tier {s.tier}</span>
                <CategoryBadge category={s.category} />
                {s.structureOnly && <span className="badge structure-badge">Estrutura apenas</span>}
              </div>
              <p className="why">{s.why}</p>
              {s.example && <p className="example">“{s.example}”</p>}
            </div>
            <span className="saved-count">{s.savedPosts} salvos</span>
          </div>
        ))}
        {filtered.length === 0 && <p>Nenhuma fonte encontrada com esses filtros.</p>}
      </div>
    </div>
  );
}

/* ================= Buscas Virais =================
   Matéria-prima: post DOS OUTROS ranqueado por engajamento. */

function ViralsPanel({
  contents,
  onSeeIdea,
}: {
  contents: ContentItem[];
  onSeeIdea: (content: ContentItem) => void;
}) {
  const [catFilter, setCatFilter] = useState<"all" | CategoryId>("all");
  const ranked = useMemo(() => {
    const withEng = contents.filter((c) => engagement(c) > 0);
    const list = catFilter === "all" ? withEng : withEng.filter((c) => c.category === catFilter);
    return [...list].sort((a, b) => engagement(b) - engagement(a));
  }, [contents, catFilter]);
  const noEng = useMemo(() => contents.filter((c) => engagement(c) === 0), [contents]);

  return (
    <div role="tabpanel" aria-label="Buscas Virais">
      <div className="function-note">
        <p>
          <strong>Buscas Virais = matéria-prima.</strong> Aqui é o post{" "}
          <strong>dos outros</strong>, ranqueado por engajamento (likes + comentários do post
          de origem) — ainda não é roteiro seu. Quando um viral vira roteiro, ele aparece em{" "}
          <strong>Ideias</strong>; use “Ver a ideia” para pular direto para lá.
        </p>
      </div>

      <p className="note" style={{ marginBottom: 18 }}>
        Hoje este ranking mostra as referências que <strong>já viraram ideia</strong> — por
        isso cada item tem “Ver a ideia”. Os candidatos crus da varredura diária das Fontes
        entram aqui na próxima fase, antes de roteirizar.
      </p>

      <div className="chip-row" aria-label="Filtrar virais por tipo">
        <button type="button" className={`chip ${catFilter === "all" ? "active" : ""}`} onClick={() => setCatFilter("all")}>
          Todos os tipos
        </button>
        {([1, 2, 3] as CategoryId[]).map((cat) => (
          <button key={cat} type="button" className={`chip cat-${cat} ${catFilter === cat ? "active" : ""}`} onClick={() => setCatFilter(cat)}>
            {CATEGORIES[cat].short}
          </button>
        ))}
      </div>

      <div className="card">
        <ol className="viral-list">
          {ranked.map((c, i) => (
            <li className="viral-item" key={c.id}>
              <div className="viral-head">
                <span className="viral-title">
                  <span className="rank-number">{String(i + 1).padStart(2, "0")}</span>
                  <strong>{c.title}</strong>
                </span>
                <span className="viral-metrics">
                  ❤️ {formatNumber(c.refLikes)} · 💬 {formatNumber(c.refComments)} ·{" "}
                  <strong>🔥 {formatNumber(engagement(c))}</strong>
                </span>
              </div>
              <div className="badges-row">
                <CategoryBadge category={c.category} />
                <StatusBadge status={c.status} />
                {c.ctaKeyword && <span className="badge cta-badge">Comenta {c.ctaKeyword}</span>}
                {c.sourceHandle && <span className="lot-tag">de {c.sourceHandle}</span>}
              </div>
              <p className="hook-mini">Gancho: “{c.hook}”</p>
              <div className="row-actions" style={{ marginTop: 12 }}>
                <button type="button" className="btn btn-primary" onClick={() => onSeeIdea(c)}>
                  Ver a ideia →
                </button>
                {c.sourceUrl && (
                  <a
                    className="btn"
                    href={c.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Ver post de origem de ${c.title}`}
                  >
                    Ver post de origem ↗
                  </a>
                )}
              </div>
            </li>
          ))}
        </ol>
        {ranked.length === 0 && <p>Nenhum conteúdo com engajamento medido nesse filtro.</p>}
      </div>

      {noEng.length > 0 && (
        <div className="card">
          <h2 className="section-title">
            Sem engajamento de referência medido ({noEng.length})
          </h2>
          <p className="section-sub">
            Vieram de notícia mundial ou blog oficial, não de post viral — o gancho vale pelo fato,
            não pelo like.
          </p>
          <ul className="mini-list">
            {noEng.map((c) => (
              <li key={c.id}>
                <div className="row">
                  <strong>{c.title}</strong>
                  <CategoryBadge category={c.category} />
                </div>
                <p className="hook-mini">“{c.hook}”</p>
                <div className="row-actions" style={{ marginTop: 10 }}>
                  <button type="button" className="btn" onClick={() => onSeeIdea(c)}>
                    Ver a ideia →
                  </button>
                  {c.sourceUrl && (
                    <a
                      className="btn"
                      href={c.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Ver post de origem de ${c.title}`}
                    >
                      Ver post de origem ↗
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
