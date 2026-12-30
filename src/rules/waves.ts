import { Vector3 } from "three";
import { nextBoss } from "../bestiary";
import type { Checkpoint } from "../checkpoint";
import { entranceSeconds } from "../fordTiming";
import { aliveAtOnce, bossStrength, isBossWave, packSize, waveHealTarget } from "../waves";
import { centipedeEntryDistance, centipedeFallen, centipedeLives, dismissCentipede, elderVictoryDelay, raiseCentipede } from "./centipede";
import { chimeraEntryDistance, chimeraLives, dismissChimera, raiseChimera } from "./chimera";
import { bringCyclops, cyclopsEntryDistance, cyclopsFalling, cyclopsLives, dismissCyclops, raiseCyclops } from "./cyclops";
import { fx } from "./effects";
import { spawnEnemy, spawnFurred, spawnPistolRanks } from "./enemies";
import { bossEntrance } from "./entrance";
import { type FixtureId, fixtureOf, type Foe, isBoss } from "./fixtures";
import { everyFighter, healthOf, isStanding, liftOf, mateOf, maxHealth } from "./fighter";
import { beginReward, sharingGifts, startRefill } from "./gifts";
import { dismissGrizzly, grizzlyEntryDistance, grizzlyLives, raiseGrizzly } from "./grizzly";
import { inputOf } from "./input";
import { giveLuck } from "./luck";
import { liftSelectable, withdrawLift } from "../keeperVisit";
import { arena, Away, type BossKind, BossStory, chimera, Downed, Dying, fighterAt, flying, GiftWalk, Gone, grizzly, GrizzlyDying, Health,
  Knocked, Lift, living, OwedGift, Position, Refill, Run, SpawnBag, Study, Wave } from "./schema";
import { welcomeBack } from "./presence";
import { now } from "./time";
import { missing } from "./columns";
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

const entry = new Vector3(), beyond = new Vector3();
export const fixture = () => fixtureOf(Study.fixture.of(arena) as FixtureId | undefined);
// The boss that was picked, if it was one.
const pickedBoss = () => {
  const foe = Study.foe.of(arena);
  return fixture().picks && isBoss(foe) ? foe : undefined;
};
const aliveLimit = () => fixture().picks ? Study.foeCount[arena] : aliveAtOnce(Wave.number[arena], !!fixture().campaign);

// Nobody is left to fight on.
export function runLost() {
  if (Run.stage.of(arena) !== "playing") return;
  Run.stage.set(arena, "falling");
  fx.lost();
}

