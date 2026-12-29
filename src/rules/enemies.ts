import { Frustum, MathUtils, Matrix4, Plane, Quaternion, Sphere, Vector2, Vector3, type Triangle } from "three";
import { acidReleased, advanceMelee, attackTravel, bestiary, greatbow, hitsBySize, jackalAttack, jackalForm, jackalMelee, meleeAttacks,
  meleeTiming, monkeyAttack, monkeyForm, monkeyThrow, strikeBeat, vultureForm, vultureSpit, waveSpawnSlot, type JackalMelee } from "../bestiary";
import { Figure } from "../figures";
import { trackGreatarrow } from "../greatbow";
import { advanceAttack, heavyAttacks, stompStagger } from "../heavyAttack";
import { jackalMeleeTravel } from "../jackalMotion";
import { cutEnd } from "../motion";
import type { Blow } from "../sever";
import { fighterContact, trackAcid } from "../shotMotion";
import { pistolStats } from "../wheellock";
import { groundY } from "../world";
import { emitDrop, openStream, type AcidCues } from "./acid";
import { copyState } from "./columns";
import { destroy, playing, Selection, serial, spawn, type Entity, type Game } from "./ecs";
import { fx } from "./effects";
import { everyFighter, fighterIn, fighterOf, type Fighter } from "./fighter";
import { heading, turnTo } from "./footing";
import { drawBlood } from "./gifts";
import { hurtFighter } from "./harm";
import { nearest } from "./hunt";
import { cameraOf, viewOf } from "./input";
import { giveLuck, roll } from "./luck";
import { posed, poseSize, readPose, takePose } from "./posing";
import { Archer, ArcherBow, arena, Attacking, Beast, BeastStride, enemies, Enemy, Facing, Health, living, partnerOf, place, Position,
  Reeling, Run, SpawnBag, BossStory, Study, Velocity, Wave, Wounded, type AttackChoice } from "./schema";
import { shootArrow, throwRock, type ShotCues, type ShotKind } from "./shots";
import { now, pass } from "./time";
import { enemyDamageScale, enemyPaceBonus } from "../waves";
import { fixture } from "./waves";
import { wood } from "./wood";

export { stepAcid } from "./acid";
export { stepShots } from "./shots";

// The ordinary enemies: how they come, hunt, strike, and take a blow.

const { clamp, damp, lerp, smoothstep, smootherstep } = MathUtils;

