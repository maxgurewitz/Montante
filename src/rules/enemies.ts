import { Frustum, MathUtils, Matrix4, Sphere, type Triangle, Vector2, Vector3 } from "three";
import { bestiary, crocForm, heirOf, hitsBySize, jackalForm, monkeyForm, ramForm, waveSpawnSlot } from "../bestiary";
import { apeFolk, hyenaFolk, ramFolk, wolfFolk } from "../beastfolk";
import type { BeastRig } from "../beastPose";
import type { Blow } from "../sever";
import { enemyDamageScale, enemyPaceBonus } from "../waves";
import { pistolStats } from "../wheellock";
import type { AcidCues } from "./acid";
import { advanceAttacks, dropAttack, releaseAttacks } from "./attacks";
import { bodyOf, isPosed, poseEnemies, poseEnemy, spitYawOf } from "./bodies";
import { push } from "./columns";
import { destroy, Selection, serial, spawn, type Entity } from "./ecs";
import { stepParried } from "./counter";
import { drilling, stepDrilled } from "./drill";
import { fx } from "./effects";
import { felled } from "./flow";
import { bossKinds, type Foe, formOf, horned, hornsYaw, isBoss } from "./fixtures";
import { everyFighter } from "./fighter";
import { heading } from "./footing";
import { drawBlood } from "./gifts";
import { blowIn, cutOf, Hits, Shoves, strike, trianglesOf, type Wounder } from "./hits";
import { chooseTargets, grantAttackSlots, moveEnemies, sizeUp, slideBack, steer, stepFeet } from "./hunting";
import { nearest } from "./hunt";
import { cameraOf, viewOf } from "./input";
import { giveLuck, roll } from "./luck";
import { Acting, type ActKind, Archer, arena, Attacking, Beast, BossStory, enemies, Enemy, Facing, fighterAt, Health, living, Position, Reeling, Run, seatOf,
  SpawnBag, Spit, Study, Sword, Temper, Velocity, Wave, Wounded, type AttackKind } from "./schema";
import { arrival, stepTempers, witness } from "./temper";
import type { ShotCues, ShotKind } from "./shots";
import { now } from "./time";
import { fixture } from "./waves";
import { collide } from "./ways";
import { wood } from "./wood";

// The ordinary enemies: how they come, what they do in a tick, and how they
// take a blow.

const { clamp } = MathUtils;

// A wound for the screen, with nothing left to look up.
export interface Struck {
  // Which joint of its skeleton wears the skin that opened.
  skin: number;
  // The patch that crossed it, and how deep it went.
  a?: Triangle; b?: Triangle; depth?: number;
  // How far the blow follows through.
  carry: number;
  strike: number;
  // What did it, and whether nothing of it touched the sword.
  source: Wounder; ranged: boolean;
}
// Who has come, who left, who is loading an attack or reeling: all of that is
// in the rows, and a sound that lasts follows them. These are the moments.
export interface EnemyCues extends ShotCues, AcidCues {
  // It does something that is no attack.
  enemyActs(e: Entity, act: ActKind): void;
  // An attack begins to load, and is let go. A shot is let go by `enemyLooses`.
  enemyWarns(e: Entity, choice: AttackKind, heavy: boolean): void;
  enemyStrikes(e: Entity, choice: AttackKind, heavy: boolean): void;
  enemyLooses(e: Entity, kind: ShotKind, from: Vector3): void;
  // A paw comes down. `cycle` is the attack's progress, or -1 without one.
  enemyStep(e: Entity, at: Vector3, speed: number, cycle: number): void;
  // The bull plants a hoof to stop its charge. The last one is lighter.
  enemyBrakes(e: Entity, at: Vector3, last: boolean): void;
  // The body comes down behind a strike.
  enemyLands(e: Entity, at: Vector3): void;
  enemyStomps(e: Entity, at: Vector3, radius: number): void;
  // A blow that it survives.
  enemyHit(e: Entity, by: Entity, blow: Blow, cut: Struck): void;
  // A blow that will kill it, while the blade is still travelling through.
  enemyWounded(e: Entity, by: Entity): void;
  // It is about to leave the game. The remains belong to the screen.
  enemyKilled(e: Entity, serial: number, by: Entity, blow: Blow, cut: Struck): void;
}

