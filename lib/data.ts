import contentsJson from "../data/contents.json";
import sourcesJson from "../data/sources.json";
import type { ContentItem, SourceItem } from "./types";

export const bundledContents: ContentItem[] = contentsJson as ContentItem[];
export const bundledSources: SourceItem[] = sourcesJson as SourceItem[];
