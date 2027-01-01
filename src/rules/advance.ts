import { rageEffort, takeRageCue } from "../motion";
import { verticalAim } from "../verticalAim";
import { wheelDrinking, wheelSkewering, aimPommel, aimWheelHeight, pullSearch, pullWheel, wheelAimHeading, wheelDriving, wheelPommel, wheelPreparingCut, wheelPulling, wheelPulls } from "../wheelingStroke";
import { stepAcid } from "./acid";
import { stepBombs, stepRounds, stepSlamWaves } from "./arsenal";
import { skullHeight } from "./bodies";
import { settleSlides } from "./relics";
import { twoInLine, skullInReach, longestStep, targetAlong, exposeBosses } from "./situation";
import { buryCentipede, recallCentipede, showCentipede, stepCentipede, woundCentipede } from "./centipede";
import { recallChimera, showChimera, stepChimera } from "./chimera";
import { woundChimera } from "./chimeraWounds";
import { companionInput } from "./companion";
import { finishCuts, pullOut, sweepBlades } from "./contact";
import { buryCyclops, cyclopsWaking, recallCyclops, showCyclops, stepCyclops, woundCyclops } from "./cyclops";
import { fx } from "./effects";
import { gather, sayReady } from "./gathering";
import { stepDrill } from "./drill";
import { heldStill, stepEnemies, woundEnemies } from "./enemies";
import { everyFighter, isStanding, recallStance, rigOf } from "./fighter";
import { sharingGifts, stepGifts, stepRefill } from "./gifts";
import { recallGrizzly, showGrizzly, stepGrizzly } from "./grizzly";
import { woundGrizzly } from "./grizzlyWounds";
import { hurtFighters, stepRevival } from "./harm";
import { clearHits } from "./hits";
import { stepHounds } from "./hounds";
import { inputOf, setInputs, type Input } from "./input";
import { perform, resumeAfterShot } from "./moves";
import { attend, held, stepPresence } from "./presence";
import { begin, gatherAgain, join } from "./run";
import { arena, Clock, Companion, fighterAt, Gait, living, Position, Rage, Run, Runner, seatOf, Wheeling, type Seat } from "./schema";
import { stepShots } from "./shots";
import { poseFighters, runFighters, settleSwords, swingSwords, tumble } from "./stride";
import { keepTogether, turnBack } from "./tether";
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
    else if (act.k === "ready") sayReady(fighterAt(seat), act.on);
    else attend(fighterAt(seat as Seat), act);
  }
  stepPresence();
  // The new run's first tick is the next one.
  if (gatherAgain()) return;
  gather();
  if (!held()) {
    if (Run.stage.of(arena) === "playing") Run.played[arena]++;
    play(step);
  }
  Clock.tick[arena]++;
}

function play(dt: number) {
  clearHits();

  // The fighters answer their players: Input -> Runner, Sword -> Position -> Joints.
  stepDrill();
  followInputs();
  turnBack(dt);
  settleSlides();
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
  const still = heldStill();
  if (!still) stepCentipede(dt);
  // It gets up and opens its eye first.
  if (!still || cyclopsWaking()) stepCyclops(dt);
  if (sharingGifts()) stepGifts(dt);
  else {
    if (!still) {
      stepChimera(dt);
      stepGrizzly(dt);
    }
    stepEnemies(dt);
  }
  exposeBosses(dt);

  // What the fighters struck.
  aimWheels(dt);
  sweepBlades(dt);
  pullOut(dt);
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
    const skull = wheelPommel(Wheeling, f) && Wheeling.phase[f] < (wheelDrinking(Wheeling, f) ? .6 : .5) ? skullInReach(f, wheelAimHeading(Wheeling, f), 1.8) : undefined;
    if (skull) aimPommel(Wheeling, f, skull.height, skull.away);
    if (wheelPulling(Wheeling, f)) {
      const { toward, within } = pullSearch(Wheeling, f);
      pullWheel(Wheeling, f, Position.at(f), wheelPommel(Wheeling, f) ? skull : wheelSkewering(Wheeling, f) ? twoInLine(f, toward) ?? targetAlong(f, toward, within) : wheelPulls(Wheeling, f) ? targetAlong(f, toward, within) : undefined, dt);
    }
    if (wheelPommel(Wheeling, f) || !wheelPreparingCut(Wheeling, f)) continue;
    // A driving cut is for someone out of reach, and its step brings him there.
    const reach = rigOf(f).restingBladeLength + 1.35 + (wheelDriving(Wheeling, f) ? longestStep : 0);
    aimWheelHeight(Wheeling, f, verticalAim(Position.at(f), wheelAimHeading(Wheeling, f), reach, living.enemies, e => Position.at(e), skullHeight), dt);
  }
}

function announceRage() {
  for (const f of everyFighter()) {
    const tier = isStanding(f) && Rage.has(f) ? takeRageCue(Rage, f, now) : undefined;
    if (tier) fx.rage(f, tier, Runner.velocity.at(f));
  }
}