// ---- A tick
export function stepEnemies(dt: number) {
  // The ranks that a pistol is tried on hold still until they are shaken.
  if (drilling()) stepDrilled(dt);
  else if (now >= Wave.ranksHoldUntil[arena] && !heldStill()) {
    chooseTargets(dt);
    stepTempers(dt);
    sizeUp(dt);
    grantAttackSlots();
    steer(dt);
    advanceAttacks(dt);
  }
  stepParried(dt);
  slideBack(dt);
  moveEnemies(dt);
  collide(dt);
  poseEnemies();
  releaseAttacks(dt);
}
// Walk an enemy that somebody else leads, in the scene after the run. It has
// moved by `dx` and `dz` already. `grasp` bends the body once it has its pose.
export function leadEnemy(e: Entity, dx: number, dz: number, dt: number, grasp?: (body: BeastRig) => void) {
  dropAttack(e);
  Acting.remove(e);
  Reeling.remove(e);
  Velocity.at(e).set(dx / dt, 0, dz / dt);
  stepFeet(e, dx, dz, Math.hypot(dx, dz), dt);
  poseEnemy(e, grasp);
}

// ---- Arriving
const frusta = [new Frustum(), new Frustum()], projection = new Matrix4();
// Includes the tallest horns, the crocodile's tail and a margin for the
// first step into view. Test the whole monster, not just its ground position.
const bounds = new Sphere();
const sizeOf = (e: Entity) => bestiary[Enemy.form[e]].size;

// A bit of everything, for the enemies that have a temper: how likely each is,
// and how many there can be at once.
const casts: readonly (readonly [form: number, share: number, most: number])[] =
  [[0, 2, 1], [crocForm, 1.6, 1], [ramFolk, 3, 2], [apeFolk, 2.4, 2], [wolfFolk, 1.5, 3], [hyenaFolk, 2.4, 9]];
function packForm(dice: () => number) {
  const here = living.enemies.list().map(e => Enemy.form[e]), many = (form: number) => here.filter(other => other === form).length;
  const shares = casts.map(([form, share, most]) => many(form) < most ? share / (1 + many(form)) : 0);
  let left = dice() * shares.reduce((a, b) => a + b);
  for (const [i, share] of shares.entries()) if ((left -= share) < 0) return casts[i][0];
  return hyenaFolk;
}
export function spawnEnemy(): boolean {
  const scene = fixture(), dice = () => roll(arena), drill = Wave.number[arena] === scene.wave ? scene.drill : undefined;
  const foe = scene.picks ? Study.foe.of(arena) : undefined, only = foe && !isBoss(foe) ? formOf(foe) : drill;
  const { forms } = SpawnBag, first = arena * forms.room, bag = [...forms.form.subarray(first, first + forms.count[arena])];
  const keepBag = () => { forms.count[arena] = 0; for (const form of bag) push(forms, arena, { form }); };
  const slot = only === undefined && !scene.wits ? waveSpawnSlot(bag, new Set(scene.picks ? bossKinds : BossStory.defeated.list(arena)),
    living.enemies.list().map(e => Enemy.form[e]), dice) : -1;
  const form = only ?? (scene.wits ? packForm(dice) : undefined) ?? bag[slot], { size } = bestiary[form];
  keepBag();
  bounds.radius = 3.6 * size;
  // Come for any fighter who can still fight, from outside every view.
  const able = living.standing.list();
  const hunted = able.length > 1 ? able[Math.floor(dice() * able.length)] : able[0] ?? living.fighters.first, prey = Position.at(hunted);
  const views = everyFighter().map((f, i) => {
    const { projectionMatrix, matrixWorldInverse } = cameraOf(seatOf(f));
    return frusta[i].setFromProjectionMatrix(projection.multiplyMatrices(projectionMatrix, matrixWorldInverse));
  });
  for (let attempt = 0; attempt < 32; attempt++) {
    const bearing = drill !== undefined ? Math.PI : arrival(hunted, dice) ?? dice() * Math.PI * 2, dx = Math.sin(bearing), dz = Math.cos(bearing);
    // Walk outwards until this bearing leaves every viewport. Stay
    // inside the 35-unit despawn range even on ultrawide screens.
    for (let distance = 7 + dice() * 2; distance < 32; distance += 1.5) {
      const x = prey.x + distance * dx, z = prey.z + distance * dz;
      bounds.center.set(x, 1.4 * size, z);
      if (views.some(view => view.intersectsSphere(bounds))) continue;
      if (living.enemies.list().some(e => Math.hypot(Position.x[e] - x, Position.z[e] - z) < .5 * (size + sizeOf(e)))) continue;
      if (!addEnemy(form, x, z, prey)) return false;
      if (slot >= 0) {
        bag.splice(slot, 1);
        keepBag();
      }
      return true;
    }
  }
  return false;
}

