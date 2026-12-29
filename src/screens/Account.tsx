import { useEffect, useState } from "react";
import { api, getDevice, setDevice, setToken, type User } from "../api";
import { Field, PinInput, RecoveryCode, Sheet } from "../ui";

interface Ways { email: string | null; pending: string | null; hasRecovery: boolean; mail: boolean }
type Open = "" | "pin" | "recovery" | "email" | "password";

/** The ways into your own account. Anything that changes one asks for the password first. */
export function Security({ username, onClose }: { username: string; onClose: () => void }) {
  const [ways, setWays] = useState<Ways>();
  const [open, setOpen] = useState<Open>("");
  const [form, setForm] = useState({ password: "", pin: "", email: "", code: "", next: "", again: "" });
  const [recovery, setRecovery] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasPin, setHasPin] = useState(() => getDevice()?.username === username);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const load = () => api<Ways>("GET", "account").then(setWays).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const show = (next: Open, note = "") => {
    setOpen(next);
    setMessage(note);
    setError("");
    setForm({ password: "", pin: "", email: "", code: "", next: "", again: "" });
  };

  async function send(action: string, extra: object = {}) {
    setBusy(true);
    setError("");
    try {
      return await api("POST", "account", { action, password: form.password, device: getDevice()?.token, ...extra });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (open === "pin") {
      const r = await send("setPin", { pin: form.pin });
      if (!r) return;
      setDevice({ token: r.device, username });
      setHasPin(true);
      show("", "PIN set on this device.");
    } else if (open === "recovery") {
      const r = await send("recoveryCode");
      if (!r) return;
      setRecovery(r.recoveryCode);
      load();
    } else if (open === "email") {
      const r = await send(ways?.pending ? "verifyEmail" : "email", ways?.pending ? { code: form.code } : { email: form.email });
      if (!r) return;
      await load();
      if (ways?.pending) show("", "Backup email saved.");
    } else if (open === "password") {
      if (form.next !== form.again) return setError("The two new passwords differ.");
      const r = await send("password", { next: form.next });
      if (!r) return;
      setToken(r.token);
      show("", "Password changed. Your other devices have been signed out.");
    }
  }

  async function removePin() {
    if (!(await send("removePin"))) return;
    setDevice(null);
    setHasPin(false);
    show("", "PIN turned off on this device.");
  }
  async function removeEmail() {
    if (!(await send("removeEmail"))) return;
    await load();
    show("", "Backup email removed.");
  }

  const password = (
    <Field label="Your password">
      <input type="password" value={form.password} required autoComplete="current-password" onChange={set("password")} />
    </Field>
  );
  const titles = { "": "Sign-in & security", pin: "6-digit PIN", recovery: "Recovery code", email: "Backup email", password: "Change password" };

  return (
    <Sheet title={titles[open]} onClose={onClose} onBack={open ? () => { setRecovery(""); show(""); } : undefined}>
      {!open && (
        <>
          {message && <p className="note">{message}</p>}
          {ways && !ways.hasRecovery && <p className="note">You have no recovery code yet. Create one so you can get back in if you forget your password.</p>}
          <ul className="list settings">
            <li><button onClick={() => show("pin")}><span><b>6-digit PIN</b><small>{hasPin ? "On for this device" : "Off on this device"}</small></span></button></li>
            <li><button onClick={() => show("recovery")}><span><b>Recovery code</b><small>{ways?.hasRecovery ? "Created" : "Not created"}</small></span></button></li>
            <li><button onClick={() => show("email")}><span><b>Backup email</b><small>{ways?.email ?? (ways?.pending ? "Waiting for the code" : "Not set")}</small></span></button></li>
            <li><button onClick={() => show("password")}><span><b>Password</b><small>Change it</small></span></button></li>
          </ul>
          <p className="muted small">You are signed out after 7 days without using the app.</p>
        </>
      )}
      {open === "recovery" && recovery ? (
        <RecoveryCode code={recovery} onDone={() => { setRecovery(""); show(""); }} />
      ) : open === "email" && ways && !ways.mail ? (
        <p>Email sending has not been set up for this app yet, so a backup email cannot be used. Your recovery code works without it.</p>
      ) : open && (
        <form onSubmit={submit}>
          {/* Lets password managers know which login this is. */}
          <input value={username} autoComplete="username" readOnly hidden />
          {open === "pin" && (
            <>
              <p className="muted">Unlocks the app on this device instead of your username and password. Five wrong tries turn it off.</p>
              <Field label="New PIN"><PinInput value={form.pin} onChange={(pin) => setForm((f) => ({ ...f, pin }))} /></Field>
              {password}
              <button className="primary" disabled={busy || form.pin.length !== 6}>{hasPin ? "Change PIN" : "Turn on PIN"}</button>
              {hasPin && <button type="button" className="danger" onClick={removePin}>Turn off PIN on this device</button>}
            </>
          )}
          {open === "recovery" && (
            <>
              <p className="muted">A code you keep somewhere safe. With it you can set a new password. It works once{ways?.hasRecovery ? ", and creating a new one cancels the old one" : ""}.</p>
              {password}
              <button className="primary" disabled={busy}>{ways?.hasRecovery ? "Create a new code" : "Create code"}</button>
            </>
          )}
          {open === "email" && (ways?.pending ? (
            <>
              <p className="muted">Enter the 8-digit code sent to {ways.pending}.</p>
              <Field label="Code from the email"><input value={form.code} required inputMode="numeric" autoComplete="one-time-code" onChange={set("code")} /></Field>
              <button className="primary" disabled={busy}>Confirm email</button>
              <button type="button" onClick={async () => { if (await send("removeEmail")) load(); }}>Use a different address</button>
            </>
          ) : (
            <>
              <p className="muted">If you forget your password, a code can be sent here.{ways?.email ? ` Now: ${ways.email}.` : ""}</p>
              <Field label="Email address"><input type="email" value={form.email} required autoComplete="email" onChange={set("email")} /></Field>
              {password}
              <button className="primary" disabled={busy}>Send confirmation code</button>
              {ways?.email && <button type="button" className="danger" disabled={!form.password} onClick={removeEmail}>Remove email (enter password first)</button>}
            </>
          ))}
          {open === "password" && (
            <>
              <Field label="Current password"><input type="password" value={form.password} required autoComplete="current-password" onChange={set("password")} /></Field>
              <Field label="New password"><input type="password" value={form.next} required minLength={8} autoComplete="new-password" onChange={set("next")} /></Field>
              <Field label="Repeat new password"><input type="password" value={form.again} required autoComplete="new-password" onChange={set("again")} /></Field>
              <button className="primary" disabled={busy}>Change password</button>
            </>
          )}
          {error && <p className="error">{error}</p>}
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
