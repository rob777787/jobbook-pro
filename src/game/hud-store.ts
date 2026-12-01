import { create } from "zustand";

export type SlotKind = "empty" | "pick" | "weapon" | "heal";
export type BuildPiece = "wall" | "floor" | "ramp";
export type MatchPhase = "menu" | "drop" | "play" | "dead" | "win";

export type HudSlot = {
  kind: SlotKind;
  name: string;
  mag: number;
  reserve: number;
};

export type KillLine = { id: number; text: string };

export type HudState = {
  phase: MatchPhase;
  hp: number;
  shield: number;
  wood: number;
  stone: number;
  steel: number;
  slot: number;
  slots: HudSlot[];
  alive: number;
  total: number;
  zoneIn: boolean;
  zoneTimer: number;
  zonePhase: number;
  kills: number;
  buildMode: boolean;
  buildPiece: BuildPiece;
  prompt: string;
  loc: string;
  killFeed: KillLine[];
  grounded: boolean;
  gliding: boolean;
  placingOk: boolean;
  players: { name: string; alive: boolean }[];
  stats: { wins: number; kills: number };
  yaw: number;
  px: number;
  pz: number;
  zx: number;
  zz: number;
  zr: number;
  looking: boolean;
};

const emptySlots = (): HudSlot[] =>
  Array.from({ length: 6 }, (_, i) =>
    i === 0
      ? { kind: "pick", name: "Forge", mag: 0, reserve: 0 }
      : { kind: "empty", name: "", mag: 0, reserve: 0 },
  );

export const initialHud = (): HudState => ({
  phase: "menu",
  hp: 100,
  shield: 0,
  wood: 0,
  stone: 0,
  steel: 0,
  slot: 0,
  slots: emptySlots(),
  alive: 16,
  total: 16,
  zoneIn: true,
  zoneTimer: 80,
  zonePhase: 0,
  kills: 0,
  buildMode: false,
  buildPiece: "wall",
  prompt: "",
  loc: "Skiff",
  killFeed: [],
  grounded: false,
  gliding: false,
  placingOk: true,
  players: [],
  stats: { wins: 0, kills: 0 },
  yaw: 0,
  px: 0,
  pz: 0,
  zx: 0,
  zz: 0,
  zr: 120,
  looking: false,
});

type Store = HudState & { setHud: (p: Partial<HudState>) => void; resetHud: () => void };

export const useHud = create<Store>((set) => ({
  ...initialHud(),
  setHud: (p) => set(p),
  resetHud: () => set(initialHud()),
}));
