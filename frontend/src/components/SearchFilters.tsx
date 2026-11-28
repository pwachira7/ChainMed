import React, { useEffect, useId, useRef, useState } from "react";
import { useData } from "../hooks/useData";
import { human } from "../utils/format";
const emptyLabels: Record<string, string> = {
  role: "All roles",
  action: "All actions",
  integrity: "All integrity results",
  verification: "All verification operations",
  status: "All statuses",
  active: "All account statuses",
  result: "All finding types",
};
const searchPlaceholders: Record<string, string> = {
  audit: "Search person, action or reference",
  incidents: "Search reference, category or location",
  users: "Search name or email",
  findings: "Search finding or event reference",
};
export type Choice = {
  value: string;
  label: string;
  type?: string;
  field?: string;
};
export function Combo({
  label,
  value,
  onChange,
  choices,
  placeholder = "All",
  allowClear = true,
  loading = false,
  error = "",
}: {
  label: string;
  value: string;
  onChange: (value: string, choice?: Choice) => void;
  choices: Choice[];
  placeholder?: string;
  allowClear?: boolean;
  loading?: boolean;
  error?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const filtered = choices.filter((c) =>
    (c.label + " " + (c.type ?? ""))
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const commit = (c: Choice) => {
    onChange(c.value, c);
    setOpen(false);
    setQuery("");
    setIndex(0);
  };
  useEffect(() => {
    function close(e: PointerEvent) {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <div className="combo" ref={box}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={id + "-list"}
        aria-autocomplete="list"
        aria-activedescendant={
          open && filtered[index] ? id + "-" + index : undefined
        }
        value={
          open
            ? query
            : (choices.find((c) => c.value === value)?.label ?? value)
        }
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery("");
          setIndex(0);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            e.preventDefault();
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setIndex((i) => Math.max(0, Math.min(i + 1, filtered.length - 1)));
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setIndex((i) => Math.max(0, i - 1));
          }
          if (e.key === "Enter" && open) {
            e.preventDefault();
            if (filtered[index]) commit(filtered[index]);
          }
          if (e.key === "Tab") setOpen(false);
        }}
      />
      {open && (
        <div
          id={id + "-list"}
          role="listbox"
          aria-label={label}
          className="suggestions"
        >
          {allowClear && (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              onPointerDown={(e) => e.preventDefault()}
              aria-selected={!value}
              onClick={() => commit({ value: "", label: placeholder })}
            >
              {placeholder}
            </button>
          )}
          {filtered.map((c, i) => (
            <button
              type="button"
              role="option"
              aria-selected={i === index}
              id={id + "-" + i}
              key={c.value}
              tabIndex={-1}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => commit(c)}
            >
              {c.type && <small>{c.type} · </small>}
              {c.label}
            </button>
          ))}
          {loading ? (
            <p role="status">Loading…</p>
          ) : error ? (
            <p role="alert">{error}</p>
          ) : (
            !filtered.length && <p>No matching choices</p>
          )}
        </div>
      )}
    </div>
  );
}
export function useFilters(initial: Record<string, string> = {}) {
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState(initial.q ?? "");
  const [debounced, setDebounced] = useState(q);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const set = (key: string, value: string, label?: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    setCaptions((c) => ({ ...c, [key]: label ?? value }));
    setPage(1);
  };
  const query =
    "?" +
    new URLSearchParams({
      page: String(page),
      ...Object.fromEntries(
        Object.entries({ ...values, q: debounced }).filter(([, v]) => !!v),
      ),
    });
  const clear = () => {
    setValues({});
    setCaptions({});
    setQ("");
    setDebounced("");
    setPage(1);
  };
  return {
    values,
    set,
    page,
    setPage,
    q,
    setQ: (value: string) => {
      setQ(value);
      setPage(1);
    },
    debounced,
    query,
    clear,
    captions,
  };
}
export function SearchFilters({
  context,
  f,
  choices = {},
}: {
  context: string;
  f: ReturnType<typeof useFilters>;
  choices?: Record<string, { label: string; options: Choice[] }>;
}) {
  const suggestionUrl =
    "/search/suggestions?" + new URLSearchParams({ context, q: f.debounced });
  const suggestion = useData(suggestionUrl);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const picks: Choice[] = (
    f.q === f.debounced &&
    !suggestion.loading &&
    !suggestion.error &&
    suggestion.dataUrl === suggestionUrl
      ? (suggestion.data?.data ?? [])
      : []
  ).map((s: any) => ({
    ...s,
    label: s.label,
    value: s.value,
  }));
  useEffect(() => setIndex(0), [f.debounced, picks.length]);
  const choose = (c: Choice) => {
    f.set(c.field!, c.value, c.label);
    f.setQ("");
    setOpen(false);
  };
  const fieldLabels: Record<string, string> = {
    actorId: "Actor",
    resourceId: "Incident",
    incidentId: "Incident",
    userId: "Team member",
    findingId: "Finding",
    location: "Location",
    category: "Category",
    from: "From",
    to: "To",
  };
  return (
    <section className="search-filters panel">
      <div className="filters">
        <div className="combo">
          <label htmlFor={id}>
            Search{" "}
            {context === "users"
              ? "team members"
              : context === "audit"
                ? "audit events"
                : context}
          </label>
          <input
            id={id}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={id + "-results"}
            aria-activedescendant={
              open && picks[index] ? id + "-" + index : undefined
            }
            placeholder={searchPlaceholders[context]}
            value={f.q}
            onChange={(e) => {
              f.setQ(e.target.value);
              setOpen(true);
              setIndex(0);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
              }
              if (e.key === "Tab") setOpen(false);
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
                setIndex((i) => Math.max(0, Math.min(i + 1, picks.length - 1)));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setIndex((i) => Math.max(0, i - 1));
              }
              if (e.key === "Enter" && open && picks[index]) {
                e.preventDefault();
                choose(picks[index]);
              }
            }}
          />
          {open && f.q.length >= 2 && (
            <div
              className="suggestions"
              id={id + "-results"}
              role="listbox"
              aria-label="Search suggestions"
            >
              {suggestion.loading || f.q !== f.debounced ? (
                <p role="status">Loading suggestions…</p>
              ) : suggestion.error ? (
                <p role="alert">{suggestion.error}</p>
              ) : picks.length ? (
                picks.map((c, i) => (
                  <button
                    key={c.field + c.value}
                    type="button"
                    role="option"
                    aria-selected={i === index}
                    id={id + "-" + i}
                    tabIndex={-1}
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => choose(c)}
                  >
                    {c.label}
                    <small> — {c.type}</small>
                  </button>
                ))
              ) : (
                <p>
                  No suggestions. Your text still searches all permitted
                  records.
                </p>
              )}
            </div>
          )}
        </div>
        {Object.entries(choices).map(([key, c]) => (
          <Combo
            key={key}
            label={c.label}
            value={f.values[key] ?? (key === "sort" ? "newest" : "")}
            allowClear={key !== "sort"}
            placeholder={
              key === "sort"
                ? "Newest first"
                : (emptyLabels[key] ?? "All " + c.label.toLowerCase())
            }
            onChange={(value, choice) => f.set(key, value, choice?.label)}
            choices={c.options}
          />
        ))}
      </div>
      <p className="filter-help">
        Multiple filters narrow the results. Searches cover all records you are
        permitted to see.
      </p>
      <div className="filter-chips">
        {f.q && (
          <button
            type="button"
            onClick={() => f.setQ("")}
            aria-label="Remove search filter"
          >
            Search: {f.q} ×
          </button>
        )}
        {Object.entries(f.values)
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <button
              type="button"
              key={k}
              onClick={() => f.set(k, "")}
              aria-label={
                "Remove " +
                (choices[k]?.label ?? fieldLabels[k] ?? human(k)) +
                " filter"
              }
            >
              {choices[k]?.label ?? fieldLabels[k] ?? human(k)}:{" "}
              {f.captions[k] ||
                choices[k]?.options.find((c) => c.value === v)?.label ||
                v}{" "}
              ×
            </button>
          ))}
        <button type="button" onClick={f.clear}>
          Clear all filters
        </button>
      </div>
    </section>
  );
}
export const options = (
  values: string[],
  labels: Record<string, string> = {},
) => values.map((value) => ({ value, label: labels[value] ?? human(value) }));
