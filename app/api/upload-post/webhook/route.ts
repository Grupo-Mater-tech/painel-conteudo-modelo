import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  normalizeWebhookEvent,
  readUploadJobs,
  recordWebhookEvent,
} from "@/lib/server/uploadPost";
import { applyUploadWebhook } from "@/lib/server/contentsState";

export const dynamic = "force-dynamic";

/**
 * Receiver do webhook do Upload-Post (evento upload_completed, 1 por
 * plataforma). Configure a URL pública /api/upload-post/webhook nas
 * notificações da conta/perfil no Upload-Post.
 *
 * Validação (UPLOAD_POST_WEBHOOK_SECRET opcional, mas recomendado):
 * - Oficial: header X-Upload-Post-Signature: sha256=<HMAC-SHA256> sobre
 *   "<X-Upload-Post-Timestamp>.<raw body>" com o webhook_secret da conta;
 *   timestamp fora de ±5 min é rejeitado (anti-replay).
 * - Alternativa simples: header x-upload-post-secret ou query ?secret=
 *   igual ao segredo (comparação em tempo constante).
 * Sem segredo configurado, o evento é aceito e marcado
 * verified:"nao-configurado" — honesto, sem fingir verificação.
 *
 * O evento normalizado (sem user_email/PII) é guardado na collection
 * upload-post-jobs e reflete no job/canal correspondente. Entregas
 * repetidas (mesmo X-Upload-Post-Delivery) são deduplicadas.
 * GET devolve o último evento recebido (ou vazio honesto).
 */

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text().catch(() => "");
  const secret = process.env.UPLOAD_POST_WEBHOOK_SECRET?.trim() || null;
  let verified: "assinatura" | "segredo" | "nao-configurado" = "nao-configurado";

  if (secret) {
    const signature = request.headers.get("x-upload-post-signature");
    const timestamp = request.headers.get("x-upload-post-timestamp");
    const provided =
      request.headers.get("x-upload-post-secret") ??
      new URL(request.url).searchParams.get("secret");
    if (signature && timestamp) {
      const ts = Number(timestamp);
      if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
        return NextResponse.json(
          { received: false, error: "Timestamp do webhook fora da janela de 5 minutos." },
          { status: 401 },
        );
      }
      const expected = createHmac("sha256", secret)
        .update(`${timestamp}.`)
        .update(rawBody)
        .digest("hex");
      const given = signature.replace(/^sha256=/i, "");
      if (!safeEqual(given.toLowerCase(), expected)) {
        return NextResponse.json(
          { received: false, error: "Assinatura do webhook inválida." },
          { status: 401 },
        );
      }
      verified = "assinatura";
    } else if (provided && safeEqual(provided, secret)) {
      verified = "segredo";
    } else {
      return NextResponse.json(
        {
          received: false,
          error:
            "Webhook sem assinatura/segredo válido. Configure o webhook_secret da conta em UPLOAD_POST_WEBHOOK_SECRET.",
        },
        { status: 401 },
      );
    }
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { received: false, error: "Corpo do webhook não é JSON válido." },
      { status: 400 },
    );
  }

  const event: Record<string, unknown> = {
    ...normalizeWebhookEvent(payload),
    deliveryId: request.headers.get("x-upload-post-delivery"),
    verified,
  };
  const { persisted, duplicate } = await recordWebhookEvent(event);
  // Reflete no card: canal verde/vermelho, job atualizado e, com todos os
  // canais confirmados, o conteúdo anda sozinho para Postado.
  const applied = duplicate ? { applied: false } : await applyUploadWebhook(event).catch(() => ({ applied: false }));
  return NextResponse.json({
    appliedToCard: applied.applied,
    received: true,
    duplicate,
    persisted,
    verified,
    event: event.event,
    channel: event.channel,
    state: event.state,
    requestId: event.requestId,
    jobId: event.jobId,
    contentId: event.contentId,
  });
}

export async function GET() {
  const { lastEvent, events } = await readUploadJobs();
  if (!lastEvent) {
    return NextResponse.json({
      lastEvent: null,
      events: [],
      note: "Nenhum evento de webhook do Upload-Post recebido ainda. Configure a URL /api/upload-post/webhook nas notificações da conta para receber upload_completed por plataforma.",
      webhookSecretConfigured: Boolean(process.env.UPLOAD_POST_WEBHOOK_SECRET?.trim()),
    });
  }
  return NextResponse.json({
    lastEvent,
    events: events.slice(0, 20),
    webhookSecretConfigured: Boolean(process.env.UPLOAD_POST_WEBHOOK_SECRET?.trim()),
  });
}
