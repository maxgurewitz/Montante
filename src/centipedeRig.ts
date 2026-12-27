import * as T from "three";
import { FurSpring } from "./fur";
import { ChimeraEyes } from "./chimeraEyes";
import { elderHinge, elderEyes, broodEyes, feelerRoot, pincerTip, stingPoint, type CentipedeSculpt } from "./centipedeSculpt";
import { nth, type Entity } from "./rules/ecs";
import { Crawler as CrawlerBody, crawlers, Facing, Position, Ring, rings, type CrawlerRow, type RingRow } from "./rules/schema";
import type { Blow } from "./sever";
import { groundY } from "./world";

// These parts remember nothing. Whatever has to last from one tick to the next
// is in the rows of the rings and crawlers. A pose either takes a step, which
// moves those rows on, or stands still and only shows what they already say.

const {sin,cos,PI} = Math;
const smooth=T.MathUtils.smoothstep;
const v=()=>new T.Vector3();
const up=new T.Vector3(0,1,0), forward=new T.Vector3(0,0,1);
const handScale=.5;
const along=v(), across=v(), vertical=v(), matrix=new T.Matrix4();

// Keep the dorsal surface on the outside of the bend. A fixed up-vector
// flips a link when the raised tail passes through vertical.
function span(mesh:T.Mesh, start:T.Vector3, end:T.Vector3, width:number, heading:number) {
  along.subVectors(end,start);
  const length=along.length();
  mesh.position.copy(start);
  if(length<.00001) {
    mesh.quaternion.identity();
    mesh.scale.setScalar(.0001);
    return;
  }
  along.divideScalar(length);
  across.set(cos(heading),0,-sin(heading));
  vertical.crossVectors(along,across).normalize();
  across.crossVectors(vertical,along);
  mesh.scale.set(width,width,length);
  mesh.quaternion.setFromRotationMatrix(matrix.makeBasis(across,vertical,along));
}

const contact=.62;
export class Arm {
  readonly upper:T.Mesh;
  readonly forearm:T.Mesh;
  readonly hand:T.Mesh;
  readonly parts:readonly T.Mesh[];
  private readonly reachCenter=v();
  private readonly target=v();
  private readonly shoulder=v();
  private readonly elbow=v();

  constructor(model:CentipedeSculpt, readonly side:number, readonly row:RingRow["arms"][number]) {
    this.upper=model.part("upper");
    this.forearm=model.part("forearm");
    this.hand=model.part("hand",side);
    this.parts=[this.upper,this.forearm,this.hand];
  }

  // Shoulder, elbow, wrist and knuckles.
  joints() {
    const {upper,forearm,hand}=this;
    const knuckles=v().set(0,0,.44*hand.scale.x).applyQuaternion(hand.quaternion).add(hand.position);
    return [upper.position.clone(),forearm.position.clone(),hand.position.clone(),knuckles];
  }

  // Carry the palm on through its step. True when it has just come down.
  private step(t:number,swing:number,lift:number,scale:number,fold:number,direction:T.Vector3) {
    const {row,reachCenter,target}=this, {palm,start}=row;
    // Reach ahead of this ring's travel, including sideways during a
    // lash. The palm stays on that patch as the shoulder pulls past it.
    target.copy(reachCenter).addScaledVector(direction,.56*scale);
    if(!row.initialized) {
      palm.copy(target);
      start.copy(palm);
      row.initialized=true;
    }
    const landed=!row.planted && t<contact;
    if(t<contact) {
      if(landed)palm.copy(target);
      start.copy(palm);
    } else {
      palm.lerpVectors(start,target,smooth(swing,0,1));
      palm.y+=lift*.207*scale;
    }
    row.planted=t<contact;
    // A sudden turn, a split or a pounce can carry a shoulder beyond
    // its reach. Let only that hand slip until the next planted step.
    palm.sub(reachCenter).clampLength(0,.79*scale).add(reachCenter);
    palm.lerp(reachCenter,fold);
    return landed;
  }

