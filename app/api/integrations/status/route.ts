import { claudeTriggerConfigured } from "@/lib/server/claudeTrigger";
import { NextResponse } from "next/server";
import { writeProtectionEnabled } from "@/lib/server/auth";
import { getOpenReplyStatus } from "@/lib/server/openreply";
import { persistenceInfo } from "@/lib/server/stateStore";
import { magnificStatusInfo } from "@/lib/server/magnific";
import { elevenLabsStatusInfo } from "@/lib/server/elevenlabs";
import { uploadPostStatusInfo } from "@/lib/server/uploadPost";

export const dynamic = "force-dynamic";

/**
 * GET /api/integrations/status — estado agregado das integrações, sem
 * expor nenhum segredo (só booleans, estados e nomes de env faltantes).
 * Cada frente é isolada em try/catch: uma falhando não derruba o status
 * das outras, e a falha aparece honesta no campo correspondente.
 */
export async function GET() {
  const [openreply, persistence, writeProtected] = await Promise.all([
    (async () => {
      try {
        return { ...(await getOpenReplyStatus()) };
      } catch {
        return {
          configured: false,
          state: "erro",
          note: "Não foi possível consultar o estado do OpenReply agora.",
        };
      }
    })(),
    (async () => {
      try {
        return { ...((await persistenceInfo()) as unknown as Record<string, unknown>) };
      } catch {
        return { note: "Não foi possível consultar o estado da persistência agora." };
      }
    })(),
    (async () => {
      try {
        return Boolean(await writeProtectionEnabled());
      } catch {
        return false;
      }
    })(),
  ]);

  const uploadPost = uploadPostStatusInfo();
  const magnific = magnificStatusInfo();
  const elevenlabs = elevenLabsStatusInfo();

  return NextResponse.json({
    claudeEditor: {
      configured: claudeTriggerConfigured(),
      repo: process.env.CLAUDE_DISPATCH_REPO?.trim() || null,
      note: claudeTriggerConfigured()
        ? "Botão Editar com Claude dispara o workflow do editor no PC (GitHub Actions self-hosted)."
        : "Falta CLAUDE_DISPATCH_TOKEN e CLAUDE_DISPATCH_REPO no servidor para o botão do Claude disparar.",
    },
    openreply,
    uploadPost: {
      configured: uploadPost.configured,
      state: uploadPost.state,
      note: uploadPost.note,
      envNeeded: uploadPost.envNeeded,
      missing: uploadPost.missing,
      apiBase: uploadPost.apiBase,
      webhookSecretConfigured: Boolean(
        process.env.UPLOAD_POST_WEBHOOK_SECRET?.trim(),
      ),
    },
    magnific: {
      configured: magnific.configured,
      state: magnific.state,
      note: magnific.note,
      envNeeded: magnific.envNeeded,
      missing: magnific.missing,
      apiBase: magnific.apiBase,
      imagePath: magnific.imagePath,
      videoPath: magnific.videoPath,
    },
    elevenlabs: {
      configured: elevenlabs.configured,
      state: elevenlabs.state,
      note: elevenlabs.note,
      envNeeded: elevenlabs.envNeeded,
      missing: elevenlabs.missing,
      apiBase: elevenlabs.apiBase,
      voice: elevenlabs.voice,
      narrationMaxChars: elevenlabs.narrationMaxChars,
    },
    persistence,
    auth: { writeProtectionEnabled: writeProtected },
    checkedAt: new Date().toISOString(),
  });
}
