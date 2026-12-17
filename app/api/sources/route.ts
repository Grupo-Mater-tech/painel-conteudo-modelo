import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import type { SourceItem } from "@/lib/types";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get("category");
    const tier = searchParams.get("tier");
    const type = searchParams.get("type");
    const raw = fs.readFileSync(path.join(process.cwd(), "data", "sources.json"), "utf-8");
    let items = JSON.parse(raw) as SourceItem[];
    if (category) items = items.filter((s) => String(s.category) === category);
    if (tier) items = items.filter((s) => s.tier === tier.toUpperCase());
    if (type) items = items.filter((s) => s.type === type);
    return NextResponse.json(items);
  } catch {
    return NextResponse.json({ error: "Não foi possível ler sources.json" }, { status: 500 });
  }
}
