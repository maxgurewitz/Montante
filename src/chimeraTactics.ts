import { MathUtils, Vector3 } from "three";
import { choice, num, oneOf, optional, sign, struct, tiny, vec3 } from "./rules/columns";

const { clamp, smootherstep } = MathUtils;
const up = new Vector3(0, 1, 0);
const signedAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export type SwordPosture = "idle" | "windup" | "cut" | "recovery";

// A single ballistic bound. Distance and yaw are committed at the crouch.
// Horizontal velocity ramps up on the ground and bleeds off on touchdown.
export const leapKinds = ["retreat", "sidestep", "turnaround"] as const;
export type LeapKind = typeof leapKinds[number];
const push = .12, brake = .15;

export class ChimeraLeap extends struct({
  kind: choice(...leapKinds), start: vec3(), end: vec3(), yaw: num(), landingYaw: num(),
}) {
  constructor(kind: LeapKind, start: Vector3, end: Vector3, yaw: number, landingYaw: number) {
    super();
    this.kind = kind;
    this.start = start;
    this.end = end;
    this.yaw = yaw;
    this.landingYaw = landingYaw;
  }

  // The rest of the bound follows from where it begins and ends.
  get gather() { return this.kind === "sidestep" ? .23 : .32; }
  get takeoff() { return this.gather + push; }
  get flight() {
    const distance = this.start.distanceTo(this.end);
    return this.kind === "sidestep" ? .39 + .018 * distance
      : (this.kind === "turnaround" ? .55 : .43) + Math.min(distance, 7) * .024;
  }
  get touchdown() { return this.takeoff + this.flight; }
  get finish() { return this.touchdown + (this.kind === "sidestep" ? .34 : .46); }
  get speed() { return this.start.distanceTo(this.end) / (.5 * push + this.flight + .5 * brake); }
  get direction() { return this.end.clone().sub(this.start).normalize(); }
  get travelYaw() { const { x, z } = this.direction; return Math.atan2(-x, -z); }
  get localTravel() { return this.direction.applyAxisAngle(up, -this.yaw); }
  get landingTravel() {
    return this.kind === "turnaround" ? this.direction.applyAxisAngle(up, -this.landingYaw) : this.localTravel;
  }
  get apex() { return 29 * this.flight ** 2 / 8; }
  get yawChange() {
    const turn = signedAngle(this.landingYaw - this.yaw);
    return this.kind === "turnaround" ? turn : clamp(turn, -.94, .94);
  }

  distance(t: number) {
    const pushing = clamp(t - this.gather, 0, push);
    const flight = clamp(t - this.takeoff, 0, this.flight);
    const braking = clamp(t - this.touchdown, 0, brake);
    return this.speed * (.5 * pushing * pushing / push + flight + braking * (1 - .5 * braking / brake));
  }

  facing(t: number) {
    if (this.kind === "turnaround") {
      const pivot = .10*smootherstep(t,.08,this.takeoff) + .90*smootherstep(t,this.takeoff-.07,this.touchdown);
      return this.yaw + this.yawChange*pivot;
    }
    return this.yaw + this.yawChange * smootherstep(t, .10, this.touchdown + .08);
  }

  pose(t: number) {
    const u = clamp((t - this.takeoff) / this.flight, 0, 1);
    const arc = 4 * u * (1 - u);
    const gather = smootherstep(t, 0, this.gather) * (1 - smootherstep(t, this.gather, this.takeoff + .04));
    const catchWeight = smootherstep(t, this.touchdown - .07, this.touchdown + .09)
      * (1 - smootherstep(t, this.touchdown + .11, this.finish));
    return { u, arc, height: this.apex * arc, gather, catchWeight };
  }
}

