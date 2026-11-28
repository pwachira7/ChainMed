import {
  SearchFilters,
  useFilters,
  options,
} from "../components/SearchFilters";
import { Avatar, Pager, PasswordInput, Copy } from "../components/ui";
import React from "react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Bell, X } from "lucide-react";
import { Badge } from "../components/ui";
import { ErrorBox } from "../components/ui";
import { Heading } from "../components/ui";
import { useData } from "../hooks/useData";
import { useAuth } from "../contexts/AuthContext";
import { post, setToken } from "../services/api";
import { labels, date } from "../utils/format";

export function UserList() {
  const f = useFilters();
  const { data, error, loading, reload } = useData("/users" + f.query);
  const [busy, setBusy] = useState(false);
  const [newRole, setNewRole] = useState("");
  const [err, setErr] = useState("");
  const [selected, setSelected] = useState<any>(null);
  const { user } = useAuth();
  return (
    <>
      <Heading
        title="Team & access"
        description="Manage account permissions using the principle of least privilege."
      />
      <SearchFilters
        context="users"
        f={f}
        choices={{
          role: {
            label: "Role",
            options: options(["ADMIN", "STAFF", "AUDITOR", "CITIZEN"], labels),
          },
          active: {
            label: "Account status",
            options: [
              { value: "true", label: "Active" },
              { value: "false", label: "Disabled" },
            ],
          },
        }}
      />
      <ErrorBox error={error || err} />
      {loading && <p role="status">Loading team…</p>}
      <p className="scroll-hint">
        Scroll horizontally to see all account controls.
      </p>
      <section className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Team member</th>
              <th>Email</th>
              <th>Role</th>
              <th>Account</th>
              <th>Access</th>
            </tr>
          </thead>
          <tbody>
            {data?.data.map((u: any) => (
              <tr key={u.id}>
                <td>
                  <Avatar user={u} />
                  <strong>{u.name}</strong>
                  <small>User {u.id}</small>
                  <small>
                    Last login:{" "}
                    {u.lastLoginAt ? date(u.lastLoginAt) : "Not recorded"}
                  </small>
                  <Link to={"/audit?actorId=" + u.id}>
                    View authorised audit activity
                  </Link>
                </td>
                <td>{u.email}</td>
                <td>{labels[u.role]}</td>
                <td>
                  <Badge value={u.active ? "ACTIVE" : "DISABLED"} />
                </td>
                <td>
                  <button
                    disabled={u.id === user!.id}
                    onClick={() => {
                      setSelected(u);
                      setNewRole(u.role);
                    }}
                  >
                    Manage access
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <Pager
        page={f.page}
        setPage={f.setPage}
        total={data?.pagination.total ?? 0}
      />
      {selected && (
        <div className="modal-backdrop">
          <section
            className="panel modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="access-title"
          >
            <button
              className="close"
              aria-label="Close"
              onClick={() => setSelected(null)}
            >
              <X size={20} />
            </button>
            <h2 id="access-title">Manage {selected.name}</h2>
            <p>Changing access revokes this user’s active sessions.</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                setBusy(true);
                const f = new FormData(e.currentTarget);
                try {
                  await post(
                    "/users/" + selected.id,
                    {
                      role: f.get("role"),
                      active: f.get("active") === "true",
                      reason: f.get("reason"),
                      confirmAdmin: f.get("confirmAdmin") === "on",
                    },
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
                Role
                <select
                  name="role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                >
                  {Object.entries(labels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Account status
                <select name="active" defaultValue={String(selected.active)}>
                  <option value="true">Active</option>
                  <option value="false">Disabled</option>
                </select>
              </label>
              <label>
                Reason for access change
                <textarea
                  name="reason"
                  required
                  minLength={10}
                  maxLength={500}
                />
              </label>
              {newRole === "ADMIN" && selected.role !== "ADMIN" && (
                <label className="notice">
                  <input name="confirmAdmin" type="checkbox" required />I
                  confirm granting administrator access to this account,
                  including access to audit evidence and account management.
                </label>
              )}
              <button className="primary" disabled={busy}>
                Confirm access change
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}

export function Notifications() {
  const { data, error, reload } = useData("/notifications");
  const [err, setErr] = useState("");
  return (
    <>
      <Heading
        title="Notifications"
        description="Stay informed about integrity findings and investigation needs."
      >
        <span>{data?.unreadCount ?? 0} unread</span>
        <button
          onClick={async () => {
            try {
              await post("/notifications/read-all", {}, "PATCH");
              await reload();
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
        >
          Mark all as read
        </button>
      </Heading>
      <ErrorBox error={error || err} />
      <section className="panel">
        {data?.data.length ? (
          data.data.map((n: any) => (
            <div className="activity-row" key={n.id}>
              <span className="activity-icon">
                <Bell size={19} />
              </span>
              <div>
                <Link to={"/findings?findingId=" + n.findingId}>
                  <strong>{n.title}</strong>
                </Link>
                <small>{date(n.createdAt)}</small>
              </div>
              {!n.readAt ? (
                <button
                  onClick={async () => {
                    try {
                      await post("/notifications/" + n.id, {}, "PATCH");
                      await reload();
                    } catch (e) {
                      setErr((e as Error).message);
                    }
                  }}
                >
                  Mark as read
                </button>
              ) : (
                <Badge value="READ" />
              )}
            </div>
          ))
        ) : (
          <div className="empty">
            <Bell size={28} />
            <h2>You’re up to date</h2>
            <p>New notifications will appear here.</p>
          </div>
        )}
      </section>
    </>
  );
}

export function Profile() {
  const { user, setUser } = useAuth();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  return (
    <>
      <Heading
        title="My account"
        description="Keep your profile and account security up to date."
      />
      <ErrorBox error={error} />
      {message && (
        <p className="success-message" role="status">
          {message}
        </p>
      )}
      <section className="panel mt">
        <h2>Profile photo (optional)</h2>
        <Avatar user={user} />
        <p>
          Photos are visual aids. Names and permanent user IDs identify
          accounts. Photos beside historical activity show the current profile.
        </p>
        <p>
          JPEG, PNG or WebP; maximum 2 MB and 4096 × 4096 pixels. Photos are
          re-encoded and metadata removed.
        </p>
        <label>
          {user!.avatarUrl ? "Change photo" : "Upload photo"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > 2 * 1024 * 1024) {
                setError("Photo must be at most 2 MB");
                return;
              }
              try {
                const bytes = new Uint8Array(await file.arrayBuffer());
                let binary = "";
                for (const b of bytes) binary += String.fromCharCode(b);
                const r = await post(
                  "/auth/photo",
                  { image: btoa(binary) },
                  "PUT",
                );
                setUser(r.data);
                setMessage("Photo updated.");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          />
        </label>
        {user!.avatarUrl && (
          <button
            onClick={async () => {
              try {
                const r = await post("/auth/photo", {}, "DELETE");
                setUser(r.data);
                setMessage("Photo removed.");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Remove photo
          </button>
        )}
        <p>
          Permanent user ID: <code>{user!.id}</code>{" "}
          <Copy value={user!.id} label="Copy user ID" />
        </p>
      </section>
      <div className="form-layout">
        <section className="panel">
          <h2>Profile details</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const r = await post(
                  "/auth/profile",
                  { name: new FormData(e.currentTarget).get("name") },
                  "PATCH",
                );
                setUser(r.data);
                setMessage("Profile updated.");
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label>
              Full name
              <input
                name="name"
                defaultValue={user!.name}
                minLength={2}
                maxLength={80}
                required
              />
            </label>
            <label>
              Email address
              <input value={user!.email} readOnly />
            </label>
            <label>
              Assigned role
              <input value={labels[user!.role]} readOnly />
            </label>
            <button className="primary">Save profile</button>
          </form>
        </section>
        <section className="panel">
          <h2>Change password</h2>
          <p>
            Use at least 12 characters and at most 72 UTF-8 bytes. Changing your
            password signs you out of all sessions.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                await post("/auth/password", {
                  currentPassword: f.get("currentPassword"),
                  newPassword: f.get("newPassword"),
                });
                setToken();
                setUser(null);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label>
              Current password
              <PasswordInput
                name="currentPassword"
                type="password"
                required
                autoComplete="current-password"
              />
            </label>
            <label>
              New password
              <PasswordInput
                name="newPassword"
                type="password"
                minLength={12}
                maxLength={128}
                required
                autoComplete="new-password"
              />
            </label>
            <button className="primary">Change password & sign out</button>
          </form>
        </section>
      </div>
    </>
  );
}
