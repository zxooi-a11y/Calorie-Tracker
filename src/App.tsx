import { useCallback, useEffect, useState } from "react";
import { api, setToken, type User } from "./api";
import { isoDay } from "./util";
import { Icon } from "./ui";
import SignIn from "./screens/SignIn";
import Home from "./screens/Home";
import Profile from "./screens/Profile";
import Add from "./screens/Add";

export default function App() {
  const [auth, setAuth] = useState<{ user: User | null; needsOwner: boolean; setupKey: boolean; mail: boolean }>(); // undefined while checking
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"home" | "profile">("home");
  const [day, setDay] = useState(isoDay());
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0); // bumped after any change so screens reload

  const check = useCallback(() => {
    setError("");
    api("GET", "auth").then(setAuth).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    check();
    // The server no longer accepts this device's session.
    const signedOut = () => { setToken(null); setAdding(false); setTab("home"); check(); };
    window.addEventListener("signed-out", signedOut);
    // A phone keeps the page alive for days, so check again whenever it comes back into view.
    const resumed = () => { if (!document.hidden && localStorage.getItem("token")) api("GET", "auth").then((a) => !a.user && signedOut()).catch(() => {}); };
    document.addEventListener("visibilitychange", resumed);
    return () => {
      window.removeEventListener("signed-out", signedOut);
      document.removeEventListener("visibilitychange", resumed);
    };
  }, [check]);

  if (!auth) {
    return <main className="centre">{error ? <><p>{error}</p><button onClick={check}>Retry</button></> : <p className="muted">Loading…</p>}</main>;
  }
  if (!auth.user) return <SignIn needsOwner={auth.needsOwner} setupKey={auth.setupKey} mail={auth.mail} onIn={check} />;

  return (
    <>
      <main>
        {tab === "home"
          ? <Home day={day} setDay={setDay} version={version} changed={() => setVersion((v) => v + 1)} />
          : <Profile user={auth.user} changed={() => setVersion((v) => v + 1)} />}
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