  pose(base:T.Mesh, phase:number, fold:number, direction:T.Vector3, ripple:number, still:boolean) {
    const k=this.side, scale=base.scale.x, yaw=base.rotation.y, {palm}=this.row;
    const t=(phase+(k===1 ? .5 : 0))%1;
    const swing=Math.max(0,(t-contact)/(1-contact));
    const lift=sin(PI*swing)*direction.length();
    const spread=1.33-.49*fold;
    const outward=yaw+k*1.21;
    this.shoulder.set(.526*k,-.074,.08).multiplyScalar(scale).applyQuaternion(base.quaternion).add(base.position);
    this.reachCenter.set(k*spread*scale,0,(.12-.38*fold)*scale)
      .applyAxisAngle(up,yaw).add(base.position);
    this.reachCenter.y=groundY+.068*handScale*scale;
    const landed=!still && this.step(t,swing,lift,scale,fold,direction);
    this.elbow.lerpVectors(this.shoulder,palm,.54);
    const dx=palm.x-this.shoulder.x, dz=palm.z-this.shoulder.z;
    const reach=Math.hypot(dx,dz)/scale;
    const pull=Math.min(t/contact,1);
    this.elbow.y+=scale*(.165+.33*Math.sqrt(Math.max(.01,1-(reach/1.64)**2))+.105*lift-.4*fold);
    this.elbow.x+=scale*(.36*sin(outward)-.41*sin(yaw));
    this.elbow.z+=scale*(.36*cos(outward)-.41*cos(yaw));
    this.elbow.addScaledVector(direction,-.24*scale*sin(PI*pull));
    this.hand.position.copy(palm);
    // Pass weight from one side to the other without moving the planted
    // contacts used by the walking gait. The unloaded hand curls up.
    const flex=k*ripple, curl=Math.max(0,flex)**2;
    if(ripple) {
      this.elbow.y+=scale*.16*flex;
      this.elbow.x+=scale*(.12*ripple*cos(yaw)+.24*flex*sin(yaw));
      this.elbow.z+=scale*(.24*flex*cos(yaw)-.12*ripple*sin(yaw));
      this.hand.position.y+=scale*.17*curl;
      this.hand.position.x-=scale*.18*curl*sin(outward);
      this.hand.position.z-=scale*.18*curl*cos(outward);
    }
    span(this.upper,this.shoulder,this.elbow,scale,outward);
    span(this.forearm,this.elbow,this.hand.position,scale,outward);
    this.hand.scale.setScalar(scale*handScale);
    this.hand.rotation.set(.24*lift-.12*lift*cos(PI*swing)-.86*fold+.38*curl,yaw+k*(.6+.3*lift+.21*curl),-.22*k*lift,"YXZ");
    return landed;
  }
}

