// Ram anatomy in three dimensions. The orthographic plate supplies pigment;
// its overlapping horn, cheek and beard silhouettes are never used as solid geometry.
import * as T from "three";
import { orbitalSculpt } from "./chimeraEyes";
import { dorsalLocks } from "./lionMane";
import { skinFrame, type Surface as Skinned } from "./skin";
import type { Joint } from "./skeleton";
import { type Columns, flag, vec3 } from "./rules/columns";
import type { BladeVolume } from "./swordHitbox";
import type { AtlasUniform } from "./enemyAtlases";
import { sweptHorn } from "./hornSurface";
import { type Splat, splatGeometry, splatMesh } from "./splats";

const v = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const tau = Math.PI*2;
const scale = v(1.40,1.06,1.10);
const fromPlate = (x:number,y:number,z:number) => v((0.5-x)*scale.x,(0.5-y)*scale.y,(z-0.5)*scale.z);
const plateFromHead = new T.Matrix4().makeScale(-1/scale.x,-1/scale.y,1/scale.z).setPosition(0.5,0.5,0.5);
export const ramShoulder = v(-0.25,0.31,-0.20);
export const ramHeadCenter = v(-0.31,0.74,-0.63);
export const ramLip = fromPlate(.5,.66,.024);
// This is the atlas joint behind the skull. It is also the cut surface after severing.
export const ramJoint = ramHeadCenter.clone().add(v(0,0.12,0.18));
export const ramJointAxis = v(-0.18,0.46,-0.87).normalize();

// The poll can turn the horns onto a target before the muscles lower down
// the neck have brought their weight around. These angles are shoulder-local.
export const ramNeck = {
  neckAngles: vec3(), neckSpeed: vec3(), pollAngles: vec3(), pollSpeed: vec3(), lastMount: vec3(), mountSpeed: vec3(), initialized: flag(),
};
export type RamNeck = Columns<typeof ramNeck>;
const mount = v(), lag = v(), local = v(), upright = v(), target = v(), inverse = new T.Quaternion();

function spring(angles:T.Vector3, speed:T.Vector3, goal:T.Vector3, rate:number, dt:number) {
  // Bounded substeps keep the heavy, slightly underdamped return consistent on phones.
  const steps = Math.max(1,Math.ceil(dt*120)), h = dt/steps;
  for (let i=0;i<steps;i++) {
    const drag = Math.exp(-1.65*rate*h);
    speed.multiplyScalar(drag).addScaledVector(local.subVectors(goal,angles),rate*rate*h);
    angles.addScaledVector(speed,h);
  }
}