const save = (stage: Checkpoint["stage"]) => { if (fixture().campaign && living.standing.count) fx.checkpoint(stage); };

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
export function nextWave(staged = false, lead = 0) {
  const scene = fixture();
  Wave.packLead[arena] = lead;
  dismissChimera();
  dismissCentipede();
  dismissCyclops();
  dismissGrizzly();
  Wave.number[arena]++;
  giveLuck(arena, Run.seed[arena], Wave.number[arena]);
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
  if (Study.alone[arena]) return;
  const first = Wave.number[arena] === scene.wave;
  if (scene.id === "wheellock") {
    Wave.size[arena] = 3;
    if (!staged) spawnPistolRanks();
    return;
  }
  if (scene.hair) {
    Wave.queued[arena] = 0;
    Wave.size[arena] = spawnFurred();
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
    if (next === "grizzly") {
      const yaw = bossEntrance(entry, 6.4, grizzlyEntryDistance);
      raiseGrizzly(entry, yaw, strength, walkIn);
    } else if (scene.id === "cyclops" && first) {
      const yaw = bossEntrance(entry, 3.3, cyclopsEntryDistance);
      // He was here before anybody, crouched in the open.
      const lead = Position.at(living.fighters.first);
      entry.sub(lead).setY(0).setLength(cyclopsEntryDistance).add(lead);
      raiseCyclops(entry, yaw - Math.PI, strength);
    } else if (next === "cyclops") {
      const yaw = bossEntrance(entry, 4.5, cyclopsEntryDistance);
      bringCyclops(entry, yaw - Math.PI, strength, entranceSeconds);
    } else if (next === "centipede") {
      const yaw = bossEntrance(entry, 3.3, centipedeEntryDistance, false);
      // The centipede's face looks along local +Z, opposite the Chimera rig.
      raiseCentipede(entry, yaw - Math.PI, walkIn, strength);
    } else {
      const yaw = bossEntrance(entry, 4 * chimeraSize, chimeraEntryDistance);
      raiseChimera(entry, yaw, walkIn, strength);
    }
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
  if (fixture().picks) return;
  for (const f of everyFighter()) {
    // A fallen fighter meets the keeper once their partner has revived them.
    if (Downed.has(f) || Away.has(f)) OwedGift.add(f, { at });
    else if (isStanding(f)) {
      startRefill(f, "boss");
      beginReward(f, at);
    }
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
  if (sharingGifts()) {
    hurryGifts(dt);
    Wave.intermission[arena] = 0;
    return;
  }
  Wave.hurryAt[arena] = NaN;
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
  if (everyFighter().some(f => Downed.has(f) || Away.has(f) || OwedGift.has(f))) return;
  if (living.enemies.count || flying.shots.count || flying.drops.count || chimeraLives() || centipedeLives() || cyclopsLives() || grizzlyLives()) return;
  if (Wave.intermission[arena] === 0 && (scene.picks || !isBossWave(Wave.number[arena])))
    for (const f of everyFighter()) startRefill(f, "wave", scene.picks ? maxHealth : waveHealTarget(Wave.number[arena], healthOf(f), maxHealth));
  Wave.intermission[arena] += dt;
  if (Wave.intermission[arena] <= 2.8 || everyFighter().some(f => Refill.has(f))) return;
  // On one machine the music may finish its bar first.
  const { score } = inputOf(0);
  if (!score?.hold) nextWave(false, score?.lead ?? 0);
}

// Once one fighter has chosen, the other has half a minute before the keeper
// packs up without them.
const choiceSeconds = 30;
function hurryGifts(dt: number) {
  const pair = everyFighter();
  // Someone who just lost their connection still gets to choose.
  if (pair.some(f => Away.has(f))) {
    if (!missing(Wave.hurryAt[arena])) Wave.hurryAt[arena] += dt;
    return;
  }
  const waiting = (f: Entity) => Lift.has(liftOf(f)) && liftSelectable(Lift, liftOf(f)) && !GiftWalk.has(f);
  const settled = (f: Entity) => !OwedGift.has(f) && !Downed.has(f) && (!Lift.has(liftOf(f)) || !!Lift.claimed.of(liftOf(f)));
  if (pair.length < 2 || !pair.some((f, i) => waiting(f) && settled(pair[1 - i]))) { Wave.hurryAt[arena] = NaN; return; }
  if (missing(Wave.hurryAt[arena])) Wave.hurryAt[arena] = now + choiceSeconds;
  if (now < Wave.hurryAt[arena]) return;
  Wave.hurryAt[arena] = NaN;
  for (const f of pair) if (!GiftWalk.has(f) && Lift.has(liftOf(f))) withdrawLift(Lift, liftOf(f));
}

// A gift that was owed while its fighter was on the ground, or out of the game.
export function settleGifts() {
  for (const f of everyFighter()) {
    if (!OwedGift.has(f) || !isStanding(f) || Knocked.has(f) || centipedeLives() || chimeraLives() || cyclopsLives() || grizzlyLives() || bossFalling()) continue;
    const partner = mateOf(f);
    if (partner && !Gone.has(partner) && Position.at(f).distanceTo(Position.at(partner)) >= 8) continue;
    beyond.copy(OwedGift.at.at(f));
    OwedGift.remove(f);
    beginReward(f, Wave.opening[arena] ? undefined : beyond);
  }
}
