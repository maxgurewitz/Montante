import * as T from "three";
import { humanFit } from "./humanFit";
import { cloud, type Splat } from "./splats";
import { groundY } from "./world";

const down = new T.Vector3(0, -1, 0);
const up = new T.Vector3(0, 1, 0);
const tetherLength = .235;
const bundleRadius = .14;

function braid(pieces: Splat[], start: T.Vector3, end: T.Vector3, radius: number) {
  const axis=end.clone().sub(start), length=axis.length();
  const turn=new T.Quaternion().setFromUnitVectors(up,axis.normalize());
  const steps=Math.ceil(length/.007);
  for(let i=0;i<=steps;i++){
    const t=i/steps, angle=length*t*220;
    for(const side of [-1,1]){
      const p=new T.Vector3(side*radius*Math.cos(angle),length*t,side*radius*Math.sin(angle));
      pieces.push({p:p.applyQuaternion(turn).add(start).toArray(),s:[radius*1.4,.007,radius*1.4],
        q:turn,c:side>0 ? 0xac9067 : 0x72583c,rough:.92});
    }
  }
}

function grenadeBundle(shell: T.Mesh) {
  const bundle=new T.Group(), bindings:Splat[]=[], pots:T.Mesh[]=[];
  const knot=new T.Vector3(0,.132,0);
  braid(bindings,new T.Vector3(0,tetherLength,0),knot,.0055);
  // Two close turns cinch the four short neck ties to the single suspension cord.
  for(let i=0;i<32;i++){
    const a=i*Math.PI/8;
    bindings.push({p:[.010*Math.cos(a),knot.y+.004-i*.00035,.010*Math.sin(a)],
      s:[.005,.004,.005],c:0x967751,rough:.93});
  }
  for(const [x,y,z,yaw] of [[.035,.024,-.050,.7],[.033,.014,.052,-1.4],
    [-.058,0,-.018,-2.1],[-.041,-.057,.061,1.8]]){
    const pot=shell.clone();
    pot.position.set(x,y,z);
    pot.scale.multiplyScalar(.75);
    pot.quaternion.setFromUnitVectors(up,new T.Vector3(-x*.8,.18,-z*.7).normalize());
    pot.rotateY(yaw);
    bundle.add(pot);pots.push(pot);
    const neck=new T.Vector3(0,.115*pot.scale.y,0).applyQuaternion(pot.quaternion).add(pot.position);
    const nearKnot=knot.clone().sub(neck).applyQuaternion(pot.quaternion.clone().invert());
    const first=Math.atan2(nearKnot.z,nearKnot.x);
    for(let i=0;i<=24;i++){
      const a=first+i*Math.PI/6;
      const p=new T.Vector3(.016*Math.cos(a),.004-i*.00031,.016*Math.sin(a)).applyQuaternion(pot.quaternion).add(neck);
      bindings.push({p:p.toArray(),s:[.0045,.004,.0045],c:0x9f8057,rough:.9});
      if(i===0)braid(bindings,knot,p,.0032);
    }
  }
  const cords=cloud(bindings);
  bundle.add(cords);
  bundle.name="Grenade bundle";
  bundle.position.y=-tetherLength;
  return {bundle,pots,cords};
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
  readonly hanger = new T.Group();
  readonly pots:T.Mesh[];
  readonly cords:T.Mesh;
  readonly loop:T.Mesh;
  private initialized = false;
  private readonly frame = new T.Quaternion();
  private readonly delta = new T.Vector3();
  private readonly anchor = new T.Vector3();
  private readonly lastAnchor = new T.Vector3();
  private readonly mount = new T.Vector3();
  private readonly mountVelocity = new T.Vector3();
  private readonly normal = new T.Vector3();
  private readonly lastNormal = new T.Vector3();
  private readonly stepNormal = new T.Vector3();
  private readonly bob = new T.Vector3();
  private readonly lastBob = new T.Vector3();
  private readonly velocity = new T.Vector3();
  private readonly thighTop = new T.Vector3();
  private readonly thighAxis = new T.Vector3();
  private readonly lastThighTop = new T.Vector3();
  private readonly lastThighAxis = new T.Vector3();
  private readonly stepThighTop = new T.Vector3();
  private readonly stepThighAxis = new T.Vector3();
  private readonly closest = new T.Vector3();

  constructor(shell: T.Mesh, private readonly thigh?: T.Object3D) {
    super();
    this.hanger.name="Grenade hanger";
    this.hanger.position.set(-.242,.099,.012);
    const {bundle,pots,cords}=grenadeBundle(shell);
    this.pots=pots;this.cords=cords;this.hanger.add(bundle);
    const fitting:Splat[]=[];
    for(let i=0;i<20;i++){
      const a=i*Math.PI/10, p=this.hanger.position;
      fitting.push({p:[p.x,p.y+.019*(1-Math.cos(a)),p.z+.017*Math.sin(a)],
        s:[.006,.006,.006],c:0x9f8053,m:.67});
    }
    this.loop=cloud(fitting);
    this.add(this.loop,this.hanger);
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
    this.anchor.copy(this.hanger.position).applyMatrix4(this.matrixWorld);
    this.normal.set(-1,0,0).applyQuaternion(this.frame);
    const reset = !this.initialized || dt > .25 || this.lastAnchor.distanceTo(this.anchor) > 1 + 16*dt;
    if (this.thigh) {
      this.thigh.updateWorldMatrix(true, false);
      this.thighTop.setFromMatrixPosition(this.thigh.matrixWorld);
      this.thighAxis.set(0,-humanFit.thigh,0).applyMatrix4(this.thigh.matrixWorld).sub(this.thighTop);
    }
    if (reset) {
      this.lastAnchor.copy(this.anchor);
      this.lastNormal.copy(this.normal);
      this.lastThighTop.copy(this.thighTop);
      this.lastThighAxis.copy(this.thighAxis);
      this.bob.copy(this.anchor).addScaledVector(down,tetherLength);
      this.velocity.set(0,0,0);
    }
    this.mountVelocity.subVectors(this.anchor,this.lastAnchor).multiplyScalar(reset ? 0 : 1/dt);
    // The tied load shares one center of mass. Braking or turning moves the hip ahead of it.
    const steps = reset ? 1 : Math.ceil(dt*120), h = reset ? 0 : dt/steps;
    const damping = -Math.expm1(-3.6*h);
    for (let step = 1; step <= steps; step++) {
      const t = step/steps;
      this.mount.lerpVectors(this.lastAnchor,this.anchor,t);
      this.stepNormal.lerpVectors(this.lastNormal,this.normal,t).normalize();
      this.stepThighTop.lerpVectors(this.lastThighTop,this.thighTop,t);
      this.stepThighAxis.lerpVectors(this.lastThighAxis,this.thighAxis,t);
      const thighLengthSq = this.stepThighAxis.lengthSq();
      this.lastBob.copy(this.bob);
      this.velocity.lerp(this.mountVelocity,damping);
      this.velocity.y -= 9.81*h;
      this.bob.addScaledVector(this.velocity,h);
      for(let pass=0;pass<3;pass++){
        if (thighLengthSq > 1e-8) {
          this.delta.subVectors(this.bob,this.stepThighTop);
          const along=T.MathUtils.clamp(this.delta.dot(this.stepThighAxis)/thighLengthSq,0,1);
          this.closest.copy(this.stepThighTop).addScaledVector(this.stepThighAxis,along);
          this.delta.subVectors(this.bob,this.closest);
          const clearance=.115+bundleRadius;
          if(this.delta.lengthSq()<clearance**2){
            if(this.delta.lengthSq()<1e-10)this.delta.copy(this.stepNormal);
            this.bob.copy(this.closest).add(this.delta.setLength(clearance));
          }
        }
        this.delta.subVectors(this.bob,this.mount).normalize();
        limitDirection(this.delta,this.stepNormal,.32);
        const floor=(groundY+bundleRadius-this.mount.y)/tetherLength;
        if(floor>-1)limitDirection(this.delta,up,Math.min(1,floor));
        this.bob.copy(this.mount).addScaledVector(this.delta,tetherLength);
      }
      if(h>0)this.velocity.subVectors(this.bob,this.lastBob).multiplyScalar(1/h);
    }
    this.delta.subVectors(this.bob,this.anchor).normalize().applyQuaternion(this.frame.invert());
    this.hanger.quaternion.setFromUnitVectors(down,this.delta);
    this.lastAnchor.copy(this.anchor);
    this.lastNormal.copy(this.normal);
    this.lastThighTop.copy(this.thighTop);
    this.lastThighAxis.copy(this.thighAxis);
    this.initialized = true;
  }
}