// Keep the posed links and constrain shoulder, elbow, wrist and knuckles
// while the severed arm takes the momentum of the blow and tumbles. Only the
// screen follows it down.
export class FallenArm {
  private readonly joints:T.Vector3[];
  private readonly speeds:T.Vector3[];
  private readonly lengths:number[];
  private readonly previous:T.Vector3[];
  private readonly change=v();
  private age=0;
  constructor(private readonly arm:Arm,base:T.Mesh,private readonly size:number,joints:readonly T.Vector3[],blow:Blow) {
    this.joints=joints.map(p=>p.clone());
    this.previous=this.joints.map(p=>p.clone());
    this.lengths=this.joints.slice(1).map((p,i)=>p.distanceTo(this.joints[i]));
    const outward=v().set(arm.side,0,0).applyQuaternion(base.quaternion);
    const kick=Math.min(5.3,1.6+blow.speed*.14);
    this.speeds=this.joints.map((_,i)=>blow.travel.clone().multiplyScalar(kick*(1-.18*i))
      .addScaledVector(outward,2.56+.23*i).setY(4.8-1.07*i+blow.travel.y));
    this.lay();
  }
  // False once it has sunk into the soil, or if the arm was never lost after all.
  update(dt:number) {
    this.age+=dt;
    if(this.age>=3 || this.arm.row.present)return false;
    // The smaller palm still carries a full-sized elbow after separation.
    const armScale=this.size, palmScale=this.size*handScale, points=this.joints;
    if(dt>0 && this.age<1.75) {
      for(let i=0;i<4;i++) {
        this.previous[i].copy(points[i]);
        this.speeds[i].y-=21*dt;
        points[i].addScaledVector(this.speeds[i],dt);
      }
      for(let pass=0;pass<4;pass++) {
        for(let j=0;j<3;j++) {
          const d=this.change.subVectors(points[j+1],points[j]);
          d.multiplyScalar(.5*(1-this.lengths[j]/Math.max(.001,d.length())));
          points[j].add(d);
          points[j+1].sub(d);
        }
        for(let i=0;i<4;i++)points[i].y=Math.max(groundY+(i<2 ? .124*armScale : .067*palmScale),points[i].y);
      }
      for(let i=0;i<4;i++) {
        const speed=this.speeds[i].subVectors(points[i],this.previous[i]).multiplyScalar(1/dt);
        if(points[i].y<=groundY+(i<2 ? .125*armScale : .068*palmScale))speed.multiplyScalar(Math.exp(-12*dt));
      }
    }
    this.lay();
    return true;
  }
  private lay() {
    const {upper,forearm,hand,parts}=this.arm, points=this.joints;
    const sink=.48*smooth(this.age,2,3);
    const heading=(i:number)=>Math.atan2(points[i+1].x-points[i].x,points[i+1].z-points[i].z);
    span(upper,points[0],points[1],this.size,heading(0));
    span(forearm,points[1],points[2],this.size,heading(1));
    hand.position.copy(points[2]);
    hand.scale.setScalar(this.size*handScale);
    hand.rotation.set(-Math.asin(T.MathUtils.clamp((points[3].y-points[2].y)/this.lengths[2],-1,1)),heading(2),0,"YXZ");
    for(const mesh of parts) {
      mesh.position.y-=sink;
      mesh.visible=true;
      mesh.updateMatrixWorld();
    }
  }
}

export class Segment {
  readonly id:Entity;
  readonly row:RingRow;
  readonly pos:T.Vector3;
  private readonly facing:{yaw:number};
  readonly shell:T.Mesh;
  // The arms it still has, and everything a blade can meet on this ring.
  readonly arms:Arm[]=[];
  readonly parts:T.Mesh[]=[];
  // Where it stood when its hands were placed.
  readonly stand=v();
  private readonly pair:readonly Arm[];
  private readonly stumps:readonly T.Mesh[];
  private readonly shield:T.BufferGeometry;

  constructor(private readonly model:CentipedeSculpt,index:number) {
    this.id=nth(rings,index);
    this.row=Ring.of(this.id);
    this.pos=Position.of(this.id).at;
    this.facing=Facing.of(this.id);
    this.shell=model.part("trunk");
    this.shield=this.shell.geometry;
    this.stumps=[model.part("stump"),model.part("stump")];
    this.pair=[new Arm(model,1,this.row.arms[0]),new Arm(model,-1,this.row.arms[1])];
  }
  get yaw() {return this.facing.yaw;}
  set yaw(yaw:number) {this.facing.yaw=yaw;}
  get pace() {return this.row.pace;}
  // Without one arm, the ring rolls toward that side.
  private get missingSide() {
    return this.pair.reduce((sum,arm)=>sum+(arm.row.present ? 0 : arm.side),0);
  }

  // Wear the socket of a neck or an ordinary shield, and the arms that are left.
  fit(front:boolean,glowDots:number,seen:boolean) {
    const {shell,arms,parts}=this;
    if(front)this.model.fitCollar(shell);
    else shell.geometry=this.shield;
    shell.userData.glowDots=glowDots;
    shell.visible=seen;
    arms.length=parts.length=0;
    parts.push(shell);
    for(const [i,arm] of this.pair.entries()) {
      const {present}=arm.row, stump=this.stumps[i];
      if(present) {
        arms.push(arm);
        parts.push(...arm.parts);
      } else parts.push(stump);
      stump.visible=seen && !present;
      for(const mesh of arm.parts)mesh.visible=seen && present;
    }
  }

