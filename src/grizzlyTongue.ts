import { MathUtils, type Object3D, Vector3, Vector4 } from "three";
import { grizzlySize } from "./grizzlyRig";

// The tongue of the grizzly never lies still. It rolls from cheek to cheek,
// feels along the teeth, and now and then comes out over them for the lips. The
// rules never look at it.
const { sin, max, exp, PI } = Math, { smootherstep: ease, clamp } = MathUtils;
const stiffness = 13, damping = .5;

export class GrizzlyTongue {
  // How far the tip is to one side, up and out, and how far it is rolled over.
  // See GRIZZLY_TONGUE in splats.ts.
  readonly reach = new Vector4();
  // How far the last part of it curls up.
  readonly curl = { value: 0 };
  private readonly aim = new Vector4();
  private readonly pace = new Vector4();
  private readonly at = new Vector3();
  private readonly was = new Vector3();
  private readonly speed = new Vector3();
  private readonly kick = new Vector3();
  private clock = 0;
  private fresh = true;
  constructor(private readonly jaw: Object3D) {}

  update(dt: number) {
    if (dt <= 0) return;
    const c = this.clock += dt, { aim, pace, reach } = this;
    const open = ease(-this.jaw.rotation.x, .10, .50);
    // A lick goes out at one corner and in at the other.
    const turn = c / 4.3, way = Math.floor(turn) % 2 ? 1 : -1, k = (turn % 1) * 4.3 / 1.7, lick = k < 1 ? sin(PI * k) ** .7 : 0;
    const roam = 1 - lick, swing = 2.3 * c + 1.1 * sin(.8 * c);
    aim.set(roam * .105 * sin(swing) + lick * way * .10 * Math.cos(PI * k), roam * (.050 + .045 * sin(1.7 * c + 1)) + lick * .070,
      roam * .018 * (1 + sin(1.3 * c)) + lick * .18, roam * 1.5 * sin(swing - .7) - lick * way * .7 * Math.cos(PI * k)).multiplyScalar(.12 + .88 * open);
    // It is heavy, and is left behind when the head is thrown about.
    this.jaw.getWorldPosition(this.at);
    this.kick.copy(this.speed);
    this.speed.subVectors(this.at, this.was).divideScalar(dt);
    this.was.copy(this.at);
    this.kick.sub(this.speed);
    if (this.fresh || this.kick.length() > 12) this.kick.set(0, 0, 0);
    this.fresh = false;
    this.kick.transformDirection(this.jaw.matrixWorld.clone().invert()).multiplyScalar(this.kick.length() ? .05 / grizzlySize : 0);
    pace.x += this.kick.x * 6;
    pace.y += this.kick.y * 4;
    const steps = max(1, Math.ceil(dt * 120)), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      pace.multiplyScalar(exp(-2 * damping * stiffness * h));
      for (const axis of ["x", "y", "z", "w"] as const) {
        pace[axis] += (aim[axis] - reach[axis]) * stiffness ** 2 * h;
        reach[axis] += pace[axis] * h;
      }
    }
    reach.x = clamp(reach.x, -.13, .13);
    reach.y = clamp(reach.y, -.01, .12 * open + .01);
    // Outside, the tip hangs over the lip.
    this.curl.value = open * (.040 * sin(3.1 * c) * roam - .6 * max(0, reach.z - .05));
  }
}
