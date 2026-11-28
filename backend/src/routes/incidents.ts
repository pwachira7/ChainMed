import {
  identities,
  userSelect,
  displayUser,
} from "../services/presentation.js";
import { incidentScope } from "./search.js";
import { Router } from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { db } from "../config/db.js";
import { authenticate, permit, wrap } from "../middleware/auth.js";
import { capture } from "../services/audit.js";
import { canReadIncident, transitions } from "../services/permissions.js";
import { canonical, HttpError, sha256 } from "../utils/security.js";
import type { Prisma, IncidentStatus } from "@prisma/client";
export const incidents = Router();
incidents.use(authenticate);
export const pageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().max(100).optional(),
});
const inputSchema = z
  .object({
    category: z.enum([
      "Medical emergency",
      "Safety concern",
      "Care assistance",
      "Welfare check",
      "Other",
    ]),
    description: z.string().trim().min(10).max(5000),
    location: z.string().trim().min(3).max(200),
    contact: z.string().trim().max(100).optional(),
    urgency: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  })
  .strict();
incidents.get(
  "/",
  permit("incident:read"),
  wrap(async (req, res) => {
    const { page, limit, q } = pageSchema.parse(req.query);
    const status = z
      .enum([
        "SUBMITTED",
        "UNDER_REVIEW",
        "ASSIGNED",
        "IN_PROGRESS",
        "RESOLVED",
        "CLOSED",
      ])
      .optional()
      .parse(req.query.status);
    const extra = z
      .object({
        incidentId: z.string().uuid().optional(),
        location: z.string().max(200).optional(),
        category: z.string().max(100).optional(),
      })
      .parse(req.query);
    const where: Prisma.IncidentWhereInput = {
      ...(extra.incidentId ? { id: extra.incidentId } : {}),
      ...(extra.location ? { location: extra.location } : {}),
      ...(extra.category ? { category: extra.category } : {}),
      ...(req.user!.role === "CITIZEN"
        ? { reporterId: req.user!.id }
        : req.user!.role === "STAFF"
          ? { assigneeId: req.user!.id }
          : {}),
      ...(status ? { status } : {}),
      ...(q
        ? {
            OR: [
              { reference: { contains: q, mode: "insensitive" } },
              { location: { contains: q, mode: "insensitive" } },
              { category: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const sort = z
      .enum(["newest", "oldest"])
      .default("newest")
      .parse(req.query.sort);
    const [data, total] = await Promise.all([
      db.incident.findMany({
        where,
        orderBy: { createdAt: sort === "newest" ? "desc" : "asc" },
        skip: (page - 1) * limit,
        take: limit,
        include: { assignee: { select: userSelect } },
      }),
      db.incident.count({ where }),
    ]);
    res.json({ data, pagination: { page, limit, total } });
  }),
);
incidents.post(
  "/",
  permit("incident:create"),
  wrap(async (req, res) => {
    const input = inputSchema.parse(req.body);
    const key = z.string().uuid().parse(req.headers["idempotency-key"]);
    const requestHash = sha256(canonical(input));
    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${req.user!.id + key})::bigint)`;
      const old = await tx.idempotencyKey.findUnique({
        where: { key: req.user!.id + ":" + key },
      });
      if (old) {
        if (old.requestHash !== requestHash)
          throw new HttpError(
            409,
            "Idempotency key reused with different input",
          );
        return tx.incident.findUniqueOrThrow({ where: { id: old.resourceId } });
      }
      const incident = await tx.incident.create({
        data: {
          ...input,
          reference:
            "CM-" +
            new Date().getUTCFullYear() +
            "-" +
            randomUUID().slice(0, 8).toUpperCase(),
          reporterId: req.user!.id,
          history: {
            create: {
              toStatus: "SUBMITTED",
              actorId: req.user!.id,
              actorRole: req.user!.role,
            },
          },
        },
      });
      await tx.idempotencyKey.create({
        data: {
          key: req.user!.id + ":" + key,
          userId: req.user!.id,
          requestHash,
          resourceId: incident.id,
        },
      });
      await capture(tx, {
        actor: req.user,
        action: "INCIDENT_CREATED",
        resourceType: "Incident",
        resourceId: incident.id,
        requestId: req.requestId,
        metadata: { reference: incident.reference, urgency: incident.urgency },
      });
      return incident;
    });
    res.status(201).json({ data: result });
  }),
);
incidents.get(
  "/summary",
  permit("incident:read"),
  wrap(async (req, res) => {
    const scope = incidentScope(req.user!);
    const [assigned, inProgress, awaiting, resolved] = await Promise.all([
      db.incident.count({ where: scope }),
      db.incident.count({ where: { ...scope, status: "IN_PROGRESS" } }),
      db.incident.count({
        where: {
          ...scope,
          status: { in: ["SUBMITTED", "UNDER_REVIEW", "ASSIGNED"] },
        },
      }),
      db.incident.count({
        where: {
          ...scope,
          status: { in: ["RESOLVED", "CLOSED"] },
          updatedAt: { gte: new Date(Date.now() - 7 * 86400000) },
        },
      }),
    ]);
    res.json({ data: { assigned, inProgress, awaiting, resolved } });
  }),
);
incidents.get(
  "/:id",
  permit("incident:read"),
  wrap(async (req, res) => {
    const incident = await db.incident.findUnique({
      where: { id: req.params.id },
      include: {
        assignee: { select: userSelect },
        history: { orderBy: { createdAt: "asc" } },
        assignments: { orderBy: { createdAt: "asc" } },
        notes: {
          orderBy: { createdAt: "asc" },
          include: { author: { select: userSelect } },
        },
      },
    });
    if (!incident) throw new HttpError(404, "Incident not found");
    if (!canReadIncident(req.user!, incident)) {
      await db.$transaction((tx) =>
        capture(tx, {
          actor: req.user,
          action: "ACCESS_DENIED",
          resourceType: "Incident",
          resourceId: incident.id,
          outcome: "DENIED",
          requestId: req.requestId,
        }),
      );
      req.denialCaptured = true;
      throw new HttpError(404, "Incident not found");
    }
    const people = await identities([
      ...incident.history.map((h) => h.actorId),
      ...incident.assignments.flatMap((a) => [
        a.assignedBy,
        a.staffId,
        a.previousStaffId,
      ]),
    ]);
    const enriched = {
      ...incident,
      assignee: displayUser(incident.assignee),
      notes: incident.notes.map((n) => ({
        ...n,
        author: displayUser(n.author),
      })),
      history: incident.history.map((h) => ({
        ...h,
        actor: people.get(h.actorId) ?? null,
      })),
      assignments: incident.assignments.map((a) => ({
        ...a,
        actor: people.get(a.assignedBy) ?? null,
        staff: people.get(a.staffId) ?? null,
        previousStaff: people.get(a.previousStaffId ?? "") ?? null,
      })),
    };
    res.json({
      data:
        req.user!.role === "CITIZEN"
          ? { ...enriched, notes: [], assignments: [] }
          : enriched,
    });
  }),
);
incidents.patch(
  "/:id",
  permit("incident:manage"),
  wrap(async (req, res) => {
    const input = z
      .object({
        reason: z.string().trim().min(10).max(500).optional(),
        version: z.number().int().min(0),
        status: z
          .enum([
            "SUBMITTED",
            "UNDER_REVIEW",
            "ASSIGNED",
            "IN_PROGRESS",
            "RESOLVED",
            "CLOSED",
          ])
          .optional(),
        assigneeId: z.string().uuid().optional(),
        urgency: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
      })
      .strict()
      .parse(req.body);
    const result = await db.$transaction(async (tx) => {
      const incident = await tx.incident.findUnique({
        where: { id: req.params.id },
      });
      if (!incident || !canReadIncident(req.user!, incident))
        throw new HttpError(404, "Incident not found");
      if (input.assigneeId && req.user!.role !== "ADMIN")
        throw new HttpError(403, "Only administrators assign staff");
      if (input.assigneeId) {
        const staff = await tx.user.findFirst({
          where: { id: input.assigneeId, role: "STAFF", active: true },
        });
        if (!staff) throw new HttpError(400, "Select active care staff");
        if (
          !["UNDER_REVIEW", "ASSIGNED", "IN_PROGRESS"].includes(incident.status)
        )
          throw new HttpError(400, "Review incident before assignment");
      }
      const next =
        input.status ??
        (input.assigneeId && incident.status === "UNDER_REVIEW"
          ? "ASSIGNED"
          : incident.status);
      if (
        next !== incident.status &&
        !transitions[incident.status].includes(next)
      )
        throw new HttpError(400, "Invalid incident status transition");
      if (next === "ASSIGNED" && !input.assigneeId && !incident.assigneeId)
        throw new HttpError(400, "Assign responsible staff first");
      if (
        incident.status === "RESOLVED" &&
        next === "IN_PROGRESS" &&
        !input.reason
      )
        throw new HttpError(
          400,
          "A documented reason is required to reopen an incident",
        );
      if (
        next === incident.status &&
        (!input.assigneeId || input.assigneeId === incident.assigneeId) &&
        (!input.urgency || input.urgency === incident.urgency)
      )
        throw new HttpError(409, "No incident changes to apply");
      const changed = await tx.incident.updateMany({
        where: { id: incident.id, version: input.version },
        data: {
          status: next as IncidentStatus,
          ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}),
          ...(input.urgency ? { urgency: input.urgency } : {}),
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1)
        throw new HttpError(409, "Incident changed; reload before updating");
      if (next !== incident.status)
        await tx.incidentStatusHistory.create({
          data: {
            incidentId: incident.id,
            fromStatus: incident.status,
            toStatus: next,
            actorId: req.user!.id,
            actorRole: req.user!.role,
            reason: input.reason,
          },
        });
      if (input.assigneeId)
        await tx.incidentAssignment.create({
          data: {
            incidentId: incident.id,
            staffId: input.assigneeId,
            assignedBy: req.user!.id,
            actorRole: req.user!.role,
            previousStaffId: incident.assigneeId,
          },
        });
      await capture(tx, {
        actor: req.user,
        action: input.assigneeId ? "INCIDENT_ASSIGNED" : "INCIDENT_UPDATED",
        resourceType: "Incident",
        resourceId: incident.id,
        requestId: req.requestId,
        metadata: {
          changeVersion: 1,
          reference: incident.reference,
          oldUrgency: incident.urgency,
          previousAssigneeId: incident.assigneeId,
          reason: input.reason ?? null,
          from: incident.status,
          to: next,
          assigneeId: input.assigneeId ?? incident.assigneeId,
          urgency: input.urgency ?? incident.urgency,
        },
      });
      return tx.incident.findUniqueOrThrow({ where: { id: incident.id } });
    });
    res.json({ data: result });
  }),
);
incidents.post(
  "/:id/notes",
  permit("incident:manage"),
  wrap(async (req, res) => {
    const { text } = z
      .object({ text: z.string().trim().min(3).max(3000) })
      .strict()
      .parse(req.body);
    const key = z
      .string()
      .uuid()
      .optional()
      .parse(req.headers["idempotency-key"]);
    const result = await db.$transaction(async (tx) => {
      const i = await tx.incident.findUnique({ where: { id: req.params.id } });
      if (!i || !canReadIncident(req.user!, i))
        throw new HttpError(404, "Incident not found");
      if (key) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${req.user!.id + key})::bigint)`;
        const prior = await tx.idempotencyKey.findUnique({
          where: { key: req.user!.id + ":" + key },
        });
        if (prior) {
          if (
            prior.requestHash !== sha256(canonical({ incidentId: i.id, text }))
          )
            throw new HttpError(
              409,
              "Idempotency key reused with different input",
            );
          return tx.operationalNote.findUniqueOrThrow({
            where: { id: prior.resourceId },
          });
        }
      }
      const note = await tx.operationalNote.create({
        data: { incidentId: i.id, authorId: req.user!.id, text },
      });
      if (key)
        await tx.idempotencyKey.create({
          data: {
            key: req.user!.id + ":" + key,
            userId: req.user!.id,
            requestHash: sha256(canonical({ incidentId: i.id, text })),
            resourceId: note.id,
          },
        });
      await capture(tx, {
        actor: req.user,
        action: "NOTE_ADDED",
        resourceType: "Incident",
        resourceId: i.id,
        requestId: req.requestId,
        metadata: { noteId: note.id, reference: i.reference },
      });
      return note;
    });
    res.status(201).json({ data: result });
  }),
);
