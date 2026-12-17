"use client";
import { MARCA } from "@/lib/marca";

/**
 * Área EDIÇÃO DE VÍDEO — Editor de Vídeos / Biblioteca / Configurações.
 *
 * DOIS CAMINHOS SEPARADOS (esclarecido pelo dono em 2026-12-15 14:28):
 *
 * 1. AUTOMÁTICO OFICIAL: aprovar um conteúdo dispara a edição pelo Método 01
 *    ou 02 conforme o tipo; o projeto nasce na Biblioteca já preenchido.
 *    Identidade, legenda e voz são as do método — ninguém escolhe por vídeo.
 * 2. EDITOR LIVRE (aba Editor de Vídeos): o processo do vídeo de referência,
 *    para a pessoa editar um vídeo NO ESTILO DELA — ela escolhe formato,
 *    cor, legenda, identidade, CTA e velocidade. Nada travado. O estilo
 *    criado pode ser salvo em "Meus estilos" e reaplicado em 1 clique.
 *    Método 01/02 podem virar só ponto de partida (cópia editável), sem
 *    alterar o método oficial.
 *
 * Persistência honesta: localStorage (+ sincronização de "Meus estilos" no
 * adapter de estado, efêmero sem KV). Briefing exportável em JSON para o
 * agente; entrega registrada colando a URL. Nada é simulado.
 */

import { useEffect, useMemo, useState } from "react";
import type { ContentItem } from "@/lib/types";
import { CATEGORIES } from "@/lib/types";
import ReviewReport, { ReviewBadge } from "./ReviewReport";
import {
  CAPTION_FORMATS,
  CAPTION_SIZES,
  CHANNELS,
  DEFAULT_AUDIO,
  FONT_STYLES,
  MUSIC_INTENSITIES,
  MUSIC_STYLES,
  RHYTHMS,
  SFX_DENSITIES,
  SFX_PRESETS,
  TRANSITIONS,
  audioOf,
  fontStyleOf,
  DEFAULT_QUALITY_CHECKS,
  DEFAULT_SETTINGS,
  EDIT_STYLES,
  FREE_STYLES,
  PALETTES,
  PROJECT_STATUS_LABEL,
  REFERENCE_STYLE,
  createProject,
  downloadTextFile,
  ensureProjectForContent,
  isOfficialStyle,
  loadPersonalStyles,
  loadPersonalStylesFromServer,
  loadProjects,
  loadProjectsFromServer,
  loadSettings,
  OFFICIAL_VOICE,
  voiceConfigFrom,
  newPersonalStyleId,
  paletteColors,
  projectBriefingJson,
  savePersonalStyles,
  saveProjects,
  saveSettings,
  syncPersonalStylesToServer,
} from "@/lib/editor";
import type {
  AudioChoices,
  Briefing,
  ChannelId,
  EditProject,
  EditorSettings,
  Identity,
  PersonalStyle,
  ProjectStatus,
  StyleId,
} from "@/lib/editor";

/* ================= Métodos oficiais (fiel aos documentos) ================= */

const METHOD_DETAILS: Record<
  "metodo-ferramentas" | "metodo-noticias",
  {
    duration: string;
    summary: string;
    pipeline: string[];
    inputs: string;
    lockedIdentity: string[];
    voice: string;
    caption: string;
    ending: string;
  }
> = {
  "metodo-ferramentas": {
    duration: "45–75s · faceless · 1080×1920",
    summary:
      "Reel explicativo sem rosto: cada frase do roteiro vira uma cena de motion 3D sobre palco escuro, a câmera nunca para e o nome da ferramenta só é revelado depois da virada.",
    pipeline: [
      "Roteiro aprovado (nome escondido até a revelação)",
      "Voz oficial no ElevenLabs com timestamps palavra por palavra",
      "Legendas sincronizadas no segundo exato de cada palavra",
      "5 cenas no HyperFrames (HTML + GSAP): gancho, usos, requisitos, virada, nome + CTA",
      "SFX e mixagem (voz com grave, loudnorm em torno de −15 LUFS)",
      "Render 1080×1920 + card final de Seguir",
      "QC: snapshots dos momentos-chave, zona segura e volume",
    ],
    inputs:
      "Entradas: roteiro aprovado, nome escondido, palavra-chave do CTA e texto da DM. Sem vídeo bruto — tudo é motion gerado.",
    lockedIdentity: [
      "Palco escuro #050608 com quadriculado azul e brilho azul ao centro",
      "Azul tech #3b82f6, ícones squircle 3D e cards de interface flutuando",
      "Câmera orbitando em 3D, sem corte seco entre cenas",
    ],
    voice:
      "Voz oficial oficial da marca (ElevenLabs, eleven_v4), velocidade natural — nunca acelerar.",
    caption:
      "Bricolage Grotesque palavra a palavra; a palavra-chave vai em serifada itálica dentro da caixa de seleção estilo Figma.",
    ending:
      "Revelação do nome + CTA “Comenta PALAVRA” com mockup do comentário e da DM, e card final com botão Seguir clicado.",
  },
  "metodo-noticias": {
    duration: "60–70s · telejornal · 1080×1920",
    summary:
      "Notícia tech contada como telejornal: narração, imagens geradas por IA com movimento de câmera, alguns trechos em vídeo e gráficos de jornal por cima.",
    pipeline: [
      "Roteiro no padrão de roteiro + pesquisa de fatos, números e fontes reais",
      "Batidas visuais: ~16 planos, um corte a cada 3–5s",
      "Gate de orçamento Magnific aprovado antes de gerar qualquer imagem",
      "Imagens no Magnific (Nano Banana Pro, 9:16) — uma por batida",
      "3–4 vídeos Kling 2.5 só onde o movimento conta a história",
      "Montagem no HyperFrames: planos, gráficos de telejornal e legenda",
      "Voz oficial + SFX e mixagem (loudnorm em torno de −15 LUFS)",
      "Render 1080×1920 + card final de Seguir, QC por snapshots",
    ],
    inputs:
      "Entradas: roteiro aprovado e fontes da notícia. Logos e post original entram fiéis; pessoa real só com foto real e crédito — nunca foto falsa gerada por IA.",
    lockedIdentity: [
      "Visual de telejornal: selo TECH NEWS e faixa de manchetes no topo",
      "Tags de manchete, número gigante com contador, rodapé de nome e carimbo",
      "Selo discreto com as fontes da notícia",
    ],
    voice:
      "Voz oficial oficial da marca (ElevenLabs, eleven_v4), velocidade natural — nunca acelerar.",
    caption:
      "Bricolage Grotesque palavra a palavra; a palavra-chave vai em serifada itálica dentro da caixa de seleção estilo Figma.",
    ending:
      "Sem CTA, sem DM e sem link: fecha na linha de compartilhar + card final de Seguir.",
  },
};

const MAGNIFIC_IMAGE_CREDITS = 75;
const MAGNIFIC_VIDEO_CREDITS = 140;

function magnificEstimate(images: number, videos: number): number {
  return images * MAGNIFIC_IMAGE_CREDITS + videos * MAGNIFIC_VIDEO_CREDITS;
}

function isOfficialId(id: StyleId): id is "metodo-ferramentas" | "metodo-noticias" {
  return id === "metodo-ferramentas" || id === "metodo-noticias";
}

function styleName(id: StyleId): string {
  if (id === REFERENCE_STYLE.id) return REFERENCE_STYLE.name;
  return EDIT_STYLES.find((s) => s.id === id)?.name ?? id;
}

function statusPillClass(status: ProjectStatus): string {
  if (status === "entregue") return "status-pill ok";
  if (status === "rascunho") return "status-pill off";
  return "status-pill wait";
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** O que cada uma das 7 etapas significa (método oficial × editor livre). */
function stepDescription(stepId: string, styles: StyleId[]): string {
  const noticias = styles.includes("metodo-noticias");
  const official = styles.some(isOfficialStyle);
  if (!official) {
    switch (stepId) {
      case "recebido":
        return "Vídeo/roteiro e as escolhas do seu estilo recebidos e conferidos.";
      case "transcricao":
        return "Transcrição palavra por palavra do áudio — sincroniza legenda e cortes.";
      case "composicao":
        return "Composição no formato, cores e legenda que você escolheu.";
      case "previa":
        return "Prévia para você conferir antes do render final.";
      case "render":
        return "Render final em 1080×1920 (9:16).";
      case "mixagem":
        return "Mixagem de áudio na velocidade que você escolheu.";
      case "entrega":
        return "Vídeo final + capa, prontos para baixar e postar.";
      default:
        return "";
    }
  }
  switch (stepId) {
    case "recebido":
      return "Roteiro e briefing recebidos e conferidos (nome escondido, palavra-chave e DM quando houver).";
    case "transcricao":
      return "Voz oficial gerada no ElevenLabs com timestamps — o tempo de cada palavra sincroniza legenda e cenas.";
    case "composicao":
      return noticias
        ? "Geração no Magnific (imagens Nano Banana + vídeos Kling, só depois do gate de orçamento) e composição dos planos e gráficos no HyperFrames."
        : "Composição das cenas e do motion no HyperFrames, cada batida visual no segundo exato da palavra.";
    case "previa":
      return "Snapshots dos momentos-chave para conferir sobreposição, texto cortado e legenda dentro da zona segura.";
    case "render":
      return "Render final em 1080×1920 (9:16), 30 fps.";
    case "mixagem":
      return "Efeitos sonoros e mixagem da voz com grave, loudnorm em torno de −15 LUFS.";
    case "entrega":
      return "Pacote vídeo + capa + legenda do post, pronto para a aprovação final na Esteira.";
    default:
      return "";
  }
}

/* ================= Prévia ao vivo ================= */

function PreviewPhone({
  identity,
  lockedMethod,
  title,
  handle,
  ctaKeyword,
  showCta,
  captionsOn,
  audioBadge,
}: {
  identity: Identity;
  lockedMethod: "metodo-ferramentas" | "metodo-noticias" | null;
  title: string;
  handle: string;
  ctaKeyword: string;
  showCta: boolean;
  captionsOn: boolean;
  audioBadge?: string;
}) {
  const colors = lockedMethod
    ? { bg: "#050608", ink: "#f4f7fb", accent: "#3b82f6" }
    : paletteColors(identity);
  const format = lockedMethod ? "karaoke" : identity.captionFormat;
  const font = fontStyleOf(identity.fontStyle);
  const keyword = identity.keywordColor || colors.accent;
  const captionPx =
    CAPTION_SIZES.find((x) => x.id === (identity.captionSize ?? "grande"))?.px ?? 19;
  const fontStyle = {
    fontFamily: font.fontFamily,
    fontWeight: font.fontWeight,
    letterSpacing: font.letterSpacing,
    textTransform: font.textTransform ?? ("none" as const),
  };

  return (
    <div className="preview-phone" aria-label="Prévia do vídeo">
      <div className="preview-screen" style={{ background: colors.bg, color: colors.ink }}>
        <span className="pv-handle">{handle || `${MARCA.handle}`}</span>
        {audioBadge && <span className="pv-audio-badge">{audioBadge}</span>}
        {lockedMethod === "metodo-noticias" && (
          <span
            style={{
              position: "absolute",
              top: 16,
              right: 16,
              padding: "4px 10px",
              borderRadius: 6,
              background: "#e5484d",
              color: "#fff",
              fontSize: 11,
              fontWeight: 900,
              letterSpacing: ".08em",
            }}
          >
            TECH NEWS
          </span>
        )}
        <div className="pv-title" style={fontStyle}>{title || "O título do seu vídeo entra aqui"}</div>
        {captionsOn ? (
          lockedMethod ? (
            <div className="pv-caption">
              você{" "}
              <span
                style={{
                  fontFamily: "Georgia, 'Times New Roman', serif",
                  fontStyle: "italic",
                  fontWeight: 400,
                  color: "#d6e8ff",
                  border: `2px solid ${colors.accent}`,
                  background: "rgba(59,130,246,.2)",
                  borderRadius: 4,
                  padding: "0 6px",
                }}
              >
                precisa
              </span>{" "}
              ver isso
            </div>
          ) : format === "palavra-gigante" ? (
            <div className="pv-caption giant" style={{ ...fontStyle, color: keyword }}>
              Precisa
            </div>
          ) : format === "caixa" ? (
            <div className="pv-caption boxed" style={{ ...fontStyle, fontSize: captionPx }}>
              <span style={{ background: colors.ink, color: colors.bg }}>
                você precisa ver isso
              </span>
            </div>
          ) : (
            <div className="pv-caption" style={{ ...fontStyle, fontSize: captionPx }}>
              você{" "}
              <span className="hl" style={{ background: keyword, color: "#fff" }}>
                precisa
              </span>{" "}
              ver isso
            </div>
          )
        ) : (
          <div className="pv-caption" style={{ opacity: 0.55, fontSize: 14 }}>
            (legenda desligada)
          </div>
        )}
        {showCta && (
          <span className="pv-cta" style={{ background: colors.accent, color: "#fff" }}>
            Comenta {ctaKeyword.trim().toUpperCase() || "PALAVRA"}
          </span>
        )}
        <div className="pv-progress" aria-hidden="true" />
        <div className="preview-safe">interface do app — nada importante aqui</div>
      </div>
    </div>
  );
}


/* ================= Prévia visual de cada formato ================= */

function StylePreview({ styleId, identity }: { styleId: StyleId; identity: Identity }) {
  const c = paletteColors(identity);
  const font = fontStyleOf(identity.fontStyle);
  const keyword = identity.keywordColor || c.accent;
  const caption = (
    <div className="sp-caption" style={{ fontFamily: font.fontFamily, fontWeight: font.fontWeight }}>
      você{" "}
      <span className="hl" style={{ background: keyword }}>
        precisa
      </span>{" "}
      ver isso
    </div>
  );
  return (
    <div className="style-preview" aria-hidden="true" style={{ background: c.bg, color: c.ink }}>
      {styleId === "reels-premium" && (
        <>
          <div className="sp-card">
            Cartão premium
            <br />
            <span style={{ color: keyword }}>muda de forma</span> a cada bloco
          </div>
          <div className="sp-scene">
            <span className="sp-handle">{MARCA.handle}</span>
            <div className="sp-title">Acabamento premium</div>
            {caption}
          </div>
        </>
      )}
      {styleId === "motion-2d" && (
        <>
          <span className="sp-shape" style={{ width: 34, height: 34, left: 16, top: 52, background: keyword }} />
          <span className="sp-shape" style={{ width: 20, height: 20, right: 18, top: 92, background: c.ink, animationDelay: ".5s" }} />
          <div className="sp-orbit">
            <i style={{ left: 31, top: -6, background: keyword }} />
            <i style={{ right: -6, top: 31, background: "#22c55e" }} />
            <i style={{ left: 31, bottom: -6, background: c.ink }} />
          </div>
          <div className="sp-scene">
            <span className="sp-handle">{MARCA.handle}</span>
            <div className="sp-title">Motion que acompanha a fala</div>
            {caption}
          </div>
        </>
      )}
      {styleId === "tela-dividida" && (
        <>
          <div className="sp-split-top" style={{ background: keyword, color: "#fff" }}>
            Você aqui
          </div>
          <div className="sp-split-bottom" style={{ background: c.bg }}>
            <span style={{ opacity: 0.85 }}>Tela / ferramenta</span>
          </div>
          <div className="sp-scene" style={{ justifyContent: "flex-end" }}>
            {caption}
          </div>
        </>
      )}
      {styleId === "cara-camera-viral" && (
        <>
          <div className="sp-face">🎙️</div>
          <span className="sp-arrow" style={{ right: 14, top: 108, color: keyword }}>↓</span>
          <div className="sp-scene">
            <span className="sp-handle">{MARCA.handle}</span>
            <div className="sp-caption sp-karaoke" style={{ fontFamily: font.fontFamily, fontWeight: font.fontWeight, fontSize: 13 }}>
              <span>para</span> <span style={{ background: keyword, borderRadius: 4, padding: "0 4px", color: "#fff" }}>tudo</span>{" "}
              <span>e olha isso</span>
            </div>
          </div>
        </>
      )}
      {styleId === "legenda-elementos" && (
        <>
          <span className="sp-arrow" style={{ left: 16, top: 70, color: keyword }}>→</span>
          <span
            style={{
              position: "absolute", right: 12, top: 96, padding: "3px 8px", borderRadius: 999,
              background: keyword, color: "#fff", fontSize: 9, fontWeight: 900,
            }}
          >
            OLHA ISSO
          </span>
          <div className="sp-scene">
            <span className="sp-handle">{MARCA.handle}</span>
            <div className="sp-title">Legenda forte + elementos</div>
            {caption}
          </div>
        </>
      )}
      <div className="sp-progress" />
    </div>
  );
}

/* ================= Áudio, transições e ritmo ================= */

function EqBars({ off }: { off?: boolean }) {
  return (
    <span className={`eq-bars${off ? " off" : ""}`} aria-hidden="true">
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <i key={i} />
      ))}
    </span>
  );
}

