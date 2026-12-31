import type { Checkpoint } from "../checkpoint";
import type { Landing } from "../worldSeed";
import { type Entity, playing } from "./ecs";
import { type FixtureId, fixtureIds, fixtureOf, type Foe } from "./fixtures";
import { everyFighter, healthOf, isHere, maxHealth } from "./fighter";
import { beginReward, grant } from "./gifts";
import { see, type View, viewFrom } from "./input";
import { giveLuck } from "./luck";
import { isAttending, stand, walkIn } from "./presence";
import { arena, AsksAgain, Away, Belongings, BossStory, Clock, Companion, Entering, fighterAt, type GiftId, Health, OwedGift, Position,
  Ready, Run, Runner, type Seat, seatOf, SpawnBag, Study, Wave } from "./schema";
import { now, setTime } from "./time";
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
  study?: Partial<{ aimLead: number; smallBlast: boolean; wheel: boolean; rearStep: boolean; answers: boolean; straight: boolean; alone: boolean; handling: boolean; still: boolean; wits: boolean; foe: Foe; foeCount: number; gift: GiftId }>;
  // The last fighter's sword is still where it fell.
  landing?: Landing;
  // Whoever is there from the start stands where the player already sees them.
  view?: View;
}

// Set the stage in an empty game. A run for one starts with a "begin", and a run
// for two once both are ready.
export function layRun({ seed, players, companion, fixture, gifts, study, landing, view }: Plan) {
  const scene = fixtureOf(fixture);
  setTime(0);
  Clock.add(arena);
  Run.add(arena, { seed, players, landing });
  Wave.add(arena, { number: scene.wave - 1 });
  BossStory.add(arena);
  SpawnBag.add(arena);
  Study.add(arena, { fixture, smallBlast: !scene.campaign, handling: !!scene.handling, wits: !!scene.wits, ...study });
  giveLuck(arena, seed, 0);
  if (landing) {
    // The walk there is a scene of its own. The run begins sword in hand.
    stand(0, landing.standX, landing.standZ, landing.yaw);
  } else {
    const [x, z] = scene.stand ?? [0, 3];
    stand(0, x, z);
  }
  if (view) see(0, viewFrom(view, Position.at(fighterAt(0))));
  if (!landing && players > 1) enlist(companion);
  for (const gift of gifts ?? scene.gifts ?? []) grant(fighterAt(0), gift);
  nextWave(true);
}
// The second fighter steps into the clearing.
export function enlist(companion = false) {
  const f = stand(1, 0, 0);
  Run.players[arena] = 2;
  if (companion) Companion.add(f);
  walkIn(f, fighterAt(0));
  if (Run.stage.of(arena) !== "waiting") return;
  Entering.add(f, { since: now });
  // Whoever asked for the companion wants to set off with it.
  if (companion) for (const each of [fighterAt(0), f]) Ready.ensure(each);
}
function settleIn() {
  Run.stage.set(arena, "playing");
  for (const f of [0, 1].map(fighterAt as (seat: number) => Entity)) { Entering.remove(f); Ready.remove(f); }
}

export function join() {
  const stage = Run.stage.of(arena), players = Run.players[arena];
  if (stage === "waiting" && players < 2) enlist();
}

export function begin() {
  const scene = fixtureOf(Study.fixture.of(arena));
  if (Run.stage.of(arena) !== "waiting") return;
  settleIn();
  if (!scene.campaign && !scene.offer) return;
  Wave.opening[arena] = 1;
  for (const f of everyFighter()) {
    Health.left[f] = maxHealth;
    beginReward(f);
  }
}
// Both fell. One of them asks for another run, unless this one isn't over after all.
export function askAgain(f: Entity, seed: number) {
  if (Run.stage.of(arena) === "falling" && Runner.has(f) && !AsksAgain.has(f)) AsksAgain.add(f, { seed });
}
// It begins, on new ground, once both have asked. A partner whose line dropped
// may still come back and ask. One who has left holds nobody up.
export function startAgain() {
  if (Run.stage.of(arena) !== "falling") return false;
  const pair = ([0, 1] as const).map(fighterAt), asking = pair.filter(f => AsksAgain.has(f));
  if (!asking.length || pair.some(f => (isHere(f) || isAttending(f)) && !AsksAgain.has(f))) return false;
  const seed = AsksAgain.seed[asking[0]], since = pair.map(f => isAttending(f) ? undefined : Away.has(f) ? 0 : -Infinity);
  playing().clear();
  layRun({ seed, players: 2 });
  begin();
  // Wait a while for a line that dropped, and not for somebody who left.
  for (const [seat, from] of since.entries()) if (from !== undefined) Away.add(fighterAt(seat as Seat), { since: from });
  return true;
}
// After a night in the grass, the partner has to catch up first.
export function bringPartner(companion: boolean) {
  enlist(companion);
  const f = fighterAt(1);
  OwedGift.add(f);
}

// ---- Saving between fights
export function takeCheckpoint(stage: Checkpoint["stage"]): Checkpoint {
  const pair = Run.players[arena] > 1;
  // A fighter still on the ground when a boss falls is revived before the next wave.
  const half = (seat: 0 | 1) => {
    const f = fighterAt(seat);
    return { health: Math.max(healthOf(f), pair ? 40 : 0), owned: [...Belongings.gifts.list(f)] };
  };
  return { version: 1, seed: Run.seed[arena], wave: Wave.number[arena], stage, kills: Run.kills[arena], played: Run.played[arena], ...half(0),
    defeated: [...BossStory.defeated.list(arena)], lastBoss: BossStory.last.of(arena), ...(pair && { partner: half(1) }) };
}
// Pick up a run where it was last saved, on a stage laid from the same seed.
export function resume(save: Checkpoint) {
  settleIn();
  Run.kills[arena] = save.kills;
  Run.played[arena] = save.played ?? 0;
  BossStory.last.set(arena, save.lastBoss);
  for (const kind of save.defeated) BossStory.defeated.add(arena, kind);
  for (const f of everyFighter()) {
    const half = seatOf(f) ? save.partner! : save;
    for (const id of half.owned) grant(f, id);
    Health.left[f] = half.health;
  }
  if (save.stage === "fight") {
    Wave.number[arena] = save.wave - 1;
    nextWave();
    return;
  }
  Wave.number[arena] = save.wave;
  Wave.queued[arena] = Wave.size[arena] = 0;
  giveLuck(arena, Run.seed[arena], Wave.number[arena]);
  for (const f of everyFighter()) beginReward(f, Position.at(f).clone().setZ(Position.z[f] + 30));
}
export const knownFixture = (id: string | null | undefined) => fixtureIds.find(known => known === id);
