import { Prisma } from "@prisma/client";
import { db } from "../config/db.js";
export type Check = {
  eventId: string;
  result: string;
  detail: string;
  checkedAt: Date;
  runId: string;
};
// Read derived verification state without transferring every historical run payload.
export async function checks(ids?: string[], latest = true): Promise<Check[]> {
  if (ids?.length === 0) return [];
  return db.$queryRaw<Check[]>(Prisma.sql`
 SELECT ${latest ? Prisma.sql`DISTINCT ON (item->>'eventId')` : Prisma.empty}
 item->>'eventId' AS "eventId", item->>'result' AS result, item->>'detail' AS detail,
 run."completedAt" AS "checkedAt", run.id AS "runId"
 FROM "IntegrityVerificationRun" run
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(run.results)='array' THEN run.results ELSE '[]'::jsonb END) item
 WHERE run."completedAt" IS NOT NULL AND run.scope <> 'HASH_CHAIN'
 ${ids ? Prisma.sql`AND item->>'eventId' IN (${Prisma.join(ids)})` : Prisma.empty}
 ORDER BY ${latest ? Prisma.sql`item->>'eventId',` : Prisma.empty} run."completedAt" DESC, run."startedAt" DESC,run.id DESC
 `);
}
