"use client";

import { useEffect, useState } from "react";
import type { ContentItem, StatusId } from "@/lib/types";
import { CATEGORIES, STATUSES, engagement, formatNumber } from "@/lib/types";
import { CategoryBadge, StatusBadge } from "./Badges";
import ReviewReport, { ReviewBadge } from "./ReviewReport";
import type { ContentPatch } from "@/lib/store";

interface Props {
  content: ContentItem;
  index?: number;
  onSetStatus: (id: string, status: StatusId, editor?: "muse" | "claude", estilo?: "arquivo-editorial") => void;
  onPatch: (id: string, patch: ContentPatch) => void;
  onDelete: (id: string) => void;
  /** Porta visível para o editor livre a partir deste roteiro. */
  onEditFreeVideo?: (id: string) => void;
  compact?: boolean;
}

/**
 * Fluxo visível: Ideia → Produção → Em revisão (revisor) → Em aprovação → Postado.
 * Ids internos antigos (a-gravar/gravado) ficam por compatibilidade.
 */
const PRIMARY_ACTION: Record<StatusId, { label: string; next: StatusId }> = {
  ideia: { label: "Enviar para produção", next: "a-gravar" },
  "a-gravar": { label: "Mover para Em revisão", next: "em-revisao" },
  "em-edicao": { label: "Mover para Em revisão", next: "em-revisao" },
  "em-revisao": { label: "Voltar para produção", next: "a-gravar" },
  gravado: { label: "Marcar como postado", next: "postado" },
  postado: { label: "Reenviar para produção", next: "a-gravar" },
};

