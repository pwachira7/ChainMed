import { beforeAll, afterAll, describe, it, expect } from "vitest";
import supertest from "supertest";
import bcrypt from "bcryptjs";
import { createRequire } from "node:module";
const sharp = createRequire(
  new URL("../../backend/package.json", import.meta.url),
)("sharp");
import { randomUUID } from "node:crypto";
import { app } from "../../backend/src/app.js";
import { db } from "../../backend/src/config/db.js";
import {
  capture,
  auditPayload,
  approvedMetadata,
} from "../../backend/src/services/audit.js";
import { canonical, sha256 } from "../../backend/src/utils/security.js";
import {
  verifyBatch,
  verifyEvent,
} from "../../backend/src/services/verification.js";
import { presentEvents } from "../../backend/src/services/presentation.js";
import { anchorOnce } from "../../backend/src/workers/anchor.js";
import { Chain } from "../../backend/src/services/blockchain.js";
const api = supertest(app);
const users: any = {};
const headers: any = {};
const suffix = randomUUID().slice(0, 8);
let incident: any;
let finding: any;
let eventId: string;
beforeAll(async () => {
  if (
    !process.env.DATABASE_URL?.includes("chainmed_test_") ||
    !process.env.RPC_URL?.includes(":28545")
  )
    throw new Error("Refusing to use original data/chain");
  const password = "Isolated-test-" + suffix;
  const hash = await bcrypt.hash(password, 12);
  for (const role of [
    "ADMIN",
    "AUDITOR",
    "STAFF",
    "CITIZEN",
    "OTHER",
  ] as const) {
    users[role] = await db.user.create({
      data: {
        email: role.toLowerCase() + suffix + "@chainmed.demo",
        name:
          role === "STAFF"
            ? "Jamie Isolated " + suffix
            : "Fictional " + role + " " + suffix,
        role: role === "OTHER" ? "CITIZEN" : role,
        passwordHash: hash,
      },
    });
    const r = await api
      .post("/api/auth/login")
      .send({ email: users[role].email, password });
    expect(r.status).toBe(200);
    headers[role] = { Authorization: "Bearer " + r.body.data.accessToken };
  }
  const r = await api
    .post("/api/incidents")
    .set(headers.CITIZEN)
    .set("Idempotency-Key", randomUUID())
    .send({
      category: "Welfare check",
      location: "Fictional Hidden Hub " + suffix,
      description: "A fictional care request for isolated testing.",
      urgency: "MEDIUM",
    });
  expect(r.status).toBe(201);
  incident = r.body.data;
  eventId = (
    await db.auditEvent.findFirstOrThrow({
      where: { resourceId: incident.id, action: "INCIDENT_CREATED" },
    })
  ).id;
});
afterAll(() => db.$disconnect());
describe.sequential("local improvements security and evidence", () => {
  it("searches the full dataset using readable actions and typed authorised suggestions", async () => {
    for (let i = 0; i < 23; i++)
      await db.$transaction((tx) =>
        capture(tx, {
          actor: users.STAFF,
          action: "LOGOUT",
          resourceType: "Session",
          resourceId: randomUUID(),
        }),
      );
    const first = await api
      .get("/api/audit?q=Logout&limit=20")
      .set(headers.AUDITOR);
    const second = await api
      .get("/api/audit?q=lOgOuT&limit=20&page=2")
      .set(headers.AUDITOR);
    expect(first.status).toBe(200);
    expect(first.body.pagination.total).toBeGreaterThanOrEqual(23);
    expect(second.body.data.length).toBeGreaterThan(0);
    expect(first.body.data.every((e: any) => e.action === "LOGOUT")).toBe(true);
    const sug = await api
      .get("/api/search/suggestions?context=audit&q=log")
      .set(headers.AUDITOR);
    expect(
      sug.body.data.some(
        (s: any) => s.value === "LOGOUT" && s.type === "Action",
      ),
    ).toBe(true);
    const jam = await api
      .get("/api/search/suggestions?context=audit&q=Jamie")
      .set(headers.AUDITOR);
    expect(
      jam.body.data.some(
        (s: any) => s.value === users.STAFF.id && s.type === "Actor",
      ),
    ).toBe(true);
    const scoped = await api
      .get("/api/audit?action=LOGOUT&actorId=" + users.STAFF.id + "&role=STAFF")
      .set(headers.AUDITOR);
    expect(scoped.body.pagination.total).toBe(23);
    expect(
      (
        await api
          .get("/api/audit?verification=only&action=LOGOUT")
          .set(headers.AUDITOR)
      ).body.pagination.total,
    ).toBe(0);
    const excluded = await api
      .get("/api/audit?verification=exclude")
      .set(headers.AUDITOR);
    expect(
      excluded.body.data.every(
        (e: any) => e.action !== "INTEGRITY_VERIFICATION",
      ),
    ).toBe(true);
  });
  it("does not leak incidents, identities or counts through suggestions or scoped filters", async () => {
    expect(
      (
        await api
          .get("/api/search/suggestions?context=audit&q=Jam")
          .set(headers.CITIZEN)
      ).status,
    ).toBe(403);
    expect(
      (
        await api
          .get("/api/search/suggestions?context=users&q=Jam")
          .set(headers.STAFF)
      ).status,
    ).toBe(403);
    for (const role of ["OTHER", "STAFF"]) {
      const sug = await api
        .get(
          "/api/search/suggestions?context=incidents&q=" +
            encodeURIComponent("Hidden Hub " + suffix),
        )
        .set(headers[role]);
      expect(sug.body.data).toEqual([]);
      const list = await api
        .get("/api/incidents?incidentId=" + incident.id)
        .set(headers[role]);
      expect(list.body.data).toEqual([]);
      expect(list.body.pagination.total).toBe(0);
    }
    const auditorLocation = await api
      .get(
        "/api/search/suggestions?context=audit&q=" +
          encodeURIComponent("Hidden Hub " + suffix),
      )
      .set(headers.AUDITOR);
    expect(auditorLocation.body.data).toEqual([]);
    const auditorReference = await api
      .get("/api/search/suggestions?context=audit&q=" + incident.reference)
      .set(headers.AUDITOR);
    expect(
      auditorReference.body.data.every(
        (s: any) => s.label === incident.reference,
      ),
    ).toBe(true);
    const own = await api
      .get("/api/search/suggestions?context=incidents&q=" + incident.reference)
      .set(headers.CITIZEN);
    expect(own.body.data.some((s: any) => s.value === incident.id)).toBe(true);
  });
  it("offers scoped categories and locations and applies their exact filters with stable sorting", async () => {
    const category = await api
      .get("/api/search/suggestions?context=incidents&q=Welfare")
      .set(headers.CITIZEN);
    expect(
      category.body.data.some(
        (s: any) =>
          s.type === "Category" &&
          s.field === "category" &&
          s.value === "Welfare check",
      ),
    ).toBe(true);
    const byCategory = await api
      .get("/api/incidents?category=Welfare%20check")
      .set(headers.CITIZEN);
    expect(byCategory.body.data.some((i: any) => i.id === incident.id)).toBe(
      true,
    );
    expect(
      byCategory.body.data.every((i: any) => i.category === "Welfare check"),
    ).toBe(true);
    const location = await api
      .get(
        "/api/search/suggestions?context=incidents&q=" +
          encodeURIComponent("Hidden Hub " + suffix),
      )
      .set(headers.CITIZEN);
    expect(
      location.body.data.some(
        (s: any) => s.type === "Location" && s.value === incident.location,
      ),
    ).toBe(true);
    const newest = await api
      .get(
        "/api/audit?action=LOGOUT&actorId=" + users.STAFF.id + "&sort=newest",
      )
      .set(headers.AUDITOR);
    const oldest = await api
      .get(
        "/api/audit?action=LOGOUT&actorId=" + users.STAFF.id + "&sort=oldest",
      )
      .set(headers.AUDITOR);
    expect(newest.body.data.map((e: any) => e.timestamp)).toEqual(
      [...newest.body.data]
        .sort((a: any, b: any) => b.timestamp.localeCompare(a.timestamp))
        .map((e: any) => e.timestamp),
    );
    expect(oldest.body.data.map((e: any) => e.timestamp)).toEqual(
      [...oldest.body.data]
        .sort((a: any, b: any) => a.timestamp.localeCompare(b.timestamp))
        .map((e: any) => e.timestamp),
    );
    expect(newest.body.data[0].id).not.toBe(oldest.body.data[0].id);
  });
  it("keeps legacy hashes and unknown attribution honest while using current display names", async () => {
    const legacy = {
      id: randomUUID(),
      timestamp: new Date(),
      actorId: null,
      actorRole: "ANONYMOUS",
      action: "INTEGRITY_VERIFICATION",
      resourceType: "VerificationRun",
      resourceId: randomUUID(),
      outcome: "SUCCESS",
      requestId: randomUUID(),
      metadata: { checked: 1 },
      previousDigest: null,
    };
    const payload = canonical(auditPayload(legacy));
    const before = sha256(payload);
    const display = (await presentEvents([legacy]))[0];
    expect(display.actorName).toBe("Actor not recorded");
    expect(sha256(canonical(auditPayload(legacy)))).toBe(before);
    const event = await db.auditEvent.findUniqueOrThrow({
      where: { id: eventId },
    });
    const fingerprint = event.digest;
    await db.user.update({
      where: { id: users.CITIZEN.id },
      data: { name: "Current fictional name" },
    });
    expect((await presentEvents([event]))[0].actorName).toBe(
      "Current fictional name",
    );
    expect(
      (await db.auditEvent.findUniqueOrThrow({ where: { id: eventId } }))
        .digest,
    ).toBe(fingerprint);
    expect(
      approvedMetadata({
        password: "secret",
        token: "secret",
        privateKey: "secret",
        urgency: "HIGH",
      }),
    ).toEqual({ urgency: "HIGH" });
  });
  it("validates photos, re-encodes them, enforces ownership and leaves past evidence untouched", async () => {
    const before = await db.auditEvent.findUniqueOrThrow({
      where: { id: eventId },
    });
    const png = await sharp({
      create: { width: 32, height: 32, channels: 3, background: "#228877" },
    })
      .png()
      .toBuffer();
    const uploaded = await api
      .put("/api/auth/photo")
      .set(headers.CITIZEN)
      .send({ image: png.toString("base64") });
    expect(uploaded.status).toBe(200);
    const url = "/api" + uploaded.body.data.avatarUrl;
    const read = await api.get(url).set(headers.CITIZEN);
    expect(read.status).toBe(200);
    expect(read.body.data.src).toMatch(/^data:image\/jpeg;base64,/);
    expect((await api.get(url).set(headers.OTHER)).status).toBe(404);
    expect(
      (
        await api
          .put("/api/auth/photo")
          .set(headers.CITIZEN)
          .send({
            image: Buffer.from('<svg onload="alert(1)"></svg>').toString(
              "base64",
            ),
          })
      ).status,
    ).toBe(400);
    const huge = await sharp({
      create: { width: 4097, height: 2, channels: 3, background: "#fff" },
    })
      .png()
      .toBuffer();
    expect(
      (
        await api
          .put("/api/auth/photo")
          .set(headers.CITIZEN)
          .send({ image: huge.toString("base64") })
      ).status,
    ).toBe(400);
    expect(
      (
        await api
          .put("/api/auth/photo")
          .set(headers.CITIZEN)
          .send({ image: Buffer.alloc(2097153).toString("base64") })
      ).status,
    ).toBe(400);
    expect(
      (
        await api
          .put("/api/auth/photo")
          .set(headers.CITIZEN)
          .send({ image: png.toString("base64") })
      ).status,
    ).toBe(200);
    expect(
      (await api.delete("/api/auth/photo").set(headers.CITIZEN)).body.data
        .avatarUrl,
    ).toBeNull();
    expect((await api.get(url).set(headers.CITIZEN)).status).toBe(404);
    expect(
      (await db.auditEvent.findUniqueOrThrow({ where: { id: eventId } }))
        .canonicalPayload,
    ).toBe(before.canonicalPayload);
  });
  it("enforces assignment, records before/after changes and requires reopening reasons", async () => {
    const update = async (body: any, role = "ADMIN") =>
      api
        .patch("/api/incidents/" + incident.id)
        .set(headers[role])
        .send(body);
    expect((await update({ version: 0, status: "UNDER_REVIEW" })).status).toBe(
      200,
    );
    expect(
      (await update({ version: 1, assigneeId: users.STAFF.id })).status,
    ).toBe(200);
    expect(
      (
        await update(
          { version: 2, status: "IN_PROGRESS", urgency: "HIGH" },
          "STAFF",
        )
      ).status,
    ).toBe(200);
    expect(
      (await update({ version: 3, status: "RESOLVED" }, "STAFF")).status,
    ).toBe(200);
    expect(
      (await update({ version: 4, status: "IN_PROGRESS" }, "STAFF")).status,
    ).toBe(400);
    expect(
      (
        await update(
          {
            version: 4,
            status: "IN_PROGRESS",
            reason: "Fictional follow-up response required",
          },
          "STAFF",
        )
      ).status,
    ).toBe(200);
    expect(
      (await update({ version: 4, status: "RESOLVED" }, "STAFF")).status,
    ).toBe(409);
    const history = await api
      .get("/api/incidents/" + incident.id)
      .set(headers.ADMIN);
    expect(history.body.data.history.at(-1).actor.id).toBe(users.STAFF.id);
    expect(history.body.data.history.at(-1).reason).toContain("follow-up");
    const evt = await db.auditEvent.findFirstOrThrow({
      where: {
        resourceId: incident.id,
        metadata: { path: ["oldUrgency"], equals: "MEDIUM" },
      },
      orderBy: { timestamp: "desc" },
    });
    const display = (await presentEvents([evt]))[0];
    expect(display.summary).toContain("Medium to High");
  });
  it("attributes user/system/unauthenticated actions and verifies old and new metadata on the real isolated chain", async () => {
    const userRun = await api
      .post("/api/audit/verify")
      .set(headers.AUDITOR)
      .send({ ids: [eventId] });
    expect(userRun.status).toBe(200);
    const evt = await db.auditEvent.findFirstOrThrow({
      where: { resourceId: userRun.body.data.id },
    });
    expect(evt.actorId).toBe(users.AUDITOR.id);
    expect(evt.actorRole).toBe("AUDITOR");
    const sys = await verifyBatch(
      undefined,
      [eventId],
      undefined,
      "Isolated scheduled verifier",
    );
    const system = await db.auditEvent.findFirstOrThrow({
      where: { resourceId: sys.id },
    });
    expect(system.actorRole).toBe("SYSTEM");
    expect((await presentEvents([system]))[0].actorExplanation).toContain(
      "Isolated scheduled verifier",
    );
    const unauth = await api
      .post("/api/auth/login")
      .send({ email: "absent@chainmed.demo", password: "wrong" });
    expect(unauth.status).toBe(401);
    expect(
      (
        await db.auditEvent.findFirstOrThrow({
          where: { action: "LOGIN_FAILED" },
          orderBy: { timestamp: "desc" },
        })
      ).actorRole,
    ).toBe("UNAUTHENTICATED");
    for (
      let i = 0;
      i < 15 &&
      (await db.blockchainAnchor.count({
        where: { status: { not: "CONFIRMED" } },
      }));
      i++
    )
      await anchorOnce();
    const chain = new Chain();
    await chain.ready();
    expect((await verifyEvent(eventId, chain)).result).toBe("VERIFIED");
    expect((await verifyEvent(evt.id, chain)).result).toBe("VERIFIED");
  });
  it("rechecks a missing row, preserves findings and restricts closure to auditors", async () => {
    const missing = randomUUID();
    const run = await verifyBatch(users.AUDITOR, [missing]);
    expect(run.results[0].result).toBe("MISSING_OFF_CHAIN_RECORD");
    finding = await db.integrityVerificationFinding.findFirstOrThrow({
      where: { eventId: missing },
    });
    expect(
      (
        await api
          .patch("/api/findings/" + finding.id)
          .set(headers.ADMIN)
          .send({
            status: "CLOSED",
            note: "An administrator must not close this finding.",
          })
      ).status,
    ).toBe(403);
    expect(
      (
        await api
          .patch("/api/findings/" + finding.id)
          .set(headers.ADMIN)
          .send({
            status: "ACKNOWLEDGED",
            note: "Operational response: preserve this isolated fixture.",
          })
      ).status,
    ).toBe(200);
    expect(
      (
        await api
          .post("/api/findings/" + finding.id + "/recheck")
          .set(headers.ADMIN)
          .send({})
      ).status,
    ).toBe(200);
    expect(
      (
        await db.integrityVerificationFinding.findUniqueOrThrow({
          where: { id: finding.id },
        })
      ).status,
    ).toBe("ACKNOWLEDGED");
    expect(
      (
        await api
          .patch("/api/findings/" + finding.id)
          .set(headers.AUDITOR)
          .send({
            status: "CLOSED",
            note: "Confirmed an isolated synthetic missing-row test; evidence preserved.",
          })
      ).status,
    ).toBe(200);
    const f = (
      await api
        .get("/api/findings?findingId=" + finding.id)
        .set(headers.AUDITOR)
    ).body.data[0];
    expect(f.notes.length).toBe(2);
    expect(f.notes[0].reviewer.id).toBe(users.ADMIN.id);
    expect(f.latestCheck.result).toBe("MISSING_OFF_CHAIN_RECORD");
  });
  it("suggests readable finding types and pages findings without dropping evidence", async () => {
    // Create a second isolated missing-record finding so page 2 exists.
    await verifyBatch(users.AUDITOR, [randomUUID()]);
    const before = await db.integrityVerificationFinding.count();
    const suggestions = await api
      .get("/api/search/suggestions?context=findings&q=integrity%20mismatch")
      .set(headers.AUDITOR);
    expect(
      suggestions.body.data.some(
        (s: any) => s.type === "Finding type" && s.value === "HASH_MISMATCH",
      ),
    ).toBe(true);
    const readable = await api
      .get("/api/findings?q=integrity%20mismatch")
      .set(headers.AUDITOR);
    expect(
      readable.body.data.every((f: any) => f.result === "HASH_MISMATCH"),
    ).toBe(true);
    const a = await api
        .get("/api/findings?limit=1&page=1")
        .set(headers.AUDITOR),
      b = await api.get("/api/findings?limit=1&page=2").set(headers.AUDITOR);
    expect(a.body.data).toHaveLength(1);
    expect(b.body.data).toHaveLength(1);
    expect(a.body.data[0].id).not.toBe(b.body.data[0].id);
    expect(a.body.pagination.total).toBe(before);
    expect(await db.integrityVerificationFinding.count()).toBe(before);
  });
  it("requires reason and explicit admin confirmation, revokes sessions, scopes team and notifications", async () => {
    expect(
      (
        await api
          .patch("/api/users/" + users.OTHER.id)
          .set(headers.ADMIN)
          .send({ role: "ADMIN" })
      ).status,
    ).toBe(400);
    expect(
      (
        await api
          .patch("/api/users/" + users.OTHER.id)
          .set(headers.ADMIN)
          .send({ role: "ADMIN", reason: "Fictional privilege grant" })
      ).status,
    ).toBe(400);
    expect(
      (
        await api
          .patch("/api/users/" + users.OTHER.id)
          .set(headers.ADMIN)
          .send({
            role: "ADMIN",
            reason: "Fictional privilege grant",
            confirmAdmin: true,
          })
      ).status,
    ).toBe(200);
    expect((await api.get("/api/auth/me").set(headers.OTHER)).status).toBe(401);
    const team = await api
      .get("/api/users?q=Jamie&role=STAFF")
      .set(headers.ADMIN);
    expect(team.body.data.some((u: any) => u.id === users.STAFF.id)).toBe(true);
    expect(team.body.data.every((u: any) => u.lastLoginAt)).toBe(true);
    expect(
      (await api.get("/api/users?q=Jamie").set(headers.CITIZEN)).status,
    ).toBe(403);
    expect(
      (
        await api
          .patch("/api/notifications/read-all")
          .set(headers.CITIZEN)
          .send({})
      ).status,
    ).toBe(200);
    const citizenNotes = await api
      .get("/api/notifications")
      .set(headers.CITIZEN);
    expect(citizenNotes.body.data).toEqual([]);
  });
  it("deduplicates repeated note submissions and retains action attribution", async () => {
    const key = randomUUID();
    const path = "/api/incidents/" + incident.id + "/notes";
    const text = "Isolated duplicate submission check.";
    const responses = await Promise.all(
      [1, 2].map(() =>
        api
          .post(path)
          .set(headers.STAFF)
          .set("Idempotency-Key", key)
          .send({ text }),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([201, 201]);
    expect(responses[0].body.data.id).toBe(responses[1].body.data.id);
    expect(
      await db.operationalNote.count({
        where: { incidentId: incident.id, text },
      }),
    ).toBe(1);
  });
  it("uses a non-enumerating local reset response and revokes sessions on password change", async () => {
    const { env } = await import("../../backend/src/config/index.js");
    const mode = env.NODE_ENV;
    env.NODE_ENV = "development";
    try {
      const known = await api
        .post("/api/auth/forgot-password")
        .send({ email: users.CITIZEN.email });
      const unknown = await api
        .post("/api/auth/forgot-password")
        .send({ email: "absent-" + suffix + "@chainmed.demo" });
      expect(known.status).toBe(200);
      expect(unknown.status).toBe(200);
      expect(known.body).toEqual(unknown.body);
      expect(known.body.data.developmentResetToken).toBeUndefined();
    } finally {
      env.NODE_ENV = mode;
    }
    expect(
      (
        await api
          .post("/api/auth/password")
          .set(headers.CITIZEN)
          .send({
            currentPassword: "Isolated-test-" + suffix,
            newPassword: "Changed-isolated-" + randomUUID(),
          })
      ).status,
    ).toBe(200);
    expect((await api.get("/api/auth/me").set(headers.CITIZEN)).status).toBe(
      401,
    );
  });
  it("audits a separate digest-link run without replacing event verification results", async () => {
    const before = await api.get("/api/audit/" + eventId).set(headers.AUDITOR);
    const r = await api
      .post("/api/audit/verify-chain")
      .set(headers.AUDITOR)
      .send({});
    expect(r.status).toBe(200);
    expect(r.body.data.scope).toBe("HASH_CHAIN");
    const after = await api.get("/api/audit/" + eventId).set(headers.AUDITOR);
    expect(after.body.data.verificationHistory).toEqual(
      before.body.data.verificationHistory,
    );
    const evt = await db.auditEvent.findFirstOrThrow({
      where: { resourceId: r.body.data.id },
    });
    expect(evt.actorId).toBe(users.AUDITOR.id);
  });
  it("rate limits repeated authentication attempts", async () => {
    const responses = [];
    for (let i = 0; i < 31; i++)
      responses.push(
        await api.post("/api/auth/login").send({
          email: "absent-" + suffix + "@chainmed.demo",
          password: "wrong",
        }),
      );
    expect(responses.some((r) => r.status === 429)).toBe(true);
  });
});
