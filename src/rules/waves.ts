import { Vector3 } from "three";
import { nextBoss } from "../bestiary";
import type { Checkpoint } from "../checkpoint";
import { forecast, type WeatherName } from "../forecast";
import { entranceSeconds } from "../fordTiming";
import { aliveAtOnce, bossStrength, isBossWave, packSize, waveHealTarget } from "../waves";
import { centipedeEntryDistance, centipedeFallen, centipedeLives, dismissCentipede, elderVictoryDelay, raiseCentipede } from "./centipede";
import { chimeraEntryDistance, chimeraLives, dismissChimera, raiseChimera } from "./chimera";
import { bringCyclops, cyclopsEntryDistance, cyclopsFalling, cyclopsLives, dismissCyclops, raiseCyclops } from "./cyclops";
import { fx } from "./effects";
import { spawnEnemy, spawnHorned, spawnPistolRanks } from "./enemies";
import { bossEntrance } from "./entrance";
import { type FixtureId, fixtureOf, type Foe, hornsYaw, isBoss } from "./fixtures";
import { everyFighter, healthOf, isStanding, liftOf, mateOf, maxHealth } from "./fighter";
import { beginReward, closeLift, sharingGifts, startRefill } from "./gifts";
import { dismissGrizzly, grizzlyEntryDistance, grizzlyLives, raiseGrizzly } from "./grizzly";
import { inputOf, viewOf } from "./input";
import { giveLuck } from "./luck";
import { arena, Away, type BossKind, BossStory, chimera, Downed, Dying, fighterAt, flying, grizzly, GrizzlyDying, Health,
  living, OwedGift, Position, Refill, Run, seatOf, SpawnBag, Study, Wave } from "./schema";
import { welcomeBack } from "./presence";
import { now, ticksPerSecond } from "./time";
import { destroy, type Entity } from "./ecs";
import { chimeraSize } from "../chimeraRig";

export interface RunCues {
  // A pack or a boss is on its way.
  wave(number: number): void;
  bossFell(kind: BossKind, at: Vector3): void;
  // A good moment to save the run.
  checkpoint(stage: Checkpoint["stage"]): void;
  lost(): void;
}

const entry = new Vector3();
export const fixture = () => fixtureOf(Study.fixture.of(arena) as FixtureId | undefined);
// The boss that was picked, if it was one.
const pickedBoss = () => {
  const foe = Study.foe.of(arena);
  return fixture().picks && isBoss(foe) ? foe : undefined;
};
const aliveLimit = () => fixture().picks ? Study.foeCount[arena] : aliveAtOnce(Wave.number[arena], !!(fixture().campaign || fixture().vista));

// Nobody is left to fight on.
export function runLost() {
  if (Run.stage.of(arena) !== "playing") return;
  Run.stage.set(arena, "falling");
  Run.lostAt[arena] = now;
  fx.lost();
}

const save = (stage: Checkpoint["stage"]) => { if (fixture().campaign && living.standing.count) fx.checkpoint(stage); };

// ---- The sky over it
function bringWeather() {
  const wave = Wave.number[arena], next = fixture().campaign ? forecast(Run.seed[arena], wave) : undefined;
  Wave.weather.set(arena, next?.kind);
  if (next) Wave.weatherFrom[arena] = Run.played[arena] + Math.round(next.after * ticksPerSecond);
}

