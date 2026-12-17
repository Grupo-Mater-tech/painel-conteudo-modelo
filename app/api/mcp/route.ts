import { MARCA } from "@/lib/marca";
import { NextRequest, NextResponse } from "next/server";
import { listContents, patchContent } from "@/lib/server/contentsState";
import {
  EDITOR_PROJECT_STATUSES,
  EDITOR_STAGE_NAMES,
  EDITOR_STAGE_STATUSES,
  listEditorProjects,
  patchEditorProject,
  persistenceInfo,
  upsertEditorProject,
} from "@/lib/server/stateStore";
import type { ContentItem } from "@/lib/types";
import { OFFICIAL_VOICE } from "@/lib/voice";
import {
  ElevenLabsError,
  NARRATION_MAX_CHARS,
  SFX_PRESETS,
  elevenLabsStatusInfo,
  generateNarration,
  generateSfx,
  getSubscription,
  listVoices,
  recordElevenLabsJob,
} from "@/lib/server/elevenlabs";

/**
 * Endpoint MCP (JSON-RPC 2.0) do painel de conteúdo do perfil da marca.
 *
 * Ferramentas:
 * - list_contents { category?, status? } — lista conteúdos com filtros
 * - get_content { id } — retorna roteiro + legenda + DM de um conteúdo
 * - mark_editing { id } — marca o conteúdo como "em edição" e devolve o
 *   pacote completo para a outra IA trabalhar (roteiro, legenda, DM, CTA)
 * - start_editing { id } — pipeline oficial: gera o briefing estruturado de
 *   edição (Método 01 ou 02 conforme a categoria), marca "em edição" e cria
 *   o projeto `edicao-<contentId>` na fila do editor
 * - list_editor_projects { status? } — lista a fila do editor
 * - get_editor_project { id } — um projeto da fila (etapas, histórico, saída)
 * - elevenlabs_status {} — estado da integração de voz (oficial) + assinatura
 * - generate_narration { text, voiceId?, modelId?, contentId?, projectId? } —
 *   narração ElevenLabs na voz oficial com words[] (tempo por palavra)
 * - generate_sfx { preset?|description?, durationSeconds? } — SFX dos métodos
 * - update_editor_project { id, stageIndex?, stageStatus?, status?, note?,
 *   output? } — agente reporta progresso etapa a etapa (0 Recebido ·
 *   1 Voz/transcrição · 2 Composição · 3 Prévia · 4 Render · 5 Mixagem ·
 *   6 Entrega) e entrega { videoUrl, coverUrl, caption }
 *
 * Também responde a `initialize` e `tools/list`.
 */

