import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

/**
 * Minimal job queue on Postgres. The web app enqueues; the worker process (npm run worker)
 * claims jobs with FOR UPDATE SKIP LOCKED, so several workers can run safely.
 */
export type JobType = "extract_document" | "export" | "purge_retention";
export const MAX_ATTEMPTS = 3;
const STALE_MINUTES = 10;
/**
 * Prisma stores DateTime as UTC in "timestamp without time zone" columns, so raw SQL must
 * compare against UTC wall-clock time; plain now() would be read in the server's time zone.
 */
const NOW = `(now() AT TIME ZONE 'UTC')`;

export async function enqueue(orgId: string, type: JobType, payload: Prisma.InputJsonValue) {
  return prisma.job.create({ data: { orgId, type, payload } });
}

export interface ClaimedJob {
  id: string;
  orgId: string;
  type: JobType;
  payload: Record<string, unknown>;
  attempts: number;
}

/**
 * Claims the next due job. Jobs left RUNNING by a crashed worker are requeued after
 * STALE_MINUTES. Runs on the worker's admin connection (it sees every tenant's queue);
 * the job itself then runs under its own tenant context.
 */
export async function claim(db: { $queryRawUnsafe<T>(q: string, ...v: unknown[]): Promise<T> }): Promise<ClaimedJob | null> {
  await db.$queryRawUnsafe(
    `UPDATE "Job" SET status = 'QUEUED', "lockedAt" = NULL WHERE status = 'RUNNING' AND "lockedAt" < ${NOW} - interval '${STALE_MINUTES} minutes'`,
  );
  const rows = await db.$queryRawUnsafe<ClaimedJob[]>(
    `UPDATE "Job" SET status = 'RUNNING', "lockedAt" = ${NOW}, attempts = attempts + 1, "updatedAt" = ${NOW}
     WHERE id = (SELECT id FROM "Job" WHERE status = 'QUEUED' AND "runAt" <= ${NOW} ORDER BY "runAt" FOR UPDATE SKIP LOCKED LIMIT 1)
     RETURNING id, "orgId", type, payload, attempts`,
  );
  return rows[0] ?? null;
}

export async function finish(
  db: { $executeRawUnsafe(q: string, ...v: unknown[]): Promise<number> },
  job: ClaimedJob,
  error?: { message: string; retryable: boolean },
) {
  if (!error) {
    await db.$executeRawUnsafe(`UPDATE "Job" SET status = 'DONE', error = NULL, "updatedAt" = ${NOW} WHERE id = $1`, job.id);
  } else if (error.retryable && job.attempts < MAX_ATTEMPTS) {
    const delay = 30 * 2 ** (job.attempts - 1); // 30s, 60s
    await db.$executeRawUnsafe(
      `UPDATE "Job" SET status = 'QUEUED', error = $2, "lockedAt" = NULL, "runAt" = ${NOW} + ($3 || ' seconds')::interval, "updatedAt" = ${NOW} WHERE id = $1`,
      job.id,
      error.message.slice(0, 1000),
      String(delay),
    );
  } else {
    await db.$executeRawUnsafe(`UPDATE "Job" SET status = 'FAILED', error = $2, "updatedAt" = ${NOW} WHERE id = $1`, job.id, error.message.slice(0, 1000));
  }
}
