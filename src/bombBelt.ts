import * as T from "three";
import { humanFit } from "./humanFit";
import { cloud, type Splat } from "./splats";
import { groundY } from "./world";

const down = new T.Vector3(0, -1, 0);
const up = new T.Vector3(0, 1, 0);
const shellRadius = .052;

function knottedCord(length: number) {
  const pieces: Splat[] = [];
  const neck = length - .055;
  // Two plies meet a binding around the neck of the grenade.
  const stitches = Math.ceil(neck / .009);
  for (let i = 0; i <= stitches; i++) {
    const t = i / stitches, angle = neck * t * 155;
    for (const side of [-1, 1]) {
      pieces.push({p:[side*.004*Math.cos(angle), -neck*t, side*.004*Math.sin(angle)],
        s:[.006,.010,.006], c:side > 0 ? 0xb19568 : 0x68543b, rough:.91});
    }
  }
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 6;
    pieces.push({p:[.017*Math.cos(a), -neck+.004-i*.00036, .017*Math.sin(a)],
      s:[.007,.005,.007], c:0xa2855d, rough:.87});
  }
  return cloud(pieces);
}

// Keep a unit tether direction on the outside of a contact plane without stretching the cord.
function limitDirection(dir: T.Vector3, normal: T.Vector3, minimum: number) {
  const cosine = dir.dot(normal);
  if (cosine >= minimum) return;
  dir.addScaledVector(normal, -cosine);
  if (dir.lengthSq() < 1e-10) {
    dir.set(0, 0, 1);
    dir.addScaledVector(normal, -dir.dot(normal));
    if (dir.lengthSq() < 1e-10) dir.set(1, 0, 0);
  }
  dir.setLength(Math.sqrt(1 - minimum * minimum)).addScaledVector(normal, minimum);
}

export class BombBelt extends T.Group {
  private readonly pendants;
  private initialized = false;
  private readonly frame = new T.Quaternion();
  private readonly inverse = new T.Quaternion();
  private readonly delta = new T.Vector3();
  private readonly thighTop = new T.Vector3();
  private readonly thighAxis = new T.Vector3();
  private readonly lastThighTop = new T.Vector3();
  private readonly lastThighAxis = new T.Vector3();
  private readonly stepThighTop = new T.Vector3();
  private readonly stepThighAxis = new T.Vector3();
  private readonly closest = new T.Vector3();

  constructor(shell: T.Mesh, private readonly thigh?: T.Object3D) {
    super();
    const fittings: Splat[] = [];
    // Four separate rings follow the belt from the front to the back of the left hip.
    this.pendants = [[-.99,.205],[-.31,.265],[.34,.197],[1.00,.24]].map(([angle,length]) => {
      const pivot = new T.Group();
      pivot.position.set(-.242*Math.cos(angle), .099, .177*Math.sin(angle));
      const outward = new T.Vector3(-Math.cos(angle)/.242, 0, Math.sin(angle)/.177).normalize();
      const tangent = new T.Vector3(outward.z, 0, -outward.x);
      for (let i = 0; i < 16; i++) {
        const a = i * Math.PI / 8;
        const point = pivot.position.clone().addScaledVector(tangent, .016*Math.sin(a));
        point.y += .019*(1-Math.cos(a));
        fittings.push({p:[point.x,point.y,point.z], s:[.006,.006,.006], c:0x9f8053, m:.67});
      }
      const carried = shell.clone();
      carried.position.y = -length;
      carried.rotation.y = angle + .65;
      carried.scale.multiplyScalar(.75);
      pivot.name = "Grenade cord";
      pivot.add(knottedCord(length), carried);
      this.add(pivot);
      return {pivot, length, outward, normal:new T.Vector3(), lastNormal:new T.Vector3(),
        stepNormal:new T.Vector3(), anchor:new T.Vector3(),
        lastAnchor:new T.Vector3(), mount:new T.Vector3(), mountVelocity:new T.Vector3(),
        bob:new T.Vector3(), lastBob:new T.Vector3(), velocity:new T.Vector3()};
    });
    this.add(cloud(fittings));
  }

  reset() { this.visible = this.initialized = false; }

  equip() {
    this.visible = true;
    this.update(0);
  }

