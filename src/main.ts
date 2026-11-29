import { Chimera } from "./chimera";
import { DeathScene } from "./deathScene";
import * as T from "three";
import "./style.css";
import {
  armArc,
  steer,
  stepFrequency,
  swingTiming,
  swingPhase,
  cutProgress,
  cutStart,
  cutEnd,
  sprintSpeed,
  type RunPose,
} from "./motion";
import { FigureShadows } from "./shadows";
import { AirWake } from "./airWake";
import { SplatResolve } from "./resolve";
import { Controls } from "./input";
import { GroundDirt } from "./groundDirt";
import { BloodSpill } from "./blood";
import { FighterBlood } from "./spatter";
import { bladeBlow, bladeContact, type Blow } from "./sever";
import { bestiary, attackTravel, strikeBeat } from "./bestiary";
import { Figure, DeathFX } from "./figures";
import { createGround, groundY } from "./world";

const el = (id: string) => document.getElementById(id)!;
const game = el("game");
// Safari exposes pinch separately from the pointer events used by both sticks.
for (const name of ["gesturestart", "gesturechange", "gestureend"]) {
  game.addEventListener(name, (event) => event.preventDefault(), {
    passive: false,
  });
}
game.addEventListener(
  "wheel",
  (event) => {
    if (event.ctrlKey) event.preventDefault();
  },
  { passive: false },
);

const action = el("action") as HTMLButtonElement;
const replaceDialog = el("replace-run") as HTMLDialogElement;
const pause = el("pause") as HTMLButtonElement;
const canvas = el("field") as HTMLCanvasElement;
let renderer: T.WebGLRenderer;
try {
  renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance",
  });
} catch (error) {
  el("subtitle").textContent = "WebGL 2 is required to play";
  action.hidden = true;
  throw error;
}

const resolve = new SplatResolve(renderer);
const scene = new T.Scene();
scene.fog = new T.FogExp2(0x57484a, 0.017);
const camera = new T.PerspectiveCamera(46, 1, 0.12, 200);
const cameraHeight = 12.5,
  cameraBack = 8.4,
  lookAhead = 1.1;
const updateGround = createGround(scene);
updateGround(0, 0);
const hero = new Figure(false, 0);
const fighterBlood = new FighterBlood(hero);
const groundDirt = new GroundDirt(hero.root);
scene.add(hero.root, groundDirt.mesh);
type Mode = "ready" | "menu" | "playing" | "paused" | "dying" | "dead";
let deathScene: DeathScene | undefined;
type Enemy = {
  fig: Figure;
  hp: number;
  damage: number;
  phase: number;
  timer: number;
  cycle: number;
  hit: boolean;
  stagger?: {
    age: number;
    duration: number;
    distance: number;
    direction: T.Vector2;
  };
  pace: number;
  pursuit: number;
  attackDistance: number;
  velocity: T.Vector3;
  attackSide: number;
};
let mode: Mode = "ready",
  health = 100,
  kills = 0,
  wave = 0,
  phase = 0,
  clock = 0,
  swing = -1,
  side = 1;
let flash = 0,
  shake = 0,
  freeze = 0,
  intermission = 0,
  queued = 0,
  spawnDelay = 0,
  noticeTime = 0;
let cameraYaw = 0;
let spinStart = 0,
  spinTravel = 0;
const spinLock = 0.12;
let unwinding = false,
  leavingFollowThrough = false;
const aimRay = new T.Raycaster();
const aimOrigin = new T.Vector3(),
  aimPoint = new T.Vector3();
const aimScreen = new T.Vector2();
const aimPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);

// Unproject a screen direction at the player's feet using the camera that
// actually drew the last frame, including follow lag and ground foreshortening.
function stickHeading(x: number, y: number) {
  aimOrigin.copy(player).project(camera);
  const length = Math.hypot(x, y);
  aimScreen.set(
    aimOrigin.x + (0.04 * x) / (length * camera.aspect),
    aimOrigin.y - (0.04 * y) / length,
  );
  aimRay.setFromCamera(aimScreen, camera);
  aimPlane.constant = -player.y;
  if (aimRay.ray.intersectPlane(aimPlane, aimPoint))
    return angle(aimPoint.x - player.x, aimPoint.z - player.z);
  return hero.root.rotation.y;
}
let aimAngle = 0,
  hurt = 0,
  stride = 0;
const enemies: Enemy[] = [],
  deaths: DeathFX[] = [];
const hitSprays: BloodSpill[] = [];
const struck = new Set<Enemy>();
const motion = new T.Vector2(),
  velocity = new T.Vector2(),
  cameraTarget = new T.Vector3();
const player = hero.root.position;
const gait: RunPose = {
  phase: 0,
  lean: 0,
  bank: 0,
  travelAngle: 0,
  carry: 0,
  brace: 0,
};
const entryVelocity = new T.Vector2();
let attackTime = 0,
  attack = swingTiming(0, 0);
const fixtures = [
  { id: "chimera", label: "Chimera boss", wave: 5 },
];
const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
const query = new URLSearchParams(location.search);
const fixtureSelect = el("fixture") as HTMLSelectElement;
const requestedFixture = (devFixtures && query.get("fixture")) ||
  (query.get("boss") === "chimera" ? "chimera" : undefined);
let fixture = fixtures.find(f => f.id === requestedFixture);
if (devFixtures) {
  for (const f of fixtures) fixtureSelect.add(new Option(f.label, f.id));
  fixtureSelect.value = fixture?.id ?? "";
}
function selectFixture() {
  if (devFixtures) fixture = fixtures.find(f => f.id === fixtureSelect.value);
}
let boss: Chimera | undefined;
let bossHeadHit = false, bossBodyHit = false;
const shadows = new FigureShadows(scene);
const romans = (n: number) => {
  let s = "";
  for (const [v, c] of [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ] as const) {
    while (n >= v) {
      s += c;
      n -= v;
    }
  }
  return s;
};
const angle = (x: number, z: number) => Math.atan2(-x, -z);
const delta = (a: number, b: number) =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));
const face = (figure: Figure, target: number, t: number) => {
  figure.root.rotation.y +=
    delta(figure.root.rotation.y, target) * Math.min(t, 1);
};
const hint = matchMedia("(pointer:coarse)").matches
  ? "Left stick to move · Right stick to strike · Leap to evade or vault"
  : "WASD to move · E to leap · Arrows or Space to strike · Shift to cancel";
