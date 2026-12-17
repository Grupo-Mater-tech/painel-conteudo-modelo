"use client";

/**
 * Edição de vídeo: DOIS caminhos separados (esclarecido pelo dono em
 * 2026-12-15 14:28):
 *
 * 1. AUTOMÁTICO OFICIAL — aprovar um conteúdo dispara a edição pelo
 *    Método 01 ou 02 conforme o tipo (ensureProjectForContent). Identidade,
 *    legenda e voz são as do método; ninguém escolhe nada por vídeo.
 * 2. EDITOR LIVRE — a aba Editor de Vídeos, no processo do vídeo de
 *    referência: a pessoa edita um vídeo NO ESTILO DELA, escolhendo formato,
 *    cor, legenda, identidade, CTA e velocidade. Nada travado. O estilo
 *    criado pode ser salvo em "Meus estilos" e reaplicado em 1 clique.
 *
 * Persistência HONESTA: projetos e estilos pessoais vivem no localStorage
 * do navegador (com tentativa de sincronizar "Meus estilos" no adapter de
 * estado do servidor, que sem KV é efêmero). O briefing de cada projeto é
 * exportável em JSON para o agente Muse consumir.
 */

import type { CategoryId, ContentItem } from "./types";
import type { PipelineReview } from "./review";
import { getState, putState, sendWithAck } from "./sync";
import { OFFICIAL_VOICE, voiceConfigFrom, type VoiceConfig } from "./voice";
import { MARCA } from "@/lib/marca";

export { OFFICIAL_VOICE, voiceConfigFrom };
export type { VoiceConfig };

/* ================= Estilos de edição ================= */

export type StyleId =
  | "metodo-ferramentas"
  | "metodo-noticias"
  | "reels-premium"
  | "motion-2d"
  | "tela-dividida"
  | "legenda-elementos"
  | "cara-camera-viral"
  | "arquivo-editorial"
  | "referencia";

export interface EditStyle {
  id: StyleId;
  name: string;
  tag: string;
  description: string;
  /** true = método oficial do dono (preset de primeira classe) */
  official?: boolean;
  /** categorias para as quais o estilo é o sugerido */
  categories: CategoryId[];
}

export const EDIT_STYLES: EditStyle[] = [
  {
    id: "metodo-ferramentas",
    name: "Método 01 · Ferramentas",
    tag: "Automático ao aprovar",
    description:
      "Reel explicativo faceless de 45–75s (skill reel-explicativo-3d, padrão Strata): palco escuro azul, motion 3D em HyperFrames, voz oficial palavra a palavra, legenda com caixa estilo Figma, revelação do nome + CTA de palavra-chave e card de Seguir. Roda sozinho ao aprovar conteúdo Cat 2/3 — não é escolha do editor livre.",
    official: true,
    categories: [2, 3],
  },
  {
    id: "metodo-noticias",
    name: "Método 02 · Notícias",
    tag: "Automático ao aprovar",
    description:
      "Reel de notícia com cara de telejornal, 60–70s (skill reel-noticia-tech, padrão Dados Falsos): imagens Magnific + 3–4 vídeos Kling, selo TECH NEWS, contadores e fichas, voz oficial, fecha no compartilhar (sem CTA/DM). Roda sozinho ao aprovar conteúdo Cat 1, com gate de orçamento em créditos.",
    official: true,
    categories: [1],
  },
  {
    id: "reels-premium",
    name: "Reels Premium",
    tag: "Formato da referência",
    description: "Cartão que muda de forma, acabamento premium e motion suave em cada bloco.",
    categories: [1, 2, 3],
  },
  {
    id: "motion-2d",
    name: "Reels Motion 2D",
    tag: "Formato da referência",
    description: "Motion 2D narrado: ilustrações e elementos animados acompanhando a fala.",
    categories: [1, 3],
  },
  {
    id: "tela-dividida",
    name: "Tela dividida",
    tag: "Formato da referência",
    description: "Você de um lado, a tela/ferramenta do outro — bom para tutorial e demonstração.",
    categories: [2, 3],
  },
  {
    id: "cara-camera-viral",
    name: "Cara pra Câmera Viral",
    tag: "Novo estilo · vídeo bruto",
    description:
      "Você falando pra câmera com ritmo viral: cortes secos nos respiros, zoom punch a cada frase, legenda palavra a palavra gigante, elementos e SFX chamando atenção sincronizados com a fala.",
    categories: [1, 2, 3],
  },
  {
    id: "arquivo-editorial",
    name: "Arquivo Editorial",
    tag: "Método 05 · Claude",
    description:
      "Documentário de arquivo: fundo de papel envelhecido com grão e vinheta, recortes P&B/sépia de arquivo com sombra, polaroid, jornal com retícula, um único acento laranja no elemento-chave e chips azuis ligados por tracejado. Legenda serifada editorial (2ª linha em itálico), termos-chave datilografados com cursor e fecho com comentário 'comenta PALAVRA'. Skill reel-arquivo-editorial.",
    categories: [1, 2, 3],
  },
  {
    id: "legenda-elementos",
    name: "Legenda + elementos",
    tag: "Formato da referência",
    description: "Legenda forte sobre a tela com elementos, setas e destaques nos momentos certos.",
    categories: [1, 2, 3],
  },
];

