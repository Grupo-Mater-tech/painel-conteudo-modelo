export type CategoryId = 1 | 2 | 3;

import type { PipelineReview } from "./review";

export type StatusId = "ideia" | "a-gravar" | "em-revisao" | "gravado" | "postado" | "em-edicao";

export type PipelineJobType = "openreply-campaign" | "upload-post" | "agent-next-step";
export type PipelineJobStatus =
  | "aguardando-agente"
  | "aguardando-post"
  | "aguardando-conexao"
  | "pronta-para-importar"
  | "processando"
  | "agendado"
  | "concluido"
  | "erro"
  | "cancelado";

export interface PipelineJob {
  id: string;
  dedupeKey: string;
  type: PipelineJobType;
  status: PipelineJobStatus;
  contentId: string;
  title: string;
  videoUrl: string | null;
  note: string;
  detail?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface PipelineTimelineEvent {
  id: string;
  at: string;
  type: string;
  label: string;
  note?: string;
}

export interface ContentPipelineInfo {
  projectId: string | null;
  projectStatus: string | null;
  projectUpdatedAt: string | null;
  method: string | null;
  stages: { name: string; status: string; note: string; updatedAt: string }[];
  packageVideoUrl: string | null;
  packageCoverUrl: string | null;
  packageReadyAt: string | null;
  packageApprovedAt: string | null;
  approvedVideoUrl: string | null;
  adjustmentNote: string | null;
  adjustmentAt: string | null;
  jobs: PipelineJob[];
  timeline: PipelineTimelineEvent[];
}

export interface ContentItem {
  id: string;
  title: string;
  slug: string;
  category: CategoryId;
  categoryName: string;
  status: StatusId;
  hook: string;
  script: string;
  caption: string;
  dm: string | null;
  ctaKeyword: string | null;
  sourceHandle: string | null;
  sourceUrl: string | null;
  refLikes: number | null;
  refComments: number | null;
  driveUrl: string | null;
  driveFolderId: string | null;
  lot: string;
  /** observação do dono para quem for produzir/editar ("edita isso aqui") */
  observation?: string;
  /** última revisão do agente revisor (gate antes de Em aprovação), anexada pelo servidor */
  review?: PipelineReview | null;
  /** gate calculado pelo servidor contra o vídeo do pacote atual */
  reviewGate?: "aprovado" | "reprovado" | "aguardando-revisao" | null;
  /** andamento real anexado pelo servidor: projeto, etapas, jobs e linha do tempo */
  pipeline?: ContentPipelineInfo | null;
}

export interface SourceItem {
  handle: string;
  category: CategoryId;
  tier: "A" | "B";
  savedPosts: number;
  why: string;
  example: string;
  structureOnly: boolean;
  type: "instagram" | "web";
  url: string;
}

export const CATEGORIES: Record<
  CategoryId,
  { label: string; short: string; color: string; bg: string; description: string }
> = {
  1: {
    label: "Tecnologia",
    short: "Cat 1 · Tecnologia",
    color: "#0B2A5B",
    bg: "#E3EBF7",
    description:
      "Assuntos globais que qualquer pessoa entende — robôs, celulares, IA no dia a dia.",
  },
  2: {
    label: "Repositórios e ferramentas",
    short: "Cat 2 · Repositórios",
    color: "#1D6FF2",
    bg: "#E1EDFE",
    description:
      "Repo ou ferramenta open source. CTA de palavra-chave + DM com o link.",
  },
  3: {
    label: "Prompts e tutoriais",
    short: "Cat 3 · Prompts",
    color: "#7C3AED",
    bg: "#F1EAFE",
    description: "Prompt ou tutorial. CTA de palavra-chave + DM com o prompt.",
  },
};

/**
 * Rótulos visíveis do fluxo dele: Ideia → Produção → Em revisão → Em aprovação → Postado.
 * Os ids internos (a-gravar/gravado) ficam por compatibilidade com
 * contents.json, cron e MCP — só o nome na tela muda.
 */
export const STATUSES: Record<StatusId, { label: string; color: string; bg: string }> = {
  ideia: { label: "Ideia", color: "#57534E", bg: "#F5F5F4" },
  "a-gravar": { label: "Produção", color: "#0B2A5B", bg: "#E3EBF7" },
  "em-revisao": { label: "Em revisão", color: "#9A3412", bg: "#FFEDD5" },
  gravado: { label: "Em aprovação", color: "#92400E", bg: "#FEF3C7" },
  postado: { label: "Postado", color: "#15803D", bg: "#DCFCE7" },
  "em-edicao": { label: "Em edição", color: "#123B7A", bg: "#E0F2FE" },
};

export const STATUS_ORDER: StatusId[] = ["ideia", "a-gravar", "em-revisao", "gravado", "postado"];

export function engagement(c: ContentItem): number {
  return (c.refLikes ?? 0) + (c.refComments ?? 0);
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("pt-BR");
}
