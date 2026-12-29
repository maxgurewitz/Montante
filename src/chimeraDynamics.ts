import * as T from "three";
import { type Columns, drop, fixed, flag, group, list, num, push, quat, table, tiny, vec3 } from "./rules/columns";
import type { Joint } from "./skeleton";
import type { Skin } from "./skin";

const vec = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
type Collision = (point:T.Vector3, index:number) => void;

// World-space particles retain their velocity when the parent accelerates or
// stops. Interpolate moving anchors across substeps and solve link distances
// after integration. Each chain supplies its own muscle strength and contacts.
//
// What a chain remembers from one tick to the next is these columns. The rules
// keep them in a component. Hair, which only the screen moves, leaves them out
// and gets a small table of its own.
export const chainOf = (links: number) => ({
  points: fixed(vec3(), links + 1), velocities: fixed(vec3(), links + 1), lastGoals: fixed(vec3(), links + 1), ready: flag(),
});
type Chain = Columns<ReturnType<typeof chainOf>>;
export class SecondaryChain {
  readonly goals:T.Vector3[];
  // Row `e` of the columns: one point more than there are links.
  readonly points:T.Vector3[];
  readonly velocities:T.Vector3[];
  readonly lastGoals:T.Vector3[];
  private readonly before:T.Vector3[];
  private readonly interpolated:T.Vector3[];
  private readonly delta=vec();
  protected applyImpulses?(step:number):void;
  readonly weights:number[];
  readonly drive:number[];
  readonly travel:number[];
  minBendDot=-1;
  relativeSpeedLimit=Infinity;
  dampWithAnchor=false;
  private readonly anchorVelocity=vec();

  constructor(readonly lengths:ArrayLike<number>, private readonly chain:Chain=table(group(chainOf(lengths.length)),1), protected readonly e=0) {
    const count=lengths.length+1, vectors=()=>Array.from({length:count},()=>vec());
    this.points=chain.points.each(e,count); this.velocities=chain.velocities.each(e,count); this.lastGoals=chain.lastGoals.each(e,count);
    this.goals=vectors(); this.before=vectors(); this.interpolated=vectors();
    this.weights=this.points.map((_,i)=>i===0 ? 0 : 1);
    this.drive=this.points.map(()=>1);
    this.travel=this.points.map(()=>Infinity);
  }

  reset() {
    this.points.forEach((p,i)=>{
      p.copy(this.goals[i]);
      this.lastGoals[i].copy(p);
      this.velocities[i].set(0,0,0);
    });
    this.chain.ready[this.e]=1;
  }

