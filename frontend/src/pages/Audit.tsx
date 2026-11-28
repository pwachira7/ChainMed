import React, { useState, useEffect } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  Badge,
  ErrorBox,
  Pager,
  Heading,
  Copy,
  Avatar,
} from "../components/ui";
import {
  SearchFilters,
  useFilters,
  options,
} from "../components/SearchFilters";
import { useData } from "../hooks/useData";
import { post, download } from "../services/api";
import {
  labels,
  human,
  date,
  tableDate,
  displayTimeZone,
} from "../utils/format";
export function ChainSummary() {
  const { data, error, reload } = useData("/audit/summary");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = data?.data.latestChainRun;
  const result = run?.results?.[0];
  return (
    <section className="panel mt">
      <h2>Stored digest-link continuity</h2>
      <ErrorBox error={error || err} />
      {run ? (
        <>
          <p>
            <Badge value={result?.result ?? "NOT_CHECKED"} /> Checked at{" "}
            {date(run.completedAt)}
          </p>
          <p>{result?.detail}</p>
          <Link to={"/audit/runs/" + run.id}>Digest-link run details</Link>
        </>
      ) : (
        <p>No separate digest-link check recorded.</p>
      )}
      <p>
        This checks links between stored records. Individual
        payload-to-blockchain verification remains a separate check.
      </p>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await post("/audit/verify-chain");
            await reload();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Checking digest links…" : "Verify digest links"}
      </button>
    </section>
  );
}
export function RunSummary() {
  const { data, error } = useData("/audit/summary");
  const run = data?.data.latestRun;
  return (
    <section className="panel mt">
      <h2>Latest full-inventory verification</h2>
      <ErrorBox error={error} />
      {run ? (
        <>
          <p>
            {run.completedAt
              ? "Completed at " + date(run.completedAt)
              : "Run in progress since " + date(run.startedAt)}
          </p>
          <p>
            {
              (run.results ?? []).filter(
                (r: any) => r.eventId !== "infrastructure",
              ).length
            }{" "}
            records checked.{" "}
            {Object.entries(
              (run.results ?? []).reduce(
                (a: any, r: any) => ({
                  ...a,
                  [r.result]: (a[r.result] ?? 0) + 1,
                }),
                {},
              ),
            )
              .map(([k, v]) => `${human(k)}: ${v}`)
              .join(" · ")}
          </p>
          <Link to={"/audit/runs/" + run.id}>View run details</Link>
        </>
      ) : (
        <p>No full-inventory run recorded with an explicit scope yet.</p>
      )}
      <p>
        These are point-in-time checks, not continuous assurance. A run’s newly
        created audit event is outside that run’s checking scope.
      </p>
    </section>
  );
}
export function AuditList() {
  const [params] = useSearchParams();
  const f = useFilters({ actorId: params.get("actorId") ?? "" });
  const data = useData("/audit" + f.query);
  const opts = useData("/search/options");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [run, setRun] = useState<any>(null);
  useEffect(() => setSelected([]), [f.query]);
  async function verify() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await post(
        "/audit/verify",
        selected.length ? { ids: selected } : {},
      );
      setRun(r.data);
      setSelected([]);
      await data.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title="Audit trail"
        description="Who acted, what changed, and the evidence available to verify it."
      >
        <button
          onClick={() =>
            void download("csv", f.query).catch((e) => setError(e.message))
          }
        >
          CSV
        </button>
        <button
          onClick={() =>
            void download("pdf", f.query).catch((e) => setError(e.message))
          }
        >
          PDF
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={() => void verify()}
        >
          {busy
            ? "Verifying…"
            : selected.length
              ? `Verify ${selected.length} selected`
              : "Verify full inventory"}
        </button>
      </Heading>
      <ErrorBox error={error || data.error} />
      {run && (
        <p role="status">
          Check completed.{" "}
          <Link to={"/audit/runs/" + run.id}>Review actual results</Link>
        </p>
      )}
      <RunSummary />
      <ChainSummary />
      <SearchFilters
        context="audit"
        f={f}
        choices={{
          role: {
            label: "Recorded role",
            options: options(
              Object.keys(opts.data?.data.roles ?? labels),
              opts.data?.data.roles ?? labels,
            ),
          },
          action: {
            label: "Action type",
            options: options(
              Object.keys(opts.data?.data.actions ?? {}),
              opts.data?.data.actions,
            ),
          },
          integrity: {
            label: "Integrity result",
            options: options([
              "VERIFIED",
              "HASH_MISMATCH",
              "PENDING_CONFIRMATION",
              "MISSING_BLOCKCHAIN_ANCHOR",
              "MISSING_OFF_CHAIN_RECORD",
              "VERIFICATION_ERROR",
              "NOT_CHECKED",
            ]),
          },
          verification: {
            label: "Verification operations",
            options: [
              { value: "include", label: "Include verification operations" },
              { value: "exclude", label: "Exclude verification operations" },
              { value: "only", label: "Only verification operations" },
            ],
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
      <div className="filters">
        <label>
          From (local time)
          <input
            type="datetime-local"
            onChange={(e) =>
              f.set(
                "from",
                e.target.value ? new Date(e.target.value).toISOString() : "",
              )
            }
            value={
              f.values.from
                ? new Date(
                    new Date(f.values.from).getTime() -
                      new Date(f.values.from).getTimezoneOffset() * 60000,
                  )
                    .toISOString()
                    .slice(0, 16)
                : ""
            }
          />
        </label>
        <label>
          To (local time)
          <input
            type="datetime-local"
            onChange={(e) =>
              f.set(
                "to",
                e.target.value ? new Date(e.target.value).toISOString() : "",
              )
            }
            value={
              f.values.to
                ? new Date(
                    new Date(f.values.to).getTime() -
                      new Date(f.values.to).getTimezoneOffset() * 60000,
                  )
                    .toISOString()
                    .slice(0, 16)
                : ""
            }
          />
        </label>
      </div>
      <section className="panel">
        <p>
          Table times: {displayTimeZone}. Full timestamps and identifiers are
          available in event details.
        </p>
        <p className="scroll-hint">
          Scroll horizontally to see all evidence columns.
        </p>
        <div
          className="table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Audit events table"
        >
          <table>
            <thead>
              <tr>
                <th>Select for verification</th>
                <th>Event / time</th>
                <th>Actor</th>
                <th>Action / changes</th>
                <th>Affected record</th>
                <th>Action outcome</th>
                <th>Blockchain anchor</th>
                <th>Integrity check</th>
              </tr>
            </thead>
            <tbody>
              {!data.loading &&
                data.data?.data.map((e: any) => (
                  <tr key={e.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={"Select event " + e.id}
                        checked={selected.includes(e.id)}
                        onChange={(x) =>
                          setSelected(
                            x.target.checked
                              ? [...selected, e.id]
                              : selected.filter((id) => id !== e.id),
                          )
                        }
                      />
                    </td>
                    <td>
                      <Link to={"/audit/" + e.id}>{e.id.slice(0, 8)}…</Link>
                      <small className="audit-time" title={date(e.timestamp)}>
                        {tableDate(e.timestamp)}
                      </small>
                    </td>
                    <td>
                      <Avatar user={e.actor} />
                      <strong>{e.actorName}</strong>
                      <small>{e.roleLabel}</small>
                    </td>
                    <td>
                      {e.actionLabel}
                      {e.summary !== e.actionLabel && (
                        <small>{e.summary}</small>
                      )}
                    </td>
                    <td>
                      {e.reference ?? e.resourceType}
                      <small>
                        <Link
                          to={"/audit/" + e.id}
                          aria-label={"Details for resource " + e.resourceId}
                        >
                          {e.resourceId.slice(0, 8)}…
                        </Link>
                      </small>
                    </td>
                    <td>
                      <Badge value={e.outcome} />
                    </td>
                    <td>
                      <Badge value={e.anchor?.status ?? "PENDING"} />
                    </td>
                    <td>
                      <Badge value={e.integrity} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {data.loading ? (
          <p role="status">Loading audit evidence…</p>
        ) : (
          !data.data?.data.length && (
            <p>No events match these filters. Try Clear all filters.</p>
          )
        )}
        <Pager
          page={f.page}
          setPage={(n) => {
            f.setPage(n);
            setSelected([]);
          }}
          total={data.data?.pagination.total ?? 0}
        />
      </section>
    </>
  );
}
export function AuditDetail() {
  const { id } = useParams();
  const data = useData("/audit/" + id);
  const e = data.data?.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = e?.verificationHistory?.[0];
  return (
    <>
      <Heading
        title="Audit evidence"
        description="A readable account of the action and its recorded integrity evidence."
      >
        <Link to="/audit">Back to audit trail</Link>
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await post("/audit/verify", { ids: [id] });
              await data.reload();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Verifying…" : "Verify event"}
        </button>
      </Heading>
      <ErrorBox error={error || data.error} />
      {e ? (
        <>
          <section className="panel">
            <h2>{latest ? human(latest.result) : "Not checked"}</h2>
            <p>
              {latest
                ? `${latest.detail} Checked at ${date(latest.checkedAt)}`
                : "No recorded integrity check is available for this event."}
            </p>
            <p>
              This is an individual-event check. It does not establish that the
              entire hash chain is intact. Use the separate stored digest-link
              check below to assess continuity. It does not substitute for
              event-to-blockchain verification.
            </p>
            <h2>
              {e.actorName}: {e.summary}
            </h2>
            <p>
              {e.roleLabel} · {date(e.timestamp)} ·{" "}
              {e.reference ?? e.resourceType}
            </p>
            <p>{e.actorExplanation}</p>
            {e.reason && <p>Reason: {e.reason}</p>}
            <div className="filters">
              <span>
                Action outcome <Badge value={e.outcome} />
              </span>
              <span>
                Blockchain anchor{" "}
                <Badge value={e.anchor?.status ?? "PENDING"} />
              </span>
              <span>
                Integrity <Badge value={latest?.result ?? "NOT_CHECKED"} />
              </span>
            </div>
          </section>
          <ChainSummary />
          <section className="panel mt">
            <h2>Blockchain network</h2>
            <p>
              {e.network.designation} · {e.network.name} · Chain ID{" "}
              {e.network.chainId}
            </p>
            <p>
              Registry contract: <code>{e.network.contractAddress}</code>{" "}
              <Copy
                value={e.network.contractAddress ?? ""}
                label="Copy contract address"
              />
            </p>
            <p>Block number: {e.anchor?.blockNumber ?? "Not yet recorded"}</p>
            <p>
              The registry stores an encoded event ID, SHA-256 digest and block
              timestamp; its anchoring event also identifies the writer address.
              Readable incident descriptions, contact details and operational
              notes are not placed on-chain.
            </p>
          </section>
          <details className="panel mt">
            <summary>Technical evidence and identifiers</summary>
            <dl className="details">
              {[
                ["Event ID", e.id],
                ["Actor ID", e.actorId ?? "Not recorded"],
                ["Recorded role", e.actorRole],
                ["Resource ID", e.resourceId],
                ["Request ID", e.requestId],
                ["Stored digest", e.digest],
                ["Previous digest", e.previousDigest ?? "Genesis"],
                [
                  "Blockchain digest",
                  e.commitment?.digest ?? e.commitment?.error ?? "Unavailable",
                ],
                [
                  "Transaction hash",
                  e.anchor?.transactionHash ?? "Awaiting anchor",
                ],
              ].map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt>{k}</dt>
                  <dd>
                    <code>{v}</code> <Copy value={v} label={"Copy " + k} />
                  </dd>
                </React.Fragment>
              ))}
            </dl>
            <h3>Approved metadata</h3>
            <pre>{JSON.stringify(e.metadata, null, 2)}</pre>
            <h3>Canonical payload</h3>
            <pre>{e.canonicalPayload}</pre>
            <Copy value={e.canonicalPayload} label="Copy canonical payload" />
          </details>
          <section className="panel mt">
            <h2>Verification history</h2>
            {e.verificationHistory.length ? (
              e.verificationHistory.map((r: any) => (
                <p key={r.runId}>
                  <Badge value={r.result} /> {date(r.checkedAt)} · {r.detail}{" "}
                  <Link to={"/audit/runs/" + r.runId}>Run details</Link>
                </p>
              ))
            ) : (
              <p>No checks recorded.</p>
            )}
          </section>
        </>
      ) : (
        <p role="status">Loading evidence…</p>
      )}
    </>
  );
}
export function VerificationRun() {
  const { id } = useParams();
  const { data, error } = useData("/audit/runs/" + id);
  const r = data?.data;
  return (
    <>
      <Heading
        title="Verification run"
        description="The recorded scope and results of one point-in-time check."
      />
      <ErrorBox error={error} />
      {r && (
        <section className="panel">
          <p>
            Scope: {human(r.scope)} ·{" "}
            {r.completedAt ? "Completed " + date(r.completedAt) : "In progress"}
          </p>
          <p>
            Requested by{" "}
            {r.requester?.name ?? r.process ?? "Actor not recorded"}{" "}
            {r.requestedBy && <code>{r.requestedBy}</code>}
          </p>
          <p>
            The audit event recording this verification was created after the
            checked inventory was selected; it was not checked by this run. No
            recursive check is performed.
          </p>
          {(r.results ?? []).map((v: any) => (
            <div className="note" key={v.eventId}>
              <code>{v.eventId}</code> <Badge value={v.result} />
              <p>{v.detail}</p>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
