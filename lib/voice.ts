import { MARCA } from "@/lib/marca";
/**
 * Voz oficial do dono (ElevenLabs) — compartilhado entre client e servidor.
 * Fonte: VOZ-dono.md dos Métodos 01/02 (aprovado dez/2026).
 *
 * Regra aprovada: modelo eleven_v4 nas configurações padrão da voz e
 * velocidade NATURAL — nunca acelerar. O scripts/tts.py antigo dos métodos
 * ainda carregava speed 1.08 (+4%) e voice_settings próprios; isso foi
 * supersedido pela regra posterior e NÃO é replicado aqui: a integração
 * não envia speed nem voice_settings, só text + model_id.
 */

export interface VoiceConfig {
  provider: "elevenlabs";
  voiceName: string;
  voiceId: string;
  modelId: string;
  /** regra de velocidade que o agente deve respeitar no render */
  speedRule: string;
  postProcess: {
    /** filtro ffmpeg de grave, aplicado só na voz antes de mixar */
    bassFilter: string;
    /** loudnorm do volume final do vídeo */
    loudnorm: string;
  };
}

export const OFFICIAL_VOICE: VoiceConfig = {
  provider: "elevenlabs",
  voiceName: MARCA.vozNome,
  voiceId: MARCA.vozId,
  modelId: "eleven_v4",
  speedRule: "Velocidade natural — nunca acelerar (sem +4%, sem speed 1.08, sem comprimir trechos). O vídeo acompanha a fala.",
  postProcess: {
    bassFilter:
      "bass=g=4:f=110:w=0.6,equalizer=f=220:t=q:w=1:g=2,equalizer=f=3500:t=q:w=1.5:g=-1,alimiter=limit=0.95",
    loudnorm: "loudnorm=I=-15:TP=-1.5:LRA=11",
  },
};

/** Voz a partir dos campos editáveis (editor livre/Configurações), com fallback oficial. */
export function voiceConfigFrom(input?: {
  voiceName?: string | null;
  voiceId?: string | null;
  modelId?: string | null;
} | null): VoiceConfig {
  return {
    ...OFFICIAL_VOICE,
    voiceName: input?.voiceName?.trim() || OFFICIAL_VOICE.voiceName,
    voiceId: input?.voiceId?.trim() || OFFICIAL_VOICE.voiceId,
    modelId: input?.modelId?.trim() || OFFICIAL_VOICE.modelId,
    postProcess: { ...OFFICIAL_VOICE.postProcess },
  };
}

export function isOfficialVoice(v?: VoiceConfig | null): boolean {
  return !v || v.voiceId === OFFICIAL_VOICE.voiceId;
}
