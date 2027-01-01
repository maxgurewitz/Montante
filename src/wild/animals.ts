import { MathUtils } from "three";

// What the small animals do. They keep out of everyone's way, and nothing in
// the rules knows of them. The land tells them where water, flowers and tall
// grass are. Whoever draws them reads their places from here.
export interface Spot { x: number; y: number; z: number }
export interface Walker { x: number; z: number; speed: number }
export interface Habitat {
  // Metres inside the shore, or below zero outside.
  depth(x: number, z: number): number;
  iced(x: number, z: number): boolean;
  // Any flower, or any place in tall grass, within so many metres. None may be found.
  flower(x: number, z: number, reach: number): Spot | undefined;
  thicket(x: number, z: number, reach: number): Spot | undefined;
  // How high the ground stands here, with its stones and snow.
  ground(x: number, z: number): number;
  // What others notice of them.
  splash(x: number, z: number, force: number): void;
  wings(x: number, z: number, many: number): void;
}
// `foul` weather sends all that flies into hiding. `rain` is what frogs like.
export interface Season { spring: number; autumn: number; winter: boolean; hour: number; foul?: boolean; rain?: boolean }

const { damp, lerp, clamp, euclideanModulo } = MathUtils, tau = 2 * Math.PI, { hypot, sin, cos, atan2, sqrt } = Math;
// Tests can replace it with something that repeats itself.
export const luck = { draw: Math.random };
const random = () => luck.draw();
const between = (low: number, high: number) => lerp(low, high, random());
const turnTo = (from: number, to: number, rate: number, dt: number) => from + (euclideanModulo(to - from + Math.PI, tau) - Math.PI) * -Math.expm1(-rate * dt);
// The nearest of them, in metres.
function nearest(walkers: readonly Walker[], x: number, z: number) {
  let walker: Walker | undefined, far = Infinity;
  for (const w of walkers) { const d = hypot(w.x - x, w.z - z); if (d < far) { far = d; walker = w; } }
  return { walker, far };
}

export interface Insect { kind: 0 | 1 | 2; x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; own: number; goal?: Spot; wait: number; seated: number; here: number }
export interface Bird { x: number; y: number; z: number; yaw: number; pitch: number; open: number; beat: number; own: number; flock: number; state: "gone" | "hidden" | "feeds" | "flies"; wait: number; pace: number; climb: number; way: number }
export interface Frog { x: number; y: number; z: number; yaw: number; own: number; state: "gone" | "sits" | "leaps"; wait: number; t: number; from: Spot; to: Spot; stretch: number; size: number }
export interface Fish { x: number; z: number; vx: number; vz: number; yaw: number; own: number; beat: number; fright: number; here: number; shoal: number }

export const insectKinds = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2] as const;
export const birdsInFlock = 6, flocks = 2, frogsAround = 5, fishInShoal = 7, shoals = 2;
// How long the land stays quiet after the last enemy is gone.
const uneasy = 5, sight = 13;

