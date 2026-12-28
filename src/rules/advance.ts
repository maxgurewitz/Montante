import { stepAcid, stepEnemies, stepShots } from "./enemies";
import { stepBombs, stepRounds, stepSlamWaves } from "./arsenal";
import { recallCentipede, stepCentipede } from "./centipede";
import { recallChimera, stepChimera } from "./chimera";
import { companionInput } from "./companion";
import { fx } from "./effects";
import { everyFighter, fighterIn, type Fighter } from "./fighter";
import { sharingGifts, stepGifts, stepRefill } from "./gifts";
import { stepRevival } from "./harm";
import { inputOf, setInputs, type Input } from "./input";
import { perform } from "./moves";
import { attend, held, stepPresence } from "./presence";
import { begin, join, playAgain } from "./run";
import { arena, Clock, Companion, fighterAt, Run, type Seat } from "./schema";
import { stepFighter } from "./stride";
import { now, setTime, step } from "./time";
import { advanceWave, settleGifts } from "./waves";
import { wood } from "./wood";

// One tick of the whole game. The same state and the same inputs always give
// the same next state, on the server and in every browser. Nothing here
// draws, plays a sound or looks at a page. Enter the game before calling.
export function advance(inputs: readonly Input[]) {
  const clock = Clock.of(arena), run = Run.of(arena);
  setTime(clock.tick);
  setInputs(inputs);
  if (Companion.has(fighterAt(1))) setInputs([inputOf(0), companionInput(1)]);

  // The skeletons may have posed for another game since this one's last tick.
  for (const f of everyFighter()) f.recall();
  recallChimera();
  recallCentipede();
  for (const seat of [0, 1]) for (const act of inputOf(seat).acts) {
    if (act.k === "join") join();
    else if (act.k === "begin") begin();
    // The new run's first tick is the next one.
    else if (act.k === "again") { if (playAgain(act.seed)) return; }
    else attend(fighterIn(seat as Seat), act);
  }
  stepPresence();
  if (!held()) {
    if (run.stage === "playing") run.played++;
    play(step);
  }
  clock.tick++;
}

function play(dt: number) {
  for (const f of everyFighter()) moveFighter(f, dt);
  // Shots go where the fighters were a moment ago to where they are now.
  stepAcid(dt);
  stepShots(dt);
  stepSlamWaves(dt);
  stepBombs(dt);
  stepRounds(dt);
  stepCentipede(dt);
  if (sharingGifts()) stepGifts(dt);
  else {
    stepChimera(dt);
    stepEnemies(dt);
  }
  for (const f of everyFighter()) {
    const tier = f.standing ? f.rage?.takeTierCue(now) : undefined;
    if (tier) fx.rage(f.id, tier, f.velocity);
    stepRefill(f, dt);
    stepRevival(f, dt);
  }
  settleGifts();
  wood.tick(dt);
  if (Run.of(arena).stage === "playing") advanceWave(dt);
}

function moveFighter(f: Fighter, dt: number) {
  const { run, at, gait, rage } = f, { acts } = inputOf(f.seat);
  for (const act of acts) perform(f, act);
  run.before.copy(at);
  gait.rage = f.standing ? rage?.effort(now) ?? 0 : 0;
  stepFighter(f, dt, inputOf(f.seat));
  keepTogether(f);
  // Enemies lead a steady run, not every twitch of the stick.
  const blend = -Math.expm1(-dt / .10), { observed, before } = run;
  observed.x += ((at.x - before.x) / dt - observed.x) * blend;
  observed.y += ((at.z - before.z) / dt - observed.y) * blend;
}
// The pack, the trees and the camera all live around the fighters. Two people
// can split up, but not walk out of each other's world.
const farthestApart = 30;
function keepTogether(f: Fighter) {
  const { partner, at } = f;
  if (!partner?.here || Run.of(arena).stage === "falling") return;
  const dx = at.x - partner.at.x, dz = at.z - partner.at.z, gap = Math.hypot(dx, dz);
  if (gap <= farthestApart) return;
  at.x -= dx / gap * (gap - farthestApart);
  at.z -= dz / gap * (gap - farthestApart);
}