  advance(dt:number, stiffness:number, drag:number, gravity:number, collide?:Collision) {
    if(!this.chain.ready[this.e] || dt>.20 || this.goals[0].distanceToSquared(this.lastGoals[0])>16) {
      this.reset();
      return;
    }
    if(dt<=0) return;
    const steps=Math.ceil(dt*120), h=dt/steps, damping=Math.exp(-drag*h);
    const n=this.points.length;
    for(let step=1;step<=steps;step++) {
      for(let i=0;i<n;i++) {
        this.before[i].copy(this.points[i]);
        this.interpolated[i].lerpVectors(this.lastGoals[i],this.goals[i],step/steps);
      }
      this.applyImpulses?.(h);
      this.points[0].copy(this.interpolated[0]);
      if(this.dampWithAnchor)
        this.anchorVelocity.subVectors(this.points[0],this.before[0]).multiplyScalar(1/h).clampLength(0,15);
      for(let i=1;i<n;i++) {
        const p=this.points[i], velocity=this.velocities[i];
        velocity.multiplyScalar(damping);
        if(this.dampWithAnchor) velocity.addScaledVector(this.anchorVelocity,1-damping);
        velocity.addScaledVector(this.delta.subVectors(this.interpolated[i],p),stiffness*this.drive[i]*h);
        velocity.y-=gravity*h;
        p.addScaledVector(velocity,h);
      }
      // Alternating the order transmits a landing through both a short heavy
      // pendulum and a long articulated tail without favoring its free end.
      for(let pass=0;pass<8;pass++) {
        for(let j=0;j<n-1;j++) {
          const i=pass%2 ? n-1-j : j+1;
          const a=this.points[i-1], b=this.points[i];
          const distance=this.delta.subVectors(b,a).length();
          if(distance<1e-7) continue;
          const wa=this.weights[i-1], wb=this.weights[i];
          this.delta.multiplyScalar((distance-this.lengths[i-1])/(distance*(wa+wb)));
          a.addScaledVector(this.delta,wa);
          b.addScaledVector(this.delta,-wb);
        }
        if(pass%2===1) {
          if(this.minBendDot>-1) for(let i=1;i<n-1;i++) {
            const a=this.points[i-1], b=this.points[i+1];
            const left=this.lengths[i-1], right=this.lengths[i];
            const minimum=Math.sqrt(left*left+right*right+2*left*right*this.minBendDot);
            const gap=this.delta.subVectors(b,a).length();
            if(gap>=minimum || gap<1e-7) continue;
            const wa=this.weights[i-1], wb=this.weights[i+1];
            this.delta.multiplyScalar((minimum-gap)/(gap*(wa+wb)));
            a.addScaledVector(this.delta,-wa);
            b.addScaledVector(this.delta,wb);
          }
          for(let i=1;i<n;i++) {
            const p=this.points[i], goal=this.interpolated[i];
            collide?.(p,i);
            if(Number.isFinite(this.travel[i])) {
              this.delta.subVectors(p,goal).clampLength(0,this.travel[i]);
              p.copy(goal).add(this.delta);
            }
          }
        }
      }
      this.anchorVelocity.subVectors(this.points[0],this.before[0]).multiplyScalar(1/h).clampLength(0,15);
      for(let i=1;i<n;i++) {
        const velocity=this.velocities[i].subVectors(this.points[i],this.before[i]).multiplyScalar(1/h);
        // Hard ground and joint corrections separate the skin immediately;
        // do not turn that separation into a launch on the next substep.
        velocity.sub(this.anchorVelocity).clampLength(0,this.relativeSpeedLimit).add(this.anchorVelocity).clampLength(0,30);
      }
    }
    this.lastGoals.forEach((p,i)=>p.copy(this.goals[i]));
  }
}

// A sword blow bends the struck section first. Two damped pulses travel
// along the spine’s arc length, including when its muscles have gone slack.
export const serpentSections = 12;
export const serpentSpine = {
  ...chainOf(serpentSections),
  ripples: list({ age: num(), duration: num(), joints: list({ index: tiny(), delay: num(), impulse: vec3() }, serpentSections) }, 6),
};
export class SerpentSpine extends SecondaryChain {
  constructor(private readonly spacing: number, private readonly spine: Columns<typeof serpentSpine>, e: number) {
    super(Array<number>(serpentSections).fill(spacing), spine, e);
  }

  override reset() {
    super.reset();
    this.spine.ripples.count[this.e] = 0;
  }

  strike(link: number, point: T.Vector3, travel: T.Vector3, force: number) {
    const end = this.lengths.length;
    // Skull and jaw contacts enter the chain at its free tip.
    const section = link < 0 ? end - 1 : link;
    const axis = new T.Line3(this.points[section], this.points[section + 1]);
    const fraction = link < 0 ? 1 : axis.closestPointToPointParameter(point, true);
    const origin = section + fraction;
    const tangent = axis.delta(vec()).normalize();
    const bend = travel.clone().addScaledVector(tangent, -travel.dot(tangent));
    if (bend.lengthSq() < .06) {
      // An end-on blow buckles toward the center from the side it struck.
      bend.subVectors(axis.at(fraction, vec()), point);
      bend.addScaledVector(tangent, -bend.dot(tangent));
      if (bend.lengthSq() < .0001) {
        bend.set(0, -1, 0);
        if (Math.abs(tangent.y) > .9) bend.set(1, 0, 0);
        bend.addScaledVector(tangent, -bend.dot(tangent));
      }
    }
    bend.normalize();
    const { ripples } = this.spine, ripple = push(ripples, this.e);
    let lastDelay = 0;
    for (const sign of [-1, 1]) {
      const direction = bend.clone(), previous = tangent.clone();
      const rotation = new T.Quaternion(), along = vec();
      for (let i = sign < 0 ? section : section + 1; i > 0 && i <= end; i += sign) {
        along.subVectors(this.points[Math.min(end, i + 1)], this.points[i - 1]).normalize();
        direction.applyQuaternion(rotation.setFromUnitVectors(previous, along));
        previous.copy(along);
        const distance = Math.abs(i - origin) * this.spacing;
        const delay = Math.max(0, distance - .5 * this.spacing) / 12;
        const impulse = direction.clone().multiplyScalar(7.8 * force * Math.exp(-.24 * distance));
        push(ripples.joints, ripple, { index: i, delay, impulse });
        lastDelay = Math.max(lastDelay, delay);
      }
    }
    ripples.duration[ripple] = lastDelay + .19;
  }

