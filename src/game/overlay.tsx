import { useEffect, useRef, type PointerEvent as PE } from "react";
import {
  Axe,
  Crosshair,
  Hammer,
  Heart,
  MapPin,
  Shield,
  Users,
} from "lucide-react";
import { POIS } from "./engine";
import { useHud } from "./hud-store";
import type { DropforgeGame as Game } from "./engine";

type Props = { game: Game | null };

export function Overlay({ game }: Props) {
  const h = useHud();
  const playing = h.phase === "drop" || h.phase === "play";

  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none text-fg">
      {h.phase === "menu" && <Menu game={game} />}
      {playing && <PlayHud game={game} />}
      {(h.phase === "dead" || h.phase === "win") && <EndCard game={game} />}
      {playing && <TouchPads game={game} />}
    </div>
  );
}

function Menu({ game }: Props) {
  const stats = useHud((s) => s.stats);
  return (
    <div className="pointer-events-auto flex h-full w-full flex-col justify-end bg-bg/55 px-6 pb-16 pt-10 sm:justify-center sm:px-12">
      <div className="max-w-xl">
        <p className="font-display text-sm font-semibold uppercase tracking-[0.28em] text-accent">Veil Isle</p>
        <h1 className="mt-2 font-display text-6xl font-semibold leading-none tracking-tight sm:text-7xl">Dropforge</h1>
        <p className="mt-4 max-w-md text-base leading-relaxed text-muted">
          Drop from the skiff. Harvest. Build cover. Outlast the Veil and everyone else on the island.
        </p>
        <div className="mt-6 flex flex-wrap gap-8 text-sm text-subtle">
          <Stat k="Wins" v={String(stats.wins)} />
          <Stat k="Eliminations" v={String(stats.kills)} />
          <Stat k="Field" v="16" />
        </div>
        <button
          type="button"
          className="mt-8 rounded-md bg-accent px-8 py-3 font-display text-xl font-semibold tracking-wide text-accent-fg transition-transform duration-150 hover:brightness-110 active:scale-95"
          onClick={() => game?.beginMatch()}
        >
          Start drop
        </button>
        <ul className="mt-8 grid max-w-lg gap-1 text-sm text-muted">
          <li>WASD move · mouse look · Shift sprint · Space jump</li>
          <li>LMB fire / harvest · E crate · R reload · Q build</li>
          <li>Z wall · X floor · V ramp · 1–6 slots · M mute</li>
        </ul>
      </div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <div className="font-display text-2xl font-semibold tabular-nums text-fg">{v}</div>
      <div className="text-xs uppercase tracking-wider text-subtle">{k}</div>
    </div>
  );
}