  // The arm on one side, for the screen to drop once it has been cut off.
  armOn(side:number) {return this.pair[side>0 ? 0 : 1];}
  severArm(mesh:T.Mesh,blow:Blow) {
    const struck=this.arms.find(a=>a.parts.includes(mesh));
    const side=(blow.point.x-this.pos.x)*cos(this.yaw)-(blow.point.z-this.pos.z)*sin(this.yaw);
    const arm=struck ?? this.arms[side>=0 ? 0 : 1] ?? this.arms[0];
    arm.row.present=false;
    this.arms.splice(this.arms.indexOf(arm),1);
    for(const part of arm.parts)part.visible=false;
    const stump=this.stumps[arm.side>0 ? 0 : 1];
    stump.visible=true;
    this.parts.splice(this.parts.indexOf(arm.upper),3,stump);
    this.poseStump(stump,arm.side);
    // Another blade can meet it in this same tick.
    stump.updateMatrixWorld();
    return arm;
  }

  private poseStump(stump:T.Mesh,side:number) {
    stump.position.set(.686*side,-.033,.084)
      .multiplyScalar(this.shell.scale.x).applyQuaternion(this.shell.quaternion).add(this.shell.position);
    stump.quaternion.copy(this.shell.quaternion);
    stump.rotateY(side*PI/2);
    stump.scale.copy(this.shell.scale);
  }

  private step(dt:number,size:number) {
    const {row,pos}=this, {direction}=row;
    const travel=direction.subVectors(pos,row.prior).length();
    row.pace=dt>0 ? travel/dt : 0;
    direction.divideScalar(Math.max(travel,dt*.65,.00001));
    row.prior.copy(pos);
    row.phase=(row.phase+Math.min(.30,travel/(1.83*size)))%1;
    row.recoil=Math.max(0,row.recoil-dt*2.6);
  }

  pose(dt:number,size:number,time:number,lift:number,fold:number,ripple:number,shift:T.Vector3,still:boolean) {
    const {row,shell,stand}=this;
    if(!still)this.step(dt,size);
    stand.subVectors(this.pos,shift);
    const beat=2*PI*row.phase;
    const hit=sin(PI*row.recoil);
    shell.position.copy(stand);
    // The underside of the abdominal loft reaches about .47 below its
    // center. Keep it grazing the soil even at the top of a pull.
    shell.position.y=groundY+size*(.442+lift+.009*cos(beat*2)+.007*sin(3*time+beat)-.055*hit-.22*fold);
    if(ripple) {
      shell.position.x+=.165*size*ripple*cos(this.yaw);
      shell.position.z-=.165*size*ripple*sin(this.yaw);
    }
    shell.rotation.set(-lift*.22,this.yaw,.103*sin(beat)+.14*ripple-this.missingSide*(.105+.36*hit)+fold*1.91,"YXZ");
    shell.scale.setScalar(size);
    for(const [i,arm] of this.pair.entries())if(!arm.row.present)this.poseStump(this.stumps[i],arm.side);
    let plant:T.Vector3|undefined;
    for(const arm of this.arms)
      if(arm.pose(shell,row.phase,fold,row.direction,ripple,still) && row.pace>.35 && !fold)plant=arm.hand.position;
    return plant;
  }
}

export class ElderHead {
  readonly neck:T.Mesh;
  readonly crown:T.Mesh;
  readonly napePlate:T.Mesh;
  private readonly nape=v();
  private readonly crest=v();
  readonly skull:T.Mesh;
  readonly gaze?:ChimeraEyes;
  private readonly beard?:FurSpring;
  readonly jaw:T.Mesh;
  readonly feelers:T.Mesh[];
  readonly pincers:T.Mesh[];
  readonly parts:T.Mesh[];
  readonly mouth=v();
  readonly tips=[v(),v()];
  readonly original:boolean;
  private readonly row:CrawlerRow;
  private readonly hinge=new T.Quaternion();
  constructor(model:CentipedeSculpt,index:number,bare:boolean) {
    const original=this.original=index===0;
    this.row=CrawlerBody.of(nth(crawlers,index));
    this.neck=model.part("neck");
    this.crown=model.part("crown");
    this.napePlate=model.part("napePlate");
    this.skull=model.part(original ? "skull" : "broodSkull");
    this.jaw=model.part("jaw");
    if(!bare) {
      this.gaze=new ChimeraEyes(this.skull,this.skull,original ? elderEyes : broodEyes);
      this.beard=new FurSpring(this.jaw,new T.Vector3(0,-.17,.39),21);
    }
    this.feelers=[model.part("feeler",-1),model.part("feeler")];
    this.pincers=[model.part("pincer",-1),model.part("pincer")];
    this.parts=[this.neck,this.napePlate,this.crown,this.skull,this.jaw,...this.feelers,...this.pincers];
  }