// Only so many jackals can have a bow at once.
const mostArchers = 4, archers = new Selection(Archer);
// Nobody comes, and the answer is zero, while there is no room for one more.
export function addEnemy(form: number, x: number, z: number, toward?: Vector3): Entity {
  if (form === jackalForm && archers.count >= mostArchers) return 0;
  const e = spawn(enemies);
  if (!e) return 0;
  const wave = Wave.number[arena], species = bestiary[form], hits = hitsBySize[species.sizeClass], eased = !!fixture().campaign;
  giveLuck(e, Run.seed[arena], serial(e));
  Position.add(e, { x, y: 0, z });
  const prey = toward ?? Position.at(nearest(living.fighters.list(), Position.at(e)));
  Facing.add(e, { yaw: heading(prey.x - x, prey.z - z) });
  Velocity.add(e);
  Health.add(e, { left: hits, most: hits });
  Enemy.add(e, {
    form, variant: form + bestiary.length * Math.floor(roll(e) * 200),
    damage: Math.round(species.damage * enemyDamageScale(wave, eased)),
    timer: .65 + roll(e), attackSide: roll(e) < .5 ? 1 : -1,
    ordinaryBeforeHeavy: Math.floor(roll(e) * (form === 0 ? 3 : 4)),
    pace: species.pace + enemyPaceBonus(wave, eased),
  });
  Beast.add(e);
  Temper.add(e, { round: Enemy.attackSide[e] });
  if (form === jackalForm) Archer.add(e);
  return e;
}

// A Minotaur between the fighter and the morning sun.
export function spawnShadeGiver() {
  const at = Position.at(living.fighters.first);
  addEnemy(0, at.x + 1.75, at.z - 1.1);
  Wave.intermission[arena] = 0;
}
export function spawnPistolRanks() {
  // Look for a clear lane ahead of the camera. The last target survives a
  // clean pass with one hit left so both damage and fallback can be tested.
  const at = Position.at(fighterAt(0)), ahead = viewOf(0).yaw;
  const from = at.clone().setY(1), end = new Vector3();
  let yaw = ahead;
  for (const offset of [0, .32, -.32, .65, -.65, 1, -1, 1.6, -1.6, Math.PI]) {
    const candidate = ahead + offset;
    end.set(from.x - 10 * Math.sin(candidate), from.y, from.z - 10 * Math.cos(candidate));
    if (wood.projectileContact(from, end, .55) > 1) { yaw = candidate; break; }
  }
  for (const [i, form] of [monkeyForm, ramForm, 0].map(heirOf).entries()) {
    const distance = 5 + i * 2.2;
    addEnemy(form, at.x - distance * Math.sin(yaw), at.z - distance * Math.cos(yaw));
  }
  Wave.ranksHoldUntil[arena] = now + pistolStats.holdSeconds + 5;
  Wave.intermission[arena] = 0;
}

// In the studies of horns and of shadows nobody moves until they are told to.
export const heldStill = () => Study.still[arena] === 1 && !!(fixture().horns || fixture().shades);
// One of each kind in an arc, or one kind from the front, the side and behind.
// Of one too large to come in company there is one.
export function spawnHorned() {
  const at = Position.at(fighterAt(0)), foe = Study.foe.of(arena), asked = isBoss(foe) ? undefined : foe;
  const kind = asked && bestiary[formOf(asked)], many = kind && "liveLimit" in kind ? Math.min(3, kind.liveLimit) : 3;
  const cast: readonly Foe[] = asked ? Array<Foe>(many).fill(asked) : horned, middle = (cast.length - 1) / 2, away = asked ? 4.6 : 6.2;
  return cast.filter((kind, i) => {
    const bearing = hornsYaw - (i - middle) * (asked ? .42 : .33), e = addEnemy(formOf(kind), at.x - away * Math.sin(bearing), at.z - away * Math.cos(bearing));
    if (e) Facing.yaw[e] += asked && many > 1 ? [.35, Math.PI / 2, Math.PI - .35][i] : .55 * Math.sign(i - middle);
    return e;
  }).length;
}

