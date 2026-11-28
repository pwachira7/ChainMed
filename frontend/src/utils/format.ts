export const labels: Record<string, string> = {
  ADMIN: "System administrator",
  STAFF: "Care staff",
  AUDITOR: "Auditor",
  CITIZEN: "Community member",
  SYSTEM: "System",
  UNAUTHENTICATED: "Unauthenticated",
  ANONYMOUS: "Actor not recorded",
  LOGIN_SUCCESS: "Login succeeded",
  LOGIN_FAILED: "Login failed",
  LOGOUT: "Logout",
  SUCCESS: "Succeeded",
  FAILURE: "Failed",
  NOT_CHECKED: "Not checked",
  VERIFICATION_ERROR: "Verification unavailable",
  MISSING_OFF_CHAIN_RECORD: "Missing audit record",
  PENDING_CONFIRMATION: "Awaiting blockchain confirmation",
  HASH_MISMATCH: "Integrity mismatch",
};
export const human = (s: string) =>
  labels[s] ??
  s
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/^./, (c) => c.toUpperCase());
export const displayTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const date = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }) +
  " · " +
  displayTimeZone;

export const tableDate=(s:string)=>new Date(s).toLocaleString(undefined,{year:"numeric",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"});
