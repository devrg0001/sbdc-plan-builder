import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { claim, finish, MAX_ATTEMPTS, type ClaimedJob } from "@/lib/jobs";
import { extractDocument, markFailed, PermanentFailure } from "@/lib/extraction/run";
import { adminPrisma, withTenant } from "@/lib/db";
import { ExportFailed, markExportFailed, runExport } from "@/lib/export/run";
import { purgeRetention, schedulePurges } from "@/lib/deletion";

const IDLE_MS = 2000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function handle(job: ClaimedJob) {
  switch (job.type) {
    case "extract_document":
      return extractDocument(String(job.payload.documentId));
    case "export":
      return runExport(String(job.payload.exportId));
    case "purge_retention":
      return purgeRetention(job.orgId).then(() => undefined);
    default:
      throw new PermanentFailure(`Unknown job type ${job.type}`);
  }
}

function ownerMessage(e: unknown) {
  if (e instanceof PermanentFailure || e instanceof ExportFailed) return e.message;
  if (e instanceof Anthropic.AuthenticationError) return "The document reader isn't configured on this server. Ask an administrator.";
  return "Processing failed after several tries. Use Retry in a few minutes.";
}

function retryable(e: unknown) {
  if (e instanceof PermanentFailure || e instanceof ExportFailed || e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return false;
  return true; // rate limits, overload, 5xx, network: try again with backoff
}

/**
 * Claims jobs on the admin connection (it must see every tenant's queue), then runs each job
 * under that job's tenant context so its reads and writes pass row-level security.
 */
export async function runWorker(opts: { once?: boolean; log?: (s: string) => void } = {}) {
  const log = opts.log ?? ((s: string) => console.log(`[worker] ${s}`));
  let stopping = false;
  const stop = () => (stopping = true);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  log("started");
  let lastSchedule = 0;
  while (!stopping) {
    // Retention purges: checked hourly, queued at most once a day per organization.
    if (Date.now() - lastSchedule > 3_600_000) {
      lastSchedule = Date.now();
      const n = await schedulePurges(adminPrisma).catch((e) => (log(`purge scheduling failed: ${e instanceof Error ? e.message : e}`), 0));
      if (n) log(`queued ${n} retention purge job(s)`);
    }
    const job = await claim(adminPrisma);
    if (!job) {
      if (opts.once) break;
      await sleep(IDLE_MS);
      continue;
    }
    const started = Date.now();
    try {
      await withTenant(job.orgId, () => handle(job));
      await finish(adminPrisma, job);
      log(`${job.type} ${job.id} done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    } catch (e) {
      const again = retryable(e) && job.attempts < MAX_ATTEMPTS;
      const message = e instanceof Error ? e.message : String(e);
      log(`${job.type} ${job.id} failed (attempt ${job.attempts}${again ? ", will retry" : ""}): ${message}`);
      await finish(adminPrisma, job, { message, retryable: retryable(e) });
      if (!again && job.type === "extract_document") {
        await withTenant(job.orgId, () => markFailed(String(job.payload.documentId), ownerMessage(e)));
      }
      if (!again && job.type === "export") {
        const msg = e instanceof ExportFailed ? e.message : "The export failed. Try again in a minute; if it keeps failing, tell your counselor.";
        await withTenant(job.orgId, () => markExportFailed(String(job.payload.exportId), msg));
      }
    }
  }
  log("stopped");
}