export function poseRamNeck(springs: RamNeck, e: number, bones: {neck: Joint; skull: Joint}, dt:number, player:T.Vector3|undefined, time:number,
{nod, bank, brace, lift, watchFlank}: {nod:number; bank:number; brace:number; lift:number; watchFlank:boolean}) {
  const {neck: base, skull} = bones, parent = base.parent!;
  parent.localToWorld(mount.copy(ramShoulder));
  parent.getWorldQuaternion(inverse).invert();
  upright.set(0,1,0).applyQuaternion(inverse);
  const reset = !springs.initialized[e] || dt>.2 || mount.distanceToSquared(springs.lastMount.at(e))>4;
  if (reset || dt<=0) {
    springs.mountSpeed.at(e).set(0,0,0);
    lag.set(0,0,0);
  } else {
    const velocity = local.subVectors(mount,springs.lastMount.at(e)).multiplyScalar(1/dt);
    springs.mountSpeed.at(e).lerp(velocity,-Math.expm1(-6*dt));
    lag.subVectors(springs.mountSpeed.at(e),velocity).applyQuaternion(inverse).clampLength(0,6);
  }
  springs.lastMount.at(e).copy(mount);

  let gazeYaw=.16, gazePitch=0;
  if (player) {
    // Track from the neutral poll, independently of last frame's head pose.
    target.copy(player).y+=1.05;
    parent.worldToLocal(target).sub(ramShoulder).sub(ramJoint);
    gazeYaw=T.MathUtils.clamp(Math.atan2(-target.x,Math.max(.48,-target.z)),-.90,1.22);
    gazePitch=T.MathUtils.clamp(Math.atan2(target.y,Math.hypot(target.x,target.z)),-.65,.38);
  }
  // While the lion leads, briefly check the exposed flank, then reacquire
  // the player. The neck follows after the muzzle starts to turn.
  if (watchFlank) {
    const beat=(time+1.1)%5.7;
    const glance=T.MathUtils.smootherstep(beat,.3,.78)*(1-T.MathUtils.smootherstep(beat,1.1,1.85));
    gazeYaw+=glance*Math.min(.46,1.25-gazeYaw);
    gazePitch+=.17*glance;
  }
  const free=1-brace, breath=Math.sin(time*2.3);
  const pitchLag=.065*lag.y+.046*lag.z;
  const rollLag=-.074*lag.x;
  const goal=target.set(
    free*(.09+.40*gazePitch+.074*breath+nod+pitchLag)+lift-1.02*brace,
    free*(.14+.51*gazeYaw)+.16*brace,
    free*(.20*gazeYaw+bank+rollLag)+.035
  );
  if (reset) { springs.neckAngles.at(e).copy(goal); springs.neckSpeed.at(e).set(0,0,0); }
  spring(springs.neckAngles.at(e),springs.neckSpeed.at(e),goal,9+5*brace,dt);
  const neck=springs.neckAngles.at(e);
  base.rotation.set(neck.x,neck.y,neck.z,"YXZ");
  base.position.copy(ramShoulder);
  base.position.y+=.075*nod-.13*brace;

  // Stabilize the eyes against the rolling shoulder while the poll flexes
  // over the moving neck. Let the horns settle into the committed lane.
  goal.set(free*(.84*gazePitch-.68*neck.x+.55*Math.atan2(upright.z,upright.y))-.30*brace+.35*lift,
    free*(gazeYaw-.78*neck.y+.055*Math.sin(time*1.27)),
    free*(.67*Math.atan2(-upright.x,upright.y)-.70*neck.z+.12*gazeYaw));
  if (reset) { springs.pollAngles.at(e).copy(goal); springs.pollSpeed.at(e).set(0,0,0); }
  spring(springs.pollAngles.at(e),springs.pollSpeed.at(e),goal,15+3*brace,dt);
  const poll=springs.pollAngles.at(e);
  skull.rotation.set(poll.x,poll.y,poll.z,"YXZ");
  springs.initialized[e]=1;
}
const curve = (points:T.Vector3[]) => new T.CatmullRomCurve3(points,false,"catmullrom",0.45);
type SkinPoint = { p:T.Vector3; radial:T.Vector3; map?:T.Vector3 };
type Surface = (angle:number,t:number) => SkinPoint;

class RamCoat {
  private samples:Splat[]=[];
  private maps:number[]=[];
  private seed=7223;
  private random() {
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0;
    return this.seed/4294967296;
  }
  private add(sample:Splat,map=v()) {
    this.samples.push(sample);
    this.maps.push(map.x,map.y,map.z);
  }
  sockets(){ for(const sample of orbitalSculpt(1,this.samples)) this.add(sample); }
  skin(shape:Surface, rings:number, around:number, horn=false) {
    for(let j=0;j<rings;j++) for(let i=0;i<around;i++) {
      const t=(j+0.5)/rings, a=tau*(i+0.5+0.25*(j%2))/around;
      const {p,radial,map}=shape(a,t);
      const du=shape(a+tau*0.46/around,t).p.sub(shape(a-tau*0.46/around,t).p);
      const dv=shape(a,t+0.46/rings).p.sub(shape(a,t-0.46/rings).p);
      const w=du.length(),h=dv.length();
      const n=du.clone().cross(dv).normalize();
      if(n.dot(radial)<0)n.negate();
      const u=du.normalize(), tangent=n.clone().cross(u);
      const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,tangent,n));
      this.add({p:p.toArray(),s:[w*0.93,h*0.97,Math.max(0.002,Math.min(w,h)*0.17)],q,c:0x958270,...horn && {horn:sweptHorn("horn",q,T.MathUtils.smoothstep(t,.25,1))}},map);
    }
  }
  wool(shape:Surface,count:number,flow:(a:number,t:number)=>T.Vector3,patch:(a:number,t:number)=>boolean, rootTone?:(t:number)=>number) {
    for(let i=0;i<count;i++) {
      const a=tau*this.random(), t=this.random();
      if(!patch(a,t)) continue;
      const {p,radial}=shape(a,t);
      const length=flow(a,t).multiplyScalar(0.70+0.54*this.random());
      const n=radial.clone().normalize();
      length.addScaledVector(n,0.006+0.013*this.random());
      const direction=length.clone().normalize();
      const u=direction.clone().cross(n);
      if(u.lengthSq()<0.001) u.crossVectors(direction,v(1,0,0));
      u.normalize();
      const q=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,direction,u.clone().cross(direction)));
      const width=0.0038+0.0052*this.random();
      const colors=[0x3c332e,0x4e4038,0x52463e,0x67594d,0x483b32];
      this.add({p:p.addScaledVector(n,-0.012).addScaledVector(length,0.5).toArray(),
        q,s:[width,length.length()*0.55,0.004],fiber:true,c:new T.Color(colors[Math.floor(this.random()*colors.length)]).lerp(new T.Color(0x977656),rootTone?.(t) ?? 0).getHex()});
    }
  }
  growLionRuff() {
    for (const lock of dorsalLocks(this.samples, ramShoulder)) this.add(lock);
  }
  geometry() {
    const geometry=splatGeometry(this.samples);
    geometry.setAttribute("ramMap",new T.InstancedBufferAttribute(new Float32Array(this.maps),3));
    return geometry;
  }
}

