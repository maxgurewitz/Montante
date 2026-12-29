import type { Triangle, Vector3 } from "three";
import type { IchorEvent } from "../blood";
import { CentipedeBoss, type CentipedeBlow, type CentipedeCue, type CentipedeOutcome, type SegmentHit } from "../centipede";
import type { PawContact } from "../groundDirt";
import type { Blow } from "../sever";
import { destroy, nth, type Entity } from "./ecs";
import { fx } from "./effects";
import { anyoneStanding, everyFighter, fighterOf } from "./fighter";
import { bodyRadius } from "./footing";
import { drawBlood } from "./gifts";
import { hurtFighter } from "./harm";
import { bossPrey } from "./hunt";
import { posed } from "./posing";
import { arena, BossStory, centipede, crawlers, Health, Pack, Run } from "./schema";
import { finishBossEncounter } from "./waves";
import { wood } from "./wood";

// What a blow met: a piece of skin, by its place in the skeleton's joints, and
// the ring that carries it.
export interface CentipedeWound {
  ring: Entity; skin: number; blow: Blow; a: Triangle; b: Triangle; damage: number; strike?: number; source: CentipedeBlow;
}
export interface CentipedeCues {
  centipedeSound(cue: CentipedeCue, at: Vector3): void;
  // The death cry goes on for as long as this is heard.
  centipedeCry(mouth: Vector3, elapsed: number): void;
  centipedeDirt(at: Vector3, kind: PawContact, yaw: number, pace: number): void;
  // A hand comes down, or a belly scrapes along.
  centipedeCrawl(at: Vector3, direction: Vector3, pace: number, scale: number, hand: boolean): void;
  // Of all the hands that came down, the one worth hearing.
  centipedeStep(at: Vector3, pace: number, scale: number): void;
  // `returns` says that a sanguine amethyst drinks from this spill.
  centipedeSpill(event: IchorEvent, at: Vector3, yaw: number, returns: boolean): void;
  // Shoulder, elbow, wrist and knuckles, where the arm was cut off.
  centipedeSevered(ring: Entity, side: number, joints: readonly Vector3[], size: number, blow: Blow): void;
  // `bodies` counts the crawlers after the blow, and `over` ends the fight.
  centipedeStruck(by: Entity, wound: CentipedeWound, outcome: CentipedeOutcome & { bodies: number; over: boolean }): void;
}

let bare: CentipedeBoss | undefined;
export const centipedeRig = () => bare ??= new CentipedeBoss(true);

const original = nth(crawlers, 0);
// The centipede while a blow can still reach it. The brood falls with the original.
export const livingCentipede = () => Health.has(original) && Pack.has(centipede) ? centipedeRig() : undefined;
// The same, but also while it dies and bursts.
export const centipedeIn = () => Pack.has(centipede) ? centipedeRig() : undefined;

// It looks along +Z, so `heading` points from it to its prey. `seconds` is how
// long the walk and the stare should take together. `strength` is the share of
// its full power that it has.
export function raiseCentipede(at: Vector3, heading: number, seconds?: number, strength = 1) {
  const rig = centipedeRig();
  BossStory.of(arena).burstAge = 0;
  rig.raise(at, heading, seconds, strength);
  posed(centipede, rig.joints);
  return rig;
}

export function dismissCentipede() { if (Pack.has(centipede)) destroy(centipede); }

// Before anything else in a tick is measured on it.
export function recallCentipede() { centipedeIn()?.recall(); }

export const elderVictoryDelay = .5;
const burstSeconds = 1.4;
export function stepCentipede(dt: number) {
  const rig = centipedeIn();
  if (!rig) return;
  const [body] = rig.bodies, story = BossStory.of(arena);
  if (rig.burstPending) fx.centipedeCry(body.head.mouth, body.row.defeat);
  // Its brood hunts one fighter at a time. Either can be caught by a strike.
  const prey = fighterOf(bossPrey(rig.bodies.some(b => !!b.attack), body.front.pos)), { partner } = prey;
  const hit = rig.update(dt, prey.at, prey.standing && !rig.dead, partner?.standing ? partner.at : undefined);
  if (hit) {
    const { position, rotation } = hit.source;
    hurtFighter(hit.struck ? partner! : prey, hit.damage, position, rotation.y,
      { strength: 1.12, direction: hit.direction, weight: hit.weight });
  }
  for (const f of everyFighter()) if (f.health > 0 && !f.knocked && rig.separate(f.at)) wood.slide(f.at, bodyRadius);
  posed(centipede, rig.joints);
  if (!rig.dead || rig.burstPending) return;
  // Let the spray open up before the camera and fairy move to the reward.
  const waiting = story.burstAge < elderVictoryDelay;
  story.burstAge += dt;
  if (anyoneStanding() && waiting && story.burstAge >= elderVictoryDelay) finishBossEncounter("centipede", rig.deathPosition);
  if (story.burstAge > burstSeconds) dismissCentipede();
}

// A blast has no stroke number to shield a body from the next one.
export function strikeCentipede(hit: SegmentHit, damage: number, blow: Blow, a: Triangle, b: Triangle, strike: number | undefined,
    source: CentipedeBlow, by: Entity): CentipedeOutcome | undefined {
  const rig = centipedeRig(), ring = hit.body.segments[hit.index].id, skin: number = hit.mesh.userData.skin;
  const outcome = rig.damage(hit, damage, blow, source === "blast" ? undefined : strike, source, by);
  if (!outcome) return;
  const { split, killed } = outcome, over = rig.dead;
  if (killed) drawBlood(by);
  if (over) Run.of(arena).kills++;
  fx.centipedeStruck(by, { ring, skin, blow, a, b, damage, strike, source }, { ...outcome, bodies: rig.bodies.length, over });
  fx.shake(by, split || killed ? .16 : .069);
  posed(centipede, rig.joints);
  return outcome;
}
