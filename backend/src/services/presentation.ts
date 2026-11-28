import { db } from "../config/db.js";
export const roles: Record<string, string> = {
  ADMIN: "System administrator",
  STAFF: "Care staff",
  AUDITOR: "Auditor",
  CITIZEN: "Community member",
  SYSTEM: "System",
  UNAUTHENTICATED: "Unauthenticated",
  ANONYMOUS: "Actor not recorded",
};
export const actions: Record<string, string> = Object.fromEntries([
  ["LOGIN_SUCCESS", "Login succeeded"],
  ["LOGIN_FAILED", "Login failed"],
  ["LOGOUT", "Logout"],
  ["ACCOUNT_REGISTERED", "Account registered"],
  ["PASSWORD_CHANGED", "Password changed"],
  ["PASSWORD_RESET_REQUESTED", "Password reset requested"],
  ["PASSWORD_RESET", "Password reset"],
  ["PROFILE_UPDATED", "Profile updated"],
  ["PHOTO_UPDATED", "Profile photo changed"],
  ["PHOTO_REMOVED", "Profile photo removed"],
  ["INCIDENT_CREATED", "Incident submitted"],
  ["INCIDENT_UPDATED", "Incident updated"],
  ["INCIDENT_ASSIGNED", "Incident assigned"],
  ["NOTE_ADDED", "Staff update added"],
  ["ACCESS_DENIED", "Access denied"],
  ["REPORT_EXPORTED", "Report exported"],
  ["INTEGRITY_VERIFICATION", "Integrity verification"],
  ["HASH_CHAIN_VERIFICATION", "Digest-link continuity check"],
  ["INVESTIGATION_UPDATED", "Investigation updated"],
  ["USER_ACCESS_UPDATED", "Account access changed"],
]);
export const findingLabels: Record<string, string> = {
  VERIFICATION_ERROR: "Verification unavailable",
  HASH_MISMATCH: "Integrity mismatch",
  MISSING_OFF_CHAIN_RECORD: "Missing audit record",
  MISSING_BLOCKCHAIN_ANCHOR: "Missing blockchain anchor",
};
export const readable = (s: string) =>
  roles[s] ??
  actions[s] ??
  findingLabels[s] ??
  s
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (c) => c.toUpperCase());
export const userSelect = {
  id: true,
  name: true,
  role: true,
  avatarKey: true,
} as const;
export const displayUser = (u: any) =>
  u
    ? {
        ...u,
        avatarUrl: u.avatarKey ? `/auth/photos/${u.avatarKey}` : null,
        avatarKey: undefined,
      }
    : null;
export async function identities(ids: (string | null | undefined)[]) {
  const users = await db.user.findMany({
    where: { id: { in: [...new Set(ids.filter((id): id is string => !!id))] } },
    select: userSelect,
  });
  return new Map(users.map((u) => [u.id, displayUser(u)]));
}
export async function presentEvents(events: any[]) {
  const people = await identities(
    events.flatMap((e) => [
      e.actorId,
      e.metadata?.assigneeId,
      e.metadata?.previousAssigneeId,
    ]),
  );
  const incidentIds = events
    .filter((e) => e.resourceType === "Incident")
    .map((e) => e.resourceId);
  const incidents = await db.incident.findMany({
    where: { id: { in: incidentIds } },
    select: { id: true, reference: true },
  });
  const refs = new Map(incidents.map((i) => [i.id, i.reference]));
  return events.map((e) => {
    const m = e.metadata ?? {};
    const actor = e.actorId ? people.get(e.actorId) : null;
    const actorName = e.actorId
      ? (actor?.name ?? "Account unavailable")
      : e.actorRole === "SYSTEM"
        ? "System"
        : e.actorRole === "UNAUTHENTICATED"
          ? "Unauthenticated"
          : "Actor not recorded";
    const actorExplanation = e.actorId
      ? "Current account display name; permanent ID and recorded role are retained."
      : e.actorRole === "SYSTEM"
        ? `Performed automatically by ${m.process ?? "unspecified process"}.`
        : e.actorRole === "UNAUTHENTICATED"
          ? "No signed-in account was associated with this action."
          : "This historical entry does not identify who initiated the action.";
    const changes: string[] = [];
    if (m.changeVersion === 1) {
      if (m.oldStatus !== m.status && m.status)
        changes.push(
          `Changed investigation status from ${readable(m.oldStatus)} to ${readable(m.status)}`,
        );
      if (m.oldName !== m.name && m.name)
        changes.push("Changed profile display name");
      if (m.from !== m.to && m.to)
        changes.push(
          `Changed status from ${readable(m.from)} to ${readable(m.to)}`,
        );
      if (m.oldUrgency !== m.urgency && m.urgency)
        changes.push(
          `Changed priority from ${readable(m.oldUrgency)} to ${readable(m.urgency)}`,
        );
      if ("previousAssigneeId" in m && m.previousAssigneeId !== m.assigneeId)
        changes.push(
          `Assigned to ${people.get(m.assigneeId)?.name ?? m.assigneeId}`,
        );
      if (m.oldRole !== m.role && m.role)
        changes.push(
          `Changed account role from ${readable(m.oldRole)} to ${readable(m.role)}`,
        );
      if ("oldActive" in m && m.oldActive !== m.active)
        changes.push(
          `Changed account status from ${m.oldActive ? "Active" : "Disabled"} to ${m.active ? "Active" : "Disabled"}`,
        );
    }
    return {
      ...e,
      actor: actor ?? null,
      actorName,
      actorExplanation,
      roleLabel: roles[e.actorRole] ?? readable(e.actorRole),
      actionLabel: readable(e.action),
      reference: refs.get(e.resourceId) ?? m.reference ?? null,
      summary: changes.join(". ") || readable(e.action),
      reason: m.reason ?? null,
    };
  });
}