  // The eyes follow the prey and go out with the last breath. The beard swings
  // after the chin.
  dress(dt:number,time:number,alive:boolean,watch?:T.Vector3) {
    const gaze=this.gaze!;
    if(alive)gaze.wake();
    else gaze.stop();
    if(watch)gaze.track(watch,dt);
    this.beard!.update(time);
  }
  // Find the mouth and the points of the pincers on joints that were laid out
  // from a snapshot.
  locate() {
    const {skull,jaw}=this;
    const {x,w}=this.hinge.copy(skull.quaternion).invert().multiply(jaw.quaternion);
    this.mouth.set(0,-.262-.29*Math.atan(x/w),.45).applyMatrix4(skull.matrix);
    for(let i=0;i<2;i++)
      this.tips[i].set((i===0 ? -1 : 1)*pincerTip[0],pincerTip[1],pincerTip[2]).applyMatrix4(this.pincers[i].matrix);
  }

  pose(link:Segment,time:number,size:number,load:number,snap:number,close:number,fold:number,
    display?:{tension:number;turn:number;clench:number}) {
    const growth=smooth(this.row.headAge,.04,.51);
    const r=size*(.015+.985*growth);
    const tense=display?.tension ?? 0, clench=display?.clench ?? 0;
    const turn=tense*(display?.turn ?? 0), yaw=link.yaw+turn, bend=1-cos(turn);
    const recoil=sin(PI*link.row.recoil);
    // Pivot at the collar instead of swinging the whole head around the
    // center of the first ring. Keep the socket offset as a new head grows.
    const socket=.23*link.shell.scale.x;
    const reach=T.MathUtils.lerp(socket+(.69-.095*load)*r,1.55*r,snap);
    // Extend the outside of the bend so the ear clears the arm socket.
    this.skull.position.set(r*(.037*sin(time*4)*(1-tense)+.54*sin(turn)),0,
      reach+r*(.09*clench+.35*bend+.082*recoil*load)).applyAxisAngle(up,link.yaw).add(link.shell.position);
    this.skull.rotation.set(-.11-.29*load+.225*snap-.20*recoil+.64*fold-.18*tense+.09*clench,yaw+.048*sin(2*time)*(1-tense),
      .103*cos(time*1.88)*(1-tense)+.19*recoil+1.45*fold,"YXZ");
    this.skull.scale.set(1.34*r,1.07*r,1.19*r);
    this.skull.updateMatrix();
    this.jaw.position.set(...elderHinge).applyMatrix4(this.skull.matrix);
    this.jaw.scale.copy(this.skull.scale);
    this.jaw.quaternion.copy(this.skull.quaternion);
    const gape=T.MathUtils.lerp(.164+.056*sin(time*5)+.55*load+.20*(snap-close)+.21*recoil,.62-.55*clench,tense);
    this.jaw.rotateX(gape);
    // Use the two low corners of the moving chin as ground contacts.
    // Opening the jaw rocks the head up just enough to clear the soil.
    this.jaw.updateMatrix();
    const m=this.jaw.matrix.elements;
    const chin=m[13]-.183*m[5]-.061*Math.abs(m[1])+Math.min(.25*m[9],.296*m[9]);
    const clearance=r*(.082+.014*sin(3*time)+.064*load);
    const lift=(groundY+clearance-chin)*growth*(1-fold);
    this.skull.position.y+=lift;
    this.jaw.position.y+=lift;
    this.skull.updateMatrix();
    const collar=Math.min(link.shell.scale.x,r);
    this.crest.set(0,-.1,-.308).applyMatrix4(this.skull.matrix);
    span(this.neck,link.shell.position,this.crest,collar,yaw);
    // Fold the soft neck down as the chin draws back. The nape plate
    // pivots downward here, even while the shoulders are rising.
    const tuck=load*(1-snap);
    this.neck.scale.x*=1-.92*bend;
    this.neck.scale.y*=.83-.48*tuck;
    this.neck.position.y-=r*(.108*tuck+.05*recoil+.092*bend);
    // Keep the entire lip in skull space through roll, jaw lift and growth.
    this.crown.position.copy(this.skull.position);
    this.crown.quaternion.copy(this.skull.quaternion);
    this.crown.scale.copy(this.skull.scale);
    this.crest.set(0,.205+.032*snap-.038*tuck-.034*recoil,-.434-.078*tuck).applyMatrix4(this.skull.matrix);
    // The collar can roll hard to one side after losing an arm. Slide
    // inside the socket on the spine axis so its lip can't lever the
    // nape plate sideways through the lower edge behind either ear.
    this.nape.set(0,.192-.044*tuck,.082+.04*tuck).multiplyScalar(link.shell.scale.x)
      .applyAxisAngle(up,link.yaw).add(link.shell.position);
    span(this.napePlate,this.nape,this.crest,collar,yaw);
    this.napePlate.scale.x*=.92-1.06*bend;
    this.mouth.set(0,-.262-.145*gape,.45).applyMatrix4(this.skull.matrix);
    for(let i=0;i<2;i++) {
      const p=this.pincers[i], f=this.feelers[i], k=i===0 ? -1 : 1;
      // A quick lift, smaller counter-flick, then a pause. Offset both
      // clocks so the two brows rarely probe at the same time.
      const beat=time*(1.47+i*.34)+.117*sin(4*time+i)+i*.54;
      const t=beat-Math.floor(beat);
      const flick=(smooth(t,0,.102)-smooth(t,.102,.33)
        -.42*(smooth(t,.21,.33)-smooth(t,.33,.48)))*(.76+.24*sin(beat*2.64));
      const twitch=(.067*sin(time*4.7+i*2.3)+.23*flick)*(1-fold);
      f.position.set(k*feelerRoot[0],feelerRoot[1],feelerRoot[2]).applyMatrix4(this.skull.matrix);
      f.scale.copy(this.skull.scale);
      f.quaternion.copy(this.skull.quaternion);
      f.rotateY(k*(twitch+.25*load-.18*snap+.19*tense-.12*clench));
      f.rotateZ(k*(twitch*.95+.064*sin(time*2.1+i)*(1-fold)+.14*recoil-.35*fold));
      // Hinge behind the teeth. Follow the gap between the jaws as they
      // open, then bring the little hooks together in front of the lips.
      p.position.set(k*.092,-.259-.11*gape,.362+.039*snap).applyMatrix4(this.skull.matrix);
      p.scale.setScalar(r*1.19);
      p.quaternion.copy(this.skull.quaternion);
      p.rotateX(.14+.41*gape+.025*sin(time*4+i)-.105*close);
      const spread=.127+.038*sin(time*5)+.49*load+.24*snap-.36*close;
      p.rotateY(k*T.MathUtils.lerp(spread,.004+.72*(1-clench),tense));
      p.updateMatrix();
      this.tips[i].set(k*pincerTip[0],pincerTip[1],pincerTip[2]).applyMatrix4(p.matrix);
    }
  }
}

