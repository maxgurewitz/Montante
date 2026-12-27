import { CatmullRomCurve3, MathUtils, Matrix4, Object3D, Quaternion, Vector2, Vector3, Euler } from "three";
import type { ChimeraBody } from "./chimeraBody";
import type { Figure } from "./figures";
import type { StaggerImpact } from "./heavyAttack";
import { humanFit } from "./humanFit";
import { ragdollStep, stepRagdoll, type Link, type Particle, type Pin } from "./ragdollPhysics";
import { groundY } from "./world";
import { fixed, flag, group, list, maybe, num, optional, part, quat, sign, struct, tiny, vec2, vec3 } from "./rules/columns";

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z);
const q=()=>new Quaternion();
const ease=MathUtils.smootherstep;
export const rollWindow=.35;
export const rollDuration=.68;
export const rollPlants=[.56,.60] as const;
type Launch=NonNullable<StaggerImpact["launch"]>;

function frame(across:Vector3, up:Vector3) {
  across.normalize();
  const back=across.clone().cross(up).normalize();
  return q().setFromRotationMatrix(new Matrix4().makeBasis(across,back.clone().cross(across),back));
}

// +Z follows the throw. Sample the backward jump into shoulder support,
// then the floor roll through toe contact and the push back up to guard.
// Each knot spans a tenth of the protected recovery.
const rollToe=v(0,-.065,-.178), rollEnd=1.65;
const track=(...points:Vector3[])=>new CatmullRomCurve3(points,false,"catmullrom");
const poses=(count:number)=>fixed(group({pos:vec3(),rot:quat()}),count);
const jointCount=17;
class BackRoll extends struct({
  fallen:poses(jointCount), guard:poses(jointCount), armPoles:fixed(vec3(),2), ankles:fixed(vec3(),2), wrists:fixed(vec3(),2),
  catches:fixed(vec3(),2), carriedBlade:quat(), guardBlade:quat(), guardSoles:fixed(quat(),2), fallenSoles:fixed(quat(),2),
  toePlants:fixed(vec3(),2), start:num(), finish:num(), travel:num(), direction:vec2(),
}) {
  constructor(hero:Figure,time:number,side:number,direction:Vector2){
    super();
    this.direction.copy(direction);
    const root=hero.root,joint=(name:string)=>root.getObjectByName(name)!;
    const hip=joint("hip");
    // Rebase the ragdoll without snapping its orientation to the attack.
    const origin=hip.getWorldPosition(v()), rotation=hip.getWorldQuaternion(q());
    root.rotation.y=Math.atan2(direction.x,direction.y);
    root.position.y=0;
    hip.position.copy(root.worldToLocal(origin));
    const inverse=root.getWorldQuaternion(q()).invert();
    hip.quaternion.copy(inverse).multiply(rotation);
    const capture=(into:{pos:Vector3;rot:Quaternion}[])=>hero.bones.forEach(({node},i)=>{into[i].pos.copy(node.position);into[i].rot.copy(node.quaternion);});
    capture(this.fallen);
    const local=(node:Object3D,offset=v())=>root.worldToLocal(node.localToWorld(offset));
    const orient=(node:Object3D)=>inverse.clone().multiply(node.getWorldQuaternion(q()));
    const sword=hero.bladeTip.parent!;
    const feet=[joint("foot-left"),joint("foot-right")];
    const arms=[joint("forearm-left"),joint("forearm-right")];
    feet.forEach((n,i)=>{this.ankles[i].copy(local(n));this.fallenSoles[i].copy(orient(n));});
    arms.forEach((n,i)=>{
      this.wrists[i].copy(local(n,sword.position.clone()));
      this.armPoles[i].copy(local(n).sub(local(n.parent!)).normalize());
    });
    this.carriedBlade.copy(orient(sword));
    this.start=hip.position.y;
    hero.standingGuard(time,side);
    capture(this.guard);
    this.guardBlade.copy(orient(sword));
    this.finish=hip.position.y;
    const finish=(p:Vector3)=>p.add(v(0,0,rollEnd));
    feet.forEach((foot,i)=>{
      this.guardSoles[i].copy(orient(foot));
      this.toePlants[i].copy(finish(local(foot,rollToe.clone())));
    });
    arms.forEach((n,i)=>this.catches[i].copy(finish(local(n,sword.position.clone()))));
    this.pose(hero,0);
  }
  // Keep the back low as the legs fold in. The pelvis crests *after*
  // the feet pass the face, and stays high until both toes take weight.
  // Unwrapped pitch avoids taking a quaternion shortcut across inversion.
  private get hips(){
    return track(v(0,this.start,1.36),v(.24,.255,2.10),v(.42,.442,2.87),
      v(.60,.658,3.54),v(.82,.75,4.04),v(1.065,.768,4.51),v(1.28,.707,4.96),
      v(1.43,.59,5.29),v(1.56,.663,5.73),v(1.635,.873,6.04),v(rollEnd,this.finish,2*Math.PI));
  }
  private bootPath(i:number){
    const sign=i ? 1 : -1;
    // The free leg trails the shoulder-side leg into the catch.
    return track(this.ankles[i],v(.18*sign,.74,-.34),v(.225*sign,1.01,.53),
      v(.225*sign,.88,1.235),v(.20*sign,.654,1.53),v(.18*sign,.405,1.686),
      v(.17*sign,.16,1.69));
  }
  // The empty palm stays on the dirt until after the toes catch.
  // Carry the sword outboard in the other hand throughout the tuck.
  private handPath(i:number){
    const brace=v(-.365,.036,.955);
    return i===0 ? track(this.wrists[0],v(-.32,.285,.91),brace,brace,brace,brace,brace,
        v(-.365,.073,.941),v(-.28,.42,.83),v(-.13,.94,.95),this.catches[0])
      : track(this.wrists[1],v(.49,.29,1.05),v(.61,.29,1.12),v(.665,.27,1.115),
        v(.70,.25,1.05),v(.69,.23,.925),v(.63,.25,.77),v(.50,.32,.64),
        v(.37,.61,.73),v(.23,1.04,.935),this.catches[1]);
  }
  pose(hero:Figure,t:number){
    const {x:distance,y:height,z:pitch}=this.hips.getPoint(t);
    const root=hero.root;
    const hip=root.getObjectByName("hip")!, spine=root.getObjectByName("spine")!, head=root.getObjectByName("head")!;
    root.position.x+=(distance-this.travel)*this.direction.x;
    root.position.z+=(distance-this.travel)*this.direction.y;
    this.travel=distance;
    const curl=ease(t,0,.215)*(1-ease(t,.59,1));
    const bank=ease(t,.025,.265)*(1-ease(t,.46,.735));
    hip.position.set(-.075*bank,height,0);
    hip.quaternion.setFromEuler(new Euler(pitch,.10*bank,.35*bank,"ZXY"));
    spine.rotation.set(-.91*curl,.17*bank,.10*bank);
    head.rotation.set(-1.15*curl+.49*ease(t,.51,.775),-.31*bank,.24*bank);
    const gather=1-ease(t,0,.16);
    if(gather)for(const [i,{node}] of hero.bones.entries()){
      const {pos,rot}=this.fallen[i];
      node.position.lerp(pos,gather);
      node.quaternion.slerp(rot,gather);
    }
    if(t===0)return;
    const relative=(path:CatmullRomCurve3)=>path.getPoint(t).sub(v(0,0,distance));
    const soles:Quaternion[]=[];
    const boots=[0,1].map(i=>{
      const path=this.bootPath(i);
      const plant=rollPlants[i];
      const phase=t/plant;
      // Point the toes past the head, then pivot on the ball of the
      // planted foot. The heel comes down as the knee drives forward.
      const angle=1.37+1.79*ease(phase,.04,.55)+2.38*ease(phase,.48,1.12);
      const sole=q().setFromAxisAngle(v(1,0,0),angle)
        .slerp(this.fallenSoles[i],1-ease(t,0,.11))
        .slerp(this.guardSoles[i],ease(t,plant-.03,.753));
      soles.push(sole);
      const planted=this.toePlants[i].clone().sub(rollToe.clone().applyQuaternion(sole));
      const swing=path.getPoint(Math.min(1,phase)).lerp(planted,ease(phase,.78,1));
      swing.z-=distance;
      // Begin from the thrown leg's actual extension. Pulling the ankle
      // inward at full speed would pop the nearly straight knee into flexion.
      return swing.lerp(path.points[0],(1-Math.min(1,t/.10))**3);
    });
    const sweep=MathUtils.lerp(.52,2.16,ease(t,0,.71));
    const blade=q().setFromUnitVectors(v(0,1,0),v(Math.sin(sweep),.13,Math.cos(sweep)).normalize())
      .slerp(this.carriedBlade,gather).slerp(this.guardBlade,ease(t,.665,1));
    const hands=[0,1].map(i=>relative(this.handPath(i)));
    // The weapon must clear the dirt even when a sideways fall leaves its
    // edge inverted. Correct the arc in world space, independently of the wrist.
    const axis=v(0,1,0).applyQuaternion(blade);
    if(axis.y<0)blade.premultiply(q().setFromUnitVectors(axis,v(axis.x,0,axis.z).normalize()));
    const poles=this.armPoles.map((start,i)=>{
      const sign=i ? 1 : -1;
      const pole=start.clone().lerp(v(sign,.72,-.21),MathUtils.smoothstep(t,0,.132));
      // Sweep outwards around the shoulder-to-wrist line as the arm
      // folds back, so an extended elbow never flips to the other side.
      pole.x+=sign*.53*Math.sin(Math.PI*Math.min(1,t/.132));
      return pole.lerp(v(sign,-.26,.52),ease(t,.63,.88));
    });
    hero.plantGetUpLimbs(boots,soles,hands,blade,poles);
    const rise=ease(t,.875,1);
    if(rise)for(const [i,{node}] of hero.bones.entries()){
      const {pos,rot}=this.guard[i];
      node.position.lerp(pos,rise);
      node.quaternion.slerp(rot,rise);
    }
  }
}