export const REFERENCE_STYLE: EditStyle = {
  id: "referencia",
  name: "Replicar um vídeo de referência",
  tag: "Subir referência",
  description:
    "Suba um vídeo de referência (ou cole um link, ex.: Pinterest) e o agente replica o estilo animado dele no seu conteúdo.",
  categories: [1, 2, 3],
};

/** Formatos do EDITOR LIVRE (processo da referência) — combináveis, nada travado. */
export const FREE_STYLES: EditStyle[] = EDIT_STYLES.filter((s) => !s.official);
export const OFFICIAL_STYLES: EditStyle[] = EDIT_STYLES.filter((s) => s.official);
export function isOfficialStyle(id: StyleId): boolean {
  return id === "metodo-ferramentas" || id === "metodo-noticias";
}

/* ================= Identidade ================= */

export type PaletteId =
  | "agencia"
  | "creme-rosa"
  | "creme-laranja"
  | "escuro-branco"
  | "azul-branco"
  | "personalizar";

export interface Palette {
  id: PaletteId;
  name: string;
  bg: string;
  ink: string;
  accent: string;
}

export const PALETTES: Palette[] = [
  { id: "agencia", name: "Agência", bg: "#171310", ink: "#FAF6EF", accent: "#E5484D" },
  { id: "creme-rosa", name: "Creme + rosa", bg: "#FFF6EC", ink: "#2B1A1E", accent: "#E5487D" },
  { id: "creme-laranja", name: "Creme + laranja", bg: "#FFF6EC", ink: "#2B1D12", accent: "#F97316" },
  { id: "escuro-branco", name: "Escuro + branco", bg: "#101010", ink: "#FFFFFF", accent: "#FFFFFF" },
  { id: "azul-branco", name: "Azul + branco", bg: "#0B2A5B", ink: "#FFFFFF", accent: "#38BDF8" },
  { id: "personalizar", name: "Personalizar", bg: "#211D19", ink: "#FAF6EF", accent: "#E5484D" },
];

export type CaptionFormatId = "karaoke" | "palavra-gigante" | "caixa";

export const CAPTION_FORMATS: { id: CaptionFormatId; name: string; description: string }[] = [
  {
    id: "karaoke",
    name: "Karaokê palavra a palavra",
    description: "Cada palavra acende conforme a narração — prende o olho até o fim.",
  },
  {
    id: "palavra-gigante",
    name: "Palavra-chave gigante",
    description: "Só as palavras de impacto, enormes no centro da tela.",
  },
  {
    id: "caixa",
    name: "Caixa atrás do texto",
    description: "Legenda completa com caixa de fundo — leitura fácil em qualquer cena.",
  },
];

/* ================= Fonte da legenda ================= */

export type FontStyleId =
  | "bricolage"
  | "inter-black"
  | "montserrat"
  | "archivo"
  | "serifada-editorial"
  | "mono-tech";

export interface FontStyle {
  id: FontStyleId;
  name: string;
  description: string;
  fontFamily: string;
  fontWeight: number;
  letterSpacing: string;
  textTransform?: "uppercase" | "none";
}

export const FONT_STYLES: FontStyle[] = [
  {
    id: "bricolage",
    name: "Bricolage (assinatura)",
    description: "A fonte dos Métodos 01/02: forte, moderna, palavra-chave em serifada itálica na caixa Figma.",
    fontFamily: "'Bricolage Grotesque', Inter, ui-sans-system, sans-serif",
    fontWeight: 800,
    letterSpacing: "-0.02em",
  },
  {
    id: "inter-black",
    name: "Inter Black",
    description: "Limpa e pesada, leitura máxima em qualquer cena.",
    fontFamily: "Inter, ui-sans-system, -apple-system, sans-serif",
    fontWeight: 900,
    letterSpacing: "-0.03em",
  },
  {
    id: "montserrat",
    name: "Montserrat ExtraBold",
    description: "Geométrica e amigável, cara de criador viral.",
    fontFamily: "Montserrat, 'Segoe UI', ui-sans-system, sans-serif",
    fontWeight: 800,
    letterSpacing: "-0.01em",
  },
  {
    id: "archivo",
    name: "Archivo Black",
    description: "Impacto máximo em caixa alta — gancho e palavra gigante.",
    fontFamily: "'Archivo Black', 'Arial Black', ui-sans-system, sans-serif",
    fontWeight: 900,
    letterSpacing: "0",
    textTransform: "uppercase",
  },
  {
    id: "serifada-editorial",
    name: "Serifada editorial",
    description: "Elegante, cara de revista/notícia premium.",
    fontFamily: "Georgia, 'Times New Roman', serif",
    fontWeight: 700,
    letterSpacing: "-0.01em",
  },
  {
    id: "mono-tech",
    name: "Mono tech",
    description: "Monospace de terminal — combina com código, repo e cyber.",
    fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
    fontWeight: 800,
    letterSpacing: "-0.02em",
  },
];

export function fontStyleOf(id: FontStyleId | undefined): FontStyle {
  return FONT_STYLES.find((f) => f.id === id) ?? FONT_STYLES[0];
}

export type CaptionSizeId = "media" | "grande" | "gigante";
export const CAPTION_SIZES: { id: CaptionSizeId; name: string; px: number }[] = [
  { id: "media", name: "Média", px: 15 },
  { id: "grande", name: "Grande", px: 19 },
  { id: "gigante", name: "Gigante", px: 24 },
];

