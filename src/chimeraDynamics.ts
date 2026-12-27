import * as T from "three";
import type { HangingNeck, SerpentChain } from "./rules/schema";

const vec = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
type Collision = (point:T.Vector3, index:number) => void;

// World-space particles retain their velocity when the parent accelerates or
// stops. Interpolate moving anchors across substeps and solve link distances
// after integration. Each chain supplies its own muscle strength and contacts.
//
// All a chain remembers is in its state. The rules keep that in columns. Hair,
// which only the screen moves, leaves it out and gets a state of its own.
export interface ChainState { readonly points:T.Vector3[]; readonly velocities:T.Vector3[]; readonly lastGoals:T.Vector3[]; ready:boolean }
export class SecondaryChain {
  readonly goals:T.Vector3[];
  readonly points:T.Vector3[];
  readonly velocities:T.Vector3[];
  readonly lastGoals:T.Vector3[];
  private readonly chain:ChainState;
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

  constructor(readonly lengths:number[], state?:ChainState) {
    const vectors=()=>Array.from({length:lengths.length+1},()=>vec());
    this.chain=state ?? {points:vectors(),velocities:vectors(),lastGoals:vectors(),ready:false};
    this.points=this.chain.points; this.velocities=this.chain.velocities; this.lastGoals=this.chain.lastGoals;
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
    this.chain.ready=true;
  }

  advance(dt:number, stiffness:number, drag:number, gravity:number, collide?:Collision) {
    if(!this.chain.ready || dt>.20 || this.goals[0].distanceToSquared(this.lastGoals[0])>16) {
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
export class SerpentSpine extends SecondaryChain {
  constructor(count: number, private readonly spacing: number, private readonly spine: SerpentChain) {
    super(Array(count).fill(spacing), spine);
  }

  override reset() {
    super.reset();
    this.spine.ripples.clear();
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
    const ripple = this.spine.ripples.push();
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
        ripple.joints.push({ index: i, delay, impulse });
        lastDelay = Math.max(lastDelay, delay);
      }
    }
    ripple.duration = lastDelay + .19;
  }

  protected applyImpulses(step: number) {
    // Integrate the outward kick and the smaller return over each physics
    // substep. The normal link lengths, ground and trunk contacts still apply.
    const delivered = (t: number) => T.MathUtils.smoothstep(t, 0, .048)
      - .63 * T.MathUtils.smoothstep(t, .09, .19);
    const { ripples } = this.spine;
    for (let n = ripples.length - 1; n >= 0; n--) {
      const wave = ripples.slots[n];
      for (const { index, delay, impulse } of wave.joints) {
        const t = wave.age - delay;
        if (t + step <= 0 || t >= .19) continue;
        this.velocities[index].addScaledVector(impulse, delivered(t + step) - delivered(t));
      }
      wave.age += step;
      if (wave.age >= wave.duration) ripples.removeAt(n);
    }
  }
}

// Body space includes animated trunk translation and rotation. Resolve contact
// against the broad rib cage, with the neck/tail root allowed through its socket.
export class TrunkContact {
  private readonly world=new T.Matrix4();
  private readonly inverse=new T.Matrix4();
  private readonly local=vec();
  update(body:T.Object3D) {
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

const skullSupports = new WeakMap<T.BufferGeometry,T.Vector3[]>();

// The extremal points on a sculpt never change. Only the jaw and the skull's
// pose depend on the blow that makes this head go limp.
export function skullGroundSamples(geometry:T.BufferGeometry) {
  let probes=skullSupports.get(geometry);
  if(!probes) {
    probes=[];
    const centers=geometry.getAttribute("center");
    for(let j=0;j<96;j++) {
      const y=1-2*(j+.5)/96, radius=Math.sqrt(1-y*y);
      const x=radius*Math.cos(j*2.399963),z=radius*Math.sin(j*2.399963);
      let best=-Infinity, index=0;
      for(let i=0;i<centers.count;i+=2) {
        const d=x*centers.getX(i)+y*centers.getY(i)+z*centers.getZ(i);
        if(d>best){best=d;index=i;}
      }
      probes.push(vec().fromBufferAttribute(centers,index));
    }
    skullSupports.set(geometry,probes);
  }
  return probes;
}

// One for the lion and one for the ram, made with the skeleton. What a hanging
// neck remembers is in `state`, and begin() fills that in when the head falls.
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

  constructor(private readonly state:HangingNeck,private readonly neck:T.Group,private readonly skull:T.Group,
    private readonly joint:T.Vector3,private readonly mass:T.Vector3,private readonly ram:boolean,private readonly scale:number,
    private readonly trunk:TrunkContact,private readonly jaw:T.Group|undefined,support:readonly T.Vector3[]) {
    this.neckAxis=joint.clone().normalize();
    this.chain=new SecondaryChain(state.lengths,state);
    this.chain.relativeSpeedLimit=6.8;
    this.chain.dampWithAnchor=!ram;
    this.chain.weights[1]=1.8; this.chain.weights[2]=0.6;
    this.groundProbes=support.map(p=>p.clone().sub(mass));
    if(!ram && jaw) {
      const mesh=jaw.children[0] as T.Mesh, bounds=mesh.geometry.boundingBox!;
      mesh.updateMatrix();
      for(const x of [bounds.min.x,bounds.max.x])
        for(const y of [bounds.min.y,bounds.max.y])
          for(const z of [bounds.min.z,bounds.max.z]) {
            const probe=vec();
            this.jawProbes.push({local:vec(x,y,z).applyMatrix4(mesh.matrix),probe});
            this.groundProbes.push(probe);
          }
    }
  }

  begin(inherited:T.Vector3,impulse:T.Vector3,mount:T.Vector3) {
    const {state,chain,neck,skull,mass}=this;
    state.mount.copy(mount);
    const pivot=neck.localToWorld(this.joint.clone());
    state.skullSocket.copy(skull.worldToLocal(pivot.clone()));
    const anchor=neck.getWorldPosition(vec()), end=skull.localToWorld(mass.clone());
    state.lengths[0]=anchor.distanceTo(pivot);
    state.lengths[1]=pivot.distanceTo(end);
    chain.goals[0].copy(anchor); chain.goals[1].copy(pivot); chain.goals[2].copy(end);
    chain.reset();
    for(let i=1;i<=2;i++) chain.velocities[i].copy(inherited).addScaledVector(impulse,i===1?.32:.77);
    state.jawPitch=this.jaw?.rotation.x ?? 0;
    this.probeJaw();
    const bottom=this.groundProbes.reduce((low,p)=>Math.min(low,p.y+mass.y),Infinity);
    state.socketHeight=(.24+state.skullSocket.y-bottom)*this.scale;
  }
  get minimumMountHeight() { return this.state.socketHeight-.65*this.state.lengths[0]; }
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
      ? (i===1 ? .89 : 1.02)+(Math.PI-1.02)*(1-T.MathUtils.smoothstep(this.state.age,0,.38))
      : T.MathUtils.lerp(Math.PI,i===1 ? .16 : .21,T.MathUtils.smoothstep(this.state.age,0,.32));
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
    this.state.resting=false;
    this.state.supportedTime=0;
    this.chain.velocities[1].addScaledVector(travel,strength*.34);
    this.chain.velocities[2].addScaledVector(travel,strength);
  }