// Recover in the orientation in which the torso actually came to rest. A
// supine fighter rolls up over a hip; a prone fighter pushes from his palm.
const between=()=>({a:vec3(),b:vec3(),c:vec3()});
const turning=()=>({a:quat(),b:quat(),c:quat()});
class GetUp extends struct({
  joints:fixed(group({start:vec3(),low:vec3(),end:vec3(),...turning()}),3), ankles:fixed(group(between()),2),
  soles:fixed(group(turning()),2), wrists:fixed(group(between()),2), blade:group(turning()), supine:flag(),
}) {
  constructor(hero:Figure,time:number,side:number){
    super();
    const root=hero.root;
    const hip=root.getObjectByName("hip")!, spine=root.getObjectByName("spine")!;
    const hipWorld=hip.getWorldPosition(v()),hipRotation=hip.getWorldQuaternion(q());
    const forward=v(0,0,-1).applyQuaternion(spine.getWorldQuaternion(q()));
    this.supine=forward.y>0;
    const along=hero.root.getObjectByName("head")!.getWorldPosition(v()).sub(hipWorld);
    if(this.supine)along.negate();
    if(Math.hypot(along.x,along.z)>.22)root.rotation.y=Math.atan2(-along.x,-along.z);
    root.position.y=0;
    hip.position.copy(root.worldToLocal(hipWorld));
    hip.quaternion.copy(root.getWorldQuaternion(q()).invert()).multiply(hipRotation);
    const joints=["hip","spine","head"].map(name=>root.getObjectByName(name)!);
    const feet=["foot-left","foot-right"].map(name=>root.getObjectByName(name)!);
    const arms=["forearm-left","forearm-right"].map(name=>root.getObjectByName(name)!);
    const weapon=hero.bladeTip.parent!,rootInv=root.getWorldQuaternion(q()).invert();
    const pos=(node:Object3D,offset=v())=>root.worldToLocal(node.localToWorld(offset));
    const rot=(node:Object3D)=>rootInv.clone().multiply(node.getWorldQuaternion(q()));
    const capture=()=>({pos:joints.map(n=>n.position.clone()),rot:joints.map(n=>n.quaternion.clone()),
      ankles:feet.map(n=>pos(n)),soles:feet.map(rot),wrists:arms.map(n=>pos(n,weapon.position.clone())),blade:rot(weapon)});
    const fallen=capture();
    // Sample the same standing guard normal gameplay will resume from.
    hero.standingGuard(time,side);
    const guard=capture();
    // Keep the pelvis loaded over the trailing knee before the leading boot extends.
    const crouch=[v(-.035,.43,.065),guard.pos[1],guard.pos[2]];
    const rotations=[q().setFromEuler(new Euler(-.58,-.09,-.14)),q().setFromEuler(new Euler(-.46,.09,-.10)),q().setFromEuler(new Euler(.40,.08,.07))];
    this.joints=joints.map((_,i)=>({start:fallen.pos[i],low:crouch[i],end:guard.pos[i],a:fallen.rot[i],b:rotations[i],c:guard.rot[i]}));
    const bootTargets=[v(-.16,.083,-.29),v(.16,.103,.46)];
    this.ankles=fallen.ankles.map((a,i)=>({a,b:bootTargets[i],c:guard.ankles[i]}));
    this.soles=fallen.soles.map((a,i)=>({a,b:q().setFromEuler(new Euler(i?-.95:.04,0,0)),c:guard.soles[i]}));
    this.wrists=fallen.wrists.map((a,i)=>({a,b:i?v(.33,.44,-.18):v(-.31,.068,-.43),c:guard.wrists[i]}));
    this.blade={a:fallen.blade,b:q().setFromUnitVectors(v(0,1,0),v(.84,.08,-.52).normalize()),c:guard.blade};
    this.pose(hero,0);
  }
  pose(hero:Figure,t:number){
    const gather=ease(t,0,.51),rise=ease(t,.48,1);
    const point=(p:{a:Vector3;b:Vector3;c:Vector3},w=gather)=>p.a.clone().lerp(p.b,w).lerp(p.c,rise);
    const rotation=(p:{a:Quaternion;b:Quaternion;c:Quaternion},w=gather)=>p.a.clone().slerp(p.b,w).slerp(p.c,rise);
    for(const [i,j] of this.joints.entries()){
      const node=hero.root.getObjectByName(["hip","spine","head"][i])!;
      node.position.lerpVectors(j.start,j.low,gather).lerp(j.end,rise);
      node.quaternion.slerpQuaternions(j.a,j.b,gather).slerp(j.c,rise);
      // Curl from the shoulders first, then shift the pelvis over the knees.
      const roll=Math.sin(Math.PI*gather);
      if(i===0){node.rotateZ(-.38*roll);node.position.y+=.06*roll;}
      if(i===1)node.rotateX((this.supine?-.46:.24)*roll);
    }
    const boots=this.ankles.map((p,i)=>{
      const tuck=ease(t,i?.09:.02,i?.51:.39), step=ease(t,i?.60:.80,i?.96:1);
      const foot=p.a.clone().lerp(p.b,tuck).lerp(p.c,step);
      foot.y+=.10*Math.sin(Math.PI*tuck)+.095*Math.sin(Math.PI*step);
      return foot;
    });
    const hands=this.wrists.map((p,i)=>point(p,ease(t,0,i?.50:.34)));
    const blade=rotation(this.blade);
    // Rotate the sword clear of the floor even when the shortest quaternion
    // arc from the fallen pose takes the tip through the ground.
    const axis=v(0,1,0).applyQuaternion(blade);
    const slope=MathUtils.clamp((groundY+.07-hands[1].y)/hero.bladeTip.position.y,-1,1);
    if(axis.y<slope){
      const flat=Math.hypot(axis.x,axis.z)||1,span=Math.sqrt(1-slope*slope);
      blade.premultiply(q().setFromUnitVectors(axis,v(axis.x/flat*span,slope,axis.z/flat*span)));
    }
    const support=hands[1].clone().addScaledVector(v(0,1,0).applyQuaternion(blade),-.181);
    hands[0].lerp(support,ease(t,.62,.96));
    hero.plantGetUpLimbs(boots,this.soles.map(p=>rotation(p)),hands,blade);
  }
}