export default function ContentCard({
  content,
  index = 0,
  onSetStatus,
  onPatch,
  onDelete,
  onEditFreeVideo,
  compact,
}: Props) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [observation, setObservation] = useState(content.observation ?? "");
  const [observationMsg, setObservationMsg] = useState("");
  const [form, setForm] = useState({
    title: content.title,
    hook: content.hook,
    script: content.script,
    caption: content.caption,
    ctaKeyword: content.ctaKeyword ?? "",
  });

  useEffect(() => {
    setObservation(content.observation ?? "");
  }, [content.id, content.observation]);

  const cat = CATEGORIES[content.category];
  const primary = PRIMARY_ACTION[content.status];
  const eng = engagement(content);
  const hasEngagement = content.refLikes !== null || content.refComments !== null;
  const observationDirty = observation.trim() !== (content.observation ?? "").trim();

  const saveEdit = () => {
    onPatch(content.id, {
      title: form.title,
      hook: form.hook,
      script: form.script,
      caption: form.caption,
      ctaKeyword: form.ctaKeyword.trim() === "" ? null : form.ctaKeyword.trim().toUpperCase(),
    });
    setEditing(false);
  };

  const saveObservation = () => {
    onPatch(content.id, { observation: observation.trim() });
    setObservationMsg(
      observation.trim()
        ? "Observação salva. Ela vai junto no briefing quando enviar para produção."
        : "Observação apagada.",
    );
  };

  return (
    <article className="card content-card" style={{ borderTop: `4px solid ${cat.color}` }}>
      <div className="card-head">
        <div className="card-heading">
          <span className="card-number" aria-hidden="true">
            {String(index + 1).padStart(2, "0")}
          </span>
          <div>
            <h3 className="card-title">{content.title}</h3>
            <div className="badges-row">
              <CategoryBadge category={content.category} />
              <StatusBadge status={content.status} />
              {(content.status === "em-revisao" || content.review) && (
                <ReviewBadge review={content.review} gate={content.reviewGate} />
              )}
              {content.ctaKeyword && (
                <span className="badge cta-badge" title="Palavra-chave do CTA">
                  Comenta {content.ctaKeyword}
                </span>
              )}
              <span className="lot-tag">{content.lot}</span>
            </div>
          </div>
        </div>
        <span className="eng-chip" title="Engajamento da referência (likes + comentários)">
          {hasEngagement ? `🔥 ${formatNumber(eng)}` : "Sem ref. medida"}
        </span>
      </div>

      <p className="hook">“{content.hook}”</p>
      <p className="measure-line">
        <strong>Medir:</strong>{" "}
        {hasEngagement
          ? `engajamento da referência · ${formatNumber(eng)} interações`
          : "saves, shares e comentários depois de postar"}
      </p>

      <dl className="meta">
        <div>
          <dt>Fonte de origem</dt>
          <dd>
            {content.sourceUrl ? (
              <a href={content.sourceUrl} target="_blank" rel="noreferrer">
                {content.sourceHandle ?? content.sourceUrl}
              </a>
            ) : (
              content.sourceHandle ?? "—"
            )}
          </dd>
        </div>
        {hasEngagement && (
          <div>
            <dt>Engajamento da referência</dt>
            <dd>
              ❤️ {formatNumber(content.refLikes)} · 💬 {formatNumber(content.refComments)}
            </dd>
          </div>
        )}
        <div>
          <dt>Drive</dt>
          <dd>
            {content.driveUrl ? (
              <a href={content.driveUrl} target="_blank" rel="noreferrer">
                Abrir pasta no Drive ↗
              </a>
            ) : (
              "—"
            )}
          </dd>
        </div>
      </dl>

      {editing ? (
        <div className="edit-form">
          <label>
            Título
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label>
            Gancho
            <textarea rows={3} value={form.hook} onChange={(e) => setForm({ ...form, hook: e.target.value })} />
          </label>
          <label>
            Roteiro completo
            <textarea rows={10} value={form.script} onChange={(e) => setForm({ ...form, script: e.target.value })} />
          </label>
          <label>
            Legenda
            <textarea rows={4} value={form.caption} onChange={(e) => setForm({ ...form, caption: e.target.value })} />
          </label>
          {(content.category === 2 || content.category === 3) && (
            <label>
              Palavra-chave do CTA
              <input
                value={form.ctaKeyword}
                onChange={(e) => setForm({ ...form, ctaKeyword: e.target.value })}
                placeholder="Ex.: MAC"
              />
            </label>
          )}
          <div className="row-actions">
            <button className="btn btn-primary" onClick={saveEdit}>
              Salvar alterações
            </button>
            <button className="btn" onClick={() => setEditing(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Ações principais sempre visíveis, sem precisar expandir. */}
          <div className="card-main-actions">
            <button
              className="btn btn-primary"
              onClick={() => onSetStatus(content.id, primary.next, primary.next === "a-gravar" ? "muse" : undefined)}
            >
              {primary.next === "a-gravar" ? `${primary.label} · Muse` : primary.label}
            </button>
            {primary.next === "a-gravar" && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onSetStatus(content.id, "a-gravar", "claude")}
                title="Dispara o Claude no PC: edita pelo método, passa no revisor e devolve para Em aprovação"
              >
                {primary.label} · Claude
              </button>
            )}
            {primary.next === "a-gravar" && (
              <button
                type="button"
                className="btn"
                onClick={() => onSetStatus(content.id, "a-gravar", "claude", "arquivo-editorial")}
                title="Claude edita no estilo Arquivo Editorial (Método 05): papel envelhecido, recortes de arquivo, acento laranja"
              >
                🗞️ Claude · Arquivo Editorial
              </button>
            )}
            {onEditFreeVideo && (
              <button
                type="button"
                className="btn btn-edit-free"
                onClick={() => onEditFreeVideo(content.id)}
              >
                Editar vídeo desse roteiro
              </button>
            )}
          </div>
          <p className="hint" style={{ marginTop: 8 }}>
            {content.status === "ideia"
              ? `Enviar para produção aprova e dispara a edição automática pelo ${
                  content.category === 1 ? "Método 02 · Notícias" : "Método 01 · Ferramentas"
                }. Editar vídeo abre o editor livre, no seu estilo.`
              : "Fluxo: Ideia → Produção → Em revisão (agente revisor) → Em aprovação → Postado. Só pacote com revisão aprovada chega em Em aprovação."}
          </p>

          {!compact && (
            <div className="expand-block">
              <button
                className="btn btn-ghost"
                onClick={() => setOpen(!open)}
                aria-expanded={open}
              >
                {open ? "▾ Ocultar roteiro completo" : "▸ Ver roteiro completo"}
              </button>
              {open && (
                <div className="script-sections">
                  {(content.review || content.status === "em-revisao") && (
                    <ReviewReport review={content.review} gate={content.reviewGate} />
                  )}
                  <section className="script-section">
                    <h4>Fonte de origem</h4>
                    <p style={{ margin: 0 }}>
                      {content.sourceUrl ? (
                        <a href={content.sourceUrl} target="_blank" rel="noreferrer">
                          {content.sourceHandle ?? content.sourceUrl} ↗
                        </a>
                      ) : (
                        content.sourceHandle ?? "Sem fonte registrada"
                      )}
                      {hasEngagement
                        ? ` · ❤️ ${formatNumber(content.refLikes)} · 💬 ${formatNumber(content.refComments)}`
                        : ""}
                    </p>
                  </section>

                  <section className="script-section">
                    <h4>Gancho</h4>
                    <pre>{content.hook || "—"}</pre>
                  </section>

                  <section className="script-section">
                    <h4>Roteiro</h4>
                    <pre>{content.script || "Roteiro ainda não escrito."}</pre>
                  </section>

                  <section className="script-section">
                    <h4>Legenda</h4>
                    <pre>{content.caption || "—"}</pre>
                  </section>

                  {(content.category === 2 || content.category === 3) && (
                    <section className="script-section">
                      <h4>CTA e DM</h4>
                      <p style={{ margin: "0 0 8px" }}>
                        {content.ctaKeyword ? (
                          <>
                            Palavra-chave: <strong>Comenta {content.ctaKeyword}</strong>
                          </>
                        ) : (
                          "Palavra-chave ainda não definida."
                        )}
                      </p>
                      {content.dm ? (
                        <pre>{content.dm}</pre>
                      ) : (
                        <p style={{ margin: 0 }}>DM ainda não escrita.</p>
                      )}
                    </section>
                  )}
                  {content.category === 1 && (
                    <section className="script-section">
                      <h4>Fechamento</h4>
                      <p style={{ margin: 0 }}>
                        Cat 1 fecha no compartilhar — sem CTA, sem DM, sem link.
                      </p>
                    </section>
                  )}

                  <section className="script-section observation-box">
                    <h4>Sua observação para a produção</h4>
                    <label className="observation-label">
                      O que o agente deve saber ao produzir/editar
                      <textarea
                        rows={3}
                        value={observation}
                        onChange={(e) => {
                          setObservation(e.target.value);
                          setObservationMsg("");
                        }}
                        placeholder="Ex.: edita isso aqui dentro, troca a abertura, capricha na capa…"
                      />
                    </label>
                    <div className="row-actions" style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={saveObservation}
                        disabled={!observationDirty}
                      >
                        Salvar observação
                      </button>
                      {content.observation?.trim() && !observationDirty && (
                        <span className="hint" style={{ margin: 0 }}>
                          Salva junto ao conteúdo e ao briefing de produção.
                        </span>
                      )}
                    </div>
                    {observationMsg && (
                      <p className="note" role="status" style={{ marginTop: 10 }}>
                        {observationMsg}
                      </p>
                    )}
                  </section>
                </div>
              )}
            </div>
          )}

          <div className="row-actions card-actions">
            <select
              className="select-inline"
              value=""
              onChange={(e) => onSetStatus(content.id, e.target.value as StatusId)}
              aria-label={`Mudar etapa de ${content.title}`}
              title="Mudar etapa"
            >
              <option value="" disabled>
                Mudar etapa
              </option>
              {Object.entries(STATUSES).map(([value, s]) => {
                const gateBlocked =
                  value === "gravado" &&
                  content.status !== "gravado" &&
                  content.status !== "postado" &&
                  content.reviewGate !== "aprovado";
                return (
                  <option key={value} value={value} disabled={gateBlocked}>
                    {s.label}
                    {gateBlocked ? " (só com revisão aprovada)" : ""}
                  </option>
                );
              })}
            </select>
            <button className="btn btn-text" onClick={() => setEditing(true)}>
              Editar textos
            </button>
            {confirmDelete ? (
              <>
                <button className="btn btn-danger" onClick={() => onDelete(content.id)}>
                  Confirmar exclusão
                </button>
                <button className="btn btn-text" onClick={() => setConfirmDelete(false)}>
                  Cancelar
                </button>
              </>
            ) : (
              <button className="btn btn-danger-ghost" onClick={() => setConfirmDelete(true)}>
                Excluir
              </button>
            )}
          </div>
        </>
      )}
    </article>
  );
}
