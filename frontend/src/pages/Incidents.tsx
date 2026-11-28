import {
  SearchFilters,
  useFilters,
  options,
} from "../components/SearchFilters";
import { Avatar } from "../components/ui";
import React from "react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, HeartPulse, Plus, Search } from "lucide-react";
import { Badge } from "../components/ui";
import { ErrorBox } from "../components/ui";
import { Pager } from "../components/ui";
import { Heading } from "../components/ui";
import { useData } from "../hooks/useData";
import { useAuth } from "../contexts/AuthContext";
import { post } from "../services/api";
import { human, date } from "../utils/format";

export function IncidentList() {
  const f = useFilters();
  const { data, error, loading } = useData("/incidents" + f.query);
  const { user } = useAuth();
  return (
    <>
      <Heading
        title="Care incidents"
        description="Coordinate a response and follow each report through to resolution."
      >
        {["CITIZEN", "ADMIN"].includes(user!.role) && (
          <Link className="primary" to="/incidents/new">
            <Plus size={17} /> Report an incident
          </Link>
        )}
      </Heading>
      <section className="panel">
        <SearchFilters
          context="incidents"
          f={f}
          choices={{
            status: {
              label: "Status",
              options: options([
                "SUBMITTED",
                "UNDER_REVIEW",
                "ASSIGNED",
                "IN_PROGRESS",
                "RESOLVED",
                "CLOSED",
              ]),
            },
            sort: {
              label: "Sort order",
              options: [
                { value: "newest", label: "Newest first" },
                { value: "oldest", label: "Oldest first" },
              ],
            },
          }}
        />
        <p className="scroll-hint">
          Scroll horizontally to see all incident columns.
        </p>
        <ErrorBox error={error} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Incident</th>
                <th>Location</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Assigned to</th>
                <th>Reported</th>
              </tr>
            </thead>
            <tbody>
              {data?.data.map((i: any) => (
                <tr key={i.id}>
                  <td>
                    <Link to={"/incidents/" + i.id}>
                      <strong>{i.reference}</strong>
                      <small>{i.category}</small>
                    </Link>
                  </td>
                  <td>{i.location}</td>
                  <td>
                    <Badge value={i.urgency} />
                  </td>
                  <td>
                    <Badge value={i.status} />
                  </td>
                  <td>
                    <Avatar user={i.assignee} />
                    {i.assignee?.name ?? "Unassigned"}
                  </td>
                  <td>{date(i.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!data?.data.length && (
          <p className="empty">
            {loading
              ? "Loading incidents…"
              : "No incidents match these filters."}
          </p>
        )}
        <Pager
          page={f.page}
          setPage={f.setPage}
          total={data?.pagination.total ?? 0}
        />
      </section>
    </>
  );
}

export function NewIncident() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [key] = useState(() => crypto.randomUUID());
  const navigate = useNavigate();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const r = await post("/incidents", Object.fromEntries(f), "POST", {
        "Idempotency-Key": key,
      });
      navigate("/incidents/" + r.data.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title="Report a care incident"
        description="Choose a priority. Care staff may adjust it after reviewing your report."
      />
      <p className="notice">
        This research platform does not dispatch emergency services. Use your
        established local emergency channel for immediate danger.
      </p>
      <div className="form-layout">
        <section className="panel">
          <ErrorBox error={error} />
          <form onSubmit={submit}>
            <div className="form-grid">
              <label>
                Category (required)
                <select name="category" required defaultValue="">
                  <option value="" disabled>
                    Select category
                  </option>
                  {[
                    "Medical emergency",
                    "Safety concern",
                    "Care assistance",
                    "Welfare check",
                    "Other",
                  ].map((s) => (
                    <option key={s} value={s}>
                      {human(s)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select name="urgency" defaultValue="MEDIUM">
                  {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => (
                    <option key={s} value={s}>
                      {human(s)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              General location (required)
              <input
                name="location"
                minLength={3}
                maxLength={200}
                required
                placeholder="Area, landmark or community centre"
              />
            </label>
            <label>
              What happened? (required)
              <textarea
                name="description"
                minLength={10}
                maxLength={5000}
                rows={5}
                required
                placeholder="Describe the situation and what help is needed."
              />
            </label>
            <label>
              Contact details (optional — leaving this empty may prevent
              follow-up)
              <input name="contact" maxLength={100} />
            </label>
            <div className="actions">
              <Link className="button" to="/incidents">
                Cancel
              </Link>
              <button className="primary" disabled={busy}>
                {busy ? "Submitting…" : "Submit incident"}
                <ArrowRight size={17} />
              </button>
            </div>
          </form>
        </section>
        <aside className="panel info-panel">
          <HeartPulse size={30} />
          <h2>Help us coordinate care</h2>
          <p>
            Include a clear location and an accurate description. You can track
            your report after submission.
          </p>
          <p>
            This research platform does not dispatch emergency services. Use
            your established local emergency channel for immediate danger.
          </p>
          <small>
            Use fictional information for the university demonstration.
          </small>
        </aside>
      </div>
    </>
  );
}

export function IncidentDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, reload } = useData("/incidents/" + id);
  const staff = useData(user!.role === "ADMIN" ? "/staff" : "/auth/me");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const i = data?.data;
  const [reopenReason, setReopenReason] = useState("");
  const [noteKey, setNoteKey] = useState(() => crypto.randomUUID());
  async function change(
    body: unknown,
    path = "/incidents/" + id,
    method = "PATCH",
  ) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await post(
        path,
        body,
        method,
        method === "POST" ? { "Idempotency-Key": noteKey } : {},
      );
      if (method === "POST") setNoteKey(crypto.randomUUID());
      await reload();
      return true;
    } catch (e) {
      setMessage((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const transition: Record<string, string[]> = {
    SUBMITTED: ["UNDER_REVIEW"],
    UNDER_REVIEW: [],
    ASSIGNED: ["IN_PROGRESS"],
    IN_PROGRESS: ["RESOLVED"],
    RESOLVED: ["IN_PROGRESS", "CLOSED"],
    CLOSED: [],
  };
  return (
    <>
      <Heading
        title={i?.reference ?? "Incident details"}
        description="A complete view of this report and its progress."
      >
        <Link className="button" to="/incidents">
          Back to incidents
        </Link>
      </Heading>
      <ErrorBox error={error || message} />
      {i ? (
        <div className="form-layout">
          <div>
            <section className="panel">
              <div className="panel-title">
                <h2>{i.category}</h2>
                <Badge value={i.status} />
              </div>
              <p className="description">{i.description}</p>
              <dl className="details">
                <dt>General location</dt>
                <dd>{i.location}</dd>
                <dt>Priority</dt>
                <dd>
                  <Badge value={i.urgency} />
                </dd>
                <dt>Contact</dt>
                <dd>{i.contact || "Not provided"}</dd>
                <dt>Assigned to</dt>
                <dd>
                  <Avatar user={i.assignee} />
                  {i.assignee?.name ?? "Unassigned"}
                </dd>
                <dt>Submitted</dt>
                <dd>{date(i.createdAt)}</dd>
              </dl>
            </section>
            {["ADMIN", "STAFF"].includes(user!.role) && (
              <section className="panel mt">
                <h2>Operational notes</h2>
                {i.notes.map((n: any) => (
                  <div className="note" key={n.id}>
                    <Avatar user={n.author} />
                    <strong>{n.author.name}</strong>
                    <small>
                      Current profile · {human(n.author.role)} (current role) ·
                      User {n.authorId}
                    </small>
                    <small>{date(n.createdAt)}</small>
                    <p>{n.text}</p>
                  </div>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    void change(
                      { text: new FormData(form).get("text") },
                      "/incidents/" + id + "/notes",
                      "POST",
                    ).then((ok) => {
                      if (ok) form.reset();
                    });
                  }}
                >
                  <label>
                    Add a note
                    <textarea
                      name="text"
                      minLength={3}
                      required
                      maxLength={3000}
                    />
                  </label>
                  <button disabled={busy} className="primary">
                    Save note
                  </button>
                </form>
              </section>
            )}
          </div>
          <div>
            {["ADMIN", "STAFF"].includes(user!.role) && (
              <section className="panel">
                <h2>Coordinate response</h2>
                {i.status === "RESOLVED" && (
                  <label>
                    Reason for reopening (at least 10 characters)
                    <textarea
                      value={reopenReason}
                      onChange={(e) => setReopenReason(e.target.value)}
                      minLength={10}
                      maxLength={500}
                    />
                  </label>
                )}
                <div className="stack">
                  {transition[i.status]
                    ?.filter((s) => !(s === "ASSIGNED" && !i.assigneeId))
                    .map((s) => (
                      <button
                        disabled={
                          busy ||
                          (i.status === "RESOLVED" &&
                            s === "IN_PROGRESS" &&
                            reopenReason.trim().length < 10)
                        }
                        className="primary"
                        key={s}
                        onClick={() =>
                          void change({
                            version: i.version,
                            status: s,
                            ...(i.status === "RESOLVED" && s === "IN_PROGRESS"
                              ? { reason: reopenReason }
                              : {}),
                          })
                        }
                      >
                        Move to {human(s)} <ArrowRight size={16} />
                      </button>
                    ))}
                </div>
                {user!.role === "ADMIN" &&
                  ["UNDER_REVIEW", "ASSIGNED", "IN_PROGRESS"].includes(
                    i.status,
                  ) && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void change({
                          version: i.version,
                          assigneeId: new FormData(e.currentTarget).get(
                            "assigneeId",
                          ),
                        });
                      }}
                    >
                      <label>
                        Responsible staff
                        <select
                          name="assigneeId"
                          required
                          defaultValue={i.assigneeId ?? ""}
                        >
                          <option value="" disabled>
                            Select care staff
                          </option>
                          {staff.data?.data.map((s: any) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button disabled={busy}>Assign staff</button>
                    </form>
                  )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void change({
                      version: i.version,
                      urgency: new FormData(e.currentTarget).get("urgency"),
                    });
                  }}
                >
                  <label>
                    Priority
                    <select name="urgency" defaultValue={i.urgency}>
                      {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((s) => (
                        <option key={s} value={s}>
                          {human(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button disabled={busy}>Update priority</button>
                </form>
              </section>
            )}
            <section className="panel mt">
              <h2>Incident timeline</h2>
              {i.assignments?.map((a: any) => (
                <div className="note" key={a.id}>
                  <strong>{a.actor?.name ?? "Account unavailable"}</strong>{" "}
                  assigned {a.staff?.name ?? a.staffId}
                  <small>
                    {date(a.createdAt)} · User {a.assignedBy} ·{" "}
                    {a.actorRole ? human(a.actorRole) : "Role not recorded"}
                  </small>
                </div>
              ))}
              <div className="timeline">
                {i.history.map((h: any) => (
                  <div key={h.id}>
                    <span />
                    <strong>{human(h.toStatus)}</strong>
                    <small>{date(h.createdAt)}</small>
                    <p>
                      {h.actor?.name ?? "Account unavailable"} ·{" "}
                      {h.actorRole ? human(h.actorRole) : "Role not recorded"} ·
                      Current profile name
                    </p>
                    <small>User {h.actorId}</small>
                    {h.reason && <p>Reason: {h.reason}</p>}
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : (
        <p className="empty">Loading incident…</p>
      )}
    </>
  );
}