const ui = (state: Mode) => {
  mode = state;
  game.dataset.mode = state;
  if (state !== "dead") el("death-title").hidden = true;
  controls.reset();
  el("fixture-picker").hidden = !devFixtures || !["ready", "menu", "paused", "dead"].includes(state);
  const newRun = el("new-run");
  newRun.hidden = state !== "menu" && !(devFixtures && state === "paused");
  newRun.textContent = state === "paused" ? "Restart scenario" : "New game";
  el("main-menu").hidden = state !== "paused" && state !== "dead";
  el("overlay").hidden = state === "playing" || state === "dying";
  pause.disabled = state !== "playing" && state !== "paused";
  pause.textContent = state === "paused" ? "▷" : "Ⅱ";
  pause.setAttribute(
    "aria-label",
    state === "paused" ? "Resume game" : "Pause game",
  );
  if (state === "playing" || state === "dying") {
    action.blur();
    return;
  }
  document.querySelector("h1")!.textContent =
    state === "dead"
      ? "You fell"
      : state === "paused"
        ? "Vigil paused"
        : "Ashen Vigil";
  el("subtitle").textContent =
    state === "dead" || state === "menu" || state === "paused"
      ? "Wave " + romans(wave) + " · " + kills + " slain"
      : "Survive the waves";
  action.textContent =
    state === "dead"
      ? "Play again?"
      : state === "paused" || state === "menu"
        ? "Resume game"
        : "New game";
  el("hint").textContent = state === "dead" ? "" : hint;
};
function hud() {
  el("health").textContent = health + " / 100";
  el("fill").style.transform = "scaleX(" + health / 100 + ")";
  document
    .querySelector("[role=meter]")!
    .setAttribute("aria-valuenow", String(health));
  el("kills").textContent = String(kills).padStart(2, "0");
  const bossHud=el("boss-hud");
  bossHud.hidden=!boss || boss.phase>=3;
  if(boss && boss.phase<3){
    el("boss-head").textContent=boss.name+" · "+romans(boss.phase+1)+" / III";
    el("boss-health").style.transform="scaleX("+boss.hp/boss.maximum+")";
  }
  el("wave").textContent = "Wave " + romans(wave);
}
function notify(message: string) {
  el("notice").textContent = message;
  el("notice").style.opacity = "1";
  noticeTime = 1.8;
}
function move(fig: Figure, x: number, z: number) {
  const p = fig.root.position;
  p.x += x;
  p.z += z;
}
const spawnBag: number[] = [];
const spawnFrustum = new T.Frustum();
const viewProjection = new T.Matrix4();
// Includes the tallest horns, the crocodile's tail and a margin for the
// first step into view. Test the whole monster, not just its ground position.
const spawnBounds = new T.Sphere(new T.Vector3(), 3.6);
function spawn() {
  if (!spawnBag.length) {
    for (const [form, species] of bestiary.entries())
      for (let i = 0; i < species.frequency; i++) spawnBag.push(form);
  }
  const slot = Math.floor(Math.random() * spawnBag.length);
  const form = spawnBag[slot];
  const species = bestiary[form];
  spawnBounds.radius = 3.6 * species.size;
  camera.updateMatrixWorld();
  spawnFrustum.setFromProjectionMatrix(
    viewProjection.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    ),
  );
  let x = 0,
    z = 0,
    ok = false;
  for (let attempt = 0; attempt < 32 && !ok; attempt++) {
    const bearing = Math.random() * Math.PI * 2,
      dx = Math.sin(bearing),
      dz = Math.cos(bearing);
    // Walk outwards until this bearing leaves the current viewport. Stay
    // inside the 35-unit despawn range even on ultrawide screens.
    for (let distance = 7 + Math.random() * 2; distance < 32; distance += 1.5) {
      x = player.x + distance * dx;
      z = player.z + distance * dz;
      spawnBounds.center.set(x, 1.4 * species.size, z);
      if (spawnFrustum.intersectsSphere(spawnBounds)) continue;
      if (
        !enemies.some(
          (e) =>
            Math.hypot(e.fig.root.position.x - x, e.fig.root.position.z - z) <
            0.5 * (species.size + e.fig.root.scale.x),
        )
      ) {
        ok = true;
        break;
      }
    }
  }
  if (!ok) return false;
  spawnBag.splice(slot, 1);
  const variant = form + bestiary.length * Math.floor(Math.random() * 200);
  const fig = new Figure(true, variant);
  fig.root.position.set(x, 0, z);
  fig.root.rotation.y = angle(player.x - x, player.z - z);
  scene.add(fig.root);
  enemies.push({
    fig,
    hp: species.health + Math.min(5, Math.floor(Math.max(0, wave - 1) / 3)),
    damage: Math.round(
      species.damage * (1 + Math.min(0.8, Math.max(0, wave - 1) * 0.06)),
    ),
    phase: variant * 0.7,
    timer: 0.65 + Math.random(),
    cycle: -1,
    hit: false,
    pursuit: 0,
    attackDistance: 0,
    velocity: new T.Vector3(),
    attackSide: variant % 2 ? 1 : -1,
    pace: Math.min(
      4.15,
      bestiary[fig.form].pace + wave * 0.115 + Math.random() * 0.25,
    ),
  });
  return true;
}
function nextWave(staged = false) {
  boss?.dispose();
  boss=undefined;
  wave++;
  queued = 3 + 2 * (wave - 1);
  spawnDelay = 0.4;
  intermission = 0;
  if(wave%5===0){
    queued=0;
    boss=new Chimera();
    scene.add(boss.root);
    camera.updateMatrixWorld();
    spawnFrustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const distanceCheck=new T.Sphere(new T.Vector3(),4);
    for(let distance=9;distance<=100;distance+=3){
      boss.root.position.set(player.x-Math.sin(cameraYaw)*distance,0,player.z-Math.cos(cameraYaw)*distance);
      distanceCheck.center.copy(boss.root.position);
      if(!spawnFrustum.intersectsSphere(distanceCheck)) break;
    }
    boss.root.rotation.y=cameraYaw+Math.PI;
  }
  for (let i = 0, n = Math.min(queued, 3); i < n; i++) if (spawn()) queued--;
  if (!staged) {
    health = Math.min(100, health + 12);
    notify(boss ? "The Hollow Chimera" : "Wave " + romans(wave));
  }
  hud();
}
type LeapKind = "back" | "forward";
let flight:
  | {
      kind: LeapKind;
      elapsed: number;
      duration: number;
      plantTime: number;
      approachRatio: number;
      foot: number;
      contact: T.Vector3;
      height: number;
      vx: number;
      vz: number;
    }
  | undefined;
let slamUntil = -Infinity;
let forwardLanding = -Infinity,
  backLanding = -Infinity,
  backLead = 0;
let nextLeap = 0,
  invincibleUntil = 0,
  slamImpact = false,
  rebound = false;