function PlayHud({ game }: Props) {
  const h = useHud();
  return (
    <>
      {!h.looking && (
        <button
          type="button"
          className="pointer-events-auto absolute left-1/2 top-4 z-20 hidden -translate-x-1/2 rounded-sm border border-border bg-surface/90 px-4 py-2 text-sm text-fg md:block"
          onClick={() => game?.requestLock()}
        >
          Click to look
        </button>
      )}

      <div className="absolute left-4 top-4 flex items-start gap-3 sm:left-6 sm:top-6">
        <MiniMap />
        <div>
          <div className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide">
            <MapPin className="size-4 text-accent" strokeWidth={2} />
            {h.loc}
          </div>
          <div className={`text-xs tabular-nums ${h.zoneIn ? "text-muted" : "text-danger"}`}>
            Veil {fmtTime(h.zoneTimer)} · ring {h.zonePhase + 1}
          </div>
        </div>
      </div>

      <div className="absolute right-4 top-4 text-right sm:right-6 sm:top-6">
        <div className="flex items-center justify-end gap-2 font-display text-2xl font-semibold tabular-nums">
          <Users className="size-5 text-accent" strokeWidth={2} />
          {h.alive}
        </div>
        <div className="text-xs uppercase tracking-wider text-subtle">alive</div>
        <div className="mt-3 max-h-40 space-y-0.5 overflow-hidden text-xs text-muted">
          {h.players
            .filter((p) => p.alive)
            .slice(0, 8)
            .map((p) => (
              <div key={p.name} className={p.name === "You" ? "text-accent" : ""}>
                {p.name}
              </div>
            ))}
        </div>
      </div>

      <div className="absolute right-4 top-1/3 space-y-1 text-right text-sm text-fg/90">
        {h.killFeed.map((k) => (
          <div key={k.id} className="rounded-xs bg-bg/50 px-2 py-1">
            {k.text}
          </div>
        ))}
      </div>

      <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <Crosshair className={`size-6 ${h.buildMode ? "text-accent" : "text-fg/80"}`} strokeWidth={1.6} />
      </div>

      {h.prompt && (
        <div className="absolute left-1/2 top-[58%] -translate-x-1/2 rounded-sm bg-bg/70 px-3 py-1.5 text-sm text-fg">
          {h.prompt}
        </div>
      )}

      {!h.zoneIn && playingVeil(h.phase) && (
        <div className="absolute inset-0 bg-danger/10" />
      )}

      <div className="absolute bottom-24 left-4 w-56 sm:bottom-8 sm:left-6">
        <Bar value={h.shield} max={100} color="bg-shield" icon={<Shield className="size-3.5" />} />
        <Bar value={h.hp} max={100} color="bg-danger" icon={<Heart className="size-3.5" />} />
        <div className="mt-2 flex gap-3 font-display text-sm tabular-nums">
          <span className="text-wood">{h.wood}</span>
          <span className="text-stone">{h.stone}</span>
          <span className="text-steel">{h.steel}</span>
        </div>
      </div>

      <div className="absolute bottom-24 left-1/2 flex -translate-x-1/2 gap-1 sm:bottom-6">
        {h.slots.map((s, i) => {
          const on = i === h.slot && !h.buildMode;
          return (
            <div
              key={i}
              className={`flex h-12 w-11 flex-col items-center justify-center rounded-sm border ${
                on ? "border-accent bg-surface-2" : "border-border bg-bg/70"
              }`}
            >
              <span className="text-[0.65rem] uppercase text-subtle">{i + 1}</span>
              <span className="max-w-10 truncate text-xs">{s.name || "—"}</span>
              {s.kind === "weapon" && (
                <span className="text-[0.65rem] tabular-nums text-muted">
                  {s.mag}/{s.reserve}
                </span>
              )}
            </div>
          );
        })}
        <div
          className={`ml-1 flex h-12 w-12 flex-col items-center justify-center rounded-sm border ${
            h.buildMode ? "border-accent bg-surface-2" : "border-border bg-bg/70"
          }`}
        >
          <Hammer className="size-4 text-accent" strokeWidth={2} />
          <span className="text-[0.65rem] uppercase text-subtle">{h.buildPiece}</span>
        </div>
      </div>
    </>
  );
}

function playingVeil(phase: string) {
  return phase === "play" || phase === "drop";
}

function Bar({ value, max, color, icon }: { value: number; max: number; color: string; icon: React.ReactNode }) {
  return (
    <div className="mb-1 flex items-center gap-2">
      <span className="text-muted">{icon}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-xs bg-surface-2">
        <div className={`h-full ${color}`} style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} />
      </div>
      <span className="w-8 text-right text-xs tabular-nums text-muted">{Math.round(value)}</span>
    </div>
  );
}

function MiniMap() {
  const { px, pz, zx, zz, zr, yaw } = useHud();
  const s = 48 / 90;
  const to = (x: number, z: number) => ({ x: 56 + x * s, y: 56 + z * s });
  const p = to(px, pz);
  const zc = to(zx, zz);
  return (
    <svg viewBox="0 0 112 112" className="size-24 rounded-full border border-border bg-bg/70 sm:size-28">
      <circle cx="56" cy="56" r="54" fill="none" stroke="currentColor" className="text-border" />
      <circle cx={zc.x} cy={zc.y} r={zr * s} fill="none" stroke="currentColor" className="text-accent" strokeWidth="1.4" />
      {POIS.map((poi) => {
        const q = to(poi.x, poi.z);
        return <circle key={poi.name} cx={q.x} cy={q.y} r="1.6" className="fill-muted" />;
      })}
      <polygon
        className="fill-accent"
        transform={`translate(${p.x} ${p.y}) rotate(${(-yaw * 180) / Math.PI})`}
        points="0,-5 4,5 -4,5"
      />
    </svg>
  );
}

