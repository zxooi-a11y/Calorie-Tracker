import { useState } from "react";
import { api, setToken } from "../api";
import { Field } from "../ui";

/** An invite link looks like /?invite=CODE. */
const invited = () => new URLSearchParams(location.search).get("invite") ?? "";

export default function SignIn({ needsOwner, setupKey, onIn }: { needsOwner: boolean; setupKey: boolean; onIn: () => void }) {
  const [joining, setJoining] = useState(() => !!invited());
  const [form, setForm] = useState(() => ({ username: "", password: "", again: "", code: invited() }));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const creating = needsOwner || joining;
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (creating && form.password !== form.again) return setError("The two passwords differ.");
    setBusy(true);
    setError("");
    try {
      const { username, password, code } = form;
      const { token } = await api<{ token: string }>("POST", "auth", { action: creating ? "register" : "signin", username, password, code });
      setToken(token);
      history.replaceState(null, "", location.pathname);
      onIn();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="centre">
      <form onSubmit={submit} className="card lock">
        <h1>Macros</h1>
        <p className="muted">
          {needsOwner ? "Create your account. As the first one, it can invite other people."
            : joining ? "Create your account with your invite." : "Sign in to your diary."}
        </p>
        {joining && !needsOwner && (
          <Field label="Invite code">
            <input value={form.code} required autoCapitalize="none" autoCorrect="off" onChange={set("code")} />
          </Field>
        )}
        {needsOwner && setupKey && (
          <Field label="Setup key">
            <input type="password" value={form.code} required autoComplete="off" onChange={set("code")} />
          </Field>
        )}
        <Field label="Username">
          <input value={form.username} required minLength={creating ? 3 : 1} maxLength={30} autoComplete="username"
            autoCapitalize="none" autoCorrect="off" onChange={set("username")} />
        </Field>
        <Field label="Password">
          <input type="password" value={form.password} required minLength={creating ? 8 : 1}
            autoComplete={creating ? "new-password" : "current-password"} onChange={set("password")} />
        </Field>
        {creating && (
          <Field label="Repeat password">
            <input type="password" value={form.again} required autoComplete="new-password" onChange={set("again")} />
          </Field>
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>{creating ? "Create account" : "Sign in"}</button>
        {!needsOwner && (
          <button type="button" className="plain" onClick={() => { setJoining(!joining); setError(""); }}>
            {joining ? "I already have an account" : "I have an invite code"}
          </button>
        )}
      </form>
    </main>
  );
}
