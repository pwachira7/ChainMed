import { Router } from "express";
import { z } from "zod";
import { db } from "../config/db.js";
import { authenticate, wrap } from "../middleware/auth.js";
import { allowed } from "../services/permissions.js";
import {
  actions,
  roles,
  readable,
  findingLabels,
} from "../services/presentation.js";
import { HttpError } from "../utils/security.js";
export const search = Router();
search.use(authenticate);
export const incidentScope = (user: { id: string; role: string }) =>
  user.role === "CITIZEN"
    ? { reporterId: user.id }
    : user.role === "STAFF"
      ? { assigneeId: user.id }
      : {};
search.get(
  "/options",
  wrap(async (req, res) => {
    res.json({ data: { actions, roles } });
  }),
);
search.get(
  "/suggestions",
  wrap(async (req, res) => {
    const { context, q } = z
      .object({
        context: z.enum(["audit", "incidents", "users", "findings"]),
        q: z.string().trim().max(100),
      })
      .parse(req.query);
    const permission =
      context === "incidents"
        ? "incident:read"
        : context === "users"
          ? "users:manage"
          : "audit:read";
    if (!allowed(req.user!.role, permission))
      throw new HttpError(403, "Permission denied");
    if (q.length < 2) {
      res.json({ data: [] });
      return;
    }
    const contains = { contains: q, mode: "insensitive" as const };
    const suggestions: {
      type: string;
      label: string;
      field: string;
      value: string;
    }[] = [];
    if (context === "audit" || context === "users") {
      const actorIds =
        context === "audit"
          ? (
              await db.auditEvent.findMany({
                where: { actorId: { not: null } },
                select: { actorId: true },
                distinct: ["actorId"],
              })
            ).map((e) => e.actorId!)
          : [];
      const users = await db.user.findMany({
        where:
          context === "audit"
            ? { id: { in: actorIds }, name: contains }
            : { OR: [{ name: contains }, { email: contains }] },
        select: { id: true, name: true },
        take: 8,
        orderBy: { name: "asc" },
      });
      suggestions.push(
        ...users.map((u) => ({
          type: context === "audit" ? "Actor" : "Team member",
          label: u.name,
          field: context === "audit" ? "actorId" : "userId",
          value: u.id,
        })),
      );
    }
    if (context === "audit")
      suggestions.push(
        ...Object.entries(actions)
          .filter(([k, v]) =>
            (k + " " + v).toLowerCase().includes(q.toLowerCase()),
          )
          .map(([value, label]) => ({
            type: "Action",
            label,
            field: "action",
            value,
          })),
      );
    if (context === "audit" || context === "incidents") {
      const records = await db.incident.findMany({
        where: {
          ...(context === "incidents" ? incidentScope(req.user!) : {}),
          OR:
            context === "audit"
              ? [{ reference: contains }]
              : [
                  { reference: contains },
                  { category: contains },
                  { location: contains },
                ],
        },
        select: { id: true, reference: true, category: true, location: true },
        take: 10,
        orderBy: { createdAt: "desc" },
      });
      for (const i of records) {
        if (
          context === "incidents" &&
          i.category.toLowerCase().includes(q.toLowerCase())
        )
          suggestions.push({
            type: "Category",
            label: i.category,
            field: "category",
            value: i.category,
          });
        suggestions.push({
          type: "Incident",
          label:
            context === "audit"
              ? i.reference
              : `${i.reference} · ${i.category}`,
          field: context === "audit" ? "resourceId" : "incidentId",
          value: i.id,
        });
        if (
          context === "incidents" &&
          i.location.toLowerCase().includes(q.toLowerCase())
        )
          suggestions.push({
            type: "Location",
            label: i.location,
            field: "location",
            value: i.location,
          });
      }
    }
    if (context === "findings") {
      const matches = Object.entries(findingLabels).filter(([key, label]) =>
        (key + " " + label).toLowerCase().includes(q.toLowerCase()),
      );
      suggestions.push(
        ...matches.map(([value, label]) => ({
          type: "Finding type",
          label,
          field: "result",
          value,
        })),
      );
      const found = await db.integrityVerificationFinding.findMany({
        where: {
          OR: [
            { eventId: contains },
            { detail: contains },
            { result: contains },
            { result: { in: matches.map(([key]) => key) } },
          ],
        },
        select: { id: true, result: true, eventId: true },
        take: 8,
      });
      suggestions.push(
        ...found.map((f) => ({
          type: "Finding",
          label: `${readable(f.result)} · ${f.eventId}`,
          field: "findingId",
          value: f.id,
        })),
      );
    }
    res.json({
      data: suggestions
        .filter(
          (v, i, a) =>
            a.findIndex((x) => x.field === v.field && x.value === v.value) ===
            i,
        )
        .slice(0, 16),
    });
  }),
);
