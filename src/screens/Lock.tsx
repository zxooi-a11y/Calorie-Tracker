import { useState } from "react";
import { api, setToken } from "../api";
import { Field } from "../ui";

export default function Lock({ setup, onOpen }: { setup: boolean; onOpen: () => void }) {
  const [passcode, setPasscode] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (setup && passcode !== again) return setError("The two passcodes differ.");
    setBusy(true);
    setError("");
    try {
      const { token } = await api<{ token: string }>("POST", "auth", { passcode });
      setToken(token);
      onOpen();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="centre">
      <form onSubmit={submit} className="card lock">
        <h1>Macros</h1>
        <p className="muted">{setup ? "Choose a passcode. You will need it on each new device." : "Enter your passcode."}</p>
        <Field label="Passcode">
          <input type="password" value={passcode} minLength={setup ? 6 : 1} required autoFocus
            autoComplete={setup ? "new-password" : "current-password"} onChange={(e) => setPasscode(e.target.value)} />
        </Field>
        {setup && (
          <Field label="Repeat it">
            <input type="password" value={again} required autoComplete="new-password" onChange={(e) => setAgain(e.target.value)} />
          </Field>
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>{setup ? "Set passcode" : "Unlock"}</button>
      </form>
    </main>
  );
}
