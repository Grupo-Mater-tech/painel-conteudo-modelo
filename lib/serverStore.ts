import fs from "fs";
import path from "path";
import type { ContentItem, StatusId } from "@/lib/types";

export const VALID_STATUSES: StatusId[] = ["ideia", "a-gravar", "em-revisao", "gravado", "postado", "em-edicao"];

export const CONTENTS_PATH = path.join(process.cwd(), "data", "contents.json");

export function readContents(): ContentItem[] {
  const raw = fs.readFileSync(CONTENTS_PATH, "utf-8");
  return JSON.parse(raw) as ContentItem[];
}

export function writeContents(items: ContentItem[]) {
  fs.writeFileSync(CONTENTS_PATH, JSON.stringify(items, null, 2) + "\n", "utf-8");
}
