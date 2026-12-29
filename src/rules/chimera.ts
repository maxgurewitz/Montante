import { Plane, type Triangle, type Vector3 } from "three";
import { Chimera, type BossContact, type ChimeraAttack, type HitSource, type SkinCut } from "../chimera";
import type { PawContact } from "../groundDirt";
import { cutEnd, slashArc } from "../motion";
import type { Blow } from "../sever";
import { destroy, spawn, type Entity } from "./ecs";
import { fx } from "./effects";
import { everyFighter, fighterOf, type Fighter } from "./fighter";
import { drawBlood } from "./gifts";
import { hurtFighter, resolveMovingBoss, separateKnocked } from "./harm";
import { bossPrey } from "./hunt";
import { posed } from "./posing";
import { arena, chimera, ChimeraPose, chimeras, Dying, Mind, Run } from "./schema";
import { finishBossEncounter } from "./waves";

// What a blow did. `skin` numbers a piece of the hide, the same on every copy
// of the beast, and `cut` lies on that piece while it is at rest.
export interface ChimeraWound {
  skin: number; cut: SkinCut; blow: Blow; damage: number; strike: number; source: HitSource;
  // The head that fell, and whether the whole beast died of it.
  fallen?: number; dead: boolean;
}
export interface ChimeraCues {
  chimeraPaw(at: Vector3, kind: PawContact, yaw: number, pace: number): void;
  chimeraAttack(move: ChimeraAttack, stage: "windup" | "release", at: Vector3, skin: number): void;
  chimeraRoar(at: Vector3, skin: number): void;
  chimeraWound(by: Entity, wound: ChimeraWound): void;
  // Time for the remains to come apart, along the cut that killed it. The bare
  // skeleton still stands in its last pose while this is heard. The air that
  // the blade crossed since the wound was in the `blade` cues, so the sweep of
  // this blow is empty.
  chimeraFell(by: Entity, blow: Blow, skin: number, velocity: Vector3, strike: number): void;
}

let bare: Chimera | undefined;
export const chimeraRig = () => bare ??= new Chimera(true);

// The Chimera while a blow can still reach it.
export function livingChimera() {
  if (!Mind.has(chimera)) return;
  const rig = chimeraRig();
  return rig.dead ? undefined : rig;
}

// `entranceSeconds` is how long the walk, the stare and the roar should take
// together. Left out, it walks until it is near enough. `strength` is the share
// of its full health and damage that it has.
export function raiseChimera(at: Vector3, yaw: number, entranceSeconds?: number, strength = 1) {
  dismissChimera();
  spawn(chimeras);
  const rig = chimeraRig();
  rig.raise(at, yaw, entranceSeconds, strength);
  posed(chimera, rig.joints);
  return rig;
}
export function dismissChimera() { if (Mind.has(chimera)) destroy(chimera); }

// Before anything else in a tick is measured on it.
export function recallChimera() { if (Mind.has(chimera)) chimeraRig().recall(); }

export function stepChimera(dt: number) {
  if (!Mind.has(chimera)) return;
  const rig = chimeraRig(), { root } = rig, dying = Dying.get(chimera);
  if (dying) {
    dying.age += dt;
    if (dying.age >= .085 || spent(fighterOf(dying.by))) fall();
    else posed(chimera, rig.joints);
    return;
  }
  const prey = fighterOf(bossPrey(rig.committed, root.position));
  const strike = (f: Fighter, hit: ReturnType<Chimera["catchPartner"]>) => {
    if (hit) hurtFighter(f, hit.damage, root.position, root.rotation.y, { strength: 1.15, direction: hit.direction, weight: hit.impact });
  };
  strike(prey, rig.update(dt, prey.at, prey.posture, prey.yaw, prey.standing));
  rig.keep();
  for (const f of everyFighter()) if (f !== prey) strike(f, rig.catchPartner(f.at));
  for (const f of everyFighter()) {
    if (f.standing) resolveMovingBoss(f, rig.solid, dt);
    else separateKnocked(f, rig.solid);
  }
  posed(chimera, rig.joints);
}

// The stroke that killed it has gone all the way through.
const spent = (f: Fighter) => !f.whirl && (f.swing < 0 || f.unwinding || f.swing >= (f.special ? cutEnd : slashArc.end));

function fall() {
  const at = chimeraRig().root.position.clone();
  const { by, strike, skin, point, normal, constant, travel, speed, edgeFraction, edgeSide } = Dying.of(chimera);
  const blow: Blow = { point: point.clone(), plane: new Plane(normal.clone(), constant), sweep: [], travel: travel.clone(),
    speed, edgeFraction, edgeSide };
  drawBlood(by);
  fx.chimeraFell(by, blow, skin, ChimeraPose.of(chimera).velocity.clone(), strike);
  destroy(chimera);
  finishBossEncounter("chimera", at);
}

// Returns the head that fell, if this blow took one. Only the first contact of
// a swing is `shared`: it also drains the body that all three heads live on.
export function woundChimera(hit: BossContact, damage: number, blow: Blow, a: Triangle, b: Triangle, shared: boolean,
    source: HitSource, by: Entity, strike: number) {
  const rig = livingChimera();
  if (!rig) return;
  const skin = rig.skinOf(hit.mesh), cut = rig.cutAt(hit, blow, a, b);
  const fallen = rig.wound(hit, damage, blow, shared, source), { dead } = rig;
  if (dead) {
    const { point, plane: { normal, constant }, travel, speed, edgeFraction, edgeSide } = blow;
    Run.of(arena).kills++;
    Dying.add(chimera, { by, strike, skin, point, normal, constant, travel, speed, edgeFraction, edgeSide });
  } else if (fallen !== undefined) drawBlood(by);
  fx.chimeraWound(by, { skin, cut, blow, damage, strike, source, fallen, dead });
  return fallen;
}