const TOOLS = [
  {
    name: "list_contents",
    description:
      `Lista os conteúdos do painel de Reels do ${MARCA.handle}, com filtros opcionais por categoria (1=Tecnologia, 2=Repositórios, 3=Prompts) e status (ideia, a-gravar, em-revisao, gravado, postado, em-edicao).`,
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "number", description: "1, 2 ou 3" },
        status: {
          type: "string",
          enum: ["ideia", "a-gravar", "em-revisao", "gravado", "postado", "em-edicao"],
        },
      },
    },
  },
  {
    name: "get_content",
    description:
      "Retorna um conteúdo completo: título, gancho, roteiro, legenda, DM, palavra-chave do CTA, fonte de origem e link do Drive.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "id do conteúdo (ex.: strata, apocalipse)" } },
      required: ["id"],
    },
  },
  {
    name: "start_editing",
    description:
      "Pipeline oficial de edição: a partir de um conteúdo aprovado, gera o briefing estruturado que o agente editor consome (método por categoria: Cat 1=Método 02 Notícias, Cat 2/3=Método 01 Ferramentas; roteiro, legenda, CTA/palavra-chave, capa a partir do gancho, canais Instagram/TikTok/YouTube, checklist de qualidade) marca o conteúdo como 'em edição' e cria/atualiza o projeto edicao-<contentId> na fila do editor (list_editor_projects).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "id do conteúdo aprovado" } },
      required: ["id"],
    },
  },
  {
    name: "mark_editing",
    description:
      "Marca um conteúdo como 'em edição' (status em-edicao) e devolve o pacote completo para a outra IA editar: roteiro, legenda, DM, CTA, fonte e Drive. Use antes de começar a editar um roteiro.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "list_editor_projects",
    description:
      "Lista a fila do editor de vídeos: projetos criados pelo start_editing ou pelo painel, com status geral, as 7 etapas (Recebido, Voz/transcrição, Composição, Prévia, Render, Mixagem, Entrega), histórico e saída. Filtro opcional por status. É a fila que o agente editor consome para saber o que editar.",
    inputSchema: {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: [...EDITOR_PROJECT_STATUSES],
          description: "Filtro opcional pelo status geral do projeto",
        },
      },
    },
  },
  {
    name: "get_editor_project",
    description:
      "Retorna um projeto da fila do editor pelo id (ex.: edicao-strata): briefing, método, status, etapas com nota e horário, histórico completo e saída (videoUrl, coverUrl, caption).",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "id do projeto na fila (ex.: edicao-<contentId>)" } },
      required: ["id"],
    },
  },
  {
    name: "elevenlabs_status",
    description:
      "Estado da integração ElevenLabs (voz profissional do dono): configurado ou não, voz padrão configurada em NEXT_PUBLIC_VOZ_ID, modelo eleven_v4, velocidade natural (nunca acelerar). Com chave, confirma se a voz oficial existe na conta e traz caracteres restantes da assinatura. Nunca expõe a chave.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "generate_narration",
    description:
      `Gera a narração do roteiro na voz profissional do dono via ElevenLabs (padrão: voz oficial da marca, eleven_v4, velocidade natural — nunca acelerar; sem speed nem voice_settings). Devolve audioBase64 (MP3) e words[] com start/end de cada palavra para a legenda sincronizada, além do pós de grave/loudnorm para aplicar no render. Teto de ${NARRATION_MAX_CHARS} caracteres por chamada. Sem ELEVENLABS_API_KEY no servidor, responde estado nao-conectado sem gerar nada.`,
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "Roteiro a narrar" },
        voiceId: { type: "string", description: "Opcional; padrão é a voz oficial" },
        voiceName: { type: "string" },
        modelId: { type: "string", description: "Opcional; padrão eleven_v4" },
        contentId: { type: "string" },
        projectId: { type: "string" },
      },
      required: ["text"],
    },
  },
  {
    name: "generate_sfx",
    description:
      "Gera efeito sonoro via ElevenLabs (eleven_text_to_sound_v2). Presets dos Métodos 01/02: whoosh, impact, pop, ding, stamp, riser, type, reveal — ou description livre. Devolve audioBase64 (MP3). Sem chave no servidor, responde nao-conectado.",
    inputSchema: {
      type: "object",
      properties: {
        preset: { type: "string", enum: Object.keys(SFX_PRESETS) },
        description: { type: "string" },
        durationSeconds: { type: "number", description: "0.5–30" },
        promptInfluence: { type: "number", description: "0–1, padrão 0.3" },
        contentId: { type: "string" },
        projectId: { type: "string" },
      },
    },
  },
  {
    name: "update_editor_project",
    description:
      "Atualiza um projeto da fila do editor: marca o progresso de uma etapa (stageIndex 0–6: 0 Recebido, 1 Voz/transcrição, 2 Composição, 3 Prévia, 4 Render, 5 Mixagem, 6 Entrega; stageStatus pendente|em-andamento|concluida|erro), o status geral (derivado das etapas quando omitido), uma nota e/ou a saída final output { videoUrl, coverUrl, caption }. Tudo entra no histórico do projeto.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "id do projeto na fila" },
        stageIndex: { type: "number", description: "0–6 (ver descrição da ferramenta)" },
        stageStatus: { type: "string", enum: [...EDITOR_STAGE_STATUSES] },
        status: { type: "string", enum: [...EDITOR_PROJECT_STATUSES] },
        note: { type: "string", description: "Nota da etapa/histórico" },
        output: {
          type: "object",
          properties: {
            videoUrl: { type: "string" },
            coverUrl: { type: "string" },
            caption: { type: "string" },
          },
        },
      },
      required: ["id"],
    },
  },
];

function rpcResult(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id: id ?? null, result });
}