// ---- A wave comes
const pickedBossWave = 5;
// Clear the field and begin this fight, in full health. Without a foe it is a mix.
export function pickFight(foe: Foe | undefined, count: number) {
  Study.foe.set(arena, foe);
  Study.foeCount[arena] = count;
  for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
  for (const f of living.standing.list()) { Refill.remove(f); Health.left[f] = maxHealth; }
  nextWave();
}
function summon(kind: BossKind, strength: ReturnType<typeof bossStrength>, walkIn?: number) {
  if (kind === "grizzly") {
    const yaw = bossEntrance(entry, 6.4, grizzlyEntryDistance);
    raiseGrizzly(entry, yaw, strength, walkIn);
  } else if (kind === "cyclops") {
    const yaw = bossEntrance(entry, 4.5, cyclopsEntryDistance);
    bringCyclops(entry, yaw - Math.PI, strength, entranceSeconds);
  } else if (kind === "centipede") {
    const yaw = bossEntrance(entry, 3.3, centipedeEntryDistance, false);
    // The centipede's face looks along local +Z, opposite the Chimera rig.
    raiseCentipede(entry, yaw - Math.PI, walkIn, strength);
  } else {
    const yaw = bossEntrance(entry, 4 * chimeraSize, chimeraEntryDistance);
    raiseChimera(entry, yaw, walkIn, strength);
  }
}
const dismissBosses = () => { dismissChimera(); dismissCentipede(); dismissCyclops(); dismissGrizzly(); };
// Somebody comes right away, whoever else was here. Without a boss it is the keeper.
export function call(boss: BossKind | undefined) {
  dismissBosses();
  for (const kind of [living.enemies, flying.shots, flying.drops]) for (const e of kind.list()) destroy(e);
  Wave.queued[arena] = Wave.size[arena] = Wave.intermission[arena] = 0;
  for (const f of everyFighter()) {
    closeLift(f);
    if (isStanding(f)) { Refill.remove(f); Health.left[f] = maxHealth; }
  }
  if (boss) { summon(boss, bossStrength(pickedBossWave, false), entranceSeconds); return; }
  for (const f of everyFighter()) if (isStanding(f)) {
    const { yaw } = viewOf(seatOf(f));
    beginReward(f, Position.at(f).clone().add(entry.set(-5 * Math.sin(yaw), 0, -5 * Math.cos(yaw))));
  }
}
// The keeper goes at once, and takes his gifts along.
export function dismissKeeper() { for (const f of everyFighter()) closeLift(f); }
// A boss comes as soon as in the ordinary game. The view doesn't lift before him.
export const bossNext = () => isBossWave(Wave.number[arena] + 1) && !fixture().vista;
const beforeBoss = 2.8;
export const quietFor = () => bossNext() ? Math.min(beforeBoss, Study.quiet[arena]) : Study.quiet[arena];

// What the sky over this wave does: its weather, how many seconds ago it began, and once
// the wave is won, how long ago that was. It stays until then, and clears in the quiet
// before the next one.
export interface WaveSky { kind: WeatherName; age: number; won?: { since: number; lasts: number } }
const leastClearing = 6;
export function waveSky(): WaveSky | undefined {
  const kind = Wave.weather.of(arena), since = Wave.intermission[arena];
  if (!kind || Run.stage.of(arena) !== "playing") return;
  return { kind, age: (Run.played[arena] - Wave.weatherFrom[arena]) / ticksPerSecond, won: since > 0 ? { since, lasts: Math.max(leastClearing, quietFor()) } : undefined };
}

export function nextWave(staged = false, lead = 0) {
  const scene = fixture();
  Wave.packLead[arena] = lead;
  dismissBosses();
  Wave.number[arena]++;
  if (scene.vista && isBossWave(Wave.number[arena])) Wave.number[arena]++;
  giveLuck(arena, Run.seed[arena], Wave.number[arena]);
  bringWeather();
  // The same small encounter again, at the same hour.
  if (scene.repeats) Wave.number[arena] = scene.wave;
  const picked = pickedBoss();
  if (scene.picks) Wave.number[arena] = picked ? pickedBossWave : scene.wave;
  Wave.queued[arena] = Wave.size[arena] = 0;
  Wave.intermission[arena] = 0;
  if (!staged) {
    welcomeBack();
    save("fight");
  }
  // It opens with the view, before anybody comes.
  if (Study.alone[arena] || scene.vista && staged) return;
  const first = Wave.number[arena] === scene.wave;
  if (scene.id === "wheellock") {
    Wave.size[arena] = 3;
    if (!staged) spawnPistolRanks();
    return;
  }
  if (scene.horns && !picked) {
    Wave.size[arena] = spawnHorned();
    return;
  }
  const drilling = first && scene.drill !== undefined;
  Wave.queued[arena] = drilling ? 1 : scene.picks ? Study.foeCount[arena] : packSize(Wave.number[arena]);
  Wave.spawnDelay[arena] = .4;
  const walkIn = scene.campaign ? entranceSeconds : undefined;
  if (isBossWave(Wave.number[arena])) {
    Wave.queued[arena] = 0;
    const strength = bossStrength(Wave.number[arena], !!scene.campaign);
    const next = picked ?? (first && (scene.id === "centipede" || scene.id === "grizzly") ? scene.id : nextBoss(BossStory.last.of(arena)));
    if (scene.horns) {
      // Near by, in front of the sun.
      const { x, z } = Position.at(living.fighters.first), away = next === "cyclops" ? 13 : 6, yaw = hornsYaw + Math.PI;
      entry.set(x - away * Math.sin(hornsYaw), 0, z - away * Math.cos(hornsYaw));
      if (next === "grizzly") raiseGrizzly(entry, yaw, strength);
      else if (next === "cyclops") raiseCyclops(entry, yaw - Math.PI, strength);
      else if (next === "centipede") raiseCentipede(entry, yaw - Math.PI, undefined, strength);
      else raiseChimera(entry, yaw, undefined, strength);
    } else if (scene.id === "cyclops" && first) {
      const yaw = bossEntrance(entry, 3.3, cyclopsEntryDistance);
      // He was here before anybody, crouched in the open.
      const lead = Position.at(living.fighters.first);
      entry.sub(lead).setY(0).setLength(cyclopsEntryDistance).add(lead);
      raiseCyclops(entry, yaw - Math.PI, strength);
    } else summon(next, strength, walkIn);
  }
  // New runs stage wave one for the HUD. Its pack arrives after the keeper leaves.
  Wave.size[arena] = Wave.queued[arena];
  if (!staged || !scene.campaign) spawnFirstPack();
  if (!staged && !Wave.packLead[arena]) fx.wave(Wave.number[arena]);
}
export function spawnFirstPack() {
  for (let i = 0, n = Math.min(Wave.queued[arena], 3, aliveLimit()); i < n; i++) if (spawnEnemy()) Wave.queued[arena]--;
}