  update(dt:number) {
    const {state}=this, parent=this.neck.parent!;
    state.age+=dt;
    // Release the living attack's neck extension without snapping the joint.
    this.neck.position.lerp(state.mount,-Math.expm1(-8*dt));
    const [anchor,pivot,end]=this.chain.goals;
    this.neck.getWorldPosition(anchor);
    if(state.resting) {
      parent.getWorldQuaternion(this.parentWorld);
      if(anchor.distanceToSquared(state.restAnchor)<.012**2 && this.parentWorld.angleTo(state.restParent)<.014) return;
      state.resting=false;
      state.supportedTime=0;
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
      const requiredRise=Math.min(.94,(state.socketHeight-anchor.y)/this.chain.lengths[0]);
      if(this.support[0].y<requiredRise) {
        setVertical(this.support[0],requiredRise);
        if(this.support[1].y<-.55) setVertical(this.support[1],-.55);
      }
    }
    pivot.copy(anchor).addScaledVector(this.support[0],this.chain.lengths[0]);
    end.copy(pivot).addScaledVector(this.support[1],this.chain.lengths[1]);
    if(this.ram) this.chain.advance(dt,18,state.grounded ? 14 : 3.25,14.5,this.contact);
    else this.chain.advance(dt,126,9,7.6,this.contact);

    const [origin,elbow,weight]=this.chain.points;
    const [upper,lower]=this.chain.lengths;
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
      const skullAxis=this.bearing.copy(this.mass).sub(state.skullSocket).normalize();
      this.temp.copy(skullAxis).applyQuaternion(this.skull.quaternion);
      this.skull.quaternion.premultiply(this.orientation.setFromUnitVectors(this.temp,this.direction));
      if(untwist) this.skull.quaternion.slerp(this.orientation.setFromUnitVectors(skullAxis,this.direction),untwist);
      this.skull.position.copy(state.skullSocket).applyQuaternion(this.skull.quaternion).negate().add(this.joint);
    }
    if(this.jaw) {
      const steps=Math.max(1,Math.ceil(dt*120)), h=dt/steps;
      for(let i=0;i<steps;i++){
        state.jawSpeed+=( -0.32-state.jawPitch)*55*h;
        state.jawSpeed*=Math.exp(-5*h);
        state.jawPitch+=state.jawSpeed*h;
      }
      this.jaw.rotation.x=state.jawPitch;
      this.probeJaw();
    }
    // When a horn or cheek contacts the floor, roll the whole assembly around
    // its socket. Raising just the mass would change the elbow plane and could
    // drive the other horn back into the dirt.
    state.grounded=false;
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
      if(this.ram && low.y<.085) state.grounded=true;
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
    if(state.grounded && mountTravel<.13*dt && this.chain.velocities[2].lengthSq()<1.6**2) {
      state.supportedTime+=dt;
      if(state.supportedTime>.38) {
        state.resting=true;
        state.restAnchor.copy(anchor);
        parent.getWorldQuaternion(state.restParent);
        this.chain.velocities.forEach(velocity=>velocity.set(0,0,0));
      }
    } else state.supportedTime=0;
  }
}
