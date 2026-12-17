import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import { assertCanEnterApproval, deleteContent, listContents, patchContent, VALID_STATUSES } from "@/lib/server/contentsState";
import type { StatusId } from "@/lib/types";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
const EDITABLE = ["title","hook","script","caption","ctaKeyword","dm","status","observation"] as const;
export async function GET(_r: NextRequest, { params }: { params: { id: string } }) {
  const item = (await listContents()).find((c) => c.id === params.id);
  return item ? NextResponse.json(item) : NextResponse.json({ error: "Conteúdo não encontrado" }, { status: 404 });
}
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const denied = requireWriteAuth(request); if (denied) return denied;
  const body = await request.json().catch(() => ({}));
  if (body.status !== undefined && !VALID_STATUSES.includes(body.status as StatusId))
    return NextResponse.json({ error: `status inválido. Use: ${VALID_STATUSES.join(", ")}` }, { status: 400 });
  // Gate do revisor: mover na mão para Em aprovação sem revisão aprovada
  // do pacote é recusado (409) — o caminho é POST /api/pipeline/review.
  if (body.status === "gravado") {
    try { await assertCanEnterApproval(params.id); }
    catch (e) {
      const status = (e as { status?: number })?.status ?? 500;
      return NextResponse.json({ error: e instanceof Error ? e.message : "erro" }, { status });
    }
  }
  const patch: Record<string, unknown> = {};
  for (const k of EDITABLE) if (body[k] !== undefined) patch[k] = k === "title" ? String(body[k]).toUpperCase() : body[k];
  const result = await patchContent(params.id, patch);
  if (!result) return NextResponse.json({ error: "Conteúdo não encontrado" }, { status: 404 });
  return NextResponse.json({ ...result.item, ok: true, persistence: result.persistence });
}
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const denied = requireWriteAuth(request); if (denied) return denied;
  const result = await deleteContent(params.id);
  return NextResponse.json({ ok: true, ...result });
}