/* ================= Áudio: música de fundo + SFX ================= */

export type MusicStyleId =
  | "sem-musica"
  | "tech-energetica"
  | "phonk-viral"
  | "lofi-calma"
  | "cinematografica"
  | "corporativa-leve";

export const MUSIC_STYLES: { id: MusicStyleId; name: string; description: string; bpm: string }[] = [
  { id: "sem-musica", name: "Sem música", description: "Só voz e efeitos — foco total na fala.", bpm: "—" },
  { id: "tech-energetica", name: "Tech energética", description: "Eletrônica pulsante que empurra o ritmo sem competir com a voz.", bpm: "120–128 BPM" },
  { id: "phonk-viral", name: "Phonk viral", description: "Batida pesada estilo edit viral — para gancho e revelação.", bpm: "130–140 BPM" },
  { id: "lofi-calma", name: "Lo-fi calma", description: "Fundo suave para tutorial e explicação longa.", bpm: "75–90 BPM" },
  { id: "cinematografica", name: "Cinematográfica", description: "Cordas e tensão crescente — notícia e história.", bpm: "90–110 BPM" },
  { id: "corporativa-leve", name: "Corporativa leve", description: "Piano e synth discretos — autoridade sem exagero.", bpm: "100–115 BPM" },
];

export type MusicIntensityId = "discreta" | "presente" | "marcante";
export const MUSIC_INTENSITIES: { id: MusicIntensityId; name: string; description: string }[] = [
  { id: "discreta", name: "Discreta", description: "Quase subliminar, só preenche o silêncio." },
  { id: "presente", name: "Presente", description: "Dá para sentir a trilha, voz sempre por cima." },
  { id: "marcante", name: "Marcante", description: "Trilha protagonista nos respiros e impactos." },
];

export type SfxPresetId = "whoosh" | "impacto" | "pop" | "ding" | "carimbo" | "riser" | "digitacao" | "revelacao";
export const SFX_PRESETS: { id: SfxPresetId; name: string; when: string }[] = [
  { id: "whoosh", name: "Whoosh", when: "transições e entradas de elemento" },
  { id: "impacto", name: "Impacto", when: "número de choque e virada" },
  { id: "pop", name: "Pop", when: "check, chip e elemento que pousa" },
  { id: "ding", name: "Ding", when: "destaque positivo e prova" },
  { id: "carimbo", name: "Carimbo", when: "selo, limite honesto e veredito" },
  { id: "riser", name: "Riser", when: "suspense antes da revelação" },
  { id: "digitacao", name: "Digitação", when: "CTA e comentário digitado" },
  { id: "revelacao", name: "Revelação", when: "nome/ferramenta aparece" },
];

export type SfxDensityId = "minima" | "media" | "alta";
export const SFX_DENSITIES: { id: SfxDensityId; name: string; description: string }[] = [
  { id: "minima", name: "Mínima", description: "Só nos impactos grandes." },
  { id: "media", name: "Média", description: "Transições e destaques — padrão dos métodos." },
  { id: "alta", name: "Alta", description: "Efeito chamando atenção o tempo todo, estilo viral." },
];

/* ================= Transições e ritmo ================= */

export type TransitionId = "corte-seco" | "zoom-flash" | "deslize" | "glitch-rgb" | "suave";
export const TRANSITIONS: { id: TransitionId; name: string; description: string }[] = [
  { id: "corte-seco", name: "Corte seco", description: "Direto ao ponto, ritmo de cara pra câmera." },
  { id: "zoom-flash", name: "Zoom + flash", description: "Punch de zoom com clarão — padrão telejornal/Método 02." },
  { id: "deslize", name: "Deslize", description: "Cena empurra a outra — movimento contínuo." },
  { id: "glitch-rgb", name: "Glitch RGB", description: "Falha digital curta — tech e cyber." },
  { id: "suave", name: "Suave", description: "Fade rápido e elegante entre cenas." },
];

export type RhythmId = "calmo" | "dinamico" | "viral";
export const RHYTHMS: { id: RhythmId; name: string; description: string }[] = [
  { id: "calmo", name: "Calmo", description: "Corte a cada 5–7s, respiro para absorver." },
  { id: "dinamico", name: "Dinâmico", description: "Corte a cada 3–5s, movimento sempre chamando atenção." },
  { id: "viral", name: "Viral", description: "Corte a cada 1,5–3s, zoom punch e efeito em toda frase." },
];

export interface AudioChoices {
  musicStyle: MusicStyleId;
  musicIntensity: MusicIntensityId;
  musicVolume: number;
  sfxPresets: SfxPresetId[];
  sfxDensity: SfxDensityId;
  transitionStyle: TransitionId;
  rhythm: RhythmId;
}

export const DEFAULT_AUDIO: AudioChoices = {
  musicStyle: "tech-energetica",
  musicIntensity: "discreta",
  musicVolume: 18,
  sfxPresets: ["whoosh", "impacto", "pop", "ding"],
  sfxDensity: "media",
  transitionStyle: "zoom-flash",
  rhythm: "dinamico",
};

