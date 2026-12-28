import type { Checkpoint } from "../checkpoint";
import type { Landing } from "../worldSeed";
import { playing } from "./ecs";
import { fixtureIds, fixtureOf, type FixtureId } from "./fixtures";
import { everyFighter, fighterIn, maxHealth } from "./fighter";
import { beginReward, grant } from "./gifts";
import { see, viewFrom, type View } from "./input";
import { giveLuck } from "./luck";
import { stand, walkIn } from "./presence";
import { arena, Away, BossStory, Clock, Companion, OwedGift, Run, SpawnBag, Study, Wave, type GiftId } from "./schema";
import { setTime } from "./time";
import { nextWave } from "./waves";

// Everything a new run needs to know. The same plan always makes the same game.
export interface Plan {
  seed: number;
  players: 1 | 2;
  // The second fighter is played by the rules.
  companion?: boolean;
  fixture?: FixtureId;
  gifts?: readonly GiftId[];
  // What a check may change about its fixture.
  study?: Partial<{ still: boolean; aimLead: number; aimHeight: boolean; smallBlast: boolean; wheel: boolean; rearStep: boolean; gift: GiftId }>;
  // The last fighter's sword is still where it fell.
  landing?: Landing;
  // Whoever is there from the start stands where the player already sees them.
  view?: View;
}

// Set the stage in an empty game. The run itself starts with a "begin".
export function layRun({ seed, players, companion, fixture, gifts, study, landing, view }: Plan) {
  const scene = fixtureOf(fixture);
  setTime(0);
  Clock.add(arena);
  Run.add(arena, { seed, players, landing });
  Wave.add(arena).number = scene.wave - 1;
  BossStory.add(arena);
  SpawnBag.add(arena);
  Object.assign(Study.add(arena), { fixture, smallBlast: !scene.campaign, ...study });
  giveLuck(arena, seed, 0);
  if (landing) {
    // The walk there is a scene of its own. The run begins sword in hand.
    stand(0, landing.standX, landing.standZ, landing.yaw);
  } else {
    const [x, z] = scene.stand ?? [0, 3];
    stand(0, x, z);
  }
  if (view) see(0, viewFrom(view, fighterIn(0).at));
  if (!landing && players > 1) enlist(companion);
  for (const gift of gifts ?? scene.gifts ?? []) grant(fighterIn(0), gift);
  nextWave(true);
}
// The second fighter steps into the clearing.
export function enlist(companion = false) {
  const f = stand(1, 0, 0);
  Run.of(arena).players = 2;
  if (companion) Companion.add(f.id);
  walkIn(f, fighterIn(0));
}

export function join() {
  const { stage, players } = Run.of(arena);
  if (stage === "waiting" && players < 2) enlist();
}

export function begin() {
  const run = Run.of(arena), scene = fixtureOf(Study.of(arena).fixture);
  if (run.stage !== "waiting") return;
  run.stage = "playing";
  if (!scene.campaign && scene.id !== "wheellock") return;
  Wave.of(arena).opening = true;
  for (const f of everyFighter()) {
    f.health = maxHealth;
    beginReward(f);
  }
}
// Both fell. Another run, on new ground, unless this one isn't over after all.
export function playAgain(seed: number) {
  if (Run.of(arena).stage !== "falling") return false;
  const missing = ([0, 1] as const).filter(seat => { const f = fighterIn(seat); return !f.here || f.away; });
  playing().clear();
  layRun({ seed, players: 2 });
  begin();
  // Wait for them as if their line had only just dropped.
  for (const seat of missing) Away.add(fighterIn(seat).id, { since: 0 });
  return true;
}
// After a night in the grass, the partner has to catch up first.
export function bringPartner(companion: boolean) {
  enlist(companion);
  const f = fighterIn(1);
  OwedGift.add(f.id).at.copy(f.at).z += 30;
}

// ---- Saving between fights
export function takeCheckpoint(stage: Checkpoint["stage"]): Checkpoint {
  const run = Run.of(arena), story = BossStory.of(arena), pair = run.players > 1;
  // A fighter still on the ground when a boss falls is revived before the next wave.
  const half = (seat: 0 | 1) => {
    const f = fighterIn(seat);
    return { health: Math.max(f.health, pair ? 40 : 0), owned: [...f.belongings.gifts] };
  };
  return { version: 1, seed: run.seed, wave: Wave.of(arena).number, stage, kills: run.kills, played: run.played, ...half(0),
    defeated: [...story.defeated], lastBoss: story.last, ...(pair && { partner: half(1) }) };
}
// Pick up a run where it was last saved, on a stage laid from the same seed.
export function resume(save: Checkpoint) {
  const run = Run.of(arena), wave = Wave.of(arena), story = BossStory.of(arena);
  run.stage = "playing";
  run.kills = save.kills;
  run.played = save.played ?? 0;
  story.last = save.lastBoss;
  for (const kind of save.defeated) story.defeated.add(kind);
  for (const f of everyFighter()) {
    const half = f.seat ? save.partner! : save;
    for (const id of half.owned) grant(f, id);
    f.health = half.health;
  }
  if (save.stage === "fight") {
    wave.number = save.wave - 1;
    nextWave();
    return;
  }
  wave.number = save.wave;
  wave.queued = wave.size = 0;
  giveLuck(arena, run.seed, wave.number);
  for (const f of everyFighter()) beginReward(f, f.at.clone().setZ(f.at.z + 30));
}
export const knownFixture = (id: string | null | undefined) => fixtureIds.find(known => known === id);
