import { useEffect, useState } from "react";
import { api, setToken, type User } from "../api";
import { Field, Sheet } from "../ui";

export function ChangePassword({ username, onClose }: { username: string; onClose: () => void }) {
  const [form, setForm] = useState({ current: "", password: "", again: "" });
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (form.password !== form.again) return setError("The two new passwords differ.");
    setBusy(true);
    setError("");
    try {
      const { token } = await api<{ token: string }>("POST", "auth", { action: "password", current: form.current, password: form.password });
      setToken(token);
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Change password" onClose={onClose}>
      {done ? (
        <>
          <p>Password changed. Your other devices have been signed out.</p>
          <button className="primary" onClick={onClose}>Done</button>
        </>
      ) : (
        <form onSubmit={save}>
          {/* Lets password managers know which login this is. */}
          <input value={username} autoComplete="username" readOnly hidden />
          <Field label="Current password"><input type="password" value={form.current} required autoComplete="current-password" onChange={set("current")} /></Field>
          <Field label="New password"><input type="password" value={form.password} required minLength={8} autoComplete="new-password" onChange={set("password")} /></Field>
          <Field label="Repeat new password"><input type="password" value={form.again} required autoComplete="new-password" onChange={set("again")} /></Field>
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={busy}>Change password</button>
        </form>
      )}
    </Sheet>
  );
}

/** Owner only: invite people, reset a forgotten password, remove an account. */
export function People({ onClose }: { onClose: () => void }) {
  const [users, setUsers] = useState<User[]>();
  const [invite, setInvite] = useState<{ link: string; days: number }>();
  const [temporary, setTemporary] = useState<{ username: string; password: string }>();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const load = () => api<User[]>("GET", "users").then(setUsers);
  const run = (task: () => Promise<unknown>) => { setError(""); task().catch((e) => setError(e.message)); };
  useEffect(() => { run(load); }, []);

  const createInvite = () => run(async () => {
    const { code, days } = await api<{ code: string; days: number }>("POST", "users", { action: "invite" });
    setInvite({ link: `${location.origin}/?invite=${code}`, days });
    setCopied(false);
  });
  const copy = () => run(async () => {
    await navigator.clipboard.writeText(invite!.link);
    setCopied(true);
  });
  const reset = (user: User) => run(async () => {
    if (!confirm(`Give ${user.username} a temporary password? Their current one stops working.`)) return;
    const { password } = await api<{ password: string }>("POST", "users", { action: "reset", id: user.id });
    setTemporary({ username: user.username, password });
  });
  const remove = (user: User) => run(async () => {
    if (!confirm(`Remove ${user.username}? Their diary, recipes and foods are deleted for good.`)) return;
    await api("DELETE", `users?id=${user.id}`);
    setTemporary(undefined);
    await load();
  });

  return (
    <Sheet title="People" onClose={onClose}>
      <button className="primary" onClick={createInvite}>Create invite link</button>
      {invite && (
        <>
          <p className="muted small">Send this to one person. It works once, within {invite.days} days.</p>
          <input className="invite" readOnly value={invite.link} aria-label="Invite link" onFocus={(e) => e.target.select()} />
          <button onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
        </>
      )}
      {error && <p className="error">{error}</p>}
      {temporary && (
        <p className="note">
          Temporary password for <b>{temporary.username}</b>: <b className="secret">{temporary.password}</b><br />
          It is shown only now. Ask them to change it after signing in.
        </p>
      )}
      <ul className="list">
        {users?.map((u) => (
          <li key={u.id}>
            <span><b>{u.username}</b>{u.is_owner && <small>Owner (you)</small>}</span>
            {!u.is_owner && (
              <>
                <button className="chip" onClick={() => reset(u)} aria-label={`Reset password for ${u.username}`}>Reset password</button>
                <button className="chip danger" onClick={() => remove(u)} aria-label={`Remove ${u.username}`}>Remove</button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
