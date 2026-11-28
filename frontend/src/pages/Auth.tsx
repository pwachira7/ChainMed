import { PasswordInput } from "../components/ui";
import { PrivacyNotice } from "./Privacy";
import React from "react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, ShieldCheck, Link2 } from "lucide-react";
import { ErrorBox } from "../components/ui";
import { Brand } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { post, setToken } from "../services/api";

export function AuthPage({ register = false }: { register?: boolean }) {
  const { setUser } = useAuth();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      if (register) {
        await post("/auth/register", {
          name: f.get("name"),
          email: f.get("email"),
          password: f.get("password"),
        });
        navigate("/login");
      } else {
        const result = await post("/auth/login", {
          email: f.get("email"),
          password: f.get("password"),
        });
        setToken(result.data.accessToken);
        setUser(result.data.user);
        navigate("/");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page">
      <section className="auth-story">
        <Brand />
        <div>
          <span className="eyebrow">A SAFER STANDARD OF CARE</span>
          <h1>
            Every action matters.
            <br />
            Every record counts.
          </h1>
          <p>
            Coordinate care with confidence. Secure operations, clear
            accountability, and independently verifiable audit trails.
          </p>
          <div className="auth-pills">
            <span>
              <ShieldCheck size={18} /> Role-based access
            </span>
            <span>
              <Link2 size={18} /> Blockchain integrity
            </span>
          </div>
        </div>
        <small>ChainMed · Care operations & integrity platform</small>
      </section>
      <section className="auth-form">
        <div className="auth-card">
          <span className="eyebrow">YOUR SECURE WORKSPACE</span>
          <h2>{register ? "Join your care community" : "Welcome back"}</h2>
          <p>
            {register
              ? "Create an account to report and track care needs."
              : "Sign in to continue to ChainMed."}
          </p>
          <ErrorBox error={error} />
          <form onSubmit={submit}>
            {register && (
              <label>
                Full name
                <input name="name" required minLength={2} autoComplete="name" />
              </label>
            )}
            <label>
              Email address
              <input
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
              />
            </label>
            <label>
              Password
              <PasswordInput
                name="password"
                type="password"
                minLength={register ? 12 : 1}
                maxLength={128}
                required
                autoComplete={register ? "new-password" : "current-password"}
              />
            </label>
            {register && (
              <small>
                Use at least 12 characters and at most 72 UTF-8 bytes.
              </small>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? "Please wait…"
                : register
                  ? "Create account"
                  : "Sign in securely"}
              <ArrowRight size={17} />
            </button>
          </form>
          <details>
            <summary>Privacy notice</summary>
            <PrivacyNotice />
          </details>
          <p className="auth-link">
            {register ? "Already registered?" : "New to ChainMed?"}{" "}
            <Link to={register ? "/login" : "/register"}>
              {register ? "Sign in" : "Create an account"}
            </Link>
          </p>
          {!register && (
            <Link to="/reset" className="subtle">
              Forgot your password?
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}

export function ResetPage() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="splash">
      <div className="panel auth-card">
        <Brand />
        <h2>Reset your password</h2>
        <p>
          This local app sends no reset email. After requesting a reset, ask the
          local operator for the private reset token. It expires after 15
          minutes and works once.
        </p>
        <ErrorBox error={error} />
        <p role="status">{message}</p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            try {
              const r = await post("/auth/forgot-password", {
                email: new FormData(e.currentTarget).get("email"),
              });
              setMessage(r.data.message);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Email address
            <input name="email" type="email" required />
          </label>
          <button className="primary" disabled={busy}>
            Request reset
          </button>
        </form>
        <h3>Use a token supplied by the local operator</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            const f = new FormData(e.currentTarget);
            try {
              await post("/auth/reset-password", {
                token: f.get("token"),
                newPassword: f.get("password"),
              });
              setMessage("Password changed. Sign in again.");
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Reset token
            <input
              name="token"
              required
              minLength={64}
              maxLength={64}
              autoComplete="off"
            />
          </label>
          <label>
            New password
            <PasswordInput
              name="password"
              minLength={12}
              maxLength={128}
              required
              autoComplete="new-password"
            />
          </label>
          <small>
            Password policy: at least 12 characters and at most 72 UTF-8 bytes.
          </small>
          <button className="primary" disabled={busy}>
            Set new password
          </button>
        </form>
        <Link to="/login">Back to sign in</Link>
      </div>
    </div>
  );
}