// A grounded slab has to clear the dirt before a dodge or movement cancel.
function recoveryExitPhase() {
  return gait.special ? cutEnd + (1 - cutEnd) * 0.70 : cutEnd;
}
function leap() {
  if (
    mode !== "playing" ||
    flight ||
    clock < nextLeap ||
    (swing >= 0 && swing < recoveryExitPhase())
  )
    return;
  if (swing >= 0) {
    swing = -1;
    side *= -1;
  }
  const speed = velocity.length(),
    forward = speed >= sprintSpeed * 0.34;
  const height = forward
    ? 0.83 + 0.65 * Math.min(1, speed / sprintSpeed)
    : 0.94;
  // Ballistic flight with the same strong downward acceleration for both jumps.
  const duration = 2 * Math.sqrt((2 * height) / 38);
  const distance = forward ? 1.04 * speed : 3.2;
  const dir = forward
    ? velocity.clone().normalize()
    : new T.Vector2(
        Math.sin(hero.root.rotation.y),
        Math.cos(hero.root.rotation.y),
      );
  // Run through the last contact. Split the existing range between the board
  // stride and the airborne arc so takeoff speed scales with the approach.
  const plantTime = forward ? 0.14 : 0.1;
  const entrySpeed = forward ? speed : 1.0;
  // The last 60% of ground contact ramps from entry speed to 120% of
  // average flight speed. Integrate that push when budgeting leap distance.
  const airSpeed =
    (distance - 0.7 * entrySpeed * plantTime) / (duration + 0.36 * plantTime);
  const boots = ["foot-left", "foot-right"].map((name) =>
    hero.root.getObjectByName(name)!.getWorldPosition(new T.Vector3()),
  );
  const foot =
    (boots[1].x - boots[0].x) * dir.x + (boots[1].z - boots[0].z) * dir.y > 0
      ? 1
      : 0;
  if (!forward) backLead = 1 - foot; // Direction of travel is behind the fighter.
  const contact = boots[foot];
  const ahead = (contact.x - player.x) * dir.x + (contact.z - player.z) * dir.y;
  const placement = speed * plantTime * 0.44 - ahead;
  contact.x += dir.x * placement;
  contact.z += dir.y * placement;
  flight = {
    kind: forward ? "forward" : "back",
    elapsed: 0,
    plantTime,
    approachRatio: entrySpeed / airSpeed,
    foot,
    contact,
    duration,
    height,
    vx: dir.x * airSpeed,
    vz: dir.y * airSpeed,
  };
  slamUntil = -Infinity;
  forwardLanding = -Infinity;
  backLanding = -Infinity;
  gait.evadePose = undefined;
  gait.special = undefined;
  rebound = false;
  unwinding = false;
  leavingFollowThrough = false;
  turnPlant = undefined;
  invincibleUntil = clock + flight.plantTime + duration * 0.83;
  nextLeap = clock + flight.plantTime + duration + 0.18;
}
function leapStrike(): RunPose["special"] {
  if (flight) return flight.kind === "back" ? "backSlam" : "slam";
  if (clock <= slamUntil) return "slam";
}
function setStrikeHeading(heading: number) {
  const arc = armArc(gait.special);
  const offset = arc
    ? T.MathUtils.clamp(delta(spinStart, heading), -arc.aim, arc.aim)
    : 0;
  gait.armAim = -offset; // Local blade +X is negative world yaw.
  aimAngle = arc ? spinStart + offset : heading;
}
function withinArmReach(point: T.Vector3) {
  const arc = armArc(gait.special);
  if (!arc) return true;
  return (
    Math.abs(delta(spinStart, angle(point.x - player.x, point.z - player.z))) <=
    arc.reach
  );
}
function strike(x: number, z: number) {
  if (mode !== "playing" || swing >= 0) return false;
  spinStart = hero.root.rotation.y;
  gait.special = leapStrike();
  slamUntil = -Infinity;
  const directional = Math.hypot(x, z) >= 0.2;
  let heading = hero.root.rotation.y;
  if (directional) {
    heading = stickHeading(x, z);
  } else {
    let best = 3.6;
    const head = boss?.activeHeadPosition(new T.Vector3());
    if(head && player.distanceTo(head)<best && withinArmReach(head))
      heading=angle(head.x-player.x,head.z-player.z);
    for (const e of enemies) {
      const p = e.fig.root.position,
        distance = p.distanceTo(player);
      if (distance < best && withinArmReach(p)) {
        best = distance;
        heading = angle(p.x - player.x, p.z - player.z);
      }
    }
  }
  setStrikeHeading(heading);
  spinTravel = 0;
  entryVelocity.copy(velocity);
  attackTime = 0;
  updateAttackTiming();
  rebound = gait.special === "slam" && !flight;
  slamImpact = false;
  if (gait.special) {
    const backSlam = gait.special === "backSlam";
    const remainingFlight = flight ? flight.plantTime + flight.duration - flight.elapsed : 0;
    attack = {
      carry: 1,
      brace: 0,
      damage: 5,
      windup: backSlam ? Math.max(.28, remainingFlight - .12) : Math.max(.22, remainingFlight - .15),
      cut: backSlam ? .16 : .22,
      follow: 0.50,
    };
    gait.carry = attack.carry;
    gait.brace = 0;
  }
  swing = 0;
  struck.clear();
  bossHeadHit=bossBodyHit=false;
  groundDirt.beginCut();
  return true;
}
function updateAttackTiming() {
  const speed = entryVelocity.length();
  const alignment = speed
    ? (-Math.sin(aimAngle) * entryVelocity.x -
        Math.cos(aimAngle) * entryVelocity.y) /
      speed
    : 0;
  const next = swingTiming(Math.min(1, speed / sprintSpeed), alignment);
  // Refining aim preserves the amount of windup already animated.
  attackTime *= next.windup / attack.windup;
  attack = next;
  gait.carry = attack.carry;
  gait.brace = attack.brace;
}
function launch() {
  if (replaceDialog.open) return;
  if (mode === "dead" || (mode === "ready" && devFixtures && fixtureSelect.value !== (fixture?.id ?? ""))) {
    selectFixture();
    reset();
  }
  if (mode === "ready" || mode === "dead" || mode === "paused" || mode === "menu") ui("playing");
}
function toggle() {
  if (replaceDialog.open) return;
  if (mode === "playing") ui("paused");
  else if (mode === "paused") launch();
}
function refineAim(x: number, z: number) {
  if (!unwinding && swing >= 0 && swing < spinLock)
    setStrikeHeading(stickHeading(x, z));
}
function cancelStrike() {
  if (swing >= 0 && swing < cutStart) unwinding = true;
}
const bladeLabel = el("blade-label");
const controls = new Controls(
  () => mode === "playing",
  toggle,
  launch,
  strike,
  refineAim,
  cancelStrike,
  leap,
);
action.onclick = launch;
el("main-menu").onclick = () => {
  if (mode === "paused") ui("menu");
  else if (mode === "dead") {
    reset();
    ui("ready");
  }
};
el("new-run").onclick = () => {
  if (mode !== "paused" && mode !== "menu") return;
  const scenario = devFixtures ? fixtures.find(f => f.id === fixtureSelect.value) : fixture;
  el("replace-message").textContent = "Starting " + (scenario ? "the " + scenario.label + " fixture" : "a new game") +
    " will overwrite your current run on wave " + romans(wave) + ".";
  replaceDialog.returnValue = "cancel";
  replaceDialog.showModal();
};
replaceDialog.onkeydown = e => e.stopPropagation();
replaceDialog.onclose = () => {
  if (replaceDialog.returnValue !== "replace" || (mode !== "menu" && mode !== "paused")) return;
  selectFixture();
  reset();
  ui("playing");
};
pause.onclick = toggle;
let lookPointer = -1,
  lookX = 0;
canvas.onpointerdown = (e) => {
  if (mode === "playing" && lookPointer === -1) {
    lookPointer = e.pointerId;
    lookX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  }
};
canvas.onpointermove = (e) => {
  if (mode === "playing" && e.pointerId === lookPointer) {
    cameraYaw -= (e.clientX - lookX) * 0.008;
    lookX = e.clientX;
  }
};
canvas.onlostpointercapture = () => {
  lookPointer = -1;
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mode === "playing") ui("paused");
});
window.addEventListener("blur", () => {
  if (mode === "playing") ui("paused");
});

const wind = new AirWake([0.56, 0.81, 0.98]);
const sprintWind = new AirWake([-0.21, 1.21], sprintSpeed);
const shoulders = ["arm-left", "arm-right"].map((name) =>
  hero.root.getObjectByName(name)!,
);
function damageEnemy(e: Enemy, dx: number, dz: number, d: number, blow: Blow) {
  e.hp -= attack.damage;
  fighterBlood.hit(blow, e.hp <= 0);
  freeze = 0.045;
  shake = 0.095 + 0.06 * attack.carry;
  if (e.hp <= 0) {
    deaths.push(new DeathFX(e.fig, scene, blow, e.velocity));
    enemies.splice(enemies.indexOf(e), 1);
    kills++;
    hud();
    if (deaths.length > 14) deaths.shift()!.dispose();
  } else {
    hitSprays.push(new BloodSpill(scene, blow, false));
    if (hitSprays.length > 8) hitSprays.shift()!.dispose();
    const mass = bestiary[e.fig.form].mass;
    const force =
      0.87 +
      0.48 * attack.carry +
      0.23 * T.MathUtils.clamp(blow.speed / 30, 0, 1);
    const response = force / Math.pow(mass, 0.78);
    const direction = new T.Vector2(blow.travel.x, blow.travel.z);
    // A descending blow primarily buckles the knees; its small horizontal
    // component pushes away from the attacker rather than following noise.
    const lateral = Math.min(1, direction.length());
    const outward = new T.Vector2(dx, dz);
    if (d < 0.001)
      outward.set(
        -Math.sin(hero.root.rotation.y),
        -Math.cos(hero.root.rotation.y),
      );
    direction
      .multiplyScalar(lateral)
      .addScaledVector(outward.normalize(), 0.28 + 0.72 * (1 - lateral))
      .normalize();
    const yaw = e.fig.root.rotation.y,
      c = Math.cos(yaw),
      s = Math.sin(yaw);
    e.fig.recoil = {
      x: direction.x * c - direction.y * s,
      z: direction.x * s + direction.y * c,
      strength: Math.min(1.6, response),
      phase: 0,
      drop: Math.max(0, -blow.travel.y),
      air: Math.max(
        0,
        e.fig.bones[0].node.position.y - bestiary[e.fig.form].hip,
      ),
    };
    e.stagger = {
      age: 0,
      duration: 0.12 + 0.4 * response,
      distance: 0.74 * response * (0.45 + 0.55 * lateral),
      direction,
    };
    e.cycle = -1;
    e.pursuit = 0;
    e.timer = e.stagger.duration + 0.18;
  }
}
// World-space contact survives changes in heading while the runner pivots.
let turnPlant:
  | {
      elapsed: number;
      duration: number;
      entrySpeed: number;
      entryHeading: number;
      exitSpeed: number;
      sign: number;
      foot: number;
      anchor: T.Vector3;
    }
  | undefined;