// ---- A boss falls
// The last cut has landed. Nothing else begins until the body has come apart.
export const bossFalling = () => Dying.has(chimera) || cyclopsFalling() || GrizzlyDying.has(grizzly) || centipedeFallen() && BossStory.burstAge[arena] < elderVictoryDelay;
export function finishBossEncounter(kind: BossKind, at: Vector3) {
  BossStory.last.set(arena, kind);
  if (!BossStory.defeated.has(arena, kind)) {
    BossStory.defeated.add(arena, kind);
    SpawnBag.forms.count[arena] = 0;
  }
  fx.bossFell(kind, at);
  // Pick the site now so the camera can settle there before the first tremor.
  save("reward");
  if (fixture().picks || Run.stage.of(arena) === "falling") return;
  // The keeper comes up for a fallen fighter as well. The gifts lie there until
  // their partner has woken them, and the next wave until they have chosen.
  for (const f of everyFighter()) {
    if (isStanding(f)) startRefill(f, "boss");
    beginReward(f, at);
  }
}

// ---- Between fights
export function advanceWave(dt: number) {
  const scene = fixture();
  if (Run.stage.of(arena) !== "playing" || Study.alone[arena] || bossFalling()) return;
  if (Wave.packLead[arena] > 0) {
    Wave.packLead[arena] = Math.max(0, Wave.packLead[arena] - dt);
    if (!Wave.packLead[arena]) fx.wave(Wave.number[arena]);
    return;
  }
  // The keeper waits for as long as somebody needs to choose.
  if (sharingGifts()) {
    Wave.intermission[arena] = 0;
    return;
  }
  if (Wave.opening[arena]) {
    if (everyFighter().some(f => OwedGift.has(f))) return;
    // The keeper has left the clearing. The first pack closes in.
    Wave.opening[arena] = 0;
    if (scene.id === "wheellock") spawnPistolRanks();
    else {
      save("fight");
      spawnFirstPack();
      fx.wave(Wave.number[arena]);
    }
    return;
  }
  if (Wave.queued[arena] > 0) {
    Wave.spawnDelay[arena] -= dt;
    if (Wave.spawnDelay[arena] <= 0 && living.enemies.count < aliveLimit()) {
      if (spawnEnemy()) Wave.queued[arena]--;
      Wave.spawnDelay[arena] = .8;
    }
    return;
  }
  // Nobody is left behind. The next pack comes when both are on their feet.
  if (everyFighter().some(f => Downed.has(f) || Away.has(f))) return;
  if (living.enemies.count || flying.shots.count || flying.drops.count || chimeraLives() || centipedeLives() || cyclopsLives() || grizzlyLives()) return;
  if (Wave.intermission[arena] === 0 && (scene.picks || !isBossWave(Wave.number[arena])))
    for (const f of everyFighter()) startRefill(f, "wave", scene.picks || scene.vista ? maxHealth : waveHealTarget(Wave.number[arena], healthOf(f), maxHealth));
  Wave.intermission[arena] += dt;
  if (Wave.intermission[arena] <= quietFor() || everyFighter().some(f => Refill.has(f))) return;
  // On one machine the music may finish its bar first.
  const { score } = inputOf(0);
  if (scene.vista && !Wave.size[arena]) Wave.number[arena]--;
  if (!score?.hold) nextWave(false, score?.lead ?? 0);
}

// A partner who had to walk here has caught up.
export function settleGifts() {
  for (const f of everyFighter()) {
    if (!OwedGift.has(f) || Position.at(f).distanceTo(Position.at(mateOf(f))) >= 8) continue;
    OwedGift.remove(f);
    beginReward(f);
  }
}
