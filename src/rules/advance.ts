import { rageEffort, takeRageCue } from "../motion";
import { verticalAim } from "../verticalAim";
import { aimWheelHeight, pullSearch, pullWheel, wheelAimHeading, wheelPreparingCut, wheelPulling, wheelPulls } from "../wheelingStroke";
import { stepAcid } from "./acid";
import { stepBombs, stepRounds, stepSlamWaves } from "./arsenal";
import { skullHeight } from "./bodies";
import { targetAlong, exposeBosses } from "./situation";
import { buryCentipede, recallCentipede, showCentipede, stepCentipede, woundCentipede } from "./centipede";
import { recallChimera, showChimera, stepChimera } from "./chimera";
import { woundChimera } from "./chimeraWounds";
import { companionInput } from "./companion";
import { finishCuts, sweepBlades } from "./contact";
import { buryCyclops, recallCyclops, showCyclops, stepCyclops, woundCyclops } from "./cyclops";
import { fx } from "./effects";
import { stepEnemies, woundEnemies } from "./enemies";
import { everyFighter, isHere, isStanding, mateOf, recallStance, rigOf } from "./fighter";
import { sharingGifts, stepGifts, stepRefill } from "./gifts";
import { recallGrizzly, showGrizzly, stepGrizzly } from "./grizzly";
import { woundGrizzly } from "./grizzlyWounds";
import { hurtFighters, stepRevival } from "./harm";
import { clearHits } from "./hits";
import { stepHounds } from "./hounds";
import { inputOf, setInputs, type Input } from "./input";
import { perform, resumeAfterShot } from "./moves";
import { attend, held, stepPresence } from "./presence";
import { begin, join, playAgain } from "./run";
import { arena, Clock, Companion, fighterAt, Gait, living, Position, Rage, Run, Runner, seatOf, Wheeling, type Seat } from "./schema";
import { stepShots } from "./shots";
import { poseFighters, runFighters, settleSwords, swingSwords, tumble } from "./stride";
import { now, setTime, step } from "./time";
import { advanceWave, settleGifts } from "./waves";
import { wood } from "./wood";

// One tick of the whole game. The same state and the same inputs always give
// the same next state, in every browser. Nothing here draws, plays a sound or
// looks at a page. Enter the game before calling.
//
// `play` below is the whole order of the rules. Every line is a system: a
// function that goes down some columns and writes others.
export function advance(inputs: readonly Input[]) {
  setTime(Clock.tick[arena]);
  setInputs(inputs);
  if (Companion.has(fighterAt(1))) setInputs([inputOf(0), companionInput(1)]);

  // The joints may have been posed for another game since this one's last tick.
  for (const f of everyFighter()) recallStance(f);
  recallChimera();
  recallCentipede();
  recallGrizzly();
  recallCyclops();
  for (const seat of [0, 1] as const) for (const act of inputOf(seat).acts) {
    if (act.k === "join") join();
    else if (act.k === "begin") begin();
    // The new run's first tick is the next one.
    else if (act.k === "again") { if (playAgain(act.seed)) return; }
    else attend(fighterAt(seat as Seat), act);
  }
  stepPresence();
  if (!held()) {
    if (Run.stage.of(arena) === "playing") Run.played[arena]++;
    play(step);
  }
  Clock.tick[arena]++;
}

function play(dt: number) {
  clearHits();

  // The fighters answer their players: Input -> Runner, Sword -> Position -> Joints.
  followInputs();
  settleSwords(dt);
  tumble(dt);
  runFighters(dt);
  swingSwords(dt);
  keepTogether();
  observe(dt);
  poseFighters(dt);

  // Everything else decides, moves and takes its pose, and says what it struck.
  stepAcid(dt);
  stepShots(dt);
  stepCentipede(dt);
  stepCyclops(dt);
  if (sharingGifts()) stepGifts(dt);
  else {
    stepChimera(dt);
    stepGrizzly(dt);
    stepEnemies(dt);
  }
  exposeBosses(dt);

  // What the fighters struck.
  aimWheels(dt);
  sweepBlades(dt);
  finishCuts(dt);
  stepRounds(dt);
  stepBombs();
  stepSlamWaves(dt);
  stepHounds(dt);

  // Now all of those blows land, each on whoever it met.
  hurtFighters();
  woundEnemies();
  woundCentipede();
  buryCentipede(dt);
  woundCyclops();
  buryCyclops(dt);
  woundChimera();
  woundGrizzly();
  showCentipede();
  showChimera();
  showGrizzly();
  showCyclops();

  // What a fight leaves behind.
  announceRage();
  for (const f of everyFighter()) {
    stepRefill(f, dt);
    stepRevival(f, dt);
  }
  settleGifts();
  wood.tick(dt);
  if (Run.stage.of(arena) === "playing") advanceWave(dt);
}

function followInputs() {
  for (const f of everyFighter()) {
    resumeAfterShot(f);
    for (const act of inputOf(seatOf(f)).acts) perform(f, act);
    Runner.before.at(f).copy(Position.at(f));
    Gait.rage[f] = isStanding(f) && Rage.has(f) ? rageEffort(Rage, f, now) : 0;
  }
}

// The pack, the trees and the camera all live around the fighters. Two people
// can split up, but not walk out of each other's world.
const farthestApart = 30;
function keepTogether() {
  if (Run.stage.of(arena) === "falling") return;
  for (const f of everyFighter()) {
    const partner = mateOf(f);
    if (!partner || !isHere(partner)) continue;
    const dx = Position.x[f] - Position.x[partner], dz = Position.z[f] - Position.z[partner], gap = Math.hypot(dx, dz);
    if (gap <= farthestApart) continue;
    Position.x[f] -= dx / gap * (gap - farthestApart);
    Position.z[f] -= dz / gap * (gap - farthestApart);
  }
}
// Enemies lead a steady run, not every twitch of the stick.
function observe(dt: number) {
  const blend = -Math.expm1(-dt / .10), { observed, before } = Runner;
  for (const f of everyFighter()) {
    observed.x[f] += ((Position.x[f] - before.x[f]) / dt - observed.x[f]) * blend;
    observed.y[f] += ((Position.z[f] - before.z[f]) / dt - observed.y[f]) * blend;
  }
}

// A wheeling cut dips to the skull of whoever it is aimed at, and a straight one
// leans towards them.
function aimWheels(dt: number) {
  for (const f of everyFighter()) {
    if (!Wheeling.has(f)) continue;
    if (wheelPulling(Wheeling, f)) {
      const { toward, within } = pullSearch(Wheeling, f);
      pullWheel(Wheeling, f, Position.at(f), wheelPulls(Wheeling, f) ? targetAlong(f, toward, within) : undefined, dt);
    }
    if (!wheelPreparingCut(Wheeling, f)) continue;
    const reach = rigOf(f).restingBladeLength + 1.35;
    aimWheelHeight(Wheeling, f, verticalAim(Position.at(f), wheelAimHeading(Wheeling, f), reach, living.enemies, e => Position.at(e), skullHeight), dt);
  }
}

function announceRage() {
  for (const f of everyFighter()) {
    const tier = isStanding(f) && Rage.has(f) ? takeRageCue(Rage, f, now) : undefined;
    if (tier) fx.rage(f, tier, Runner.velocity.at(f));
  }
}