function AudioPicker({
  audio,
  onChange,
}: {
  audio: AudioChoices;
  onChange: (next: AudioChoices) => void;
}) {
  const set = (patch: Partial<AudioChoices>) => onChange({ ...audio, ...patch });
  const toggleSfx = (id: (typeof SFX_PRESETS)[number]["id"]) =>
    set({
      sfxPresets: audio.sfxPresets.includes(id)
        ? audio.sfxPresets.filter((x) => x !== id)
        : [...audio.sfxPresets, id],
    });
  return (
    <>
      <p className="form-label" style={{ marginBottom: 8 }}>Música de fundo</p>
      <div className="choice-grid">
        {MUSIC_STYLES.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={audio.musicStyle === m.id}
            className={`choice-card${audio.musicStyle === m.id ? " selected" : ""}`}
            style={{ minHeight: 0 }}
            onClick={() => set({ musicStyle: m.id })}
          >
            <span className="choice-check" aria-hidden="true">✓</span>
            <EqBars off={m.id === "sem-musica"} />
            <strong>{m.name}</strong>
            <span className="desc">{m.description}</span>
            <span className="choice-tag">{m.bpm}</span>
          </button>
        ))}
      </div>

      {audio.musicStyle !== "sem-musica" && (
        <>
          <p className="form-label" style={{ margin: "18px 0 8px" }}>Intensidade da trilha</p>
          <div className="toggle-row">
            {MUSIC_INTENSITIES.map((i) => (
              <button
                key={i.id}
                type="button"
                title={i.description}
                className={`toggle-btn${audio.musicIntensity === i.id ? " selected" : ""}`}
                onClick={() => set({ musicIntensity: i.id })}
              >
                {i.name}
              </button>
            ))}
          </div>
          <p className="hint">
            {MUSIC_INTENSITIES.find((i) => i.id === audio.musicIntensity)?.description}
          </p>
          <label className="form-label" style={{ marginTop: 10 }}>
            Volume da música sob a voz: {audio.musicVolume}%
            <input
              type="range"
              className="volume-range"
              min={0}
              max={60}
              step={1}
              value={audio.musicVolume}
              onChange={(e) => set({ musicVolume: Number(e.target.value) })}
              aria-label="Volume da música sob a voz"
            />
          </label>
          <p className="hint" style={{ marginTop: 0 }}>
            A trilha abaixa sozinha quando a voz entra (ducking) e volta nos respiros.
          </p>
        </>
      )}

      <p className="form-label" style={{ margin: "20px 0 8px" }}>Efeitos sonoros (SFX)</p>
      <div className="toggle-row">
        {SFX_PRESETS.map((sfx) => (
          <button
            key={sfx.id}
            type="button"
            title={sfx.when}
            aria-pressed={audio.sfxPresets.includes(sfx.id)}
            className={`toggle-btn${audio.sfxPresets.includes(sfx.id) ? " selected" : ""}`}
            onClick={() => toggleSfx(sfx.id)}
          >
            {sfx.name}
          </button>
        ))}
      </div>
      <p className="hint">
        {SFX_PRESETS.filter((x) => audio.sfxPresets.includes(x.id))
          .map((x) => `${x.name}: ${x.when}`)
          .join(" · ") || "Nenhum efeito marcado — vídeo só com voz e trilha."}
      </p>
      <p className="form-label" style={{ margin: "14px 0 8px" }}>Densidade dos efeitos</p>
      <div className="toggle-row">
        {SFX_DENSITIES.map((d) => (
          <button
            key={d.id}
            type="button"
            title={d.description}
            className={`toggle-btn${audio.sfxDensity === d.id ? " selected" : ""}`}
            onClick={() => set({ sfxDensity: d.id })}
          >
            {d.name}
          </button>
        ))}
      </div>
      <p className="hint">
        {SFX_DENSITIES.find((d) => d.id === audio.sfxDensity)?.description}
      </p>

      <p className="form-label" style={{ margin: "20px 0 8px" }}>Transições entre cenas</p>
      <div className="choice-grid">
        {TRANSITIONS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={audio.transitionStyle === t.id}
            className={`choice-card${audio.transitionStyle === t.id ? " selected" : ""}`}
            style={{ minHeight: 0 }}
            onClick={() => set({ transitionStyle: t.id })}
          >
            <span className="choice-check" aria-hidden="true">✓</span>
            <strong>{t.name}</strong>
            <span className="desc">{t.description}</span>
          </button>
        ))}
      </div>

      <p className="form-label" style={{ margin: "20px 0 8px" }}>Ritmo de corte</p>
      <div className="choice-grid">
        {RHYTHMS.map((r) => (
          <button
            key={r.id}
            type="button"
            aria-pressed={audio.rhythm === r.id}
            className={`choice-card${audio.rhythm === r.id ? " selected" : ""}`}
            style={{ minHeight: 0 }}
            onClick={() => set({ rhythm: r.id })}
          >
            <span className="choice-check" aria-hidden="true">✓</span>
            <strong>{r.name}</strong>
            <span className="desc">{r.description}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/* ================= Identidade livre (editor livre) ================= */

function IdentityPicker({
  identity,
  onChange,
}: {
  identity: Identity;
  onChange: (next: Identity) => void;
}) {
  return (
    <>
      <p className="form-label" style={{ marginBottom: 8 }}>
        Paleta de cores
      </p>
      <div className="palette-row" role="radiogroup" aria-label="Paleta de cores">
        {PALETTES.map((p) => {
          const dots =
            p.id === "personalizar"
              ? [identity.customBg, identity.customInk, identity.customAccent]
              : [p.bg, p.ink, p.accent];
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={identity.palette === p.id}
              className={`palette-swatch${identity.palette === p.id ? " selected" : ""}`}
              onClick={() => onChange({ ...identity, palette: p.id })}
            >
              <span className="palette-dots" aria-hidden="true">
                {dots.map((c, i) => (
                  <i key={i} style={{ background: c }} />
                ))}
              </span>
              {p.name}
            </button>
          );
        })}
      </div>

      {identity.palette === "personalizar" && (
        <div className="field-grid" style={{ marginTop: 14 }}>
          {(
            [
              ["customBg", "Fundo"],
              ["customInk", "Texto"],
              ["customAccent", "Destaque"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="color"
                value={identity[key]}
                onChange={(e) => onChange({ ...identity, [key]: e.target.value })}
                style={{ padding: 4, height: 48 }}
                aria-label={`Cor de ${label.toLowerCase()}`}
              />
              <span className="hint" style={{ margin: 0 }}>
                {identity[key].toUpperCase()}
              </span>
            </label>
          ))}
        </div>
      )}

      <p className="form-label" style={{ margin: "20px 0 8px" }}>
        Estilo de fonte
      </p>
      <div className="choice-grid">
        {FONT_STYLES.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={(identity.fontStyle ?? "bricolage") === f.id}
            className={`choice-card${(identity.fontStyle ?? "bricolage") === f.id ? " selected" : ""}`}
            style={{ minHeight: 0 }}
            onClick={() => onChange({ ...identity, fontStyle: f.id })}
          >
            <span className="choice-check" aria-hidden="true">✓</span>
            <span
              className="font-preview"
              style={{
                fontFamily: f.fontFamily,
                fontWeight: f.fontWeight,
                letterSpacing: f.letterSpacing,
                textTransform: f.textTransform ?? "none",
              }}
            >
              você{" "}
              <span className="hl" style={{ background: identity.keywordColor || paletteColors(identity).accent }}>
                precisa
              </span>{" "}
              ver
            </span>
            <strong>{f.name}</strong>
            <span className="desc">{f.description}</span>
          </button>
        ))}
      </div>

      <p className="form-label" style={{ margin: "18px 0 8px" }}>
        Tamanho da legenda
      </p>
      <div className="toggle-row">
        {CAPTION_SIZES.map((sz) => (
          <button
            key={sz.id}
            type="button"
            className={`toggle-btn${(identity.captionSize ?? "grande") === sz.id ? " selected" : ""}`}
            onClick={() => onChange({ ...identity, captionSize: sz.id })}
          >
            {sz.name}
          </button>
        ))}
      </div>

      <p className="form-label" style={{ margin: "18px 0 8px" }}>
        Cor da palavra-chave
      </p>
      <div className="keyword-dots">
        {[
          ["", "Paleta", paletteColors(identity).accent],
          ["#FACC15", "Amarelo", "#FACC15"],
          ["#22D3EE", "Ciano", "#22D3EE"],
          ["#4ADE80", "Verde", "#4ADE80"],
          ["#F472B6", "Rosa", "#F472B6"],
          ["#FFFFFF", "Branco", "#FFFFFF"],
        ].map(([value, label, bg]) => (
          <button
            key={label}
            type="button"
            title={label}
            aria-label={`Cor da palavra-chave: ${label}`}
            aria-pressed={(identity.keywordColor ?? "") === value}
            className={`keyword-dot${(identity.keywordColor ?? "") === value ? " selected" : ""}`}
            style={{ background: bg }}
            onClick={() => onChange({ ...identity, keywordColor: value })}
          >
            Aa
          </button>
        ))}
        <label style={{ display: "grid", gap: 4, fontSize: 12, fontWeight: 740 }}>
          Outra cor
          <input
            type="color"
            value={identity.keywordColor || paletteColors(identity).accent}
            onChange={(e) => onChange({ ...identity, keywordColor: e.target.value })}
            style={{ width: 52, height: 42, padding: 3 }}
            aria-label="Cor personalizada da palavra-chave"
          />
        </label>
      </div>

      <p className="form-label" style={{ margin: "18px 0 8px" }}>
        Formato da legenda
      </p>
      <div className="choice-grid">
        {CAPTION_FORMATS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={identity.captionFormat === f.id}
            className={`choice-card${identity.captionFormat === f.id ? " selected" : ""}`}
            style={{ minHeight: 0 }}
            onClick={() => onChange({ ...identity, captionFormat: f.id })}
          >
            <span className="choice-check" aria-hidden="true">
              ✓
            </span>
            <strong>{f.name}</strong>
            <span className="desc">{f.description}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/* ================= Card de método (biblioteca) ================= */

function MethodCard({
  id,
  onUseAsBase,
}: {
  id: "metodo-ferramentas" | "metodo-noticias";
  onUseAsBase?: (id: "metodo-ferramentas" | "metodo-noticias") => void;
}) {
  const style = EDIT_STYLES.find((s) => s.id === id);
  const detail = METHOD_DETAILS[id];
  if (!style) return null;
  return (
    <article className="card project-card">
      <span className="status-pill ok">
        <span className="dot" aria-hidden="true" />
        Automático ao aprovar
      </span>
      <h3 className="card-title" style={{ marginTop: 10 }}>
        {style.name}
      </h3>
      <p className="hint" style={{ margin: "2px 0 8px" }}>
        {detail.duration} ·{" "}
        {id === "metodo-noticias"
          ? "padrão da Cat 1 · Tecnologia"
          : "padrão da Cat 2 · Repositórios e da Cat 3 · Prompts (adaptado)"}
      </p>
      <p>{detail.summary}</p>
      <ol style={{ margin: "10px 0", paddingLeft: 20, display: "grid", gap: 5 }}>
        {detail.pipeline.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p>
        <strong>Identidade do método:</strong> {detail.lockedIdentity.join(" ")}
      </p>
      <p>
        <strong>Voz:</strong> {detail.voice}
      </p>
      <p>
        <strong>Legenda:</strong> {detail.caption}
      </p>
      <p>
        <strong>Fechamento:</strong> {detail.ending}
      </p>
      <p style={{ marginBottom: 0 }}>{detail.inputs}</p>
      {onUseAsBase && (
        <div className="row-actions" style={{ marginTop: 14 }}>
          <button type="button" className="btn" onClick={() => onUseAsBase(id)}>
            Usar como ponto de partida no editor livre
          </button>
          <span className="hint" style={{ margin: 0 }}>
            Gera uma cópia editável no seu estilo — o método oficial não muda.
          </span>
        </div>
      )}
      {id === "metodo-noticias" && (
        <p className="note" style={{ marginTop: 12 }}>
          Custo no Magnific: imagem Nano Banana {MAGNIFIC_IMAGE_CREDITS} créditos cada, vídeo
          Kling 2.5 {MAGNIFIC_VIDEO_CREDITS} créditos cada. O exemplo aprovado (12 imagens + 4
          vídeos) deu {magnificEstimate(12, 4).toLocaleString("pt-BR")} créditos — por isso todo
          projeto do Método 02 passa pelo gate de orçamento antes de gerar.
        </p>
      )}
    </article>
  );
}

/* ================= Andamento / detalhe do projeto ================= */

function ProjectDetail({
  project,
  origin,
  onBack,
  onUpdate,
  onRevise,
}: {
  project: EditProject;
  origin: ContentItem | null;
  onBack: () => void;
  onUpdate: (next: EditProject) => void;
  onRevise: (project: EditProject) => void;
}) {
  const [msg, setMsg] = useState("");
  const [adjStart, setAdjStart] = useState("");
  const [adjEnd, setAdjEnd] = useState("");
  const [adjNote, setAdjNote] = useState("");
  const [commentSecond, setCommentSecond] = useState("");
  const [commentText, setCommentText] = useState("");
  const [deliveryVideo, setDeliveryVideo] = useState("");
  const [deliveryCover, setDeliveryCover] = useState("");
  const [budgetImages, setBudgetImages] = useState(12);
  const [budgetVideos, setBudgetVideos] = useState(4);

  const b = project.briefing;
  const official = project.styles.filter(isOfficialId);
  const isNoticias = project.styles.includes("metodo-noticias");
  const budgetApproved = b.assetsNote.includes("Orçamento Magnific aprovado");
  const budgetLine = b.assetsNote
    .split("\n")
    .find((l) => l.startsWith("Orçamento Magnific aprovado") || l.startsWith("Gate de orçamento"));

  function commit(patch: Partial<EditProject>, historyText?: string) {
    const now = new Date().toISOString();
    onUpdate({
      ...project,
      ...patch,
      updatedAt: now,
      history: historyText
        ? [...project.history, { at: now, text: historyText }]
        : project.history,
    });
  }

  async function copyBriefing() {
    try {
      await navigator.clipboard.writeText(projectBriefingJson(project));
      setMsg("Briefing copiado. É esse JSON que o agente usa para editar de verdade.");
    } catch {
      setMsg("Não consegui copiar neste navegador — use o botão Exportar briefing JSON.");
    }
  }

  function approveBudget() {
    const total = magnificEstimate(budgetImages, budgetVideos);
    const line = `Orçamento Magnific aprovado pelo dono: ${budgetImages} imagens × ${MAGNIFIC_IMAGE_CREDITS} + ${budgetVideos} vídeos Kling × ${MAGNIFIC_VIDEO_CREDITS} = ${total.toLocaleString("pt-BR")} créditos (estimativa; o gasto real só acontece na geração, na fase do motor).`;
    const kept = b.assetsNote
      .split("\n")
      .filter(
        (l) =>
          l.trim() &&
          !l.startsWith("Orçamento Magnific aprovado") &&
          !l.startsWith("Gate de orçamento"),
      );
    commit(
      { briefing: { ...b, assetsNote: [...kept, line].join("\n") } },
      `Gate de orçamento Magnific aprovado: estimativa de ${total.toLocaleString("pt-BR")} créditos (${budgetImages} imagens + ${budgetVideos} vídeos). Nenhum crédito foi gasto nesta fase.`,
    );
    setMsg("Orçamento aprovado e registrado no briefing. Nenhum crédito foi gasto aqui.");
  }

  function submitAdjustment() {
    if (!adjNote.trim()) {
      setMsg("Descreva o ajuste que você quer naquele trecho.");
      return;
    }
    const now = new Date().toISOString();
    commit(
      {
        status: "ajuste-solicitado",
        adjustments: [
          ...project.adjustments,
          {
            id: `ajuste-${Date.now().toString(36)}`,
            start: adjStart.trim() || "início",
            end: adjEnd.trim() || "fim",
            note: adjNote.trim(),
            at: now,
            status: "solicitado",
          },
        ],
      },
      `Ajuste de trecho solicitado (${adjStart.trim() || "início"} – ${adjEnd.trim() || "fim"}): ${adjNote.trim()}`,
    );
    setAdjStart("");
    setAdjEnd("");
    setAdjNote("");
    setMsg("Ajuste registrado. O agente re-renderiza só esse trecho na fase do motor.");
  }

  function submitComment() {
    if (!commentSecond.trim() || !commentText.trim()) {
      setMsg("Informe o segundo e o comentário daquele momento.");
      return;
    }
    const now = new Date().toISOString();
    commit(
      {
        comments: [
          ...project.comments,
          {
            id: `comentario-${Date.now().toString(36)}`,
            atSecond: commentSecond.trim(),
            text: commentText.trim(),
            at: now,
          },
        ],
      },
      `Comentário em ${commentSecond.trim()}: ${commentText.trim()}`,
    );
    setCommentSecond("");
    setCommentText("");
    setMsg("Comentário registrado no briefing do projeto.");
  }

  function submitDelivery() {
    if (!deliveryVideo.trim()) {
      setMsg("Cole a URL do vídeo entregue para registrar a entrega.");
      return;
    }
    const now = new Date().toISOString();
    commit(
      {
        status: "entregue",
        steps: project.steps.map((s) => ({
          ...s,
          state: "feito" as const,
          at: s.at ?? now,
          note: s.id === "entrega" ? "Entrega registrada no painel pela URL do vídeo" : s.note,
        })),
        output: {
          videoUrl: deliveryVideo.trim(),
          coverUrl: deliveryCover.trim() || project.output.coverUrl,
          durationSec: project.output.durationSec,
          version: project.output.version + 1,
        },
      },
      `Vídeo entregue e registrado no painel (versão ${project.output.version + 1}). Pacote segue para aprovação final na Esteira.`,
    );
    setDeliveryVideo("");
    setDeliveryCover("");
    setMsg("Entrega registrada. Confira o checklist e aprove o pacote na Esteira.");
  }

  function cycleCheck(index: number) {
    const order = ["pendente", "ok", "atencao"] as const;
    commit({
      qualityChecks: project.qualityChecks.map((q, i) =>
        i === index
          ? { ...q, state: order[(order.indexOf(q.state) + 1) % order.length] }
          : q,
      ),
    });
  }

  return (
    <div>
      <div className="row-actions" style={{ marginBottom: 14 }}>
        <button type="button" className="btn" onClick={onBack}>
          ← Voltar para a Biblioteca
        </button>
        <span className={statusPillClass(project.status)}>
          <span className="dot" aria-hidden="true" />
          {PROJECT_STATUS_LABEL[project.status]}
        </span>
        {project.output.version > 0 && (
          <span className="hint" style={{ margin: 0 }}>
            versão {project.output.version}
          </span>
        )}
      </div>

      <h2 className="section-title" style={{ fontSize: 24 }}>
        {b.title || "Projeto sem título"}
      </h2>
      <p className="section-sub">
        Criado em {fmtDate(project.createdAt)}
        {official.length > 0
          ? " · edição automática oficial (Método 01/02 ao aprovar)"
          : " · editor livre, no estilo escolhido pela pessoa"}
        {origin
          ? ` · ideia “${origin.title}” (${CATEGORIES[origin.category].short})`
          : ""}
      </p>
      <div className="chip-row" style={{ marginTop: 10 }}>
        {project.styles.length > 0 ? (
          project.styles.map((id) => (
            <span key={id} className="chip active">
              {styleName(id)}
            </span>
          ))
        ) : (
          <span className="chip">nenhum estilo escolhido</span>
        )}
      </div>

      {project.status === "aguardando-agente" && (
        <div className="function-note" role="status">
          <p>
            <strong>Aguardando o agente.</strong> O briefing está completo e na fila — o render
            de verdade roda no motor do agente (Fase 2). Nada aqui é simulado: exporte ou copie
            o briefing JSON para o agente executar, e registre a entrega colando a URL do vídeo
            quando ele ficar pronto.
          </p>
        </div>
      )}
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}

      <section className="card" aria-label="Vídeo final">
        <h3 className="section-title">Vídeo final</h3>
        {project.output.videoUrl ? (
          <div className="detail-grid">
            <div className="video-frame">
              <video
                controls
                playsInline
                src={project.output.videoUrl}
                poster={project.output.coverUrl ?? undefined}
              />
            </div>
            <div>
              <p>
                Entregue em 1080×1920 (versão {project.output.version}). Baixe, confira e aprove
                o pacote vídeo + capa + legenda na Esteira antes de postar.
              </p>
              <div className="row-actions">
                <a
                  className="btn btn-primary"
                  href={project.output.videoUrl}
                  target="_blank"
                  rel="noreferrer"
                  download
                >
                  Baixar vídeo
                </a>
                {project.output.coverUrl && (
                  <a
                    className="btn"
                    href={project.output.coverUrl}
                    target="_blank"
                    rel="noreferrer"
                    download
                  >
                    Baixar capa
                  </a>
                )}
              </div>
              {project.output.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={project.output.coverUrl}
                  alt={`Capa do Reel ${b.title}`}
                  style={{
                    marginTop: 14,
                    width: "min(180px, 60vw)",
                    aspectRatio: "9 / 16",
                    objectFit: "cover",
                    borderRadius: 16,
                    display: "block",
                  }}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="video-frame" style={{ maxWidth: 320, margin: "0 auto" }}>
            <div className="video-empty">
              Vídeo ainda não entregue. Quando o agente terminar, cole a URL aqui embaixo para
              registrar a entrega — é assim que ela entra nesta fase.
            </div>
          </div>
        )}

        <div className="field-grid" style={{ marginTop: 18 }}>
          <label className="wide">
            URL do vídeo entregue (1080×1920)
            <input
              type="url"
              inputMode="url"
              placeholder="https://…/video-final.mp4"
              value={deliveryVideo}
              onChange={(e) => setDeliveryVideo(e.target.value)}
            />
          </label>
          <label className="wide">
            URL da capa (opcional)
            <input
              type="url"
              inputMode="url"
              placeholder="https://…/capa.jpg"
              value={deliveryCover}
              onChange={(e) => setDeliveryCover(e.target.value)}
            />
          </label>
        </div>
        <div className="row-actions" style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-primary" onClick={submitDelivery}>
            Registrar entrega
          </button>
        </div>
      </section>

      <section className="card" aria-label="Andamento da edição">
        <h3 className="section-title">Andamento da edição</h3>
        <p className="section-sub">
          As 7 etapas do motor
          {official.length > 0
            ? `, do jeito que o ${official.map(styleName).join(" + ")} trabalha`
            : ""}
          . O estado é o real do projeto — etapa só marca feita quando acontece.
        </p>
        <ol className="step-list">
          {project.steps.map((step, i) => (
            <li key={step.id} className={step.state}>
              <span className="step-dot" aria-hidden="true">
                {step.state === "feito" ? "✓" : i + 1}
              </span>
              <div className="step-body">
                <strong>{step.label}</strong>
                <p>{stepDescription(step.id, project.styles)}</p>
                {(step.note || step.at) && (
                  <p>
                    {step.note}
                    {step.note && step.at ? " · " : ""}
                    {step.at ? fmtDate(step.at) : ""}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {isNoticias && (
        <section className="card" aria-label="Gate de orçamento do Magnific">
          <h3 className="section-title">Gate de orçamento · Magnific</h3>
          <p>
            No Método 02, imagem Nano Banana custa {MAGNIFIC_IMAGE_CREDITS} créditos e vídeo
            Kling 2.5 custa {MAGNIFIC_VIDEO_CREDITS} créditos. Nada é gerado antes da sua
            aprovação explícita — e aprovar aqui não gasta crédito nenhum, só registra a
            estimativa no briefing.
          </p>
          {budgetLine && (
            <p className="note" role="status">
              {budgetLine}
            </p>
          )}
          <div className="field-grid">
            <label>
              Imagens (× {MAGNIFIC_IMAGE_CREDITS} créditos)
              <input
                type="number"
                min={0}
                max={40}
                value={budgetImages}
                onChange={(e) => setBudgetImages(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
            <label>
              Vídeos Kling (× {MAGNIFIC_VIDEO_CREDITS} créditos)
              <input
                type="number"
                min={0}
                max={12}
                value={budgetVideos}
                onChange={(e) => setBudgetVideos(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>
          <p style={{ marginTop: 12 }}>
            Estimativa:{" "}
            <strong>
              {magnificEstimate(budgetImages, budgetVideos).toLocaleString("pt-BR")} créditos
            </strong>{" "}
            (referência: o Reel aprovado usou 12 imagens + 4 vídeos ={" "}
            {magnificEstimate(12, 4).toLocaleString("pt-BR")} créditos).
          </p>
          <button type="button" className="btn btn-primary" onClick={approveBudget}>
            {budgetApproved ? "Atualizar aprovação do orçamento" : "Aprovar orçamento e liberar geração"}
          </button>
        </section>
      )}

      <section className="card" aria-label="Briefing do projeto">
        <h3 className="section-title">Briefing</h3>
        <p>
          <strong>Assinatura:</strong> {b.handle || "—"} · <strong>CTA:</strong>{" "}
          {b.ctaType === "palavra-comentario"
            ? `palavra de comentário${b.ctaKeyword ? ` “${b.ctaKeyword.toUpperCase()}”` : " (palavra ainda não definida)"}`
            : "sem CTA (fecha no compartilhar)"}{" "}
          · <strong>Velocidade:</strong>{" "}
          {official.length > 0
            ? "1x do método oficial (voz nunca acelerada)"
            : `${b.speed.replace(".", ",")}x (sua escolha)`}{" "}
          · <strong>Legenda:</strong> {b.captionsOn ? "ligada" : "desligada"} ·{" "}
          <strong>Canais:</strong>{" "}
          {b.channels.length > 0
            ? CHANNELS.filter((c) => b.channels.includes(c.id))
                .map((c) => c.name)
                .join(", ")
            : "nenhum"}
        </p>
        {official.length > 0 && b.speed !== "1" && (
          <p className="note">
            A velocidade registrada era {b.speed.replace(".", ",")}x, mas nos seus métodos
            oficiais a voz nunca é acelerada — vale 1x. Revise as escolhas para corrigir o
            briefing.
          </p>
        )}
        <p>
          <strong>Fonte:</strong> {fontStyleOf(project.identity.fontStyle).name} ·{" "}
          <strong>Música:</strong>{" "}
          {MUSIC_STYLES.find((m) => m.id === audioOf(b).musicStyle)?.name}
          {audioOf(b).musicStyle !== "sem-musica"
            ? ` (${audioOf(b).musicIntensity}, ${audioOf(b).musicVolume}% sob a voz)`
            : ""}{" "}
          · <strong>SFX:</strong>{" "}
          {audioOf(b).sfxPresets.length > 0
            ? `${audioOf(b).sfxPresets.map((id) => SFX_PRESETS.find((x) => x.id === id)?.name ?? id).join(", ")} (${audioOf(b).sfxDensity})`
            : "nenhum"}{" "}
          · <strong>Transição:</strong>{" "}
          {TRANSITIONS.find((t) => t.id === audioOf(b).transitionStyle)?.name} ·{" "}
          <strong>Ritmo:</strong> {RHYTHMS.find((r) => r.id === audioOf(b).rhythm)?.name}
        </p>
        {(b.ideaText || b.objective) && (
          <p style={{ whiteSpace: "pre-wrap" }}>
            <strong>Ideia nova:</strong> {b.ideaText || "—"}
            {b.objective ? `
Objetivo: ${b.objective}` : ""}
          </p>
        )}
        {b.coverText && (
          <p>
            <strong>Texto da capa:</strong> {b.coverText}
            {b.variationsAB ? " · com variações A/B de gancho/capa" : ""}
          </p>
        )}
        {(project.referenceUrl || project.referenceFileName || project.referenceNote) && (
          <p>
            <strong>Referência:</strong>{" "}
            {project.referenceUrl || project.referenceFileName || ""}
            {project.referenceNote ? ` — ${project.referenceNote}` : ""}
          </p>
        )}
        {b.voiceNote && (
          <p>
            <strong>Nota de voz:</strong> {b.voiceNote}
          </p>
        )}
        {b.assetsNote && (
          <p style={{ whiteSpace: "pre-wrap" }}>
            <strong>Assets / B-roll:</strong> {b.assetsNote}
          </p>
        )}
        {b.script && (
          <details>
            <summary style={{ cursor: "pointer", fontWeight: 760 }}>Roteiro</summary>
            <pre style={{ marginTop: 10 }}>{b.script}</pre>
          </details>
        )}
        {b.postCaption && (
          <details style={{ marginTop: 8 }}>
            <summary style={{ cursor: "pointer", fontWeight: 760 }}>Legenda do post</summary>
            <pre style={{ marginTop: 10 }}>{b.postCaption}</pre>
          </details>
        )}
        <div className="row-actions" style={{ marginTop: 16 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              downloadTextFile(`briefing-edicao-${project.id}.json`, projectBriefingJson(project))
            }
          >
            Exportar briefing JSON
          </button>
          <button type="button" className="btn" onClick={copyBriefing}>
            Copiar briefing
          </button>
          <button type="button" className="btn" onClick={() => onRevise(project)}>
            {official.length > 0
              ? "Criar cópia no editor livre"
              : "Revisar / ajustar escolhas"}
          </button>
        </div>
      </section>

      <section className="card" aria-label="Revisão do agente revisor">
        <h3 className="section-title">Revisão do agente revisor (gate)</h3>
        <p className="section-sub">
          Antes de Em aprovação, o revisor independente assiste ao vídeo final e registra o
          veredito. Só aprovado libera o pacote para o dono.
        </p>
        <ReviewReport
          review={project.review ?? origin?.review ?? null}
          gate={origin?.reviewGate}
          currentVideoUrl={project.output.videoUrl ?? undefined}
        />
      </section>

      <section className="card" aria-label="Checklist de qualidade">
        <h3 className="section-title">Checklist de qualidade</h3>
        <p className="section-sub">
          Conferido antes da entrega. Toque num item para marcar ok, atenção ou pendente.
        </p>
        <div>
          {project.qualityChecks.map((q, i) => (
            <button
              key={q.label}
              type="button"
              className={`check-row ${q.state === "pendente" ? "" : q.state}`}
              onClick={() => cycleCheck(i)}
              aria-label={`${q.label} — estado ${q.state}. Toque para trocar.`}
              style={{
                width: "100%",
                background: "transparent",
                border: 0,
                borderBottom: "1px solid var(--line)",
                color: "inherit",
                cursor: "pointer",
                textAlign: "left",
                font: "inherit",
              }}
            >
              <span className="check-ico" aria-hidden="true">
                {q.state === "ok" ? "✓" : q.state === "atencao" ? "!" : "·"}
              </span>
              <span>
                {q.label}
                {q.note ? <span className="hint" style={{ display: "block" }}>{q.note}</span> : null}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="card" aria-label="Ajuste de trecho">
        <h3 className="section-title">Ajuste de trecho</h3>
        <p className="section-sub">
          Marque o início e o fim e descreva a mudança — o agente re-renderiza só esse trecho.
        </p>
        <div className="field-grid">
          <label>
            Início (ex.: 0:12)
            <input
              value={adjStart}
              onChange={(e) => setAdjStart(e.target.value)}
              placeholder="0:12"
              inputMode="numeric"
            />
          </label>
          <label>
            Fim (ex.: 0:18)
            <input
              value={adjEnd}
              onChange={(e) => setAdjEnd(e.target.value)}
              placeholder="0:18"
              inputMode="numeric"
            />
          </label>
          <label className="wide">
            O que mudar nesse trecho
            <textarea
              rows={3}
              value={adjNote}
              onChange={(e) => setAdjNote(e.target.value)}
              placeholder="Ex.: trocar a imagem, deixar o número maior, corrigir a legenda…"
            />
          </label>
        </div>
        <div className="row-actions" style={{ marginTop: 12 }}>
          <button type="button" className="btn btn-primary" onClick={submitAdjustment}>
            Solicitar ajuste do trecho
          </button>
        </div>
        {project.adjustments.length > 0 && (
          <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
            {[...project.adjustments].reverse().map((a) => (
              <p key={a.id} style={{ margin: 0 }}>
                <span className={a.status === "aplicado" ? "status-pill ok" : "status-pill wait"}>
                  {a.status === "aplicado" ? "Aplicado" : "Solicitado"}
                </span>{" "}
                <strong>
                  {a.start} – {a.end}:
                </strong>{" "}
                {a.note} <span className="hint">({fmtDate(a.at)})</span>
              </p>
            ))}
          </div>
        )}
      </section>

      <section className="card" aria-label="Comentário por momento">
        <h3 className="section-title">Comentário por momento</h3>
        <p className="section-sub">Anote algo num segundo específico do vídeo.</p>
        <div className="field-grid">
          <label>
            Segundo (ex.: 0:23)
            <input
              value={commentSecond}
              onChange={(e) => setCommentSecond(e.target.value)}
              placeholder="0:23"
              inputMode="numeric"
            />
          </label>
          <label>
            Comentário
            <input
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Ex.: esse corte ficou perfeito"
            />
          </label>
        </div>
        <div className="row-actions" style={{ marginTop: 12 }}>
          <button type="button" className="btn" onClick={submitComment}>
            Adicionar comentário
          </button>
        </div>
        {project.comments.length > 0 && (
          <div style={{ marginTop: 14, display: "grid", gap: 8 }}>
            {project.comments.map((c) => (
              <p key={c.id} style={{ margin: 0 }}>
                <strong>{c.atSecond}</strong> — {c.text}{" "}
                <span className="hint">({fmtDate(c.at)})</span>
              </p>
            ))}
          </div>
        )}
      </section>

      <section className="card" aria-label="Histórico do projeto">
        <h3 className="section-title">Histórico</h3>
        {project.history.length === 0 ? (
          <p className="section-sub">Nenhum registro ainda.</p>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {[...project.history].reverse().map((h, i) => (
              <p key={`${h.at}-${i}`} style={{ margin: 0 }}>
                {h.text}{" "}
                <span className="hint" style={{ display: "block", margin: 0 }}>
                  {fmtDate(h.at)}
                </span>
              </p>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ================= Seção principal ================= */

type SourceType = "video-bruto" | "referencia" | "roteiro-ideia";

interface Draft {
  sourceType: SourceType;
  /** roteiro-ideia: ideia nova do zero × ideia existente do painel */
  ideaMode: "nova" | "painel";
  sourceFileName: string;
  styles: StyleId[];
  referenceUrl: string;
  referenceFileName: string;
  referenceNote: string;
  identity: Identity;
  briefing: Briefing;
}

function draftFromSettings(settings: EditorSettings): Draft {
  return {
    sourceType: "video-bruto",
    ideaMode: "nova",
    sourceFileName: "",
    styles: [],
    referenceUrl: "",
    referenceFileName: "",
    referenceNote: "",
    identity: { ...settings.identity },
    briefing: {
      title: "",
      handle: settings.handle,
      ctaType: settings.ctaType,
      ctaKeyword: "",
      speed: settings.speed,
      captionsOn: settings.captionsOn,
      script: "",
      postCaption: "",
      coverText: "",
      variationsAB: false,
      channels: [...settings.defaultChannels],
      voiceNote: settings.voiceNote,
      voice: voiceConfigFrom({
        voiceName: settings.voiceName,
        voiceId: settings.voiceId,
        modelId: settings.voiceModelId,
      }),
      assetsNote: "",
      contentId: null,
      category: null,
      sourceType: "video-bruto",
      sourceFileName: "",
      personalStyleId: null,
      personalStyleName: "",
      basedOnMethod: null,
      ideaText: "",
      objective: "",
      ...DEFAULT_AUDIO,
      sfxPresets: [...DEFAULT_AUDIO.sfxPresets],
    },
  };
}

type SubTab = "editor" | "biblioteca" | "configuracoes";

const WIZARD_STEPS = ["Entrada", "Estilo", "Identidade", "Áudio e ritmo", "Briefing rápido", "Revisar"];

export default function EditorSection({
  contents,
  initialContentId,
  onConsumeInitial,
  initialFreeContentId,
  onConsumeFreeInitial,
}: {
  contents: ContentItem[];
  initialContentId: string | null;
  onConsumeInitial: () => void;
  initialFreeContentId?: string | null;
  onConsumeFreeInitial?: () => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [projects, setProjects] = useState<EditProject[]>([]);
  const [settings, setSettings] = useState<EditorSettings>(DEFAULT_SETTINGS);
  const [settingsDraft, setSettingsDraft] = useState<EditorSettings>(DEFAULT_SETTINGS);
  const [tab, setTab] = useState<SubTab>("editor");
  const [personalStyles, setPersonalStyles] = useState<PersonalStyle[]>([]);
  const [styleNameInput, setStyleNameInput] = useState("");
  const [saveStyleOnCreate, setSaveStyleOnCreate] = useState(false);
  const [styleMsg, setStyleMsg] = useState("");
  const [openProjectId, setOpenProjectId] = useState<string | null>(null);

  const [wizardStep, setWizardStep] = useState(1);
  const [draft, setDraft] = useState<Draft>(() => draftFromSettings(DEFAULT_SETTINGS));
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [wizardError, setWizardError] = useState("");
  const [fillContentId, setFillContentId] = useState("");

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [settingsMsg, setSettingsMsg] = useState("");

  useEffect(() => {
    const loadedSettings = loadSettings();
    setProjects(loadProjects());
    void loadProjectsFromServer().then((remote) => { if (remote.length) setProjects((prev) => { const byId = new Map(prev.map((x) => [x.id, x])); for (const r of remote) byId.set(r.id, r); return [...byId.values()]; }); });
    setSettings(loadedSettings);
    setSettingsDraft(loadedSettings);
    setDraft(draftFromSettings(loadedSettings));
    const localStyles = loadPersonalStyles();
    setPersonalStyles(localStyles);
    setLoaded(true);
    // Bônus: estilos sincronizados no servidor (adapter; efêmero sem KV).
    loadPersonalStylesFromServer().then((remote) => {
      if (remote.length === 0) return;
      setPersonalStyles((prev) => {
        const byId = new Map(prev.map((x) => [x.id, x]));
        for (const r of remote) if (!byId.has(r.id)) byId.set(r.id, r);
        const merged = [...byId.values()].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        );
        savePersonalStyles(merged);
        return merged;
      });
    });
  }, []);

  // Clique em "Editar vídeo" numa ideia/esteira: garante o projeto (pipeline
  // automático) e abre direto o andamento — nunca o wizard do zero.
  useEffect(() => {
    if (!loaded || !initialContentId) return;
    const content = contents.find((c) => c.id === initialContentId);
    if (!content) return; // conteúdo inexistente: ignora
    const { project } = ensureProjectForContent(content, settings);
    setProjects(loadProjects());
    setTab("biblioteca");
    setOpenProjectId(project.id);
    onConsumeInitial();
  }, [loaded, initialContentId, contents, settings, onConsumeInitial]);

  // Card de ideia → "Editar vídeo desse roteiro": abre o editor LIVRE já
  // preenchido com aquele roteiro. Não cria projeto automático nem método.
  useEffect(() => {
    if (!loaded || !initialFreeContentId) return;
    const content = contents.find((c) => c.id === initialFreeContentId);
    if (!content) return;
    setDraft(draftFromSettings(settings));
    setEditingProjectId(null);
    setWizardStep(1);
    setWizardError("");
    setStyleNameInput("");
    setSaveStyleOnCreate(false);
    setFillContentId(content.id);
    fillFromContent(content);
    setStyleMsg(
      `Roteiro “${content.title}” carregado no editor livre. Escolha formato, cor, legenda e velocidade do seu jeito — o automático oficial é outro caminho.`,
    );
    setTab("editor");
    setOpenProjectId(null);
    onConsumeFreeInitial?.();
    // fillFromContent é estável o bastante para este disparo único.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, initialFreeContentId]);

  const openProject = useMemo(
    () => projects.find((p) => p.id === openProjectId) ?? null,
    [projects, openProjectId],
  );

  // Editor livre: nenhum método oficial entra no wizard — nada travado.
  const lockedMethod = null;

  function persistProjects(next: EditProject[]) {
    setProjects(next);
    saveProjects(next);
  }

  function updateProject(next: EditProject) {
    persistProjects(projects.map((p) => (p.id === next.id ? next : p)));
  }

  function switchTab(next: SubTab) {
    setTab(next);
    setOpenProjectId(null);
    setConfirmDeleteId(null);
  }

  function startManual() {
    setDraft(draftFromSettings(settings));
    setEditingProjectId(null);
    setWizardStep(1);
    setWizardError("");
    setFillContentId("");
    setStyleNameInput("");
    setSaveStyleOnCreate(false);
    setStyleMsg("");
    setTab("editor");
    setOpenProjectId(null);
  }

  function reviseProject(project: EditProject) {
    const official = project.styles.filter(isOfficialId);
    if (official.length > 0) {
      // Projeto automático oficial não é editado no wizard livre: vira uma
      // cópia editável no estilo da pessoa, sem tocar no método nem no
      // projeto original.
      startFromMethod(official[0], project);
      return;
    }
    setDraft({
      ideaMode: project.briefing.contentId ? "painel" : "nova",
      sourceType:
        project.briefing.sourceType === "referencia"
          ? "referencia"
          : project.briefing.sourceType === "roteiro-ideia"
            ? "roteiro-ideia"
            : "video-bruto",
      sourceFileName: project.briefing.sourceFileName ?? "",
      styles: project.styles.filter((id) => !isOfficialStyle(id)),
      referenceUrl: project.referenceUrl,
      referenceFileName: project.referenceFileName,
      referenceNote: project.referenceNote,
      identity: { ...project.identity },
      briefing: { ...project.briefing, channels: [...project.briefing.channels] },
    });
    setEditingProjectId(project.id);
    setWizardStep(1);
    setWizardError("");
    setStyleMsg("");
    setTab("editor");
    setOpenProjectId(null);
  }

  /** Cópia editável de um método oficial como ponto de partida do editor livre. */
  function startFromMethod(
    method: "metodo-ferramentas" | "metodo-noticias",
    fromProject?: EditProject,
  ) {
    const base = draftFromSettings(settings);
    const isNoticias = method === "metodo-noticias";
    setDraft({
      ...base,
      sourceType: fromProject ? "roteiro-ideia" : base.sourceType,
      styles: isNoticias
        ? ["reels-premium", "legenda-elementos"]
        : ["motion-2d", "legenda-elementos"],
      identity: {
        palette: "personalizar",
        customBg: "#050608",
        customInk: "#F4F7FB",
        customAccent: isNoticias ? "#E5484D" : "#3B82F6",
        captionFormat: "karaoke",
      },
      briefing: {
        ...base.briefing,
        ...(fromProject
          ? {
              title: fromProject.briefing.title,
              script: fromProject.briefing.script,
              postCaption: fromProject.briefing.postCaption,
              coverText: fromProject.briefing.coverText,
              contentId: fromProject.briefing.contentId,
              category: fromProject.briefing.category,
            }
          : {}),
        ctaType: isNoticias ? "sem-cta" : "palavra-comentario",
        ctaKeyword: fromProject?.briefing.ctaKeyword ?? "",
        speed: "1",
        voice: OFFICIAL_VOICE,
        basedOnMethod: method,
        personalStyleId: null,
        personalStyleName: "",
      },
    });
    setEditingProjectId(null);
    setWizardStep(1);
    setWizardError("");
    setStyleNameInput(
      isNoticias ? "Meu estilo notícia" : "Meu estilo ferramentas",
    );
    setStyleMsg(
      `Cópia editável do ${isNoticias ? "Método 02 · Notícias" : "Método 01 · Ferramentas"} carregada. Mude cor, legenda, velocidade e o que quiser — o método oficial continua intacto e rodando automático ao aprovar.`,
    );
    setTab("editor");
    setOpenProjectId(null);
  }

  function persistPersonalStyles(next: PersonalStyle[]) {
    setPersonalStyles(next);
    savePersonalStyles(next);
    void syncPersonalStylesToServer(next);
  }

  function personalStyleFromDraft(name: string): PersonalStyle {
    const now = new Date().toISOString();
    return {
      id: newPersonalStyleId(),
      name,
      createdAt: now,
      updatedAt: now,
      styles: draft.styles.filter((id) => !isOfficialStyle(id)),
      identity: { ...draft.identity },
      handle: draft.briefing.handle,
      ctaType: draft.briefing.ctaType,
      ctaKeyword: draft.briefing.ctaKeyword,
      speed: draft.briefing.speed,
      captionsOn: draft.briefing.captionsOn,
      variationsAB: draft.briefing.variationsAB,
      channels: [...draft.briefing.channels],
      voiceNote: draft.briefing.voiceNote,
      voiceName: draft.briefing.voice?.voiceName ?? OFFICIAL_VOICE.voiceName,
      voiceId: draft.briefing.voice?.voiceId ?? OFFICIAL_VOICE.voiceId,
      voiceModelId: draft.briefing.voice?.modelId ?? OFFICIAL_VOICE.modelId,
      basedOnMethod: draft.briefing.basedOnMethod ?? null,
      audio: audioOf(draft.briefing),
    };
  }

  function saveCurrentStyle() {
    const name = styleNameInput.trim();
    if (!name) {
      setWizardError("Dê um nome ao seu estilo para salvar (ex.: Meu estilo tech).");
      return;
    }
    if (draft.styles.length === 0) {
      setWizardError("Escolha pelo menos um formato antes de salvar o estilo.");
      return;
    }
    const existing = personalStyles.find(
      (x) => x.name.toLowerCase() === name.toLowerCase(),
    );
    const style = existing
      ? { ...personalStyleFromDraft(name), id: existing.id, createdAt: existing.createdAt }
      : personalStyleFromDraft(name);
    persistPersonalStyles([
      style,
      ...personalStyles.filter((x) => x.id !== style.id),
    ]);
    setDraft((d) => ({
      ...d,
      briefing: { ...d.briefing, personalStyleId: style.id, personalStyleName: style.name },
    }));
    setWizardError("");
    setStyleMsg(
      `Estilo “${style.name}” salvo em Meus estilos neste navegador. No próximo vídeo é 1 clique para reaplicar.`,
    );
  }

  function applyPersonalStyle(style: PersonalStyle) {
    setDraft((d) => ({
      ...d,
      styles: style.styles.filter((id) => !isOfficialStyle(id)),
      identity: { ...style.identity },
      briefing: {
        ...d.briefing,
        handle: style.handle || d.briefing.handle,
        ctaType: style.ctaType,
        ctaKeyword: style.ctaKeyword,
        speed: style.speed,
        captionsOn: style.captionsOn,
        variationsAB: style.variationsAB,
        channels: [...style.channels],
        voiceNote: style.voiceNote,
        voice: voiceConfigFrom({
          voiceName: style.voiceName,
          voiceId: style.voiceId,
          modelId: style.voiceModelId,
        }),
        personalStyleId: style.id,
        personalStyleName: style.name,
        basedOnMethod: style.basedOnMethod,
        ...(style.audio ? { ...style.audio, sfxPresets: [...style.audio.sfxPresets] } : {}),
      },
    }));
    setStyleNameInput(style.name);
    setWizardError("");
    setStyleMsg(`Estilo “${style.name}” aplicado. Ajuste o que quiser — continua tudo livre.`);
    setTab("editor");
    setOpenProjectId(null);
  }

  function deletePersonalStyle(id: string) {
    persistPersonalStyles(personalStyles.filter((x) => x.id !== id));
    setStyleMsg("Estilo removido de Meus estilos.");
  }

  function toggleStyle(id: StyleId) {
    if (isOfficialStyle(id)) return; // método oficial não entra no editor livre
    setDraft((d) => ({
      ...d,
      styles: d.styles.includes(id)
        ? d.styles.filter((s) => s !== id)
        : [...d.styles, id],
    }));
  }

  function fillFromContent(content: ContentItem) {
    // Partir de uma ideia só preenche o briefing — o estilo continua sendo
    // o que a pessoa escolher no editor livre (nada de método automático aqui).
    setDraft((d) => ({
      ...d,
      ideaMode: "painel" as const,
      sourceType: "roteiro-ideia" as const,
      referenceNote: content.sourceHandle
        ? `Origem: ${content.sourceHandle}${content.sourceUrl ? ` — ${content.sourceUrl}` : ""} (matéria-prima, não copiar; o roteiro já é original).`
        : d.referenceNote,
      briefing: {
        ...d.briefing,
        title: content.title,
        handle: settings.handle,
        ctaType: content.category === 1 ? "sem-cta" : "palavra-comentario",
        ctaKeyword: content.ctaKeyword ?? "",
        captionsOn: settings.captionsOn,
        script: content.script,
        postCaption: content.caption,
        coverText: content.hook.slice(0, 90),
        channels: [...settings.defaultChannels],
        voiceNote: settings.voiceNote,
        voice: voiceConfigFrom({
          voiceName: settings.voiceName,
          voiceId: settings.voiceId,
          modelId: settings.voiceModelId,
        }),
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
      },
    }));
    setWizardError("");
  }

  function setBriefing(patch: Partial<Briefing>) {
    setDraft((d) => ({ ...d, briefing: { ...d.briefing, ...patch } }));
  }

  function toggleChannel(id: ChannelId) {
    setDraft((d) => ({
      ...d,
      briefing: {
        ...d.briefing,
        channels: d.briefing.channels.includes(id)
          ? d.briefing.channels.filter((c) => c !== id)
          : [...d.briefing.channels, id],
      },
    }));
  }

  function goNext() {
    if (wizardStep === 2) {
      const hasReference =
        draft.styles.includes("referencia") ||
        draft.referenceUrl.trim() ||
        draft.referenceFileName.trim();
      if (draft.styles.length === 0 && !hasReference) {
        setWizardError("Escolha pelo menos um formato (ou uma referência para replicar).");
        return;
      }
    }
    if (wizardStep === 1 && draft.sourceType === "roteiro-ideia" && draft.ideaMode === "nova") {
      if (!draft.briefing.title.trim() && !draft.briefing.ideaText?.trim()) {
        setWizardError("Descreva a ideia nova (título ou a ideia em si) para produzir do zero.");
        return;
      }
    }
    if (wizardStep === 5 && !draft.briefing.title.trim()) {
      setWizardError("O título/tema é obrigatório para criar o projeto.");
      return;
    }
    setWizardError("");
    setWizardStep((s) => Math.min(6, s + 1));
  }

  function submitWizard() {
    if (!draft.briefing.title.trim()) {
      setWizardError("O título/tema é obrigatório para criar o projeto.");
      setWizardStep(5);
      return;
    }
    const hasReference =
      draft.referenceUrl.trim() || draft.referenceFileName.trim() || draft.referenceNote.trim();
    const styles = (
      hasReference && !draft.styles.includes("referencia")
        ? [...draft.styles, "referencia" as StyleId]
        : draft.styles
    ).filter((id) => !isOfficialStyle(id));

    // Salvar o estilo criado em "Meus estilos", se a pessoa pediu.
    let personalStyleId = draft.briefing.personalStyleId ?? null;
    let personalStyleName = draft.briefing.personalStyleName ?? "";
    if (saveStyleOnCreate && styleNameInput.trim()) {
      const existing = personalStyles.find(
        (x) => x.name.toLowerCase() === styleNameInput.trim().toLowerCase(),
      );
      const style = existing
        ? {
            ...personalStyleFromDraft(styleNameInput.trim()),
            id: existing.id,
            createdAt: existing.createdAt,
            styles,
          }
        : { ...personalStyleFromDraft(styleNameInput.trim()), styles };
      persistPersonalStyles([style, ...personalStyles.filter((x) => x.id !== style.id)]);
      personalStyleId = style.id;
      personalStyleName = style.name;
    }

    const briefing: Briefing = {
      ...draft.briefing,
      title: draft.briefing.title.trim(),
      sourceType: draft.sourceType,
      sourceFileName: draft.sourceFileName,
      personalStyleId,
      personalStyleName,
    };

    if (editingProjectId) {
      const existing = projects.find((p) => p.id === editingProjectId);
      if (existing) {
        const now = new Date().toISOString();
        updateProject({
          ...existing,
          mode: "editor-livre",
          styles,
          referenceUrl: draft.referenceUrl,
          referenceFileName: draft.referenceFileName,
          referenceNote: draft.referenceNote,
          identity: draft.identity,
          briefing,
          updatedAt: now,
          history: [
            ...existing.history,
            { at: now, text: "Escolhas revisadas no editor livre (formato, identidade e briefing)." },
          ],
        });
        setEditingProjectId(null);
        setTab("biblioteca");
        setOpenProjectId(existing.id);
        return;
      }
    }

    const project = createProject({
      mode: "editor-livre",
      styles,
      referenceUrl: draft.referenceUrl,
      referenceFileName: draft.referenceFileName,
      referenceNote: draft.referenceNote,
      identity: draft.identity,
      briefing,
    });
    persistProjects([project, ...projects]);
    setTab("biblioteca");
    setOpenProjectId(project.id);
  }

  function deleteProject(id: string) {
    persistProjects(projects.filter((p) => p.id !== id));
    setConfirmDeleteId(null);
    if (openProjectId === id) setOpenProjectId(null);
  }

  function saveConfig() {
    setSettings(settingsDraft);
    saveSettings(settingsDraft);
    setSettingsMsg(
      "Configurações salvas neste navegador. Elas são o ponto de partida do editor livre — a edição automática oficial segue os Métodos 01/02 e não depende daqui.",
    );
  }

  if (!loaded) {
    return (
      <div className="card empty-card">
        <p style={{ margin: 0 }}>Carregando projetos de edição salvos neste navegador…</p>
      </div>
    );
  }

  const statusCounts = (Object.keys(PROJECT_STATUS_LABEL) as ProjectStatus[])
    .map((status) => ({
      status,
      count: projects.filter((p) => p.status === status).length,
    }))
    .filter((x) => x.count > 0);

  const deliveredAssets = projects.flatMap((p) => [
    ...(p.output.coverUrl
      ? [{ project: p, kind: "Capa" as const, url: p.output.coverUrl }]
      : []),
    ...(p.output.videoUrl
      ? [{ project: p, kind: "Vídeo" as const, url: p.output.videoUrl }]
      : []),
  ]);

  return (
    <div>
      <div className="subtabs" role="tablist" aria-label="Edição de vídeo">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "editor" && !openProject}
          className={`subtab${tab === "editor" && !openProject ? " active" : ""}`}
          onClick={() => switchTab("editor")}
        >
          Editor de Vídeos
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "biblioteca" || !!openProject}
          className={`subtab${tab === "biblioteca" || openProject ? " active" : ""}`}
          onClick={() => switchTab("biblioteca")}
        >
          Biblioteca ({projects.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "configuracoes" && !openProject}
          className={`subtab${tab === "configuracoes" && !openProject ? " active" : ""}`}
          onClick={() => switchTab("configuracoes")}
        >
          Configurações
        </button>
      </div>

      {!openProject && (
        <div className="library-grid" style={{ marginBottom: 18 }} aria-label="Dois caminhos de edição">
          <article className="card" style={{ margin: 0 }}>
            <span className="status-pill ok"><span className="dot" aria-hidden="true" />Automático oficial</span>
            <h2 className="card-title" style={{ marginTop: 10 }}>Método 01 e Método 02 rodam sozinhos</h2>
            <p style={{ marginBottom: 10 }}>
              Aprovou um conteúdo, a edição começa automática no método do tipo:
              Cat 1 → Método 02 · Notícias; Cat 2 e 3 → Método 01 · Ferramentas.
              Você não escolhe nada aqui.
            </p>
            <button type="button" className="btn" onClick={() => switchTab("biblioteca")}>
              Ver a fila na Biblioteca
            </button>
          </article>
          <article className="card" style={{ margin: 0 }}>
            <span className="status-pill wait"><span className="dot" aria-hidden="true" />Editor livre</span>
            <h2 className="card-title" style={{ marginTop: 10 }}>Edite um vídeo no seu estilo</h2>
            <p style={{ marginBottom: 10 }}>
              Aqui é o processo da referência: você escolhe formato, cor, legenda,
              identidade, CTA e velocidade. Nada travado — e dá para salvar em
              Meus estilos para reaplicar em 1 clique.
            </p>
            <button type="button" className="btn btn-primary" onClick={startManual}>
              Que vídeo vamos editar?
            </button>
          </article>
        </div>
      )}

      {openProject ? (
        <ProjectDetail
          key={openProject.id}
          project={openProject}
          origin={contents.find((c) => c.id === openProject.briefing.contentId) ?? null}
          onBack={() => {
            setOpenProjectId(null);
            setTab("biblioteca");
          }}
          onUpdate={updateProject}
          onRevise={reviseProject}
        />
      ) : tab === "editor" ? (
        <div>
          <div className="function-note">
            <p>
              <strong>Editor livre: o vídeo sai no seu estilo.</strong> Você escolhe tudo —
              formato, cor, legenda, identidade, CTA e velocidade. Os Métodos 01/02 oficiais
              são outro caminho: eles rodam automáticos ao aprovar um conteúdo e não passam
              por aqui.
            </p>
          </div>
          {styleMsg && (
            <p className="note" role="status">{styleMsg}</p>
          )}

          {editingProjectId && (
            <p className="note" role="status">
              Você está revisando as escolhas de um projeto que já existe. Ao salvar, ele volta
              para o andamento com o briefing atualizado — nenhum projeto novo é criado.{" "}
              <button
                type="button"
                className="btn-text"
                onClick={() => {
                  setEditingProjectId(null);
                  setTab("biblioteca");
                  setOpenProjectId(editingProjectId);
                }}
              >
                Cancelar revisão
              </button>
            </p>
          )}

          <ol className="wizard-steps" aria-label="Passos do editor">
            {WIZARD_STEPS.map((label, i) => {
              const n = i + 1;
              return (
                <li
                  key={label}
                  className={wizardStep === n ? "active" : wizardStep > n ? "done" : ""}
                  onClick={() => n < wizardStep && setWizardStep(n)}
                  style={n < wizardStep ? { cursor: "pointer" } : undefined}
                  aria-current={wizardStep === n ? "step" : undefined}
                >
                  <span className="n">{wizardStep > n ? "✓" : n}</span>
                  {label}
                </li>
              );
            })}
          </ol>

          {wizardError && (
            <p className="note" role="alert">
              {wizardError}
            </p>
          )}


          {wizardStep === 1 && (
            <section aria-label="Entrada: que vídeo vamos editar">
              <h2 className="section-title">Que vídeo vamos editar?</h2>
              <p className="section-sub">
                Escolha de onde o vídeo parte. Depois você monta o estilo do seu jeito —
                formato, cor, legenda, identidade, CTA e velocidade, tudo livre.
              </p>
              <div className="choice-grid">
                {(
                  [
                    ["video-bruto", "Subir um vídeo bruto", "Você gravou e quer editar: cortes, legenda, identidade e acabamento no seu estilo."],
                    ["referencia", "Replicar uma referência", "Um vídeo ou link de referência para o agente seguir o estilo animado dele."],
                    ["roteiro-ideia", "Partir de um roteiro ou ideia", "Use uma ideia do painel ou cole o roteiro e monte a edição do zero, no seu estilo."],
                  ] as const
                ).map(([id, name, desc]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={draft.sourceType === id}
                    className={`choice-card${draft.sourceType === id ? " selected" : ""}`}
                    onClick={() => setDraft((d) => ({ ...d, sourceType: id }))}
                  >
                    <span className="choice-check" aria-hidden="true">✓</span>
                    <strong>{name}</strong>
                    <span className="desc">{desc}</span>
                  </button>
                ))}
              </div>

              {draft.sourceType === "video-bruto" && (
                <div className="card" style={{ marginTop: 18 }}>
                  <label className="form-label">
                    Vídeo bruto
                    <input
                      type="file"
                      accept="video/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) setDraft((d) => ({ ...d, sourceFileName: file.name }));
                      }}
                    />
                  </label>
                  <p className="hint">
                    {draft.sourceFileName
                      ? `Arquivo registrado: ${draft.sourceFileName}. `
                      : ""}
                    Nesta fase o arquivo não sobe pelo painel — só o nome fica no briefing e o
                    vídeo em si vai pelo agente/Drive. Nada é fingido como enviado.
                  </p>
                </div>
              )}

              {draft.sourceType === "referencia" && (
                <div className="card" style={{ marginTop: 18 }}>
                  <div className="field-grid">
                    <label className="wide">
                      Link da referência (Pinterest ou outra URL)
                      <input
                        type="url"
                        inputMode="url"
                        placeholder="https://…"
                        value={draft.referenceUrl}
                        onChange={(e) => setDraft((d) => ({ ...d, referenceUrl: e.target.value }))}
                      />
                    </label>
                    <label className="wide">
                      Ou escolha o arquivo de vídeo de referência
                      <input
                        type="file"
                        accept="video/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) setDraft((d) => ({ ...d, referenceFileName: file.name }));
                        }}
                      />
                      <span className="hint" style={{ margin: 0 }}>
                        {draft.referenceFileName ? `Arquivo registrado: ${draft.referenceFileName}. ` : ""}
                        Só o nome fica no briefing nesta fase; o arquivo vai pelo agente/Drive.
                      </span>
                    </label>
                    <label className="wide">
                      O que replicar dessa referência (opcional)
                      <input
                        value={draft.referenceNote}
                        onChange={(e) => setDraft((d) => ({ ...d, referenceNote: e.target.value }))}
                        placeholder="Ex.: o ritmo dos cortes e a legenda gigante"
                      />
                    </label>
                  </div>
                </div>
              )}

              {draft.sourceType === "roteiro-ideia" && (
                <div className="card" style={{ marginTop: 18 }}>
                  <p className="form-label" style={{ marginBottom: 8 }}>
                    De onde vem a ideia?
                  </p>
                  <div className="toggle-row" style={{ marginBottom: 16 }}>
                    <button
                      type="button"
                      className={`toggle-btn${draft.ideaMode === "nova" ? " selected" : ""}`}
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          ideaMode: "nova",
                          briefing: { ...d.briefing, contentId: null, category: null },
                        }))
                      }
                    >
                      ✨ Ideia nova, do zero
                    </button>
                    <button
                      type="button"
                      className={`toggle-btn${draft.ideaMode === "painel" ? " selected" : ""}`}
                      onClick={() => setDraft((d) => ({ ...d, ideaMode: "painel" }))}
                    >
                      Ideia que já está no painel
                    </button>
                  </div>
                  {draft.ideaMode === "nova" ? (
                    <div className="field-grid">
                      <label className="wide">
                        Título / tema da ideia nova
                        <input
                          value={draft.briefing.title}
                          onChange={(e) => setBriefing({ title: e.target.value })}
                          placeholder="Ex.: 3 erros que travam seu Instagram"
                        />
                      </label>
                      <label className="wide">
                        A ideia (descreva ou cole o roteiro)
                        <textarea
                          rows={6}
                          value={draft.briefing.ideaText ?? ""}
                          onChange={(e) =>
                            setBriefing({ ideaText: e.target.value, script: e.target.value })
                          }
                          placeholder="Conta a ideia do seu jeito: o gancho, os pontos principais, o que a pessoa precisa entender. Se já tiver o roteiro pronto, cola ele aqui."
                        />
                      </label>
                      <label className="wide">
                        Objetivo do vídeo
                        <input
                          value={draft.briefing.objective ?? ""}
                          onChange={(e) => setBriefing({ objective: e.target.value })}
                          placeholder="Ex.: gerar comentários com a palavra-chave e ganhar seguidores"
                        />
                      </label>
                      <p className="hint" style={{ margin: 0 }}>
                        Produz do zero, sem depender de card do painel: o agente roteiriza a
                        partir da sua ideia (ou usa o roteiro colado) e edita no estilo que você
                        escolher nos próximos passos.
                      </p>
                    </div>
                  ) : (
                    <>
                  <label className="form-label">
                    Preencher a partir de uma ideia do painel (opcional)
                    <select
                      value={fillContentId}
                      onChange={(e) => {
                        setFillContentId(e.target.value);
                        const content = contents.find((c) => c.id === e.target.value);
                        if (content) fillFromContent(content);
                      }}
                    >
                      <option value="">Escolher uma ideia…</option>
                      {contents.map((c) => (
                        <option key={c.id} value={c.id}>
                          {CATEGORIES[c.category].short} · {c.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="hint">
                    Só preenche título, roteiro, legenda e CTA. O estilo continua sendo o que
                    você escolher nos próximos passos — aprovar ideia no pipeline automático é
                    outro caminho (Método 01/02).
                  </p>
                    </>
                  )}
                </div>
              )}

              {personalStyles.length > 0 && (
                <>
                  <h3 className="section-title spaced">Meus estilos</h3>
                  <p className="section-sub">Um clique e o próximo vídeo já nasce no seu estilo.</p>
                  <div className="choice-grid">
                    {personalStyles.map((style) => (
                      <div key={style.id} className="choice-card" style={{ minHeight: 0 }}>
                        <strong>{style.name}</strong>
                        <span className="desc">
                          {style.styles.map(styleName).join(" + ") || "sem formato"} ·{" "}
                          {PALETTES.find((x) => x.id === style.identity.palette)?.name} ·{" "}
                          {CAPTION_FORMATS.find((x) => x.id === style.identity.captionFormat)?.name} ·{" "}
                          {style.speed.replace(".", ",")}x
                        </span>
                        <span className="row-actions" style={{ marginTop: 10 }}>
                          <button type="button" className="btn btn-primary" onClick={() => applyPersonalStyle(style)}>
                            Usar este estilo
                          </button>
                          <button type="button" className="btn-danger-ghost" onClick={() => deletePersonalStyle(style.id)}>
                            Excluir
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <p className="hint" style={{ marginTop: 18 }}>
                Quer partir de um método oficial e personalizar?{" "}
                <button type="button" className="btn-text" onClick={() => startFromMethod("metodo-ferramentas")}>
                  Cópia do Método 01
                </button>{" "}
                ·{" "}
                <button type="button" className="btn-text" onClick={() => startFromMethod("metodo-noticias")}>
                  Cópia do Método 02
                </button>{" "}
                — cópia editável, o método oficial não muda.
              </p>
            </section>
          )}

          {wizardStep === 2 && (
            <section aria-label="Passo 2: escolha o estilo">
              <h2 className="section-title">2 · Escolha o estilo</h2>
              <p className="section-sub">
                Escolha vendo: cada formato tem uma prévia animada do jeito que ele fica na
                tela. Pode marcar mais de um — eles se combinam. A cor que você escolher aqui
                já pinta as prévias.
              </p>

              <p className="form-label" style={{ marginBottom: 8 }}>
                Estilo de cor
              </p>
              <div className="palette-row" role="radiogroup" aria-label="Estilo de cor" style={{ marginBottom: 18 }}>
                {PALETTES.map((pal) => (
                  <button
                    key={pal.id}
                    type="button"
                    role="radio"
                    aria-checked={draft.identity.palette === pal.id}
                    className={`palette-swatch${draft.identity.palette === pal.id ? " selected" : ""}`}
                    onClick={() =>
                      setDraft((d) => ({ ...d, identity: { ...d.identity, palette: pal.id } }))
                    }
                  >
                    <span className="palette-dots" aria-hidden="true">
                      {[pal.bg, pal.ink, pal.accent].map((col, i) => (
                        <i key={i} style={{ background: col }} />
                      ))}
                    </span>
                    {pal.name}
                  </button>
                ))}
              </div>

              <div className="choice-grid">
                {FREE_STYLES.map((style) => {
                  const selected = draft.styles.includes(style.id);
                  return (
                    <button
                      key={style.id}
                      type="button"
                      aria-pressed={selected}
                      className={`choice-card style-card${selected ? " selected" : ""}`}
                      onClick={() => toggleStyle(style.id)}
                    >
                      <span className="choice-check" aria-hidden="true">
                        ✓
                      </span>
                      <StylePreview styleId={style.id} identity={draft.identity} />
                      <span className="choice-tag">{style.tag}</span>
                      <strong>{style.name}</strong>
                      <span className="desc">{style.description}</span>
                    </button>
                  );
                })}
              </div>

              <div className="card" style={{ marginTop: 18 }}>
                <span className="choice-tag" style={{ fontSize: 11, fontWeight: 850, letterSpacing: ".04em", textTransform: "uppercase" }}>
                  {REFERENCE_STYLE.tag}
                </span>
                <h3 className="card-title" style={{ marginTop: 6 }}>
                  {REFERENCE_STYLE.name}
                </h3>
                <p>{REFERENCE_STYLE.description}</p>
                <div className="field-grid">
                  <label className="wide">
                    Link da referência (Pinterest ou outra URL)
                    <input
                      type="url"
                      inputMode="url"
                      placeholder="https://…"
                      value={draft.referenceUrl}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, referenceUrl: e.target.value }))
                      }
                    />
                  </label>
                  <label className="wide">
                    Ou escolha o arquivo de vídeo de referência
                    <input
                      type="file"
                      accept="video/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        setDraft((d) => ({
                          ...d,
                          referenceFileName: file ? file.name : d.referenceFileName,
                        }));
                      }}
                    />
                    <span className="hint" style={{ margin: 0 }}>
                      {draft.referenceFileName
                        ? `Arquivo registrado: ${draft.referenceFileName}. `
                        : ""}
                      Nesta fase o arquivo não sobe pelo painel — só o nome fica no briefing, e o
                      vídeo em si vai pelo agente/Drive na fase do motor.
                    </span>
                  </label>
                  <label className="wide">
                    O que replicar dessa referência (opcional)
                    <input
                      value={draft.referenceNote}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, referenceNote: e.target.value }))
                      }
                      placeholder="Ex.: o ritmo dos cortes e a legenda gigante"
                    />
                  </label>
                </div>
              </div>

              <p className="hint">
                Método 01/02 não entram aqui: eles rodam automáticos ao aprovar um conteúdo.
                Neste editor, quem manda no estilo é você.
              </p>
            </section>
          )}

          {wizardStep === 3 && (
            <section aria-label="Passo 3: sua identidade">
              <h2 className="section-title">3 · Sua identidade</h2>
              <p className="section-sub">
                Sua cor, sua legenda, sua cara. Paleta pronta ou personalizada, formato de
                legenda e prévia ao vivo no celular — nada travado aqui.
              </p>
              <IdentityPicker
                identity={draft.identity}
                onChange={(identity) => setDraft((d) => ({ ...d, identity }))}
              />

              <div style={{ marginTop: 22 }}>
                <PreviewPhone
                  identity={draft.identity}
                  lockedMethod={lockedMethod}
                  title={draft.briefing.coverText || draft.briefing.title}
                  handle={draft.briefing.handle}
                  ctaKeyword={draft.briefing.ctaKeyword}
                  showCta={draft.briefing.ctaType === "palavra-comentario"}
                  captionsOn={draft.briefing.captionsOn}
                  audioBadge={
                    audioOf(draft.briefing).musicStyle === "sem-musica"
                      ? "♪ sem música"
                      : `♪ ${MUSIC_STYLES.find((m) => m.id === audioOf(draft.briefing).musicStyle)?.name}`
                  }
                />
                <p className="hint" style={{ textAlign: "center" }}>
                  Prévia ao vivo: muda com paleta, fonte, tamanho e cor da palavra-chave. A
                  faixa de baixo é a área da interface do app — legenda e CTA ficam fora dela.
                </p>
              </div>
            </section>
          )}

          {wizardStep === 4 && (
            <section aria-label="Passo 4: áudio e ritmo">
              <h2 className="section-title">4 · Áudio e ritmo</h2>
              <p className="section-sub">
                Música de fundo, efeitos sonoros, transições e ritmo de corte — tudo isso vai
                no briefing e o agente editor executa de verdade.
              </p>
              <AudioPicker
                audio={audioOf(draft.briefing)}
                onChange={(audio) => setBriefing({ ...audio })}
              />
              <div style={{ marginTop: 22 }}>
                <PreviewPhone
                  identity={draft.identity}
                  lockedMethod={lockedMethod}
                  title={draft.briefing.coverText || draft.briefing.title}
                  handle={draft.briefing.handle}
                  ctaKeyword={draft.briefing.ctaKeyword}
                  showCta={draft.briefing.ctaType === "palavra-comentario"}
                  captionsOn={draft.briefing.captionsOn}
                  audioBadge={
                    audioOf(draft.briefing).musicStyle === "sem-musica"
                      ? "♪ sem música · só SFX"
                      : `♪ ${MUSIC_STYLES.find((m) => m.id === audioOf(draft.briefing).musicStyle)?.name} · ${audioOf(draft.briefing).musicVolume}% sob a voz`
                  }
                />
              </div>
            </section>
          )}

          {wizardStep === 5 && (
            <section aria-label="Passo 5: briefing rápido">
              <h2 className="section-title">5 · Briefing rápido</h2>
              <p className="section-sub">
                Sem redigitar: puxe tudo de uma ideia do painel ou preencha na mão.
              </p>

              <div className="card">
                <label className="form-label">
                  Preencher a partir de uma ideia
                  <select
                    value={fillContentId}
                    onChange={(e) => {
                      setFillContentId(e.target.value);
                      const content = contents.find((c) => c.id === e.target.value);
                      if (content) fillFromContent(content);
                    }}
                  >
                    <option value="">Escolher uma ideia do painel…</option>
                    {contents.map((c) => (
                      <option key={c.id} value={c.id}>
                        {CATEGORIES[c.category].short} · {c.title}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="hint">
                  Preenche título, roteiro, legenda, capa e CTA. O estilo continua sendo o
                  que você escolheu — nada muda sozinho.
                </p>
              </div>

              <div className="field-grid">
                <label className="wide">
                  Título / tema (obrigatório)
                  <input
                    value={draft.briefing.title}
                    onChange={(e) => setBriefing({ title: e.target.value })}
                    placeholder="Ex.: A ferramenta gratuita que substitui assinatura de IA"
                  />
                </label>
                <label>
                  @ de assinatura
                  <input
                    value={draft.briefing.handle}
                    onChange={(e) => setBriefing({ handle: e.target.value })}
                    placeholder={MARCA.handle}
                  />
                </label>
                <label>
                  Texto da capa (automática a partir do gancho)
                  <input
                    value={draft.briefing.coverText}
                    onChange={(e) => setBriefing({ coverText: e.target.value })}
                    placeholder="Frase curta e forte da capa"
                  />
                </label>
              </div>

              <p className="form-label" style={{ margin: "18px 0 8px" }}>
                CTA do final
              </p>
              <div className="toggle-row">
                <button
                  type="button"
                  className={`toggle-btn${draft.briefing.ctaType === "sem-cta" ? " selected" : ""}`}
                  onClick={() => setBriefing({ ctaType: "sem-cta" })}
                >
                  Sem CTA (fecha no compartilhar)
                </button>
                <button
                  type="button"
                  className={`toggle-btn${draft.briefing.ctaType === "palavra-comentario" ? " selected" : ""}`}
                  onClick={() => setBriefing({ ctaType: "palavra-comentario" })}
                >
                  Palavra de comentário + DM
                </button>
              </div>
              {draft.briefing.ctaType === "palavra-comentario" && (
                <label className="form-label" style={{ marginTop: 12 }}>
                  Palavra-chave do comentário
                  <input
                    value={draft.briefing.ctaKeyword}
                    onChange={(e) => setBriefing({ ctaKeyword: e.target.value.toUpperCase() })}
                    placeholder="Ex.: CURSOR"
                  />
                </label>
              )}
              <p className="form-label" style={{ margin: "18px 0 8px" }}>
                Velocidade da fala
              </p>
              <div className="toggle-row">
                {(
                  [
                    ["1", "1x"],
                    ["1.10", "1,10x"],
                    ["1.20", "1,20x"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`toggle-btn${draft.briefing.speed === value ? " selected" : ""}`}
                    onClick={() => setBriefing({ speed: value })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="hint">Sua escolha, sem trava. No automático oficial a voz segue o método.</p>

              <p className="form-label" style={{ margin: "18px 0 8px" }}>
                Legenda na tela
              </p>
              <div className="toggle-row">
                <button
                  type="button"
                  className={`toggle-btn${draft.briefing.captionsOn ? " selected" : ""}`}
                  onClick={() => setBriefing({ captionsOn: true })}
                >
                  Ligada
                </button>
                <button
                  type="button"
                  className={`toggle-btn${!draft.briefing.captionsOn ? " selected" : ""}`}
                  onClick={() => setBriefing({ captionsOn: false })}
                >
                  Desligada
                </button>
              </div>

              <div className="field-grid" style={{ marginTop: 18 }}>
                <label className="wide">
                  Roteiro (o texto que a voz vai narrar)
                  <textarea
                    rows={7}
                    value={draft.briefing.script}
                    onChange={(e) => setBriefing({ script: e.target.value })}
                    placeholder="Cole o roteiro, ou descreva o que a pessoa fala no vídeo"
                  />
                </label>
                <label className="wide">
                  Legenda do post
                  <textarea
                    rows={5}
                    value={draft.briefing.postCaption}
                    onChange={(e) => setBriefing({ postCaption: e.target.value })}
                    placeholder="Legenda pronta que acompanha o pacote na aprovação final"
                  />
                </label>
                <label className="wide">
                  Voz da narração (ElevenLabs) — padrão: sua voz profissional
                  <input
                    value={draft.briefing.voice?.voiceName ?? OFFICIAL_VOICE.voiceName}
                    onChange={(e) =>
                      setBriefing({
                        voice: voiceConfigFrom({
                          voiceName: e.target.value,
                          voiceId: draft.briefing.voice?.voiceId,
                          modelId: draft.briefing.voice?.modelId,
                        }),
                      })
                    }
                    placeholder={MARCA.vozNome}
                  />
                </label>
                <label>
                  Voice ID (ElevenLabs)
                  <input
                    value={draft.briefing.voice?.voiceId ?? OFFICIAL_VOICE.voiceId}
                    onChange={(e) =>
                      setBriefing({
                        voice: voiceConfigFrom({
                          voiceName: draft.briefing.voice?.voiceName,
                          voiceId: e.target.value,
                          modelId: draft.briefing.voice?.modelId,
                        }),
                      })
                    }
                    placeholder={OFFICIAL_VOICE.voiceId}
                  />
                </label>
                <label>
                  Modelo de voz
                  <input
                    value={draft.briefing.voice?.modelId ?? OFFICIAL_VOICE.modelId}
                    onChange={(e) =>
                      setBriefing({
                        voice: voiceConfigFrom({
                          voiceName: draft.briefing.voice?.voiceName,
                          voiceId: draft.briefing.voice?.voiceId,
                          modelId: e.target.value,
                        }),
                      })
                    }
                    placeholder="eleven_v4"
                  />
                </label>
                <label className="wide">
                  Nota de voz
                  <input
                    value={draft.briefing.voiceNote}
                    onChange={(e) => setBriefing({ voiceNote: e.target.value })}
                    placeholder="Ex.: tom mais sério neste tema (a voz continua a oficial, velocidade natural)"
                  />
                </label>
                <label className="wide">
                  Nota de assets / B-roll
                  <textarea
                    rows={3}
                    value={draft.briefing.assetsNote}
                    onChange={(e) => setBriefing({ assetsNote: e.target.value })}
                    placeholder="Links do kit no Drive, prints, logos ou B-roll que o agente deve usar"
                  />
                </label>
              </div>

              <p className="form-label" style={{ margin: "18px 0 8px" }}>
                Variações A/B de gancho e capa
              </p>
              <div className="toggle-row">
                <button
                  type="button"
                  className={`toggle-btn${draft.briefing.variationsAB ? " selected" : ""}`}
                  onClick={() => setBriefing({ variationsAB: true })}
                >
                  Gerar variações A/B
                </button>
                <button
                  type="button"
                  className={`toggle-btn${!draft.briefing.variationsAB ? " selected" : ""}`}
                  onClick={() => setBriefing({ variationsAB: false })}
                >
                  Só a versão principal
                </button>
              </div>

              <p className="form-label" style={{ margin: "18px 0 8px" }}>
                Canais de saída
              </p>
              <div className="toggle-row">
                {CHANNELS.map((channel) => {
                  const selected = draft.briefing.channels.includes(channel.id);
                  return (
                    <button
                      key={channel.id}
                      type="button"
                      aria-pressed={selected}
                      className={`channel-pill${selected ? "" : " off"}`}
                      onClick={() => toggleChannel(channel.id)}
                      style={{ minHeight: 44, cursor: "pointer" }}
                    >
                      <span
                        className="dot"
                        aria-hidden="true"
                        style={{ background: selected ? channel.color : undefined }}
                      />
                      {channel.name} · {channel.format}
                    </button>
                  );
                })}
              </div>
              <p className="hint">
                O mesmo pacote 9:16 sai para os canais marcados; a postagem multicanal acontece
                depois da aprovação final na Esteira.
              </p>
            </section>
          )}

          {wizardStep === 6 && (
            <section aria-label="Passo 6: revisar">
              <h2 className="section-title">6 · Revisar</h2>
              <p className="section-sub">Confira as suas escolhas antes de criar. Um botão e o agente começa.</p>

              <div className="card">
                <p>
                  <strong>Título:</strong> {draft.briefing.title || "(sem título)"}
                </p>
                <p>
                  <strong>Estilos:</strong>{" "}
                  {draft.styles.length > 0
                    ? draft.styles.map(styleName).join(" + ")
                    : "nenhum"}
                  {(draft.referenceUrl || draft.referenceFileName) &&
                    !draft.styles.includes("referencia") &&
                    " + referência para replicar"}
                </p>
                {(draft.referenceUrl || draft.referenceFileName) && (
                  <p>
                    <strong>Referência:</strong>{" "}
                    {draft.referenceUrl || draft.referenceFileName}
                    {draft.referenceFileName && !draft.referenceUrl
                      ? " (só o nome registrado; o arquivo vai pelo agente/Drive)"
                      : ""}
                  </p>
                )}
                <p>
                  <strong>Entrada:</strong>{" "}
                  {draft.sourceType === "video-bruto"
                    ? `vídeo bruto${draft.sourceFileName ? ` (${draft.sourceFileName})` : ""}`
                    : draft.sourceType === "referencia"
                      ? "replicar referência"
                      : "roteiro ou ideia"}
                  {draft.briefing.basedOnMethod
                    ? ` · cópia editável do ${styleName(draft.briefing.basedOnMethod)}`
                    : ""}
                  {draft.briefing.personalStyleName
                    ? ` · estilo “${draft.briefing.personalStyleName}”`
                    : ""}
                </p>
                <p>
                  <strong>Identidade:</strong>{" "}
                  {`${PALETTES.find((x) => x.id === draft.identity.palette)?.name ?? draft.identity.palette} · ${
                    CAPTION_FORMATS.find((x) => x.id === draft.identity.captionFormat)?.name
                  } · fonte ${fontStyleOf(draft.identity.fontStyle).name} · legenda ${
                    CAPTION_SIZES.find((x) => x.id === (draft.identity.captionSize ?? "grande"))?.name
                  }`}
                </p>
                <p>
                  <strong>Música:</strong>{" "}
                  {MUSIC_STYLES.find((m) => m.id === audioOf(draft.briefing).musicStyle)?.name}
                  {audioOf(draft.briefing).musicStyle !== "sem-musica"
                    ? ` (${audioOf(draft.briefing).musicIntensity}, ${audioOf(draft.briefing).musicVolume}% sob a voz)`
                    : ""}{" "}
                  · <strong>SFX:</strong>{" "}
                  {audioOf(draft.briefing).sfxPresets.length > 0
                    ? `${audioOf(draft.briefing).sfxPresets.map((id) => SFX_PRESETS.find((x) => x.id === id)?.name ?? id).join(", ")} (${audioOf(draft.briefing).sfxDensity})`
                    : "nenhum"}{" "}
                  · <strong>Transição:</strong>{" "}
                  {TRANSITIONS.find((t) => t.id === audioOf(draft.briefing).transitionStyle)?.name}{" "}
                  · <strong>Ritmo:</strong>{" "}
                  {RHYTHMS.find((r) => r.id === audioOf(draft.briefing).rhythm)?.name}
                </p>
                {draft.sourceType === "roteiro-ideia" && draft.ideaMode === "nova" && (
                  <p style={{ whiteSpace: "pre-wrap" }}>
                    <strong>Ideia nova:</strong> {draft.briefing.ideaText || "—"}
                    {draft.briefing.objective ? `
Objetivo: ${draft.briefing.objective}` : ""}
                  </p>
                )}
                <p>
                  <strong>Voz:</strong>{" "}
                  {draft.briefing.voice?.voiceName ?? OFFICIAL_VOICE.voiceName} (ElevenLabs,{" "}
                  {draft.briefing.voice?.modelId ?? OFFICIAL_VOICE.modelId}) ·{" "}
                  <strong>Velocidade da fala:</strong> {draft.briefing.speed.replace(".", ",")}x
                  {draft.briefing.voiceNote ? ` · nota de voz: ${draft.briefing.voiceNote}` : ""}
                </p>
                <p>
                  <strong>Assinatura:</strong> {draft.briefing.handle || "—"} ·{" "}
                  <strong>CTA:</strong>{" "}
                  {draft.briefing.ctaType === "palavra-comentario"
                    ? `comenta ${draft.briefing.ctaKeyword.trim().toUpperCase() || "(palavra não definida)"} + DM`
                    : "sem CTA, fecha no compartilhar"}{" "}
                  · <strong>Legenda:</strong> {draft.briefing.captionsOn ? "ligada" : "desligada"}
                </p>
                <p>
                  <strong>Capa:</strong> {draft.briefing.coverText || "automática a partir do gancho"}
                  {draft.briefing.variationsAB ? " · com variações A/B de gancho/capa" : ""}
                </p>
                <p>
                  <strong>Canais:</strong>{" "}
                  {draft.briefing.channels.length > 0
                    ? CHANNELS.filter((c) => draft.briefing.channels.includes(c.id))
                        .map((c) => c.name)
                        .join(", ")
                    : "nenhum canal marcado"}
                </p>
                <p>
                  <strong>Roteiro:</strong>{" "}
                  {draft.briefing.script.trim()
                    ? `${draft.briefing.script.trim().split(/\s+/).length} palavras`
                    : "não preenchido — o agente vai precisar dele para narrar"}
                  {" · "}
                  <strong>Legenda do post:</strong>{" "}
                  {draft.briefing.postCaption.trim() ? "preenchida" : "não preenchida"}
                </p>
                {draft.briefing.category != null && (
                  <p>
                    <strong>Origem:</strong> {CATEGORIES[draft.briefing.category].short}
                    {" · editado no seu estilo, fora do automático oficial"}
                  </p>
                )}
              </div>

              <div className="card">
                <h3 className="card-title">Salvar como meu estilo</h3>
                <p>
                  Guarde formato, cor, legenda, CTA e velocidade com um nome. No próximo vídeo,
                  um clique em Meus estilos reaplica tudo.
                </p>
                <div className="field-grid">
                  <label className="wide">
                    Nome do estilo
                    <input
                      value={styleNameInput}
                      onChange={(e) => setStyleNameInput(e.target.value)}
                      placeholder="Ex.: Meu estilo tech"
                    />
                  </label>
                </div>
                <div className="row-actions" style={{ marginTop: 12 }}>
                  <button type="button" className="btn" onClick={saveCurrentStyle}>
                    Salvar estilo agora
                  </button>
                  <button
                    type="button"
                    aria-pressed={saveStyleOnCreate}
                    className={`toggle-btn${saveStyleOnCreate ? " selected" : ""}`}
                    onClick={() => setSaveStyleOnCreate((v) => !v)}
                  >
                    {saveStyleOnCreate ? "Salvar ao criar: ligado" : "Salvar ao criar"}
                  </button>
                </div>
                <p className="hint">
                  Salvo neste navegador (e sincronizado no estado do painel quando der). Sem
                  armazenamento durável ligado, não é promessa de nuvem.
                </p>
              </div>

              <div className="card">
                <h3 className="card-title">Checklist de qualidade que será conferido</h3>
                <div>
                  {DEFAULT_QUALITY_CHECKS.map((q) => (
                    <div key={q.label} className="check-row">
                      <span className="check-ico" aria-hidden="true">
                        ·
                      </span>
                      <span>{q.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="function-note">
                <p>
                  <strong>Um botão e o agente começa:</strong> o projeto entra na fila como
                  “aguardando agente”, com as suas escolhas e o briefing exportável em JSON. O
                  render de verdade roda no motor do agente — aqui nada é simulado. Depois você
                  acompanha as 7 etapas, baixa o vídeo final e pede ajuste de trecho se quiser.
                </p>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ width: "100%", minHeight: 58, fontSize: 16 }}
                onClick={submitWizard}
              >
                {editingProjectId ? "Salvar ajustes e voltar ao andamento" : "Criar e começar edição"}
              </button>
            </section>
          )}

          <div className="wizard-nav">
            {wizardStep > 1 && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setWizardError("");
                  setWizardStep((s) => Math.max(1, s - 1));
                }}
              >
                ← Voltar
              </button>
            )}
            <span className="spacer" />
            {wizardStep < 6 && (
              <button type="button" className="btn btn-primary" onClick={goNext}>
                Continuar →
              </button>
            )}
          </div>
        </div>
      ) : tab === "biblioteca" ? (
        <div>
          <div className="function-note">
            <p>
              <strong>A fila de edição.</strong> Conteúdo aprovado entra aqui sozinho pelo
              Método 01/02 do tipo; vídeo do editor livre entra com as escolhas da pessoa. O
              briefing é exportável em JSON para o agente executar.
            </p>
          </div>

          <div className="row-actions" style={{ marginBottom: 16 }}>
            <button type="button" className="btn btn-primary" onClick={startManual}>
              Novo vídeo no meu estilo
            </button>
            {statusCounts.map(({ status, count }) => (
              <span key={status} className={statusPillClass(status)}>
                <span className="dot" aria-hidden="true" />
                {PROJECT_STATUS_LABEL[status]}: {count}
              </span>
            ))}
          </div>

          {projects.length === 0 ? (
            <div className="empty-state">
              <strong>Nenhum projeto de edição ainda</strong>
              <p>
                Aprovou um conteúdo, o projeto nasce aqui automático pelo método do tipo
                (Cat 1 → Método 02 · Notícias; Cat 2 e 3 → Método 01 · Ferramentas). Ou crie
                um vídeo no seu estilo no editor livre.
              </p>
              <div className="row-actions" style={{ justifyContent: "center", marginTop: 16 }}>
                <button type="button" className="btn btn-primary" onClick={startManual}>
                  Editar no meu estilo
                </button>
              </div>
            </div>
          ) : (
            <div className="library-grid">
              {projects.map((project) => {
                const origin = contents.find((c) => c.id === project.briefing.contentId);
                return (
                  <article key={project.id} className="card project-card">
                    <span className={statusPillClass(project.status)}>
                      <span className="dot" aria-hidden="true" />
                      {PROJECT_STATUS_LABEL[project.status]}
                    </span>{" "}
                    {(project.review || project.status === "em-revisao") && (
                      <ReviewBadge review={project.review} gate={origin?.reviewGate} />
                    )}
                    <h3 className="card-title" style={{ marginTop: 10 }}>
                      {project.briefing.title || "Projeto sem título"}
                    </h3>
                    <p className="hint" style={{ margin: "4px 0 8px" }}>
                      {fmtDate(project.createdAt)}
                      {project.output.version > 0 ? ` · versão ${project.output.version}` : ""}
                    </p>
                    <p style={{ marginBottom: 6 }}>
                      {project.styles.length > 0
                        ? project.styles.map(styleName).join(" + ")
                        : "Sem estilo escolhido"}
                    </p>
                    <p className="section-sub" style={{ marginBottom: 0 }}>
                      {project.styles.some(isOfficialStyle)
                        ? "Automático oficial · Método 01/02 ao aprovar"
                        : `Editor livre${project.briefing.personalStyleName ? ` · estilo “${project.briefing.personalStyleName}”` : ""}`}
                      {origin
                        ? ` · ideia “${origin.title}” (${CATEGORIES[origin.category].short})`
                        : ""}
                    </p>
                    {confirmDeleteId === project.id ? (
                      <div className="row-actions">
                        <span>Excluir este projeto?</span>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => deleteProject(project.id)}
                        >
                          Sim, excluir
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancelar
                        </button>
                      </div>
                    ) : (
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => setOpenProjectId(project.id)}
                        >
                          Abrir andamento
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            downloadTextFile(
                              `briefing-edicao-${project.id}.json`,
                              projectBriefingJson(project),
                            )
                          }
                        >
                          Exportar JSON
                        </button>
                        <button
                          type="button"
                          className="btn-danger-ghost"
                          onClick={() => setConfirmDeleteId(project.id)}
                        >
                          Excluir
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          <h2 className="section-title spaced">Métodos oficiais — automáticos ao aprovar</h2>
          <p className="section-sub">
            Aprovou o conteúdo, edita sozinho: Cat 1 → Método 02 · Notícias; Cat 2 e 3 →
            Método 01 · Ferramentas. Identidade, legenda e voz são as de cada método. Para
            personalizar, use um deles só como ponto de partida no editor livre.
          </p>
          <div className="library-grid">
            <MethodCard id="metodo-ferramentas" onUseAsBase={startFromMethod} />
            <MethodCard id="metodo-noticias" onUseAsBase={startFromMethod} />
          </div>

          <h2 className="section-title spaced">Meus estilos</h2>
          <p className="section-sub">
            Os estilos que você criou no editor livre. Um clique reaplica formato, cor,
            legenda, CTA e velocidade no próximo vídeo.
          </p>
          {styleMsg && <p className="note" role="status">{styleMsg}</p>}
          {personalStyles.length === 0 ? (
            <div className="empty-state">
              <strong>Nenhum estilo salvo ainda</strong>
              <p>
                Monte um vídeo no editor livre e salve as escolhas com um nome na revisão.
                Ele aparece aqui para reaplicar quando quiser.
              </p>
              <div className="row-actions" style={{ justifyContent: "center", marginTop: 16 }}>
                <button type="button" className="btn btn-primary" onClick={startManual}>
                  Criar meu primeiro estilo
                </button>
              </div>
            </div>
          ) : (
            <div className="library-grid">
              {personalStyles.map((style) => {
                const colors = paletteColors(style.identity);
                return (
                  <article key={style.id} className="card project-card">
                    <span className="palette-dots" aria-hidden="true">
                      <i style={{ background: colors.bg }} />
                      <i style={{ background: colors.ink }} />
                      <i style={{ background: colors.accent }} />
                    </span>
                    <h3 className="card-title" style={{ marginTop: 10 }}>{style.name}</h3>
                    <p style={{ marginBottom: 6 }}>
                      {style.styles.map(styleName).join(" + ") || "Sem formato"}
                    </p>
                    <p className="section-sub" style={{ marginBottom: 0 }}>
                      {PALETTES.find((x) => x.id === style.identity.palette)?.name} ·{" "}
                      {CAPTION_FORMATS.find((x) => x.id === style.identity.captionFormat)?.name} ·{" "}
                      {style.speed.replace(".", ",")}x
                      {style.basedOnMethod ? ` · cópia do ${styleName(style.basedOnMethod)}` : ""}
                    </p>
                    <div className="row-actions">
                      <button type="button" className="btn btn-primary" onClick={() => applyPersonalStyle(style)}>
                        Usar neste vídeo
                      </button>
                      <button type="button" className="btn-danger-ghost" onClick={() => deletePersonalStyle(style.id)}>
                        Excluir
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          <h2 className="section-title spaced">Banco de B-roll e assets</h2>
          <p className="section-sub">
            Os assets gerados no Magnific e os reaproveitáveis entram aqui na fase da integração.
            Por ora, o banco lista as capas e vídeos dos projetos já entregues.
          </p>
          {deliveredAssets.length === 0 ? (
            <div className="asset-grid">
              <div className="asset-tile">
                Imagens e vídeos do Magnific aparecem aqui quando a integração ligar
              </div>
              <div className="asset-tile">
                Capas e vídeos entregues viram assets reaproveitáveis
              </div>
              <div className="asset-tile">
                Nenhum asset ainda — entregue o primeiro vídeo para começar o banco
              </div>
            </div>
          ) : (
            <div className="asset-grid">
              {deliveredAssets.map((asset, i) => (
                <button
                  key={`${asset.project.id}-${asset.kind}-${i}`}
                  type="button"
                  className="asset-tile"
                  onClick={() => setOpenProjectId(asset.project.id)}
                  style={{ cursor: "pointer", font: "inherit" }}
                  aria-label={`Abrir projeto ${asset.project.briefing.title}`}
                >
                  {asset.kind === "Capa" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={asset.url}
                      alt=""
                      style={{
                        width: "100%",
                        height: "78%",
                        objectFit: "cover",
                        borderRadius: 10,
                      }}
                    />
                  ) : (
                    <video
                      muted
                      playsInline
                      preload="metadata"
                      src={asset.url}
                      style={{
                        width: "100%",
                        height: "78%",
                        objectFit: "cover",
                        borderRadius: 10,
                      }}
                    />
                  )}
                  <span>
                    {asset.kind} · {asset.project.briefing.title}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div>
          <div className="function-note">
            <p>
              <strong>O ponto de partida do editor livre.</strong> Identidade, assinatura,
              velocidade e canais que já vêm preenchidos quando você abre um vídeo no seu
              estilo. A edição automática oficial não depende daqui: aprovou, roda Método
              01/02 do tipo.
            </p>
          </div>

          {settingsMsg && (
            <p className="note" role="status">
              {settingsMsg}
            </p>
          )}

          <section className="card" aria-label="Identidade padrão">
            <h2 className="section-title">Identidade padrão</h2>
            <p className="section-sub">
              Sua cor e sua legenda padrão no editor livre. Método 01/02 automáticos têm
              identidade própria e não mudam aqui.
            </p>
            <IdentityPicker
              identity={settingsDraft.identity}
              onChange={(identity) => setSettingsDraft((s) => ({ ...s, identity }))}
            />
            <div style={{ marginTop: 22 }}>
              <PreviewPhone
                identity={settingsDraft.identity}
                lockedMethod={null}
                title="Assim fica a identidade padrão"
                handle={settingsDraft.handle}
                ctaKeyword=""
                showCta={settingsDraft.ctaType === "palavra-comentario"}
                captionsOn={settingsDraft.captionsOn}
              />
            </div>
          </section>

          <section className="card" aria-label="Padrões do briefing">
            <h2 className="section-title">Padrões do briefing</h2>
            <div className="field-grid">
              <label>
                @ de assinatura padrão
                <input
                  value={settingsDraft.handle}
                  onChange={(e) => setSettingsDraft((s) => ({ ...s, handle: e.target.value }))}
                  placeholder={MARCA.handle}
                />
              </label>
              <label>
                Nota de voz padrão
                <input
                  value={settingsDraft.voiceNote}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, voiceNote: e.target.value }))
                  }
                  placeholder="Ex.: minha voz, energia alta"
                />
              </label>
            </div>

            <p className="form-label" style={{ margin: "18px 0 8px" }}>
              CTA padrão (editor livre)
            </p>
            <div className="toggle-row">
              <button
                type="button"
                className={`toggle-btn${settingsDraft.ctaType === "sem-cta" ? " selected" : ""}`}
                onClick={() => setSettingsDraft((s) => ({ ...s, ctaType: "sem-cta" }))}
              >
                Sem CTA
              </button>
              <button
                type="button"
                className={`toggle-btn${settingsDraft.ctaType === "palavra-comentario" ? " selected" : ""}`}
                onClick={() =>
                  setSettingsDraft((s) => ({ ...s, ctaType: "palavra-comentario" }))
                }
              >
                Palavra de comentário + DM
              </button>
            </div>
            <p className="hint">
              Só o padrão do editor livre. No automático oficial, Cat 1 fecha no
              compartilhar e Cat 2/3 usam a palavra-chave do kit.
            </p>

            <p className="form-label" style={{ margin: "18px 0 8px" }}>
              Velocidade padrão (editor livre)
            </p>
            <div className="toggle-row">
              {(
                [
                  ["1", "1x"],
                  ["1.10", "1,10x"],
                  ["1.20", "1,20x"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`toggle-btn${settingsDraft.speed === value ? " selected" : ""}`}
                  onClick={() => setSettingsDraft((s) => ({ ...s, speed: value }))}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="hint">
              Livre aqui: 1x, 1,10x ou 1,20x. No automático oficial a voz segue o método.
            </p>

            <p className="form-label" style={{ margin: "18px 0 8px" }}>
              Legenda na tela por padrão
            </p>
            <div className="toggle-row">
              <button
                type="button"
                className={`toggle-btn${settingsDraft.captionsOn ? " selected" : ""}`}
                onClick={() => setSettingsDraft((s) => ({ ...s, captionsOn: true }))}
              >
                Ligada
              </button>
              <button
                type="button"
                className={`toggle-btn${!settingsDraft.captionsOn ? " selected" : ""}`}
                onClick={() => setSettingsDraft((s) => ({ ...s, captionsOn: false }))}
              >
                Desligada
              </button>
            </div>

            <p className="form-label" style={{ margin: "18px 0 8px" }}>
              Canais padrão de saída
            </p>
            <div className="toggle-row">
              {CHANNELS.map((channel) => {
                const selected = settingsDraft.defaultChannels.includes(channel.id);
                return (
                  <button
                    key={channel.id}
                    type="button"
                    aria-pressed={selected}
                    className={`channel-pill${selected ? "" : " off"}`}
                    style={{ minHeight: 44, cursor: "pointer" }}
                    onClick={() =>
                      setSettingsDraft((s) => ({
                        ...s,
                        defaultChannels: selected
                          ? s.defaultChannels.filter((c) => c !== channel.id)
                          : [...s.defaultChannels, channel.id],
                      }))
                    }
                  >
                    <span
                      className="dot"
                      aria-hidden="true"
                      style={{ background: selected ? channel.color : undefined }}
                    />
                    {channel.name} · {channel.format}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="card" aria-label="Voz">
            <h2 className="section-title">Voz · ElevenLabs</h2>
            <p className="section-sub">
              Sua voz profissional é o padrão da plataforma:{" "}
              <strong>{OFFICIAL_VOICE.voiceName}</strong> ({OFFICIAL_VOICE.voiceId}), modelo{" "}
              {OFFICIAL_VOICE.modelId}, velocidade natural — nunca acelerar. No automático
              oficial (Método 01/02) é sempre ela. Aqui você só troca a voz padrão do editor
              livre, se um dia quiser outra.
            </p>
            <div className="field-grid">
              <label>
                Nome da voz padrão (editor livre)
                <input
                  value={settingsDraft.voiceName}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, voiceName: e.target.value }))
                  }
                  placeholder={OFFICIAL_VOICE.voiceName}
                />
              </label>
              <label>
                Voice ID padrão (ElevenLabs)
                <input
                  value={settingsDraft.voiceId}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, voiceId: e.target.value }))
                  }
                  placeholder={OFFICIAL_VOICE.voiceId}
                />
              </label>
              <label>
                Modelo padrão
                <input
                  value={settingsDraft.voiceModelId}
                  onChange={(e) =>
                    setSettingsDraft((s) => ({ ...s, voiceModelId: e.target.value }))
                  }
                  placeholder="eleven_v4"
                />
              </label>
            </div>
            <p className="hint">
              A narração sai com o tempo de cada palavra (legenda sincronizada) e o agente
              aplica o pós de grave e o loudnorm do método no render. A chave da ElevenLabs
              mora no servidor — o estado da conexão fica em MCP/Integração.
            </p>
            <div className="row-actions" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  setSettingsDraft((s) => ({
                    ...s,
                    voiceName: OFFICIAL_VOICE.voiceName,
                    voiceId: OFFICIAL_VOICE.voiceId,
                    voiceModelId: OFFICIAL_VOICE.modelId,
                  }))
                }
              >
                Voltar para a voz oficial
              </button>
            </div>
          </section>

          <section className="card" aria-label="Mapeamento tipo para método">
            <h2 className="section-title">Automático oficial: tipo → método</h2>
            <p className="section-sub">
              Aprovou o conteúdo, a edição roda sozinha neste mapa. Isso é separado do editor
              livre, onde você escolhe tudo no seu estilo.
            </p>
            <div>
              <div className="check-row">
                <span className="check-ico" aria-hidden="true">
                  1
                </span>
                <span>
                  <strong>Cat 1 · Tecnologia → Método 02 · Notícias.</strong> Telejornal com
                  Magnific, sem CTA, fecha no compartilhar. Passa pelo gate de orçamento antes
                  de gerar.
                </span>
              </div>
              <div className="check-row">
                <span className="check-ico" aria-hidden="true">
                  2
                </span>
                <span>
                  <strong>Cat 2 · Repositórios e ferramentas → Método 01 · Ferramentas.</strong>{" "}
                  Motion 3D faceless, nome revelado depois da virada, CTA de palavra-chave + DM.
                </span>
              </div>
              <div className="check-row">
                <span className="check-ico" aria-hidden="true">
                  3
                </span>
                <span>
                  <strong>
                    Cat 3 · Prompts e tutoriais → Método 01 adaptado + Legenda + elementos.
                  </strong>{" "}
                  Mesmo palco e voz do Método 01, adaptado ao passo a passo, com CTA de
                  palavra-chave + DM.
                </span>
              </div>
            </div>
          </section>

          <section className="card" aria-label="Meus estilos salvos">
            <h2 className="section-title">Meus estilos</h2>
            <p className="section-sub">
              Estilos criados por você no editor livre, salvos neste navegador. Use em 1
              clique no próximo vídeo ou exclua os que não quiser mais.
            </p>
            {styleMsg && <p className="note" role="status">{styleMsg}</p>}
            {personalStyles.length === 0 ? (
              <p>Nenhum estilo salvo ainda — crie um no editor livre e salve na revisão.</p>
            ) : (
              <div style={{ display: "grid", gap: 10 }}>
                {personalStyles.map((style) => (
                  <div key={style.id} className="row-actions" style={{ justifyContent: "space-between" }}>
                    <span>
                      <strong>{style.name}</strong>{" "}
                      <span className="hint">
                        {style.styles.map(styleName).join(" + ")} · {style.speed.replace(".", ",")}x
                      </span>
                    </span>
                    <span className="row-actions" style={{ margin: 0 }}>
                      <button type="button" className="btn btn-primary" onClick={() => applyPersonalStyle(style)}>
                        Usar
                      </button>
                      <button type="button" className="btn-danger-ghost" onClick={() => deletePersonalStyle(style.id)}>
                        Excluir
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: "100%", minHeight: 56, fontSize: 16 }}
            onClick={saveConfig}
          >
            Salvar configurações
          </button>
          <p className="hint" style={{ textAlign: "center" }}>
            Salvo neste navegador (localStorage), junto com os projetos da Biblioteca.
          </p>
        </div>
      )}
    </div>
  );
}
