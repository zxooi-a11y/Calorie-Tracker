import { useEffect, useState, type ReactNode, useRef } from "react";

const PATHS = {
  home: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  person: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm-8 9c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  camera: "M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
  label: "M5 3h14v18H5zM8 7h8M8 11h8M8 15h5",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm5-2 4.5 4.5",
  pen: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  book: "M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2zm0 15a2 2 0 0 0 2 1h13v-3",
  flame: "M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-4 1-6 2-9.500z",
  trash: "M5 7h14M9 7V4h6v3M7 7l1 14h8l1-14",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
} as const;

export function Icon({ name, size = 22, filled = false }: { name: keyof typeof PATHS; size?: number; filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? "currentColor" : "none"}
      stroke="currentColor" strokeWidth={filled ? 1.2 : 2} strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Ring({ value, color, children }: { value: number; color: string; children?: ReactNode }) {
  const r = 42;
  const length = 2 * Math.PI * r;
  const share = Math.max(0, Math.min(1, value || 0));
  return (
    <div className="ring">
      <svg viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} className="track" />
        {share > 0 && (
          <circle cx="50" cy="50" r={r} className="arc" stroke={color} strokeDasharray={length}
            strokeDashoffset={length * (1 - share)} transform="rotate(-90 50 50)" />
        )}
      </svg>
      <span className="core" style={{ color }}>{children}</span>
    </div>
  );
}

export function Sheet({ title, onClose, onBack, children }: { title: string; onClose: () => void; onBack?: () => void; children: ReactNode }) {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="sheet" role="dialog" aria-label={title}>
        <header>
          {onBack ? <button className="plain" onClick={onBack} aria-label="Back"><Icon name="left" /></button> : <span className="spacer" />}
          <h2>{title}</h2>
          <button className="plain" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </header>
        <div className="body">{children}</div>
      </section>
    </div>
  );
}

export function Field({ label, doubt, children }: { label: string; doubt?: boolean; children: ReactNode }) {
  return <label className={doubt ? "field doubt" : "field"}><span>{label}</span>{children}</label>;
}

export function NumberInput({ value, onChange, placeholder }: { value: string | number; onChange: (v: string) => void; placeholder?: string }) {
  return <input type="number" inputMode="decimal" min="0" step="any" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function PinInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <input className="pin" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={value} autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} />
  );
}

/** Shown once, when a recovery code is made: the server only keeps a hash of it. */
export function RecoveryCode({ code, onDone }: { code: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack">
      <p>Your recovery code. Write it down or save it somewhere safe. <b>It is shown only now.</b></p>
      <p className="note secret centred" data-testid="recovery-code">{code}</p>
      <button type="button" onClick={() => navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy code"}</button>
      <button type="button" className="primary" onClick={onDone}>I have saved it</button>
    </div>
  );
}

const REVEAL = 56;

/** A row that slides right under the finger to show a delete button behind it. */
export function SwipeRow({ label, onDelete, children }: { label: string; onDelete: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState<number>();
  const start = useRef<{ x: number; y: number; from: number }>(undefined);
  const offset = drag ?? (open ? REVEAL : 0);

  function move(e: React.PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s) return;
    const dx = e.clientX - s.x;
    if (drag === undefined) {
      const dy = Math.abs(e.clientY - s.y);
      if (dy > 10 && dy > Math.abs(dx)) start.current = undefined; // scrolling, not swiping
      if (dy > Math.abs(dx) || Math.abs(dx) < 10) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      (document.activeElement as HTMLElement | null)?.blur(); // puts the keyboard away
    }
    setDrag(Math.max(0, Math.min(REVEAL, s.from + dx)));
  }
  function end() {
    if (drag !== undefined) setOpen(drag > REVEAL / 2);
    setDrag(undefined);
    start.current = undefined;
  }

  return (
    <div className="swipe">
      {/* Also reachable with the keyboard, which shows it. */}
      <button type="button" className={offset ? "remove shown" : "remove"} aria-label={label} onClick={onDelete}
        onFocus={(e) => e.target.matches(":focus-visible") && setOpen(true)} onBlur={() => setOpen(false)}>
        <Icon name="close" />
      </button>
      <div className="slide" style={{ transform: `translateX(${offset}px)`, transition: drag === undefined ? undefined : "none" }}
        onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY, from: offset }; }}
        onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
        {children}
      </div>
    </div>
  );
}

/** "Take photo" opens the camera; "Choose" opens the photo library. */
export function PhotoButtons({ onFile }: { onFile: (f: File) => void }) {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onFile(file);
  };
  return (
    <div className="row">
      <label className="button primary grow"><Icon name="camera" /> Take photo
        <input type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      </label>
      <label className="button grow">Choose photo
        <input type="file" accept="image/*" hidden onChange={pick} />
      </label>
    </div>
  );
}