export class StingTail {
  readonly parts:T.Mesh[];
  readonly barbs:T.Mesh[];
  readonly tips=[v(),v()];
  readonly previousTips=[v(),v()];
  readonly tip=v();
  readonly fork=v();
  private readonly shield:T.Mesh;
  private readonly roots:T.Mesh[];
  private readonly shanks:T.Mesh[];
  private readonly base=v();
  private readonly knee=v();
  private readonly ankle=v();
  private readonly end=v();
  private readonly forward=v();
  private readonly sideways=v();
  constructor(model:CentipedeSculpt) {
    this.shield=model.part("tailShield");
    this.roots=[model.part("tailLink"),model.part("tailLink")];
    this.shanks=[model.part("tailShank"),model.part("tailShank")];
    this.barbs=[model.part("barb"),model.part("barb")];
    this.parts=[this.shield,...this.roots,...this.shanks,...this.barbs];
  }

  // Clip a sweep at the first shield on its path. Allow each branch to
  // fold independently so the outside hook can still finish its swing.
  private clearSpine(segments:Segment[],head:T.Vector3,size:number) {
    const dx=this.end.x-this.base.x, dz=this.end.z-this.base.z;
    const length2=dx*dx+dz*dz;
    let t=1;
    for(let j=-1;j<segments.length;j++) {
      const center=j<0 ? head : segments[j].stand;
      const x=this.base.x-center.x, z=this.base.z-center.z;
      const along=-(dx*x+dz*z);
      if(along<=0)continue;
      const radius=(j===segments.length-1 ? .78 : 1.04)*size;
      const gap=x*x+z*z-radius*radius;
      const disc=along*along-length2*gap;
      if(disc>0)t=Math.min(t,Math.max(0,gap/(along+Math.sqrt(disc))));
    }
    this.end.x=this.base.x+t*dx;
    this.end.z=this.base.z+t*dz;
  }

