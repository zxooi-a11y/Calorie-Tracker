import { useState } from "react";
import { api, ApiError, getDevice, setDevice, setToken } from "../api";
import { Field, PinInput, RecoveryCode } from "../ui";

/** An invite link looks like /?invite=CODE. */
const invited = () => new URLSearchParams(location.search).get("invite") ?? "";

type Mode = "pin" | "signin" | "join" | "forgot" | "code" | "offerPin";

export default function SignIn({ needsOwner, setupKey, mail, onIn }: { needsOwner: boolean; setupKey: boolean; mail: boolean; onIn: () => void }) {
  const [mode, setMode] = useState<Mode>(() => (needsOwner || invited() ? "join" : getDevice() ? "pin" : "signin"));
  const [form, setForm] = useState(() => ({ username: "", password: "", again: "", code: invited(), pin: "" }));
  const [recovery, setRecovery] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const creating = mode === "join";
  const newPassword = creating || mode === "forgot";
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const username = form.username.trim().toLowerCase();

  const go = (next: Mode) => {
    setMode(next);
    setError("");
    setNote("");
    setForm((f) => ({ ...f, password: "", again: "", code: "", pin: "" }));
  };

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Signed in. Offer a PIN, unless this device already has one for this person. */
  const finish = () => {
    history.replaceState(null, "", location.pathname);
    if (getDevice()?.username === username) onIn();
    else setMode("offerPin");
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword && form.password !== form.again) return setError("The two passwords differ.");
    run(async () => {
      const action = creating ? "register" : mode === "forgot" ? "recover" : "signin";
      const r = await api("POST", "auth", { action, username, password: form.password, code: form.code });
      setToken(r.token);
      // A password that was just replaced took any PIN with it.
      if (mode === "forgot" && getDevice()?.username === username) setDevice(null);
      if (r.recoveryCode) {
        setRecovery(r.recoveryCode);
        setMode("code");
      } else finish();
    });
  }

  function unlock(pin: string) {
    setForm((f) => ({ ...f, pin }));
    if (pin.length !== 6 || busy) return;
    run(async () => {
      try {
        const { token } = await api("POST", "auth", { action: "pin", device: getDevice()?.token, pin });
        setToken(token);
        onIn();
      } catch (e) {
        setForm((f) => ({ ...f, pin: "" }));
        if (e instanceof ApiError && e.status === 410) {
          setDevice(null);
          setMode("signin");
        }
        throw e;
      }
    });
  }

  const sendCode = () => run(async () => {
    if (!username) throw new Error("Enter your username first.");
    await api("POST", "auth", { action: "emailCode", username });
    setNote("If that account has a backup email, a code is on its way. It works for 15 minutes.");
  });

  const savePin = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      // The password typed a moment ago confirms it.
      const { device } = await api("POST", "account", { action: "setPin", pin: form.pin, password: form.password });
      setDevice({ token: device, username });
      onIn();
    });
  };

  const title = {
    pin: `Enter your PIN, ${getDevice()?.username ?? ""}.`,
    signin: "Sign in to your diary.",
    join: needsOwner ? "Create your account. As the first one, it can invite other people." : "Create your account with your invite.",
    forgot: "Set a new password.",
    code: "",
    offerPin: "Set a 6-digit PIN, so next time you don't need your password on this device.",
  }[mode];

  return (
    <main className="centre">
      <div className="card lock">
        <h1>Macros</h1>
        {title && <p className="muted">{title}</p>}
        {mode === "code" && <RecoveryCode code={recovery} onDone={finish} />}
        {mode === "pin" && (
          <form onSubmit={(e) => e.preventDefault()}>
            <Field label="PIN"><PinInput value={form.pin} onChange={unlock} autoFocus /></Field>
            {error && <p className="error">{error}</p>}
            <button type="button" className="plain" onClick={() => go("signin")}>Use password instead</button>
          </form>
        )}
        {mode === "offerPin" && (
          <form onSubmit={savePin}>
            <Field label="New PIN"><PinInput value={form.pin} onChange={(pin) => setForm((f) => ({ ...f, pin }))} autoFocus /></Field>
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={busy || form.pin.length !== 6}>Set PIN</button>
            <button type="button" className="plain" onClick={onIn}>Not now</button>
          </form>
        )}
        {(mode === "signin" || mode === "join" || mode === "forgot") && (
          <form onSubmit={submit}>
            {creating && !needsOwner && (
              <Field label="Invite code">
                <input value={form.code} required autoCapitalize="none" autoCorrect="off" onChange={set("code")} />
              </Field>
            )}
            {creating && needsOwner && setupKey && (
              <Field label="Setup key">
                <input type="password" value={form.code} required autoComplete="off" onChange={set("code")} />
              </Field>
            )}
            <Field label="Username">
              <input value={form.username} required minLength={creating ? 3 : 1} maxLength={30} autoComplete="username"
                autoCapitalize="none" autoCorrect="off" onChange={set("username")} />
            </Field>
            {mode === "forgot" && (
              <>
                <Field label={mail ? "Recovery code or emailed code" : "Recovery code"}>
                  <input value={form.code} required autoCapitalize="characters" autoCorrect="off" autoComplete="one-time-code" onChange={set("code")} />
                </Field>
                {mail && <button type="button" disabled={busy} onClick={sendCode}>Email me a code</button>}
                {note && <p className="note">{note}</p>}
              </>
            )}
            <Field label={mode === "forgot" ? "New password" : "Password"}>
              <input type="password" value={form.password} required minLength={newPassword ? 8 : 1}
                autoComplete={newPassword ? "new-password" : "current-password"} onChange={set("password")} />
            </Field>
            {newPassword && (
              <Field label="Repeat password">
                <input type="password" value={form.again} required autoComplete="new-password" onChange={set("again")} />
              </Field>
            )}
            {error && <p className="error">{error}</p>}
            <button className="primary" disabled={busy}>{creating ? "Create account" : mode === "forgot" ? "Set new password" : "Sign in"}</button>
            {mode === "signin" && (
              <>
                <button type="button" className="plain" onClick={() => go("forgot")}>Forgot password?</button>
                <button type="button" className="plain" onClick={() => go("join")}>I have an invite code</button>
                {getDevice() && <button type="button" className="plain" onClick={() => go("pin")}>Use PIN instead</button>}
              </>
            )}
            {(mode === "forgot" || (creating && !needsOwner)) && (
              <button type="button" className="plain" onClick={() => go("signin")}>Back to sign in</button>
            )}
          </form>
        )}
      </div>
    </main>
  );
}