// ---- Taking a blow
export function woundEnemies() {
  const { count, who } = Hits;
  for (let i = 0; i < count[0]; i++) if (Enemy.has(who[i])) wound(who[i], i);
  const { count: shoves } = Shoves;
  // One of a pack may have fallen to a blade in the same moment.
  for (let i = 0; i < shoves[0]; i++) if (Enemy.has(Shoves.who[i]))
    stagger(Shoves.who[i], Shoves.direction.at(i), Shoves.response[i], 1, Shoves.drop[i]);
}
const down = new Vector3(0, -1, 0), away = new Vector2(), outward = new Vector2();
function wound(e: Entity, i: number) {
  const by = Hits.by[i], carry = Hits.carry[i], source = Hits.source.of(i), ranged = source === "shot" || source === "blast" || source === "bite";
  const blow = blowIn(Hits, i), [a, b] = Hits.patched[i] ? trianglesOf(i) : [], depth = a && Hits.depth[i];
  const told: Struck = { skin: Hits.joint[i], carry, strike: Hits.strike[i], source, ranged, depth, a, b };
  const left = Health.left[e] = Math.max(0, Health.left[e] - Hits.damage[i]);
  if (left <= 0) {
    Run.kills[arena]++;
    drawBlood(by);
    felled(by, source);
    fx.enemyKilled(e, serial(e), by, blow, told);
    witness(Position.x[e], Position.z[e], e);
    destroy(e);
    return;
  }
  fx.enemyHit(e, by, blow, told);
  // A hound's bite hurts, but nobody stops for it.
  if (source === "bite") return;
  fx.shake(by, .095 + .06 * carry);
  const force = .87 + .48 * carry + .23 * clamp(blow.speed / 30, 0, 1);
  // Use the reaction of a vertical jumping strike for a pistol hit.
  // Preserve the bullet's actual travel for wounds and lethal impacts.
  const reaction = source === "shot" ? down : blow.travel;
  away.set(reaction.x, reaction.z);
  // A descending blow primarily buckles the knees; its small horizontal
  // component pushes away from the attacker rather than following noise.
  const lateral = Math.min(1, away.length());
  outward.copy(Hits.push.at(i));
  if (outward.length() < .001) outward.set(-Math.sin(Facing.yaw[by]), -Math.cos(Facing.yaw[by]));
  away.multiplyScalar(lateral).addScaledVector(outward.normalize(), .28 + .72 * (1 - lateral)).normalize();
  stagger(e, away, force / Math.pow(bestiary[Enemy.form[e]].mass, .78), lateral, Math.max(0, -reaction.y));
}

export function stagger(e: Entity, direction: Vector2, response: number, lateral: number, drop: number) {
  const yaw = Facing.yaw[e], c = Math.cos(yaw), s = Math.sin(yaw), duration = .12 + .4 * response, spitting = Spit.has(e);
  // A hit in mid-leap brings the hips down from wherever they were.
  const air = isPosed(e) ? Math.max(0, bodyOf(e).hip.position.y - bestiary[Enemy.form[e]].hip) : 0;
  Reeling.add(e, {
    duration, distance: .74 * response * (.45 + .55 * lateral), direction,
    x: direction.x * c - direction.y * s, z: direction.x * s + direction.y * c,
    strength: Math.min(1.6, response), drop, air,
    interruptedSpit: spitting ? Attacking.cycle[e] : undefined, spitYaw: spitting ? spitYawOf(e) : 0,
  });
  dropAttack(e);
  Acting.remove(e);
  Enemy.pursuit[e] = 0;
  Enemy.timer[e] = duration + .18;
}

// Give the edge a few contact samples to enter the body before choosing the
// lethal section. The first contact on a broad sweep is often an outer arm.
export function woundDeeply(e: Entity, by: Entity, { blow, damage, skin, score }: { blow: Blow; damage: number; skin: number; score: number }) {
  const prior = Wounded.has(e);
  // A partner's blade is already through it.
  if (prior && (Wounded.by[e] !== by || score <= Wounded.score[e])) return;
  Wounded.add(e, { by, age: prior ? Wounded.age[e] : 0, damage, score, skin, ...cutOf(blow) });
  if (!prior) fx.enemyWounded(e, by);
}
const wounded = new Selection(Wounded);
// The deepest contact tells, once the blade is through or the cut has ended.
export function finishWounds(by: Entity, dt: number, endOfCut: boolean) {
  for (const e of wounded) {
    if (Wounded.by[e] !== by) continue;
    Wounded.age[e] += dt;
    if (!endOfCut && Wounded.age[e] < .085) continue;
    Sword.struck.add(by, e);
    // The screen saw every patch of the sweep go by, and adds them itself.
    strike(e, by, Wounded.damage[e], blowIn(Wounded, e), { source: "sword", strike: Sword.strike[by], joint: Wounded.skin[e],
      carry: Sword.carry[by], push: { x: Position.x[e] - Position.x[by], y: Position.z[e] - Position.z[by] } });
    Wounded.remove(e);
  }
}