  update(dt: number) {
    if (!this.visible || (dt <= 0 && this.initialized)) return;
    this.updateWorldMatrix(true, false);
    this.getWorldQuaternion(this.frame);
    this.inverse.copy(this.frame).invert();
    let reset = !this.initialized || dt > .25;
    for (const p of this.pendants) {
      p.anchor.copy(p.pivot.position).applyMatrix4(this.matrixWorld);
      p.normal.copy(p.outward).applyQuaternion(this.frame);
      if (p.lastAnchor.distanceTo(p.anchor) > 1 + 16*dt) reset = true;
    }
    if (this.thigh) {
      this.thigh.updateWorldMatrix(true, false);
      this.thighTop.setFromMatrixPosition(this.thigh.matrixWorld);
      this.thighAxis.set(0,-humanFit.thigh,0).applyMatrix4(this.thigh.matrixWorld).sub(this.thighTop);
      if (reset) {
        this.lastThighTop.copy(this.thighTop);
        this.lastThighAxis.copy(this.thighAxis);
      }
    }
    for (const p of this.pendants) {
      if (reset) {
        p.lastAnchor.copy(p.anchor);
        p.lastNormal.copy(p.normal);
        p.bob.copy(p.anchor).addScaledVector(down, p.length);
        p.velocity.set(0,0,0);
      }
      p.mountVelocity.subVectors(p.anchor, p.lastAnchor).multiplyScalar(reset ? 0 : 1/dt);
    }
    // Integrate in world space so a braking or turning hip can move ahead of its load.
    const steps = reset ? 1 : Math.ceil(dt*120), h = reset ? 0 : dt/steps;
    const damping = -Math.expm1(-3.6*h);
    for (let step = 1; step <= steps; step++) {
      const t = step/steps;
      this.stepThighTop.lerpVectors(this.lastThighTop, this.thighTop, t);
      this.stepThighAxis.lerpVectors(this.lastThighAxis, this.thighAxis, t);
      const thighLengthSq = this.stepThighAxis.lengthSq();
      for (const p of this.pendants) {
        p.mount.lerpVectors(p.lastAnchor, p.anchor, t);
        p.stepNormal.lerpVectors(p.lastNormal, p.normal, t).normalize();
        p.lastBob.copy(p.bob);
        p.velocity.lerp(p.mountVelocity, damping);
        p.velocity.y -= 9.81*h;
        p.bob.addScaledVector(p.velocity, h);
      }
      // Alternate shell contacts with the taut cord constraint when the cluster bunches up.
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < this.pendants.length; i++) {
          const p = this.pendants[i];
          for (let j = 0; j < i; j++) {
            const q = this.pendants[j];
            this.delta.subVectors(p.bob, q.bob);
            const gap = this.delta.length();
            if (gap > 1e-8 && gap < 2*shellRadius) {
              this.delta.multiplyScalar((shellRadius - .5*gap)/gap);
              p.bob.add(this.delta); q.bob.sub(this.delta);
            }
          }
        }
        for (const p of this.pendants) {
          if (thighLengthSq > 1e-8) {
            this.delta.subVectors(p.bob, this.stepThighTop);
            const along = T.MathUtils.clamp(this.delta.dot(this.stepThighAxis)/thighLengthSq, 0, 1);
            this.closest.copy(this.stepThighTop).addScaledVector(this.stepThighAxis, along);
            this.delta.subVectors(p.bob, this.closest);
            if (this.delta.lengthSq() < .17**2) p.bob.copy(this.closest).add(this.delta.setLength(.17));
          }
          this.delta.subVectors(p.bob, p.mount).normalize();
          limitDirection(this.delta, p.stepNormal, .32);
          const floor = (groundY + shellRadius - p.mount.y)/p.length;
          if (floor > -1) limitDirection(this.delta, up, Math.min(1,floor));
          p.bob.copy(p.mount).addScaledVector(this.delta, p.length);
        }
      }
      if (h > 0) for (const p of this.pendants) p.velocity.subVectors(p.bob, p.lastBob).multiplyScalar(1/h);
    }
    for (const p of this.pendants) {
      this.delta.subVectors(p.bob, p.anchor).normalize().applyQuaternion(this.inverse);
      p.pivot.quaternion.setFromUnitVectors(down, this.delta);
      p.lastAnchor.copy(p.anchor);
      p.lastNormal.copy(p.normal);
    }
    this.lastThighTop.copy(this.thighTop);
    this.lastThighAxis.copy(this.thighAxis);
    this.initialized = true;
  }
}