export function ramMesh(geometry:T.BufferGeometry,plate:AtlasUniform) {
  const mesh=splatMesh(geometry,true), material=mesh.material;
  Object.assign(material.defines,{REBUILT_CREATURE:1,CHIMERA_RAM:1});
  Object.assign(material.uniforms,{creaturePlate:plate,partToPlate:{value:plateFromHead},
    plateRow:{value:1},furLag:{value:v()}});
  return mesh;
}

function upperNeck():Surface {
  const spine=curve([v(0.16,-0.25,0.17),v(0.06,0.035,0.21),v(-0.13,0.36,0.13),
    v(-0.25,0.67,-0.097),ramJoint]);
  // Width, throat-to-nape depth, and crest. The section fans into the withers,
  // narrows beneath the poll and carries a raised strap of muscle down each side.
  const section=curve([v(0.018,0.022,0.002),v(0.34,0.39,0.073),v(0.256,0.302,0.065),
    v(0.154,0.187,0.045),v(0.138,0.163,0.010)]);
  return (a,t)=>{
    const c=spine.getPoint(t), tangent=spine.getTangent(t);
    const side=v(1,0,0).addScaledVector(tangent,-tangent.x).normalize();
    const nape=side.clone().cross(tangent).normalize();
    const {x:w,y:d,z:crest}=section.getPoint(t);
    const s=Math.sin(a),co=Math.cos(a);
    const muscle=1+.023*Math.sin(15*a-5*t)*Math.sin(Math.PI*t)+0.075*Math.cos(2*(a-0.45*t))*Math.sin(Math.PI*t);
    const radial=side.multiplyScalar(co*w*muscle*(1-0.15*Math.max(0,-s)))
      .addScaledVector(nape,d*s+crest*Math.max(0,s)**4);
    return {p:c.add(radial),radial,map:v(.50+.105*co+.016*Math.sin(2*a+t),.32+.43*(1-t)+.03*s,1+.38*(1-t)+.025*Math.sin(7*a+t))};
  };
}