const names=["head",...["left","right"].flatMap(side=>["arm-","forearm-","thigh-","shin-","foot-"].map(part=>part+side))];
class Body extends struct({ p:vec3(), previous:vec3(), mass:num(), radius:num() }) {}
// The solver works on ordinary vectors, loaded for the steps of one update.
const bodies:Particle[]=Array.from({length:21},()=>({p:v(),previous:v(),mass:0,radius:0}));
const joints:(Link & {minimum:number|undefined})[]=Array.from({length:48},()=>({a:bodies[0],b:bodies[0],length:0,minimum:undefined}));
const pinned:Pin={point:bodies[0],target:v()};

export class PlayerKnockdown extends struct({
  points:list(part(Body),21), links:list(group({a:tiny(),b:tiny(),length:num(),minimum:maybe()}),48),
  torso:list(group({at:tiny()}),7), ankles:fixed(tiny(),2), shoulders:fixed(tiny(),2),
  pin:optional(group({point:tiny(),target:vec3()})),
  segments:list(group({start:tiny(),end:tiny(),axis:vec3(),bind:quat()}),11),
  pelvis:tiny(), grip:tiny(), bladeTip:tiny(), bladeEdge:tiny(), trunkBind:quat(), hipBind:quat(), swordBind:quat(),
  accumulator:num(), groundedFor:num(), quietFor:num(), settled:flag(),
  // Keeps a downed fighter on the ground until their partner has revived them.
  held:flag(),
  rise:optional(part(GetUp)), riseTime:num(), elapsed:num(), contactTime:maybe(), jumpTime:maybe(),
  roll:optional(part(BackRoll)), rollTime:num(), landingPoint:vec3(), landed:flag(),
  direction:vec2(), recovery:num(), guardSide:sign(), fatal:flag(),
}) {
  // The figure this fall is posing. It is not part of the game's state.
  declare hero:Figure;
  get gettingUp(){return !!this.rise || this.rolling;}
  get rolling(){return !!this.roll && this.rollTime<rollDuration;}
  get rollProgress(){return this.rollTime/rollDuration;}
  get timeSinceContact(){return this.contactTime===undefined ? undefined : this.elapsed-this.contactTime;}
  get jumpOffset(){
    if(this.jumpTime!==undefined && this.contactTime!==undefined)return this.jumpTime-this.contactTime;
  }

  // A fresh press may buffer before actual torso contact. Neither holding
  // jump nor a weapon or toe touching down can start the protected phase.
  requestRoll(time:number){
    if(this.fatal || this.held || this.rise || this.roll)return;
    this.jumpTime=this.elapsed;
    if(this.landed)this.tryRoll(time);
  }
  private tryRoll(time:number){
    const offset=this.jumpOffset;
    if(offset!==undefined && Math.abs(offset)<=rollWindow+1e-9){
      this.roll=new BackRoll(this.hero,time,this.guardSide,this.direction);
      return this.roll;
    }
  }
  get torsoAtRest(){
    return this.settled || (this.groundedFor > .15 &&
      this.torso.every(({at})=>this.body(at).p.distanceToSquared(this.body(at).previous)<(.44*ragdollStep)**2));
  }
  get kneeling(){return !!this.rise && this.riseTime>=this.recovery*.54;}

  private body(i:number){return this.points.slots[i];}

  constructor(hero:Figure, direction:Vector2, launch:Launch,
    incoming:Vector2, verticalSpeed:number, recovery:number, guardSide:number,
    fatal=false, fallingVelocity?:Vector3) {
    super();
    this.hero=hero;
    this.direction.copy(direction);
    this.recovery=recovery;this.guardSide=guardSide;this.fatal=fatal;
    const root=hero.root;
    const joint=(name:string)=>root.getObjectByName(name)!;
    const at=(i:number)=>this.body(i).p;
    const point=(node:Object3D,offset:Vector3,mass:number,radius:number)=>{
      const body=this.points.push(), p=node.localToWorld(offset);
      body.p.copy(p);body.previous.copy(p);body.mass=mass;body.radius=radius;
      return this.points.length-1;
    };
    const link=(a:number,b:number)=>this.links.push({a,b,length:at(a).distanceTo(at(b)),minimum:undefined});
    const socket=(node:Object3D,offset:Vector3,mass:number,radius:number)=>{
      const p=point(node,offset,mass,radius);
      for(const other of this.torso)link(other.at,p);
      this.torso.push({at:p});
      return p;
    };
    const segment=(node:Object3D,a:number,b:number)=>{
      link(a,b);
      const axis=at(b).clone().sub(at(a)).normalize().applyQuaternion(node.getWorldQuaternion(q()).invert());
      this.segments.push({start:a,end:b,axis,bind:node.quaternion});
    };
    const hip=joint("hip");
    this.hipBind.copy(hip.getWorldQuaternion(q()));
    this.pelvis=socket(hip,v(),10,.16);
    socket(joint("spine"),v(0,.19,.09),12,.17);
    ["left","right"].forEach((side,i)=>this.shoulders[i]=socket(joint("arm-"+side),v(),3,.127));
    const chin=socket(joint("head"),v(),2,.103);
    const crown=point(joint("head"),v(0,.16,-.02),4,.107);
    segment(joint("head"),chin,crown);
    const nod=at(this.pelvis).distanceTo(at(crown));
    this.links.push({a:this.pelvis,b:crown,length:nod+.02,minimum:nod-.065});
    this.trunkBind.copy(this.trunkFrame().invert());
    const sword=hero.bladeTip.parent!;
    this.grip=point(sword,v(),1.9,.065);
    this.bladeTip=point(hero.bladeTip,v(),2.1,.084);
    this.bladeEdge=point(sword,v(.15,1.44,0),1.1,.09);
    link(this.grip,this.bladeTip);link(this.grip,this.bladeEdge);link(this.bladeEdge,this.bladeTip);
    this.swordBind.copy(this.bladeFrame().invert().multiply(sword.getWorldQuaternion(q())));
    for(const [i,side] of ["left","right"].entries()){
      const arm=joint("arm-"+side),fore=joint("forearm-"+side),thigh=joint("thigh-"+side);
      const shin=joint("shin-"+side),foot=joint("foot-"+side);
      const shoulder=this.shoulders[i], elbow=point(fore,v(),2,.082);
      const hand=i===1 && !fatal ? this.grip : point(fore,sword.position.clone(),1,.065);
      segment(arm,shoulder,elbow);segment(fore,elbow,hand);
      if(!i && !fatal){link(hand,this.grip);link(hand,this.bladeTip);}
      this.links.push({a:shoulder,b:hand,minimum:.20,length:humanFit.upperArm+humanFit.gripBelowElbow-.002});
      const hipSocket=socket(thigh,v(),3,.10),knee=point(shin,v(),4,.092),ankle=point(foot,v(),2,.068);
      const toe=point(foot,v(0,-.032,-.17),.8,.046);
      this.ankles[i]=ankle;
      segment(thigh,hipSocket,knee);segment(shin,knee,ankle);segment(foot,ankle,toe);
      this.links.push({a:hipSocket,b:ankle,minimum:.28,length:humanFit.thigh+humanFit.shin-.004});
      // The pelvis prevents a knee from folding through the opposite hip.
      this.links.push({a:this.shoulders[1-i],b:knee,minimum:.49,length:1.24});
    }
    const center=v(),axis=v(direction.y,0,-direction.x).multiplyScalar(launch.spin);
    let totalMass=0;
    for(const p of this.points){center.addScaledVector(p.p,p.mass);totalMass+=p.mass;}
    center.divideScalar(totalMass);
    const carried=incoming.clone().multiplyScalar(.32).clampLength(0,2.1);
    // A hit during an existing fall adds to the velocity of the airborne body.
    const momentum=fallingVelocity ?? v(carried.x,MathUtils.clamp(verticalSpeed*.25,-.9,1),carried.y);
    const impulse=v(direction.x*launch.speed,launch.lift,direction.y*launch.speed).add(momentum);
    for(const [i,p] of this.points.entries()) {
      const velocity=axis.clone().cross(p.p.clone().sub(center)).add(impulse);
      if(fatal && this.isBladePoint(i)) {
        // Opening hands transfer only part of the blow to the blade.
        velocity.multiplyScalar(.35).addScaledVector(momentum,.65);
      }
      p.previous.copy(p.p).addScaledVector(velocity,-ragdollStep);
    }
  }

  nearestAnkle(from:Vector3) {
    const [a,b]=this.ankles;
    return this.body(a).p.distanceToSquared(from)<this.body(b).p.distanceToSquared(from) ? a : b;
  }
  ankleAt(ankle:number) { return this.body(ankle).p; }

  pull(ankle:number,target:Vector3) {
    if(!this.fatal)return;
    this.pin={point:this.pin?.point ?? ankle,target};
    this.settled=false;
  }

  private isBladePoint(i:number) {
    return i===this.grip || i===this.bladeTip || i===this.bladeEdge;
  }
  private dropSword() {
    const sword=this.hero.bladeTip.parent!;
    sword.position.copy(sword.parent!.worldToLocal(this.body(this.grip).p.clone()));
  }

  separateFrom(body: ChimeraBody) {
    // Shift the whole constrained pose, including its Verlet history, so a
    // passing shoulder cannot stretch limbs or inject a second launch impulse.
    const pivot = this.hero.root.getObjectByName("hip")!.getWorldPosition(v());
    pivot.y -= .28;
    const hit = body.separate(pivot, .28, .76);
    if (!hit) return;
    const shift = v(hit.normal.x * hit.distance, 0, hit.normal.y * hit.distance);
    this.hero.root.position.add(shift);
    for (const [i, point] of this.points.entries()) {
      if (this.fatal && this.isBladePoint(i)) continue;
      point.p.add(shift);
      point.previous.add(shift);
    }
    if (this.fatal) this.dropSword();
  }

  pelvisVelocity() {
    if (this.rise || this.roll) return v();
    const {p,previous}=this.body(this.pelvis);
    return p.clone().sub(previous).divideScalar(ragdollStep);
  }

  private trunkFrame(){
    const l=this.body(this.shoulders[0]).p,r=this.body(this.shoulders[1]).p;
    return frame(r.clone().sub(l),l.clone().lerp(r,.5).sub(this.body(this.pelvis).p));
  }
  private bladeFrame(){
    const grip=this.body(this.grip).p;
    const up=this.body(this.bladeTip).p.clone().sub(grip).normalize();
    const across=this.body(this.bladeEdge).p.clone().sub(grip);
    return frame(across.addScaledVector(up,-across.dot(up)),up);
  }
  private poseBody(){
    const root=this.hero.root, pelvis=this.body(this.pelvis).p, hip=root.getObjectByName("hip")!;
    root.position.set(pelvis.x,Math.max(0,pelvis.y-humanFit.pelvisY),pelvis.z);
    hip.position.copy(root.worldToLocal(pelvis.clone()));
    hip.quaternion.copy(root.getWorldQuaternion(q()).invert()).multiply(this.trunkFrame())
      .multiply(this.trunkBind).multiply(this.hipBind);
    const parent=q(),desired=v(),axis=v(),swing=q();
    for(const [i,s] of this.segments.entries()){
      const node=root.getObjectByName(names[i])!;
      node.parent!.getWorldQuaternion(parent).invert();
      desired.subVectors(this.body(s.end).p,this.body(s.start).p).normalize().applyQuaternion(parent);
      axis.copy(s.axis).applyQuaternion(s.bind);
      node.quaternion.copy(swing.setFromUnitVectors(axis,desired)).multiply(s.bind);
    }
    if (this.fatal) this.dropSword();
    const sword=this.hero.bladeTip.parent!;
    sword.quaternion.copy(sword.parent!.getWorldQuaternion(parent).invert()).multiply(this.bladeFrame()).multiply(this.swordBind);
  }
  private wake(){
    const points=bodies.slice(0,this.points.length);
    for(const [i,{p,previous,mass,radius}] of this.points.entries()){
      const body=points[i];
      body.p.copy(p);body.previous.copy(previous);body.mass=mass;body.radius=radius;
    }
    const links=joints.slice(0,this.links.length);
    for(const [i,{a,b,length,minimum}] of this.links.entries())
      Object.assign(links[i],{a:points[a],b:points[b],length,minimum});
    if(this.pin){pinned.point=points[this.pin.point];pinned.target.copy(this.pin.target);}
    return {points,links,pin:this.pin ? pinned : undefined};
  }
  private rest(points:Particle[]){
    for(const [i,body] of this.points.entries()){body.p.copy(points[i].p);body.previous.copy(points[i].previous);}
  }
  update(dt:number,time:number) {
    this.elapsed+=dt;
    let finished = false;
    if(this.roll){
      this.rollTime=Math.min(rollDuration,this.rollTime+dt);
      this.roll.pose(this.hero,this.rollProgress);
      finished=!this.rolling;
    }else if(this.rise){
      this.riseTime+=dt;
      this.rise.pose(this.hero,Math.min(1,this.riseTime/this.recovery));
      finished = this.riseTime >= this.recovery;
    }else if (!this.settled){
      this.accumulator+=dt;
      const {points,links,pin}=this.wake();
      while(this.accumulator+1e-9>=ragdollStep){
        this.accumulator-=ragdollStep;
        stepRagdoll(points,links,groundY,pin ? 30 : 10,pin);
        if(!this.landed){
          const contact=this.torso.find(({at})=>points[at].p.y<=groundY+points[at].radius+.009);
          if(contact){
            this.landed=true;
            this.contactTime=this.elapsed-this.accumulator;
            this.landingPoint.copy(points[contact.at].p);
            if(this.jumpTime!==undefined){
              this.rest(points);
              this.poseBody();
              const roll=this.tryRoll(time);
              if(roll){
                this.rollTime=Math.min(rollDuration,this.accumulator);
                roll.pose(this.hero,this.rollProgress);
                break;
              }
            }
          }
        }
        if(this.landed){
          this.groundedFor+=ragdollStep;
          if(this.fatal){
            const quiet=points.every(p=>p.p.distanceToSquared(p.previous)<(.20*ragdollStep)**2);
            this.quietFor=quiet ? this.quietFor+ragdollStep : 0;
            if(this.quietFor>=.22){this.settled=true;break;}
          }
        }
      }
      this.rest(points);
      if(!this.roll){
        this.poseBody();
        const {p,previous}=this.body(this.pelvis), speed=p.distanceTo(previous)/ragdollStep;
        if(!this.fatal && !this.held && this.groundedFor>.40 && (speed<.85 || this.groundedFor>1.2))
          this.rise=new GetUp(this.hero,time,this.guardSide);
      }
    }
    this.hero.cloth?.update(time,0,0,this.rollProgress);
    this.hero.updateHair(time);
    return finished;
  }
}