const skidAngle = T.MathUtils.degToRad(70);
function turnLimit(dt: number, speed: number, freeLimit: number) {
  if (!unwinding && swing >= 0 && swing < cutEnd) {
    turnPlant = undefined;
    return freeLimit;
  }
  if (!turnPlant && speed > sprintSpeed * 0.64 && motion.lengthSq() > 0.12) {
    const change = delta(
      angle(velocity.x, velocity.y),
      angle(motion.x, motion.y),
    );
    const magnitude = Math.abs(change);
    if (magnitude >= skidAngle) {
      const severity = T.MathUtils.clamp(
        (magnitude - skidAngle) / (Math.PI - skidAngle),
        0,
        1,
      );
      const sign = Math.sign(change);
      const forward = velocity.clone().normalize();
      const outside = sign; // a left turn loads the right boot
      const anchor = player.clone();
      anchor.x += forward.x * 0.34 - forward.y * outside * 0.18;
      anchor.z += forward.y * 0.34 + forward.x * outside * 0.18;
      turnPlant = {
        elapsed: 0,
        duration: 0.72 + 0.54 * severity,
        entrySpeed: speed,
        entryHeading: angle(velocity.x, velocity.y),
        exitSpeed: speed * (0.4 - 0.375 * severity),
        sign,
        foot: outside < 0 ? 0 : 1,
        anchor,
      };
    }
  }
  if (!turnPlant) return freeLimit;
  // Follow a rolling thumb through the first quarter-second of the plant.
  // Keep the loaded boot and incoming bearing as the turn deepens.
  if (turnPlant.elapsed < 0.25 && motion.lengthSq() > 0.12) {
    const angleChange = Math.abs(
      delta(turnPlant.entryHeading, angle(motion.x, motion.y)),
    );
    if (angleChange > skidAngle) {
      const severity = T.MathUtils.clamp(
        (angleChange - skidAngle) / (Math.PI - skidAngle),
        0,
        1,
      );
      turnPlant.duration = Math.max(turnPlant.duration, 0.72 + 0.54 * severity);
      turnPlant.exitSpeed = Math.min(
        turnPlant.exitSpeed,
        turnPlant.entrySpeed * (0.4 - 0.375 * severity),
      );
    }
  }
  const t = turnPlant.elapsed / turnPlant.duration;
  const cap = T.MathUtils.lerp(
    turnPlant.entrySpeed,
    turnPlant.exitSpeed,
    T.MathUtils.smoothstep(t, 0, 0.78),
  );
  turnPlant.elapsed += dt;
  if (t >= 1) turnPlant = undefined;
  return Math.min(cap, freeLimit);
}
const bladeStart = new T.Triangle(),
  bladeFinish = new T.Triangle();
// Give the edge a few contact samples to enter the body before choosing the
// lethal section. The first contact on a broad sweep is often an outer arm.
const wounds = new Map<Enemy, { blow: Blow; score: number; age: number }>();
function finishWounds(dt: number, endOfCut: boolean) {
  for (const [e, wound] of wounds) {
    wound.age += dt;
    if (!endOfCut && wound.age < 0.085) continue;
    wounds.delete(e);
    struck.add(e);
    const dx = e.fig.root.position.x - player.x,
      dz = e.fig.root.position.z - player.z;
    damageEnemy(e, dx, dz, Math.hypot(dx, dz), wound.blow);
  }
}
function bladeContacts(dt: number) {
  if(boss && !bossHeadHit && player.distanceToSquared(boss.root.position)<49){
    const hit=boss.contact(bladeStart,bladeFinish);
    if(hit && (hit.head||!bossBodyHit) && withinArmReach(hit.point)){
      const blow=bladeBlow(bladeStart,bladeFinish,hit.point,dt);
      boss.markCut(hit.mesh,blow);
      const previous=boss.name;
      if(hit.head)bossHeadHit=true;else bossBodyHit=true;
      const severed=boss.wound(hit.head,attack.damage,blow);
      hitSprays.push(new BloodSpill(scene,blow,severed));
      if(hitSprays.length>8)hitSprays.shift()!.dispose();
      fighterBlood.hit(blow,severed);
      freeze=severed ? .065 : .027;
      shake=severed ? .18 : .08;
      if(severed)notify(boss.phase===3?"Chimera slain":previous+" head severed");
      if(severed && boss.phase===3)kills++;
      hud();
    }
  }
  for (const e of [...enemies]) {
    if (
      struck.has(e) ||
      e.fig.root.position.distanceToSquared(player) > 16 ||
      !withinArmReach(e.fig.root.position)
    )
      continue;
    e.fig.root.updateWorldMatrix(true, true);
    for (const bone of e.fig.bones) {
      const hit = bladeContact(
        bone.node.children[0] as T.Mesh,
        bladeStart,
        bladeFinish,
      );
      if (!hit || !withinArmReach(hit.point)) continue;
      const blow = bladeBlow(bladeStart, bladeFinish, hit.point, dt);
      if (gait.special) {
        // The overhead strike travels in the vertical plane of the fighter.
        // Keep that plane at the contact point even as the wrist settles.
        const yaw = hero.root.rotation.y - (gait.armAim ?? 0);
        blow.plane.setFromNormalAndCoplanarPoint(
          new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)),
          hit.point,
        );
      }
      const edgeAxis = new T.Vector3(1, 0, 0).applyQuaternion(
        hero.bladeHeel.getWorldQuaternion(new T.Quaternion()),
      );
      blow.edgeSide = Math.sign(blow.travel.dot(edgeAxis));
      if (e.hp > attack.damage) {
        const dx = e.fig.root.position.x - player.x,
          dz = e.fig.root.position.z - player.z;
        e.fig.wounds.slash(
          bone.node.children[0] as T.Mesh,
          blow,
          bladeStart,
          bladeFinish,
          attack.damage,
        );
        struck.add(e);
        damageEnemy(e, dx, dz, Math.hypot(dx, dz), blow);
        break;
      }
      const score =
        hit.depth *
        (bone.node.name === "spine" || bone.node.name === "hip" ? 1.6 : 1);
      const prior = wounds.get(e);
      if (!prior || score > prior.score) {
        if (prior) blow.sweep = prior.blow.sweep;
        wounds.set(e, { blow, score, age: prior?.age ?? 0 });
      }
    }
    wounds.get(e)?.blow.sweep.push(bladeStart.clone(), bladeFinish.clone());
  }
}
let stagger:
  | {
      direction: T.Vector2;
      strength: number;
      duration: number;
      age: number;
      foot: number;
      support: T.Vector3;
    }
  | undefined;

