import { roles, displayUser } from "../services/presentation.js";
import { pageSchema } from "./incidents.js";
import { Router } from "express";
import { z } from "zod";
import { db } from "../config/db.js";
import { authenticate, permit, wrap } from "../middleware/auth.js";
import { capture } from "../services/audit.js";
import { permissions } from "../services/permissions.js";
import { HttpError } from "../utils/security.js";
import { publicUser } from "./auth.js";
export const users = Router();
users.use(authenticate, permit("users:manage"));
users.get(
  "/",
  wrap(async (req, res) => {
    const { page, limit, q } = pageSchema.parse(req.query);
    const input = z
      .object({
        role: z.enum(["ADMIN", "STAFF", "AUDITOR", "CITIZEN"]).optional(),
        userId: z.string().uuid().optional(),
        active: z.enum(["true", "false"]).optional(),
      })
      .parse(req.query);
    const matchingRoles = q
      ? Object.entries(roles)
          .filter(([, v]) => v.toLowerCase().includes(q.toLowerCase()))
          .map(([k]) => k)
          .filter((k) => ["ADMIN", "STAFF", "AUDITOR", "CITIZEN"].includes(k))
      : [];
    const where: any = {
      ...(input.role ? { role: input.role } : {}),
      ...(input.userId ? { id: input.userId } : {}),
      ...(input.active ? { active: input.active === "true" } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { email: { contains: q, mode: "insensitive" } },
              { role: { in: matchingRoles } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      db.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.user.count({ where }),
    ]);
    res.json({
      data: data.map(publicUser),
      pagination: { page, limit, total },
    });
  }),
);
users.get("/permissions", (_req, res) => {
  res.json({ data: permissions });
});
users.patch(
  "/:id",
  wrap(async (req, res) => {
    const input = z
      .object({
        reason: z.string().trim().min(10).max(500),
        confirmAdmin: z.boolean().optional(),
        role: z.enum(["ADMIN", "STAFF", "AUDITOR", "CITIZEN"]).optional(),
        active: z.boolean().optional(),
      })
      .strict()
      .parse(req.body);
    if (req.params.id === req.user!.id)
      throw new HttpError(
        400,
        "An administrator cannot change their own role or disable their account",
      );
    const user = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(724022)`;
      const old = await tx.user.findUnique({ where: { id: req.params.id } });
      if (!old) throw new HttpError(404, "User not found");
      if ((input.role && input.role !== "STAFF") || input.active === false) {
        const open = await tx.incident.count({
          where: {
            assigneeId: old.id,
            status: { notIn: ["RESOLVED", "CLOSED"] },
          },
        });
        if (open)
          throw new HttpError(
            409,
            "Reassign active incidents before changing staff access",
          );
      }
      if (input.role === "ADMIN" && old.role !== "ADMIN" && !input.confirmAdmin)
        throw new HttpError(400, "Confirm administrator access explicitly");
      if (
        old.role === "ADMIN" &&
        old.active &&
        ((input.role && input.role !== "ADMIN") || input.active === false) &&
        (await tx.user.count({ where: { role: "ADMIN", active: true } })) <= 1
      )
        throw new HttpError(
          409,
          "The last active administrator must be retained",
        );
      const user = await tx.user.update({
        where: { id: old.id },
        data: { role: input.role, active: input.active },
      });
      await tx.session.updateMany({
        where: { userId: old.id },
        data: { revokedAt: new Date() },
      });
      await capture(tx, {
        actor: req.user,
        action: "USER_ACCESS_UPDATED",
        resourceType: "User",
        resourceId: old.id,
        requestId: req.requestId,
        metadata: {
          changeVersion: 1,
          oldRole: old.role,
          role: user.role,
          oldActive: old.active,
          active: user.active,
          reason: input.reason,
        },
      });
      return user;
    });
    res.json({ data: publicUser(user) });
  }),
);
export const staff = Router();
staff.use(authenticate, permit("users:manage"));
staff.get(
  "/",
  wrap(async (req, res) => {
    res.json({
      data: (
        await db.user.findMany({
          where: { role: "STAFF", active: true },
          select: { id: true, name: true, avatarKey: true },
        })
      ).map(displayUser),
    });
  }),
);
export const notifications = Router();
notifications.use(authenticate);
notifications.get(
  "/",
  wrap(async (req, res) => {
    const permitted =
      req.user!.role === "ADMIN" || req.user!.role === "AUDITOR";
    res.json({
      unreadCount: permitted
        ? await db.notification.count({
            where: { userId: req.user!.id, readAt: null },
          })
        : 0,
      data: await db.notification.findMany({
        where: {
          userId: req.user!.id,
          ...(req.user!.role === "ADMIN" || req.user!.role === "AUDITOR"
            ? {}
            : { id: "__no_permitted_findings__" }),
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    });
  }),
);
notifications.patch(
  "/read-all",
  wrap(async (req, res) => {
    await db.notification.updateMany({
      where: { userId: req.user!.id, readAt: null },
      data: { readAt: new Date() },
    });
    res.json({ data: { ok: true } });
  }),
);
notifications.patch(
  "/:id",
  wrap(async (req, res) => {
    const changed = await db.notification.updateMany({
      where: { id: req.params.id, userId: req.user!.id },
      data: { readAt: new Date() },
    });
    if (!changed.count) throw new HttpError(404, "Notification not found");
    res.json({ data: { ok: true } });
  }),
);
