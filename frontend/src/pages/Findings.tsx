import React, { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Badge, ErrorBox, Heading, Pager } from "../components/ui";
import {
  SearchFilters,
  useFilters,
  options,
} from "../components/SearchFilters";
import { useData } from "../hooks/useData";
import { useAuth } from "../contexts/AuthContext";
import { post } from "../services/api";
import { date, human } from "../utils/format";
export function Findings() {
  const [params] = useSearchParams();
  const f = useFilters({ findingId: params.get("findingId") ?? "" });
  const { data, error, loading, reload } = useData(
    "/findings" + f.query + "&limit=5",
  );
  const { user } = useAuth();
  const [selected, setSelected] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <>
      <Heading
        title="Integrity findings"
        description="Preserve detection evidence, recheck the affected event, and document decisions."
      />
      <ErrorBox error={error || err} />
      {message && <p role="status">{message}</p>}
      <SearchFilters
        context="findings"
        f={f}
        choices={{
          status: {
            label: "Investigation status",
            options: options(["OPEN", "ACKNOWLEDGED", "CLOSED", "FALSE_ALARM"]),
          },
          result: {
            label: "Finding type",
            options: options([
              "HASH_MISMATCH",
              "MISSING_BLOCKCHAIN_ANCHOR",
              "MISSING_OFF_CHAIN_RECORD",
              "VERIFICATION_ERROR",
            ]),
          },
        }}
      />
      <p>
        Acknowledged means seen, not fixed. Administrators document operational
        responses; auditors decide investigation closure.
      </p>
      <Pager
        page={f.page}
        setPage={f.setPage}
        total={data?.pagination.total ?? 0}
        pageSize={5}
      />
      {loading ? (
        <p role="status">Loading findings…</p>
      ) : data?.data.length ? (
        data.data.map((item: any) => (
          <section className="panel mt" key={item.id}>
            <div className="finding-title">
              <h2>{human(item.result)}</h2>
              <Badge value={item.status} />
            </div>
            <p>
              {item.result === "VERIFICATION_ERROR"
                ? "Service unavailable: no tampering conclusion."
                : "Integrity discrepancy: preserve and investigate the affected evidence."}
            </p>
            <p>Originally detected {date(item.detectedAt)}</p>
            <p>
              Event: <code>{item.eventId}</code>{" "}
              {item.event && (
                <Link to={"/audit/" + item.eventId}>
                  View evidence {item.event.reference ?? ""}
                </Link>
              )}
            </p>
            <h3>Original detection evidence</h3>
            <p>{item.detail}</p>
            <h3>Latest relevant check</h3>
            {item.latestCheck ? (
              <p>
                <Badge value={item.latestCheck.result} />{" "}
                {date(item.latestCheck.checkedAt)} · {item.latestCheck.detail}{" "}
                <Link to={"/audit/runs/" + item.latestCheck.runId}>
                  Run details
                </Link>
              </p>
            ) : (
              <p>
                No event-specific result recorded. A missing row does not
                prevent a recheck.
              </p>
            )}
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await post("/findings/" + item.id + "/recheck");
                  setMessage(
                    "Recheck recorded. Review its results; investigation status was preserved. Run " +
                      r.data.id,
                  );
                  await reload();
                } catch (e) {
                  setErr((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {item.eventId === "infrastructure"
                ? "Recheck service and full inventory"
                : "Recheck affected event"}
            </button>
            <h3>Investigation history</h3>
            {item.notes.length ? (
              item.notes.map((n: any, i: number) => (
                <blockquote key={i}>
                  <p>{n.text}</p>
                  <small>
                    {n.reviewer?.name ??
                      (n.actorId
                        ? "Account unavailable"
                        : "Actor not recorded")}{" "}
                    · {n.actorRole ? human(n.actorRole) : "Role not recorded"} ·{" "}
                    {date(n.timestamp)} · {human(n.status)}
                  </small>
                  <small>
                    Permanent user ID: {n.actorId ?? "Not recorded"} · Name is
                    current profile display
                  </small>
                </blockquote>
              ))
            ) : (
              <p>No investigation response recorded.</p>
            )}
            {!["CLOSED", "FALSE_ALARM"].includes(item.status) && (
              <button onClick={() => setSelected(item)}>Investigate</button>
            )}
          </section>
        ))
      ) : (
        <section className="panel empty">
          <h2>No matching findings</h2>
          <p>
            Clear filters or run a verification to inspect the current evidence.
          </p>
        </section>
      )}
      <Pager
        page={f.page}
        setPage={f.setPage}
        total={data?.pagination.total ?? 0}
        pageSize={5}
      />
      {selected && (
        <div className="modal-backdrop">
          <section
            className="panel modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="investigate-title"
          >
            <button
              className="close"
              aria-label="Close"
              disabled={busy}
              onClick={() => setSelected(null)}
            >
              ×
            </button>
            <h2 id="investigate-title">Document investigation</h2>
            <p>{selected.detail}</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                setBusy(true);
                const form = new FormData(e.currentTarget);
                try {
                  await post(
                    "/findings/" + selected.id,
                    { status: form.get("status"), note: form.get("note") },
                    "PATCH",
                  );
                  setSelected(null);
                  await reload();
                } catch (e) {
                  setErr((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                Investigation status
                <select name="status">
                  <option value="ACKNOWLEDGED">
                    Acknowledged — operational response
                  </option>
                  {user!.role === "AUDITOR" && (
                    <>
                      <option value="CLOSED">
                        Close with documented outcome
                      </option>
                      <option value="FALSE_ALARM">
                        False alarm with justification
                      </option>
                    </>
                  )}
                </select>
              </label>
              <label>
                Evidence, justification and next steps
                <textarea
                  name="note"
                  minLength={10}
                  maxLength={3000}
                  required
                  rows={4}
                />
              </label>
              <button className="primary" disabled={busy}>
                Save investigation
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
