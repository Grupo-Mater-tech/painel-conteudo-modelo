"use client";

import type { PipelineReview } from "@/lib/review";
import { missingChecklistItems, reviewSummaryLabel } from "@/lib/review";

/** Selo curto do gate para cards: aprovado / reprovado / aguardando revisor. */
export function ReviewBadge({
  review,
  gate,
}: {
  review?: PipelineReview | null;
  gate?: "aprovado" | "reprovado" | "aguardando-revisao" | null;
}) {
  const state = gate ?? (review ? review.verdict : "aguardando-revisao");
  const style =
    state === "aprovado"
      ? { background: "#DCFCE7", color: "#15803D" }
      : state === "reprovado"
        ? { background: "#FEE2E2", color: "#B91C1C" }
        : { background: "#FFEDD5", color: "#9A3412" };
  const outdated =
    state === "aguardando-revisao" && review?.verdict === "aprovado";
  const label =
    state === "aprovado"
      ? "✓ Revisor aprovou"
      : state === "reprovado"
        ? "✕ Revisor reprovou"
        : outdated
          ? "◐ Re-revisão necessária (checklist nova)"
          : "◐ Aguardando revisor";
  return (
    <span className="badge" style={style} title="Gate do agente revisor, antes da sua aprovação">
      {label}
    </span>
  );
}

/**
 * Relatório completo do agente revisor: veredito, checklist item a item
 * (passou/falhou + observação), correções e frames conferidos.
 * Sem revisão registrada, explica o gate em vez de fingir que foi revisado.
 */
export default function ReviewReport({
  review,
  gate,
  currentVideoUrl,
  compact,
}: {
  review?: PipelineReview | null;
  gate?: "aprovado" | "reprovado" | "aguardando-revisao" | null;
  currentVideoUrl?: string;
  compact?: boolean;
}) {
  if (!review) {
    return (
      <div className="note" style={{ marginTop: 14 }}>
        <p style={{ margin: 0 }}>
          <strong>🔎 Revisão do agente revisor:</strong> ainda não registrada. Pela sua regra,
          nenhum pacote novo chega em Em aprovação sem o revisor assistir ao vídeo e aprovar a
          checklist de 11 itens (sobreposição, centralização/margens sem corte, zero
          tag×rosto/rótulo×texto/ficha×legenda, legenda, composição, elemento solto, sincronia,
          pronúncia conferida por transcrição × roteiro, fatos, método e loudness). Pacote sem
          revisão fica segurado em <strong>Em revisão</strong>.
        </p>
      </div>
    );
  }
  const approved = review.verdict === "aprovado";
  const missing = approved ? missingChecklistItems(review) : [];
  const outdatedChecklist = approved && missing.length > 0;
  const staleVideo =
    Boolean(currentVideoUrl) && review.videoUrl !== currentVideoUrl;
  const when = new Date(review.at).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const frames = Array.isArray(review.framesChecked)
    ? `${review.framesChecked.length} frames (${review.framesChecked.join(", ")})`
    : `${review.framesChecked} frames`;
  return (
    <div
      className="note"
      style={{
        marginTop: 14,
        borderColor: approved ? "#86EFAC" : "#FCA5A5",
        background: approved ? "#F0FDF4" : "#FEF2F2",
      }}
    >
      <p style={{ marginTop: 0, marginBottom: 8 }}>
        <strong>
          {approved ? "✅" : "⛔"} {reviewSummaryLabel(review)}
        </strong>{" "}
        <span className="hint" style={{ margin: 0 }}>
          · {review.reviewer} · {when} · conferiu {frames}
        </span>
      </p>
      {outdatedChecklist && (
        <p className="hint" style={{ marginTop: 0 }}>
          ⚠️ Esta aprovação é da checklist anterior e <strong>não libera mais</strong> a
          postagem: faltam conferir {missing.map((m) => m.label).join("; ")}. O pacote está
          intacto — o revisor precisa re-revisar este vídeo na checklist atual de 11 itens.
        </p>
      )}
      {staleVideo && (
        <p className="hint" style={{ marginTop: 0 }}>
          Atenção: esta revisão foi de uma versão anterior do vídeo. A versão atual precisa de
          revisão nova antes de entrar em Em aprovação.
        </p>
      )}
      {!compact && (
        <div>
          {review.checklist.map((item) => (
            <div
              key={item.id}
              className={`check-row ${item.passed ? "ok" : "atencao"}`}
              style={{ borderBottom: "1px solid var(--line)", padding: "6px 0" }}
            >
              <span className="check-ico" aria-hidden="true">
                {item.passed ? "✓" : "✕"}
              </span>
              <span>
                {item.label}
                {item.note ? (
                  <span className="hint" style={{ display: "block" }}>
                    {item.note}
                  </span>
                ) : null}
              </span>
            </div>
          ))}
          {missing.map((item) => (
            <div
              key={item.id}
              className="check-row atencao"
              style={{ borderBottom: "1px solid var(--line)", padding: "6px 0" }}
            >
              <span className="check-ico" aria-hidden="true">
                ?
              </span>
              <span>
                {item.label}
                <span className="hint" style={{ display: "block" }}>
                  Não conferido na revisão anterior — item novo do gate endurecido.
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
      {review.transcriptionCheck && (
        <p style={{ marginBottom: 6 }}>
          🎙️ Pronúncia (transcrição automática × roteiro): termos conferidos{" "}
          {review.transcriptionCheck.termsChecked.join(", ") || "—"}
          {review.transcriptionCheck.divergences?.length
            ? ` · divergências: ${review.transcriptionCheck.divergences.join("; ")}`
            : " · sem divergência"}
          {review.transcriptionCheck.method ? ` (${review.transcriptionCheck.method})` : ""}
        </p>
      )}
      {review.notes && <p style={{ marginBottom: 6 }}>{review.notes}</p>}
      {review.corrections.length > 0 && (
        <div>
          <strong>Correções pedidas ao produtor:</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
            {review.corrections.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      {gate === "aguardando-revisao" && approved && staleVideo && (
        <p className="hint" style={{ marginBottom: 0 }}>
          Gate: aguardando revisão da versão atual.
        </p>
      )}
    </div>
  );
}