export function audioOf(b: Partial<Briefing> | undefined): AudioChoices {
  return {
    musicStyle: b?.musicStyle ?? DEFAULT_AUDIO.musicStyle,
    musicIntensity: b?.musicIntensity ?? DEFAULT_AUDIO.musicIntensity,
    musicVolume: b?.musicVolume ?? DEFAULT_AUDIO.musicVolume,
    sfxPresets: b?.sfxPresets ?? [...DEFAULT_AUDIO.sfxPresets],
    sfxDensity: b?.sfxDensity ?? DEFAULT_AUDIO.sfxDensity,
    transitionStyle: b?.transitionStyle ?? DEFAULT_AUDIO.transitionStyle,
    rhythm: b?.rhythm ?? DEFAULT_AUDIO.rhythm,
  };
}


/* ================= Projeto de edição ================= */

export type ProjectStatus =
  | "rascunho"
  | "aguardando-agente"
  | "aguardando-claude"
  | "em-edicao"
  | "em-revisao"
  | "previa-pronta"
  | "ajuste-solicitado"
  | "entregue";

export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  rascunho: "Rascunho",
  "aguardando-agente": "Aguardando agente",
  "aguardando-claude": "Na fila do Claude",
  "em-edicao": "Agente editando",
  "em-revisao": "Em revisão (agente revisor)",
  "previa-pronta": "Prévia para conferir",
  "ajuste-solicitado": "Ajuste solicitado",
  entregue: "Entregue",
};

export interface EditStep {
  id: string;
  label: string;
  state: "pendente" | "atual" | "feito";
  note?: string;
  at?: string;
}

export const EDIT_STEP_DEFS: { id: string; label: string }[] = [
  { id: "recebido", label: "Recebido" },
  { id: "transcricao", label: "Transcrição palavra por palavra" },
  { id: "composicao", label: "Composição / motion" },
  { id: "previa", label: "Prévia para conferir" },
  { id: "render", label: "Render 1080×1920" },
  { id: "mixagem", label: "Mixagem de áudio" },
  { id: "entrega", label: "Entrega" },
];

export interface Adjustment {
  id: string;
  start: string;
  end: string;
  note: string;
  at: string;
  status: "solicitado" | "aplicado";
}

export interface MomentComment {
  id: string;
  atSecond: string;
  text: string;
  at: string;
}

export interface QualityCheck {
  label: string;
  state: "pendente" | "ok" | "atencao";
  note?: string;
}

export const DEFAULT_QUALITY_CHECKS: QualityCheck[] = [
  { label: "Sujeito centralizado, margens seguras, sem corte não intencional em cada plano", state: "pendente" },
  { label: "Zero sobreposição tag×rosto / rótulo×texto / ficha×legenda (inclusive transições)", state: "pendente" },
  { label: "Pronúncia conferida por transcrição automática × roteiro (siglas, nomes, números)", state: "pendente" },
  { label: "Legenda dentro da área segura (sem cobrir CTA/interface)", state: "pendente" },
  { label: "Volume da voz consistente (loudnorm do método, ≈ -15 LUFS)", state: "pendente" },
  { label: "Duração dentro do alvo do método (01: 45–75s · 02: 60–70s)", state: "pendente" },
  { label: "CTA presente no final (quando houver palavra-chave)", state: "pendente" },
  { label: "Capa do Reel gerada a partir do gancho", state: "pendente" },
];

export type ChannelId = "instagram" | "tiktok" | "youtube";

export const CHANNELS: { id: ChannelId; name: string; format: string; color: string }[] = [
  { id: "instagram", name: "Instagram Reels", format: "Reels 9:16", color: "#E5487D" },
  { id: "tiktok", name: "TikTok", format: "Vídeo 9:16", color: "#111111" },
  { id: "youtube", name: "YouTube Shorts", format: "Shorts 9:16", color: "#E5484D" },
];

export interface Briefing {
  title: string;
  handle: string;
  ctaType: "sem-cta" | "palavra-comentario";
  ctaKeyword: string;
  speed: "1" | "1.10" | "1.20";
  captionsOn: boolean;
  script: string;
  postCaption: string;
  coverText: string;
  variationsAB: boolean;
  channels: ChannelId[];
  voiceNote: string;
  /** voz ElevenLabs deste projeto (padrão: voz oficial) */
  voice?: VoiceConfig;
  assetsNote: string;
  /** conteúdo de origem no painel, quando o editor nasce de uma ideia */
  contentId: string | null;
  category: CategoryId | null;
  /** de onde o vídeo parte no editor livre */
  sourceType?: "video-bruto" | "referencia" | "roteiro-ideia" | "automatico";
  /** nome do vídeo bruto escolhido (o arquivo em si não sobe pelo painel) */
  sourceFileName?: string;
  /** estilo pessoal aplicado/salvo ("Meus estilos"), quando houver */
  personalStyleId?: string | null;
  personalStyleName?: string;
  /** cópia editável de um método oficial usada como ponto de partida */
  basedOnMethod?: "metodo-ferramentas" | "metodo-noticias" | null;
  /** ideia nova do zero (sem card do painel): a ideia descrita e o objetivo */
  ideaText?: string;
  objective?: string;
  musicStyle?: MusicStyleId;
  musicIntensity?: MusicIntensityId;
  musicVolume?: number;
  sfxPresets?: SfxPresetId[];
  sfxDensity?: SfxDensityId;
  transitionStyle?: TransitionId;
  rhythm?: RhythmId;
}

export interface Identity {
  palette: PaletteId;
  customBg: string;
  customInk: string;
  customAccent: string;
  captionFormat: CaptionFormatId;
  fontStyle?: FontStyleId;
  captionSize?: CaptionSizeId;
  /** cor da palavra-chave destacada; vazio = cor de destaque da paleta */
  keywordColor?: string;
}

