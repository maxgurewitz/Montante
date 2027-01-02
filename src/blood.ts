import { greatsword } from "./greatsword";
import { amethystSeat } from "./swordAmethyst";
import { jetFlight, jetTurnsAt, returningJets, vitalityPerJet } from "./bloodReturn";
import { decayShader, decayUniforms } from "./decaySurface";
import { dayNight, daylightShader } from "./dayNight";
import { killFlash, unaccented, killGrade } from "./killFlash";
import * as T from "three";
import { groundY } from "./world";
import type { Blow } from "./sever";
import type { BloodPigment } from "./enemyWounds";
import {
  bloodDroplets,
  brazierCenters,
  skyReflectionShader,
  bloodLightingShader,
  ichorPigmentShader,
} from "./splats";

const nearestFireShader = `
void nearestFire(vec3 world,out vec3 fire,out float power){
          fire=vec3(0.);power=0.;
          for(int i=0;i<4;i++){
            vec3 d=brazierCenters[i]-world;
            float d2=dot(d,d), force=6.4*(1.-smoothstep(16.,36.,d2))/(.75+d2);
            if(force>power){power=force;fire=normalize(d);}
          }
 }
`;

export function wetCutFace() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms: { ...decayUniforms(), daylight:dayNight.uniform, killFrame: killFlash.frame, killPulse: unaccented, brazierCenters: { value: brazierCenters } },
    vertexShader: `
      varying vec3 world; varying vec3 local; varying float thickness;
      void main(){
        local=position;world=(modelMatrix*vec4(position,1.)).xyz;
        thickness=.36+color.r*2.;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: `
      ${killGrade}
      ${decayShader}
      varying vec3 world; varying vec3 local; varying float thickness;
      uniform vec3 brazierCenters[4];
      ${skyReflectionShader}
      ${bloodLightingShader}
      ${nearestFireShader}
      void main(){
        vec3 view=normalize(cameraPosition-world);
        vec3 n=normalize(cross(dFdx(world),dFdy(world)));
        n=faceforward(n,-view,n);
        float grain=sin(dot(local,vec3(17.,33.,11.)))*sin(dot(local,vec3(-14.,8.,28.)));
        vec3 tangent=vec3(.7,.3,-.4);
        n=normalize(n+.08*grain*(tangent-n*dot(n,tangent)));
        vec3 fire;float power;nearestFire(world,fire,power);
        gl_FragColor=vec4(gradeAccent(wetBlood(n,view,thickness+.08*grain,fire,power)),1.);
        #ifdef CORPSE_DECAY
          if(decay>0.) gl_FragColor.rgb=wither(gl_FragColor.rgb,world);
        #endif
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const pigmentNoiseShader = `
float pigmentNoise(vec2 p) {
  vec2 cell=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  vec4 h=fract((dot(cell,vec2(1.,137.))+vec4(0.,1.,137.,138.))*.1031);
  h*=h+33.33;
  h=fract(h*(h+h));
  return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
}
`;

// One draw call for the feeding pool and all of this wound's impact spots.
export class BloodFilm extends T.InstancedMesh<
  T.PlaneGeometry,
  T.ShaderMaterial
> {
  private pose = new T.Object3D();
  constructor(capacity: number) {
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { daylight:dayNight.uniform, killFrame: killFlash.frame, killPulse: unaccented,
        tealBlood: {value:false},
        brazierCenters: { value: brazierCenters },
        age: { value: 0 },
      },
      vertexShader: `
        varying vec2 at; varying vec3 world; varying float seed;
        void main(){
          at=uv*2.-1.;
          vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);
          world=p.xyz;
          seed=fract(sin(dot(instanceMatrix[3].xz,vec2(23.7,71.3)))*173.31)*6.28;
          gl_Position=projectionMatrix*viewMatrix*p;
        }`,
      fragmentShader: `
      ${killGrade}
        varying vec2 at; varying vec3 world; varying float seed;
        uniform vec3 brazierCenters[4]; uniform float age;
        uniform bool tealBlood;
        ${skyReflectionShader}
        ${bloodLightingShader}
        ${nearestFireShader}
        ${pigmentNoiseShader}
        float poolTransmission(vec2 p, float depth, float lip, inout vec2 slope) {
          // Keep the eddies fixed to the dirt as overlapping pools spread.
          // Thinner washes of pigment collect along broken sections of rim.
          float eddy=pigmentNoise(p*3.2);
          float grit=pigmentNoise(p*15.);
          vec2 flow=vec2(3.*p.x+1.6*p.y,6.*p.y-3.2*p.x)+vec2(1.5,-1.9)*eddy+.48*grit;
          float streak=pigmentNoise(flow);
          slope+=.18*(vec2(eddy,streak)-.5)+.06*(grit-.5);
          float thin=.68*streak+.24*eddy+.21*grit;
          return ichorTransmission(thin+.20*lip+.06*(1.-depth));
        }
        void main(){
          float a=atan(at.y,at.x), r=length(at);
          float rim=.76+.065*sin(3.*a+seed)+.043*sin(7.*a-seed)+.025*sin(11.*a+seed);
          float inward=rim-r;
          float aa=max(.005,fwidth(inward));
          if(inward < -aa) discard;
          float body=smoothstep(0.,.27,inward);
          float lip=exp(-abs(inward-.05)*17.);
          float ripple=.065*exp(-age*1.8)*sin(r*23.-age*12.);
          vec2 slope=normalize(at+vec2(.0001))*(.43*lip+ripple);
          float tint=1.;
          if(tealBlood)tint=poolTransmission(world.xz,body,lip,slope);
          else slope += .045*vec2(sin(world.x*12.+world.z*7.),cos(world.z*10.-world.x*8.));
          vec3 n=normalize(vec3(slope.x,1.,-slope.y));
          vec3 fire;float power;nearestFire(world,fire,power);
          vec3 c=wetBlood(n,normalize(cameraPosition-world),.08+.9*body,fire,power,body*(1.-lip),tealBlood,tint);
          float coverage=smoothstep(-aa,aa,inward)*mix(.48,.97,body)*(1.-smoothstep(11.,12.,age));
          gl_FragColor=vec4(gradeAccent(c),coverage);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    super(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, capacity);
    this.count = 0;
    this.frustumCulled = false;
    this.renderOrder = 1;
  }
  spot(
    index: number,
    position: T.Vector3,
    width: number,
    length: number,
    yaw: number,
  ) {
    this.pose.position.copy(position);
    this.pose.rotation.y = yaw;
    this.pose.scale.set(width, 1, length);
    this.pose.updateMatrix();
    this.setMatrixAt(index, this.pose.matrix);
    this.count = Math.max(this.count, index + 1);
    this.instanceMatrix.needsUpdate = true;
  }
}

// A short-lived fan of suspended mist. Drag arrests the fine spray while the
// liquid droplets continue along their ballistic paths.
export function bloodMistMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { daylight:dayNight.uniform, killFrame: killFlash.frame, killPulse: unaccented,
      tealBlood: {value:false},
      age: { value: 0 },
      floorY: { value: groundY },
      brazierCenters: { value: brazierCenters },
    },
    vertexShader: `
      attribute vec3 impulse,shape;
      uniform float age, floorY;
      uniform vec3 brazierCenters[4];
      varying vec2 at;
      varying float fade, phase, warmth;
      ${nearestFireShader}
      void main(){
        float t=clamp(age/shape.z,0.,1.);
        vec3 center=modelMatrix[3].xyz+impulse*(1.-exp(-3.8*age))/3.8;
        center.y=max(floorY+.07,center.y+.18*age-.32*age*age);
        vec3 fire; nearestFire(center,fire,warmth);
        vec4 eye=viewMatrix*vec4(center,1.);
        float radius=shape.y*(.2+1.65*sqrt(t));
        eye.xy+=position.xy*radius;
        at=position.xy; phase=shape.x;
        fade=(1.-smoothstep(.12,1.,t))*.32;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      ${killGrade}
      ${daylightShader}
      ${ichorPigmentShader}
      varying vec2 at;
      varying float fade, phase, warmth;
      uniform bool tealBlood;
      void main(){
        vec2 q=at+.09*vec2(sin(at.y*6.+phase),cos(at.x*5.-phase));
        float density=exp(-3.*dot(q,q))*(1.-smoothstep(.68,1.,length(at)));
        float alpha=fade*density;
        if(alpha<.004) discard;
        vec3 tint=tealBlood ? mix(vec3(.002,.176,.149),vec3(.014,.29,.17),clamp(warmth,0.,1.))
                            : mix(vec3(.24,.009,.025),vec3(.48,.03,.019),clamp(warmth,0.,1.));
        if(tealBlood)tint*=ichorTransmission(.39+.28*sin(phase)+.26*(1.-density));
        gl_FragColor=vec4(gradeAccent(tint*(.36+daylight.ambient+.24*daylight.direct)),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function bloodMist() {
  const geometry = new T.InstancedBufferGeometry();
  const quad = new T.PlaneGeometry(2, 2);
  geometry.index = quad.index;
  geometry.setAttribute("position", quad.getAttribute("position"));
  for (const name of ["impulse", "shape"])
    geometry.setAttribute(name, new T.InstancedBufferAttribute(new Float32Array(19 * 3), 3).setUsage(T.DynamicDrawUsage));
  const mist = new T.Mesh(geometry, bloodMistMaterial());
  mist.frustumCulled = false;
  mist.renderOrder = 2;
  return mist;
}

type SprayOrigin=Pick<Blow,"point"|"travel"> & {plane:Pick<T.Plane,"normal">};
export type IchorEvent="split"|"death"|"jet"|"burst"|"broodBurst";
function launchMist(mist:ReturnType<typeof bloodMist>, blow:SprayOrigin, speed:number, lethal:boolean) {
  const count = lethal ? 19 : 10;
  const impulses = mist.geometry.getAttribute("impulse"), shapes = mist.geometry.getAttribute("shape");
  for (let i = 0; i < count; i++) {
    const impulse = blow.travel
      .clone()
      .multiplyScalar((1.5 + speed) * (0.55 + Math.random()))
      .addScaledVector(blow.plane.normal, (Math.random() - 0.5) * 3.6);
    impulse.x += (Math.random() - 0.5) * 2.4;
    impulse.z += (Math.random() - 0.5) * 2.4;
    impulse.y += 0.9 + Math.random() * 2;
    impulses.setXYZ(i, impulse.x, impulse.y, impulse.z);
    shapes.setXYZ(i, Math.random() * 6.28, 0.23 + Math.random() * 0.23, 0.45 + Math.random() * 0.46);
  }
  impulses.needsUpdate = shapes.needsUpdate = true;
  mist.geometry.instanceCount = count;
  mist.position.copy(blow.point);
  mist.visible = true;
  mist.material.uniforms.age.value = 0;
}

type BleedPoint = {
  node: T.Group;
  rim: T.BufferAttribute;
  radius: number;
  credit: number;
};
export type BloodReceiver = { torso:T.Object3D; alive:()=>boolean; absorb:(health:number)=>void;
  // It goes into the stone on this sword and not to the chest, and out of a skull
  // that the pommel broke it winds itself up the hilt on the way.
  sword?:T.Object3D; winds?:boolean };
type ReturnArc = {
  start:T.Vector3; control:T.Vector3; curl:T.Vector3; turnAt:number; duration:number;
  radius:number; heal:number;
  // Where it is on its way round the hilt when it begins.
  wind?:number;
};
const dropsPerJet = 3;
// What is drawn up the hilt: so many drops, one behind the other, and so often
// round it. The last ones are there when the last jet would be.
const windingDrops = 54, windings = 2.7, windingFlight = .36, windingFrom = .33;
type Drop = { p:T.Vector3; v:T.Vector3; radius:number; deposit:number; arc?:ReturnArc };
type Pool = { p: T.Vector3; area: number; shown: number; yaw: number };

// A single splat draw carries the initial fan, its satellite droplets and
// the later gravity-driven drips. Each landed drip feeds a world-space pool.
export class BloodSpill {
  waterContact?: (p:T.Vector3,radius:number,deposit:number,pigment?:BloodPigment,speed?:T.Vector3)=>boolean;
  private pigment:BloodPigment="red";
  readonly outlets: BleedPoint[] = [];
  private drops: Drop[] = [];
  private pools: Pool[] = [];
  private film = new BloodFilm(104);
  private spray: T.Mesh;
  private readonly mist = bloodMist();
  readonly meshes: T.Mesh[];
  private age = 0;
  private spots = 0;
  private receiver?: BloodReceiver;
  private returning = 0;
  private readonly chest = new T.Vector3();
  private firstPool = 0;
  private lethal = false;
  private point = new T.Vector3();
  private temp = new T.Vector3();
  private orient = new T.Quaternion();
  private up = new T.Vector3(0, 1, 0);
  constructor(private readonly scene: T.Scene, blow?: Blow, lethal = false, pulse=unaccented) {
    this.spray = bloodDroplets(
      Array.from({ length: 96 }, () => ({
        p: [0, 0, 0],
        s: [0.015, 0.025, 0.015],
        c: 0x8e1422,
      })),
    );
    this.spray.frustumCulled = false;
    for (const attr of ["center", "radii", "rotation"])
      (
        this.spray.geometry.getAttribute(attr) as T.InstancedBufferAttribute
      ).setUsage(T.DynamicDrawUsage);
    this.film.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.meshes = [this.spray, this.film, this.mist];
    if (blow) this.begin(blow, lethal, pulse);
  }

  private reset(count:number,lethal:boolean) {
    this.lethal = lethal;
    this.age = this.spots = this.returning = 0;
    this.outlets.length = this.drops.length = this.pools.length = 0;
    this.receiver = undefined;
    this.firstPool = count * dropsPerJet;
    // Draining wounds may need pool slots before the airborne drops land.
    this.film.instanceMatrix.array.fill(0, 0, 16*this.firstPool);
    this.film.count = 0;
    this.film.material.uniforms.age.value = 0;
  }

  begin(blow: Blow, lethal: boolean, pulse=unaccented, pigment:BloodPigment="red") {
    const count = lethal ? 22 : 10;
    this.reset(count,lethal);
    const speed = T.MathUtils.clamp(blow.speed * 0.115, 1, 4.2);
    for (let i = 0; i < count; i++) {
      const sideways = (Math.random() - 0.5) * 3.4;
      const jet = blow.travel
        .clone()
        .multiplyScalar(0.9 + speed * (0.32 + Math.random() * 0.84))
        .addScaledVector(blow.plane.normal, sideways);
      jet.y += 0.65 + Math.random() * 2.75;
      jet.x += (Math.random() - 0.5) * 1.8;
      jet.z += (Math.random() - 0.5) * 1.8;
      const radius = 0.019 + Math.random() * 0.019;
      for (let j = 0; j < dropsPerJet; j++) {
        const p = blow.point
          .clone()
          .addScaledVector(blow.travel, (Math.random() - 0.5) * 0.14);
        const v = jet.clone().multiplyScalar(1 - 0.14 * j);
        v.y += (Math.random() - 0.5) * 0.45;
        this.drops.push({ p, v, radius: radius * (1 - 0.24 * j), deposit: 0 });
      }
    }
    launchMist(this.mist, blow, speed, lethal);
    this.show(pigment,pulse);
  }

  // Pressure jets break into a train of progressively smaller drops.
  // Leave a growing puddle at the rupture as well as satellite splashes.
  ichor(event:IchorEvent,point:T.Vector3,yaw:number,pulse=unaccented) {
    const jet=event==="jet",burst=event==="burst",brood=event==="broodBurst";
    const explosion=burst || brood || event==="death";
    const count=jet ? 10 : burst ? 32 : brood ? 14 : 24;
    const reach=burst ? 1.45 : jet ? .87 : 1;
    const radius=burst ? 3.15 : event==="split" ? 1.95 : jet ? .78 : 1.52;
    this.reset(count,true);
    const origin=point.clone().setY(Math.max(groundY+.17,point.y));
    const travel=new T.Vector3(Math.sin(yaw),0,Math.cos(yaw));
    const normal=new T.Vector3(travel.z,0,-travel.x);
    for(let i=0;i<count;i++){
      const angle=yaw+(jet ? .57*(Math.random()-.5) : i*2.4+.25*Math.random());
      // Heavy globs fan out low underneath the finer pressure spray.
      const glob=explosion && i%3===0;
      const speed=reach*((glob ? 2.8 : 1.4)+Math.random()*3.5);
      const rise=glob ? 1.25+Math.random()*1.65 : (jet ? 4.8 : 2.2*reach)+Math.random()*(jet ? 1.6 : 3.7);
      const source=origin.clone().addScaledVector(travel,(Math.random()-.5)*(explosion ? 2.6 : jet ? .12 : .47));
      const size=(.032+Math.random()*.028)*reach*(glob ? 1.55 : 1);
      for(let j=0;j<dropsPerJet;j++) {
        const v=new T.Vector3(speed*Math.sin(angle),rise,speed*Math.cos(angle)).multiplyScalar(1-.126*j);
        this.drops.push({p:source.clone(),v,radius:size*(1-.21*j),deposit:0});
      }
    }
    if(!this.waterContact?.(origin,.15*reach,radius,"teal"))
      this.pools.push({p:origin.clone().setY(groundY+.004),area:radius**2,shown:.03,yaw:yaw+Math.PI/2});
    if(!jet)travel.set(0,.54,0);
    launchMist(this.mist,{point:origin,travel,plane:{normal}},2.5*reach,!jet);
    this.show("teal",pulse);
  }

  private show(pigment:BloodPigment,pulse:typeof unaccented) {
    this.pigment=pigment;
    // Each recycled spill keeps its own tint, including during gem recall.
    for(const mesh of this.meshes) {
      const uniforms=(mesh.material as T.ShaderMaterial).uniforms;
      uniforms.killPulse=pulse;
      uniforms.tealBlood.value=pigment==="teal";
    }
    if (!this.spray.parent) this.scene.add(...this.meshes);
    this.draw();
  }
  get isReturning() { return this.returning>0; }

  // The stone is right above the skull, and the blood goes straight there.
  private windUp(receiver: BloodReceiver, from: T.Vector3) {
    if (this.receiver || this.age > 0 || !receiver.alive()) return;
    this.receiver = receiver;
    const last = jetTurnsAt(returningJets - 1) + jetFlight(returningJets - 1);
    for (let i = 0; i < windingDrops; i++) {
      const arrives = windingFrom + (last - windingFrom) * i / (windingDrops - 1), start = from.clone();
      start.x += (Math.random() - .5) * .16; start.y += (Math.random() - .3) * .12; start.z += (Math.random() - .5) * .16;
      const radius = .030 + .014 * Math.random();
      this.drops.push({ p: start.clone(), v: new T.Vector3(), radius: 0, deposit: 0,
        arc: { start, control: start, curl: start, turnAt: arrives - windingFlight > 0 ? arrives - windingFlight : 0, duration: Math.min(arrives, windingFlight), radius, heal: 0, wind: i % 2 * Math.PI + i * .11 } });
      this.returning++;
    }
  }
  private followWind(drop: Drop, arc: ReturnArc, dt: number) {
    const t = Math.min(1, (this.age - arc.turnAt) / arc.duration), up = T.MathUtils.smoothstep(t, .10, 1);
    const round = arc.wind! + 2 * Math.PI * windings * t * (.6 + .4 * t), wide = .04 + .25 * Math.sin(Math.PI * Math.min(1, .25 + .75 * t)) * (1 - .55 * t);
    this.receiver!.sword!.localToWorld(this.temp.set(wide * Math.cos(round), T.MathUtils.lerp(greatsword.pommel - .03, amethystSeat.y, up), wide * Math.sin(round)));
    this.temp.lerp(arc.start, 1 - T.MathUtils.smoothstep(t, 0, .38));
    if (dt > 0) drop.v.subVectors(this.temp, drop.p).divideScalar(dt);
    drop.p.copy(this.temp);
    drop.radius = arc.radius * T.MathUtils.smoothstep(t, 0, .12) * (1 - .5 * T.MathUtils.smoothstep(t, .8, 1));
    return t === 1;
  }
  recall(receiver: BloodReceiver) {
    if (receiver.winds && this.drops.length) { this.windUp(receiver, this.drops[0].p); return; }
    if (!this.lethal || this.receiver || this.age > 0 || !receiver.alive()) return;
    this.receiver = receiver;
    // Draw four jets out of the fatal fan. Their satellite drops follow a
    // moment later. The rest of the cut still lands and feeds the blood film.
    const jets = this.drops.length / dropsPerJet;
    for (let lane = 0; lane < returningJets; lane++) {
      const first = dropsPerJet * Math.floor(lane * jets / returningJets);
      const jet = this.drops[first].v;
      const sideways = new T.Vector3(-jet.z, 0, jet.x);
      if (sideways.lengthSq() < .01) sideways.set(1, 0, 0);
      sideways.normalize().multiplyScalar((lane % 2 ? -1 : 1) * (.62 + .12 * lane));
      sideways.y = .58 + .13 * lane;
      for (let j = 0; j < dropsPerJet; j++) {
        const drop = this.drops[first + j];
        const turnAt = jetTurnsAt(lane, j), duration = jetFlight(lane, j);
        drop.v.y = Math.max(drop.v.y, 2.6 + .23 * lane);
        drop.p.y = Math.max(drop.p.y, groundY + .05);
        drop.radius = Math.max(.033, drop.radius * 1.43);
        const start = drop.p.clone().addScaledVector(drop.v, turnAt);
        start.y -= 4.9 * turnAt * turnAt;
        const tangent = drop.v.clone();
        tangent.y -= 9.8 * turnAt;
        const control = start.clone().addScaledVector(tangent, duration / 3);
        drop.arc = { start, control, curl: sideways, turnAt, duration, radius: drop.radius, heal: j === 0 ? vitalityPerJet : 0 };
        this.returning++;
      }
    }
  }

  private followArc(drop: Drop, arc: ReturnArc, dt: number) {
    const t = Math.min(1, (this.age - arc.turnAt) / arc.duration), u = 1 - t;
    // Preserve the outward jet's velocity at the turn. The other end of the
    // cubic moves with the chest, even when the fighter sprints or jumps.
    this.temp.copy(arc.start).multiplyScalar(u * u * u).addScaledVector(arc.control, 3 * u * u * t)
      .addScaledVector(arc.curl, 3 * u * t * t).addScaledVector(this.chest, t * t * (3 - 2 * t));
    if (dt > 0) drop.v.subVectors(this.temp, drop.p).divideScalar(dt);
    drop.p.copy(this.temp);
    drop.radius = arc.radius * (1 - .76 * T.MathUtils.smoothstep(t, .84, 1));
    return t === 1;
  }

  addWound(node: T.Group, cap: T.BufferGeometry) {
    cap.computeBoundingSphere();
    this.outlets.push({
      node,
      rim: cap.getAttribute("position") as T.BufferAttribute,
      radius: Math.min(0.4, cap.boundingSphere!.radius),
      credit: Math.random(),
    });
    this.outlets.sort((a, b) => b.radius - a.radius);
    if (this.outlets.length > 6) this.outlets.pop();
  }
  private land(d: Drop) {
    if(this.waterContact?.(d.p,d.radius,d.deposit,this.pigment,d.v))return;
    d.p.y = groundY + 0.003;
    if (d.deposit === 0) {
      const lateral = Math.hypot(d.v.x, d.v.z);
      const w = d.radius * (2.2 + 0.28 * lateral);
      this.film.spot(
        this.spots++,
        d.p,
        w,
        w * (1 + 0.15 * lateral),
        Math.atan2(d.v.x, d.v.z),
      );
      return;
    }
    let pool: Pool | undefined,
      closest = Infinity;
    for (const other of this.pools) {
      const dist = other.p.distanceToSquared(d.p);
      if (dist < closest) {
        closest = dist;
        pool = other;
      }
    }
    if (!pool || (closest > 0.4 ** 2 && this.pools.length < 32)) {
      pool = {
        p: d.p.clone(),
        area: 0,
        shown: 0,
        yaw: Math.random() * Math.PI,
      };
      this.pools.push(pool);
    }
    pool.area += d.deposit;
  }
  private draw() {
    const geom = this.spray.geometry as T.InstancedBufferGeometry;
    const centers = geom.getAttribute("center"),
      scales = geom.getAttribute("radii"),
      rot = geom.getAttribute("rotation");
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i],
        speed = d.v.length();
      this.orient.setFromUnitVectors(this.up, this.temp.copy(d.v).normalize());
      centers.setXYZ(i, d.p.x, d.p.y, d.p.z);
      scales.setXYZ(
        i,
        d.radius,
        d.radius * (1 + Math.min(3.3, speed * 0.58)),
        d.radius,
      );
      rot.setXYZW(
        i,
        this.orient.x,
        this.orient.y,
        this.orient.z,
        this.orient.w,
      );
    }
    geom.instanceCount = this.drops.length;
    this.spray.visible = this.drops.length > 0;
    centers.needsUpdate = scales.needsUpdate = rot.needsUpdate = true;
  }
  update(dt: number) {
    this.age += dt;
    if (this.mist.visible) {
      this.mist.material.uniforms.age.value = this.age;
      if (this.age >= 0.91) this.mist.visible = false;
    }
    if (this.age > 12) return false;
    for (const w of this.outlets) {
      if (this.age < 0.18 || this.age > 9.5) break;
      const flow = Math.exp(-this.age * 0.23);
      w.credit += dt * (5 + 17 * w.radius) * flow;
      if (w.credit < 1) continue;
      w.credit -= 1;
      // Find the lowest point on the rotating cut lip, including when the
      // ragdoll has settled sideways or the limb has landed away from it.
      w.node.updateWorldMatrix(true, false);
      this.point.y = Infinity;
      for (let j = 1; j < w.rim.count; j += 3) {
        this.temp
          .fromBufferAttribute(w.rim, j)
          .applyMatrix4(w.node.matrixWorld);
        if (this.temp.y < this.point.y) this.point.copy(this.temp);
      }
      const d = {
        p: this.point.clone(),
        v: new T.Vector3(
          (Math.random() - 0.5) * 0.13,
          -0.14,
          (Math.random() - 0.5) * 0.13,
        ),
        radius: 0.018 + w.radius * 0.043,
        deposit: 0.007 + w.radius * 0.12,
      };
      if (d.p.y <= groundY + 0.025) this.land(d);
      else if (this.drops.length < 96) this.drops.push(d);
    }
    if(this.receiver){
      if(this.receiver.alive()){
        if(this.receiver.sword)this.receiver.sword.localToWorld(this.chest.copy(amethystSeat));
        else this.receiver.torso.localToWorld(this.chest.set(0,.16,-.025));
      }
      else {
        for(const drop of this.drops)drop.arc=undefined;
        this.receiver=undefined;
        this.returning=0;
      }
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if(d.arc && this.age>=d.arc.turnAt){
        if(d.arc.wind===undefined ? this.followArc(d,d.arc,dt) : this.followWind(d,d.arc,dt)){
          if(d.arc.heal || d.arc.wind!==undefined)this.receiver!.absorb(d.arc.heal);
          if(--this.returning===0)this.receiver=undefined;
          this.drops.splice(i,1);
        }
        continue;
      }
      // Still in the wound.
      if(d.arc?.wind!==undefined)continue;
      d.p.addScaledVector(d.v, dt);
      d.p.y -= 4.9 * dt * dt;
      d.v.y -= 9.8 * dt;
      if (d.p.y <= groundY + 0.003) {
        this.land(d);
        this.drops.splice(i, 1);
      }
    }
    this.film.material.uniforms.age.value = this.age;
    for (let i = 0; i < this.pools.length; i++) {
      const pool = this.pools[i];
      pool.shown += (pool.area - pool.shown) * (1 - Math.exp(-dt * 3));
      const r = Math.sqrt(pool.shown);
      this.film.spot(this.firstPool + i, pool.p, r, r * 0.73, pool.yaw);
    }
    this.draw();
    return true;
  }
  detach() {
    for(const mesh of this.meshes) mesh.removeFromParent();
  }
  // Let go of the body and the water until somebody else needs it.
  rest() {
    this.detach();
    this.waterContact=this.receiver=undefined;
    this.outlets.length=0;
  }
  dispose() {
    this.detach();
    this.mist.geometry.dispose();
    this.mist.material.dispose();
    this.spray.geometry.dispose();
    (this.spray.material as T.Material).dispose();
    this.film.dispose();
    this.film.geometry.dispose();
    this.film.material.dispose();
  }
}

// A continuous strip in world space. UV distance follows the body so
// individual streaks bend with the drag, even as the torso rolls over.
export class BloodTrail extends T.Mesh<T.BufferGeometry,T.ShaderMaterial> {
  private readonly last=new T.Vector3();
  private readonly tangent=new T.Vector3();
  private samples=0;
  private wet=false;
  private static readonly spacing=.09;

  constructor(private readonly waterContact?:BloodSpill["waterContact"]){
    const geometry=new T.BufferGeometry();
    const capacity=512;
    geometry.setAttribute("position",new T.BufferAttribute(new Float32Array(capacity*6),3).setUsage(T.DynamicDrawUsage));
    geometry.setAttribute("uv",new T.BufferAttribute(new Float32Array(capacity*4),2).setUsage(T.DynamicDrawUsage));
    geometry.setIndex(new T.BufferAttribute(new Uint16Array(capacity*6),1).setUsage(T.DynamicDrawUsage));
    geometry.setDrawRange(0,0);
    const material=new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      uniforms:{daylight:dayNight.uniform,brazierCenters:{value:brazierCenters},strength:{value:1}},
      vertexShader:`
        varying vec2 trail;
        varying vec3 world;
        void main(){
          world=position;
          trail=uv;
          gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        }`,
      fragmentShader:`
        varying vec2 trail;
        varying vec3 world;
        uniform float strength;
        uniform vec3 brazierCenters[4];
        ${skyReflectionShader}
        ${bloodLightingShader}
        ${nearestFireShader}
        ${pigmentNoiseShader}
        void main(){
          float s=trail.y;
          float x=trail.x+.045*sin(5.*s)+.03*sin(8.7*s+.6);
          float drag=pigmentNoise(vec2(x*32.,s*1.6));
          float grit=pigmentNoise(world.xz*47.);
          float grain=pigmentNoise(vec2(x*86.,s*4.));
          float edge=abs(x)+.31*(drag-.5)+.14*(grain-.5)+.09*(grit-.5);
          float spread=.44+.18*exp(-s*.27)+.053*sin(s*4.);
          float stain=1.-smoothstep(spread-.14,spread+.15,edge);
          float scratch=1.-smoothstep(.027,.10,abs(abs(x)-spread-.22));
          float drops=smoothstep(.76,.91,pigmentNoise(world.xz*13.))*(1.-smoothstep(.77,.98,abs(x)));
          float cover=max(stain,max(scratch*smoothstep(.24,.85,drag+.19*grain),drops));
          if(cover<.03)discard;
          vec3 normal=normalize(vec3(.08*(grain-.5),1.,.1*(grit-.5)));
          vec3 fire;float power;nearestFire(world,fire,power);
          vec3 c=wetBlood(normal,normalize(cameraPosition-world),.34+.56*drag,fire,power,.48+.33*grain);
          // A thin coat soaks into the soil. Keep a few wet highlights
          // without mirroring the sun across the entire length of the mark.
          float glint=smoothstep(.79,1.,grain)*grit;
          c*=mix(vec3(.86,.072,.086),vec3(1.),glint);
          gl_FragColor=vec4(c*(.37+.39*drag),strength*cover*(.7+.3*grain)*smoothstep(.2,.72,s));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    super(geometry,material);
    this.name="player-blood-trail";
    this.frustumCulled=false;
    this.renderOrder=1;
  }

  start(center:T.Vector3){this.last.copy(center);}

  extend(point:T.Vector3){
    const {last,geometry}=this, {position,uv}=geometry.attributes, index=geometry.index!;
    const step=BloodTrail.spacing;
    const dx=point.x-last.x,dz=point.z-last.z,span=Math.hypot(dx,dz);
    if(span<step)return;
    const direction=new T.Vector3(dx/span,0,dz/span);
    for(let s=step;s<=span && 2*this.samples<position.count;s+=step){
      last.addScaledVector(direction,step);
      const wet=this.waterContact?.(last,.09,.068) ?? false;
      const i=this.samples*2;
      this.tangent.lerp(direction,i ? .43 : 1).normalize();
      for(let j=0;j<2;j++){
        const side=j*2-1;
        position.setXYZ(i+j,last.x+side*.52*this.tangent.z,groundY+.005,last.z-side*.52*this.tangent.x);
        uv.setXY(i+j,side,this.samples*step);
      }
      if(i && !wet && !this.wet){
        const first=geometry.drawRange.count;
        index.set([i-2,i-1,i,i,i-1,i+1],first);
        geometry.setDrawRange(0,first+6);
      }
      this.wet=wet;
      this.samples++;
    }
    position.needsUpdate=uv.needsUpdate=index.needsUpdate=true;
  }
  dispose(){
    this.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