// Where a blade, a ball or a blast opened the skin.
export interface Cut {
  // Which of the figure's bones wears it.
  skin: number;
  // The patch that crossed it, and how deep it went.
  a?: Triangle; b?: Triangle; depth?: number;
  // How far the blow follows through.
  carry?: number;
  // A shot or a volley has its own number. A cut is counted on the sword.
  strike?: number;
  // It buckles the knees as a slam does, whichever way it came.
  slamStagger?: boolean;
}
// The same for the screen, with nothing left to look up.
export interface Struck extends Cut { carry: number; strike: number; ranged: boolean }
// Who has come, who left, who is loading an attack or reeling: all of that is
// in the rows, and a sound that lasts follows them. These are the moments.
export interface EnemyCues extends ShotCues, AcidCues {
  // An attack begins to load, and is let go. A shot is let go by `enemyLooses`.
  enemyWarns(e: Entity, choice: AttackChoice, heavy: boolean): void;
  enemyStrikes(e: Entity, choice: AttackChoice, heavy: boolean): void;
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

// ---- One skeleton of each kind
// It stands in for every animal of that kind in every game. Whatever it was
// doing last, it is dressed again from the rows before anyone looks at it.
const rigs: Figure[] = [];
export const rigOf = (form: number) => rigs[form] ??= new Figure(true, form, true);

// Each animal's joints as they were last posed, so that asking twice in a tick
// costs nothing. It also means that a blade meets the body where it was at the
// start of the tick, even if another blow has just landed on it.
interface Look { game?: Game; pass: number; serial: number; joints: Float64Array }
const looks: Look[] = [];
// Whose look each skeleton is wearing now.
const worn: (Look | undefined)[] = [];
const spareStride = new BeastStride(), spareBow = new ArcherBow();

// Animals of a kind don't breathe together.
const poseTime = (e: Entity) => now + Enemy.of(e).variant * .7;
const isMelee = (choice: AttackChoice | undefined): choice is JackalMelee => choice === "backhand" || choice === "stomp";

// Everything about an enemy that its body shows, except the memory of its last
// pose. The screen dresses its own figure too, once it has taken a pose from
// the rules, so that it can add a voice to it.
export function dressEnemy(fig: Figure, e: Entity) {
  const at = place(e), { yaw } = Facing.of(e), attack = Attacking.get(e), reel = Reeling.get(e), choice = attack?.choice;
  fig.wear(Enemy.of(e).variant);
  fig.root.position.copy(at);
  fig.root.rotation.set(0, yaw, 0);
  fig.recoil = reel;
  fig.heavyLoad = !!attack?.heavy;
  fig.throwPhase = attack && (choice === "throw" || choice === "spit") ? attack.cycle : -1;
  fig.spitYaw = attack && choice === "spit" ? spitYaw(e) : reel?.spitYaw ?? 0;
  const { archer } = fig;
  if (!archer) return;
  archer.move = choice === "bow" || isMelee(choice) ? choice : undefined;
  archer.aim = attack && choice === "bow" ? attack.aim : undefined;
  if (!fig.bare) archer.recall(Archer.of(e), Beast.of(e).posedAt);
}
// The bill follows the spray, off the line of the shoulders.
function spitYaw(e: Entity) {
  const { aim } = Attacking.of(e), at = place(e);
  return turnTo(Facing.of(e).yaw, heading(aim.x - at.x, aim.z - at.z));
}

function strikePose(fig: Figure, e: Entity, time: number) {
  fig.animate(time, 0, Attacking.get(e)?.cycle ?? -1, Enemy.of(e).attackSide, 0);
  fig.root.updateMatrixWorld(true);
  const look = looks[e] ??= { pass: -1, serial: 0, joints: new Float64Array(0) }, size = fig.joints.length * poseSize;
  if (look.joints.length !== size) look.joints = new Float64Array(size);
  readPose(fig.joints, look.joints);
  look.game = playing(); look.pass = pass; look.serial = serial(e);
  worn[fig.form] = look;
  return fig;
}

// The skeleton of this enemy as it stood at the end of the last tick, or of
// this one once the enemy has moved. It changes nothing in the game. The figure
// is shared, so read what you need before you ask for another.
export function poseEnemy(e: Entity): Figure {
  const fig = rigOf(Enemy.of(e).form), look = looks[e];
  if (look && look.pass === pass && look.game === playing() && look.serial === serial(e)) {
    if (worn[fig.form] !== look) {
      takePose(fig.joints, look.joints);
      fig.root.updateMatrixWorld(true);
      worn[fig.form] = look;
    }
    return fig;
  }
  dressEnemy(fig, e);
  // Look without touching: the paws, the tail and the bow move on a copy.
  fig.stride = copyState(spareStride, Beast.of(e));
  if (fig.archer) fig.archer.held = copyState(spareBow, Archer.of(e));
  const { posedAt } = spareStride;
  return strikePose(fig, e, Number.isNaN(posedAt) ? poseTime(e) : posedAt);
}
// The skeleton with the enemy's own rows, for the one pose a tick that counts.
function embody(e: Entity) {
  const fig = rigOf(Enemy.of(e).form);
  worn[fig.form] = undefined;
  dressEnemy(fig, e);
  fig.stride = Beast.of(e);
  if (fig.archer) fig.archer.held = Archer.of(e);
  return fig;
}
function settle(fig: Figure, e: Entity) {
  strikePose(fig, e, poseTime(e));
  posed(e, fig.joints);
}

// Nobody can reach an enemy from farther away than this, so the rules let it
// walk without a pose.
const reachable = 7;
const inReach = (at: Vector3) => everyFighter().some(f => Math.hypot(f.at.x - at.x, f.at.z - at.z) < reachable);

// For the screen: an enemy that the rules didn't pose this tick. Its own figure
// takes the stride from the rows, and remembers the paws and the tail itself.
export function poseFar(fig: Figure, e: Entity) {
  const { step, weight, side, forward } = Beast.of(e);
  dressEnemy(fig, e);
  if (!(poseTime(e) - fig.stride.posedAt < .2)) fig.forgetPose();
  Object.assign(fig.stride, { step, weight, side, forward });
  if (fig.archer) fig.archer.held.pivotStride = Archer.of(e).pivotStride;
  fig.animate(poseTime(e), 0, Attacking.get(e)?.cycle ?? -1, Enemy.of(e).attackSide, 0);
}

// ---- Arriving
const frusta = [new Frustum(), new Frustum()], projection = new Matrix4();
// Includes the tallest horns, the crocodile's tail and a margin for the
// first step into view. Test the whole monster, not just its ground position.
const bounds = new Sphere();

export function spawnEnemy(): boolean {
  const scene = fixture(), dice = () => roll(arena), { number } = Wave.of(arena);
  const drill = number === scene.wave ? scene.drill : undefined;
  const { forms } = SpawnBag.of(arena), bag = forms.map(({ form }) => form);
  const keepBag = () => { forms.clear(); for (const form of bag) forms.push({ form }); };
  const slot = drill === undefined ? waveSpawnSlot(bag, BossStory.of(arena).defeated, living.enemies.list().map(e => Enemy.of(e).form), dice) : -1;
  const form = drill ?? bag[slot], { size } = bestiary[form];
  keepBag();
  bounds.radius = 3.6 * size;
  // Come for any fighter who can still fight, from outside every view.
  const able = living.standing.list();
  const prey = place(able.length > 1 ? able[Math.floor(dice() * able.length)] : able[0] ?? living.fighters.first);
  const views = everyFighter().map((f, i) => {
    const { projectionMatrix, matrixWorldInverse } = cameraOf(f.seat);
    return frusta[i].setFromProjectionMatrix(projection.multiplyMatrices(projectionMatrix, matrixWorldInverse));
  });
  for (let attempt = 0; attempt < 32; attempt++) {
    const bearing = drill !== undefined ? Math.PI : dice() * Math.PI * 2, dx = Math.sin(bearing), dz = Math.cos(bearing);
    // Walk outwards until this bearing leaves every viewport. Stay
    // inside the 35-unit despawn range even on ultrawide screens.
    for (let distance = 7 + dice() * 2; distance < 32; distance += 1.5) {
      const x = prey.x + distance * dx, z = prey.z + distance * dz;
      bounds.center.set(x, 1.4 * size, z);
      if (views.some(view => view.intersectsSphere(bounds))) continue;
      if (living.enemies.list().some(e => Math.hypot(place(e).x - x, place(e).z - z) < .5 * (size + sizeOf(e)))) continue;
      if (!addEnemy(form, x, z, drill === 0, prey)) return false;
      if (drill === undefined) {
        bag.splice(slot, 1);
        keepBag();
      }
      return true;
    }
  }
  return false;
}
const sizeOf = (e: Entity) => bestiary[Enemy.of(e).form].size;

// Nobody comes, and the answer is zero, while there is no room for one more.
export function addEnemy(form: number, x: number, z: number, heavyOpener = false, toward?: Vector3): Entity {
  if (form === jackalForm && !Archer.free) return 0;
  const e = spawn(enemies);
  if (!e) return 0;
  const { number } = Wave.of(arena), species = bestiary[form], hits = hitsBySize[species.sizeClass], eased = !!fixture().campaign;
  giveLuck(e, Run.of(arena).seed, serial(e));
  const at = Position.add(e).at.set(x, 0, z), prey = toward ?? place(nearest(living.fighters.list(), at));
  Facing.add(e, { yaw: heading(prey.x - x, prey.z - z) });
  Velocity.add(e);
  Health.add(e, { left: hits, most: hits });
  Enemy.add(e, {
    form, variant: form + bestiary.length * Math.floor(roll(e) * 200),
    damage: Math.round(species.damage * enemyDamageScale(number, eased)),
    timer: .65 + roll(e), attackSide: roll(e) < .5 ? 1 : -1,
    ordinaryBeforeHeavy: heavyOpener ? 0 : Math.floor(roll(e) * (form === 0 ? 3 : 4)),
    pace: species.pace + enemyPaceBonus(number, eased),
  });
  Beast.add(e);
  if (form === jackalForm) Archer.add(e);
  return e;
}

export function spawnPistolRanks() {
  // Look for a clear lane ahead of the camera. The last target survives a
  // clean pass with one hit left so both damage and fallback can be tested.
  const { at } = fighterIn(0), wave = Wave.of(arena), ahead = viewOf(0).yaw;
  const from = at.clone().setY(1), end = new Vector3();
  let yaw = ahead;
  for (const offset of [0, .32, -.32, .65, -.65, 1, -1, 1.6, -1.6, Math.PI]) {
    const candidate = ahead + offset;
    end.set(from.x - 10 * Math.sin(candidate), from.y, from.z - 10 * Math.cos(candidate));
    if (wood.projectileContact(from, end, .55) > 1) { yaw = candidate; break; }
  }
  for (const [i, form] of [monkeyForm, 2, 0].entries()) {
    const distance = 5 + i * 2.2;
    addEnemy(form, at.x - distance * Math.sin(yaw), at.z - distance * Math.cos(yaw));
  }
  wave.ranksHoldUntil = now + pistolStats.holdSeconds + 5;
  wave.intermission = 0;
}

// ---- Taking a blow
// (pushX, pushZ) points away from whatever struck. The fighter `by` did it.
export function damageEnemy(e: Entity, by: Fighter, pushX: number, pushZ: number, blow: Blow, damage: number, cut: Cut) {
  const health = Health.of(e), { form } = Enemy.of(e), { carry = by.sword.carry, strike = by.sword.strike } = cut;
  const told: Struck = { ...cut, carry, strike, ranged: cut.strike !== undefined };
  health.left = Math.max(0, health.left - damage);
  if (health.left <= 0) {
    Run.of(arena).kills++;
    drawBlood(by.id);
    fx.enemyKilled(e, serial(e), by.id, blow, told);
    destroy(e);
    return;
  }
  fx.enemyHit(e, by.id, blow, told);
  fx.shake(by.id, .095 + .06 * carry);
  const force = .87 + .48 * carry + .23 * clamp(blow.speed / 30, 0, 1);
  // Use the reaction of a vertical jumping strike for a pistol hit.
  // Preserve the bullet's actual travel for wounds and lethal impacts.
  const reaction = cut.slamStagger ? down : blow.travel;
  const direction = new Vector2(reaction.x, reaction.z);
  // A descending blow primarily buckles the knees; its small horizontal
  // component pushes away from the attacker rather than following noise.
  const lateral = Math.min(1, direction.length()), outward = new Vector2(pushX, pushZ);
  if (outward.length() < .001) outward.set(-Math.sin(by.yaw), -Math.cos(by.yaw));
  direction.multiplyScalar(lateral).addScaledVector(outward.normalize(), .28 + .72 * (1 - lateral)).normalize();
  staggerEnemy(e, direction, force / Math.pow(bestiary[form].mass, .78), lateral, Math.max(0, -reaction.y));
}
const down = new Vector3(0, -1, 0);

export function staggerEnemy(e: Entity, direction: Vector2, response: number, lateral: number, drop: number) {
  const mind = Enemy.of(e), { yaw } = Facing.of(e), c = Math.cos(yaw), s = Math.sin(yaw), attack = Attacking.get(e);
  // A hit in mid-leap brings the hips down from wherever they were.
  const air = Math.max(0, poseEnemy(e).bones[0].node.position.y - bestiary[mind.form].hip);
  const spitting = attack?.choice === "spit", duration = .12 + .4 * response;
  Reeling.add(e, {
    duration, distance: .74 * response * (.45 + .55 * lateral), direction,
    x: direction.x * c - direction.y * s, z: direction.x * s + direction.y * c,
    strength: Math.min(1.6, response), drop, air,
    interruptedSpit: spitting ? attack!.cycle : undefined, spitYaw: spitting ? spitYaw(e) : 0,
  });
  Attacking.remove(e);
  mind.pursuit = 0;
  mind.timer = duration + .18;
}

// Give the edge a few contact samples to enter the body before choosing the
// lethal section. The first contact on a broad sweep is often an outer arm.
export function woundEnemy(e: Entity, by: Fighter, { blow, damage, skin, score }: { blow: Blow; damage: number; skin: number; score: number }) {
  const prior = Wounded.get(e);
  // A partner's blade is already through it.
  if (prior && (prior.by !== by.id || score <= prior.score)) return;
  const { point, plane: { normal, constant }, travel, speed, edgeFraction, edgeSide } = blow;
  Wounded.add(e, { by: by.id, age: prior?.age ?? 0, damage, score, skin,
    point, normal, constant, travel, speed, edgeFraction, edgeSide });
  if (!prior) fx.enemyWounded(e, by.id);
}
const wounded = new Selection(Wounded);
// The deepest contact tells, once the blade is through or the cut has ended.
export function finishWounds(by: Entity, dt: number, endOfCut: boolean) {
  for (const e of wounded) {
    const wound = Wounded.of(e);
    if (wound.by !== by) continue;
    wound.age += dt;
    if (!endOfCut && wound.age < .085) continue;
    const f = fighterOf(by), at = place(e), { damage, skin, point, normal, constant, travel, speed, edgeFraction, edgeSide } = wound;
    // The screen saw every patch of the sweep go by, and adds them itself.
    const blow: Blow = { point: point.clone(), plane: new Plane(normal.clone(), constant), sweep: [], travel: travel.clone(),
      speed, edgeFraction, edgeSide };
    Wounded.remove(e);
    f.sword.struck.add(e);
    damageEnemy(e, f, at.x - f.at.x, at.z - f.at.z, blow, damage, { skin });
  }
}

// ---- Hunting
// Go for the nearer fighter, but don't turn back and forth between two at
// a similar distance. An attack in progress is always finished.
function huntedBy(e: Entity): Fighter {
  const mind = Enemy.of(e), at = place(e), able = living.standing.list();
  // With nobody left standing it stays over the last one it hunted.
  if (!able.length) mind.prey ||= living.fighters.first;
  else if (!able.includes(mind.prey)) mind.prey = nearest(able, at);
  else if (able.length > 1 && !Attacking.has(e)) {
    const other = partnerOf(mind.prey);
    if (place(other).distanceTo(at) < .62 * place(mind.prey).distanceTo(at) - .4) mind.prey = other;
  }
  return fighterOf(mind.prey);
}

const turn = (e: Entity, target: number, share: number) => {
  const facing = Facing.of(e);
  facing.yaw += turnTo(facing.yaw, target) * Math.min(share, 1);
};
function walk(e: Entity, x: number, z: number) {
  const at = place(e);
  at.x += x;
  at.z += z;
  wood.slide(at, .48 * sizeOf(e));
}
const onScreen = new Vector3();
function inView(seat: number, at: Vector3, height: number) {
  onScreen.set(at.x, at.y + height, at.z).project(cameraOf(seat));
  return Math.abs(onScreen.x) < .87 && Math.abs(onScreen.y) < .74 && Math.abs(onScreen.z) < 1;
}

// What a strike does once the body has moved: it starts from the new pose.
type Follow = ((body: Figure) => void) | undefined;

export function stepEnemies(dt: number) {
  // One can fall while another is taking its turn.
  for (const e of living.enemies) if (Enemy.has(e)) stepEnemy(e, dt);
}
function stepEnemy(e: Entity, dt: number) {
  const prey = huntedBy(e), wave = Wave.of(arena);
  if (Study.of(arena).still || (now < wave.ranksHoldUntil && !Reeling.has(e))) {
    settle(embody(e), e);
    return;
  }
  const mind = Enemy.of(e), at = place(e), { form } = mind;
  const dx = prey.at.x - at.x, dz = prey.at.z - at.z, d = Math.max(.01, Math.hypot(dx, dz));
  if (d > 35) {
    // Too far behind to matter. Another comes later in its place.
    destroy(e);
    wave.queued++;
    return;
  }
  const lastX = at.x, lastZ = at.z;
  mind.timer -= dt;
  let walked = 0, follow: Follow;
  if (Reeling.has(e)) reel(e, dt);
  else if (!Attacking.has(e)) walked = pursue(e, prey, dx, dz, d, dt);
  else {
    const { choice } = Attacking.of(e);
    follow = choice === "spit" ? spit(e, prey, dx, dz, dt) : choice === "throw" || choice === "bow" ? shoot(e, prey, d, dt)
      : isMelee(choice) ? clout(e, choice, dx, dz, dt) : strike(e, prey, dt);
  }

  const { yaw } = Facing.of(e), attack = Attacking.get(e), mx = at.x - lastX, mz = at.z - lastZ;
  if (dt > 0) Velocity.of(e).of.set(mx / dt, 0, mz / dt);
  if (!walked) mind.pursuit = damp(mind.pursuit, 0, 12, dt);
  const distance = attack ? Math.hypot(mx, mz) : walked;
  // The leapers have all four feet off the ground.
  const airborne = attack?.choice === "melee" && (form === 2 || form === 3 || form === monkeyForm);
  const body = embody(e), lastStep = body.stepCount;
  body.advanceBeastFeet(airborne ? 0 : distance, dt,
    distance > 0 ? (mx * Math.cos(yaw) - mz * Math.sin(yaw)) / distance : 0,
    distance > 0 ? (-mx * Math.sin(yaw) - mz * Math.cos(yaw)) / distance : 1);
  if (body.stepCount !== lastStep) fx.enemyStep(e, at, Math.hypot(mx, mz) / dt, attack?.cycle ?? -1);
  if (follow || attack || Reeling.has(e) || Wounded.has(e) || inReach(at)) settle(body, e);
  else {
    body.forgetPose();
    if (looks[e]) looks[e].pass = -1;
  }
  follow?.(body);
}

// Walk an enemy that somebody else leads, in the scene after the run. It has
// moved by `dx` and `dz` already. `grasp` bends the body once it has its pose.
export function leadEnemy(e: Entity, dx: number, dz: number, dt: number, grasp?: (body: Figure) => void) {
  Attacking.remove(e);
  Reeling.remove(e);
  Velocity.of(e).of.set(dx / dt, 0, dz / dt);
  const { yaw } = Facing.of(e), distance = Math.hypot(dx, dz), sin = Math.sin(yaw), cos = Math.cos(yaw), body = embody(e);
  body.advanceBeastFeet(distance, dt, distance ? (dx * cos - dz * sin) / distance : 0, distance ? -(dx * sin + dz * cos) / distance : 1);
  strikePose(body, e, poseTime(e));
  grasp?.(body);
  posed(e, body.joints);
}

function reel(e: Entity, dt: number) {
  const hit = Reeling.of(e), before = 1 - hit.phase;
  hit.age = Math.min(hit.duration, hit.age + dt);
  const left = 1 - hit.phase, slide = hit.distance * (before * before * before - left * left * left);
  walk(e, hit.direction.x * slide, hit.direction.y * slide);
  if (left <= 0) Reeling.remove(e);
}

// Close in, work around the fighter, and look for an opening. Returns how far
// it walked.
function pursue(e: Entity, prey: Fighter, dx: number, dz: number, d: number, dt: number): number {
  const mind = Enemy.of(e), at = place(e), { form } = mind, species = bestiary[form], { observed } = prey.run;
  // The killer finishes its committed motion. An idle pack stays downrange.
  if (!prey.standing) { mind.pursuit = 0; return 0; }
  const bird = form === vultureForm, jackal = form === jackalForm, monkey = form === monkeyForm;
  const choice = bird ? "spit" : jackal ? jackalAttack(d, mind.lastMove) : monkey ? monkeyAttack(d) : undefined;
  const ranged = bird ? vultureSpit : jackal ? greatbow : monkey ? monkeyThrow : undefined;
  const range = bird ? vultureSpit.range : jackal ? greatbow.range : monkey ? monkeyThrow.throwRange : meleeAttacks[form].range;
  // Approach from off screen before throwing, especially on narrow phone
  // displays. The camera only matters once the fighter is near enough.
  const close = d < range + 1.4 && (!ranged || inView(prey.seat, at, jackal ? 2.7 : bird ? 1.8 : .9));
  const others = living.enemies.list().filter(other => other !== e);
  const occupied = others.filter(other => Attacking.has(other) && Enemy.of(other).prey === mind.prey).length >= 2;
  // The smaller hunters give an active sword cut room, then punish its recovery.
  const { swing } = prey, evading = (form === 3 || form === 4) && d < 3.15 && (!!prey.whirl || (swing >= 0 && swing < cutEnd));
  if (close) turn(e, heading(dx, dz), dt * 8);
  if (d <= range && (close || choice === "melee" || isMelee(choice)) && !Wave.of(arena).packLead && mind.timer <= 0 && !occupied &&
      !evading && Math.abs(turnTo(Facing.of(e).yaw, heading(dx, dz))) < .5) {
    // Pick once on commitment. A heavy is always separated from the next
    // by at least one ordinary attack, even if the player interrupts it.
    let heavy = false;
    if (form === 0 || form === 1) {
      if (mind.ordinaryBeforeHeavy === 0) {
        heavy = true;
        mind.ordinaryBeforeHeavy = (form === 0 ? 1 : 2) + Math.floor(roll(e) * 2);
      } else mind.ordinaryBeforeHeavy--;
    }
    mind.attackSide *= -1;
    beginAttack(e, choice ?? "melee", heavy, choice === "backhand" ? clamp(d - 2.05, -.60, 1.65) : 0, prey);
    return 0;
  }

  let vx = dx / d, vz = dz / d;
  if (close) {
    // Work around the player while a packmate has the opening. After
    // striking, back out far enough to make another running approach.
    const radial = evading ? -1 : clamp((d - (ranged?.preferredRange ?? range * .78)) * .95, -1, 1);
    const flank = mind.attackSide * (jackal ? .32 : form === 0 ? .3 : form === 4 ? 1 : .72);
    vx = (dx * radial - dz * flank) / d;
    vz = (dz * radial + dx * flank) / d;
  }
  if (jackal && close && choice === "bow" && !occupied) {
    // Circle to the next firing position and ease onto the lead paw
    // before the draw. The gait is driven by the actual distance moved.
    const travel = smoothstep(mind.timer, .16, .64), flank = .76 * mind.attackSide * travel;
    const approach = clamp((d - greatbow.preferredRange) * .35, -.38, .38) * travel;
    vx = (dx * approach - dz * flank) / d;
    vz = (dz * approach + dx * flank) / d;
  } else if (jackal && !close && d > greatbow.meleeRange && d < greatbow.range) {
    const lane = archerLane(prey, -dx, -dz, d, mind.attackSide);
    vx = lane.x; vz = lane.y;
  }
  if (!evading && (form === 3 || (form === 4 && mind.attackSide > 0))) {
    const speed = observed.length(), ahead = Math.min(.72, 4 / Math.max(1, speed));
    const x = dx + observed.x * ahead, z = dz + observed.y * ahead, length = Math.max(.1, Math.hypot(x, z));
    const blend = smoothstep(d, range * .65, range + 2) * smoothstep(speed, .5, 3);
    vx = lerp(vx, x / length, blend);
    vz = lerp(vz, z / length, blend);
  }
  for (const other of others) {
    const q = place(other), ax = at.x - q.x, az = at.z - q.z, gap = Math.max(.025, Math.hypot(ax, az));
    const spacing = .65 * (species.size + sizeOf(other));
    if (gap >= spacing) continue;
    vx += ax / gap * (spacing - gap) * 2;
    vz += az / gap * (spacing - gap) * 2;
  }
  mind.pursuit = damp(mind.pursuit, mind.pace, 4, dt);
  const stride = mind.pursuit * dt / Math.max(1, Math.hypot(vx, vz)), { x, z } = at;
  walk(e, vx * stride, vz * stride);
  // Caught on a trunk: try along it instead.
  if (Math.hypot(x - at.x, z - at.z) < stride * .2) walk(e, -vz * stride, vx * stride);
  const walked = Math.hypot(at.x - x, at.z - z);
  if (!close && walked > .0001) turn(e, heading(at.x - x, at.z - z), dt * 8);
  return walked;
}

// A tall bowman entering from the far edge of a phone screen can reach
// melee distance before its hands come into view. Work around the fighter
// toward the clearer side of the screen while preserving a shooting lane.
const lane = new Vector2();
function archerLane(prey: Fighter, px: number, pz: number, distance: number, side: number) {
  const bearing = Math.atan2(pz, px), camera = cameraOf(prey.seat), { yaw } = viewOf(prey.seat);
  let best = Infinity, bend = 0, chosen: number = greatbow.preferredRange;
  for (const radius of [greatbow.preferredRange, 6.3, 4.5]) for (let i = 0; i < 16; i++) {
    // Anchor candidates to the camera. Rotating a symmetric set of samples
    // with the approaching archer can make its chosen flank flip each step.
    const a = i * Math.PI / 8 - yaw, offset = turnTo(bearing, a);
    onScreen.set(prey.at.x + radius * Math.cos(a), 2.7, prey.at.z + radius * Math.sin(a)).project(camera);
    const border = Math.max(Math.abs(onScreen.x) / .87, Math.abs(onScreen.y) / .74);
    const cost = 12 * Math.max(0, border - .90) + .10 * (greatbow.preferredRange - radius) + .32 * Math.abs(offset) + (offset * side < 0 ? .05 : 0);
    if (cost < best) { best = cost; chosen = radius; bend = offset; }
  }
  const radial = clamp((chosen - distance) * .9, -1, 1), tangent = clamp(bend * 2, -1, 1);
  return lane.set((px * radial - pz * tangent) / distance, (pz * radial + px * tangent) / distance);
}

// ---- Attacking
// Commit to an attack. The caller has already chosen its side and reach.
function beginAttack(e: Entity, choice: AttackChoice, heavy: boolean, distance: number, prey: Fighter) {
  const mind = Enemy.of(e), attack = Attacking.add(e, { choice, distance });
  if (isMelee(choice)) mind.lastMove = choice;
  if (heavy) attack.heavy = mind.form === 0 ? "horn" : "jaws";
  if (choice === "spit") {
    attack.heavy = "acid";
    attack.stream = openStream(mind.damage);
  }
  if (choice === "throw" || choice === "bow" || choice === "spit") attack.aim.copy(prey.at);
  if (choice === "throw") attack.aim.y += .95;
  fx.enemyWarns(e, choice, heavy);
}
function endAttack(e: Entity, rest: number) {
  Attacking.remove(e);
  Enemy.of(e).timer = rest;
}

const origin = new Vector3(), turned = new Quaternion();
// The points that strike, before and after this tick.
const from = Array.from({ length: 8 }, () => new Vector3()), to = from.map(() => new Vector3());

// The horn, the jaws, the claws: the body carries the blow.
function strike(e: Entity, prey: Fighter, dt: number): Follow {
  const mind = Enemy.of(e), attack = Attacking.of(e), at = place(e), { form } = mind, species = bestiary[form];
  const last = attack.cycle, heavy = attack.heavy && heavyAttacks[attack.heavy];
  const cycle = advanceMelee(form, last, dt, heavy?.windupExtra), { release } = meleeTiming[form];
  const beat = strikeBeat(form, cycle), previous = strikeBeat(form, last), tail = form === 1 && beat.phase >= .65;
  if (beat.beat !== previous.beat || (tail && previous.phase < .65)) attack.hit = false;
  const { open, radius, strength } = meleeAttacks[form], side = beat.beat % 2 ? -mind.attackSide : mind.attackSide;
  const strikes = !attack.hit && beat.phase >= (tail ? .65 : open) && previous.phase < (tail ? .91 : species.recoverAt + .025);
  // The sweep starts from the last pose, turned the way the body turns now.
  const former = strikes ? poseEnemy(e) : undefined;
  aimMelee(e, prey, last < release ? dt : (cycle - last) * species.attackTime);
  const { yaw } = Facing.of(e);
  if (former) {
    worn[form] = undefined;
    former.root.rotation.set(0, yaw, 0);
    former.meleePoints(from, side, tail);
  }
  attack.cycle = cycle;
  if (last < release && cycle >= release) fx.enemyStrikes(e, "melee", !!heavy);
  const surge = attack.distance * (attackTravel(form, cycle) - attackTravel(form, last));
  if (surge > 0) walk(e, -Math.sin(yaw) * surge, -Math.cos(yaw) * surge);
  if (last < species.contactAt && cycle >= species.contactAt) fx.enemyLands(e, at);
  if (form === 0) {
    // The bull switches from strides to two posed braking steps.
    const firstPlant = (species.contactAt + 1) / 2;
    if ((last < firstPlant && cycle >= firstPlant) || cycle >= 1) fx.enemyBrakes(e, at, cycle >= 1);
  }
  if (cycle >= 1) endAttack(e, 1.05 + roll(e) * .95);
  if (!strikes) return;
  return body => {
    const count = body.meleePoints(to, side, tail);
    // A swing meant for one fighter can catch both.
    for (const id of living.standing) {
      const f = fighterOf(id);
      for (let i = 0; i < count; i++) {
        if (fighterContact(from[i], to[i], f.run.before, f.at, tail ? .28 - .015 * i : radius) > 1) continue;
        attack.hit = true;
        hurtFighter(f, mind.damage, at, yaw, { strength, weight: tail ? undefined : heavy });
        break;
      }
    }
  };
}
function aimMelee(e: Entity, prey: Fighter, dt: number) {
  const { form, attackSide } = Enemy.of(e), attack = Attacking.of(e), species = bestiary[form], { observed } = prey.run;
  const beat = strikeBeat(form, attack.cycle), bull = form === 0, steering = beat.phase >= species.releaseAt;
  // Commit to a line as the feet set. A sidestep during the visible
  // windup can evade the rush, even before a leaper leaves the ground.
  if (beat.beat === 0 && !steering && attack.cycle >= meleeTiming[form].plant) return;
  if (steering && (!bull || beat.phase > .59)) return;
  const remaining = (species.contactAt - beat.phase) * species.attackTime * beat.span;
  const maxLead = bull ? 3.8 : form === 3 ? 3 : 2.25, lead = Math.min(remaining + .07, maxLead / Math.max(1, observed.length()));
  const at = place(e), facing = Facing.of(e), dx = prey.at.x - at.x + lead * observed.x, dz = prey.at.z - at.z + lead * observed.y;
  const yaw = heading(dx, dz) + (form === 1 ? attackSide * .32 : 0), limit = (steering ? .85 : bull ? 4 : 8) * dt;
  facing.yaw += clamp(turnTo(facing.yaw, yaw), -limit, limit);
  if (steering) return;
  const reach = Math.hypot(dx, dz) - meleeAttacks[form].reach;
  attack.distance = clamp(bull ? Math.max(4.5, reach * 1.8) : reach * (form === 4 ? 1.1 : 1.28), .12, species.lunge) * beat.count;
}

function spit(e: Entity, prey: Fighter, dx: number, dz: number, dt: number): Follow {
  const attack = Attacking.of(e), { aim, cycle: previous, stream } = attack, { release, count, duration } = vultureSpit;
  const cycle = Math.min(1, advanceAttack(previous, dt, duration, release, heavyAttacks.acid));
  const first = acidReleased(previous), end = acidReleased(cycle);
  if (previous < release) {
    aim.copy(prey.at).y += .86;
    turn(e, heading(dx, dz), dt * 8);
  } else if (first < count) {
    poseEnemy(e).acidMouth!.getWorldPosition(origin);
    trackAcid(aim, place(e), origin, prey.at, prey.run.observed, dt);
  }
  attack.cycle = cycle;
  if (cycle >= 1) { endAttack(e, (1.25 + roll(e) * .65) * 1.3); return; }
  if (end > first) return body => {
    body.acidMouth!.getWorldPosition(origin);
    for (let i = first; i < end; i++) emitDrop(stream, origin, aim, i);
  };
}

// The jackal's greatbow and the monkey's stone.
function shoot(e: Entity, prey: Fighter, d: number, dt: number): Follow {
  const mind = Enemy.of(e), attack = Attacking.of(e), at = place(e), { aim, cycle: previous } = attack;
  const bow = attack.choice === "bow", shot = bow ? greatbow : monkeyThrow;
  const cycle = Math.min(1, advanceAttack(previous, dt, shot.duration, shot.release));
  if (previous < shot.aimLock) {
    if (bow) {
      poseEnemy(e).archer!.releaseTip.getWorldPosition(origin);
      trackGreatarrow(aim, origin, prey.at, prey.run.observed, cycle, Study.of(arena).aimLead, prey.leap?.arc);
    } else aim.copy(prey.at).y += .95;
    turn(e, heading(aim.x - at.x, aim.z - at.z), dt * (bow ? 4.5 : 9));
  }
  attack.cycle = cycle;
  if (cycle < (bow ? greatbow.meleeCancelUntil : .30) && d < shot.meleeRange) endAttack(e, .08);
  else if (previous < shot.release && cycle >= shot.release) return body => {
    if (bow) {
      body.archer!.releaseTip.getWorldPosition(origin);
      shootArrow(origin, aim, Math.round(mind.damage * greatbow.damageMultiplier));
    } else {
      body.handStone!.getWorldPosition(origin);
      throwRock(origin, aim, mind.damage, body.handStone!.getWorldQuaternion(turned));
    }
    fx.enemyLooses(e, bow ? "greatarrow" : "rock", origin);
  };
  else if (cycle >= 1) endAttack(e, 1.3 + roll(e) * .85);
}

// Up close the jackal stamps, or strikes with the back of its hand.
function clout(e: Entity, move: JackalMelee, dx: number, dz: number, dt: number): Follow {
  const mind = Enemy.of(e), attack = Attacking.of(e), at = place(e), previous = attack.cycle, timing = jackalMelee[move];
  const cycle = Math.min(1, advanceAttack(previous, dt, timing.duration, timing.release));
  const slaps = move === "backhand" && cycle >= .47 && previous <= .75 && !attack.hit;
  if (slaps) poseEnemy(e).archer!.fist.getWorldPosition(from[0]);
  if (previous < .42) turn(e, heading(dx, dz), dt * 6);
  attack.cycle = cycle;
  const travel = move === "stomp" ? .42 : attack.distance, { yaw } = Facing.of(e);
  const stride = travel * (travel < 0 ? smootherstep(cycle, .03, .32) - smootherstep(previous, .03, .32)
    : jackalMeleeTravel(move, cycle) - jackalMeleeTravel(move, previous));
  walk(e, -Math.sin(yaw) * stride, -Math.cos(yaw) * stride);
  const cry = move === "stomp" ? .245 : .38;
  if (previous < cry && cycle >= cry) fx.enemyStrikes(e, move, false);
  if (cycle >= 1) endAttack(e, .78 + roll(e) * .55);
  if (move === "stomp" && previous < timing.contact && cycle >= timing.contact) return body => {
    const point = body.archer!.stampingFoot.getWorldPosition(origin), { radius } = jackalMelee.stomp;
    point.y = groundY;
    fx.enemyStomps(e, point, radius);
    for (const f of everyFighter()) {
      const near = Math.max(0, 1 - Math.hypot(point.x - f.at.x, point.z - f.at.z) / 5);
      if (near) fx.shake(f.id, .13 * near);
    }
    for (const id of living.standing) {
      const f = fighterOf(id), direction = new Vector2(f.at.x - point.x, f.at.z - point.z);
      if (direction.length() < radius && f.at.y < .68) hurtFighter(f, mind.damage, at, yaw, { strength: 1, direction, weight: stompStagger });
    }
  };
  if (slaps) return body => {
    body.archer!.fist.getWorldPosition(to[0]);
    for (const id of living.standing) {
      const f = fighterOf(id);
      if (fighterContact(from[0], to[0], f.run.before, f.at, .31) > 1) continue;
      attack.hit = true;
      const direction = new Vector2(to[0].x - from[0].x, to[0].z - from[0].z).normalize();
      hurtFighter(f, Math.round(mind.damage * .78), at, yaw, { strength: .85, direction });
    }
  };
}
