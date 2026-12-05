import { MathUtils, Vector2, Vector3, type Object3D } from "three";
import { humanFit } from "./humanFit";
import { sprintSpeed } from "./motion";

export abstract class StumbleSteps {
  constructor(private readonly contacts: readonly number[], private readonly stepHeight: number) {}
  abstract distance(t: number): number;
  private footprints: { foot: number; from: Vector3; to: Vector3; start: number; end: number }[] = [];
  readonly ankles = [new Vector3(), new Vector3()];
  get planted() { return this.footprints.length > 0; }

  protected footTarget(root: Object3D, direction: Vector2, distance: number, lateral: number) {
    const yaw = root.rotation.y;
    return new Vector3(root.position.x + direction.x*distance + Math.cos(yaw)*lateral,
      humanFit.ankleY, root.position.z + direction.y*distance - Math.sin(yaw)*lateral);
  }

  plant(root: Object3D, direction: Vector2, first: number) {
    const previous = ["foot-left", "foot-right"].map(name => root.getObjectByName(name)!.getWorldPosition(new Vector3()));
    for (const [i, end] of this.contacts.entries()) {
      const foot = (first + i) % 2;
      const midStance = (end + (this.contacts[i + 1] ?? 1)) / 2;
      const d = this.distance(midStance);
      const to = this.footTarget(root, direction, d, foot ? .17 : -.17);
      this.footprints.push({ foot, from: previous[foot], to, start: this.contacts[i - 1] ?? 0, end });
      previous[foot] = to;
    }
  }

  touchdown(previous: number, now: number) {
    return this.footprints.find(step => previous < step.end && step.end <= now)?.foot;
  }

  // Each ankle stays at its world contact until the opposite boot catches
  // the weight. The final short step gathers the trailing foot under the hips.
  feet(t: number, root: Object3D) {
    const step = this.footprints.find(s => t < s.end) ?? this.footprints[this.footprints.length - 1];
    const u = MathUtils.clamp((t - step.start) / (step.end - step.start), 0, 1);
    const lift = Math.sin(Math.PI * u);
    const other = 1 - step.foot;
    const index = this.footprints.indexOf(step);
    this.ankles[other].copy(index ? this.footprints[index - 1].to : this.footprints[1].from);
    this.ankles[step.foot].lerpVectors(step.from, step.to, MathUtils.smoothstep(u, 0, 1));
    this.ankles[step.foot].y += this.stepHeight * (1 - .32 * index / (this.contacts.length - 1)) * lift;
    for (const ankle of this.ankles) root.worldToLocal(ankle);
    return { ankles: this.ankles, foot: step.foot, lift, weight: 1 - MathUtils.smootherstep(t, .82, 1) };
  }
}

// A shallow hit skips off the bark. On a square hit the runner first steps
// sideways along the rounded trunk, then leaves it on a forward diagonal.
export class ObstacleStumble extends StumbleSteps {
  readonly duration: number;
  readonly strength: number;
  readonly entrySpeed: number;
  readonly heading = new Vector2();
  private readonly offset = new Vector2();
  private readonly delta = new Vector2();
  private traveled = 0;
  private catchSpeed: number;
  private readonly exitFraction: number;
  private readonly arcAngle: number;
  private readonly releaseAngle: number;

  private constructor(private readonly normal: Vector2, private readonly tangent: Vector2,
    private readonly radius: number, speed: number, incidence: number, surfaceVelocity?: Vector2) {
    const strength = MathUtils.clamp(speed * incidence / sprintSpeed, 0, 1);
    super([.38, .82], .065 + .115 * strength);
    this.strength = .18 + .78 * strength;
    this.duration = .28 + .16 * incidence;
    this.entrySpeed = speed * (.96 - .34 * incidence);
    this.exitFraction = .82 - .42 * incidence;

    const approachAngle = Math.asin(incidence);
    // Nearly tangential hits mirror their small incident angle. Steeper ones
    // round the surface until they can depart within 43 degrees of the run.
    const maxDeflection = .75;
    const deflection = maxDeflection * Math.tanh(2*approachAngle/maxDeflection);
    this.arcAngle = Math.max(0, approachAngle - deflection);
    this.releaseAngle = deflection - approachAngle;
    this.sample(0, this.offset, this.heading);
    if (surfaceVelocity && surfaceVelocity.dot(normal) > 0) {
      // The catch leaves a moving shoulder with its surface velocity plus
      // the runner's tangential rebound, both expressed in world space.
      this.heading.multiplyScalar(this.entrySpeed).add(surfaceVelocity);
      this.entrySpeed = this.heading.length();
      this.arcAngle = 0;
      this.releaseAngle = Math.atan2(this.heading.dot(normal), this.heading.dot(tangent));
      this.sample(0, this.offset, this.heading);
    }
    this.catchSpeed = this.entrySpeed;
  }

  static fromImpact(incoming: Vector2, normal: Vector2, radius: number, steering?: Vector2, surfaceVelocity?: Vector2) {
    const inward = -incoming.dot(normal);
    if (inward < .55) return;
    const speed = incoming.length();
    const tangent = new Vector2(normal.y, -normal.x);
    const along = incoming.dot(tangent)/speed;
    // Off-centre contact picks the struck side. An exactly centred approach
    // follows lateral stick intent, or the runner's right if there is none.
    const left = Math.abs(along) > 1e-6 ? along < 0 : (steering?.dot(tangent) ?? 0) < -.05;
    if (left) tangent.negate();
    return new ObstacleStumble(normal, tangent, radius, speed, Math.min(1,inward/speed), surfaceVelocity);
  }

  private sample(distance: number, offset: Vector2, heading: Vector2) {
    const arcLength = this.radius * this.arcAngle;
    const turn = Math.min(distance, arcLength) / this.radius;
    offset.copy(this.normal).multiplyScalar(this.radius*(Math.cos(turn)-1))
      .addScaledVector(this.tangent,this.radius*Math.sin(turn));
    // Negative angles curl toward the original line of travel. Positive
    // release angles give a grazing hit a small outward impulse.
    const angle = distance < arcLength ? -turn : this.releaseAngle;
    heading.copy(this.tangent).multiplyScalar(Math.cos(angle)).addScaledVector(this.normal,Math.sin(angle));
    if (distance > arcLength) offset.addScaledVector(heading, distance-arcLength);
  }

  advance(distance: number) {
    this.delta.copy(this.offset).negate();
    this.traveled += distance;
    this.sample(this.traveled, this.offset, this.heading);
    return this.delta.add(this.offset);
  }

  protected override footTarget(root: Object3D, _direction: Vector2, distance: number, lateral: number) {
    const offset = new Vector2(), heading = new Vector2();
    this.sample(this.traveled+distance,offset,heading);
    offset.sub(this.offset);
    return new Vector3(root.position.x + offset.x - heading.y*lateral, humanFit.ankleY,
      root.position.z + offset.y + heading.x*lateral);
  }

  startCatch(root: Object3D, first: number, speed = this.entrySpeed) {
    // An airborne rebound has already slowed by the time the first boot plants.
    this.catchSpeed = Math.min(speed, this.entrySpeed);
    this.plant(root, this.heading, first);
  }

  speedAt(t: number) {
    const left = 1 - MathUtils.clamp(t, 0, 1);
    return this.catchSpeed * (this.exitFraction + (1 - this.exitFraction) * left * left);
  }

  distance(t: number) {
    const u = MathUtils.clamp(t, 0, 1);
    return this.catchSpeed * this.duration * (this.exitFraction * u + (1 - this.exitFraction) * (1 - (1-u)**3) / 3);
  }
}