function receiveImpact(source:T.Vector3, yaw:number, strength:number) {
  const direction = new T.Vector2(player.x - source.x, player.z - source.z);
  if (direction.lengthSq() < 0.0001)
    direction.set(-Math.sin(yaw), -Math.cos(yaw));
  direction.normalize();
  const localX =
    direction.x * Math.cos(hero.root.rotation.y) -
    direction.y * Math.sin(hero.root.rotation.y);
  const foot =
    Math.abs(localX) > 0.25
      ? Number(localX > 0)
      : Number(Math.sin(gait.phase) > 0);
  const support = hero.root
    .getObjectByName(foot === 1 ? "foot-left" : "foot-right")!
    .getWorldPosition(new T.Vector3());
  stagger = {
    direction,
    strength,
    duration: 0.34 + 0.14 * strength,
    age: 0,
    foot,
    support,
  };
  velocity.multiplyScalar(1 - 0.45 * strength);
  turnPlant = undefined;
  hurt = 1;
}

function poseImpact() {
  if (!stagger) {
    gait.impact = undefined;
    return;
  }
  const { age, duration, strength, direction, foot, support } = stagger;
  const t = age / duration,
    yaw = hero.root.rotation.y,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const dx = support.x - player.x,
    dz = support.z - player.z;
  gait.impact = {
    x: direction.x * c - direction.y * s,
    z: direction.x * s + direction.y * c,
    recoil:
      strength *
      (0.27 + 0.73 * T.MathUtils.smoothstep(t, 0, 0.16)) *
      (1 - T.MathUtils.smoothstep(t, 0.18, 0.82)),
    catch:
      strength *
      T.MathUtils.smoothstep(t, 0.08, 0.55) *
      (1 - T.MathUtils.smoothstep(t, 0.6, 1)),
    lift:
      strength * Math.sin(Math.PI * T.MathUtils.clamp((t - 0.06) / 0.52, 0, 1)),
    foot,
    supportX: dx * c - dz * s,
    supportZ: dx * s + dz * c,
    grounded: !flight && player.y < 0.08,
  };
}

