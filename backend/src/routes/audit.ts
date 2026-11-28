import { verifyLinks } from "../services/continuity.js";
import { checks } from "../services/checks.js";
import { env } from "../config/index.js";
import {
  actions,
  findingLabels,
  roles,
  identities,
  presentEvents,
} from "../services/presentation.js";
import { Router } from "express";
import { z } from "zod";
import PDFDocument from "pdfkit";
import type { Prisma } from "@prisma/client";
import { db } from "../config/db.js";
import { authenticate, permit, wrap } from "../middleware/auth.js";
import { capture } from "../services/audit.js";
import { verifyBatch } from "../services/verification.js";
import { Chain } from "../services/blockchain.js";
import { HttpError } from "../utils/security.js";
import { pageSchema } from "./incidents.js";
export const audit = Router();
audit.use(authenticate, permit("audit:read"));
async function filters(
  query: Record<string, unknown>,
): Promise<Prisma.AuditEventWhereInput> {
  const input = z
    .object({
      q: z.string().max(100).optional(),
      resourceId: z.string().max(100).optional(),
      verification: z.enum(["include", "exclude", "only"]).optional(),
      role: z.string().max(20).optional(),
      action: z.string().max(80).optional(),
      actorId: z.string().max(100).optional(),
      resourceType: z.string().max(80).optional(),
      from: z.string().datetime().optional(),
      to: z.string().datetime().optional(),
    })
    .parse(query);
  const matchingActors = input.q
    ? await db.user.findMany({
        where: { name: { contains: input.q, mode: "insensitive" } },
        select: { id: true },
      })
    : [];
  const matchingIncidents = input.q
    ? await db.incident.findMany({
        where: { reference: { contains: input.q, mode: "insensitive" } },
        select: { id: true },
      })
    : [];
  const actionKeys = input.q
    ? Object.entries(actions)
        .filter(([k, v]) =>
          (k + " " + v).toLowerCase().includes(input.q!.toLowerCase()),
        )
        .map(([k]) => k)
    : [];
  return {
    ...(input.verification === "exclude"
      ? {
          NOT: {
            action: {
              in: ["INTEGRITY_VERIFICATION", "HASH_CHAIN_VERIFICATION"],
            },
          },
        }
      : input.verification === "only"
        ? {
            AND: [
              {
                action: {
                  in: ["INTEGRITY_VERIFICATION", "HASH_CHAIN_VERIFICATION"],
                },
              },
            ],
          }
        : {}),
    ...(input.resourceId ? { resourceId: input.resourceId } : {}),
    ...(input.q
      ? {
          OR: [
            { id: { contains: input.q, mode: "insensitive" } },
            { actorId: { in: matchingActors.map((u) => u.id) } },
            { resourceId: { in: matchingIncidents.map((i) => i.id) } },
            { action: { in: actionKeys } },
            { action: { contains: input.q, mode: "insensitive" } },
            { resourceId: { contains: input.q } },
          ],
        }
      : {}),
    ...(input.role ? { actorRole: input.role } : {}),
    ...(input.action ? { action: input.action } : {}),
    ...(input.actorId ? { actorId: input.actorId } : {}),
    ...(input.resourceType ? { resourceType: input.resourceType } : {}),
    ...(input.from || input.to
      ? {
          timestamp: {
            ...(input.from ? { gte: new Date(input.from) } : {}),
            ...(input.to ? { lte: new Date(input.to) } : {}),
          },
        }
      : {}),
  };
}
async function auditWhere(
  query: Record<string, unknown>,
): Promise<Prisma.AuditEventWhereInput> {
  let where = await filters(query);
  const integrity = z
    .enum([
      "NOT_CHECKED",
      "VERIFIED",
      "HASH_MISMATCH",
      "MISSING_BLOCKCHAIN_ANCHOR",
      "PENDING_CONFIRMATION",
      "MISSING_OFF_CHAIN_RECORD",
      "VERIFICATION_ERROR",
    ])
    .optional()
    .parse(query.integrity);
  if (integrity) {
    const latest = new Map((await checks()).map((r) => [r.eventId, r.result]));
    where = {
      AND: [
        where,
        {
          id: {
            ...(integrity === "NOT_CHECKED"
              ? { notIn: [...latest.keys()] }
              : {
                  in: [...latest]
                    .filter(([, v]) => v === integrity)
                    .map(([k]) => k),
                }),
          },
        },
      ],
    };
  }

  return where;
}
audit.get(
  "/summary",
  wrap(async (req, res) => {
    const [
      events,
      confirmed,
      pending,
      failed,
      alerts,
      latestRun,
      latestChainRun,
    ] = await Promise.all([
      db.auditEvent.count(),
      db.blockchainAnchor.count({ where: { status: "CONFIRMED" } }),
      db.blockchainAnchor.count({
        where: { status: { in: ["PENDING", "SUBMITTED"] } },
      }),
      db.blockchainAnchor.count({ where: { status: "FAILED" } }),
      db.integrityVerificationFinding.count({
        where: { status: { in: ["OPEN", "ACKNOWLEDGED"] } },
      }),
      db.integrityVerificationRun.findFirst({
        orderBy: { startedAt: "desc" },
        where: { scope: "FULL" },
      }),
      db.integrityVerificationRun.findFirst({
        where: { scope: "HASH_CHAIN" },
        orderBy: { completedAt: "desc" },
      }),
    ]);
    res.json({
      data: {
        events,
        confirmed,
        pending,
        failed,
        alerts,
        latestRun,
        latestChainRun,
      },
    });
  }),
);
audit.get(
  "/",
  wrap(async (req, res) => {
    const { page, limit } = pageSchema.parse(req.query);
    const where = await auditWhere(req.query);
    const sort = z
      .enum(["newest", "oldest"])
      .default("newest")
      .parse(req.query.sort);
    const [events, total] = await Promise.all([
      db.auditEvent.findMany({
        where,
        orderBy: { timestamp: sort === "newest" ? "desc" : "asc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.auditEvent.count({ where }),
    ]);
    const verification = new Map(
      (await checks(events.map((e) => e.id))).map((r) => [r.eventId, r.result]),
    );
    const anchors = await db.blockchainAnchor.findMany({
      where: { eventId: { in: events.map((e) => e.id) } },
    });
    const findings = await db.integrityVerificationFinding.findMany({
      where: { eventId: { in: events.map((e) => e.id) } },
      orderBy: { detectedAt: "desc" },
    });
    res.json({
      data: (await presentEvents(events)).map((e) => ({
        ...e,
        integrity: verification.get(e.id) ?? "NOT_CHECKED",
        anchor: anchors.find((a) => a.eventId === e.id) ?? null,
        finding: findings.find((f) => f.eventId === e.id) ?? null,
      })),
      pagination: { page, limit, total },
    });
  }),
);
audit.post(
  "/verify-chain",
  permit("audit:verify"),
  wrap(async (req, res) => {
    res.json({ data: await verifyLinks(req.user!, req.requestId) });
  }),
);
audit.post(
  "/verify",
  permit("audit:verify"),
  wrap(async (req, res) => {
    const { ids } = z
      .object({ ids: z.array(z.string().uuid()).min(1).max(100).optional() })
      .strict()
      .parse(req.body);
    res.json({
      data: await verifyBatch(
        req.user,
        ids,
        undefined,
        undefined,
        req.requestId,
      ),
    });
  }),
);
audit.get(
  "/reports/:format",
  permit("report:read"),
  wrap(async (req, res) => {
    const format = z.enum(["csv", "pdf"]).parse(req.params.format);
    const events = await db.auditEvent.findMany({
      where: await auditWhere(req.query),
      orderBy: { timestamp: "desc" },
      take: 5000,
    });
    await db.$transaction((tx) =>
      capture(tx, {
        actor: req.user,
        action: "REPORT_EXPORTED",
        resourceType: "AuditReport",
        resourceId: req.requestId,
        requestId: req.requestId,
        metadata: { format, count: events.length },
      }),
    );
    const rows = events.map((e) => [
      e.id,
      e.timestamp.toISOString(),
      e.actorRole,
      e.action,
      e.resourceType,
      e.resourceId,
      e.outcome,
      e.digest,
    ]);
    const headers = [
      "Event ID",
      "Timestamp",
      "Role",
      "Action",
      "Resource",
      "Resource ID",
      "Outcome",
      "SHA-256",
    ];
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="chainmed-audit.${format}"`,
    );
    if (format === "csv") {
      const csv = (value: string) =>
        '"' + value.replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""') + '"';
      res
        .type("text/csv")
        .send(
          [headers, ...rows].map((row) => row.map(csv).join(",")).join("\r\n"),
        );
    } else {
      res.type("application/pdf");
      const doc = new PDFDocument({ margin: 40 });
      doc.pipe(res);
      doc.fontSize(20).text("ChainMed | Audit evidence report");
      doc
        .fontSize(10)
        .text(
          `Generated ${new Date().toISOString()} | ${events.length} events | Maximum 5000 per export`,
        );
      doc.moveDown();
      for (const row of rows) {
        if (doc.y > 680) doc.addPage();
        doc
          .fontSize(9)
          .text(`${row[1]} • ${row[2]} • ${row[3]}`)
          .text(`Event ${row[0]} | ${row[6]}`)
          .text(`SHA-256 ${row[7]}`)
          .moveDown();
      }
      doc.end();
    }
  }),
);
audit.get(
  "/runs/:id",
  wrap(async (req, res) => {
    const run = await db.integrityVerificationRun.findUnique({
      where: { id: req.params.id },
    });
    if (!run) throw new HttpError(404, "Verification run not found");
    const people = await identities([run.requestedBy]);
    res.json({
      data: { ...run, requester: people.get(run.requestedBy ?? "") ?? null },
    });
  }),
);
audit.get(
  "/:id",
  wrap(async (req, res) => {
    const event = await db.auditEvent.findUnique({
      where: { id: req.params.id },
    });
    if (!event) throw new HttpError(404, "Audit event not found");
    let commitment: unknown;
    try {
      const chain = new Chain();
      await chain.ready();
      commitment = await chain.get(event.id);
    } catch {
      commitment = { error: "Blockchain unavailable; retry later" };
    }
    const [anchor, findings] = await Promise.all([
      db.blockchainAnchor.findUnique({ where: { eventId: event.id } }),
      db.integrityVerificationFinding.findMany({
        where: { eventId: event.id },
        orderBy: { detectedAt: "desc" },
      }),
    ]);
    const verificationHistory = await checks([event.id], false);
    res.json({
      data: {
        ...(await presentEvents([event]))[0],
        anchor,
        commitment,
        findings,
        verificationHistory,
        network: {
          designation: env.CHAIN_ID === 31337 ? "Local" : "Configured network",
          name:
            env.CHAIN_ID === 31337 ? "Local Ethereum" : "Ethereum-compatible",
          chainId: env.CHAIN_ID,
          contractAddress: env.CONTRACT_ADDRESS,
        },
      },
    });
  }),
);
export const findings = Router();
findings.use(authenticate, permit("audit:read"));
findings.get(
  "/",
  wrap(async (req, res) => {
    const { page, limit } = pageSchema.parse(req.query);
    const status = z
      .enum(["OPEN", "ACKNOWLEDGED", "CLOSED", "FALSE_ALARM"])
      .optional()
      .parse(req.query.status);
    const input = z
      .object({
        q: z.string().max(100).optional(),
        findingId: z.string().uuid().optional(),
        result: z.string().max(80).optional(),
      })
      .parse(req.query);
    const where = {
      ...(status ? { status } : {}),
      ...(input.findingId ? { id: input.findingId } : {}),
      ...(input.result ? { result: input.result } : {}),
      ...(input.q
        ? {
            OR: [
              { eventId: { contains: input.q, mode: "insensitive" as const } },
              { detail: { contains: input.q, mode: "insensitive" as const } },
              {
                result: {
                  in: Object.entries(findingLabels)
                    .filter(([k, v]) =>
                      (k + " " + v)
                        .toLowerCase()
                        .includes(input.q!.toLowerCase()),
                    )
                    .map(([k]) => k),
                },
              },
              {
                result: {
                  contains: input.q.replaceAll(" ", "_"),
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      db.integrityVerificationFinding.findMany({
        where,
        orderBy: { detectedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.integrityVerificationFinding.count({ where }),
    ]);
    const people = await identities(
      data.flatMap((f) =>
        (Array.isArray(f.notes) ? f.notes : []).map((n: any) => n?.actorId),
      ),
    );
    const latestChecks = new Map(
      (await checks(data.map((f) => f.eventId))).map((c) => [c.eventId, c]),
    );
    const enriched = await Promise.all(
      data.map(async (f) => {
        const latest = latestChecks.get(f.eventId) ?? null;
        const event = await db.auditEvent.findUnique({
          where: { id: f.eventId },
        });
        return {
          ...f,
          event: event ? (await presentEvents([event]))[0] : null,
          latestCheck: latest,
          notes: (Array.isArray(f.notes) ? f.notes : []).map((n: any) => ({
            ...n,
            reviewer: people.get(n.actorId) ?? null,
          })),
        };
      }),
    );
    res.json({ data: enriched, pagination: { page, limit, total } });
  }),
);
findings.patch(
  "/:id",
  permit("finding:manage"),
  wrap(async (req, res) => {
    const input = z
      .object({
        status: z.enum(["ACKNOWLEDGED", "CLOSED", "FALSE_ALARM"]),
        note: z.string().trim().min(10).max(3000),
      })
      .strict()
      .parse(req.body);
    if (req.user!.role !== "AUDITOR" && input.status !== "ACKNOWLEDGED")
      throw new HttpError(
        403,
        "Only auditors may close integrity investigations",
      );
    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(724021)`;
      const f = await tx.integrityVerificationFinding.findUnique({
        where: { id: req.params.id },
      });
      if (!f) throw new HttpError(404, "Finding not found");
      if (["CLOSED", "FALSE_ALARM"].includes(f.status))
        throw new HttpError(409, "Investigation is already closed");
      const notes = Array.isArray(f.notes) ? f.notes : [];
      const updated = await tx.integrityVerificationFinding.update({
        where: { id: f.id },
        data: {
          status: input.status,
          notes: [
            ...notes,
            {
              actorId: req.user!.id,
              actorRole: req.user!.role,
              timestamp: new Date().toISOString(),
              text: input.note,
              status: input.status,
            },
          ],
        },
      });
      await capture(tx, {
        actor: req.user,
        action: "INVESTIGATION_UPDATED",
        resourceType: "Finding",
        resourceId: f.id,
        requestId: req.requestId,
        metadata: {
          oldStatus: f.status,
          status: input.status,
          changeVersion: 1,
        },
      });
      return updated;
    });
    res.json({ data: result });
  }),
);

findings.post(
  "/:id/recheck",
  permit("audit:verify"),
  wrap(async (req, res) => {
    const finding = await db.integrityVerificationFinding.findUnique({
      where: { id: req.params.id },
    });
    if (!finding) throw new HttpError(404, "Finding not found");
    res.json({
      data: await verifyBatch(
        req.user,
        finding.eventId === "infrastructure" ? undefined : [finding.eventId],
        undefined,
        undefined,
        req.requestId,
      ),
    });
  }),
);