  // Find the hooks on joints that were laid out from a snapshot.
  locate() {
    this.fork.set(0,0,1).applyMatrix4(this.shield.matrix);
    for(let i=0;i<2;i++)this.tips[i].set(...stingPoint).applyMatrix4(this.barbs[i].matrix);
    this.tip.lerpVectors(this.tips[0],this.tips[1],.5);
  }

  pose(age:number,heading:number,segments:Segment[],head:T.Vector3,size:number,time:number,load:number,thrust:number,target:T.Vector3,fold:number,lash:number) {
    const last=segments[segments.length-1];
    const growth=.015+.985*smooth(age,.015,.47), r=size*growth;
    const rest=(1-load)*(1-thrust)*(1-fold);
    const yaw=heading+.105*sin(3.27*time)*rest;
    this.forward.copy(forward).applyAxisAngle(up,yaw);
    this.sideways.set(cos(yaw),0,-sin(yaw));
    // The black terminal plate stays in line with the abdomen while the
    // two red sockets pivot and the amber joints spread apart above it.
    const spine=last.yaw+PI;
    this.fork.set(0,-.088,.965).multiplyScalar(r).applyAxisAngle(up,spine).add(last.shell.position);
    span(this.shield,last.shell.position,this.fork,r,spine);
    for(let i=0;i<2;i++){
      const k=i*2-1;
      const tremor=sin(time*6.3+k*1.52)+.39*sin(time*13.4+k*.5);
      this.previousTips[i].copy(this.tips[i]);
      this.base.set(k*.204,-.016,-.102).multiplyScalar(r).applyAxisAngle(up,spine).add(this.fork);
      this.end.copy(this.fork).addScaledVector(this.forward,r*(1.96-.85*load+.096*rest*tremor));
      this.end.y=groundY+r*(.187+.092*rest*tremor+1.46*load)+(this.fork.y-groundY)*(1-growth);
      this.end.lerp(target,thrust).addScaledVector(this.sideways,k*r*
        ((1.01+.09*rest*tremor+.28*load)*(1-thrust)+.208*thrust)*(1-.65*fold));

      this.clearSpine(segments,head,r);
      // Lead the sweep with the knee and snap the distal hook after it.
      this.knee.lerpVectors(this.base,this.end,.42);
      this.knee.addScaledVector(this.sideways,r*(k*(.13+.29*load)-lash*.52*(load+thrust)));
      this.knee.y+=r*(1-fold)*(.80+.058*rest*tremor+.23*load-.54*thrust);
      this.ankle.lerpVectors(this.knee,this.end,.55);
      this.ankle.addScaledVector(this.sideways,r*(.103*k-lash*.14*thrust));
      this.ankle.y+=r*(1-fold)*(.188+.09*load-.133*thrust);
      span(this.roots[i],this.base,this.knee,r,yaw);
      span(this.shanks[i],this.knee,this.ankle,r,yaw);
      const barb=this.barbs[i];
      span(barb,this.ankle,this.end,r,yaw);
      barb.updateMatrix();
      this.tips[i].set(...stingPoint).applyMatrix4(barb.matrix);
    }
    this.tip.lerpVectors(this.tips[0],this.tips[1],.5);
  }
}