// Recover two closed contours directly from the photographed torso in its
// bind pose. Azimuth follows its cross-section, so the outside of the collar
// can run down the scapula while the inside crosses the ridge of the spine.
function witherContour(torso:T.BufferGeometry, radius:number) {
  const finish=torso.getAttribute("finish");
  const centers=torso.getAttribute("center"), angles:number[]=[],zs:number[]=[],rs:number[]=[];
  for(let i=0;i<centers.count;i++){
    const x=centers.getX(i),y=centers.getY(i),z=centers.getZ(i);
    if(finish.getX(i)<0 || y<-.10 || z< -1.16 || z>.70)continue;
    angles.push(Math.atan2(-x,y));zs.push(z);rs.push(Math.hypot(x,y));
  }
  const ring:T.Vector3[]=[];
  for(let i=0;i<64;i++){
    const a=tau*i/64,front=Math.max(0,-Math.sin(a));
    const phi=.51-(1.04-.10*front)*Math.cos(a)*radius;
    const z=-.25+(.75+.075*Math.cos(a))*Math.sin(a)*radius;
    let sum=0,area=0;
    for(let k=0;k<zs.length;k++){
      const dz=(zs[k]-z)/.073,da=(angles[k]-phi)/.14;
      const d=dz*dz+da*da;if(d>=5)continue;
      const weight=Math.exp(-d);sum+=rs[k]*weight;area+=weight;
    }
    const r=sum/area;
    if(!Number.isFinite(r))throw new Error("Ram shoulder contour missed the torso");
    ring.push(v(-r*Math.sin(phi),r*Math.cos(phi),z).sub(ramShoulder));
  }
  return new T.CatmullRomCurve3(ring,true,"catmullrom",.5);
}

function witherSkin(torso:T.BufferGeometry):Surface{
  const rim=witherContour(torso,1),inside=witherContour(torso,.78),neck=upperNeck(),join=.66;
  return (angle,t)=>{
    const a=((angle/tau)%1+1)%1;
    if(t>=join)return neck(angle,t);
    const root=rim.getPoint(a),toward=inside.getPoint(a).sub(root).multiplyScalar(2.65);
    // Start one splat deep. The initial tangent is the same as the fur under
    // it, not a circular wall protruding at right angles to the back.
    root.y-=.026;
    const end=neck(angle,join),upperTangent=neck(angle,join+.002).p.sub(neck(angle,join-.002).p).multiplyScalar(join/.004);
    const u=t/join,k=u*u*(3-2*u);
    const p=root.clone().lerp(end.p,k).addScaledVector(toward,u*(1-u)*(1-u)).addScaledVector(upperTangent,u*u*(u-1));
    // Two long extensor ridges converge under the poll. Leave the throat soft.
    const s=Math.sin(angle),c=Math.cos(angle),ridge=.046*Math.sin(Math.PI*u)**2*(.20+.80*c*c)*(.7+.3*s);
    p.addScaledVector(end.radial.clone().normalize(),ridge);
    const radial=v(-Math.sin(.51-1.04*c),Math.cos(.51-1.04*c),.21*s).lerp(end.radial.clone().normalize(),k).normalize();
    return {p,radial,map:v(.50+.105*c+.016*Math.sin(2*angle+t),.32+.43*(1-t)+.03*s,1+.38*(1-t)+.025*Math.sin(7*angle+t))};
  };
}

export function ramNeckGeometry(torso:T.BufferGeometry) {
  const coat=new RamCoat(),neck=witherSkin(torso);
  coat.skin(neck,43,62);
  coat.wool(neck,2450,(a,t)=>{
    // Hair changes direction with the skin. It lies along the back at the
    // root and combs down from the poll at the top of the living neck.
    const along=neck(a,Math.max(0,t-.009)).p.sub(neck(a,Math.min(1,t+.009)).p).normalize();
    return along.multiplyScalar(.037+.057*T.MathUtils.smoothstep(t,.20,.84)+.019*Math.max(0,-Math.sin(a)));
  },(a,t)=>t>.20+.10*Math.sin(3*a),t=>1-T.MathUtils.smoothstep(t,.27,.69));
  coat.growLionRuff();
  return coat.geometry();
}

function skullSkin():Surface {
  // At each depth along the skull, register the brow and jaw separately. This
  // preserves the convex nasal bridge, pinched muzzle and broad masseter.
  const sections=[
    [.013,.005,.626,.653],[.033,.049,.578,.686],[.092,.074,.501,.708],
    [.196,.083,.395,.654],[.300,.108,.290,.579],[.405,.140,.216,.562],
    [.507,.146,.195,.564],[.603,.137,.214,.527],[.706,.091,.260,.477],
    [.773,.040,.317,.431],[.788,.004,.363,.375],
  ];
  const sizes=curve(sections.map(([,width,top,bottom])=>v(width,top,bottom)));
  const depths=curve(sections.map(([z])=>v(0,0,z)));
  return (a,t)=>{
    const {x:w,y:top,z:bottom}=sizes.getPoint(t),z=depths.getPoint(t).z;
    const mid=(top+bottom)*0.5, s=Math.sin(a),co=Math.cos(a);
    const cheek=1+.095*Math.exp(-(((z-.45)/.115)**2))*(1-s*s);
    const y=mid+s*(bottom-top)*.5;
    const brow=Math.exp(-(((z-.352)/.076)**2)-(((y-.306)/.036)**2));
    const socket=Math.exp(-(((z-.358)/.053)**2)-(((y-.352)/.032)**2));
    const zygoma=Math.exp(-(((z-.36)/.077)**2)-(((y-.414)/.044)**2));
    const hollow=Math.exp(-(((z-.30)/.078)**2)-(((y-.478)/.052)**2));
    const x=.5+co*(w*cheek+.043*brow-.028*socket+.030*zygoma-.018*hollow);
    const p=fromPlate(x,y,z);
    return {p,radial:p.clone().sub(fromPlate(.5,mid,z))};
  };
}

