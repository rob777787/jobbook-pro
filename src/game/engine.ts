import * as THREE from "three";
import { GameAudio } from "./audio";
import { useHud, type BuildPiece, type HudSlot, type MatchPhase } from "./hud-store";

const ISLAND_R = 90;
const BOT_COUNT = 15;
const GRAVITY = 26;
const JUMP = 9.2;
const WALK = 8.4;
const SPRINT = 12.6;
const GLIDE = 14;
const BUILD = 4;

type WepId = "pistol" | "ar" | "smg" | "shot";
type ItemKind = "empty" | "pick" | "weapon" | "heal";

type Slot = {
  kind: ItemKind;
  wep?: WepId;
  heal?: "wrap" | "vial";
  mag: number;
  reserve: number;
};

const WEP: Record<WepId, { name: string; dmg: number; wait: number; mag: number; res: number; spread: number; range: number; pellets: number }> = {
  pistol: { name: "Flick", dmg: 24, wait: 0.28, mag: 12, res: 36, spread: 0.014, range: 90, pellets: 1 },
  ar: { name: "Stride", dmg: 19, wait: 0.1, mag: 30, res: 90, spread: 0.02, range: 120, pellets: 1 },
  smg: { name: "Buzz", dmg: 15, wait: 0.072, mag: 28, res: 84, spread: 0.032, range: 58, pellets: 1 },
  shot: { name: "Breach", dmg: 10, wait: 0.82, mag: 5, res: 20, spread: 0.1, range: 28, pellets: 8 },
};

export const POIS = [
  { name: "Harbor", x: -50, z: 40 },
  { name: "Mill", x: 44, z: -38 },
  { name: "Ridge", x: 10, z: -64 },
  { name: "Market", x: 24, z: 20 },
  { name: "Ruins", x: -40, z: -24 },
  { name: "Grove", x: 60, z: 10 },
  { name: "Spire", x: -8, z: 6 },
  { name: "Quarry", x: -20, z: 60 },
];

const BOT_NAMES = ["Nix", "Rook", "Vesper", "Juno", "Kite", "Brass", "Moth", "Sable", "Pike", "Wren", "Onyx", "Lumen", "Cinder", "Haze", "Quill"];

type AABB = { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; hp: number; max: number; kind: string; mesh?: THREE.Object3D };

type Bot = {
  name: string;
  x: number; y: number; z: number;
  vx: number; vz: number; vy: number;
  yaw: number;
  hp: number; shield: number;
  alive: boolean;
  color: number;
  mesh: THREE.Group;
  fireCd: number;
  wep: WepId;
  state: "loot" | "fight" | "zone";
  aim: number;
};

type Chest = { x: number; y: number; z: number; open: boolean; mesh: THREE.Mesh };
type Loot = { x: number; y: number; z: number; slot: Slot; mesh: THREE.Mesh };
type Tree = { x: number; z: number; hp: number; dead: boolean };