  protected applyImpulses(step: number) {
    // Integrate the outward kick and the smaller return over each physics
    // substep. The normal link lengths, ground and trunk contacts still apply.
    const delivered = (t: number) => T.MathUtils.smoothstep(t, 0, .048)
      - .63 * T.MathUtils.smoothstep(t, .09, .19);
    const { ripples } = this.spine, { joints, age } = ripples;
    for (let n = ripples.count[this.e] - 1; n >= 0; n--) {
      const wave = this.e * ripples.room + n;
      for (let k = wave * joints.room, end = k + joints.count[wave]; k < end; k++) {
        const t = age[wave] - joints.delay[k];
        if (t + step <= 0 || t >= .19) continue;
        this.velocities[joints.index[k]].addScaledVector(joints.impulse.at(k), delivered(t + step) - delivered(t));
      }
      age[wave] += step;
      if (age[wave] >= ripples.duration[wave]) drop(ripples, this.e, n);
    }
  }
}

// Body space includes animated trunk translation and rotation. Resolve contact
// against the broad rib cage, with the neck/tail root allowed through its socket.
export class TrunkContact {
  private readonly world=new T.Matrix4();
  private readonly inverse=new T.Matrix4();
  private readonly local=vec();
  update(body:Joint) {
    body.updateWorldMatrix(true,false);
    this.world.copy(body.matrixWorld);
    this.inverse.copy(this.world).invert();
  }
  outside(p:T.Vector3, radius:number) {
    const local=this.local.copy(p).applyMatrix4(this.inverse);
    const x=.58+radius,y=.55+radius,z=1.16+radius;
    const norm=Math.hypot(local.x/x,local.y/y,local.z/z);
    if(norm<1 && norm>.0001) p.copy(local.multiplyScalar(1/norm)).applyMatrix4(this.world);
  }
}

// The lion has a short, thick neck. Its passive support follows the shoulder;
// the muzzle can still nod and lag behind an abrupt change in body velocity.
const lionNeckSupport = vec(.04,.32,-.95).normalize();
const lionSkullSupport = vec(.05,-.47,-.88).normalize();

// Preserve the direction of travel in the horizontal plane while changing pitch.
function setVertical(direction:T.Vector3,y:number) {
  const horizontal=Math.hypot(direction.x,direction.z);
  if(horizontal<1e-6) return;
  direction.multiplyScalar(Math.sqrt(1-y*y)/horizontal);
  direction.y=y;
}

function skullGroundSamples({points,count}:Skin) {
  const probes:T.Vector3[]=[];
  for(let j=0;j<96;j++) {
    const y=1-2*(j+.5)/96, radius=Math.sqrt(1-y*y);
    const x=radius*Math.cos(j*2.399963),z=radius*Math.sin(j*2.399963);
    let best=-Infinity, index=0;
    for(let i=0;i<count;i+=2) {
      const d=x*points[i*3]+y*points[i*3+1]+z*points[i*3+2];
      if(d>best){best=d;index=i;}
    }
    probes.push(vec().fromArray(points,index*3));
  }
  return probes;
}

// One for the lion and one for the ram, made with the skeleton. What a hanging
// neck remembers is in row `e` of its columns, and begin() fills that in when
// the head falls.
export const hangingHead = {
  ...chainOf(2), lengths: fixed(num(), 2), mount: vec3(), skullSocket: vec3(), socketHeight: num(), age: num(),
  grounded: flag(), supportedTime: num(), resting: flag(), restAnchor: vec3(), restParent: quat(), jawPitch: num(), jawSpeed: num(),
};
export class HangingHead {
  private readonly chain:SecondaryChain;
  private readonly neckAxis:T.Vector3;
  private readonly groundProbes:T.Vector3[];
  private readonly jawProbes:{local:T.Vector3; probe:T.Vector3}[]=[];
  private readonly temp=vec();
  private readonly direction=vec();
  private readonly orientation=new T.Quaternion();
  private readonly parentWorld=new T.Quaternion();
  private readonly support=[vec(),vec()];
  private readonly supportAxis=vec();
  private readonly perpendicular=vec();
  private readonly bearing=vec();