export function ramHornProfile(side:number) {
  // Both projections describe one horn: it leaves the poll laterally, sweeps
  // behind the ear, descends, then hooks forward and inward to a free point.
  const stations=[
    [.416,.211,.433,.098],[.345,.149,.490,.123],[.244,.125,.621,.135],
    [.151,.176,.752,.131],[.095,.283,.853,.117],[.072,.420,.890,.102],
    [.079,.540,.851,.087],[.112,.614,.747,.078],[.157,.620,.612,.065],
    [.183,.555,.508,.053],[.179,.477,.486,.042],[.156,.429,.519,.030],
    [.141,.422,.575,.003],
  ];
  const center=curve(stations.map(([x,y,z])=>fromPlate(side>0?x:1-x,y,z)));
  const size=curve(stations.map((p)=>v(p[3],0,0)));
  return {center,size};
}

function hornSkin(side:number):Surface {
  const {center,size}=ramHornProfile(side);
  return (a,t)=>{
    const c=center.getPoint(t), axis=center.getTangent(t);
    const sideAxis=v(side,0,0).addScaledVector(axis,-axis.x*side).normalize();
    const ring=axis.clone().cross(sideAxis).normalize();
    const ridgePhase=tau*(19.2*t+2*t*t)+.39*Math.sin(a+8*t)+.16*Math.sin(3*a);
    const r=size.getPoint(t).x*(1+.033*Math.cos(ridgePhase)+.018*Math.cos(3*a+3*t));
    const radial=sideAxis.multiplyScalar(Math.cos(a)*r).addScaledVector(ring,Math.sin(a)*r*.90);
    const p=c.clone().add(radial);
    // Sample inside the horn in the profile study, including its growth bands.
    // The far side of a curl gets its own surface, never a projected second face.
    const u=.5+(c.z+.54*radial.z)/scale.z, y=.5-(c.y+.54*radial.y)/scale.y;
    return {p,radial,map:v(u,y,2+.065*Math.cos(ridgePhase))};
  };
}

function earSkin(side:number):Surface {
  return (a,t)=>{
    const span=Math.sin(Math.PI*t)**.78, co=Math.cos(a),s=Math.sin(a);
    const mid=v(side*(.116+.383*t),.157-.037*t-.061*t*t,-.009+.068*t);
    const radial=v(0,.077*span*co,span*(.032*s+.040*co*co));
    return {p:mid.add(radial),radial,map:v(.65+.17*t,.357+.037*co+.025*t,3)};
  };
}

export function ramHeadGeometry() {
  const coat=new RamCoat(),skull=skullSkin();
  coat.skin(skull,54,46);
  coat.sockets();
  for(const side of [-1,1]) {
    coat.skin(earSkin(side),22,18);
    coat.skin(hornSkin(side),115,20,true);
  }
  // A pointed chin beard and shorter cheek fringes hang independently of the
  // swept-back ruff. Leave the opening inside the horn free of hair.
  const beard:Surface=(a,t)=>{
    const width=.079*(1-t)**.76,depth=.092*(1-t)**.77;
    const radial=v(width*Math.cos(a),0,depth*Math.sin(a));
    return {p:v(.013*t,-.123-.269*t,-.343+.065*t+.025*t*t).add(radial),radial,
      map:v(.50+.05*Math.cos(a),.66+.15*t,1)};
  };
  coat.skin(beard,20,18);
  coat.wool(beard,560,(a,t)=>v(.015*Math.cos(a),-.048-.046*(1-t),.016),()=>true);
  coat.wool(skull,1800,(a,t)=>v(-.015*Math.cos(a),-.042-.038*t,.036),
    (a,t)=>Math.sin(a)>.30 && t>.35 && t<.92);
  return coat.geometry();
}

