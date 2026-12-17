import { NextRequest, NextResponse } from "next/server";
import { requireWriteAuth } from "@/lib/server/auth";
import { createContent, listContents } from "@/lib/server/contentsState";
import { persistenceInfo } from "@/lib/server/stateStore";
import type { ContentItem } from "@/lib/types";
export const runtime = "nodejs"; export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    let items = await listContents();
    const category = searchParams.get("category"); const status = searchParams.get("status");
    if (category) items = items.filter((c) => String(c.category) === category);
    if (status) items = items.filter((c) => c.status === status);
    return NextResponse.json(items, { headers: { "x-persistence-mode": persistenceInfo().mode, "x-persistence-durable": String(persistenceInfo().durable) } });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "erro" }, { status: 500 }); }
}
export async function POST(request: NextRequest) {
  const denied = requireWriteAuth(request); if (denied) return denied;
  try {
    const body = await request.json();
    const category = [1,2,3].includes(Number(body.category)) ? Number(body.category) as 1|2|3 : 1;
    const item: ContentItem = {
      id: typeof body.id === "string" && body.id ? body.id : `ideia-${Date.now().toString(36)}`,
      title: String(body.title ?? "Nova ideia").toUpperCase(),
      slug: String(body.slug ?? body.title ?? "nova-ideia").toUpperCase().replace(/\s+/g, "-"),
      category, categoryName: category===1?"Tecnologia":category===2?"Repositórios e ferramentas":"Prompts e tutoriais",
      status: "ideia", hook: String(body.hook ?? ""), script: String(body.script ?? ""), caption: String(body.caption ?? ""),
      dm: body.dm ?? null, ctaKeyword: body.ctaKeyword ?? null, sourceHandle: body.sourceHandle ?? null,
      sourceUrl: body.sourceUrl ?? null, refLikes: body.refLikes ?? null, refComments: body.refComments ?? null,
      driveUrl: body.driveUrl ?? null, driveFolderId: body.driveFolderId ?? null, lot: String(body.lot ?? "Nova ideia"),
      observation: String(body.observation ?? ""),
    };
    const result = await createContent(item);
    return NextResponse.json({ ...result.item, ok: true, created: result.created, persistence: result.persistence }, { status: result.created ? 201 : 200 });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "erro" }, { status: 500 }); }
}