export interface EditProject {
  id: string;
  /** automático oficial (Método 01/02 ao aprovar) × editor livre (estilo da pessoa) */
  mode?: "automatico-oficial" | "editor-livre";
  createdAt: string;
  updatedAt: string;
  status: ProjectStatus;
  styles: StyleId[];
  referenceUrl: string;
  referenceFileName: string;
  referenceNote: string;
  identity: Identity;
  briefing: Briefing;
  steps: EditStep[];
  history: { at: string; text: string }[];
  adjustments: Adjustment[];
  comments: MomentComment[];
  qualityChecks: QualityCheck[];
  output: {
    videoUrl: string | null;
    coverUrl: string | null;
    durationSec: number | null;
    version: number;
  };
  /** última revisão do agente revisor (gate antes de Em aprovação) */
  review?: PipelineReview | null;
}

export interface EditorSettings {
  identity: Identity;
  handle: string;
  ctaType: Briefing["ctaType"];
  speed: Briefing["speed"];
  captionsOn: boolean;
  voiceNote: string;
  /** voz padrão do editor livre (ElevenLabs); oficial = voz oficial */
  voiceName: string;
  voiceId: string;
  voiceModelId: string;
  defaultChannels: ChannelId[];
}

export const DEFAULT_SETTINGS: EditorSettings = {
  identity: {
    palette: "agencia",
    customBg: "#211D19",
    customInk: "#FAF6EF",
    customAccent: "#E5484D",
    captionFormat: "karaoke",
    fontStyle: "bricolage",
    captionSize: "grande",
    keywordColor: "",
  },
  handle: `${MARCA.handle}`,
  ctaType: "palavra-comentario",
  speed: "1",
  captionsOn: true,
  voiceNote: "",
  voiceName: OFFICIAL_VOICE.voiceName,
  voiceId: OFFICIAL_VOICE.voiceId,
  voiceModelId: OFFICIAL_VOICE.modelId,
  defaultChannels: ["instagram", "tiktok", "youtube"],
};

/* ================= Meus estilos (editor livre) ================= */

/**
 * Estilo pessoal salvo pela pessoa no editor livre: formato(s) + identidade
 * + padrões do briefing. Reaplicável em 1 clique no próximo vídeo.
 */
export interface PersonalStyle {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  styles: StyleId[];
  identity: Identity;
  handle: string;
  ctaType: Briefing["ctaType"];
  ctaKeyword: string;
  speed: Briefing["speed"];
  captionsOn: boolean;
  variationsAB: boolean;
  channels: ChannelId[];
  voiceNote: string;
  voiceName?: string;
  voiceId?: string;
  voiceModelId?: string;
  basedOnMethod: "metodo-ferramentas" | "metodo-noticias" | null;
  audio?: AudioChoices;
}