export class Animals {
  readonly insects: Insect[] = insectKinds.map((kind, i) => ({ kind, x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, own: (i * .618 + .13) % 1, wait: between(0, 2), seated: 0, here: 0 }));
  readonly birds: Bird[] = Array.from({ length: birdsInFlock * flocks }, (_, i) => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, open: 0, beat: random() * tau, own: (i * .618 + .37) % 1,
    flock: Math.floor(i / birdsInFlock), state: "gone", wait: 0, pace: 0, climb: 0, way: 0 }));
  readonly frogs: Frog[] = Array.from({ length: frogsAround }, (_, i) => ({ x: 0, y: 0, z: 0, yaw: 0, own: (i * .618 + .21) % 1, state: "gone", wait: between(0, 1.5), t: 0, from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 }, stretch: 0, size: between(.8, 1.15) }));
  readonly fish: Fish[] = Array.from({ length: fishInShoal * shoals }, (_, i) => ({ x: 0, z: 0, vx: 0, vz: 0, yaw: 0, own: (i * .618 + .07) % 1, beat: random() * tau, fright: 0, here: 0, shoal: Math.floor(i / fishInShoal) }));
  // Where each flock and each shoal is, and when a new one may come.
  private readonly coverts = Array.from({ length: flocks }, (_, i) => ({ x: 0, z: 0, wait: 1 + 5 * i, out: false }));
  private readonly schools = Array.from({ length: shoals }, () => ({ x: 0, z: 0, way: random() * tau, wait: 0, out: false }));
  private threat = 0;
  constructor(private readonly habitat: Habitat) {}

  // Every one of them is somewhere else, as after a journey.
  leave() {
    for (const insect of this.insects) { insect.here = 0; insect.goal = undefined; insect.wait = between(0, 2); }
    for (const bird of this.birds) bird.state = "gone";
    for (const frog of this.frogs) { frog.state = "gone"; frog.wait = between(0, 1.5); }
    for (const fish of this.fish) fish.here = 0;
    this.coverts.forEach((covert, i) => { covert.out = false; covert.wait = 1 + 5 * i; });
    for (const school of this.schools) { school.out = false; school.wait = 0; }
    this.threat = 0;
  }

  // A fight goes on here. It frightens all that is in sight.
  get alarmed() { return this.threat > 0; }
  alarm() {
    if (!this.threat) for (let flock = 0; flock < flocks; flock++) this.flush(flock);
    this.threat = uneasy;
  }

  // `at` is where the player is. `walkers` are all who set their feet on the ground.
  update(dt: number, at: Walker, walkers: readonly Walker[], season: Season, fight: boolean) {
    if (!dt) return;
    if (fight) this.alarm(); else this.threat = Math.max(0, this.threat - dt);
    const day = season.hour > 5.9 && season.hour < 19.2 && !season.foul;
    for (const insect of this.insects) this.buzz(insect, dt, at, walkers, season, day);
    this.coverts.forEach((_, flock) => this.gather(flock, dt, at, walkers, season, day));
    for (const bird of this.birds) this.fly(bird, dt, walkers);
    for (const frog of this.frogs) this.leap(frog, dt, at, walkers, season);
    this.schools.forEach((_, shoal) => this.lead(shoal, dt, at, season));
    for (const fish of this.fish) this.swim(fish, dt, walkers);
  }

  // ---- Butterflies, bees and dragonflies
  private wanted(kind: Insect["kind"], { spring, autumn, winter, foul }: Season, day: boolean) {
    if (winter || foul || !day || this.threat) return false;
    return kind === 2 ? spring < .5 && autumn < .4 : spring > .5;
  }
  private place(kind: Insect["kind"], from: Spot | Walker, reach: number): Spot | undefined {
    const { habitat } = this;
    if (kind !== 2) return habitat.flower(from.x, from.z, reach);
    for (let i = 0; i < 6; i++) {
      const a = random() * tau, r = reach * sqrt(random()), x = from.x + r * cos(a), z = from.z + r * sin(a), d = habitat.depth(x, z);
      if (d > -.4 && d < 4) return { x, y: between(.34, .85), z };
    }
    return undefined;
  }
  private buzz(o: Insect, dt: number, at: Walker, walkers: readonly Walker[], season: Season, day: boolean) {
    const wanted = this.wanted(o.kind, season, day), far = hypot(o.x - at.x, o.z - at.z);
    if (!o.here) {
      o.wait -= dt;
      if (!wanted || o.wait > 0) return;
      const spot = this.place(o.kind, at, sight - 3);
      o.wait = between(.5, 2);
      if (!spot) return;
      // It comes down from above the picture, or grows out of the distance.
      Object.assign(o, { x: spot.x + between(-1, 1), y: spot.y + 1.2, z: spot.z + between(-1, 1), vx: 0, vy: 0, vz: 0, goal: spot, here: .01, wait: between(1, 4), seated: 0 });
    }
    const gone = !wanted || far > sight + 4;
    o.here = clamp(o.here + dt * (gone ? (this.threat ? -.55 : -.8) : 1.3), 0, 1);
    if (!o.here) { o.y = -9; o.goal = undefined; o.wait = between(.5, 3); return; }
    const { walker, far: close } = nearest(walkers, o.x, o.z), shy = o.kind === 0 ? 1.35 : o.kind === 1 ? .8 : 1.7;
    const scared = !!walker && (close < shy || close < 2.2 * shy && walker.speed > 3.2);
    if (gone || scared) {
      o.seated = 0;
      if (scared && walker) {
        const push = (o.kind === 0 ? 5.5 : 9) * dt / Math.max(.2, close);
        o.vx += (o.x - walker.x) * push; o.vz += (o.z - walker.z) * push;
        if (o.goal && hypot(o.goal.x - walker.x, o.goal.z - walker.z) < 2) o.goal = undefined;
      }
      o.vy += (gone ? 3.4 : 2.2) * dt;
    }
    if (o.seated && o.goal) {
      o.wait -= dt;
      o.x = damp(o.x, o.goal.x, 12, dt); o.y = damp(o.y, o.goal.y + .03, 12, dt); o.z = damp(o.z, o.goal.z, 12, dt);
      if (o.wait > 0) return;
      o.seated = 0; o.goal = undefined;
    }
    if (!o.goal && !gone) o.goal = this.place(o.kind, o, o.kind === 1 ? 2.2 : 4.5) ?? { x: o.x + between(-2, 2), y: between(.5, 1.1), z: o.z + between(-2, 2) };
    if (o.goal) {
      const dx = o.goal.x - o.x, dy = o.goal.y + .05 - o.y, dz = o.goal.z - o.z, reach = hypot(dx, dz);
      if (o.kind === 2) {
        // It stands in the air, and is somewhere else at once.
        o.wait -= dt;
        if (o.wait < 0 && reach < .25) { o.goal = this.place(2, o, 3.6); o.wait = between(.5, 1.9); }
        const pull = o.wait > .25 && reach > .3 ? 26 : 14;
        o.vx += dx * pull * dt; o.vy += dy * 9 * dt; o.vz += dz * pull * dt;
      } else {
        const haste = (o.kind === 0 ? 1.7 : 3.4) / Math.max(.6, reach);
        o.vx += dx * haste * 3 * dt; o.vz += dz * haste * 3 * dt; o.vy += clamp(dy + (reach > .5 ? .35 : 0), -1, 1) * 4.5 * dt;
        // A butterfly never flies straight.
        const wild = o.kind === 0 ? 7 : 3.4;
        o.vx += (random() - .5) * wild * 3 * dt; o.vz += (random() - .5) * wild * 3 * dt; o.vy += (random() - .5) * wild * 4 * dt;
        if (reach < .10 && Math.abs(dy) < .16 && !scared && !gone) { o.seated = 1; o.vx = o.vy = o.vz = 0; o.wait = o.kind === 0 ? between(1.6, 5.5) : between(.5, 1.7); }
      }
    }
    const rate = Math.exp(-(o.kind === 2 ? 6.5 : 2.6) * dt);
    o.vx *= rate; o.vy *= rate; o.vz *= rate;
    o.x += o.vx * dt; o.y = Math.max(.08, o.y + o.vy * dt); o.z += o.vz * dt;
    if (hypot(o.vx, o.vz) > .15) o.yaw = turnTo(o.yaw, atan2(o.vx, o.vz), 9, dt);
  }

  // ---- Birds: one flock sits in the tall grass, unseen. The other feeds in the open.
  private flockOf(flock: number) { return this.birds.slice(flock * birdsInFlock, (flock + 1) * birdsInFlock); }
  private gather(flock: number, dt: number, at: Walker, walkers: readonly Walker[], { hour }: Season, day: boolean) {
    const covert = this.coverts[flock], birds = this.flockOf(flock);
    if (covert.out) {
      if (birds.every(({ state }) => state === "gone")) { covert.out = false; covert.wait = between(9, 17); return; }
      const waiting = birds.filter(({ state }) => state === "hidden" || state === "feeds");
      if (!waiting.length) return;
      if (hypot(covert.x - at.x, covert.z - at.z) > 2 * sight || !day) { for (const bird of waiting) bird.state = "gone"; return; }
      const { walker, far } = nearest(walkers, covert.x, covert.z), hidden = waiting[0].state === "hidden";
      // They sit tight until somebody nearly steps on them. In the open they see
      // them sooner.
      if (walker && far < (hidden ? 2.3 : 3.6) + .22 * walker.speed) this.flush(flock, walker);
      return;
    }
    covert.wait -= dt;
    if (covert.wait > 0 || !day || this.threat || hour > 18.9) return;
    covert.wait = 1.5;
    const hides = flock === 0, spot = hides ? this.habitat.thicket(at.x, at.z, 15) : this.opening(at);
    if (!spot || hypot(spot.x - at.x, spot.z - at.z) < (hides ? 5.5 : 7)) return;
    covert.x = spot.x; covert.z = spot.z; covert.out = true;
    for (const bird of birds) {
      const a = random() * tau, r = (hides ? .7 : 1.15) * sqrt(random());
      Object.assign(bird, { x: spot.x + r * cos(a), z: spot.z + r * sin(a), yaw: random() * tau, pitch: 0, wait: between(0, 1.5), pace: 0, open: 0 });
      bird.y = this.habitat.ground(bird.x, bird.z);
      if (hides) bird.state = "hidden";
      else {
        // These come in on the wing.
        const way = random() * .8 + .37 * tau;
        bird.state = "flies"; bird.way = way; bird.wait = -1 - random();
        bird.x -= 9 * sin(way); bird.z -= 9 * cos(way); bird.y += 5; bird.yaw = way;
      }
    }
  }
  private opening(at: Walker): Spot | undefined {
    const a = random() * tau, r = between(7.5, 10.5), x = at.x + r * cos(a), z = at.z + r * sin(a);
    return this.habitat.depth(x, z) < -1.2 ? { x, y: 0, z } : undefined;
  }
  // Up and away from whoever it was.
  flush(flock: number, from?: Walker) {
    const birds = this.flockOf(flock).filter(({ state }) => state === "hidden" || state === "feeds"), covert = this.coverts[flock];
    if (!birds.length) return;
    this.habitat.wings(covert.x, covert.z, birds.length);
    const away = from ? atan2(covert.x - from.x, covert.z - from.z) : random() * tau;
    for (const bird of birds) { bird.state = "flies"; bird.way = away + between(-.75, .75); bird.wait = between(0, .34); bird.pace = 0; bird.climb = between(2.6, 4.2); }
  }
  // Something went through the grass here.
  startle(x: number, z: number, reach: number) {
    this.coverts.forEach((covert, flock) => { if (covert.out && hypot(covert.x - x, covert.z - z) < reach) this.flush(flock, { x, z, speed: 0 }); });
  }
  private fly(o: Bird, dt: number, walkers: readonly Walker[]) {
    if (o.state === "gone" || o.state === "hidden") return;
    const { habitat } = this;
    if (o.state === "feeds") {
      // Peck, look up, hop on.
      o.wait -= dt;
      o.open = damp(o.open, 0, 14, dt);
      o.pitch = damp(o.pitch, sin(9 * o.wait + 20 * o.own) > .55 && o.wait > .3 ? .85 : -.05, 16, dt);
      const hop = o.wait < 0 ? Math.min(1, -o.wait / .22) : 0;
      if (hop) { o.x += .9 * sin(o.yaw) * dt; o.z += .9 * cos(o.yaw) * dt; o.pitch = 0; }
      o.y = habitat.ground(o.x, o.z) + .05 * sin(Math.PI * hop);
      if (hop >= 1) { o.wait = between(.5, 2.2); if (random() < .5) o.yaw += between(-1.3, 1.3); }
      return;
    }
    if (o.wait < 0) {
      // On its way in to feed. It brakes with its wings spread.
      const covert = this.coverts[o.flock], dx = covert.x + .9 * sin(40 * o.own) - o.x, dz = covert.z + .9 * cos(57 * o.own) - o.z, far = hypot(dx, dz), floor = habitat.ground(o.x, o.z);
      if (nearest(walkers, covert.x, covert.z).far < 3.6 || this.threat) { o.wait = 0; o.climb = 3; o.pace = 5; return; }
      o.way = turnTo(o.way, atan2(dx, dz), 5, dt); o.yaw = o.way;
      const pace = Math.min(6.5, .8 + 1.8 * far);
      o.x += pace * sin(o.way) * dt; o.z += pace * cos(o.way) * dt;
      o.y = floor + Math.min(o.y - floor, damp(o.y - floor, Math.min(5, .42 * far ** 1.2), 6, dt));
      o.pitch = far < 1.6 ? -.7 : .1;
      o.open = damp(o.open, 1, 12, dt); o.beat += dt * (far < 2 ? 78 : 52);
      if (far < .22) { o.state = "feeds"; o.y = floor; o.wait = between(.4, 1.6); }
      return;
    }
    o.wait -= dt;
    if (o.wait > 0) return;
    o.wait = 0;
    o.pace = damp(o.pace, 8.2, 2.6, dt);
    o.open = damp(o.open, 1, 22, dt);
    o.beat += dt * lerp(92, 58, Math.min(1, o.pace / 8));
    o.way += .55 * sin(o.beat * .021 + 9 * o.own) * dt;
    o.yaw = turnTo(o.yaw, o.way, 14, dt);
    o.pitch = damp(o.pitch, -.34, 9, dt);
    // Small birds rise in bounds.
    o.climb = damp(o.climb, 1.5, .8, dt);
    o.x += o.pace * sin(o.way) * dt; o.z += o.pace * cos(o.way) * dt; o.y += (o.climb + .8 * sin(o.beat * .10)) * dt;
    if (o.y > 9 || walkers.length && nearest(walkers, o.x, o.z).far > 26) o.state = "gone";
  }

  // ---- Frogs
  private leap(o: Frog, dt: number, at: Walker, walkers: readonly Walker[], { autumn, winter, rain }: Season) {
    const { habitat } = this;
    if (o.state === "gone") {
      o.wait -= rain ? 3 * dt : dt;
      if (o.wait > 0 || winter || autumn > .7 || this.threat) return;
      o.wait = between(.4, 1.2);
      // Walk from a place in the water to its bank.
      const a = random() * tau, r = between(2, 11.5);
      let x = at.x + r * cos(a), z = at.z + r * sin(a), d = habitat.depth(x, z);
      if (d < -3 || d > 3) return;
      for (let i = 0; i < 8 && (d < -.42 || d > -.05); i++) {
        const [gx, gz] = this.inward(x, z), step = clamp(-.2 - d, -.7, .7);
        x += gx * step; z += gz * step; d = habitat.depth(x, z);
      }
      if (d < -.5 || d > 0 || nearest(walkers, x, z).far < 3.6) return;
      if (this.frogs.some(other => other !== o && other.state !== "gone" && hypot(other.x - x, other.z - z) < .9)) return;
      const [gx, gz] = this.inward(x, z);
      Object.assign(o, { x, z, y: habitat.ground(x, z), yaw: atan2(gx, gz) + between(-.9, .9), state: "sits", wait: between(2, 7), stretch: 0 });
      return;
    }
    if (o.state === "sits") {
      const { walker, far } = nearest(walkers, o.x, o.z);
      if (winter || hypot(o.x - at.x, o.z - at.z) > sight + 5) { o.state = "gone"; o.wait = between(1, 4); return; }
      o.wait -= dt;
      const flees = this.threat > 0 || !!walker && far < 1.5 + .28 * walker.speed;
      if (!flees) {
        // Now and then it turns a little.
        if (o.wait < 0) { o.wait = between(2, 7); o.yaw += between(-.5, .5); }
        return;
      }
      const [gx, gz] = this.inward(o.x, o.z), reach = between(.85, 1.35);
      o.from = { x: o.x, y: o.y, z: o.z };
      o.to = { x: o.x + gx * reach, y: 0, z: o.z + gz * reach };
      o.yaw = atan2(gx, gz); o.state = "leaps"; o.t = -between(0, .16);
      return;
    }
    o.t += dt;
    const t = clamp(o.t / .46, 0, 1), wet = habitat.depth(o.to.x, o.to.z) > 0;
    o.x = lerp(o.from.x, o.to.x, t); o.z = lerp(o.from.z, o.to.z, t);
    o.y = lerp(o.from.y, wet ? .06 : habitat.ground(o.to.x, o.to.z), t) + 2.0 * t * (1 - t);
    o.stretch = clamp(t * 7, 0, 1) * (1 - clamp((t - .75) * 4, 0, 1) * (wet ? 0 : 1));
    if (t < 1) return;
    if (wet) { habitat.splash(o.x, o.z, .24); o.state = "gone"; o.wait = between(7, 15); }
    else { o.state = "sits"; o.wait = 0; o.y = habitat.ground(o.x, o.z); }
  }
  // Which way the water gets deeper.
  private inward(x: number, z: number): readonly [number, number] {
    const { habitat } = this, e = .22, dx = habitat.depth(x + e, z) - habitat.depth(x - e, z), dz = habitat.depth(x, z + e) - habitat.depth(x, z - e), run = hypot(dx, dz) || 1;
    return [dx / run, dz / run];
  }

  // ---- Small fish below the ice
  private lead(shoal: number, dt: number, at: Walker, { winter }: Season) {
    const school = this.schools[shoal], { habitat } = this, frozen = (x: number, z: number) => habitat.depth(x, z) > .7 && habitat.iced(x, z);
    if (school.out && (!winter || !habitat.iced(school.x, school.z) || hypot(school.x - at.x, school.z - at.z) > sight + 5)) school.out = false;
    if (!school.out) {
      if (!winter) return;
      school.wait -= dt;
      if (school.wait > 0) return;
      school.wait = .5;
      const a = random() * tau, r = sight * sqrt(random()), x = at.x + r * cos(a), z = at.z + r * sin(a);
      if (!frozen(x, z)) return;
      Object.assign(school, { x, z, out: true });
      for (const fish of this.fish) if (fish.shoal === shoal) Object.assign(fish, { x: x + between(-.5, .5), z: z + between(-.5, .5), vx: 0, vz: 0, fright: 0, here: 0 });
      return;
    }
    // It wanders, and turns back before the bank.
    school.way += between(-1.5, 1.5) * dt;
    const x = school.x + .9 * sin(school.way), z = school.z + .9 * cos(school.way);
    if (habitat.depth(x, z) < .8) { const [gx, gz] = this.inward(school.x, school.z); school.way = turnTo(school.way, atan2(gx, gz), 3.5, dt); }
    school.x += .34 * sin(school.way) * dt; school.z += .34 * cos(school.way) * dt;
  }
  private swim(o: Fish, dt: number, walkers: readonly Walker[]) {
    const school = this.schools[o.shoal], { habitat } = this;
    o.here = clamp(o.here + (school.out ? .8 : -1.5) * dt, 0, 1);
    if (!o.here) return;
    // They feel every step through the ice, but get used to whoever stands still.
    const { walker, far } = nearest(walkers, o.x, o.z), felt = walker ? .55 + 1.9 * Math.min(1, walker.speed / 2.5) : 0;
    if (walker && far < felt && o.fright < .55) {
      // Away from them, or past them if the bank is in the way.
      const back = atan2(o.x - walker.x, o.z - walker.z) + between(-.5, .5), side = random() < .5 ? -1 : 1;
      const open = [0, .7, -.7, 1.3, -1.3, 1.9, -1.9, 2.5, -2.5, Math.PI].find(turn => habitat.depth(o.x + 1.6 * sin(back + side * turn), o.z + 1.6 * cos(back + side * turn)) > .6) ?? 0;
      const away = back + side * open, dash = between(3.6, 5.2);
      o.vx = dash * sin(away); o.vz = dash * cos(away); o.fright = between(.9, 1.7);
      // The shoal forms again further off.
      school.way = turnTo(school.way, away, 6, .1);
      school.x += .28 * sin(away); school.z += .28 * cos(away);
      if (habitat.depth(school.x, school.z) < .6) { school.x -= .28 * sin(away); school.z -= .28 * cos(away); }
    }
    o.fright = Math.max(0, o.fright - dt);
    const calm = 1 - Math.min(1, o.fright), a = 6.3 * o.own + .13 * o.beat, r = .22 + .55 * (o.own * 7 % 1);
    const dx = school.x + r * sin(a) - o.x, dz = school.z + r * cos(a) - o.z;
    o.vx += dx * 1.7 * calm * dt; o.vz += dz * 1.7 * calm * dt;
    const d = habitat.depth(o.x, o.z);
    if (d < .55) { const [gx, gz] = this.inward(o.x, o.z), push = 16 * (.55 - d) * dt; o.vx += gx * push * 2; o.vz += gz * push * 2; }
    const slow = Math.exp(-(o.fright ? 1.7 : 1.3) * dt);
    o.vx *= slow; o.vz *= slow;
    const nx = o.x + o.vx * dt, nz = o.z + o.vz * dt;
    // Nothing gets out from under the ice.
    if (habitat.depth(nx, nz) > .22) { o.x = nx; o.z = nz; } else { o.vx *= -.4; o.vz *= -.4; }
    const pace = hypot(o.vx, o.vz);
    if (pace > .04) o.yaw = turnTo(o.yaw, atan2(o.vx, o.vz), 5 + 5 * pace, dt);
    o.beat += dt * (3.5 + 9 * pace);
  }
}
