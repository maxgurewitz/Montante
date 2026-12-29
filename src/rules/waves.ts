import { Vector3 } from "three";
import { monkeyForm } from "../bestiary";
import { CentipedeBoss } from "../centipede";
import { Chimera } from "../chimera";
import type { Checkpoint } from "../checkpoint";
import { entranceSeconds } from "../fordTiming";
import { aliveAtOnce, bossStrength, isBossWave, packSize, waveHealTarget } from "../waves";
import { centipedeIn, dismissCentipede, elderVictoryDelay, livingCentipede, raiseCentipede } from "./centipede";
import { chimeraRig, dismissChimera, livingChimera, raiseChimera } from "./chimera";
import { fx } from "./effects";
import { addEnemy, spawnEnemy, spawnPistolRanks } from "./enemies";
import { bossEntrance } from "./entrance";
import { fixtureOf, type FixtureId } from "./fixtures";
import { everyFighter, fighterIn, maxHealth, type Fighter } from "./fighter";
import { beginReward, sharingGifts, startRefill } from "./gifts";
import { inputOf } from "./input";
import { giveLuck } from "./luck";
import { arena, Attacking, BossStory, chimera, Dying, Gone, living, OwedGift, Refill, Run, SpawnBag, Study, Wave, flying, type BossKind } from "./schema";
import { welcomeBack } from "./presence";
import { now } from "./time";

export interface RunCues {
  // A pack or a boss is on its way.
  wave(number: number): void;
  bossFell(kind: BossKind, at: Vector3): void;
  // A good moment to save the run.
  checkpoint(stage: Checkpoint["stage"]): void;
  lost(): void;
}

const entry = new Vector3(), beyond = new Vector3();
export const fixture = () => fixtureOf(Study.of(arena).fixture as FixtureId | undefined);
const aliveLimit = () => aliveAtOnce(Wave.of(arena).number, !!fixture().campaign);

// Nobody is left to fight on.
export function runLost() {
  const run = Run.of(arena);
  if (run.stage !== "playing") return;
  run.stage = "falling";
  fx.lost();
}

const save = (stage: Checkpoint["stage"]) => { if (fixture().campaign && living.standing.count) fx.checkpoint(stage); };

// ---- A wave comes
export function nextWave(staged = false, lead = 0) {
  const wave = Wave.of(arena), run = Run.of(arena), study = Study.of(arena), scene = fixture();
  wave.packLead = lead;
  dismissChimera();
  dismissCentipede();
  wave.number++;
  giveLuck(arena, run.seed, wave.number);
  // Repeat a small encounter in the study, keeping the chosen hour.
  if (scene.repeats) wave.number = scene.wave;
  wave.queued = wave.size = 0;
  wave.intermission = 0;
  if (!staged) {
    welcomeBack();
    save("fight");
  }
  if (scene.quiet || (scene.id === "water" && study.still)) return;
  const first = wave.number === scene.wave;
  if (scene.id === "wheellock") {
    wave.size = 3;
    if (!staged) spawnPistolRanks();
    return;
  }
  if (scene.id === "vertical-aim") {
    // Fixed starting bearings for A/B tests. Let the same pack fight
    // normally in live mode, including the monkey's rock pickup.
    const { x, z } = fighterIn(0).at;
    wave.size = 3;
    addEnemy(monkeyForm, x, z - 2);
    const scooping = addEnemy(monkeyForm, x - 2.45, z - 3.65);
    addEnemy(2, x + 2.45, z - 3.65);
    if (study.still && scooping) Attacking.add(scooping, { choice: "throw", cycle: .17 });
    return;
  }
  const drilling = first && scene.drill !== undefined, story = BossStory.of(arena);
  wave.queued = drilling ? 1 : packSize(wave.number);
  wave.spawnDelay = .4;
  const walkIn = scene.campaign ? entranceSeconds : undefined;
  if (isBossWave(wave.number)) {
    wave.queued = 0;
    const strength = bossStrength(wave.number, !!scene.campaign);
    if ((scene.id === "centipede" && first) || story.last === "chimera") {
      const yaw = bossEntrance(entry, 3.3, CentipedeBoss.entryDistance, false);
      // The centipede's face looks along local +Z, opposite the Chimera rig.
      raiseCentipede(entry, yaw - Math.PI, walkIn, strength);
    } else if (scene.id === "boss-reward" && first) stageAftermath();
    else {
      const yaw = bossEntrance(entry, 4 * chimeraRig().size, Chimera.entryDistance);
      raiseChimera(entry, yaw, walkIn, strength);
    }
  }
  // New runs stage wave one for the HUD. Its pack arrives after the keeper leaves.
  wave.size = wave.queued;
  if (scene.id === "water" && staged) {
    const { x, z } = fighterIn(0).at;
    addEnemy(3, x - 1.25, z - 7.3);
    addEnemy(2, x + 2.5, z - 9.5);
    wave.queued -= 2;
    wave.spawnDelay = 4;
  } else if (!staged || !scene.campaign) spawnFirstPack();
  if (!staged && !wave.packLead) fx.wave(wave.number);
}
export function spawnFirstPack() {
  const wave = Wave.of(arena);
  for (let i = 0, n = Math.min(wave.queued, 3, aliveLimit()); i < n; i++) if (spawnEnemy()) wave.queued--;
}
// The Chimera has just fallen, in view and clear of the oak on the left.
function stageAftermath() {
  const f = fighterIn(0);
  entry.copy(f.at);
  entry.x += 3.9;
  entry.z -= 2.6;
  BossStory.of(arena).fallenAt.copy(entry);
  Run.of(arena).kills = 1;
  f.health = 35; // Give the post-boss fixture a visible refill.
  finishBossEncounter("chimera", entry);
}

