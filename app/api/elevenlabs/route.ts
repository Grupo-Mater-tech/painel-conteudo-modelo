import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import {
  ELEVENLABS_INSTRUCOES,
  ElevenLabsError,
  NARRATION_MAX_CHARS,
  SFX_MAX_CHARS,
  SFX_PRESETS,
  elevenLabsStatusInfo,
  generateNarration,
  generateSfx,
  getSubscription,
  listVoices,
  readElevenLabsJobs,
  recordElevenLabsJob,
} from "@/lib/server/elevenlabs";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * ElevenLabs — voz profissional do dono (oficial).
 *
 * GET /api/elevenlabs
 *   Estado da integração + últimos jobs registrados (metadados).
 * GET /api/elevenlabs?action=voices
 *   Lista as vozes da conta e confirma se a oficial oficial existe nela.
 * GET /api/elevenlabs?action=subscription
 *   Assinatura/uso: tier, caracteres usados/limite/restantes e reset.
 * GET /api/elevenlabs?action=probe
 *   voices + subscription numa chamada (health real da chave).
 *   Sem ELEVENLABS_API_KEY → 409 nao-conectado (nada é fingido).
 *
 * POST /api/elevenlabs { action:"narration", text, voiceId?, voiceName?,
 *   modelId?, contentId?, projectId? }
 *   Gera a narração (padrão oficial, eleven_v4, velocidade natural) e devolve
 *   { audioBase64, words:[{word,start,end}], durationSeconds, characters }.
 *   Teto de NARRATION_MAX_CHARS por chamada; uso registrado em
 *   elevenlabs-jobs (só metadados).
 * POST /api/elevenlabs { action:"sfx", preset?|description?,
 *   durationSeconds?, promptInfluence?, contentId?, projectId? }
 *   Gera SFX (presets dos métodos: whoosh, impact, pop, ding, stamp,
 *   riser, type, reveal) e devolve { audioBase64, ... }.
 *
 * Escrita protegida por PANEL_ADMIN_TOKEN quando setado, igual às outras
 * rotas. A chave ELEVENLABS_API_KEY nunca aparece em resposta.
 */

function naoConectado(extra: Record<string, unknown> = {}) {
  const info = elevenLabsStatusInfo();
  return NextResponse.json(
    {
      configured: false,
      state: "nao-conectado",
      note: info.note,
      envNeeded: info.envNeeded,
      missing: info.missing,
      voice: info.voice,
      instrucoes: ELEVENLABS_INSTRUCOES,
      ...extra,
    },
    { status: 409 },
  );
}

function upstreamError(e: unknown, extra: Record<string, unknown> = {}) {
  if (e instanceof ElevenLabsError) {
    const status = [400, 401, 403, 404, 409, 422, 429].includes(e.status)
      ? e.status
      : 502;
    return NextResponse.json(
      { configured: true, state: "erro", error: e.message, raw: e.raw, ...extra },
      { status },
    );
  }
  return NextResponse.json(
    {
      configured: true,
      state: "erro",
      error: "Erro inesperado ao falar com a ElevenLabs.",
      ...extra,
    },
    { status: 500 },
  );
}

export async function GET(request: NextRequest) {
  const action = new URL(request.url).searchParams.get("action");
  const info = elevenLabsStatusInfo();

  if (!action || action === "status") {
    const jobs = await readElevenLabsJobs();
    return NextResponse.json({
      ...info,
      sfxPresets: Object.keys(SFX_PRESETS),
      jobs: jobs.slice(0, 20),
      instrucoes: info.configured ? undefined : ELEVENLABS_INSTRUCOES,
    });
  }

  if (action !== "voices" && action !== "subscription" && action !== "probe") {
    return NextResponse.json(
      { error: 'action deve ser "status", "voices", "subscription" ou "probe".' },
      { status: 400 },
    );
  }
  if (!info.configured) return naoConectado({ action });

  try {
    if (action === "voices") {
      const result = await listVoices();
      return NextResponse.json({
        configured: true,
        state: "configurado",
        officialFound: result.officialFound,
        official: result.official,
        total: result.voices.length,
        voices: result.voices,
        note: result.officialFound
          ? "Voz oficial oficial encontrada na conta — a plataforma puxa ela por padrão."
          : "ATENÇÃO: a voz oficial não apareceu na lista de vozes desta conta. Confira se a chave é da conta dona do clone profissional.",
      });
    }
    if (action === "subscription") {
      const subscription = await getSubscription();
      return NextResponse.json({ configured: true, state: "configurado", subscription });
    }
    // probe: health real da chave (vozes + assinatura), falhas isoladas.
    const [voices, subscription] = await Promise.all([
      listVoices().then(
        (r) => ({ ok: true, officialFound: r.officialFound, total: r.voices.length }),
        (e: unknown) => ({
          ok: false,
          error: e instanceof Error ? e.message : "falha ao listar vozes",
        }),
      ),
      getSubscription().then(
        (s) => ({ ok: true, subscription: s }),
        (e: unknown) => ({
          ok: false,
          error: e instanceof Error ? e.message : "falha ao ler assinatura",
        }),
      ),
    ]);
    return NextResponse.json({
      configured: true,
      state: voices.ok || subscription.ok ? "configurado" : "erro",
      voice: info.voice,
      voices,
      subscription,
    });
  } catch (e) {
    return upstreamError(e, { action });
  }
}

