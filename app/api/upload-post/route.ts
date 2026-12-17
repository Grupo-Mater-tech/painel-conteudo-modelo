import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import {
  UPLOAD_POST_CHANNELS,
  UPLOAD_POST_INSTRUCOES,
  UploadPostError,
  getUploadStatus,
  postVideo,
  readUploadJobs,
  recordUploadJob,
  retryUpload,
  uploadPostStatusInfo,
  type ChannelResult,
} from "@/lib/server/uploadPost";

export const dynamic = "force-dynamic";

/**
 * POST /api/upload-post
 * { action:"post"|"schedule"|"status"|"retry", contentId, videoUrl, title,
 *   caption, channels:["instagram","tiktok","youtube"], scheduledAt?,
 *   requestId?, jobId? }
 *
 * Sem UPLOAD_POST_API_KEY/UPLOAD_POST_USER → 409 nao-conectado (nada posta).
 * Com chave: chama a API oficial do Upload-Post e devolve o estado por
 * canal normalizado (postado|agendado|processando|erro|nao-postado).
 * "retry" com requestId/jobId usa o retry oficial (só canais que falharam,
 * sem re-upload); sem id, reenvia o vídeo só para os canais pedidos.
 */
export async function POST(request: NextRequest) {
  const denied = await requireWriteAuth(request);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const action = typeof body.action === "string" ? body.action : "";
  if (!["post", "schedule", "status", "retry"].includes(action)) {
    return NextResponse.json(
      { error: 'action deve ser "post", "schedule", "status" ou "retry".' },
      { status: 400 },
    );
  }

  const info = uploadPostStatusInfo();
  if (!info.configured) {
    return NextResponse.json(
      {
        configured: false,
        state: "nao-conectado",
        action,
        note: info.note,
        envNeeded: info.envNeeded,
        missing: info.missing,
        instrucoes: UPLOAD_POST_INSTRUCOES,
      },
      { status: 409 },
    );
  }

  const contentId = typeof body.contentId === "string" && body.contentId ? body.contentId : null;
  const videoUrl = typeof body.videoUrl === "string" ? body.videoUrl.trim() : "";
  const caption = typeof body.caption === "string" ? body.caption : "";
  const title =
    (typeof body.title === "string" && body.title.trim()) ||
    caption.split("\n")[0]?.slice(0, 100) ||
    contentId ||
    "Vídeo";
  const channels = Array.isArray(body.channels)
    ? [...new Set(body.channels.filter((c): c is string =>
        typeof c === "string" && (UPLOAD_POST_CHANNELS as readonly string[]).includes(c),
      ))]
    : [];
  const scheduledAt =
    typeof body.scheduledAt === "string" && body.scheduledAt ? body.scheduledAt : null;
  const requestId = typeof body.requestId === "string" && body.requestId ? body.requestId : null;
  const jobId = typeof body.jobId === "string" && body.jobId ? body.jobId : null;

  const respond = async (
    result: {
      requestId: string | null;
      jobId: string | null;
      channels: ChannelResult[];
      raw: Record<string, unknown> | null;
    },
    extra: Record<string, unknown> = {},
    status = 200,
  ) => {
    const persisted = await recordUploadJob({
      contentId,
      action,
      requestId: result.requestId,
      jobId: result.jobId,
      channels: result.channels,
      scheduledAt,
      videoUrl: videoUrl || null,
      title,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    return NextResponse.json(
      {
        configured: true,
        state: "configurado",
        action,
        contentId,
        requestId: result.requestId,
        jobId: result.jobId,
        scheduledAt,
        channels: result.channels,
        jobs: result.channels,
        persisted,
        raw: result.raw,
        ...extra,
      },
      { status },
    );
  };

  try {
    if (action === "status") {
      if (!requestId && !jobId) {
        return NextResponse.json(
          { error: "status exige requestId (async) ou jobId (agendado)." },
          { status: 400 },
        );
      }
      const result = await getUploadStatus({ requestId, jobId, channels });
      return respond(result, { upstreamStatus: result.upstreamStatus });
    }

    if (action === "retry" && (requestId || jobId)) {
      const result = await retryUpload({ requestId, jobId, scheduledAt, channels });
      return respond(result, {
        note: "Retry oficial do Upload-Post: só as plataformas que falharam foram reenfileiradas (mídia original reusada, sem re-upload). Acompanhe pelo novo requestId.",
      });
    }

    // post | schedule | retry-sem-id (reenvia só os canais pedidos)
    if (!/^https?:\/\//.test(videoUrl)) {
      return NextResponse.json(
        {
          error:
            "videoUrl pública (http/https) é obrigatória: a API do Upload-Post busca o arquivo pela URL. Sem URL pública, nada é postado.",
        },
        { status: 400 },
      );
    }
    if (!channels.length) {
      return NextResponse.json(
        { error: 'channels deve conter ao menos um de "instagram", "tiktok", "youtube".' },
        { status: 400 },
      );
    }
    if (action === "schedule") {
      if (!scheduledAt || Number.isNaN(Date.parse(scheduledAt))) {
        return NextResponse.json(
          { error: "schedule exige scheduledAt em ISO-8601 válido." },
          { status: 400 },
        );
      }
      if (Date.parse(scheduledAt) <= Date.now()) {
        return NextResponse.json(
          { error: "scheduledAt precisa estar no futuro." },
          { status: 400 },
        );
      }
    }
    const result = await postVideo({
      contentId,
      videoUrl,
      title,
      caption,
      channels,
      scheduledAt: action === "schedule" ? scheduledAt : null,
    });
    return respond(
      result,
      {
        note:
          action === "schedule"
            ? "Agendado no Upload-Post (jobId). O estado por canal confirma depois do horário via status/webhook."
            : "Upload assíncrono iniciado no Upload-Post. Canal só vira 'postado' com confirmação — acompanhe por action=status com o requestId ou pelo webhook.",
      },
      action === "schedule" ? 202 : 200,
    );
  } catch (e) {
    if (e instanceof UploadPostError) {
      const status = [400, 401, 403, 404, 409, 429].includes(e.status) ? e.status : 502;
      return NextResponse.json(
        {
          configured: true,
          state: "erro",
          action,
          contentId,
          requestId,
          jobId,
          channels: channels.map((channel) => ({
            channel,
            state: "erro",
            success: false,
            postUrl: null,
            postId: null,
            message: null,
            error: e.message,
          })),
          jobs: [],
          error: e.message,
          raw: e.raw,
        },
        { status },
      );
    }
    return NextResponse.json(
      { configured: true, state: "erro", action, error: "Erro inesperado ao falar com o Upload-Post." },
      { status: 500 },
    );
  }
}

/** GET /api/upload-post — estado da integração + últimos jobs registrados. */
export async function GET() {
  const info = uploadPostStatusInfo();
  const { jobs, lastEvent } = await readUploadJobs();
  return NextResponse.json({ ...info, jobs: jobs.slice(0, 20), lastEvent });
}