  private readonly lengths:Float64Array;
  private readonly mount:T.Vector3;
  private readonly skullSocket:T.Vector3;
  private readonly restAnchor:T.Vector3;
  private readonly restParent:T.Quaternion;

  constructor(private readonly state:Columns<typeof hangingHead>,private readonly e:number,private readonly neck:Joint,private readonly skull:Joint,
    private readonly joint:T.Vector3,private readonly mass:T.Vector3,private readonly ram:boolean,private readonly scale:number,
    private readonly trunk:TrunkContact,private readonly jaw?:Joint) {
    this.neckAxis=joint.clone().normalize();
    this.lengths=state.lengths.subarray(e*2,e*2+2);
    this.mount=state.mount.at(e);
    this.skullSocket=state.skullSocket.at(e);
    this.restAnchor=state.restAnchor.at(e);
    this.restParent=state.restParent.at(e);
    this.chain=new SecondaryChain(this.lengths,state,e);
    this.chain.relativeSpeedLimit=6.8;
    this.chain.dampWithAnchor=!ram;
    this.chain.weights[1]=1.8; this.chain.weights[2]=0.6;
    // The extremal points on a sculpt never change. Only the jaw and the skull's
    // pose depend on the blow that makes this head go limp.
    this.groundProbes=skullGroundSamples(skull.skin!).map(p=>p.sub(mass));
    if(!ram && jaw) {
      const {box:bounds}=jaw.skin!;
      for(const x of [bounds.min.x,bounds.max.x])
        for(const y of [bounds.min.y,bounds.max.y])
          for(const z of [bounds.min.z,bounds.max.z]) {
            const probe=vec();
            this.jawProbes.push({local:vec(x,y,z),probe});
            this.groundProbes.push(probe);
          }
    }
  }

  begin(inherited:T.Vector3,impulse:T.Vector3,mount:T.Vector3) {
    const {state,e,chain,neck,skull,mass}=this;
    this.mount.copy(mount);
    const pivot=neck.localToWorld(this.joint.clone());
    this.skullSocket.copy(skull.worldToLocal(pivot.clone()));
    const anchor=neck.getWorldPosition(vec()), end=skull.localToWorld(mass.clone());
    this.lengths[0]=anchor.distanceTo(pivot);
    this.lengths[1]=pivot.distanceTo(end);
    chain.goals[0].copy(anchor); chain.goals[1].copy(pivot); chain.goals[2].copy(end);
    chain.reset();
    for(let i=1;i<=2;i++) chain.velocities[i].copy(inherited).addScaledVector(impulse,i===1?.32:.77);
    state.jawPitch[e]=this.jaw?.rotation.x ?? 0;
    this.probeJaw();
    const bottom=this.groundProbes.reduce((low,p)=>Math.min(low,p.y+mass.y),Infinity);
    state.socketHeight[e]=(.24+this.skullSocket.y-bottom)*this.scale;
  }
  get minimumMountHeight() { return this.state.socketHeight[this.e]-.65*this.lengths[0]; }
  // The corners of the jaw reach lower as it falls open.
  private probeJaw() {
    if(!this.jawProbes.length) return;
    this.jaw!.updateMatrix();
    for(const {local,probe} of this.jawProbes) probe.copy(local).applyMatrix4(this.jaw!.matrix).sub(this.mass);
  }