function updateHero(dt: number) {
  let cutting = false;
  if (swing >= 0 && swing < cutEnd) {
    hero.bladeHeel.getWorldPosition(bladeStart.a);
    hero.bladeTip.getWorldPosition(bladeStart.b);
  }
  const keys = controls.keys;
  motion.copy(controls.move);
  motion.x += Number(keys.has("KeyD")) - Number(keys.has("KeyA"));
  motion.y += Number(keys.has("KeyS")) - Number(keys.has("KeyW"));
  motion.clampLength(0, 1);
  const mx = motion.x,
    mz = motion.y;
  motion.set(
    mx * Math.cos(cameraYaw) + mz * Math.sin(cameraYaw),
    -mx * Math.sin(cameraYaw) + mz * Math.cos(cameraYaw),
  );
  if (!gait.special && !unwinding && swing >= 0 && swing < spinLock)
    updateAttackTiming();
  const freeToMove = swing < 0 || unwinding || swing >= cutEnd;
  const speedBefore = velocity.length();
  const limit = freeToMove
    ? sprintSpeed
    : 1.2 + (sprintSpeed - 1.7) * attack.carry;
  // An aligned charge carries the approach through the windup when the
  // thumb lifts. Active countersteering can still brake the approach.
  if (!freeToMove && motion.lengthSq() < 0.01 && speedBefore > 0.01)
    motion.copy(velocity).multiplyScalar((attack.carry * 0.82) / speedBefore);
  const airborne = flight;
  const recovery = stagger
    ? T.MathUtils.smoothstep(stagger.age / stagger.duration, 0.12, 0.88)
    : 1;
  const cap = flight
    ? limit
    : stagger
      ? limit * (0.36 + 0.64 * recovery)
      : turnLimit(dt, speedBefore, limit);
  const sliding = turnPlant && turnPlant.elapsed < turnPlant.duration * 0.78;
  let turn = 0;
  gait.air = 0;
  const backAge = clock - backLanding;
  gait.evadePose =
    backAge < 0.31
      ? {
          phase: 1,
          lead: backLead,
          weight: 1 - T.MathUtils.smootherstep(backAge, 0.055, 0.31),
          settle: Math.sin(Math.PI * Math.min(1, backAge / 0.24)),
        }
      : undefined;
  const sinceLanding = clock - forwardLanding;
  gait.launchPose =
    sinceLanding < 0.36
      ? {
          weight: 0,
          crouch: 0.55 * Math.sin(Math.PI * Math.min(sinceLanding / 0.18, 1)),
          overhead: 1 - T.MathUtils.smootherstep(sinceLanding, 0.09, 0.36),
        }
      : undefined;
  if (flight) {
    const previous = flight.elapsed;
    flight.elapsed = Math.min(
      flight.plantTime + flight.duration,
      previous + dt,
    );
    const airtime = Math.max(0, flight.elapsed - flight.plantTime);
    const t = Math.min(1, airtime / flight.duration);
    const arc = 4 * t * (1 - t);
    const prevT = T.MathUtils.clamp(
      (previous - flight.plantTime) / flight.duration,
      0,
      1,
    );
    const plant = Math.min(1, flight.elapsed / flight.plantTime);
    const prevPlant = Math.min(1, previous / flight.plantTime);
    // Difference of integrated speeds, so a long frame crossing liftoff
    // samples exactly the same trajectory as several short frames.
    const approach = flight.approachRatio;
    const groundTravel = (u: number) =>
      approach * u + ((1.2 - approach) * Math.max(0, u - 0.4) ** 2) / 1.2;
    const groundStep =
      flight.plantTime * (groundTravel(plant) - groundTravel(prevPlant));
    const airStep = flight.duration * (t - prevT) * (1.2 - 0.2 * (t + prevT));
    const residual =
      flight.kind === "forward"
        ? Math.max(0, dt - (flight.elapsed - previous))
        : 0;
    velocity
      .set(flight.vx, flight.vz)
      .multiplyScalar(
        dt > 0 ? (groundStep + airStep + 0.8 * residual) / dt : 0,
      );
    if (previous < flight.plantTime && flight.elapsed >= flight.plantTime)
      groundDirt.pushOff(
        flight.kind === "back" ? backLead : flight.foot,
        flight.vx,
        flight.vz,
      );
    player.y = flight.height * arc;
    gait.air = (flight.kind === "forward" ? 1 : -1) * arc;
    if (flight.kind === "forward") {
      gait.launchPose = {
        weight:
          T.MathUtils.smoothstep(plant, 0, 0.24) *
          (1 - T.MathUtils.smoothstep(t, 0.72, 1)),
        pushFoot: flight.foot,
        contactWeight: 1 - T.MathUtils.smoothstep(t, 0, 0.14),
        contactX: 0,
        contactZ: 0,
        drive:
          T.MathUtils.smoothstep(plant, 0, 1) *
          (1 - T.MathUtils.smoothstep(t, 0.52, 1)),
        crouch:
          0.7 *
          T.MathUtils.smootherstep(plant, 0, 0.43) *
          (1 - T.MathUtils.smootherstep(plant, 0.5, 1)),
        overhead: T.MathUtils.smootherstep(t, 0, 0.28),
      };
    }
    if (flight.kind === "back") {
      gait.launchPose = {
        weight:
          T.MathUtils.smoothstep(plant, 0, 0.35) *
          (1 - T.MathUtils.smoothstep(t, 0, 0.15)),
        overhead: 0,
        crouch:
          0.75 *
          T.MathUtils.smootherstep(plant, 0, 0.46) *
          (1 - T.MathUtils.smootherstep(plant, 0.52, 1)),
      };
      gait.evadePose = {
        phase: t,
        weight: T.MathUtils.smoothstep(t, 0, 0.14),
        settle: 0,
        lead: backLead,
      };
    }
    if (flight.elapsed >= flight.plantTime + flight.duration) {
      if (flight.kind === "back") backLanding = clock;
      if (flight.kind === "forward") forwardLanding = clock;
      if (flight.kind === "forward" && !gait.special) slamUntil = clock + 0.38;
      flight = undefined;
    }
  } else if (sliding) {
    // Boots skid under the runner before they regain lateral grip. Retain
    // the incoming velocity, spending it on friction even on a reversal.
    const grip = 1 - Math.exp(-dt * 0.34);
    velocity
      .multiplyScalar(1 - grip)
      .addScaledVector(motion, grip * Math.min(speedBefore, cap))
      .clampLength(0, cap);
  } else turn = steer(velocity, motion, cap, dt, !!turnPlant);
  const oldX = player.x,
    oldZ = player.z;
  move(hero, velocity.x * dt, velocity.y * dt);
  if (dt > 0) velocity.set((player.x - oldX) / dt, (player.z - oldZ) / dt);
  if (stagger) {
    // Integrate a short external impulse independently of stick velocity so
    // steering cannot erase the knockback or turn the player to face away.
    const end = Math.min(stagger.duration, stagger.age + dt);
    const travel =
      0.88 *
      stagger.strength *
      (Math.exp(-8 * stagger.age) - Math.exp(-8 * end));
    move(hero, stagger.direction.x * travel, stagger.direction.y * travel);
    stagger.age = end;
    if (end >= stagger.duration) stagger = undefined;
  }
  if (airborne && !flight)
    velocity.multiplyScalar(airborne.kind === "back" ? 0 : 0.94);
  const speed = velocity.length();
  stride = Math.min(1, speed / sprintSpeed);
  const response = 1 - Math.exp(-dt * 9);
  const acceleration =
    dt > 0 ? T.MathUtils.clamp((speed - speedBefore) / (dt * 7), -1, 1) : 0;
  gait.lean += (stride * 0.42 + acceleration * 0.16 - gait.lean) * response;
  gait.plant = undefined;
  gait.skid = 0;
  let bankTarget = turn * 0.53;
  if (turnPlant) {
    const t = turnPlant.elapsed / turnPlant.duration;
    const weight =
      T.MathUtils.smoothstep(t, 0, 0.16) *
      (1 - T.MathUtils.smoothstep(t, 0.63, 1));
    const slip = 1 - T.MathUtils.smoothstep(t, 0.72, 0.96);
    turnPlant.anchor.x += (player.x - oldX) * slip;
    turnPlant.anchor.z += (player.z - oldZ) * slip;
    gait.skid = weight * slip;
    bankTarget = turnPlant.sign * 0.76 * weight;
    gait.plant = { foot: turnPlant.foot, weight, x: 0, z: 0 };
  }
  gait.bank += (bankTarget - gait.bank) * (1 - Math.exp(-dt * 16));
  gait.phase =
    (gait.phase +
      (stride > 0
        ? dt * stepFrequency(stride) * (1 - 0.88 * (gait.skid ?? 0))
        : 0)) %
    (Math.PI * 2);
  if (freeToMove && !armArc(gait.special) && stride > 0.04 && !flight) {
    const travel = angle(velocity.x, velocity.y);
    const lead =
      sliding && motion.lengthSq() > 0.01
        ? T.MathUtils.clamp(
            delta(travel, angle(motion.x, motion.y)),
            -1.35,
            1.35,
          )
        : 0;
    face(hero, travel + lead, dt * (sliding ? 3.8 : 14));
  }
  if (unwinding) {
    swing = Math.max(0, swing - (dt * cutStart) / 0.14);
    if (swing === 0) {
      swing = -1;
      unwinding = false;
    }
  } else if (
    swing >= recoveryExitPhase() &&
    (leavingFollowThrough || motion.lengthSq() > 0.06)
  ) {
    leavingFollowThrough = true;
    // Blend back into the opposite guard while resuming locomotion.
    swing = Math.min(1, swing + (dt * (1 - cutEnd)) / (gait.special ? .30 : .13));
    attackTime += dt;
    if (swing >= 1) {
      swing = -1;
      leavingFollowThrough = false;
      side *= -1;
    }
  } else if (swing >= 0) {
    const previous = swing;
    attackTime += dt;
    swing = Math.max(previous, swingPhase(attackTime, attack));
    if (!gait.special && previous < spinLock && swing >= spinLock) {
      const turn = delta(spinStart, aimAngle);
      if (Math.abs(turn) > Math.PI / 3) {
        // Rotate with the loaded edge. If the target is on the trailing side,
        // carry the blade around the back before it crosses the target.
        spinTravel = turn * side < 0 ? turn + side * 2 * Math.PI : turn;
        if (Math.abs(spinTravel) < Math.PI * 0.75)
          spinTravel += side * Math.PI * 2;
        // Give a full revolution time to read. Preserve the current pose
        // when extending its windup so a running entry cannot skip frames.
        const windup = Math.max(attack.windup, Math.abs(spinTravel) * 0.135);
        attackTime *= windup / attack.windup;
        attack.windup = windup;
      }
    }
    if (spinTravel && previous < cutEnd) {
      const begin = (attack.windup * spinLock) / cutStart;
      const end = attack.windup + attack.cut;
      const progress = T.MathUtils.smootherstep(attackTime, begin, end);
      const center = T.MathUtils.smootherstep(
        attack.windup + 0.5 * attack.cut,
        begin,
        end,
      );
      hero.root.rotation.y = spinStart + (spinTravel * progress) / center;
    } else if (
      !armArc(gait.special) &&
      (swing >= spinLock || gait.special) &&
      (!freeToMove || spinTravel)
    ) {
      face(hero, aimAngle, dt * 14);
    }
    const stepDistance =
      (cutProgress(swing) - cutProgress(previous)) *
      (armArc(gait.special)
        ? 0
        : gait.special === "slam"
          ? flight
            ? 0
            : 0.32
          : 0.48 + 0.47 * attack.carry - 0.21 * attack.brace);
    move(
      hero,
      -Math.sin(aimAngle) * stepDistance,
      -Math.cos(aimAngle) * stepDistance,
    );
    cutting = swing >= cutStart && previous < cutEnd;
    if (swing >= 1) {
      swing = -1;
      side *= -1;
    }
  }
  hurt = Math.max(0, hurt - dt * 3);
  gait.travelAngle =
    stride > 0.01
      ? delta(hero.root.rotation.y, angle(velocity.x, velocity.y))
      : 0;
  if (turnPlant && gait.plant) {
    const dx = turnPlant.anchor.x - player.x,
      dz = turnPlant.anchor.z - player.z;
    const yaw = hero.root.rotation.y;
    gait.plant.x = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    gait.plant.z = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  }
  gait.spin =
    spinTravel && swing > spinLock && swing < cutEnd
      ? Math.sign(spinTravel) *
        Math.sin((Math.PI * (swing - spinLock)) / (cutEnd - spinLock))
      : 0;
  if (rebound && !flight) {
    const t = T.MathUtils.clamp(swing / cutEnd, 0, 1);
    player.y = 0.52 * Math.sin(Math.PI * t);
    gait.air = player.y / 0.7;
  }
  if (swing < 0) {
    gait.special = undefined;
    rebound = false;
  }
  if (airborne && gait.launchPose?.contactWeight) {
    const dx = airborne.contact.x - player.x,
      dz = airborne.contact.z - player.z;
    const yaw = hero.root.rotation.y;
    gait.launchPose.contactX = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    gait.launchPose.contactZ = T.MathUtils.clamp(
      dx * Math.sin(yaw) + dz * Math.cos(yaw),
      -0.55,
      0.55,
    );
  }
  poseImpact();
  hero.animate(clock, stride, swing, side, hurt, gait);
  groundDirt.update(dt, velocity, motion, gait);
  if (airborne && !flight) groundDirt.land(airborne.vx, airborne.vz);
  if (cutting) {
    hero.bladeTip.getWorldPosition(bladeStart.c);
    bladeFinish.a.copy(bladeStart.a);
    bladeFinish.b.copy(bladeStart.c);
    hero.bladeHeel.getWorldPosition(bladeFinish.c);
    groundDirt.bladeSweep(
      bladeStart.a,
      bladeStart.b,
      bladeFinish.c,
      bladeFinish.b,
      dt,
    );
    if (
      gait.special &&
      !slamImpact &&
      bladeStart.c.y <= groundY + 0.04
    ) {
      const tip = bladeStart.c,
        heel = bladeFinish.c;
      const t = T.MathUtils.clamp(
        (heel.y - groundY) / Math.max(0.001, heel.y - tip.y),
        0,
        1,
      );
      groundDirt.slam(heel.clone().lerp(tip, t));
      shake = Math.max(shake, 0.23);
      slamImpact = true;
    }
    bladeContacts(dt);
  }
  if (wounds.size) finishWounds(dt, swing >= cutEnd || swing < 0);
  wind.update(dt, cutting, hero.bladeHeel, hero.bladeTip);
  const breeze = T.MathUtils.smoothstep(stride, 0.76, 1);
  sprintWind.update(
    dt,
    breeze > 0 && freeToMove,
    shoulders[0],
    shoulders[1],
    0.78 * breeze,
  );
}
function hurtHero(damage:number,source:T.Object3D,strength:number){
  if(clock<invincibleUntil)return;
  health=Math.max(0,health-damage);
  flash=.8;shake=.12;
  receiveImpact(source.position,source.rotation.y,strength);
  hud();
  if(health===0){
    poseImpact();hero.animate(clock,stride,swing,side,hurt,gait);
    deathScene=new DeathScene(hero,camera,cameraTarget,clock);
    ui("dying");el("notice").style.opacity="0";el("impact").style.opacity="0";
  }
}
function updateEnemies(dt: number) {
  if(boss){
    const damage=boss.update(dt,player);
    if(damage)hurtHero(damage,boss.root,1.15);
    return;
  }
  for (const e of [...enemies]) {
    const p = e.fig.root.position,
      dx = player.x - p.x,
      dz = player.z - p.z,
      d = Math.max(0.01, Math.hypot(dx, dz));
    if (d > 35) {
      e.fig.dispose();
      enemies.splice(enemies.indexOf(e), 1);
      queued++;
      continue;
    }
    const lastX = p.x,
      lastZ = p.z;
    let distance = 0;
    e.timer -= dt;
    if (e.stagger) {
      const hit = e.stagger,
        prev = hit.age / hit.duration;
      hit.age = Math.min(hit.duration, hit.age + dt);
      const phase = hit.age / hit.duration;
      const slide = hit.distance * ((1 - prev) ** 3 - (1 - phase) ** 3);
      move(e.fig, hit.direction.x * slide, hit.direction.y * slide);
      e.fig.recoil!.phase = phase;
      if (phase >= 1) {
        e.stagger = undefined;
        e.fig.recoil = undefined;
      }
    } else {
      if (e.cycle < 0) {
        const species = bestiary[e.fig.form];
        const range = species.lunge + species.size;
        const occupied =
          enemies.filter((other) => other !== e && other.cycle >= 0).length >=
          2;
        const close = d < range + 1.4;
        // The smaller hunters give an active sword cut room, then punish its recovery.
        const evading =
          (e.fig.form === 3 || e.fig.form === 4) &&
          swing >= 0 &&
          swing < cutEnd &&
          d < 3.15;
        if (close) face(e.fig, angle(dx, dz), dt * 8);
        if (
          d < range &&
          e.timer <= 0 &&
          !occupied &&
          !evading &&
          Math.abs(delta(e.fig.root.rotation.y, angle(dx, dz))) < 0.5
        ) {
          e.attackDistance = Math.min(
            species.lunge,
            Math.max(0.65, d - species.size * (e.fig.form === 4 ? 0.12 : 0.42)),
          );
          e.cycle = 0;
          e.attackSide *= -1;
          e.hit = false;
        } else {
          let vx = dx / d,
            vz = dz / d;
          if (close) {
            // Work around the player while a packmate has the opening. After
            // striking, back out far enough to make another running approach.
            const radial = evading
              ? -1
              : T.MathUtils.clamp((d - range * 0.78) * 0.95, -1, 1);
            const flank =
              e.attackSide *
              (e.fig.form === 0 ? 0.3 : e.fig.form === 4 ? 1 : 0.72);
            vx = (dx * radial - dz * flank) / d;
            vz = (dz * radial + dx * flank) / d;
          }
          for (const other of enemies) {
            if (other === e) continue;
            const q = other.fig.root.position,
              ax = p.x - q.x,
              az = p.z - q.z,
              gap = Math.max(0.025, Math.hypot(ax, az));
            const spacing = 0.65 * (species.size + other.fig.root.scale.x);
            if (gap < spacing) {
              vx += (ax / gap) * (spacing - gap) * 2;
              vz += (az / gap) * (spacing - gap) * 2;
            }
          }
          e.pursuit = T.MathUtils.damp(e.pursuit, e.pace, 4, dt);
          const step = (e.pursuit * dt) / Math.max(1, Math.hypot(vx, vz)),
            bx = p.x,
            bz = p.z;
          move(e.fig, vx * step, vz * step);
          if (Math.hypot(bx - p.x, bz - p.z) < step * 0.2)
            move(e.fig, -vz * step, vx * step);
          distance = Math.hypot(p.x - bx, p.z - bz);
          if (!close && distance > 0.0001)
            face(e.fig, angle(p.x - bx, p.z - bz), dt * 8);
        }
      } else {
        const last = e.cycle;
        const species = bestiary[e.fig.form];
        e.cycle += dt / species.attackTime;
        const beat = strikeBeat(e.fig.form, e.cycle),
          previous = strikeBeat(e.fig.form, last);
        if (beat.beat !== previous.beat) e.hit = false;
        // Commit the heading before launch so the last part of the tell is dodgeable.
        if (beat.phase < species.releaseAt * 0.7)
          face(e.fig, angle(dx, dz), dt * (beat.beat ? 4 : 7));
        const surge =
          e.attackDistance *
          (attackTravel(e.fig.form, e.cycle) - attackTravel(e.fig.form, last));
        const yaw = e.fig.root.rotation.y;
        move(e.fig, -Math.sin(yaw) * surge, -Math.cos(yaw) * surge);
        if (
          beat.phase >= species.contactAt &&
          (beat.beat !== previous.beat ||
            previous.phase <= species.recoverAt) &&
          !e.hit
        ) {
          // The jaw continues across the front of the braced shoulder as the
          // bite closes. Keep its contact sector on the same side as the pose.
          const biteSweep =
            e.fig.form === 1
              ? -e.attackSide *
                T.MathUtils.lerp(
                  0.36,
                  0.94,
                  T.MathUtils.smoothstep(
                    beat.phase,
                    species.contactAt,
                    species.recoverAt,
                  ),
                )
              : 0;
          if (
            Math.hypot(player.x - p.x, player.z - p.z) <
              0.55 + 1.22 * species.size &&
            Math.abs(
              delta(
                e.fig.root.rotation.y + biteSweep,
                angle(player.x - p.x, player.z - p.z),
              ),
            ) < 1.05
          ) {
            e.hit = true;
            if (clock >= invincibleUntil) {
              hurtHero(e.damage,e.fig.root,[1,.84,.92,.83,.62][e.fig.form]);
              if(mode==="dying")return;
            }
          }
        }
        if (e.cycle >= 1) {
          e.cycle = -1;
          e.timer = 1.05 + Math.random() * 0.95;
        }
      }
    }
    if (dt > 0) e.velocity.set((p.x - lastX) / dt, 0, (p.z - lastZ) / dt);
    if (!distance) e.pursuit = T.MathUtils.damp(e.pursuit, 0, 12, dt);
    const yaw = e.fig.root.rotation.y;
    if (e.cycle >= 0) distance = Math.hypot(p.x - lastX, p.z - lastZ);
    const localX =
      distance > 0
        ? ((p.x - lastX) * Math.cos(yaw) - (p.z - lastZ) * Math.sin(yaw)) /
          distance
        : 0;
    const forward =
      distance > 0
        ? (-(p.x - lastX) * Math.sin(yaw) - (p.z - lastZ) * Math.cos(yaw)) /
          distance
        : 1;
    e.fig.advanceBeastFeet(distance, dt, localX, forward);
    e.fig.animate(clock + e.phase, 0, e.cycle, e.attackSide, 0);
  }
}
function advanceWave(dt: number) {
  if (queued > 0) {
    spawnDelay -= dt;
    if (spawnDelay <= 0 && enemies.length < Math.min(9, wave + 3)) {
      if (spawn()) queued--;
      spawnDelay = 0.8;
    }
    return;
  }
  if (enemies.length || (boss && boss.phase<3)) return;
  if (intermission === 0 && !boss) notify("Wave cleared");
  intermission += dt;
  if (intermission > 2.8) nextWave();
}
function reset() {
  for (const { fig } of enemies) {
    scene.remove(fig.root);
    fig.dispose();
  }
  enemies.length = 0;
  for (const d of deaths) d.dispose();
  deaths.length = 0;
  struck.clear();
  bossHeadHit = bossBodyHit = false;
  camera.zoom = Math.max(1, camera.aspect);
  camera.updateProjectionMatrix();
  deathScene?.dispose();
  deathScene = undefined;
  for (const spray of hitSprays) spray.dispose();
  hitSprays.length = 0;
  fighterBlood.reset();
  groundDirt.reset();
  wounds.clear();
  flight = undefined;
  slamUntil = -Infinity;
  gait.special = undefined;
  gait.air = 0;
  gait.launchPose = undefined;
  forwardLanding = -Infinity;
  backLanding = -Infinity;
  gait.evadePose = undefined;
  nextLeap = 0;
  invincibleUntil = 0;
  slamImpact = false;
  rebound = false;
  health = 100;
  kills = 0;
  wave = (fixture?.wave ?? 1) - 1;
  spawnBag.length = 0;
  swing = -1;
  side = 1;
  spinTravel = 0;
  gait.spin = 0;
  unwinding = false;
  leavingFollowThrough = false;
  flash = 0;
  shake = 0;
  freeze = 0;
  hurt = 0;
  stagger = undefined;
  gait.impact = undefined;
  stride = 0;
  noticeTime = 0;
  cameraYaw = 0;
  velocity.set(0, 0);
  turnPlant = undefined;
  gait.plant = undefined;
  Object.assign(gait, {
    phase: 0,
    lean: 0,
    bank: 0,
    travelAngle: 0,
    carry: 0,
    brace: 0,
  });
  player.set(0, 0, 3);
  hero.root.rotation.y = 0;
  hero.animate(0, 0, -1, 1, 0);
  wind.reset();
  sprintWind.reset();
  gait.skid = 0;
  el("notice").style.opacity = "0";
  el("impact").style.opacity = "0";
  camera.position.set(player.x, cameraHeight, player.z + cameraBack);
  cameraTarget.set(player.x, 0.5, player.z - lookAhead);
  camera.lookAt(cameraTarget);
  nextWave(true);
}
let renderScale = 1;
let redraw = true;
function resize() {
  redraw = true;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  renderer.setPixelRatio(
    renderScale * Math.min(devicePixelRatio, 1.4, Math.sqrt(1100000 / (w * h))),
  );
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Use the long edge as the portrait reference so rotating the phone
  // crops the view vertically without shrinking the fighters.
  camera.zoom = Math.max(1, camera.aspect);
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();
reset();
ui("ready");
const desired = new T.Vector3();
let last = performance.now();
let sampleSeconds = 0,
  sampleFrames = 0;
renderer.setAnimationLoop((now: number) => {
  const elapsed = Math.max(0, (now - last) / 1000);
  const dt = Math.min(0.2, elapsed);
  last = now;
  if (mode === "paused" || mode === "menu") {
    if (!redraw) return;
  } else if (elapsed < 2) {
    sampleSeconds += elapsed;
    sampleFrames++;
    if (sampleSeconds >= 2) {
      const average = sampleSeconds / sampleFrames;
      const next =
        average > 0.032
          ? Math.max(0.58, renderScale - 0.1)
          : average < 0.019
            ? Math.min(1, renderScale + 0.05)
            : renderScale;
      if (next !== renderScale) {
        renderScale = next;
        resize();
      }
      sampleSeconds = 0;
      sampleFrames = 0;
    }
  }
  redraw = false;
  if (mode === "playing" || mode === "ready") {
    phase += dt;
    updateGround(player.x, player.z);
    let waveDt = 0;
    if (mode === "playing") {
      // Substep long frames so a phone under load still processes the sword's
      // hit window, enemy windups and collision checks at their intended pace.
      const ticks = Math.max(1, Math.ceil(dt * 45));
      const realStep = dt / ticks;
      for (let tick = 0; tick < ticks && mode === "playing"; tick++) {
        const step = freeze > 0 ? realStep * 0.12 : realStep;
        freeze = Math.max(0, freeze - realStep);
        clock += step;
        updateHero(step);
        updateEnemies(step);
        waveDt += step;
        for (let i = hitSprays.length - 1; i >= 0; i--) {
          if (!hitSprays[i].update(step)) {
            hitSprays[i].dispose();
            hitSprays.splice(i, 1);
          }
        }
        for (let i = deaths.length - 1; i >= 0; i--) {
          if (!deaths[i].update(step)) {
            deaths[i].dispose();
            deaths.splice(i, 1);
          }
        }
      }
      flash = Math.max(0, flash - dt * 1.8);
      shake = Math.max(0, shake - dt * 0.55);
      el("impact").style.opacity = String(flash);
      if (noticeTime > 0 && (noticeTime -= dt) <= 0)
        el("notice").style.opacity = "0";
    } else {
      clock += dt;
      hero.animate(clock, 0, -1, 1, 0);
      for (const e of enemies) e.fig.animate(clock + e.phase, 0, -1, 1, 0);
    }
    const cos = Math.cos(cameraYaw),
      sin = Math.sin(cameraYaw);
    desired.set(
      player.x + cameraBack * sin,
      cameraHeight,
      player.z + cameraBack * cos,
    );
    camera.position.lerp(desired, 1 - Math.exp(-dt * 7));
    desired.set(
      player.x - lookAhead * sin + Math.sin(phase * 43) * shake,
      0.5 + Math.cos(phase * 56) * shake,
      player.z - lookAhead * cos,
    );
    cameraTarget.lerp(desired, 1 - Math.exp(-dt * 10));
    camera.lookAt(cameraTarget);
    if (mode === "playing") advanceWave(waveDt);
  }
  if (deathScene && (mode === "dying" || mode === "dead")) {
    if (deathScene.update(dt) && mode === "dying") ui("dead");
    el("death-title").hidden = !deathScene.showTitle;
    for (const { fig } of enemies)
      fig.root.visible = !deathScene.occludesFace(fig.root.position, 1.15 * fig.root.scale.x);
  }
  const moveLabels = {
    slam: "Slam",
    backSlam: "Slam",
  } as const;
  const special = swing < 0 ? leapStrike() : gait.special;
  const strikeLabel =
    swing >= cutEnd || unwinding
      ? "Recovering"
      : special
        ? moveLabels[special]
        : swing < 0
          ? "Strike"
          : "Swinging";
  if (bladeLabel.textContent !== strikeLabel)
    bladeLabel.textContent = strikeLabel;
  shadows.update(renderer, hero, enemies,boss);
  resolve.render(scene, camera, wind, sprintWind);
});
