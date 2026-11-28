import React from "react";
import { request } from "../services/api";
import { HeartPulse } from "lucide-react";
import { human } from "../utils/format";

export function Badge({ value }: { value: string }) {
  return <span className={"badge " + value.toLowerCase()}>{human(value)}</span>;
}

export function ErrorBox({ error }: { error: string }) {
  return error ? (
    <div className="error" role="alert">
      {error}
    </div>
  ) : null;
}

export function Pager({
  page,
  setPage,
  total,
  pageSize = 20,
}: {
  page: number;
  setPage: (n: number) => void;
  total: number;
  pageSize?: number;
}) {
  return (
    <div className="pager">
      <span>
        {total} records · Page {page} of{" "}
        {Math.max(1, Math.ceil(total / pageSize))}
      </span>
      <div>
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <button
          disabled={page * pageSize >= total}
          onClick={() => setPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function Heading({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="heading">
      <div>
        <div className="eyebrow">{eyebrow ?? "CHAINMED WORKSPACE"}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon">
        <HeartPulse size={24} />
      </span>
      <div>
        ChainMed<small>CARE. CONNECTED. PROTECTED.</small>
      </div>
    </div>
  );
}

export function Copy({
  value,
  label = "Copy",
}: {
  value: string;
  label?: string;
}) {
  const [copied, setCopied] = React.useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Copied" : label}
    </button>
  );
}
export function PasswordInput(
  props: React.InputHTMLAttributes<HTMLInputElement>,
) {
  const [show, setShow] = React.useState(false);
  return (
    <span className="password-control">
      <input
        {...props}
        aria-label={
          props["aria-label"] ??
          (props.name === "currentPassword"
            ? "Current password"
            : props.name === "newPassword"
              ? "New password"
              : "Password")
        }
        type={show ? "text" : "password"}
      />
      <button
        type="button"
        aria-label={(show ? "Hide" : "Show") + " " + (props.name ?? "password")}
        aria-pressed={show}
        onClick={() => setShow(!show)}
      >
        {show ? "Hide" : "Show"}
      </button>
    </span>
  );
}
export function Avatar({
  user,
  size = "normal",
}: {
  user: any;
  size?: "small" | "normal";
}) {
  const [src, setSrc] = React.useState("");
  React.useEffect(() => {
    let live = true;
    setSrc("");
    if (user?.avatarUrl)
      request(user.avatarUrl.replace(/^\/api/, ""))
        .then((r: any) => {
          if (live) setSrc(r.data.src);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [user?.avatarUrl]);
  return (
    <span
      className={"avatar" + (size === "small" ? " small" : "")}
      role="img"
      aria-label={
        user?.name ? `Current profile: ${user.name}` : "Profile unavailable"
      }
    >
      {src ? (
        <img src={src} alt="" />
      ) : (
        (user?.name ?? "?")
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((s: string) => s[0])
          .slice(0, 2)
          .join("")
      )}
    </span>
  );
}