  private contact=(p:T.Vector3,i:number)=>{
    const from=this.chain.points[i-1];
    const axis=this.support[i-1], length=this.chain.lengths[i-1];
    const dir=this.supportAxis.subVectors(p,from).normalize();
    const dot=T.MathUtils.clamp(dir.dot(axis),-1,1);
    const limit=this.ram
      ? (i===1 ? .89 : 1.02)+(Math.PI-1.02)*(1-T.MathUtils.smoothstep(this.state.age[this.e],0,.38))
      : T.MathUtils.lerp(Math.PI,i===1 ? .16 : .21,T.MathUtils.smoothstep(this.state.age[this.e],0,.32));
    if(dot<Math.cos(limit)) {
      this.perpendicular.copy(dir).addScaledVector(axis,-dot);
      if(this.perpendicular.lengthSq()<.0001) this.perpendicular.set(1,0,0).addScaledVector(axis,-axis.x);
      p.copy(from).addScaledVector(axis,length*Math.cos(limit))
        .addScaledVector(this.perpendicular.normalize(),length*Math.sin(limit));
    }
    this.trunk.outside(p,i===1?.045:.16);
    p.y=Math.max(p.y,i===1?.17:.24);
  };

  impulse(travel:T.Vector3,strength:number) {
    this.state.resting[this.e]=0;
    this.state.supportedTime[this.e]=0;
    this.chain.velocities[1].addScaledVector(travel,strength*.34);
    this.chain.velocities[2].addScaledVector(travel,strength);
  }