function rpcError(id: unknown, code: number, message: string) {
  return NextResponse.json(
    { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
    { status: code === -32602 ? 400 : 200 },
  );
}

function contentPackage(c: ContentItem) {
  return {
    id: c.id,
    title: c.title,
    category: c.category,
    categoryName: c.categoryName,
    status: c.status,
    hook: c.hook,
    script: c.script,
    caption: c.caption,
    dm: c.dm,
    ctaKeyword: c.ctaKeyword,
    sourceHandle: c.sourceHandle,
    sourceUrl: c.sourceUrl,
    refLikes: c.refLikes,
    refComments: c.refComments,
    driveUrl: c.driveUrl,
    lot: c.lot,
  };
}

export async function GET() {
  return NextResponse.json({
    name: "painel-conteudo-mcp",
    description: `Endpoint MCP do painel de conteúdo do ${MARCA.handle}`,
    protocolVersion: "2024-11-05",
    tools: TOOLS.map((t) => t.name),
    usage: "POST /api/mcp com corpo JSON-RPC 2.0. Métodos: initialize, tools/list, tools/call.",
  });
}

export async function POST(request: NextRequest) {
  let body: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return rpcError(null, -32700, "Parse error: corpo inválido (esperado JSON)");
  }

  const id = body.id ?? null;
  const method = body.method ?? "";
  const params = (body.params ?? {}) as Record<string, unknown>;

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "painel-conteudo-mcp", version: "1.0.0" },
    });
  }

  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    return NextResponse.json({ jsonrpc: "2.0", id: null, result: {} });
  }

  if (method === "tools/list") {
    return rpcResult(id, { tools: TOOLS });
  }

  if (method === "tools/call") {
    const name = params.name as string | undefined;
    const args = (params.arguments ?? {}) as Record<string, unknown>;

    try {
      // Leitura preguiçosa: as tools da fila do editor não dependem de
      // contents.json; só as tools de conteúdo leem o arquivo.
      let itemsCache: ContentItem[] | null = null;
      const items = async () => (itemsCache ??= await listContents());

      if (name === "list_contents") {
        let filtered = await items();
        if (args.category !== undefined && args.category !== null) {
          filtered = filtered.filter((c) => c.category === Number(args.category));
        }
        if (typeof args.status === "string") {
          filtered = filtered.filter((c) => c.status === args.status);
        }
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(filtered.map(contentPackage), null, 2) }],
          structuredContent: { total: filtered.length, contents: filtered.map(contentPackage) },
        });
      }

      if (name === "get_content") {
        const item = (await items()).find((c) => c.id === String(args.id ?? ""));
        if (!item) return rpcError(id, -32602, `Conteúdo não encontrado: ${args.id}`);
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(contentPackage(item), null, 2) }],
          structuredContent: contentPackage(item),
        });
      }

      if (name === "start_editing") {
        const all = await items();
        const idx = all.findIndex((c) => c.id === String(args.id ?? ""));
        if (idx === -1) return rpcError(id, -32602, `Conteúdo não encontrado: ${args.id}`);
        const doClaude = (await listEditorProjects()).find((p) => p.contentId === all[idx].id && p.editor === "claude");
        if (doClaude)
          return rpcError(id, -32602, `Conteúdo ${all[idx].id} está com o Claude (${doClaude.status}): não iniciar edição pelo Muse.`);
        const patched = await patchContent(all[idx].id, { status: "em-edicao" });
        const contentsStatusPersisted = Boolean(patched);
        const c = patched?.item ?? all[idx];
        const briefing = {
          tipo: "briefing-edicao-video",
          versao: 1,
          projeto: `edicao-${c.id}`,
          status: "aguardando-agente",
          metodo:
            c.category === 1
              ? { id: "metodo-noticias", nome: "Método 02 · Notícias", skill: "reel-noticia-tech" }
              : { id: "metodo-ferramentas", nome: "Método 01 · Ferramentas", skill: "reel-explicativo-3d" },
          estilos: c.category === 1 ? ["metodo-noticias"] : c.category === 3 ? ["metodo-ferramentas", "legenda-elementos"] : ["metodo-ferramentas"],
          briefing: {
            title: c.title,
            handle: `${MARCA.handle}`,
            ctaType: c.category === 1 ? "sem-cta" : "palavra-comentario",
            ctaKeyword: c.ctaKeyword ?? "",
            script: c.script,
            postCaption: c.caption,
            coverText: c.hook.slice(0, 90),
            contentId: c.id,
            category: c.category,
            driveUrl: c.driveUrl,
          },
          voz: OFFICIAL_VOICE,
          saidaEsperada: {
            formato: "1080x1920 (9:16)",
            capaAutomatica: true,
            canais: ["instagram", "tiktok", "youtube"],
            pacoteAprovacaoFinal: ["video", "capa", "legenda"],
            checklistQualidade: [
              "Sujeito centralizado, margens seguras, sem corte não intencional em cada plano",
              "Zero sobreposição tag×rosto / rótulo×texto / ficha×legenda (inclusive transições)",
              "Pronúncia conferida por transcrição automática × roteiro (siglas como IA, nomes próprios, números)",
              "Legenda dentro da área segura",
              "Volume da voz consistente (loudness)",
              "Duração dentro do alvo do roteiro",
              "CTA presente no final (quando houver palavra-chave)",
              "Capa do Reel gerada a partir do gancho",
            ],
          },
          etapas: ["Recebido", "Transcrição palavra por palavra", "Composição / motion", "Prévia para conferir", "Render 1080x1920", "Mixagem de áudio", "Entrega"],
        };
        // Fila do editor: cria o projeto edicao-<contentId> (ou atualiza o
        // briefing se já existir, sem resetar etapas/histórico do agente).
        const { project: editorProject, created: editorProjectCreated } =
          await upsertEditorProject({
            id: `edicao-${c.id}`,
            contentId: c.id,
            title: c.title,
            method: briefing.metodo.id,
            briefing,
          });
        const result = {
          ...briefing,
          contentsStatusPersisted,
          editorProject,
          editorProjectCreated,
          persistence: persistenceInfo(),
          fila: {
            projetoId: editorProject.id,
            status: editorProject.status,
            etapas: [...EDITOR_STAGE_NAMES],
            comoAtualizar:
              "update_editor_project { id, stageIndex (0-6), stageStatus (pendente|em-andamento|concluida|erro), note, output { videoUrl, coverUrl, caption } } ou PATCH /api/editor-projects/<id>",
          },
        };
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        });
      }

      if (name === "mark_editing") {
        const all = await items();
        const idx = all.findIndex((c) => c.id === String(args.id ?? ""));
        if (idx === -1) return rpcError(id, -32602, `Conteúdo não encontrado: ${args.id}`);
        const doClaude = (await listEditorProjects()).find((p) => p.contentId === all[idx].id && p.editor === "claude");
        if (doClaude)
          return rpcError(id, -32602, `Conteúdo ${all[idx].id} está com o Claude (${doClaude.status}): não iniciar edição pelo Muse.`);
        const patched = await patchContent(all[idx].id, { status: "em-edicao" });
        const pkg = contentPackage(patched?.item ?? all[idx]);
        return rpcResult(id, {
          content: [
            {
              type: "text",
              text: `Conteúdo "${pkg.title}" marcado como em edição. Pacote para edição:\n${JSON.stringify(pkg, null, 2)}`,
            },
          ],
          structuredContent: { ...pkg, editing: true },
        });
      }

      if (name === "list_editor_projects") {
        // Projetos do Claude não aparecem para o agente da MCP (Muse): só o Claude os edita.
        let projects = (await listEditorProjects()).filter((p) => p.editor !== "claude");
        if (typeof args.status === "string") {
          projects = projects.filter((p) => p.status === args.status);
        }
        const result = { total: projects.length, projects, persistence: persistenceInfo() };
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        });
      }

      if (name === "get_editor_project") {
        const projects = await listEditorProjects();
        const project = projects.find((p) => p.id === String(args.id ?? ""));
        if (!project) {
          return rpcError(id, -32602, `Projeto não encontrado na fila do editor: ${args.id}`);
        }
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(project, null, 2) }],
          structuredContent: project,
        });
      }

      if (name === "elevenlabs_status") {
        const info = elevenLabsStatusInfo();
        const result: Record<string, unknown> = { ...info };
        if (info.configured) {
          try {
            const voices = await listVoices();
            result.officialFound = voices.officialFound;
            result.voicesTotal = voices.voices.length;
          } catch (e) {
            result.voicesError = e instanceof Error ? e.message : "falha ao listar vozes";
          }
          try {
            result.subscription = await getSubscription();
          } catch (e) {
            result.subscriptionError =
              e instanceof Error ? e.message : "falha ao ler assinatura";
          }
        }
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        });
      }

      if (name === "generate_narration" || name === "generate_sfx") {
        const info = elevenLabsStatusInfo();
        if (!info.configured) {
          const result = {
            configured: false,
            state: "nao-conectado",
            note: info.note,
            envNeeded: info.envNeeded,
            voice: info.voice,
          };
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
          });
        }
        try {
          if (name === "generate_narration") {
            const text = typeof args.text === "string" ? args.text.trim() : "";
            if (!text) return rpcError(id, -32602, "text (roteiro a narrar) é obrigatório");
            if (text.length > NARRATION_MAX_CHARS) {
              return rpcError(
                id,
                -32602,
                `Texto com ${text.length} caracteres passa do teto de ${NARRATION_MAX_CHARS} por chamada. Divida o roteiro.`,
              );
            }
            const narration = await generateNarration({
              text,
              voiceId: typeof args.voiceId === "string" ? args.voiceId : null,
              voiceName: typeof args.voiceName === "string" ? args.voiceName : null,
              modelId: typeof args.modelId === "string" ? args.modelId : null,
            });
            const persisted = await recordElevenLabsJob({
              kind: "narration",
              via: "mcp",
              contentId: typeof args.contentId === "string" ? args.contentId : null,
              projectId: typeof args.projectId === "string" ? args.projectId : null,
              voiceId: narration.voice.voiceId,
              voiceName: narration.voice.voiceName,
              modelId: narration.voice.modelId,
              characters: narration.characters,
              words: narration.words.length,
              durationSeconds: narration.durationSeconds,
              textPreview: text.slice(0, 200),
              createdAt: new Date().toISOString(),
            });
            const result = {
              configured: true,
              state: "concluido",
              voice: narration.voice,
              characters: narration.characters,
              durationSeconds: narration.durationSeconds,
              audioFormat: narration.audioFormat,
              audioBase64: narration.audioBase64,
              words: narration.words,
              persisted,
            };
            return rpcResult(id, {
              content: [
                {
                  type: "text",
                  text: `Narração gerada na voz ${narration.voice.voiceName} (${narration.characters} caracteres, ${narration.words.length} palavras com tempos). Áudio em structuredContent.audioBase64; tempos em structuredContent.words.`,
                },
              ],
              structuredContent: result,
            });
          }
          const preset = typeof args.preset === "string" ? args.preset.toLowerCase() : null;
          const description =
            typeof args.description === "string" ? args.description.trim() : "";
          if (!preset && !description) {
            return rpcError(id, -32602, "preset ou description é obrigatório");
          }
          if (preset && !SFX_PRESETS[preset] && !description) {
            return rpcError(
              id,
              -32602,
              `preset desconhecido: ${preset}. Presets: ${Object.keys(SFX_PRESETS).join(", ")}`,
            );
          }
          const sfx = await generateSfx({
            preset,
            description: description || null,
            durationSeconds:
              typeof args.durationSeconds === "number" ? args.durationSeconds : null,
            promptInfluence:
              typeof args.promptInfluence === "number" ? args.promptInfluence : null,
          });
          const persisted = await recordElevenLabsJob({
            kind: "sfx",
            via: "mcp",
            contentId: typeof args.contentId === "string" ? args.contentId : null,
            projectId: typeof args.projectId === "string" ? args.projectId : null,
            preset: sfx.preset,
            description: sfx.description,
            durationSeconds: sfx.durationSeconds,
            modelId: sfx.modelId,
            createdAt: new Date().toISOString(),
          });
          const result = {
            configured: true,
            state: "concluido",
            preset: sfx.preset,
            description: sfx.description,
            durationSeconds: sfx.durationSeconds,
            modelId: sfx.modelId,
            audioFormat: sfx.audioFormat,
            audioBase64: sfx.audioBase64,
            persisted,
          };
          return rpcResult(id, {
            content: [
              {
                type: "text",
                text: `SFX gerado (${sfx.preset ?? sfx.description}). Áudio em structuredContent.audioBase64.`,
              },
            ],
            structuredContent: result,
          });
        } catch (e) {
          if (e instanceof ElevenLabsError) {
            const result = {
              configured: true,
              state: "erro",
              error: e.message,
              status: e.status,
              raw: e.raw,
            };
            return rpcResult(id, {
              content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
              structuredContent: result,
              isError: true,
            });
          }
          throw e;
        }
      }

      if (name === "update_editor_project") {
        const alvo = (await listEditorProjects()).find((p) => p.id === String(args.id ?? ""));
        if (alvo?.editor === "claude")
          return rpcError(id, -32602, `Projeto ${alvo.id} é do Claude (botão "Editar com Claude"): só o Claude edita e devolve este projeto.`);
        try {
          const project = await patchEditorProject(String(args.id ?? ""), {
            stageIndex: args.stageIndex as number | undefined,
            stageStatus: args.stageStatus as string | undefined,
            status: args.status as string | undefined,
            note: args.note as string | undefined,
            output: args.output as Record<string, unknown> | undefined,
          });
          if (!project) {
            return rpcError(id, -32602, `Projeto não encontrado na fila do editor: ${args.id}`);
          }
          const result = { project, persistence: persistenceInfo() };
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
          });
        } catch (e) {
          const status = (e as { status?: number })?.status;
          if (status === 400) {
            return rpcError(id, -32602, e instanceof Error ? e.message : "Parâmetros inválidos");
          }
          throw e;
        }
      }

      return rpcError(id, -32602, `Ferramenta desconhecida: ${name}`);
    } catch {
      return rpcError(id, -32603, "Erro interno ao acessar o painel (contents.json / fila do editor)");
    }
  }

  if (method === "ping") {
    return rpcResult(id, {});
  }

  return rpcError(id, -32601, `Método não suportado: ${method}`);
}
