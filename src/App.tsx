import { useCallback, useEffect, useState } from "react";
import { api, setToken } from "./api";
import { isoDay } from "./util";
import { Icon } from "./ui";
import Lock from "./screens/Lock";
import Home from "./screens/Home";
import Profile from "./screens/Profile";
import Add from "./screens/Add";

export default function App() {
  const [auth, setAuth] = useState<"checking" | "setup" | "locked" | "open">("checking");
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"home" | "profile">("home");
  const [day, setDay] = useState(isoDay());
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0); // bumped after any change so screens reload

  const check = useCallback(() => {
    setError("");
    api<{ needsSetup: boolean; signedIn: boolean }>("GET", "auth")
      .then((a) => setAuth(a.signedIn ? "open" : a.needsSetup ? "setup" : "locked"))
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    check();
    const lock = () => { setToken(null); setAuth("locked"); setAdding(false); };
    window.addEventListener("locked", lock);
    return () => window.removeEventListener("locked", lock);
  }, [check]);

  if (auth === "checking") {
    return <main className="centre">{error ? <><p>{error}</p><button onClick={check}>Retry</button></> : <p className="muted">Loading…</p>}</main>;
  }
  if (auth !== "open") return <Lock setup={auth === "setup"} onOpen={() => setAuth("open")} />;

  return (
    <>
      <main>
        {tab === "home"
          ? <Home day={day} setDay={setDay} version={version} changed={() => setVersion((v) => v + 1)} />
          : <Profile changed={() => setVersion((v) => v + 1)} />}
      </main>
      <nav>
        <button className={tab === "home" ? "on" : ""} onClick={() => setTab("home")}><Icon name="home" filled />Home</button>
        <button className="add" onClick={() => setAdding(true)} aria-label="Add food"><Icon name="plus" size={30} /></button>
        <button className={tab === "profile" ? "on" : ""} onClick={() => setTab("profile")}><Icon name="person" filled />Profile</button>
      </nav>
      {adding && (
        <Add day={day} onClose={() => setAdding(false)}
          onSaved={() => { setAdding(false); setTab("home"); setVersion((v) => v + 1); }} />
      )}
    </>
  );
}
