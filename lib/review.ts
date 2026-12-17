/**
 * Gate do agente revisor (regra do dono, 2026-12-15): nenhum pacote chega
 * em "Em aprovação" sem um agente revisor independente ter assistido/analisado
 * o vídeo final e registrado veredito aprovado. Fluxo:
 * Produção → Em revisão (revisor) → só aprovado → Em aprovação (dono).
 * Reprovado segura o pacote em Em revisão e volta para o produtor com as
 * correções. A revisão vale para UM videoUrl: versão nova do vídeo exige
 * revisão nova.
 *
 * Endurecimento 2026-12-15 17:55 (falha real): o revisor aprovou o
 * PLANO MUSK V2 com rosto descentralizado/cortado, tag sobre o rosto,
 * rótulo sobreposto a texto e pronúncia errada de "IA". A checklist
 * genérica de 8 itens não pegou — virou 11 itens, com 3 explícitos e
 * bloqueantes (centralização/margens, zero sobreposição
 * tag×rosto/rótulo×texto/ficha×legenda incl. transições, pronúncia
 * conferida por transcrição automática × roteiro), evidência (note)
 * obrigatória nesses 3 e `transcriptionCheck` estruturado. Aprovação
 * registrada na checklist antiga NÃO libera mais o gate: o pacote fica
 * intacto, mas precisa de re-revisão na checklist atual antes de postar.
 */

export type ReviewVerdict = "aprovado" | "reprovado";

export interface ReviewChecklistItem {
  id: string;
  label: string;
  passed: boolean;
  note?: string;
}

export interface PipelineReview {
  id: string;
  contentId: string;
  projectId: string;
  /** vídeo exato que foi revisado — o gate só libera este videoUrl */
  videoUrl: string;
  verdict: ReviewVerdict;
  checklist: ReviewChecklistItem[];
  notes: string;
  corrections: string[];
  /** quantos frames o revisor conferiu (número) ou os timestamps conferidos */
  framesChecked: number | string[];
  /** versão da checklist em que a revisão foi registrada (atual: 2) */
  checklistVersion?: number;
  /** conferência de pronúncia: transcrição automática comparada ao roteiro */
  transcriptionCheck?: {
    termsChecked: string[];
    divergences?: string[];
    method?: string;
  };
  reviewer: string;
  at: string;
}

export const REVIEW_CHECKLIST_VERSION = 2;

/** Itens que exigem evidência escrita (note) — sem note, o servidor recusa. */
export const REVIEW_EVIDENCE_REQUIRED_IDS = [
  "centralizacao-margens-seguras",
  "sobreposicao-tag-rosto-texto",
  "pronuncia-transcricao",
];

/** Checklist objetiva obrigatória do revisor — os 11 itens, sempre todos. */
export const REVIEW_CHECKLIST: { id: string; label: string; hint: string }[] = [
  {
    id: "sobreposicao",
    label: "Sem sobreposição de elementos",
    hint: "Nada cobre nada: legenda, cards, CTA, selo e imagens não se atropelam em nenhum frame, inclusive no final e nas transições.",
  },
  {
    id: "centralizacao-margens-seguras",
    label: "Sujeito centralizado, margens seguras, sem corte",
    hint: "Em CADA plano: rosto/sujeito centralizado (ou composição intencional evidente), com respiro das bordas e da interface; cabeça, queixo e laterais sem corte não intencional — conferir zoom/crop de foto plano a plano, não só o plano principal. Evidência obrigatória no note (planos/timestamps conferidos).",
  },
  {
    id: "sobreposicao-tag-rosto-texto",
    label: "Zero sobreposição tag×rosto / rótulo×texto / ficha×legenda",
    hint: "Tag/selo nunca sobre rosto (principalmente olhos), rótulo nunca sobre texto que já está na imagem, ficha/card nunca sobre a legenda — inclusive nos frames de transição (entrada/saída de cada elemento), não só no plano parado. Evidência obrigatória no note (timestamps conferidos).",
  },
  {
    id: "legenda-zona-segura",
    label: "Legenda dentro da zona segura",
    hint: "Legenda na altura do método, sem cobrir CTA/interface do Instagram e sem ficar alta demais.",
  },
  {
    id: "composicao-equilibrada",
    label: "Composição equilibrada, sem vazio",
    hint: "Quadro preenchido de forma equilibrada — nada espremido no topo com vazio embaixo (ou o contrário).",
  },
  {
    id: "sem-elemento-solto",
    label: "Sem elemento solto",
    hint: "Nenhum elemento órfão flutuando sem função; tudo ancorado na grade do método.",
  },
  {
    id: "legenda-voz-sincronia",
    label: "Legenda sincronizada com a voz",
    hint: "Palavra a palavra acompanha a narração oficial, sem adiantar nem atrasar.",
  },
  {
    id: "pronuncia-transcricao",
    label: "Pronúncia conferida por transcrição automática × roteiro",
    hint: "Transcrever o áudio FINAL (ASR) e comparar com o roteiro: siglas, nomes próprios e números/preços/datas têm que sair como o roteiro manda. Divergência = reprovado e regenerar a narração. Exige transcriptionCheck {termsChecked[], divergences[]} + evidência no note. ATENÇÃO IA: no texto de TTS, IA se escreve í-á (legenda exibe IA); ASR normaliza tudo para IA e NÃO pega a pronúncia errada — conferir a grafia no texto de narração e ouvir/analisar o trecho (i-á correto = duas sílabas, F1 sobe ~300→850 Hz).",
  },
  {
    id: "fatos-numeros",
    label: "Fatos e números corretos",
    hint: "Todo número, preço, nome e afirmação na tela/legenda confere com a fonte; especulação marcada como especulação.",
  },
  {
    id: "metodo-respeitado",
    label: "Método respeitado (01 Strata / 02 Dados Falsos)",
    hint: "Método 01: palco/motion Strata, revelação só depois da virada + CTA. Método 02: imagem real estilo telejornal (não ilustração genérica), fecha no compartilhar sem CTA.",
  },
  {
    id: "loudness-cauda",
    label: "Loudness e cauda no alvo",
    hint: "≈ -15 LUFS (loudnorm=I=-15:TP=-1.5:LRA=11), sem clipping, e cauda final sem silêncio morto nem corte seco.",
  },
];

export const REVIEW_CHECKLIST_IDS = REVIEW_CHECKLIST.map((c) => c.id);

export function reviewSummaryLabel(review: PipelineReview | null | undefined): string {
  if (!review) return "Aguardando agente revisor";
  return review.verdict === "aprovado"
    ? "Revisor aprovou ✓"
    : "Revisor reprovou — correções pendentes";
}

/** Itens da checklist atual ausentes ou não aprovados numa revisão antiga. */
export function missingChecklistItems(
  review: PipelineReview | null | undefined,
): { id: string; label: string }[] {
  if (!review) return REVIEW_CHECKLIST.map(({ id, label }) => ({ id, label }));
  const byId = new Map(review.checklist.map((c) => [c.id, c]));
  return REVIEW_CHECKLIST.filter((def) => byId.get(def.id)?.passed !== true).map(
    ({ id, label }) => ({ id, label }),
  );
}

/** Só libera o gate aprovação com TODOS os itens da checklist atual passados. */
export function reviewReleasesGate(review: PipelineReview | null | undefined): boolean {
  return review?.verdict === "aprovado" && missingChecklistItems(review).length === 0;
}
