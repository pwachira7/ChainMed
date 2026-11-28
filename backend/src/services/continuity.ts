import { db } from "../config/db.js";
import { capture, type Actor } from "./audit.js";
export function linkIssues(
  events: { id: string; digest: string; previousDigest: string | null }[],
) {
  return events.flatMap((event, index) =>
    event.previousDigest === (index ? events[index - 1].digest : null)
      ? []
      : [
          {
            eventId: event.id,
            result: "CHAIN_LINK_MISMATCH",
            detail:
              "Stored previous digest does not match the preceding record in timestamp/ID order. A missing record or changed link requires investigation.",
          },
        ],
  );
}
export async function verifyLinks(actor: Actor, requestId: string) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(724019)`;
    const events = await tx.auditEvent.findMany({
      orderBy: [{ timestamp: "asc" }, { id: "asc" }],
      select: { id: true, digest: true, previousDigest: true },
    });
    const issues = linkIssues(events);
    const run = await tx.integrityVerificationRun.create({
      data: {
        requestedBy: actor.id,
        scope: "HASH_CHAIN",
        completedAt: new Date(),
        results: [
          {
            eventId: "hash-chain",
            result: issues.length ? "BROKEN_LINKS" : "LINKS_MATCH",
            checked: events.length,
            detail: `${events.length} stored digest links checked in timestamp/ID order. This checks stored links, not individual payload hashes or blockchain confirmations. The audit event for this check is outside its scope.`,
          },
          ...issues,
        ],
      },
    });
    await capture(tx, {
      actor,
      action: "HASH_CHAIN_VERIFICATION",
      resourceType: "VerificationRun",
      resourceId: run.id,
      requestId,
      metadata: {
        scope: "HASH_CHAIN",
        checked: events.length,
        issues: issues.length,
      },
    });
    return run;
  });
}
