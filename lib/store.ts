"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { bundledContents, bundledSources } from "./data";
import type { ContentItem, SourceItem, StatusId } from "./types";
import { flushOutbox, pendingLabels, sendWithAck } from "./sync";

const LS_OVERRIDES = "painel-conteudo:overrides:v1";
const LS_CREATED = "painel-conteudo:created:v1";
const LS_DELETED = "painel-conteudo:deleted:v1";

type Overrides = Record<string, Partial<ContentItem>>;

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
    /* armazenamento indisponível — o app segue com o estado em memória */
  }
}

/**
 * Servidor é a fonte da verdade (status, revisão, pacote, jobs): override
 * local antigo NUNCA segura um card na coluna errada. Override só vale
 * enquanto a escrita dele ainda está na fila de saída sem ack.
 */
function mergeLocal(base: ContentItem[]): ContentItem[] {
  const overrides = readLS<Overrides>(LS_OVERRIDES, {});
  const created = readLS<ContentItem[]>(LS_CREATED, []);
  const deleted = readLS<string[]>(LS_DELETED, []);
  const pending = pendingLabels();
  const merged = base
    .filter((c) => !deleted.includes(c.id))
    .map((c) =>
      overrides[c.id] && pending.has(`conteudo:${c.id}`)
        ? { ...c, ...overrides[c.id], review: c.review, reviewGate: c.reviewGate, pipeline: c.pipeline }
        : c,
    );
  const serverIds = new Set(merged.map((c) => c.id));
  const createdMerged = created
    .filter((c) => !serverIds.has(c.id) && !deleted.includes(c.id))
    .map((c) => (overrides[c.id] ? { ...c, ...overrides[c.id] } : c));
  return [...merged, ...createdMerged];
}

export interface ContentPatch {
  title?: string;
  hook?: string;
  script?: string;
  caption?: string;
  ctaKeyword?: string | null;
  status?: StatusId;
  dm?: string | null;
  observation?: string;
}

export function useContentStore() {
  const [contents, setContents] = useState<ContentItem[]>(bundledContents);
  const contentsRef = useRef(contents);
  contentsRef.current = contents;
  const [sources] = useState<SourceItem[]>(bundledSources);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [syncNote, setSyncNote] = useState<string>("");
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const refreshingRef = useRef(false);
  const loadedRef = useRef(false);

  /**
   * Tempo real por polling curto: a tela busca o servidor sozinha e o
   * card anda de coluna sem recarregar. 8s com a aba visível, 20s em
   * segundo plano (para a notificação de finalização ainda chegar).
   */
  const refresh = useCallback(async () => {
    if (refreshingRef.current) return false;
    refreshingRef.current = true;
    try {
      const res = await fetch("/api/contents", { cache: "no-store" });
      if (!res.ok) throw new Error("API indisponível");
      const data = (await res.json()) as ContentItem[];
      loadedRef.current = true;
      setApiOnline(true);
      setLastSyncAt(new Date().toISOString());
      setContents(mergeLocal(data));
      return true;
    } catch {
      setApiOnline(false);
      if (!loadedRef.current) {
        setContents(mergeLocal(bundledContents));
        setSyncNote("API offline — usando dados embutidos + alterações locais.");
      }
      return false;
    } finally {
      refreshingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void flushOutbox().then((n) => { if (n > 0) setSyncNote(`⚠ ${n} envio(s) ainda não chegaram ao servidor — tentando de novo automaticamente.`); });
    void refresh();
    let lastRun = Date.now();
    const tick = () => {
      const minGap = document.hidden ? 20_000 : 8_000;
      if (Date.now() - lastRun < minGap) return;
      lastRun = Date.now();
      void flushOutbox();
      void refresh();
    };
    const timer = window.setInterval(tick, 4_000);
    const onOnline = () => { void flushOutbox(); void refresh(); };
    const onFocus = () => { void refresh(); };
    const onVisible = () => { if (!document.hidden) void refresh(); };
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const persistLocal = useCallback((id: string, patch: Partial<ContentItem>) => {
    const overrides = readLS<Overrides>(LS_OVERRIDES, {});
    overrides[id] = { ...(overrides[id] ?? {}), ...patch };
    writeLS(LS_OVERRIDES, overrides);
  }, []);

  const applyPatch = useCallback(
    async (id: string, patch: ContentPatch) => {
      const previous = contentsRef.current.find((c) => c.id === id);
      setContents((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
      const ack = await sendWithAck(`/api/contents/${encodeURIComponent(id)}`, "PATCH", patch, `conteudo:${id}`);
      if (ack.rejected) {
        // Recusa definitiva do servidor (ex.: gate do revisor): desfaz o
        // otimismo e mostra o motivo, sem gravar override local.
        if (previous) setContents((prev) => prev.map((c) => (c.id === id ? previous : c)));
        setSyncNote(`⛔ ${ack.data?.error ?? "O servidor recusou esta mudança."}`);
        return false;
      }
      persistLocal(id, patch);
      setApiOnline(ack.ok);
      setSyncNote(ack.ok ? "" : "⚠ Ainda NÃO chegou ao servidor — ficou na fila de envio deste aparelho e tenta de novo sozinho.");
      return ack.ok;
    },
    [persistLocal],
  );

  const setStatus = useCallback(
    (id: string, status: StatusId) => applyPatch(id, { status }),
    [applyPatch],
  );

  const createContent = useCallback(
    async (input: {
      title: string;
      hook: string;
      category: 1 | 2 | 3;
      sourceUrl: string;
      sourceHandle?: string | null;
    }) => {
      const id = `ideia-${Date.now().toString(36)}`;
      const categoryName =
        input.category === 1
          ? "Tecnologia"
          : input.category === 2
            ? "Repositórios e ferramentas"
            : "Prompts e tutoriais";
      const item: ContentItem = {
        id,
        title: input.title.toUpperCase(),
        slug: input.title.toUpperCase().replace(/\s+/g, "-"),
        category: input.category,
        categoryName,
        status: "ideia",
        hook: input.hook,
        script: "",
        caption: "",
        dm: null,
        ctaKeyword: null,
        sourceHandle: input.sourceHandle ?? null,
        sourceUrl: input.sourceUrl,
        refLikes: null,
        refComments: null,
        driveUrl: null,
        driveFolderId: null,
        lot: "Nova ideia",
        observation: "",
      };
      setContents((prev) => [...prev, item]);
      const created = readLS<ContentItem[]>(LS_CREATED, []);
      writeLS(LS_CREATED, [...created, item]);
      const ack = await sendWithAck("/api/contents", "POST", item, `criar:${id}`);
      setApiOnline(ack.ok);
      if (!ack.ok) setSyncNote("⚠ Ideia ainda NÃO chegou ao servidor — na fila de envio, tentando de novo.");
      return item;
    },
    [],
  );

  const deleteContent = useCallback(async (id: string) => {
    setContents((prev) => prev.filter((c) => c.id !== id));
    const deleted = readLS<string[]>(LS_DELETED, []);
    writeLS(LS_DELETED, [...deleted, id]);
    const created = readLS<ContentItem[]>(LS_CREATED, []);
    writeLS(
      LS_CREATED,
      created.filter((c) => c.id !== id),
    );
    try {
      const res = await fetch(`/api/contents/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("DELETE falhou");
      setApiOnline(true);
    } catch {
      setApiOnline(false);
      setSyncNote("Exclusão salva localmente (API offline).");
    }
  }, []);

  return {
    contents,
    sources,
    apiOnline,
    syncNote,
    lastSyncAt,
    refresh,
    applyPatch,
    setStatus,
    createContent,
    deleteContent,
  };
}