function hash(ix: number, iz: number) {
  let n = (ix * 374761393 + iz * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number) {
  const x0 = Math.floor(x), z0 = Math.floor(z);
  const fx = x - x0, fz = z - z0;
  const sx = fx * fx * (3 - 2 * fx);
  const a = hash(x0, z0), b = hash(x0 + 1, z0), c = hash(x0, z0 + 1), d = hash(x0 + 1, z0 + 1);
  return a + (b - a) * sx + (c - a) * fz + (a - b - c + d) * sx * fz;
}
function fbm(x: number, z: number) {
  return noise(x, z) * 0.5 + noise(x * 2.1, z * 2.1) * 0.25 + noise(x * 4.3, z * 4.3) * 0.125;
}
export function heightAt(x: number, z: number) {
  const r = Math.hypot(x, z);
  if (r > ISLAND_R) return -2.4;
  const edge = Math.max(0, 1 - r / ISLAND_R);
  const e = edge * edge;
  let h = (0.35 + fbm(x * 0.035, z * 0.035) * 1.6) * e * 9;
  h += Math.sin(x * 0.045) * Math.cos(z * 0.04) * 1.1 * e;
  for (const p of POIS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (p.name === "Ridge" || p.name === "Spire") h += Math.exp(-d * d * 0.004) * 5;
    else h += Math.exp(-d * d * 0.006) * 1.4;
  }
  return Math.max(0.05, h);
}

function aabbHit(a: AABB, x: number, y: number, z: number, r: number, h: number) {
  return x + r > a.x0 && x - r < a.x1 && y < a.y1 && y + h > a.y0 && z + r > a.z0 && z - r < a.z1;
}

function loadStats() {
  try {
    const r = JSON.parse(localStorage.getItem("dropforge-stats") || "{}") as { wins?: number; kills?: number };
    return { wins: r.wins ?? 0, kills: r.kills ?? 0 };
  } catch {
    return { wins: 0, kills: 0 };
  }
}
function saveStats(s: { wins: number; kills: number }) {
  localStorage.setItem("dropforge-stats", JSON.stringify(s));
}

export class DropforgeGame {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private timer = new THREE.Timer();
  private acc = 0;
  private running = false;
  private disposed = false;
  private audio = new GameAudio();
  private keys = new Set<string>();
  private qaKeys: string[] | null = null;
  private boxes: AABB[] = [];
  private bots: Bot[] = [];
  private chests: Chest[] = [];
  private loot: Loot[] = [];
  private trees: Tree[] = [];
  private treeMeshes: THREE.InstancedMesh[] = [];
  private player = {
    x: 0, y: 40, z: 0, vx: 0, vy: 0, vz: 0,
    yaw: 0, pitch: 0.15,
    hp: 100, shield: 0,
    wood: 0, stone: 0, steel: 0,
    slot: 0,
    slots: [] as Slot[],
    grounded: false,
    gliding: false,
    dropped: false,
    buildMode: false,
    buildPiece: "wall" as BuildPiece,
    fireCd: 0,
    harvestT: 0,
    channel: 0,
    channelKind: "" as "" | "wrap" | "vial",
    kills: 0,
    shake: 0,
    hitFlash: 0,
    coyote: 0,
  };
  private phase: MatchPhase = "menu";
  private zone = { x: 0, z: 0, r: 120, nextR: 70, t: 75, phase: 0, dmg: 1 };
  private zoneMesh: THREE.Mesh | null = null;
  private ringLine: THREE.Line | null = null;
  private skiff = new THREE.Group();
  private skiffT = 0;
  private hero = new THREE.Group();
  private ghost = new THREE.Group();
  private ghostOk = true;
  private look = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private camHead = new THREE.Vector3();
  private camRight = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private ray = new THREE.Raycaster();
  private hudClock = 0;
  private zoneTick = 0;
  private menuT = 0;
  private feed: { id: number; text: string }[] = [];
  private feedId = 1;
  private stats = loadStats();
  private mouse = { dx: 0, dy: 0 };
  private locked = false;
  private touch = { lx: 0, ly: 0, rx: 0, ry: 0, look: false, move: false, fire: false };
  private tracer: THREE.Line | null = null;
  private tracerT = 0;
  private shared: Record<string, THREE.Material> = {};
  private resizeObs: ResizeObserver | null = null;
  private onPointerLock: () => void;
  private onPointerMove: (e: PointerEvent) => void;
  private onKeyDown: (e: KeyboardEvent) => void;
  private onKeyUp: (e: KeyboardEvent) => void;
  private onBlur: () => void;
  private onMouseDown: (e: MouseEvent) => void;
  private onMouseUp: (e: MouseEvent) => void;
  private onWheel: (e: WheelEvent) => void;
  private onContext: (e: Event) => void;
  private onVis: () => void;
  private shooting = false;
  private harvestHeld = false;
  private padFire = false;
  private padJump = false;
  private touchJump = false;
  private qaSnapped = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.setSize(canvas.clientWidth || 800, canvas.clientHeight || 600, false);
    this.renderer.shadowMap.enabled = (canvas.clientWidth || 800) > 700;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#87b6d6");
    this.scene.fog = new THREE.Fog("#8eb8d4", 70, 210);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.12, 420);
    this.onPointerLock = () => {
      this.locked = document.pointerLockElement === this.canvas;
    };
    this.onPointerMove = (e) => {
      if (this.locked) {
        this.mouse.dx += e.movementX;
        this.mouse.dy += e.movementY;
      }
    };
    this.onKeyDown = (e) => {
      this.keys.add(e.code);
      if (["Space", "KeyW", "KeyA", "KeyS", "KeyD", "Tab"].includes(e.code)) e.preventDefault();
      this.handleTap(e.code);
    };
    this.onKeyUp = (e) => this.keys.delete(e.code);
    this.onBlur = () => this.keys.clear();
    this.onVis = () => {
      if (document.hidden) this.keys.clear();
      else this.audio.unlock();
    };
    this.onMouseDown = (e) => {
      if (e.button === 0) {
        this.shooting = true;
        this.harvestHeld = true;
        if (this.phase === "drop" && !this.player.dropped) this.jumpSkiff();
      }
      if (e.button === 2 && this.player.buildMode) this.cycleBuild();
    };
    this.onMouseUp = (e) => {
      if (e.button === 0) {
        this.shooting = false;
        this.harvestHeld = false;
      }
    };
    this.onWheel = (e) => {
      if (this.player.buildMode) {
        const order: BuildPiece[] = ["wall", "floor", "ramp"];
        const i = order.indexOf(this.player.buildPiece);
        this.player.buildPiece = order[(i + (e.deltaY > 0 ? 1 : 2)) % 3];
      } else {
        this.player.slot = (this.player.slot + (e.deltaY > 0 ? 1 : 5)) % 6;
      }
    };
    this.onContext = (e) => e.preventDefault();

    document.addEventListener("pointerlockchange", this.onPointerLock);
    document.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    document.addEventListener("visibilitychange", this.onVis);
    canvas.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mouseup", this.onMouseUp);
    canvas.addEventListener("wheel", this.onWheel, { passive: true });
    canvas.addEventListener("contextmenu", this.onContext);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement || canvas);
    this.resize();
    this.buildWorld();
    this.installProbe();
    this.running = true;
    this.timer.connect(document);
    this.renderer.setAnimationLoop(() => this.frame());
    this.pushHud(true);
  }

  startMenu() {
    this.phase = "menu";
    this.pushHud(true);
  }

  beginMatch() {
    this.audio.unlock();
    this.qaSnapped = false;
    this.resetMatch();
    this.phase = "drop";
    this.tryLock();
    this.pushHud(true);
  }

  dispose() {
    this.disposed = true;
    this.running = false;
    this.renderer.setAnimationLoop(null);
    document.removeEventListener("pointerlockchange", this.onPointerLock);
    document.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    document.removeEventListener("visibilitychange", this.onVis);
    this.canvas.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mouseup", this.onMouseUp);
    this.canvas.removeEventListener("wheel", this.onWheel);
    this.canvas.removeEventListener("contextmenu", this.onContext);
    this.resizeObs?.disconnect();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.renderer.dispose();
  }

  private tryLock() {
    if (matchMedia("(pointer: coarse)").matches) return;
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: true } as PointerLockOptions);
      if (p && typeof (p as Promise<void>).catch === "function") {
        (p as Promise<void>).catch(() => this.canvas.requestPointerLock());
      }
    } catch {
      this.canvas.requestPointerLock();
    }
  }

  private held(): Set<string> {
    if (this.qaKeys) return new Set(this.qaKeys);
    return this.keys;
  }

  private handleTap(code: string) {
    if (this.phase === "menu") return;
    if (code === "Space" && this.phase === "drop" && !this.player.dropped) this.jumpSkiff();
    if (code === "KeyQ" || code === "KeyC") this.player.buildMode = !this.player.buildMode;
    if (code === "KeyZ") this.player.buildPiece = "wall";
    if (code === "KeyX") this.player.buildPiece = "floor";
    if (code === "KeyV") this.player.buildPiece = "ramp";
    if (code === "KeyE") this.interact();
    if (code === "KeyR") this.reload();
    if (code === "KeyM") this.audio.setMuted(!this.audio.muted);
    if (code.startsWith("Digit")) {
      const n = Number(code.slice(5));
      if (n >= 1 && n <= 6) {
        this.player.slot = n - 1;
        this.player.buildMode = false;
      }
    }
  }

  private jumpSkiff() {
    this.player.dropped = true;
    this.player.gliding = true;
    this.player.vy = -2;
    this.audio.jump();
  }

  private resetMatch() {
    this.player.hp = 100;
    this.player.shield = 0;
    this.player.wood = 0;
    this.player.stone = 0;
    this.player.steel = 0;
    this.player.slot = 0;
    this.player.slots = [
      { kind: "pick", mag: 0, reserve: 0 },
      { kind: "empty", mag: 0, reserve: 0 },
      { kind: "empty", mag: 0, reserve: 0 },
      { kind: "empty", mag: 0, reserve: 0 },
      { kind: "empty", mag: 0, reserve: 0 },
      { kind: "empty", mag: 0, reserve: 0 },
    ];
    this.player.kills = 0;
    this.player.buildMode = false;
    this.player.dropped = false;
    this.player.gliding = false;
    this.player.grounded = false;
    this.player.vy = 0;
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.fireCd = 0;
    this.player.channel = 0;
    this.player.coyote = 0;
    this.player.yaw = Math.PI;
    this.player.pitch = 0.18;
    this.skiffT = 0;
    this.zone = { x: 4, z: -6, r: 118, nextR: 72, t: 70, phase: 0, dmg: 1 };
    this.feed = [];
    this.loot.forEach((l) => this.scene.remove(l.mesh));
    this.loot = [];
    this.chests.forEach((c) => {
      c.open = false;
      (c.mesh.material as THREE.MeshLambertMaterial).color.set("#c9a227");
    });
    for (const b of this.boxes) {
      if (b.kind === "build" && b.mesh) this.scene.remove(b.mesh);
    }
    this.boxes = this.boxes.filter((b) => b.kind !== "build");
    this.ghost.visible = false;
    this.spawnBots();
    this.placeSkiff();
  }

  private buildWorld() {
    const hemi = new THREE.HemisphereLight("#d7ecff", "#3d5a3a", 0.95);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight("#fff3d6", 1.35);
    sun.position.set(-40, 70, 28);
    sun.castShadow = this.renderer.shadowMap.enabled;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 180;
    sun.shadow.camera.left = -90;
    sun.shadow.camera.right = 90;
    sun.shadow.camera.top = 90;
    sun.shadow.camera.bottom = -90;
    this.scene.add(sun);

    this.shared.wood = new THREE.MeshLambertMaterial({ color: "#8b5a2b" });
    this.shared.leaf = new THREE.MeshLambertMaterial({ color: "#3d9a4a" });
    this.shared.rock = new THREE.MeshLambertMaterial({ color: "#8a8f99" });
    this.shared.sand = new THREE.MeshLambertMaterial({ color: "#d7c392", vertexColors: true });
    this.shared.water = new THREE.MeshLambertMaterial({ color: "#1c6f8c", transparent: true, opacity: 0.82 });
    this.shared.wallW = new THREE.MeshLambertMaterial({ color: "#b8894c" });
    this.shared.wallS = new THREE.MeshLambertMaterial({ color: "#9aa3b0" });
    this.shared.wallM = new THREE.MeshLambertMaterial({ color: "#6d7788" });
    this.shared.roof = new THREE.MeshLambertMaterial({ color: "#c45a3a" });
    this.shared.roof2 = new THREE.MeshLambertMaterial({ color: "#d8d2c4" });
    this.shared.crate = new THREE.MeshLambertMaterial({ color: "#c9a227" });
    this.shared.ghostOk = new THREE.MeshLambertMaterial({ color: "#5ee0c0", transparent: true, opacity: 0.38, depthWrite: false });
    this.shared.ghostBad = new THREE.MeshLambertMaterial({ color: "#e85d4c", transparent: true, opacity: 0.32, depthWrite: false });
    this.shared.cloud = new THREE.MeshLambertMaterial({ color: "#e8f2f8", transparent: true, opacity: 0.82 });

    this.makeTerrain();
    this.makeWater();
    this.makeTrees();
    this.makeClouds();
    this.makePois();
    this.makeZoneVisual();
    this.makeGhost();
    this.makeHero();
    this.makeSkiff();
    this.makeTracer();
  }

  private makeTerrain() {
    const seg = 96;
    const geo = new THREE.PlaneGeometry(ISLAND_R * 2.15, ISLAND_R * 2.15, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = heightAt(x, z);
      pos.setY(i, y);
      const r = Math.hypot(x, z);
      if (y < 1.1) c.set("#d2c08a");
      else if (y < 4.2) c.set(r > ISLAND_R * 0.82 ? "#cbb56e" : "#4ea34f");
      else if (y < 7.5) c.set("#3d7a40");
      else c.set("#8d9098");
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.shared.sand);
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private makeWater() {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), this.shared.water);
    w.rotation.x = -Math.PI / 2;
    w.position.y = 0.12;
    this.scene.add(w);
  }

  private makeTrees() {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.2, 6);
    const leafGeo = new THREE.ConeGeometry(1.35, 2.6, 6);
    const tMesh = new THREE.InstancedMesh(trunkGeo, this.shared.wood, 220);
    const lMesh = new THREE.InstancedMesh(leafGeo, this.shared.leaf, 220);
    tMesh.castShadow = true;
    lMesh.castShadow = true;
    const dummy = new THREE.Object3D();
    let n = 0;
    for (let i = 0; i < 900 && n < 220; i++) {
      const a = hash(i, 9) * Math.PI * 2;
      const r = Math.sqrt(hash(i, 3)) * (ISLAND_R - 8);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const nearTown = POIS.some((p) => Math.hypot(x - p.x, z - p.z) < 11);
      if (nearTown && hash(i, 7) < 0.7) continue;
      const y = heightAt(x, z);
      if (y < 0.8 || y > 8.5) continue;
      this.trees.push({ x, z, hp: 80, dead: false });
      dummy.position.set(x, y + 1.1, z);
      dummy.rotation.set(0, hash(i, 2) * 6, 0);
      dummy.scale.setScalar(0.85 + hash(i, 4) * 0.5);
      dummy.updateMatrix();
      tMesh.setMatrixAt(n, dummy.matrix);
      dummy.position.y = y + 2.7;
      dummy.updateMatrix();
      lMesh.setMatrixAt(n, dummy.matrix);
      n++;
    }
    tMesh.count = n;
    lMesh.count = n;
    this.scene.add(tMesh, lMesh);
    this.treeMeshes = [tMesh, lMesh];
  }

  private makeClouds() {
    const geo = new THREE.BoxGeometry(18, 3.2, 10);
    const mesh = new THREE.InstancedMesh(geo, this.shared.cloud, 16);
    const d = new THREE.Object3D();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      d.position.set(Math.cos(a) * 72, 26 + hash(i, 11) * 12, Math.sin(a) * 72);
      d.scale.set(0.7 + hash(i, 12), 1, 0.7 + hash(i, 13));
      d.rotation.y = a;
      d.updateMatrix();
      mesh.setMatrixAt(i, d.matrix);
    }
    this.scene.add(mesh);
  }

  private addBox(x: number, y: number, z: number, sx: number, sy: number, sz: number, mat: THREE.Material, kind = "world") {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    this.scene.add(m);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    this.boxes.push({ x0: x - hx, y0: y - hy, z0: z - hz, x1: x + hx, y1: y + hy, z1: z + hz, hp: 9999, max: 9999, kind, mesh: m });
    return m;
  }

  private addHouse(cx: number, cz: number, rot: number, palette: "clay" | "pale") {
    const y = heightAt(cx, cz);
    const w = 7, d = 6, h = 3.2;
    const wall = this.shared.wallS;
    const roof = palette === "clay" ? this.shared.roof : this.shared.roof2;
    const c = Math.cos(rot), s = Math.sin(rot);
    const wx = (lx: number, lz: number) => cx + lx * c - lz * s;
    const wz = (lx: number, lz: number) => cz + lx * s + lz * c;
    this.addBox(wx(0, -d / 2), y + h / 2, wz(0, -d / 2), w, h, 0.38, wall);
    this.addBox(wx(-w / 2, 0), y + h / 2, wz(-w / 2, 0), 0.38, h, d, wall);
    this.addBox(wx(w / 2, 0), y + h / 2, wz(w / 2, 0), 0.38, h, d, wall);
    this.addBox(wx(-2.15, d / 2), y + h / 2, wz(-2.15, d / 2), 2.6, h, 0.38, wall);
    this.addBox(wx(2.15, d / 2), y + h / 2, wz(2.15, d / 2), 2.6, h, 0.38, wall);
    this.addBox(wx(0, 0), y + h + 0.85, wz(0, 0), w + 0.5, 1.2, d + 0.5, roof);
    this.chests.push(this.makeChest(wx(0, -0.5), y + 0.45, wz(0, -0.5)));
  }

  private makeChest(x: number, y: number, z: number): Chest {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.7, 0.75), this.shared.crate.clone());
    m.position.set(x, y, z);
    m.castShadow = true;
    this.scene.add(m);
    return { x, y, z, open: false, mesh: m };
  }

  private makePois() {
    for (const p of POIS) {
      if (p.name === "Harbor") {
        this.addHouse(p.x, p.z, 0.4, "clay");
        this.addHouse(p.x + 10, p.z + 4, 0.1, "pale");
        this.addBox(p.x - 8, heightAt(p.x - 8, p.z + 8) + 0.25, p.z + 8, 16, 0.5, 5, this.shared.wallW);
      } else if (p.name === "Spire") {
        const y = heightAt(p.x, p.z);
        this.addBox(p.x, y + 7, p.z, 4, 14, 4, this.shared.wallS);
        this.addBox(p.x, y + 14.8, p.z, 5.2, 1.4, 5.2, this.shared.roof);
        this.chests.push(this.makeChest(p.x, y + 14.2, p.z));
        this.chests.push(this.makeChest(p.x + 3.2, y + 0.45, p.z));
      } else if (p.name === "Quarry") {
        for (let i = 0; i < 6; i++) {
          const a = i * 1.1;
          const x = p.x + Math.cos(a) * 6, z = p.z + Math.sin(a) * 6;
          this.addBox(x, heightAt(x, z) + 1.4, z, 3.2, 2.8, 2.6, this.shared.rock, "rock");
        }
        this.addBox(p.x + 2, heightAt(p.x + 2, p.z) + 0.9, p.z, 1.6, 1.6, 1.4, this.shared.wallM, "metal");
        this.chests.push(this.makeChest(p.x, heightAt(p.x, p.z) + 0.45, p.z));
      } else if (p.name === "Ruins") {
        for (let i = 0; i < 5; i++) {
          const x = p.x + (i - 2) * 4, z = p.z + ((i % 2) * 3 - 1.5);
          this.addBox(x, heightAt(x, z) + 1.8, z, 2.2, 3.6, 2.2, this.shared.wallS, "rock");
        }
        this.chests.push(this.makeChest(p.x, heightAt(p.x, p.z) + 0.45, p.z));
      } else {
        this.addHouse(p.x, p.z, hash(p.x | 0, p.z | 0) * 6, hash(p.x | 0, 3) > 0.5 ? "clay" : "pale");
        this.addHouse(p.x + 9, p.z - 6, 0.7, "pale");
      }
    }
    for (let i = 0; i < 18; i++) {
      const a = hash(i, 21) * Math.PI * 2;
      const r = 12 + hash(i, 22) * 70;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = heightAt(x, z);
      if (y > 0.6) this.chests.push(this.makeChest(x, y + 0.45, z));
    }
  }

  private makeZoneVisual() {
    const cyl = new THREE.CylinderGeometry(1, 1, 36, 48, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: "#3ad7c0",
      transparent: true,
      opacity: 0.16,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.zoneMesh = new THREE.Mesh(cyl, mat);
    this.zoneMesh.position.y = 18;
    this.scene.add(this.zoneMesh);
    const g = new THREE.BufferGeometry();
    const pts = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a), 0.4, Math.sin(a)));
    }
    g.setFromPoints(pts);
    this.ringLine = new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#5ee0c0" }));
    this.scene.add(this.ringLine);
  }

  private makeGhost() {
    const m = this.shared.ghostOk;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(BUILD, BUILD, 0.35), m);
    wall.name = "wall";
    const floor = new THREE.Mesh(new THREE.BoxGeometry(BUILD, 0.28, BUILD), m);
    floor.name = "floor";
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(BUILD, 0.28, BUILD * 1.42), m);
    ramp.rotation.x = -Math.PI / 4;
    ramp.name = "ramp";
    this.ghost.add(wall, floor, ramp);
    this.ghost.visible = false;
    this.scene.add(this.ghost);
  }

  private makeHero() {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.85, 4, 8), new THREE.MeshLambertMaterial({ color: "#3d6d62" }));
    body.position.y = 0.95;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), new THREE.MeshLambertMaterial({ color: "#e2c2a0" }));
    head.position.y = 1.72;
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.22), new THREE.MeshLambertMaterial({ color: "#2a403c" }));
    pack.position.set(0, 1.15, 0.32);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.08), new THREE.MeshLambertMaterial({ color: "#5ee0c0" }));
    visor.position.set(0, 1.76, -0.22);
    const haft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.05, 5), this.shared.wood);
    haft.position.set(0.46, 0.85, -0.28);
    haft.rotation.z = 0.45;
    const bit = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.36), this.shared.rock);
    bit.position.set(0.68, 1.28, -0.28);
    this.hero.add(body, head, pack, visor, haft, bit);
    this.hero.castShadow = true;
    this.scene.add(this.hero);
  }

  private makeSkiff() {
    const hull = new THREE.Mesh(new THREE.BoxGeometry(10, 1.1, 4.2), new THREE.MeshLambertMaterial({ color: "#2c3344" }));
    const deck = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.12, 3.6), new THREE.MeshLambertMaterial({ color: "#5ee0c0" }));
    deck.position.y = 0.6;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 2.2), new THREE.MeshLambertMaterial({ color: "#1b2230" }));
    cabin.position.set(3.2, 1.3, 0);
    this.skiff.add(hull, deck, cabin);
    this.scene.add(this.skiff);
  }

  private makeTracer() {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
    this.tracer = new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#fff6d2" }));
    this.tracer.visible = false;
    this.scene.add(this.tracer);
  }

  private placeSkiff() {
    this.skiffT = 0;
    this.player.dropped = false;
    this.updateSkiff(0);
    this.player.x = this.skiff.position.x;
    this.player.y = this.skiff.position.y + 1.4;
    this.player.z = this.skiff.position.z;
    this.player.yaw = Math.PI;
  }

  private updateSkiff(dt: number) {
    this.skiffT += dt;
    const t = this.skiffT;
    const x = -90 + t * 11;
    const z = -20 + Math.sin(t * 0.35) * 18;
    const y = 46;
    this.skiff.position.set(x, y, z);
    this.skiff.rotation.y = -0.15;
    this.skiff.rotation.z = Math.sin(t * 1.3) * 0.04;
    if (!this.player.dropped) {
      this.player.x = x;
      this.player.y = y + 1.5;
      this.player.z = z;
      this.player.vy = 0;
    }
    if (t > 22 && !this.player.dropped) this.jumpSkiff();
  }

  private spawnBots() {
    this.bots.forEach((b) => this.scene.remove(b.mesh));
    this.bots = [];
    const colors = [0x4a7c6f, 0x7a4e3a, 0x3a5478, 0x6a3d58, 0x4d6234, 0x2f4550];
    for (let i = 0; i < BOT_COUNT; i++) {
      const a = (i / BOT_COUNT) * Math.PI * 2 + 0.4;
      const r = 18 + (i % 5) * 12;
      const x = Math.cos(a) * r + (hash(i, 1) - 0.5) * 8;
      const z = Math.sin(a) * r + (hash(i, 2) - 0.5) * 8;
      const y = heightAt(x, z);
      const mesh = this.hero.clone();
      mesh.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material) {
          o.material = (o.material as THREE.Material).clone();
          if (o === mesh.children[0]) (o.material as THREE.MeshLambertMaterial).color.setHex(colors[i % colors.length]);
        }
      });
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const weps: WepId[] = ["pistol", "ar", "smg", "shot"];
      this.bots.push({
        name: BOT_NAMES[i] || `Op ${i + 1}`,
        x, y, z, vx: 0, vz: 0, vy: 0, yaw: a + Math.PI,
        hp: 90, shield: hash(i, 5) > 0.6 ? 40 : 0,
        alive: true, color: colors[i % colors.length], mesh,
        fireCd: 0, wep: weps[i % weps.length],
        state: "loot", aim: 0.35 + hash(i, 8) * 0.4,
      });
    }
  }

  private frame() {
    if (this.disposed) return;
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.08);
    this.acc += dt;
    const step = 1 / 60;
    while (this.acc >= step) {
      this.fixed(step);
      this.acc -= step;
    }
    this.draw(dt);
    this.hudClock += dt;
    if (this.hudClock > 0.08) {
      this.hudClock = 0;
      this.pushHud(false);
    }
  }

  private pollPad() {
    this.padFire = false;
    this.padJump = false;
    const pads = navigator.getGamepads?.() ?? [];
    const g = pads[0];
    if (!g) return;
    const dz = (x: number, y: number) => {
      const m = Math.hypot(x, y);
      if (m < 0.18) return { x: 0, y: 0 };
      const s = ((m - 0.18) / 0.82) / m;
      return { x: x * s, y: y * s };
    };
    const l = dz(g.axes[0] ?? 0, g.axes[1] ?? 0);
    const r = dz(g.axes[2] ?? 0, g.axes[3] ?? 0);
    if (l.x || l.y) {
      this.touch.lx = l.x;
      this.touch.ly = l.y;
      this.touch.move = true;
    }
    this.player.yaw -= r.x * 0.045;
    this.player.pitch -= r.y * 0.035;
    this.padFire = !!(g.buttons[7]?.pressed || g.buttons[5]?.pressed);
    this.padJump = !!(g.buttons[0]?.pressed);
    if (g.buttons[2]?.pressed) this.player.buildMode = true;
    if (g.buttons[1]?.pressed) this.player.buildMode = false;
  }

  private fixed(dt: number) {
    if (this.phase === "menu") {
      this.menuT += dt;
      return;
    }
    this.pollPad();
    if (this.phase === "drop") this.updateSkiff(dt);
    this.applyLook();
    if (this.phase === "drop" || this.phase === "play") {
      this.movePlayer(dt);
      this.combat(dt);
      this.updateGhost();
      this.updateZone(dt);
      this.updateBots(dt);
      this.pickupNear();
    }
    if (this.tracerT > 0) {
      this.tracerT -= dt;
      if (this.tracer && this.tracerT <= 0) this.tracer.visible = false;
    }
    this.player.shake = Math.max(0, this.player.shake - dt * 4);
    this.player.hitFlash = Math.max(0, this.player.hitFlash - dt * 3);
    this.player.fireCd = Math.max(0, this.player.fireCd - dt);
  }

  private applyLook() {
    const sens = 0.0022;
    this.player.yaw -= this.mouse.dx * sens;
    this.player.pitch -= this.mouse.dy * sens;
    if (!this.locked) {
      this.player.yaw -= this.touch.rx * 0.045;
      this.player.pitch += this.touch.ry * 0.035;
    }
    this.mouse.dx = 0;
    this.mouse.dy = 0;
    const lim = Math.PI / 2 - 0.08;
    this.player.pitch = Math.max(-lim, Math.min(lim, this.player.pitch));
  }

  private movePlayer(dt: number) {
    const k = this.held();
    const yaw = this.player.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    let ax = 0, az = 0;
    if (k.has("KeyW") || k.has("ArrowUp")) { ax += fx; az += fz; }
    if (k.has("KeyS") || k.has("ArrowDown")) { ax -= fx; az -= fz; }
    if (k.has("KeyD") || k.has("ArrowRight")) { ax += rx; az += rz; }
    if (k.has("KeyA") || k.has("ArrowLeft")) { ax -= rx; az -= rz; }
    if (this.touch.move) {
      ax += fx * -this.touch.ly + rx * this.touch.lx;
      az += fz * -this.touch.ly + rz * this.touch.lx;
    }
    const len = Math.hypot(ax, az);
    if (len > 1) { ax /= len; az /= len; }
    const sprint = k.has("ShiftLeft") || k.has("ShiftRight");
    const speed = this.player.gliding ? GLIDE : sprint && this.player.grounded ? SPRINT : WALK;

    if (this.player.gliding) {
      this.player.vx = ax * speed;
      this.player.vz = az * speed;
      this.player.vy -= 5.5 * dt;
      this.player.vy = Math.max(this.player.vy, -7);
      this.player.x += this.player.vx * dt;
      this.player.z += this.player.vz * dt;
      this.player.y += this.player.vy * dt;
      const g = heightAt(this.player.x, this.player.z) + 0.02;
      if (this.player.y <= g + 1.7) {
        this.player.y = g;
        this.player.gliding = false;
        this.player.grounded = true;
        this.player.vy = 0;
        if (this.phase === "drop") this.phase = "play";
        this.audio.harvest();
      }
      return;
    }

    this.player.vx = ax * speed;
    this.player.vz = az * speed;
    if (this.player.grounded) this.player.coyote = 0.12;
    else this.player.coyote = Math.max(0, this.player.coyote - dt);
    const wantJump = k.has("Space") || this.touchJump || this.padJump;
    if (wantJump && this.player.coyote > 0) {
      this.player.vy = JUMP;
      this.player.grounded = false;
      this.player.coyote = 0;
      this.audio.jump();
    }
    this.player.vy -= GRAVITY * dt;
    const nx = this.player.x + this.player.vx * dt;
    const nz = this.player.z + this.player.vz * dt;
    const r = 0.42;
    const h = 1.8;
    if (!this.blocked(nx, this.player.y + 0.2, this.player.z, r, h)) this.player.x = nx;
    if (!this.blocked(this.player.x, this.player.y + 0.2, nz, r, h)) this.player.z = nz;
    this.player.y += this.player.vy * dt;
    const ground = heightAt(this.player.x, this.player.z);
    let gy = ground;
    for (const b of this.boxes) {
      if (this.player.x + r > b.x0 && this.player.x - r < b.x1 && this.player.z + r > b.z0 && this.player.z - r < b.z1) {
        if (this.player.y >= b.y1 - 0.7 && this.player.y <= b.y1 + 0.35 && b.y1 > gy) gy = b.y1;
      }
    }
    if (this.player.y <= gy) {
      this.player.y = gy;
      this.player.vy = 0;
      this.player.grounded = true;
    } else this.player.grounded = false;

    const rr = Math.hypot(this.player.x, this.player.z);
    if (rr > ISLAND_R + 8) {
      const s = (ISLAND_R + 8) / rr;
      this.player.x *= s;
      this.player.z *= s;
    }
  }

  private blocked(x: number, y: number, z: number, r: number, h: number) {
    for (const b of this.boxes) {
      if (aabbHit(b, x, y, z, r, h)) return true;
    }
    return false;
  }

  private combat(dt: number) {
    const firing = this.shooting || this.touch.fire || this.padFire || this.held().has("KeyF");
    if (this.player.buildMode) {
      if (firing) this.placeBuild();
      return;
    }
    const sl = this.player.slots[this.player.slot];
    if (!sl) return;
    if (sl.kind === "pick" && (this.harvestHeld || this.touch.fire || this.padFire)) this.harvest(dt);
    if (sl.kind === "heal" && (firing || this.held().has("KeyF"))) {
      if (Math.hypot(this.player.vx, this.player.vz) > 0.5) this.player.channel = 0;
      else this.channelHeal(dt, sl);
    } else if (sl.kind === "weapon" && firing) this.fire();
    else this.player.channel = 0;
  }

  private harvest(dt: number) {
    this.lookDir(this.look);
    const origin = this.tmp.set(this.player.x, this.player.y + 1.4, this.player.z);
    let best = 4.2;
    let ti = -1;
    for (let i = 0; i < this.trees.length; i++) {
      const t = this.trees[i];
      if (t.dead) continue;
      const y = heightAt(t.x, t.z) + 1.5;
      this.tmp2.set(t.x - origin.x, y - origin.y, t.z - origin.z);
      const d = this.tmp2.length();
      if (d > 4.2) continue;
      this.tmp2.normalize();
      if (this.tmp2.dot(this.look) < 0.5) continue;
      if (d < best) { best = d; ti = i; }
    }
    let hitBox: AABB | null = null;
    if (ti < 0) {
      for (const b of this.boxes) {
        if (b.kind !== "rock" && b.kind !== "metal" && b.kind !== "build") continue;
        const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, cz = (b.z0 + b.z1) / 2;
        this.tmp2.set(cx - origin.x, cy - origin.y, cz - origin.z);
        const d = this.tmp2.length();
        if (d > 4.4) continue;
        this.tmp2.normalize();
        if (this.tmp2.dot(this.look) < 0.45) continue;
        if (d < best) { best = d; hitBox = b; }
      }
    }
    if (ti < 0 && !hitBox) return;
    this.player.harvestT += dt;
    if (this.player.harvestT > 0.18) {
      this.player.harvestT = 0;
      this.audio.harvest();
      if (ti >= 0) {
        const t = this.trees[ti];
        t.hp -= 28;
        this.player.wood = Math.min(999, this.player.wood + 8);
        if (t.hp <= 0) {
          t.dead = true;
          this.player.wood = Math.min(999, this.player.wood + 18);
          this.hideTree(ti);
        }
      } else if (hitBox) {
        if (hitBox.kind === "rock") this.player.stone = Math.min(999, this.player.stone + 7);
        else if (hitBox.kind === "metal") this.player.steel = Math.min(999, this.player.steel + 6);
        else {
          this.player.wood = Math.min(999, this.player.wood + 5);
          hitBox.hp -= 35;
          if (hitBox.hp <= 0) this.removeBox(hitBox);
        }
      }
    }
  }

  private hideTree(i: number) {
    const dummy = new THREE.Object3D();
    dummy.scale.set(0, 0, 0);
    dummy.updateMatrix();
    for (const im of this.treeMeshes) {
      im.setMatrixAt(i, dummy.matrix);
      im.instanceMatrix.needsUpdate = true;
    }
  }

  private fire() {
    const sl = this.player.slots[this.player.slot];
    if (!sl.wep || this.player.fireCd > 0) return;
    if (sl.mag <= 0) {
      this.reload();
      return;
    }
    const w = WEP[sl.wep];
    sl.mag -= 1;
    this.player.fireCd = w.wait;
    this.player.shake = 0.12;
    this.audio.shoot(sl.wep === "shot");
    this.lookDir(this.look);
    const origin = this.tmp.set(this.camera.position.x, this.camera.position.y, this.camera.position.z);
    for (let p = 0; p < w.pellets; p++) {
      const dir = this.look.clone();
      dir.x += (Math.random() - 0.5) * w.spread;
      dir.y += (Math.random() - 0.5) * w.spread * 0.6;
      dir.z += (Math.random() - 0.5) * w.spread;
      dir.normalize();
      this.hitscan(origin, dir, w.dmg, w.range, p === 0);
    }
  }

  private hitscan(origin: THREE.Vector3, dir: THREE.Vector3, dmg: number, range: number, draw: boolean) {
    let best = range;
    let hitBot: Bot | null = null;
    let hitBox: AABB | null = null;
    for (const b of this.bots) {
      if (!b.alive) continue;
      const to = this.tmp2.set(b.x - origin.x, b.y + 1.1 - origin.y, b.z - origin.z);
      const t = to.dot(dir);
      if (t < 0 || t > best) continue;
      const px = origin.x + dir.x * t - b.x;
      const py = origin.y + dir.y * t - (b.y + 1.1);
      const pz = origin.z + dir.z * t - b.z;
      if (px * px + py * py * 0.5 + pz * pz < 0.55) {
        best = t;
        hitBot = b;
        hitBox = null;
      }
    }
    for (const box of this.boxes) {
      const t = this.rayAabb(origin, dir, box);
      if (t > 0 && t < best) {
        best = t;
        hitBox = box;
        hitBot = null;
      }
    }
    if (draw) this.showTracer(origin, dir, best);
    if (hitBot) {
      this.hurtBot(hitBot, dmg);
      this.audio.hit();
    } else if (hitBox && hitBox.kind === "build") {
      hitBox.hp -= dmg;
      if (hitBox.hp <= 0) this.removeBox(hitBox);
    }
  }

  private rayAabb(o: THREE.Vector3, d: THREE.Vector3, b: AABB) {
    let tmin = 0, tmax = 200;
    for (const [ax, mn, mx] of [
      [d.x, b.x0 - o.x, b.x1 - o.x],
      [d.y, b.y0 - o.y, b.y1 - o.y],
      [d.z, b.z0 - o.z, b.z1 - o.z],
    ] as [number, number, number][]) {
      if (Math.abs(ax) < 1e-6) {
        if (mn > 0 || mx < 0) return -1;
      } else {
        let t1 = mn / ax, t2 = mx / ax;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmax < tmin) return -1;
      }
    }
    return tmin;
  }

  private hurtBot(b: Bot, dmg: number) {
    if (b.shield > 0) {
      const s = Math.min(b.shield, dmg);
      b.shield -= s;
      dmg -= s;
    }
    b.hp -= dmg;
    b.state = "fight";
    if (b.hp <= 0) this.killBot(b, true);
  }

  private killBot(b: Bot, byPlayer: boolean) {
    if (!b.alive) return;
    b.alive = false;
    b.hp = 0;
    b.mesh.visible = false;
    this.dropLoot(b.x, b.y + 0.4, b.z, this.randomLoot(0.2));
    if (byPlayer) {
      this.player.kills++;
      this.stats.kills++;
      saveStats(this.stats);
      this.feed.push({ id: this.feedId++, text: `You  ·  ${b.name}` });
    } else {
      this.feed.push({ id: this.feedId++, text: `Veil  ·  ${b.name}` });
    }
    if (this.feed.length > 5) this.feed.shift();
    this.checkWin();
  }

  private checkWin() {
    const alive = this.bots.filter((b) => b.alive).length + (this.player.hp > 0 ? 1 : 0);
    if (this.player.hp > 0 && alive <= 1 && this.phase === "play") {
      this.phase = "win";
      this.stats.wins++;
      saveStats(this.stats);
      this.audio.win();
      if (document.pointerLockElement) document.exitPointerLock();
      this.pushHud(true);
    }
  }

  private showTracer(o: THREE.Vector3, d: THREE.Vector3, t: number) {
    if (!this.tracer) return;
    const p = this.tracer.geometry.attributes.position;
    p.setXYZ(0, o.x, o.y, o.z);
    p.setXYZ(1, o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
    p.needsUpdate = true;
    this.tracer.visible = true;
    this.tracerT = 0.05;
  }

  private lookDir(out: THREE.Vector3) {
    const cp = Math.cos(this.player.pitch);
    out.set(-Math.sin(this.player.yaw) * cp, Math.sin(this.player.pitch), -Math.cos(this.player.yaw) * cp);
    return out;
  }

  private reload() {
    const sl = this.player.slots[this.player.slot];
    if (!sl.wep || sl.reserve <= 0) return;
    const w = WEP[sl.wep];
    const need = w.mag - sl.mag;
    const take = Math.min(need, sl.reserve);
    sl.mag += take;
    sl.reserve -= take;
    this.player.fireCd = 1.1;
    this.audio.pickup();
  }

  private channelHeal(dt: number, sl: Slot) {
    this.player.channel += dt;
    const need = sl.heal === "vial" ? 2.4 : 3.2;
    if (this.player.channel >= need) {
      if (sl.heal === "wrap") this.player.hp = Math.min(100, this.player.hp + 25);
      else this.player.shield = Math.min(100, this.player.shield + 40);
      sl.kind = "empty";
      sl.heal = undefined;
      this.player.channel = 0;
      this.audio.pickup();
    }
  }

  private interact() {
    let best = 2.6, ci = -1;
    for (let i = 0; i < this.chests.length; i++) {
      const c = this.chests[i];
      if (c.open) continue;
      const d = Math.hypot(c.x - this.player.x, c.z - this.player.z);
      if (d < best) { best = d; ci = i; }
    }
    if (ci >= 0) {
      const c = this.chests[ci];
      c.open = true;
      (c.mesh.material as THREE.MeshLambertMaterial).color.set("#5a4630");
      this.dropLoot(c.x, c.y + 0.6, c.z, this.randomLoot(0));
      if (Math.random() > 0.4) this.dropLoot(c.x + 0.6, c.y + 0.6, c.z, this.randomLoot(0.3));
      this.audio.pickup();
    }
  }

  private randomLoot(bias: number): Slot {
    const r = Math.random() + bias;
    if (r < 0.18) return { kind: "heal", heal: Math.random() > 0.5 ? "wrap" : "vial", mag: 0, reserve: 0 };
    const ids: WepId[] = ["pistol", "ar", "smg", "shot"];
    const id = ids[Math.floor(Math.random() * ids.length)];
    const w = WEP[id];
    return { kind: "weapon", wep: id, mag: w.mag, reserve: Math.floor(w.res * 0.5) };
  }

  private dropLoot(x: number, y: number, z: number, slot: Slot) {
    const color = slot.kind === "heal" ? "#6ea0ff" : "#e8d27a";
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.55), new THREE.MeshLambertMaterial({ color }));
    m.position.set(x, y, z);
    this.scene.add(m);
    this.loot.push({ x, y, z, slot, mesh: m });
  }

  private pickupNear() {
    for (let i = this.loot.length - 1; i >= 0; i--) {
      const l = this.loot[i];
      if (Math.hypot(l.x - this.player.x, l.z - this.player.z) > 1.5) continue;
      if (this.giveItem(l.slot)) {
        this.scene.remove(l.mesh);
        this.loot.splice(i, 1);
        this.audio.pickup();
      }
    }
  }

  private giveItem(slot: Slot) {
    const empty = this.player.slots.findIndex((s) => s.kind === "empty");
    if (empty > 0) {
      this.player.slots[empty] = { ...slot };
      if (this.player.slots[this.player.slot].kind === "empty") this.player.slot = empty;
      return true;
    }
    if (this.player.slot > 0) {
      this.player.slots[this.player.slot] = { ...slot };
      return true;
    }
    return false;
  }

  private matCount() {
    if (this.player.steel >= 10) return { n: this.player.steel, k: "steel" as const };
    if (this.player.stone >= 10) return { n: this.player.stone, k: "stone" as const };
    if (this.player.wood >= 10) return { n: this.player.wood, k: "wood" as const };
    return null;
  }

  private cycleBuild() {
    const o: BuildPiece[] = ["wall", "floor", "ramp"];
    this.player.buildPiece = o[(o.indexOf(this.player.buildPiece) + 1) % 3];
  }

  private updateGhost() {
    if (!this.player.buildMode || this.phase !== "play") {
      this.ghost.visible = false;
      return;
    }
    const pose = this.ghostPose();
    this.ghost.visible = true;
    this.ghost.position.copy(pose.pos);
    this.ghost.rotation.y = pose.yaw;
    for (const ch of this.ghost.children) ch.visible = ch.name === this.player.buildPiece;
    this.ghostOk = pose.ok && !!this.matCount();
    const mat = this.ghostOk ? this.shared.ghostOk : this.shared.ghostBad;
    this.ghost.children.forEach((c) => {
      (c as THREE.Mesh).material = mat;
    });
  }

  private ghostPose() {
    this.lookDir(this.look);
    const origin = this.tmp.set(this.player.x, this.player.y + 1.4, this.player.z);
    let t = 6;
    const gHit = this.groundRay(origin, this.look);
    if (gHit > 0.4 && gHit < t) t = gHit;
    for (const b of this.boxes) {
      const ht = this.rayAabb(origin, this.look, b);
      if (ht > 0.4 && ht < t) t = ht;
    }
    const hit = this.tmp2.copy(origin).addScaledVector(this.look, t);
    const yaw = Math.round(this.player.yaw / (Math.PI / 2)) * (Math.PI / 2);
    const piece = this.player.buildPiece;
    const px = Math.round(hit.x / 2) * 2;
    const pz = Math.round(hit.z / 2) * 2;
    let py = Math.round(hit.y / 2) * 2;
    if (piece === "floor") py = Math.round((hit.y - 0.1) / 2) * 2;
    if (piece === "wall") py = Math.floor(hit.y / BUILD) * BUILD + BUILD / 2;
    const gy = heightAt(px, pz);
    if (piece === "floor") py = Math.max(gy + 0.14, py);
    const box = this.pieceBox(px, py, pz, yaw, piece);
    const overlap = this.boxes.some((b) => this.aabbOverlap(b, box));
    const ok = !overlap && Math.hypot(px - this.player.x, pz - this.player.z) < 10;
    return { pos: this.camPos.set(px, py, pz).clone(), yaw, ok, box };
  }

  private groundRay(o: THREE.Vector3, d: THREE.Vector3) {
    if (d.y >= -0.02) return -1;
    for (let s = 0.4; s < 8; s += 0.35) {
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
      if (y <= heightAt(x, z) + 0.05) return s;
    }
    return -1;
  }

  private pieceBox(x: number, y: number, z: number, yaw: number, piece: BuildPiece): AABB {
    if (piece === "floor") return { x0: x - 2, y0: y - 0.14, z0: z - 2, x1: x + 2, y1: y + 0.14, z1: z + 2, hp: 0, max: 0, kind: "build" };
    if (piece === "ramp") return { x0: x - 2, y0: y - 2, z0: z - 2, x1: x + 2, y1: y + 2, z1: z + 2, hp: 0, max: 0, kind: "build" };
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
    const hx = 2 * c + 0.2 * s, hz = 2 * s + 0.2 * c;
    return { x0: x - hx, y0: y - 2, z0: z - hz, x1: x + hx, y1: y + 2, z1: z + hz, hp: 0, max: 0, kind: "build" };
  }

  private aabbOverlap(a: AABB, b: AABB) {
    return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0 && a.z0 < b.z1 && a.z1 > b.z0;
  }

  private placeBuild() {
    const mats = this.matCount();
    const pose = this.ghostPose();
    if (!mats || !pose.ok) return;
    if (this.player.fireCd > 0) return;
    this.player.fireCd = 0.12;
    if (mats.k === "wood") this.player.wood -= 10;
    if (mats.k === "stone") this.player.stone -= 10;
    if (mats.k === "steel") this.player.steel -= 10;
    const hp = mats.k === "steel" ? 400 : mats.k === "stone" ? 250 : 140;
    const mat = mats.k === "steel" ? this.shared.wallM : mats.k === "stone" ? this.shared.wallS : this.shared.wallW;
    const piece = this.player.buildPiece;
    const { x, y, z } = { x: pose.pos.x, y: pose.pos.y, z: pose.pos.z };
    let mesh: THREE.Mesh;
    if (piece === "wall") {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(BUILD, BUILD, 0.35), mat);
      mesh.rotation.y = pose.yaw;
    } else if (piece === "floor") {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(BUILD, 0.28, BUILD), mat);
    } else {
      mesh = new THREE.Mesh(new THREE.BoxGeometry(BUILD, 0.28, BUILD * 1.42), mat);
      mesh.rotation.y = pose.yaw;
      mesh.rotation.x = -Math.PI / 4;
    }
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    this.scene.add(mesh);
    const box = this.pieceBox(x, y, z, pose.yaw, piece);
    box.hp = hp;
    box.max = hp;
    box.mesh = mesh;
    this.boxes.push(box);
    this.audio.build();
  }

  private removeBox(b: AABB) {
    if (b.mesh) this.scene.remove(b.mesh);
    this.boxes = this.boxes.filter((x) => x !== b);
  }

  private updateZone(dt: number) {
    this.zone.t -= dt;
    if (this.zone.t <= 0) {
      this.zone.phase++;
      this.zone.r = this.zone.nextR;
      this.zone.nextR = Math.max(8, this.zone.r * 0.62);
      this.zone.t = Math.max(28, 70 - this.zone.phase * 8);
      this.zone.dmg = 1 + this.zone.phase * 1.6;
      this.zone.x += (Math.random() - 0.5) * 10;
      this.zone.z += (Math.random() - 0.5) * 10;
    } else if (this.zone.t < 12) {
      this.zone.r += (this.zone.nextR - this.zone.r) * dt * 0.08;
    }
    if (this.zoneMesh && this.ringLine) {
      this.zoneMesh.scale.set(this.zone.r, 1, this.zone.r);
      this.zoneMesh.position.x = this.zone.x;
      this.zoneMesh.position.z = this.zone.z;
      this.ringLine.position.set(this.zone.x, 0.5, this.zone.z);
      this.ringLine.scale.set(this.zone.r, 1, this.zone.r);
    }
    const dist = Math.hypot(this.player.x - this.zone.x, this.player.z - this.zone.z);
    const inZ = dist < this.zone.r - 0.5;
    this.zoneTick += dt;
    if (!inZ && this.phase === "play" && this.zoneTick > 0.35) {
      this.zoneTick = 0;
      this.damagePlayer(this.zone.dmg * 0.35);
      this.audio.zone();
    }
    for (const b of this.bots) {
      if (!b.alive) continue;
      if (Math.hypot(b.x - this.zone.x, b.z - this.zone.z) > this.zone.r) {
        b.hp -= this.zone.dmg * dt;
        b.state = "zone";
        if (b.hp <= 0) this.killBot(b, false);
      }
    }
  }

  private damagePlayer(n: number) {
    if (this.phase !== "play" && this.phase !== "drop") return;
    if (this.player.shield > 0) {
      const s = Math.min(this.player.shield, n);
      this.player.shield -= s;
      n -= s;
    }
    this.player.hp -= n;
    this.player.hitFlash = 1;
    this.player.shake = 0.2;
    this.audio.hurt();
    if (this.player.hp <= 0) {
      this.player.hp = 0;
      this.phase = "dead";
      this.audio.lose();
      if (document.pointerLockElement) document.exitPointerLock();
      this.pushHud(true);
    }
  }

  private updateBots(dt: number) {
    for (const b of this.bots) {
      if (!b.alive) continue;
      const toZone = Math.hypot(b.x - this.zone.x, b.z - this.zone.z);
      const pdx = this.player.x - b.x, pdz = this.player.z - b.z;
      const pd = Math.hypot(pdx, pdz);
      if (toZone > this.zone.r - 6) b.state = "zone";
      else if (pd < 42 && this.phase === "play") b.state = "fight";
      else b.state = "loot";

      let tx = b.x, tz = b.z;
      if (b.state === "zone") {
        tx = this.zone.x;
        tz = this.zone.z;
      } else if (b.state === "fight") {
        tx = this.player.x - pdx * 0.15;
        tz = this.player.z - pdz * 0.15;
      } else {
        tx = b.x + Math.sin(b.yaw) * 8;
        tz = b.z + Math.cos(b.yaw) * 8;
        let nearest: Bot | null = null;
        let nd = 18;
        for (const o of this.bots) {
          if (o === b || !o.alive) continue;
          const d = Math.hypot(o.x - b.x, o.z - b.z);
          if (d < nd) { nd = d; nearest = o; }
        }
        if (nearest && b.fireCd <= 0) {
          b.fireCd = 0.7 + Math.random() * 0.4;
          if (Math.random() < 0.28) {
            nearest.hp -= 16;
            if (nearest.hp <= 0) this.killBot(nearest, false);
          }
        }
      }
      const dx = tx - b.x, dz = tz - b.z;
      const dl = Math.hypot(dx, dz) || 1;
      const sp = b.state === "fight" ? 7.2 : 6.2;
      b.x += (dx / dl) * sp * dt;
      b.z += (dz / dl) * sp * dt;
      b.y = heightAt(b.x, b.z);
      b.yaw = Math.atan2(-(dx / dl), -(dz / dl));
      b.mesh.position.set(b.x, b.y, b.z);
      b.mesh.rotation.y = b.yaw;
      b.fireCd -= dt;
      if (b.state === "fight" && pd < 38 && b.fireCd <= 0 && this.phase === "play") {
        b.fireCd = 0.38 + Math.random() * 0.4;
        if (Math.random() < b.aim * (1 - pd / 50)) {
          this.damagePlayer(WEP[b.wep].dmg * 0.5);
        }
      }
    }
  }

  private locName() {
    if (this.phase === "drop" && !this.player.dropped) return "Skiff";
    if (this.player.gliding) return "Glide";
    let best = "Wilds", bd = 18;
    for (const p of POIS) {
      const d = Math.hypot(p.x - this.player.x, p.z - this.player.z);
      if (d < bd) { bd = d; best = p.name; }
    }
    return best;
  }

  private draw(_dt: number) {
    if (this.phase === "menu") {
      const t = this.menuT;
      this.camera.position.set(Math.cos(t * 0.12) * 108, 34, Math.sin(t * 0.12) * 108);
      this.camera.lookAt(0, 3, 0);
      this.hero.visible = false;
      this.skiff.visible = true;
      this.camera.aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.lookDir(this.look);
    this.camHead.set(this.player.x, this.player.y + 1.45, this.player.z);
    this.camRight.set(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw));
    this.camPos.copy(this.camHead).addScaledVector(this.look, -6.4).addScaledVector(this.camRight, 0.72);
    this.camPos.y += 0.35;
    const gh = heightAt(this.camPos.x, this.camPos.z) + 0.6;
    if (this.camPos.y < gh) this.camPos.y = gh;
    this.camera.position.lerp(this.camPos, 0.22);
    this.camLook.copy(this.camHead).addScaledVector(this.look, 8);
    this.camera.lookAt(this.camLook);
    if (this.player.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.player.shake * 0.25;
      this.camera.position.y += (Math.random() - 0.5) * this.player.shake * 0.2;
    }
    this.hero.position.set(this.player.x, this.player.y, this.player.z);
    this.hero.rotation.y = this.player.yaw;
    this.hero.visible = this.player.dropped || this.phase === "play" || this.phase === "dead" || this.phase === "win";
    this.skiff.visible = this.phase === "drop" || this.skiffT < 24;
    this.camera.aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  private resize() {
    const w = this.canvas.clientWidth || 800;
    const h = this.canvas.clientHeight || 600;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private slotsHud(): HudSlot[] {
    return this.player.slots.map((s) => {
      if (s.kind === "pick") return { kind: "pick", name: "Forge", mag: 0, reserve: 0 };
      if (s.kind === "weapon" && s.wep) return { kind: "weapon", name: WEP[s.wep].name, mag: s.mag, reserve: s.reserve };
      if (s.kind === "heal") return { kind: "heal", name: s.heal === "vial" ? "Vial" : "Wrap", mag: 0, reserve: 0 };
      return { kind: "empty", name: "", mag: 0, reserve: 0 };
    });
  }

  private prompt(): string {
    if (this.phase === "drop" && !this.player.dropped) return "Jump from the skiff";
    if (this.player.gliding) return "Gliding — WASD to steer";
    if (this.player.buildMode) return `Build ${this.player.buildPiece}  ·  10 mats`;
    if (this.player.channel > 0) return "Using item — stay still";
    const near = this.chests.some((c) => !c.open && Math.hypot(c.x - this.player.x, c.z - this.player.z) < 2.4);
    if (near) return "Open crate  E";
    return "";
  }

  pushHud(_force: boolean) {
    const alive = this.bots.filter((b) => b.alive).length + (this.player.hp > 0 ? 1 : 0);
    const dist = Math.hypot(this.player.x - this.zone.x, this.player.z - this.zone.z);
    useHud.getState().setHud({
      phase: this.phase,
      hp: Math.max(0, this.player.hp),
      shield: Math.max(0, this.player.shield),
      wood: this.player.wood | 0,
      stone: this.player.stone | 0,
      steel: this.player.steel | 0,
      slot: this.player.slot,
      slots: this.slotsHud(),
      alive,
      total: BOT_COUNT + 1,
      zoneIn: dist < this.zone.r - 0.5,
      zoneTimer: Math.max(0, this.zone.t),
      zonePhase: this.zone.phase,
      kills: this.player.kills,
      buildMode: this.player.buildMode,
      buildPiece: this.player.buildPiece,
      prompt: this.prompt(),
      loc: this.locName(),
      killFeed: this.feed.slice(-4),
      grounded: this.player.grounded,
      gliding: this.player.gliding,
      placingOk: this.ghostOk,
      players: [{ name: "You", alive: this.player.hp > 0 }, ...this.bots.map((b) => ({ name: b.name, alive: b.alive }))],
      stats: this.stats,
      yaw: this.player.yaw,
      px: this.player.x,
      pz: this.player.z,
      zx: this.zone.x,
      zz: this.zone.z,
      zr: this.zone.r,
      looking: this.locked,
    });
  }

  setTouchMove(x: number, y: number, active: boolean) {
    this.touch.lx = x;
    this.touch.ly = y;
    this.touch.move = active;
  }
  setTouchLook(x: number, y: number) {
    this.touch.rx = x;
    this.touch.ry = y;
  }
  setTouchFire(v: boolean) {
    this.touch.fire = v;
  }
  setTouchJump(v: boolean) {
    this.touchJump = v;
  }
  requestLock() {
    this.tryLock();
  }
  getYaw() {
    return this.player.yaw;
  }
  getSpeed() {
    return Math.hypot(this.player.vx, this.player.vz);
  }
  getPos() {
    return { x: this.player.x, z: this.player.z, y: this.player.y };
  }
  setKeys(codes: string[]) {
    this.qaKeys = codes.length ? codes : null;
    if (!this.qaKeys) return;
    if (this.phase === "menu") this.beginMatch();
    if (!this.qaSnapped) {
      this.qaSnapped = true;
      this.player.dropped = true;
      this.player.gliding = false;
      this.player.grounded = true;
      this.player.x = 6;
      this.player.z = 10;
      this.player.y = heightAt(6, 10);
      this.player.vy = 0;
      this.player.yaw = 0;
      this.player.pitch = 0;
      this.phase = "play";
    }
  }

  private installProbe() {
    window.__controlsTest = {
      getYaw: () => this.getYaw(),
      getSpeed: () => this.getSpeed(),
      setKeys: (codes) => this.setKeys(codes),
      getPos: () => this.getPos(),
    };
    window.__dropforge = this;
  }
}

declare global {
  interface Window {
    __controlsTest?: {
      getYaw: () => number;
      getSpeed: () => number;
      setKeys: (codes: string[]) => void;
      getPos?: () => { x: number; z: number; y: number };
    };
    __dropforge?: DropforgeGame;
  }
}