export async function POST(request: NextRequest) {
  const denied = requireWriteAuth(request);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const action =
    body.action === "narration" || body.action === "sfx"
      ? body.action
      : body.kind === "narration" || body.kind === "sfx"
        ? body.kind
        : null;
  if (!action) {
    return NextResponse.json(
      { error: 'action deve ser "narration" ou "sfx".' },
      { status: 400 },
    );
  }

  const contentId = typeof body.contentId === "string" && body.contentId ? body.contentId : null;
  const projectId = typeof body.projectId === "string" && body.projectId ? body.projectId : null;
  const info = elevenLabsStatusInfo();

  if (action === "narration") {
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text) {
      return NextResponse.json(
        { error: "text (roteiro a narrar) é obrigatório." },
        { status: 400 },
      );
    }
    if (text.length > NARRATION_MAX_CHARS) {
      return NextResponse.json(
        {
          error: `Texto com ${text.length} caracteres passa do teto de ${NARRATION_MAX_CHARS} por chamada (proteção da cota). Divida o roteiro em partes.`,
          characters: text.length,
          maxChars: NARRATION_MAX_CHARS,
        },
        { status: 400 },
      );
    }
    if (!info.configured) return naoConectado({ action, contentId, projectId, characters: text.length });

    try {
      const result = await generateNarration({
        text,
        voiceId: typeof body.voiceId === "string" ? body.voiceId : null,
        voiceName: typeof body.voiceName === "string" ? body.voiceName : null,
        modelId: typeof body.modelId === "string" ? body.modelId : null,
      });
      const persisted = await recordElevenLabsJob({
        kind: "narration",
        contentId,
        projectId,
        voiceId: result.voice.voiceId,
        voiceName: result.voice.voiceName,
        modelId: result.voice.modelId,
        characters: result.characters,
        words: result.words.length,
        durationSeconds: result.durationSeconds,
        textPreview: text.slice(0, 200),
        createdAt: new Date().toISOString(),
      });
      return NextResponse.json({
        configured: true,
        state: "concluido",
        action,
        contentId,
        projectId,
        voice: result.voice,
        characters: result.characters,
        durationSeconds: result.durationSeconds,
        audioFormat: result.audioFormat,
        audioBase64: result.audioBase64,
        words: result.words,
        persisted,
        note: "Narração gerada na velocidade natural. words[] traz o tempo de cada palavra para a legenda sincronizada; aplique o pós de grave/loudnorm da voz no render (voice.postProcess).",
      });
    } catch (e) {
      return upstreamError(e, { action, contentId, projectId });
    }
  }

  // action === "sfx"
  const preset = typeof body.preset === "string" ? body.preset.toLowerCase() : null;
  const description = typeof body.description === "string" ? body.description.trim() : "";
  if (preset && !SFX_PRESETS[preset] && !description) {
    return NextResponse.json(
      {
        error: `preset desconhecido: ${preset}. Presets dos métodos: ${Object.keys(SFX_PRESETS).join(", ")} — ou envie description livre.`,
      },
      { status: 400 },
    );
  }
  if (!preset && !description) {
    return NextResponse.json(
      { error: "preset (whoosh, impact, pop, ding, stamp, riser, type, reveal) ou description é obrigatório." },
      { status: 400 },
    );
  }
  if (description.length > SFX_MAX_CHARS) {
    return NextResponse.json(
      { error: `description passa do teto de ${SFX_MAX_CHARS} caracteres.` },
      { status: 400 },
    );
  }
  if (!info.configured) return naoConectado({ action, contentId, projectId, preset });

  try {
    const result = await generateSfx({
      preset,
      description: description || null,
      durationSeconds: typeof body.durationSeconds === "number" ? body.durationSeconds : null,
      promptInfluence: typeof body.promptInfluence === "number" ? body.promptInfluence : null,
    });
    const persisted = await recordElevenLabsJob({
      kind: "sfx",
      contentId,
      projectId,
      preset: result.preset,
      description: result.description,
      durationSeconds: result.durationSeconds,
      modelId: result.modelId,
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json({
      configured: true,
      state: "concluido",
      action,
      contentId,
      projectId,
      preset: result.preset,
      description: result.description,
      durationSeconds: result.durationSeconds,
      promptInfluence: result.promptInfluence,
      modelId: result.modelId,
      audioFormat: result.audioFormat,
      audioBase64: result.audioBase64,
      persisted,
    });
  } catch (e) {
    return upstreamError(e, { action, contentId, projectId, preset });
  }
}
