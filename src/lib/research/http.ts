import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Fetch for public data sources: a timeout, an honest generic User-Agent, and a disk cache so
 * repeated lookups (and the rate limits of free APIs) aren't a problem. Only public, non-personal
 * URLs pass through here.
 */
const CACHE_DIR = join(process.cwd(), ".data", "cache", "research");
const UA = "sbdc-plan-builder/0.1 (business planning tool)";

export class SourceUnavailable extends Error {}

export async function fetchCached(url: string, opts: { ttlDays?: number; timeoutMs?: number; binary?: boolean; headers?: Record<string, string> } = {}): Promise<Buffer> {
  const key = createHash("sha256").update(url).digest("hex");
  const path = join(CACHE_DIR, key);
  const ttl = (opts.ttlDays ?? 30) * 86400_000;
  try {
    const s = await stat(path);
    if (Date.now() - s.mtimeMs < ttl) return await readFile(path);
  } catch {
    // not cached
  }
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA, ...opts.headers }, redirect: "manual", signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000) });
  } catch (e) {
    throw new SourceUnavailable(`Couldn't reach ${new URL(url).host}: ${e instanceof Error ? e.message : e}`);
  }
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location") ?? "";
    if (loc.includes("missing_key") || loc.includes("invalid_key")) throw new SourceUnavailable("The Census API needs a key (CENSUS_API_KEY).");
    if (!loc.startsWith("https://")) throw new SourceUnavailable(`Unexpected redirect from ${new URL(url).host}`);
    return fetchCached(loc, opts);
  }
  if (!res.ok) throw new SourceUnavailable(`${new URL(url).host} answered ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(path, buf);
  return buf;
}

/** Minimal CSV parser for the quoted CSVs BLS publishes. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.length > 1);
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