// ---- A boss falls
// The last cut has landed. Nothing else begins until the body has come apart.
export const bossFalling = () => Dying.has(chimera) || !!centipedeIn()?.dead && BossStory.of(arena).burstAge < elderVictoryDelay;
export function finishBossEncounter(kind: BossKind, at: Vector3) {
  const story = BossStory.of(arena);
  story.last = kind;
  if (!story.defeated.has(kind)) {
    story.defeated.add(kind);
    SpawnBag.of(arena).forms.length = 0;
  }
  fx.bossFell(kind, at);
  // Pick the site now so the camera can settle there before the first tremor.
  save("reward");
  for (const f of everyFighter()) {
    // A fallen fighter meets the keeper once their partner has revived them.
    if (f.downed || f.away) OwedGift.ensure(f.id).at.copy(at);
    else if (f.standing) {
      startRefill(f, "boss");
      beginReward(f, at);
    }
  }
}

// ---- Between fights
export function advanceWave(dt: number) {
  const wave = Wave.of(arena), study = Study.of(arena), scene = fixture();
  if (Run.of(arena).stage !== "playing" || scene.id === "vertical-aim" || bossFalling() || (scene.id === "water" && study.still)) return;
  if (wave.packLead > 0) {
    wave.packLead = Math.max(0, wave.packLead - dt);
    if (!wave.packLead) fx.wave(wave.number);
    return;
  }
  if (sharingGifts()) {
    hurryGifts(dt);
    wave.intermission = 0;
    return;
  }
  wave.hurryAt = undefined;
  if (wave.opening) {
    if (everyFighter().some(f => OwedGift.has(f.id))) return;
    // The keeper has left the clearing. The first pack closes in.
    wave.opening = false;
    if (scene.id === "wheellock") spawnPistolRanks();
    else {
      save("fight");
      spawnFirstPack();
      fx.wave(wave.number);
    }
    return;
  }
  if (wave.queued > 0) {
    wave.spawnDelay -= dt;
    if (wave.spawnDelay <= 0 && living.enemies.count < aliveLimit()) {
      if (spawnEnemy()) wave.queued--;
      wave.spawnDelay = .8;
    }
    return;
  }
  // Nobody is left behind. The next pack comes when both are on their feet.
  if (everyFighter().some(f => !!f.downed || f.away || OwedGift.has(f.id))) return;
  if (living.enemies.count || flying.shots.count || flying.drops.count || livingChimera() || livingCentipede()) return;
  if (wave.intermission === 0 && !isBossWave(wave.number))
    for (const f of everyFighter()) startRefill(f, "wave", waveHealTarget(wave.number, f.health, maxHealth));
  wave.intermission += dt;
  if (wave.intermission <= 2.8 || everyFighter().some(f => Refill.has(f.id))) return;
  // On one machine the music may finish its bar first.
  const { score } = inputOf(0);
  if (!score?.hold) nextWave(false, score?.lead ?? 0);
}

// Once one fighter has chosen, the other has half a minute before the keeper
// packs up without them.
const choiceSeconds = 30;
function hurryGifts(dt: number) {
  const wave = Wave.of(arena), pair = [...everyFighter()];
  // Someone who just lost their connection still gets to choose.
  if (pair.some(f => f.away)) {
    if (wave.hurryAt !== undefined) wave.hurryAt += dt;
    return;
  }
  const waiting = (f: Fighter) => !!f.lift?.selectable && !f.giftWalk;
  const settled = (f: Fighter) => !OwedGift.has(f.id) && !f.downed && (!f.lift || !!f.lift.claimed);
  if (pair.length < 2 || !pair.some((f, i) => waiting(f) && settled(pair[1 - i]))) { wave.hurryAt = undefined; return; }
  wave.hurryAt ??= now + choiceSeconds;
  if (now < wave.hurryAt) return;
  wave.hurryAt = undefined;
  for (const f of pair) if (!f.giftWalk) f.lift?.withdraw();
}

// A gift that was owed while its fighter was on the ground, or out of the game.
export function settleGifts() {
  for (const f of everyFighter()) {
    const owed = OwedGift.get(f.id);
    if (!owed || !f.standing || f.knocked || livingCentipede() || livingChimera() || bossFalling()) continue;
    const { partner } = f;
    if (partner && !Gone.has(partner.id) && f.at.distanceTo(partner.at) >= 8) continue;
    beyond.copy(owed.at);
    OwedGift.remove(f.id);
    beginReward(f, Wave.of(arena).opening ? undefined : beyond);
  }
}
