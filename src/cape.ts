import * as T from "three";
import { ClothGrid } from "./clothGrid";
import { groundY } from "./world";

const columns = 5,
  rows = 8,
  step = 1 / 120;
const clamp = T.MathUtils.clamp;
// Whatever hangs from a fighter's shoulders.
export interface Drape {
  readonly bones: T.Matrix4[];
  update(time: number, run?: number, glide?: number, roll?: number): void;
  // Moves a point at rest to where the cloth has it now. Some cloths keep a chart of where each sample is sewn.
  sample(p: T.Vector3, chart?: T.Vector2): T.Vector3;
}
// The fitted splats keep their authored folds. This smaller cloth carries
// them in world space, with only the collar row fixed to the animated body.
export class CapeCloth implements Drape {
  private readonly grid=new ClothGrid(columns,rows,(s,t)=>{
    const u=2*s-1;
    return new T.Vector3(u*(.18+.2*t)-.11*t*t,.018-1.14*t,.08+.3*t+.09*t*t);
  });
  // Open into a swept fan. The outer primaries reach sideways and sit
  // higher than the longer train down the middle. Both share the sewn yoke.
  private readonly fan = this.grid.rest.map((_, i) => {
    const u = 2*(i%columns)/(columns-1)-1, t = Math.floor(i/columns)/(rows-1);
    return new T.Vector3(
      u*(.18+.95*Math.sin(t*Math.PI*.55))-.035*t*t,
      .018-t*(.46-.31*u*u)+.11*Math.sin(Math.PI*t)*(1-u*u),
      .08+t*(1.21-.52*u*u),
    );
  });
  private readonly shape = this.grid.rest.map(p => p.clone());
  private spread = 0;
  private collarStep = new T.Vector3();
  readonly bones=this.grid.bones;
  private previousTime = NaN;
  private remainder = 0;
  private anchor = new T.Vector3();
  private lastAnchor = new T.Vector3();
  private scratch = new T.Vector3();
  private inverse = new T.Matrix4();
  private material: T.ShaderMaterial;
  private readonly capsules: { a: T.Vector3; b: T.Vector3; r: number }[] = [];
  constructor(
    private node: T.Group,
    private ends: [T.Object3D, T.Object3D, number][],
  ) {
    this.capsules = ends.map(() => ({
      a: new T.Vector3(),
      b: new T.Vector3(),
      r: 0,
    }));
    const mesh = node.children[0] as T.Mesh;
    const base = mesh.material as T.ShaderMaterial;
    this.material = base.clone();
    this.material.defines = { ...base.defines, CAPE_CLOTH: 1 };
    this.material.uniforms.brazierCenters = base.uniforms.brazierCenters;
    this.material.uniforms.capeBones = { value: this.bones };
    mesh.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.material = this.material;
        o.frustumCulled = false;
      }
    });
  }
  private vx = new T.Vector3();
  private vy = new T.Vector3();
  private collide(p: T.Vector3) {
    for (const c of this.capsules) {
      const line = this.vx.subVectors(c.b, c.a),
        diff = this.vy.subVectors(p, c.a);
      diff.addScaledVector(
        line,
        -clamp(diff.dot(line) / Math.max(0.00001, line.lengthSq()), 0, 1),
      );
      const len = diff.length();
      if (len < c.r && len > 0.00001)
        p.addScaledVector(diff, (c.r - len) / len);
    }
    p.y = Math.max(p.y, groundY + 0.035);
  }
  update(time: number, run = 0, glide = 0, roll = 0) {
    this.node.updateWorldMatrix(true, false);
    this.inverse.copy(this.node.matrixWorld).invert();
    this.anchor.setFromMatrixPosition(this.node.matrixWorld);
    const dt = time - this.previousTime;
    this.previousTime = time;
    const reset =
      !Number.isFinite(dt) ||
      dt < 0 ||
      time === 0 ||
      dt > 0.2 ||
      this.anchor.distanceToSquared(this.lastAnchor) > 4;
    let spread = reset ? glide : T.MathUtils.lerp(this.spread,glide,-Math.expm1(-18*dt));
    if (Math.abs(spread-glide)<.001) spread=glide;
    if (spread !== this.spread) {
      this.spread=spread;
      for (let i=0;i<this.shape.length;i++)
        this.shape[i].lerpVectors(this.grid.rest[i],this.fan[i],spread);
      this.grid.setLinkLengths(this.shape);
    }
    if (reset) {
      this.grid.reset(this.node.matrixWorld,this.shape);
      this.remainder = 0;
    } else {
      this.remainder += dt;
      for (let i = 0; i < this.ends.length; i++) {
        const [a, b, r] = this.ends[i],
          cap = this.capsules[i];
        a.getWorldPosition(cap.a);
        b.getWorldPosition(cap.b);
        cap.r = r;
      }
      const slipstream = T.MathUtils.smoothstep(run,.36,.94);
      // Rolling onto the shoulders traps the train against the back.
      // Carry the fabric over with the spine, then let gravity take over
      // as the torso straightens. Damp the energy from the rapid rotation.
      const wrap = T.MathUtils.smoothstep(roll,.16,.42)*(1-T.MathUtils.smoothstep(roll,.78,1));
      const fold=wrap*(1-T.MathUtils.smoothstep(roll,.59,.86));
      const chin = this.capsules[0].b.y;
      this.collarStep.subVectors(this.anchor,this.lastAnchor).multiplyScalar(dt>0 ? step/dt : 0);
      while (this.remainder >= step) {
        this.remainder -= step;
        for (let i = 0; i < this.grid.pos.length; i++) {
          const p = this.grid.pos[i],
            previous = this.grid.prev[i];
          const target = this.scratch.copy(this.shape[i]);
          if(fold){
            // The loose end spills to the free side rather than standing
            // straight up when the back is upside down.
            const hem=fold*(Math.floor(i/columns)/(rows-1))**2;
            target.x-=.68*hem;
            target.y+=.57*hem;
          }
          target.applyMatrix4(this.node.matrixWorld);
          if (i < columns) {
            p.copy(target);
            previous.copy(p);
            continue;
          }
          // Air resistance slows the cloth in world space. The weak restoring
          // force represents bending stiffness in the folded heavy fabric.
          const vel = this.vx.subVectors(p, previous).multiplyScalar(0.978-.16*wrap);
          if (spread) vel.lerp(this.collarStep,.075*spread);
          previous.copy(p);
          p.add(vel);
          p.addScaledVector(target.sub(p), (9+155*spread+1350*wrap) * step * step);
          p.y -= 9.81 * step * step;
        }
        for (let pass = 0; pass < 5; pass++) {
          this.grid.constrain();
          for (let i = columns; i < this.grid.pos.length; i++) {
            const p = this.grid.pos[i], lower = Math.floor(i/columns)/(rows-1);
            const ceiling = chin-.052-.12*lower;
            if (p.y>ceiling) p.y-=(p.y-ceiling)*slipstream;
            this.collide(p);
            // Resolve in the pitched backplate's frame after the wind pushes
            // the cloth down. Even a fold from the hem can swing into the ribs.
            const local = this.scratch.copy(p).applyMatrix4(this.inverse);
            // The outer folds and flight feathers extend beyond their simulated
            // knots. Leave room for that overhang when the train sweeps sideways.
            const overhang=.18*lower;
            const overBack = (1-T.MathUtils.smoothstep(Math.abs(local.x)-overhang,.17,.26))
              * T.MathUtils.smoothstep(local.y+overhang,-.60,-.43) * (1-T.MathUtils.smoothstep(local.y,.11,.19));
            const clearance = Math.max(i<columns*3 ? this.grid.rest[i].z-.022 : -Infinity,
              .075+.037*T.MathUtils.smoothstep(local.y,-.36,-.08)
              +.028*(1-T.MathUtils.smoothstep(local.y,-.42,-.30)));
            if (local.z<clearance && overBack>0) {
              local.z=T.MathUtils.lerp(local.z,clearance,overBack);
              p.copy(local).applyMatrix4(this.node.matrixWorld);
              if (roll>0) p.y=Math.max(p.y,groundY+.035);
            }
          }
        }
      }
    }
    this.lastAnchor.copy(this.anchor);
    this.grid.updateBones(this.inverse,this.spread);
  }
  sample(p: T.Vector3) {
    const freedom = T.MathUtils.smoothstep(-p.y,.025,.23);
    const t = clamp((0.018 - p.y) / 1.14, 0, 1),
      x = clamp(((p.x + 0.11 * t * t) / (0.18 + 0.2 * t) + 1) * 2, 0, 4),
      y = t * 7;
    const i = Math.min(3, Math.floor(x)),
      j = Math.min(6, Math.floor(y)),
      dx = x - i,
      dy = y - j;
    const src = this.vx.copy(p);
    p.set(0, 0, 0);
    for (let v = 0; v < 2; v++)
      for (let u = 0; u < 2; u++)
        p.addScaledVector(
          this.scratch.copy(src).applyMatrix4(this.bones[(j + v) * 5 + i + u]),
          (u ? dx : 1 - dx) * (v ? dy : 1 - dy),
        );
    return p.lerp(src,1-freedom);
  }
  dispose() {
    this.material.dispose();
  }
}