function EndCard({ game }: Props) {
  const h = useHud();
  const win = h.phase === "win";
  return (
    <div className="pointer-events-auto flex h-full w-full items-center justify-center bg-bg/70 px-6">
      <div className="w-full max-w-md rounded-lg border border-border bg-surface p-8">
        <p className="font-display text-sm uppercase tracking-[0.22em] text-accent">{win ? "Victory" : "Eliminated"}</p>
        <h2 className="mt-2 font-display text-4xl font-semibold">{win ? "Last standing" : "Outlasted"}</h2>
        <div className="mt-6 flex gap-8">
          <Stat k="Eliminations" v={String(h.kills)} />
          <Stat k="Alive" v={String(h.alive)} />
          <Stat k="Wins" v={String(h.stats.wins)} />
        </div>
        <button
          type="button"
          className="mt-8 w-full rounded-md bg-accent py-3 font-display text-lg font-semibold text-accent-fg transition-transform duration-150 hover:brightness-110 active:scale-95"
          onClick={() => game?.beginMatch()}
        >
          Start drop
        </button>
      </div>
    </div>
  );
}

function TouchPads({ game }: Props) {
  const h = useHud();
  return (
    <div className="pointer-events-none absolute inset-0 md:hidden">
      <Stick
        className="pointer-events-auto absolute bottom-6 left-4"
        onChange={(x, y, on) => game?.setTouchMove(x, y, on)}
      />
      <Stick
        className="pointer-events-auto absolute bottom-6 right-28"
        look
        onChange={(x, y, on) => game?.setTouchLook(on ? x : 0, on ? y : 0)}
      />
      <div className="pointer-events-auto absolute bottom-28 right-4 flex flex-col gap-2">
        <PadBtn label="Fire" onDown={() => game?.setTouchFire(true)} onUp={() => game?.setTouchFire(false)} />
        <PadBtn label="Jump" onDown={() => game?.setTouchJump(true)} onUp={() => game?.setTouchJump(false)} />
        <PadBtn label="Build" onDown={() => useHud.getState().setHud({})} onClick={() => {
          /* toggle via key path */
          const g = game;
          if (!g) return;
          (g as unknown as { player?: { buildMode: boolean } });
          window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ" }));
        }} />
        <PadBtn label="Use" onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE" }))} />
      </div>
      {h.phase === "drop" && (
        <button
          type="button"
          className="pointer-events-auto absolute left-1/2 top-24 -translate-x-1/2 rounded-md bg-accent px-5 py-2 font-display font-semibold text-accent-fg"
          onClick={() => window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }))}
        >
          Jump skiff
        </button>
      )}
    </div>
  );
}

function PadBtn({
  label,
  onDown,
  onUp,
  onClick,
}: {
  label: string;
  onDown?: () => void;
  onUp?: () => void;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className="h-12 min-w-12 rounded-md border border-border bg-surface/80 px-3 font-display text-sm text-fg"
      onPointerDown={(e) => {
        e.preventDefault();
        onDown?.();
      }}
      onPointerUp={() => onUp?.()}
      onPointerCancel={() => onUp?.()}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function Stick({
  className,
  onChange,
  look,
}: {
  className: string;
  onChange: (x: number, y: number, active: boolean) => void;
  look?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pid = useRef<number | null>(null);
  const move = (e: PE<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || pid.current !== e.pointerId) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let x = (e.clientX - cx) / (r.width / 2);
    let y = (e.clientY - cy) / (r.height / 2);
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    onChange(x, y, true);
  };
  const up = (e: PE<HTMLDivElement>) => {
    if (pid.current !== e.pointerId) return;
    pid.current = null;
    onChange(0, 0, false);
  };
  return (
    <div
      ref={ref}
      className={`${className} size-28 rounded-full border border-border bg-surface/50 ${look ? "" : ""}`}
      onPointerDown={(e) => {
        pid.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    />
  );
}

function fmtTime(t: number) {
  const s = Math.max(0, Math.floor(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

void Axe;