// What it remembers of the fight so far, and of how the player moves.
const change = new Vector3();
export class ChimeraTactics extends struct({
  previous: optional(vec3()), velocity: vec3(), recentBlows: num(), missed: num(), threatTime: num(), rearTime: num(), cooldown: num(),
  lastSide: sign(0), lastLeap: oneOf(...leapKinds), closingSpeed: num(), chargeCooldown: num(), consecutiveBites: tiny(),
  circlingSpeed: num(),
}) {
  get needsTurnaround() { return this.rearTime >= .24 && (this.lastLeap !== "turnaround" || this.cooldown <= 0); }
  get seekClaws() { return this.consecutiveBites >= 2; }
  attackReleased(lionBite: boolean) {
    this.consecutiveBites = lionBite ? Math.min(2, this.consecutiveBites + 1) : 0;
  }
  get chargeReady() { return this.chargeCooldown <= 0; }
  chargeCommitted() { this.chargeCooldown = 10.5; }

  observe(dt: number, player: Vector3, boss: Vector3, posture: SwordPosture, exposedRear: boolean, playerYaw?: number) {
    if (dt <= 0) return;
    this.rearTime = exposedRear ? this.rearTime + dt : 0;
    if (this.previous) {
      change.subVectors(player, this.previous).setY(0);
      // Fixture resets and teleports are discontinuities, not sprint velocity.
      if (change.length() > Math.max(.9, 26 * dt)) this.velocity.set(0, 0, 0);
      else this.velocity.lerp(change.multiplyScalar(1 / dt), -Math.expm1(-6 * dt));
      this.previous.copy(player);
    } else this.previous = player;

    change.subVectors(boss, player).setY(0);
    const range = change.length();
    change.divideScalar(range || 1);
    this.closingSpeed = this.velocity.dot(change);
    this.circlingSpeed = Math.abs(change.x * this.velocity.z - change.z * this.velocity.x);
    const facingBoss = playerYaw === undefined || -Math.sin(playerYaw) * change.x - Math.cos(playerYaw) * change.z > .25;
    const threatening = (range < 4.9 && facingBoss && (posture === "windup" || posture === "cut"))
      || (range < 6.5 && this.closingSpeed > 4.2);
    this.threatTime = clamp(this.threatTime + (threatening ? dt : -2 * dt), 0, .55);
    this.recentBlows *= Math.exp(-dt / 3.8);
    this.missed *= Math.exp(-dt / 4.2);
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.chargeCooldown = Math.max(0, this.chargeCooldown - dt);
  }

  wounded() { this.recentBlows = Math.min(3, this.recentBlows + 1); }
  attackFinished(connected: boolean) { this.missed = connected ? 0 : Math.min(2, this.missed + 1); }

  pursuitYaw(dx: number, dz: number, range: number) {
    // Cut across a runner's arc while stalking. Any subsequent attack gets
    // its own shorter, locked prediction during its windup.
    const lookAhead = .34 * smootherstep(range, 3.8, 8) * smootherstep(this.circlingSpeed, 1.2, 4);
    const lead = Math.min(lookAhead, 1.8 / Math.max(1, this.velocity.length()));
    return Math.atan2(-dx - lead * this.velocity.x, -dz - lead * this.velocity.z);
  }

  chooseLeap(range: number, facing: number, recovering: boolean, lion: boolean, serpent: boolean): LeapKind | undefined {
    if (this.rearTime > 0) {
      if (this.needsTurnaround) return "turnaround";
      return;
    }
    if (this.cooldown > 0 || range > 7.4) return;
    // A hit string or a player tucked under the chest warrants making space.
    // Facing a sword in normal claw range is an opportunity to fight.
    if (range < 5.45 && this.recentBlows > 1.30) {
      // If the attacker followed the previous retreat, go across their
      // approach on the next escape instead of jumping down the same lane.
      if (lion && facing > .38 && range > 2.2 &&
          (this.lastLeap === "retreat" || this.closingSpeed > 1.6)) return "sidestep";
      return "retreat";
    }
    if (range < 2.35 && this.threatTime > .17) return "retreat";
    if (serpent && range < 5.2 && facing < .48) return;
    if (!lion && range < 4.6 && this.threatTime > .25) return "retreat";
    if (facing < .25 || range < 2.35) return;
    const crossing = this.circlingSpeed > 2.3 && range < 6.5;
    const rushing = this.closingSpeed > 4.2 && this.threatTime > .15 && range > 4.25;
    const counter = recovering && ((range < 6.6 && (this.threatTime > .13 || this.missed > .68))
      || (lion && this.seekClaws && range > 4.5));
    if (crossing || rushing || counter) return "sidestep";
  }

  predict(player: Vector3, seconds: number, limit: number) {
    return this.velocity.clone().multiplyScalar(seconds).clampLength(0, limit).add(player);
  }

  planLeap(kind: LeapKind, start: Vector3, yaw: number, player: Vector3, ram: boolean, lion: boolean, nextReach?: number) {
    const radial = start.clone().sub(player).setY(0);
    const distance = radial.length();
    if (distance < .01) radial.set(Math.sin(yaw), 0, Math.cos(yaw));
    else radial.divideScalar(distance);
    const forecast = this.predict(player, .36, 1.45).setY(start.y);
    const tailOnly = !ram && !lion;
    const lateral = kind === "sidestep";
    const meleeRange = lion ? 5.8 : tailOnly ? 4.35 : 8.9;
    const strikingRange = nextReach ?? (this.recentBlows > 1.30 ? meleeRange : distance);
    const range = lateral ? clamp(lion ? strikingRange : distance, 3.85, lion ? 6.15 : meleeRange) : meleeRange;

    // A sidestep cuts a chord around the player, maintaining striking range.
    // A retreat moves away along a narrow fan and makes room for a live head.
    const angles = lateral ? [-1, 1] : kind === "turnaround" ? [-.72, .72] : [0, -.42, .42];
    let bestScore = -Infinity;
    let bestEnd = start.clone(), bestYaw = yaw, bestSide = 0;
    for (const angle of angles) {
      let end: Vector3;
      if (lateral) {
        const arc = clamp(3.65 / Math.max(distance, 1), .48, .98);
        end = player.clone().setY(start.y).addScaledVector(radial.clone().applyAxisAngle(up, angle * arc), range);
      } else {
        const dir = radial.clone().applyAxisAngle(up, angle);
        const offset = start.clone().sub(forecast);
        const projection = offset.dot(dir);
        const travel = -projection + Math.sqrt(Math.max(0, projection ** 2 + range ** 2 - offset.lengthSq()));
        end = start.clone().addScaledVector(dir, clamp(travel, kind === "turnaround" ? 3 : tailOnly ? 1.7 : 2.1, lion ? 4.7 : 6.8));
      }
      const delta = forecast.clone().sub(end);
      const face = Math.atan2(-delta.x, -delta.z);
      const wanted = tailOnly ? face + (signedAngle(yaw - face) < 0 ? -1.4 : 1.4) : face;
      const turn = Math.abs(signedAngle(wanted - yaw));
      const lane = end.clone().sub(start).normalize().dot(this.velocity);
      const repeated = angle !== 0 && Math.sign(angle) === this.lastSide;
      const score = -Math.abs(delta.length() - range) - .45 * turn - .34 * Math.max(0, lane) - (repeated ? .42 : 0);
      if (score > bestScore) { bestScore = score; bestEnd = end; bestYaw = wanted; bestSide = Math.sign(angle); }
    }
    if (bestSide) this.lastSide = bestSide;
    this.lastLeap = kind;
    this.cooldown = lateral ? 6.0 : kind === "turnaround" ? 4.0 : 7.2;
    this.recentBlows = this.missed = this.threatTime = 0;
    return new ChimeraLeap(kind, start.clone(), bestEnd, yaw, bestYaw);
  }
}
