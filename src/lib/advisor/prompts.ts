import "server-only";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import type { Track } from "@/generated/prisma/enums";

const ROOT = path.join(process.cwd(), "src", "prompts");
const cache = new Map<string, string>();

export function read(rel: string): string | null {
  if (process.env.NODE_ENV === "production" && cache.has(rel)) return cache.get(rel)!;
  const p = path.join(ROOT, rel);
  if (!existsSync(p)) return null;
  const s = readFileSync(p, "utf8");
  cache.set(rel, s);
  return s;
}

export function systemPrompt(track: Track): string {
  const s = read(`${track.toLowerCase()}/system.md`);
  if (!s) throw new Error(`Missing system prompt for track ${track}`);
  return s.trim();
}

/** Style excerpt from src/prompts/style/samples.md, keyed "sample#anchor". */
export function styleExcerpt(ref: string): string | null {
  const all = read("style/samples.md");
  if (!all) return null;
  const re = new RegExp(`^## ${ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, "m");
  return all.match(re)?.[1].trim() ?? null;
}

/** Section guide + its style excerpts. Style refs come from the file's `<!-- style: … -->` line, else the rubric's styleRef. */
export function sectionGuide(track: Track, sectionKey: string, rubricStyleRef?: string | null): string | null {
  const body = read(`${track.toLowerCase()}/sections/${sectionKey}.md`);
  if (!body) return null;
  const m = body.match(/<!--\s*style:\s*([^>]*?)\s*-->/);
  const refs = (m ? m[1] : (rubricStyleRef ?? "")).split(",").map((r) => r.trim()).filter(Boolean);
  const guide = body.replace(/<!--[\s\S]*?-->/g, "").trim();
  const excerpts = refs
    .map((r) => [r, styleExcerpt(r)] as const)
    .filter(([, e]) => e)
    .map(([r, e]) => `<style_reference source="${r}">\n${e}\n</style_reference>`);
  return [guide, ...excerpts].join("\n\n");
}

/** Short hash of all prompt files, stored with outputs for traceability. */
export function promptVersion(track: Track): string {
  const h = createHash("sha256");
  h.update(systemPrompt(track));
  h.update(read("style/samples.md") ?? "");
  return h.digest("hex").slice(0, 12);
}
