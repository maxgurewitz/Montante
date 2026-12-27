import { MathUtils, Vector3 } from "three";

const { clamp, smootherstep } = MathUtils;
const up = new Vector3(0, 1, 0);
const signedAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export type SwordPosture = "idle" | "windup" | "cut" | "recovery";

// A single ballistic bound. Distance and yaw are committed at the crouch.
// Horizontal velocity ramps up on the ground and bleeds off on touchdown.
export type LeapKind = "retreat" | "sidestep" | "turnaround";

export class ChimeraLeap {
  readonly gather: number;
  readonly push = .12;
  readonly takeoff: number;
  readonly flight: number;
  readonly touchdown: number;
  readonly brake = .15;
  readonly finish: number;
  readonly speed: number;
  readonly direction: Vector3;
  readonly travelYaw: number;
  readonly localTravel: Vector3;
  readonly landingTravel: Vector3;
  readonly apex: number;
  readonly yawChange: number;

  constructor(readonly kind: LeapKind, readonly start: Vector3, readonly end: Vector3, readonly yaw: number, readonly landingYaw: number) {
    const lateral = kind === "sidestep";
    this.gather = lateral ? .23 : .32;
    this.takeoff = this.gather + this.push;
    const distance = start.distanceTo(end);
    this.direction = end.clone().sub(start).normalize();
    this.localTravel = this.direction.clone().applyAxisAngle(up, -yaw);
    this.travelYaw = Math.atan2(-this.direction.x, -this.direction.z);
    this.flight = lateral ? .39 + .018 * distance : (kind === "turnaround" ? .55 : .43) + Math.min(distance, 7) * .024;
    this.touchdown = this.takeoff + this.flight;
    this.finish = this.touchdown + (lateral ? .34 : .46);
    this.speed = distance / (.5 * this.push + this.flight + .5 * this.brake);
    this.apex = 29 * this.flight ** 2 / 8;
    const turn = signedAngle(landingYaw - yaw);
    this.yawChange = kind === "turnaround" ? turn : clamp(turn, -.94, .94);
    this.landingTravel = kind === "turnaround"
      ? this.direction.clone().applyAxisAngle(up, -landingYaw) : this.localTravel;
  }

  distance(t: number) {
    const push = clamp(t - this.gather, 0, this.push);
    const flight = clamp(t - this.takeoff, 0, this.flight);
    const brake = clamp(t - this.touchdown, 0, this.brake);
    return this.speed * (.5 * push * push / this.push + flight + brake * (1 - .5 * brake / this.brake));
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

export class ChimeraTactics {
  private previous?: Vector3;
  private readonly velocity = new Vector3();
  private readonly step = new Vector3();
  private recentBlows = 0;
  private missed = 0;
  private threatTime = 0;
  private rearTime = 0;
  get needsTurnaround() { return this.rearTime >= .24 && (this.lastLeap !== "turnaround" || this.cooldown <= 0); }
  private cooldown = 0;
  private lastSide = 0;
  private lastLeap?: LeapKind;
  private closingSpeed = 0;
  private chargeCooldown = 0;
  private consecutiveBites = 0;
  get seekClaws() { return this.consecutiveBites >= 2; }
  attackReleased(lionBite: boolean) {
    this.consecutiveBites = lionBite ? this.consecutiveBites + 1 : 0;
  }
  get chargeReady() { return this.chargeCooldown <= 0; }
  chargeCommitted() { this.chargeCooldown = 10.5; }
  circlingSpeed = 0;

  observe(dt: number, player: Vector3, boss: Vector3, posture: SwordPosture, exposedRear: boolean, playerYaw?: number) {
    if (dt <= 0) return;
    this.rearTime = exposedRear ? this.rearTime + dt : 0;
    if (this.previous) {
      this.step.subVectors(player, this.previous).setY(0);
      // Fixture resets and teleports are discontinuities, not sprint velocity.
      if (this.step.length() > Math.max(.9, 26 * dt)) this.velocity.set(0, 0, 0);
      else this.velocity.lerp(this.step.multiplyScalar(1 / dt), -Math.expm1(-6 * dt));
      this.previous.copy(player);
    } else this.previous = player.clone();

    this.step.subVectors(boss, player).setY(0);
    const range = this.step.length();
    this.step.divideScalar(range || 1);
    this.closingSpeed = this.velocity.dot(this.step);
    this.circlingSpeed = Math.abs(this.step.x * this.velocity.z - this.step.z * this.velocity.x);
    const facingBoss = playerYaw === undefined || -Math.sin(playerYaw) * this.step.x - Math.cos(playerYaw) * this.step.z > .25;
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