// Query the visible skin directly. A horn loop contains empty space, and a
// deeply flexed collar can have two different rest heights on the same ray.
export function ramCollarFrame(rest:T.Vector3,frames:readonly T.Matrix4[],out:T.Matrix4){
  const z=rest.z+ramShoulder.z, front=z<0;
  const a=frames[front?0:1].elements,b=frames[front?1:2].elements;
  const spine=front?T.MathUtils.smoothstep(z,-.72,0):T.MathUtils.smoothstep(z,0,.77);
  const upper=T.MathUtils.smoothstep(rest.y,.25,.73);
  for(let j=0;j<16;j++)out.elements[j]=T.MathUtils.lerp(T.MathUtils.lerp(a[j],b[j],spine),j%5===0?1:0,upper);
  return out;
}

// The ram's wool stands off its hide, and its collar bends with the spine. The
// nearest point to the edge wins, or failing that, one that the blade covers.
export function ramContact(surface:Skinned, a:T.Triangle, b:T.Triangle, collar?:readonly T.Matrix4[],volume?:BladeVolume) {
  const skin=surface.skin!, matrix=skinFrame(surface);
  const inverse=matrix.clone().invert();
  const local=(t:T.Triangle)=>new T.Triangle(t.a.clone().applyMatrix4(inverse),
    t.b.clone().applyMatrix4(inverse),t.c.clone().applyMatrix4(inverse));
  const first=local(a), second=local(b);
  const bounds=new T.Box3().setFromPoints([first.a,first.b,first.c,second.a,second.b,second.c]).expandByScalar(.046);
  if(volume) bounds.union(volume.bounds.clone().applyMatrix4(inverse));
  const reach=skin.box.clone();
  if(collar) for(const frame of collar)reach.union(skin.box.clone().applyMatrix4(frame));
  if(!reach.intersectsBox(bounds)) return;
  const finish=skin.geometry.getAttribute("finish");
  const rest=v(), posed=v(), nearest=v(), world=v(), frame=new T.Matrix4();
  let index=-1, gap=.046**2;
  let graze=-1, grazeGap=Infinity;
  const posedCell=new T.Box3(), frameBounds=new T.Box3();
  for(let cell=0;cell<skin.cells;cell++) {
    const at=cell*6, {boxes}=skin;
    posedCell.min.fromArray(boxes,at); posedCell.max.fromArray(boxes,at+3);
    // The collar blends identity and the three spine transforms. Their
    // union encloses every blended point even at full neck extension.
    if(collar && !posedCell.intersectsBox(bounds)) {
      const own=posedCell.clone();
      for(const bone of collar) posedCell.union(frameBounds.copy(own).applyMatrix4(bone));
    }
    if(!posedCell.intersectsBox(bounds)) continue;
    for(let k=skin.starts[cell];k<skin.starts[cell+1];k++) {
      const i=skin.order[k];
      if(finish.getX(i)<0) continue;
      skin.point(i,rest);
      posed.copy(rest);
      if(collar) posed.applyMatrix4(ramCollarFrame(rest,collar,frame));
      if(!bounds.containsPoint(posed)) continue;
      const d=Math.min(first.closestPointToPoint(posed,nearest).distanceToSquared(posed),
        second.closestPointToPoint(posed,nearest).distanceToSquared(posed));
      if(d<gap || (index>=0 && d===gap && i<index)) {gap=d;index=i;}
      else if(index<0 && (d<grazeGap || (d===grazeGap && i<graze)) && volume &&
        volume.contains(world.copy(posed).applyMatrix4(matrix))) {
        grazeGap=d;graze=i;
      }
    }
  }
  if(index<0) index=graze;
  if(index<0) return;
  skin.point(index,rest);
  posed.copy(rest);
  if(collar) posed.applyMatrix4(ramCollarFrame(rest,collar,frame));
  return {point:posed.applyMatrix4(matrix),rest};
}
