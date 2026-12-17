"use client";
/** Fila de saída: toda escrita espera ack do servidor; sem ack fica pendente visível e tenta de novo. */
export interface OutboxItem { id: string; url: string; method: string; body: unknown; label: string; at: string; }
const KEY = "painel-conteudo:outbox:v1";
function read(): OutboxItem[] { try { return JSON.parse(window.localStorage.getItem(KEY) ?? "[]"); } catch { return []; } }
function write(items: OutboxItem[]) { try { window.localStorage.setItem(KEY, JSON.stringify(items)); } catch {} window.dispatchEvent(new CustomEvent("painel-outbox", { detail: items.length })); }
export function pendingCount() { return typeof window === "undefined" ? 0 : read().length; }
export function pendingLabels(): Set<string> {
  return new Set(typeof window === "undefined" ? [] : read().map((i) => i.label));
}
export async function sendWithAck(url: string, method: string, body: unknown, label: string): Promise<{ ok: boolean; data: any; rejected?: boolean }> {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data };
    // Recusa de validação/gate (4xx) é definitiva: não entra na fila de
    // retry — repetir o mesmo pedido só repetiria a recusa.
    if (res.status >= 400 && res.status < 500) return { ok: false, data, rejected: true };
    throw new Error(data?.error ?? `HTTP ${res.status}`);
  } catch {
    const items = read().filter((i) => !(i.url === url && i.method === method && i.label === label));
    items.push({ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, url, method, body, label, at: new Date().toISOString() });
    write(items);
    return { ok: false, data: null };
  }
}
export async function flushOutbox(): Promise<number> {
  let items = read(); const remaining: OutboxItem[] = [];
  for (const item of items) {
    try {
      const res = await fetch(item.url, { method: item.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(item.body) });
      if (!res.ok && !(res.status >= 400 && res.status < 500)) remaining.push(item);
    } catch { remaining.push(item); }
  }
  write(remaining); return remaining.length;
}
export function putState(collection: string, value: unknown, label: string) {
  return sendWithAck(`/api/state/${collection}`, "PUT", { value }, label);
}
export async function getState<T>(collection: string): Promise<T | null> {
  try { const r = await fetch(`/api/state/${collection}`, { cache: "no-store" }); if (!r.ok) return null; const d = await r.json(); return (d.value ?? null) as T | null; } catch { return null; }
}