  update(dt:number) {
    const {state,e}=this, parent=this.neck.parent!;
    state.age[e]+=dt;
    // Release the living attack's neck extension without snapping the joint.
    this.neck.position.lerp(this.mount,-Math.expm1(-8*dt));
    const [anchor,pivot,end]=this.chain.goals;
    this.neck.getWorldPosition(anchor);
    if(state.resting[e]) {
      parent.getWorldQuaternion(this.parentWorld);
      if(anchor.distanceToSquared(this.restAnchor)<.012**2 && this.parentWorld.angleTo(this.restParent)<.014) return;
      state.resting[e]=0;
      state.supportedTime[e]=0;
    }
    const mountTravel=anchor.distanceTo(this.chain.points[0]);
    parent.getWorldQuaternion(this.parentWorld);
    if(this.ram) {
      this.support[0].set(-.78,-.30,-.26).normalize().applyQuaternion(this.parentWorld);
      this.support[1].set(-.32,0,-.42).applyQuaternion(this.parentWorld);
      this.support[1].y=-1;
      this.support[1].normalize();
    } else {
      this.support[0].copy(lionNeckSupport).applyQuaternion(this.parentWorld);
      this.support[1].copy(lionSkullSupport).applyQuaternion(this.parentWorld);
      // When the chest compresses, fold at the base of the neck before the
      // chin reaches the ground. The skull can still hang from the raised joint.
      const requiredRise=Math.min(.94,(state.socketHeight[e]-anchor.y)/this.chain.lengths[0]);
      if(this.support[0].y<requiredRise) {
        setVertical(this.support[0],requiredRise);
        if(this.support[1].y<-.55) setVertical(this.support[1],-.55);
      }
    }
    pivot.copy(anchor).addScaledVector(this.support[0],this.chain.lengths[0]);
    end.copy(pivot).addScaledVector(this.support[1],this.chain.lengths[1]);
    if(this.ram) this.chain.advance(dt,18,state.grounded[e] ? 14 : 3.25,14.5,this.contact);
    else this.chain.advance(dt,126,9,7.6,this.contact);

    const [origin,elbow,weight]=this.chain.points;
    const [upper,lower]=this.lengths;
    // Close the exact two-link triangle after unilateral ground contacts.
    // A floor hit can move the heavy end substantially while the root remains
    // pinned. Re-solving the elbow keeps the skull seated on the neck.
    {
      const axis=this.direction.subVectors(weight,origin);
      const distance=T.MathUtils.clamp(axis.length(),Math.abs(upper-lower)+.0001,upper+lower-.0001);
      if(axis.lengthSq()<1e-7) axis.copy(this.support[1]);
      axis.normalize();
      weight.copy(origin).addScaledVector(axis,distance);
      const along=(upper*upper-lower*lower+distance*distance)/(2*distance);
      const normal=this.perpendicular.subVectors(elbow,origin);
      normal.addScaledVector(axis,-normal.dot(axis));
      if(normal.lengthSq()<1e-7) normal.copy(this.support[0]).addScaledVector(axis,-this.support[0].dot(axis));
      elbow.copy(origin).addScaledVector(axis,along).addScaledVector(normal.normalize(),
        Math.sqrt(Math.max(0,upper*upper-along*along)));
      parent.getWorldQuaternion(this.parentWorld).invert();
      this.direction.subVectors(elbow,origin).applyQuaternion(this.parentWorld).normalize();
      // Transport the existing roll through the new swing. Rebuilding it from
      // the living bind pose can flip the skull as it rolls over its cheek.
      this.temp.copy(this.neckAxis).applyQuaternion(this.neck.quaternion);
      this.neck.quaternion.premultiply(this.orientation.setFromUnitVectors(this.temp,this.direction));
      const untwist=this.ram ? 0 : -Math.expm1(-6*dt);
      if(untwist) this.neck.quaternion.slerp(this.orientation.setFromUnitVectors(this.neckAxis,this.direction),untwist);
      this.neck.getWorldQuaternion(this.parentWorld).invert();
      this.direction.subVectors(weight,elbow).applyQuaternion(this.parentWorld).normalize();
      const skullAxis=this.bearing.copy(this.mass).sub(this.skullSocket).normalize();
      this.temp.copy(skullAxis).applyQuaternion(this.skull.quaternion);
      this.skull.quaternion.premultiply(this.orientation.setFromUnitVectors(this.temp,this.direction));
      if(untwist) this.skull.quaternion.slerp(this.orientation.setFromUnitVectors(skullAxis,this.direction),untwist);
      this.skull.position.copy(this.skullSocket).applyQuaternion(this.skull.quaternion).negate().add(this.joint);
    }
    if(this.jaw) {
      const steps=Math.max(1,Math.ceil(dt*120)), h=dt/steps;
      for(let i=0;i<steps;i++){
        state.jawSpeed[e]+=( -0.32-state.jawPitch[e])*55*h;
        state.jawSpeed[e]*=Math.exp(-5*h);
        state.jawPitch[e]+=state.jawSpeed[e]*h;
      }
      this.jaw.rotation.x=state.jawPitch[e];
      this.probeJaw();
    }
    // When a horn or cheek contacts the floor, roll the whole assembly around
    // its socket. Raising just the mass would change the elbow plane and could
    // drive the other horn back into the dirt.
    state.grounded[e]=0;
    // Reserve air below the lion's jaw and room for loose mane tips when the
    // surviving heads dip the forequarters for a charge or a serpent strike.
    const clearance=this.ram ? .045 : .24*this.scale;
    for(let pass=0;pass<5;pass++) {
      this.skull.getWorldQuaternion(this.orientation);
      const low=this.supportAxis.set(0,Infinity,0);
      for(const p of this.groundProbes) {
        this.temp.copy(p).applyQuaternion(this.orientation).multiplyScalar(this.scale).add(weight);
        if(this.temp.y<low.y) low.copy(this.temp);
      }
      if(this.ram && low.y<.085) state.grounded[e]=1;
      if(low.y>=clearance) break;
      const arm=this.direction.subVectors(low,origin), horizontal=Math.hypot(arm.x,arm.z);
      const axis=this.perpendicular.set(-arm.z,0,arm.x);
      if(horizontal<1e-6) axis.set(1,0,0);
      axis.normalize();
      const lift=Math.asin(T.MathUtils.clamp((clearance+.01-origin.y)/arm.length(),-1,1))-Math.atan2(arm.y,horizontal);
      this.orientation.setFromAxisAngle(axis,Math.max(0,lift));
      elbow.sub(origin).applyQuaternion(this.orientation).add(origin);
      weight.sub(origin).applyQuaternion(this.orientation).add(origin);
      parent.getWorldQuaternion(this.parentWorld).invert();
      this.orientation.setFromAxisAngle(axis.applyQuaternion(this.parentWorld),Math.max(0,lift));
      this.neck.quaternion.premultiply(this.orientation);
      this.chain.velocities[2].y=Math.max(0,this.chain.velocities[2].y);
    }
    // Static friction supports a settled cheek or horn. Wake as soon as the
    // shoulder travels or rolls, or another blade supplies an impulse.
    if(state.grounded[e] && mountTravel<.13*dt && this.chain.velocities[2].lengthSq()<1.6**2) {
      state.supportedTime[e]+=dt;
      if(state.supportedTime[e]>.38) {
        state.resting[e]=1;
        this.restAnchor.copy(anchor);
        parent.getWorldQuaternion(this.restParent);
        this.chain.velocities.forEach(velocity=>velocity.set(0,0,0));
      }
    } else state.supportedTime[e]=0;
  }
}