export function newPersonalStyleId(): string {
  return `estilo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/* ================= Esteira (metadados por conteúdo) ================= */

export type ChannelPostState = "nao-postado" | "agendado" | "postado" | "erro";

export interface ChannelPost {
  selected: boolean;
  state: ChannelPostState;
  /** true quando o estado foi marcado na mão (sem confirmação do Upload-Post) */
  manual: boolean;
  url: string;
  confirmedAt: string | null;
}

export interface EsteiraMeta {
  date: string; // AAAA-MM-DD
  time: string; // HH:MM
  videoUrl: string;
  coverUrl: string;
  channels: Record<ChannelId, ChannelPost>;
  captionByChannel: Partial<Record<ChannelId, string>>;
  /** aprovação final do pacote (vídeo+capa+legenda) pelo dono */
  packageApprovedAt: string | null;
  packageReadyAt?: string | null;
  approvedVideoUrl?: string | null;
  adjustmentNote?: string | null;
  adjustmentAt?: string | null;
  reviewVerdict?: string | null;
  reviewAt?: string | null;
  uploadPostRequestId?: string;
  uploadPostJobId?: string;
  uploadPostNote?: string;
  uploadPostAt?: string;
  /** trilha manual: template que ele mesmo grava e posta (escolher a música) */
  isManual: boolean;
  manualNote: string;
}

export function emptyEsteiraMeta(): EsteiraMeta {
  const ch = (): ChannelPost => ({
    selected: true,
    state: "nao-postado",
    manual: false,
    url: "",
    confirmedAt: null,
  });
  return {
    date: "",
    time: "",
    videoUrl: "",
    coverUrl: "",
    channels: { instagram: ch(), tiktok: ch(), youtube: ch() },
    captionByChannel: {},
    packageApprovedAt: null,
    isManual: false,
    manualNote: "",
  };
}

/* ================= Fontes adicionadas pelo dono ================= */

export interface AddedSource {
  handle: string;
  url: string;
  category: CategoryId;
  addedAt: string;
  status: "aguardando-cron" | "monitorando";
  note: string;
}

/* ================= localStorage ================= */

const LS_PROJECTS = "painel-conteudo:edit-projects:v1";
const LS_SETTINGS = "painel-conteudo:editor-settings:v1";
const LS_ESTEIRA = "painel-conteudo:esteira:v1";
const LS_ADDED_SOURCES = "painel-conteudo:added-sources:v1";
const LS_PERSONAL_STYLES = "painel-conteudo:meus-estilos:v1";

function readLS<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeLS(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sem armazenamento — segue em memória */
  }
}

export function loadProjects(): EditProject[] {
  return readLS<EditProject[]>(LS_PROJECTS, []);
}
export function saveProjects(projects: EditProject[]) {
  writeLS(LS_PROJECTS, projects);
  // Servidor é a fonte da verdade: cada projeto vai para a fila com ack/outbox.
  for (const proj of projects) {
    void sendWithAck("/api/editor-projects", "POST", {
      id: proj.id, contentId: proj.briefing.contentId, title: proj.briefing.title,
      method: proj.styles.join("+"), briefing: JSON.parse(projectBriefingJson(proj)),
      status: proj.status, output: proj.output, review: proj.review ?? undefined, clientProject: proj,
    }, `projeto:${proj.id}`);
  }
}
export async function loadProjectsFromServer(): Promise<EditProject[]> {
  try {
    const r = await fetch("/api/editor-projects?editor=all", { cache: "no-store" });
    if (!r.ok) return [];
    const d = await r.json();
    const out: EditProject[] = [];
    for (const sp of d.projects ?? []) {
      if (sp.clientProject) {
        const cp = sp.clientProject as EditProject;
        out.push(sp.editor === "claude"
          ? { ...cp, status: sp.status as ProjectStatus, output: { ...cp.output, videoUrl: sp.output?.videoUrl ?? null, coverUrl: sp.output?.coverUrl ?? null }, review: sp.review ?? null }
          : { ...cp, review: sp.review ?? cp.review ?? null });
      }
      else if (sp.briefing?.contentId || sp.contentId) {
        // Projeto criado pelo gatilho servidor: materializa no formato do cliente.
        const b = sp.briefing ?? {};
        out.push({
          id: sp.id, mode: "automatico-oficial", createdAt: sp.createdAt, updatedAt: sp.updatedAt,
          status: (["previa-pronta","em-edicao","em-revisao","ajuste-solicitado","entregue","rascunho","aguardando-claude"].includes(sp.status) ? sp.status : "aguardando-agente") as ProjectStatus,
          styles: b.category === 1 ? ["metodo-noticias"] : ["metodo-ferramentas"],
          referenceUrl: b.sourceUrl ?? "", referenceFileName: "", referenceNote: "",
          identity: loadSettings().identity,
          briefing: { title: sp.title, handle: `${MARCA.handle}`, ctaType: b.ctaKeyword ? "palavra-comentario" : "sem-cta", ctaKeyword: b.ctaKeyword ?? "", speed: "1", captionsOn: true, script: b.script ?? "", postCaption: b.caption ?? "", coverText: (b.hook ?? "").slice(0,90), variationsAB: false, channels: ["instagram","tiktok","youtube"], voiceNote: "", voice: OFFICIAL_VOICE, assetsNote: b.observation ? `Observação do dono: ${b.observation}` : "", contentId: sp.contentId, category: b.category ?? null, sourceType: "automatico", sourceFileName: "", personalStyleId: null, personalStyleName: "", basedOnMethod: b.category === 1 ? "metodo-noticias" : "metodo-ferramentas" },
          steps: EDIT_STEP_DEFS.map((st,i)=>({id:st.id,label:st.label,state:i===0?"feito":"pendente"})),
          history: [{ at: sp.createdAt, text: "Projeto criado pelo gatilho do servidor ao enviar para produção." }],
          adjustments: [], comments: [], qualityChecks: DEFAULT_QUALITY_CHECKS.map(q=>({...q})),
          output: { videoUrl: sp.output?.videoUrl ?? null, coverUrl: sp.output?.coverUrl ?? null, durationSec: null, version: sp.output?.videoUrl ? 1 : 0 },
          review: sp.review ?? null,
        } as unknown as EditProject);
      }
    }
    return out;
  } catch { return []; }
}
export function loadSettings(): EditorSettings {
  const s = readLS<Partial<EditorSettings>>(LS_SETTINGS, {});
  return { ...DEFAULT_SETTINGS, ...s, identity: { ...DEFAULT_SETTINGS.identity, ...(s.identity ?? {}) } };
}
export function saveSettings(settings: EditorSettings) {
  writeLS(LS_SETTINGS, settings);
  void (async () => { const cur = (await getState<Record<string,unknown>>("configuracoes")) ?? {}; await putState("configuracoes", { ...cur, editorSettings: settings }, "configuracoes"); })();
}
export function loadEsteira(): Record<string, EsteiraMeta> {
  return readLS<Record<string, EsteiraMeta>>(LS_ESTEIRA, {});
}
export function saveEsteira(map: Record<string, EsteiraMeta>) {
  writeLS(LS_ESTEIRA, map);
  void putState("esteira", map, "esteira");
}
export async function loadEsteiraFromServer(): Promise<Record<string, EsteiraMeta> | null> { return getState("esteira"); }
export function loadAddedSources(): AddedSource[] {
  return readLS<AddedSource[]>(LS_ADDED_SOURCES, []);
}
export function saveAddedSources(list: AddedSource[]) {
  writeLS(LS_ADDED_SOURCES, list);
  void putState("fontes-adicionadas", list, "fontes-adicionadas");
}
export async function loadAddedSourcesFromServer(): Promise<AddedSource[] | null> { return getState("fontes-adicionadas"); }
export function loadPersonalStyles(): PersonalStyle[] {
  return readLS<PersonalStyle[]>(LS_PERSONAL_STYLES, []);
}
export function savePersonalStyles(list: PersonalStyle[]) {
  writeLS(LS_PERSONAL_STYLES, list);
}

/**
 * Sincroniza "Meus estilos" com o adapter de estado do servidor
 * (coleção "configuracoes", chave personalStyles). Sem KV no servidor o
 * adapter é efêmero — por isso o localStorage continua sendo a cópia
 * principal e nada aqui promete durabilidade. Falha de rede/auth é
 * silenciosa: o estilo já está salvo neste navegador.
 */
export async function syncPersonalStylesToServer(list: PersonalStyle[]): Promise<void> {
  try {
    const token = window.localStorage.getItem("painel-conteudo:admin-token")?.trim();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers["x-panel-token"] = token;
    let current: Record<string, unknown> = {};
    try {
      const res = await fetch("/api/state/configuracoes", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { value?: unknown };
        if (data.value && typeof data.value === "object" && !Array.isArray(data.value)) {
          current = data.value as Record<string, unknown>;
        }
      }
    } catch {
      /* segue só com a gravação */
    }
    await fetch("/api/state/configuracoes", {
      method: "PUT",
      headers,
      body: JSON.stringify({ value: { ...current, personalStyles: list } }),
    });
  } catch {
    /* salvo localmente; sincronização é bônus */
  }
}

export async function loadPersonalStylesFromServer(): Promise<PersonalStyle[]> {
  try {
    const res = await fetch("/api/state/configuracoes", { cache: "no-store" });
    if (!res.ok) return [];
    const data = (await res.json()) as { value?: { personalStyles?: unknown } | null };
    const list = data.value?.personalStyles;
    return Array.isArray(list) ? (list as PersonalStyle[]) : [];
  } catch {
    return [];
  }
}

/* ================= Criação / exportação ================= */

export function newProjectId(): string {
  return `edicao-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createProject(input: {
  mode?: "automatico-oficial" | "editor-livre";
  styles: StyleId[];
  referenceUrl: string;
  referenceFileName: string;
  referenceNote: string;
  identity: Identity;
  briefing: Briefing;
}): EditProject {
  const now = new Date().toISOString();
  return {
    id: newProjectId(),
    mode:
      input.mode ??
      (input.styles.some(isOfficialStyle) ? "automatico-oficial" : "editor-livre"),
    createdAt: now,
    updatedAt: now,
    status: "aguardando-agente",
    styles: input.styles,
    referenceUrl: input.referenceUrl,
    referenceFileName: input.referenceFileName,
    referenceNote: input.referenceNote,
    identity: input.identity,
    briefing: input.briefing,
    steps: EDIT_STEP_DEFS.map((s, i) => ({
      id: s.id,
      label: s.label,
      state: i === 0 ? "feito" : "pendente",
      note: i === 0 ? "Briefing criado no painel" : undefined,
      at: i === 0 ? now : undefined,
    })),
    history: [{ at: now, text: input.mode === "editor-livre" ? "Projeto criado no editor livre, no estilo escolhido pela pessoa, e aguardando o agente começar a edição." : "Projeto criado no painel e aguardando o agente começar a edição." }],
    adjustments: [],
    comments: [],
    qualityChecks: DEFAULT_QUALITY_CHECKS.map((q) => ({ ...q })),
    output: { videoUrl: null, coverUrl: null, durationSec: null, version: 0 },
  };
}

/** JSON que o agente Muse consome para executar a edição de verdade. */
export function projectBriefingJson(p: EditProject): string {
  return JSON.stringify(
    {
      tipo: "briefing-edicao-video",
      versao: 1,
      projeto: p.id,
      modo:
        p.mode ?? (p.styles.some(isOfficialStyle) ? "automatico-oficial" : "editor-livre"),
      criadoEm: p.createdAt,
      status: p.status,
      estilos: p.styles,
      estiloPessoal: p.briefing.personalStyleName
        ? { id: p.briefing.personalStyleId ?? null, nome: p.briefing.personalStyleName }
        : null,
      baseadoEmMetodoOficial: p.briefing.basedOnMethod ?? null,
      origem: {
        tipo: p.briefing.sourceType ?? null,
        arquivoBruto: p.briefing.sourceFileName || null,
        conteudoId: p.briefing.contentId,
        categoria: p.briefing.category,
      },
      referencia: {
        url: p.referenceUrl || null,
        arquivo: p.referenceFileName || null,
        nota: p.referenceNote || null,
      },
      identidade: {
        ...p.identity,
        fonte: fontStyleOf(p.identity.fontStyle),
        tamanhoLegenda: p.identity.captionSize ?? "grande",
        corPalavraChave: p.identity.keywordColor || "destaque da paleta",
      },
      ideiaNova:
        p.briefing.ideaText || p.briefing.objective
          ? { ideia: p.briefing.ideaText ?? "", objetivo: p.briefing.objective ?? "" }
          : null,
      audio: (() => {
        const a = audioOf(p.briefing);
        return {
          musicaDeFundo: {
            estilo: a.musicStyle,
            intensidade: a.musicIntensity,
            volumeSobAVoz: a.musicVolume,
            duckingNaFala: true,
          },
          efeitosSonoros: { presets: a.sfxPresets, densidade: a.sfxDensity },
          transicao: a.transitionStyle,
          ritmo: a.rhythm,
        };
      })(),
      voz: p.briefing.voice ?? OFFICIAL_VOICE,
      briefing: p.briefing,
      saidaEsperada: {
        formato: "1080x1920 (9:16)",
        capaAutomatica: true,
        variacoesAB: p.briefing.variationsAB,
        canais: p.briefing.channels,
        checklistQualidade: p.qualityChecks.map((q) => q.label),
      },
      ajustesSolicitados: p.adjustments,
      comentariosPorMomento: p.comments,
    },
    null,
    2,
  );
}

export function downloadTextFile(filename: string, text: string) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function paletteColors(identity: Identity): { bg: string; ink: string; accent: string } {
  if (identity.palette === "personalizar") {
    return { bg: identity.customBg, ink: identity.customInk, accent: identity.customAccent };
  }
  const p = PALETTES.find((x) => x.id === identity.palette) ?? PALETTES[0];
  return { bg: p.bg, ink: p.ink, accent: p.accent };
}

/** Estilo sugerido por categoria (preset): Cat 1 → Método 02, Cat 2 → Método 01, Cat 3 → Método 01 + legenda. */
export function suggestedStylesForCategory(cat: CategoryId | null): StyleId[] {
  if (cat === 1) return ["metodo-noticias"];
  if (cat === 2) return ["metodo-ferramentas"];
  if (cat === 3) return ["metodo-ferramentas", "legenda-elementos"];
  return [];
}

/**
 * Pipeline oficial: aprovar a ideia dispara a edição automaticamente.
 * Cria o projeto já preenchido a partir do conteúdo (método por categoria,
 * identidade/CTA/velocidade das Configurações, roteiro e legenda do kit).
 * Se já existir projeto para o conteúdo, devolve o existente (sem duplicar).
 */
export function ensureProjectForContent(
  content: ContentItem,
  settings: EditorSettings,
): { project: EditProject; created: boolean } {
  const projects = loadProjects();
  const existing = projects.find((p) => p.briefing.contentId === content.id);
  if (existing) {
    // Observação nova do dono entra no briefing do projeto já criado.
    const obs = content.observation?.trim();
    if (obs && !existing.briefing.assetsNote.includes(obs)) {
      const now = new Date().toISOString();
      const updated: EditProject = {
        ...existing,
        updatedAt: now,
        briefing: {
          ...existing.briefing,
          assetsNote: [existing.briefing.assetsNote.trim(), `Observação do dono: ${obs}`]
            .filter(Boolean)
            .join("\n"),
        },
        history: [
          ...existing.history,
          { at: now, text: `Observação do dono registrada para a produção: ${obs}` },
        ],
      };
      saveProjects(projects.map((p) => (p.id === updated.id ? updated : p)));
      return { project: updated, created: false };
    }
    return { project: existing, created: false };
  }

  const isCat1 = content.category === 1;
  const project = createProject({
    mode: "automatico-oficial",
    styles: suggestedStylesForCategory(content.category),
    referenceUrl: content.sourceUrl ?? "",
    referenceFileName: "",
    referenceNote: content.sourceHandle
      ? `Referência de origem: ${content.sourceHandle} (matéria-prima — não copiar, roteiro já é original no padrão de roteiro).`
      : "",
    identity: settings.identity,
    briefing: {
      title: content.title,
      handle: settings.handle,
      ctaType: isCat1 ? "sem-cta" : "palavra-comentario",
      ctaKeyword: content.ctaKeyword ?? "",
      speed: settings.speed,
      captionsOn: settings.captionsOn,
      script: content.script,
      postCaption: content.caption,
      coverText: content.hook.slice(0, 90),
      variationsAB: false,
      channels: settings.defaultChannels,
      voiceNote: settings.voiceNote,
      // Automático oficial: sempre a voz oficial profissional, velocidade
      // natural — a voz das Configurações só vale para o editor livre.
      voice: OFFICIAL_VOICE,
      assetsNote: [
        content.driveUrl ? `Kit completo no Drive: ${content.driveUrl}` : "",
        content.observation?.trim()
          ? `Observação do dono: ${content.observation.trim()}`
          : "",
      ]
        .filter(Boolean)
        .join("\n"),
      contentId: content.id,
      category: content.category,
      sourceType: "automatico",
      sourceFileName: "",
      personalStyleId: null,
      personalStyleName: "",
      basedOnMethod: content.category === 1 ? "metodo-noticias" : "metodo-ferramentas",
      musicStyle: "sem-musica",
      musicIntensity: "discreta",
      musicVolume: 0,
      sfxPresets: ["whoosh", "impacto", "pop", "ding", "carimbo", "riser", "digitacao", "revelacao"],
      sfxDensity: "media",
      transitionStyle: content.category === 1 ? "zoom-flash" : "deslize",
      rhythm: "dinamico",
    },
  });
  project.history = [
    {
      at: project.createdAt,
      text: `Ideia aprovada — edição disparada automaticamente pelo ${
        content.category === 1 ? "Método 02 · Notícias" : "Método 01 · Ferramentas"
      }, aguardando o agente começar.`,
    },
  ];
  project.id = `edicao-${content.id}`; // mesmo id do projeto do servidor: nunca um duplicado na fila
  saveProjects([project, ...projects]);
  return { project, created: true };
}
