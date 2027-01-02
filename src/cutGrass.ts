import { maskOn, maskShader } from "./finer";
import * as T from "three";
import { daylightShader } from "./dayNight";
import { cloudShader } from "./cloudLight";
import { fairyLightShader } from "./fairyLight";
import { seasonShader, yearShader } from "./season";
import { fragmentShader, gustShader, stalkShader } from "./meadowRender";
import { groundY } from "./world";

// The heads of the long grass once a blade has gone through them. Each leaves
// its stalk as it stood, tumbles with its light tip trailing, lies on the
// ground for a while and sinks into it. The GPU works out all of the motion.

const most = 224, wisps = 3;
// Air slows a head within half a second, and it falls no faster than this allows.
const drag = .5, gravity = 9.8;
const lies = { least: 5, more: 3 };
// The water of the ponds stands this far above the soil.
const waterTop = .105;
// So many of the oldest go early, to make room for new ones.
const makeRoom = 56, leaves = .9;

// Everything about the stalk that its head has to carry on with.
export interface CutHead {
  x: number; z: number;
  size: number; phase: number; gold: number;
  // Where along the stalk the blade went through, from the root at 0 to the tip at 1.
  at: number;
  // How far it was pressed over, and which way the blade went.
  bendX: number; bendZ: number;
  throwX: number; throwZ: number;
  // The color of a flower spike.
  flower?: T.Color;
  // In spring a stalk without one ends in nothing.
  bare?: boolean;
  // Blood on it: how much, how high up and since when.
  blood: number; bloodAt: number; bloodSince: number;
}

const rise = (up: number, t: number) => (up + gravity * drag) * drag * (1 - Math.exp(-t / drag)) - gravity * drag * t;
// When a head thrown `up` from `height` comes down.
export function fallsFor(height: number, up: number) {
  let early = .05, late = 4;
  // On its way up it is above where it started, so there is only one landing.
  for (let i = 0; i < 24; i++) { const t = (early + late) / 2; if (height + rise(up, t) > 0) early = t; else late = t; }
  return late;
}

// Kinds of vertices, in `part`: the stalk 0, one of three crossed strips of the
// plume 1 to 3, a piece of a leaf 4, and loose fibres from 5 on.
function headGeometry() {
  const at: number[] = [], part: number[] = [], index: number[] = [];
  const strip = (kind: number, rows: readonly number[]) => {
    const first = part.length;
    for (const h of rows) for (const side of [-1, 1]) { at.push(side, h, 0); part.push(kind); }
    for (let i = 0; i < rows.length - 1; i++) { const k = first + 2 * i; index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); }
  };
  strip(0, [0, 1]);
  for (let i = 1; i <= 3; i++) strip(i, [0, .52, 1]);
  strip(4, [0, .5, 1]);
  for (let i = 0; i < wisps; i++) strip(5 + i, [0, 1]);
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(at, 3));
  geometry.setAttribute("part", new T.Float32BufferAttribute(part, 1));
  geometry.setIndex(index);
  geometry.instanceCount = 0;
  return geometry;
}

const vertexShader = /* glsl */`
  #include <fog_pars_vertex>
  uniform float time, stainOpacity, shadowSpan;
  uniform vec2 shadowOrigin, shadowSlope;
  uniform sampler2D figureMask;
    ${maskShader}
  uniform FairyLight fairy;
  attribute float part;
  attribute vec4 born;   // root x and z, where along the stalk it was cut, when
  attribute vec4 thrown; // velocity, seconds until it lands
  attribute vec4 plant;  // height of the stalk, phase, ripeness, a random number
  attribute vec4 pressed; // how far it was pressed over, when it goes, its turns in the air
  attribute vec4 bloom;  // color of a flower spike, and 1 if it is one or -1 if the stalk is bare
  attribute vec4 stain;  // blood load, height on the stalk, arrival, and how high what it lands on stands
  varying vec4 splash;
  varying vec3 irradiance;
  varying vec2 tex;
  varying vec3 light;
  varying float remaining;

  const float DRAG=${drag.toFixed(2)}, GRAVITY=${gravity.toFixed(1)}, SOIL=${groundY.toFixed(4)};
  float season, surge;
  // The stalk as it stood in the wind when the blade came through.
  vec3 stalkAt(float h){
    vec2 bend=pressed.xy;
    vec2 curve=swayAt(born.xy,h,plant.y,born.w,season,surge)*h*(1.-length(bend))+bend;
    float upright=sqrt(max(.025,1.-dot(curve,curve)));
    return vec3(born.x,SOIL,born.y)+plant.x*h*vec3(curve.x,upright,curve.y);
  }
  float eased(float t){return DRAG*(1.-exp(-t/DRAG));}
  void main(){
    float age=time-born.w, seed=plant.w, land=thrown.w, size=plant.x, phase=plant.y;
    float t=clamp(age,0.,land), lying=max(0.,age-land);
    season=snowCover>0. && seasonTurn.w!=0. ? seasonAge(born.xy) : 0.;
    yearAt(born.xy,.09*phase);
    vec2 leafAxis=vec2(cos(phase),sin(phase));
    bool spike=bloom.a>.5;
    float going=smoothstep(pressed.z-${leaves.toFixed(1)},pressed.z,time);

    // It turns about the heavy end of the plume.
    float cut=born.z, middle=mix(max(cut,.55),.85,.62);
    vec3 from=stalkAt(middle);
    vec3 centre=from+vec3(thrown.x,0.,thrown.z)*eased(t);
    centre.x+=.30*t*t;
    float fallen=(thrown.y+GRAVITY*DRAG)*eased(t)-GRAVITY*DRAG*t;
    float whole=(thrown.y+GRAVITY*DRAG)*eased(land)-GRAVITY*DRAG*land;
    float u=t/land, rest=SOIL+.030+stain.w;
    centre.y+=fallen+(rest-from.y-whole)*u*u;
    // A light thing hardly bounces.
    centre.y+=.045*abs(sin(9.*lying))*exp(-7.*lying);

    // The blade takes the stalk along and the tip falls behind, until the
    // whole of it lies down.
    vec2 along=normalize(thrown.xz+vec2(.001,0.));
    float swerve=(seed-.5)*2.4*u;
    along=mat2(cos(swerve),sin(swerve),-sin(swerve),cos(swerve))*along;
    vec3 back=vec3(-along.x,0.,-along.y);
    float turn=pressed.w*(1.-pow(1.-u,1.45));
    turn+=.16*sin(11.*lying)*exp(-6.*lying)*step(.0001,lying);
    vec3 axis=cos(turn)*vec3(0.,1.,0.)+sin(turn)*back;
    vec3 stood=normalize(stalkAt(1.)-stalkAt(max(cut,.7)));
    axis=normalize(axis+(stood-vec3(0.,1.,0.))*(1.-u));
    vec3 across=normalize(cross(axis,vec3(-back.z,0.,back.x)));
    vec3 out1=cross(axis,across);

    float side=position.x, h, wide;
    bool ear=part>.5;
    if(ear){h=max(cut,.70+.30*position.y);tex=vec2(.5+.5*side,(h-.70)/.30);}
    else{h=mix(cut,max(cut,.72),position.y);tex=vec2(-2.,.87);}
    if(spike && ear)tex.x+=2.;
    // Out of the crowd its fibres stand further apart.
    float loose=smoothstep(0.,.25,age);
    wide=size*(.80+.24*leafAxis.y)*(ear ? .052*(1.+.18*loose)*(spike ? 1.35 : 1.) : .004);
    float roll=phase+(seed-.5)*9.*u+max(0.,part-1.)*1.0472;
    vec3 outward=cos(roll)*across+sin(roll)*out1;
    vec3 eye=normalize(cameraPosition-centre);
    if(!ear){outward=cross(eye,axis);outward*=inversesqrt(max(.08,dot(outward,outward)));}
    float away=h-middle, reach=max(0.,away);
    vec3 p=centre+mix(stalkAt(h)-from,axis*away*size,smoothstep(0.,.16,age));
    // The tip trails in the air, and hangs down once it lies.
    vec3 speed=vec3(thrown.x,thrown.y,thrown.z)*exp(-t/DRAG)-vec3(0.,GRAVITY*DRAG*(1.-exp(-t/DRAG)),0.);
    vec3 trail=speed-axis*dot(speed,axis);
    p-=trail*size*reach*reach*1.5*loose*(1.-smoothstep(0.,.16,lying));
    p+=outward*side*wide;
    // Something round lies on the ground, flattened a little.
    p.y=max(p.y,SOIL+.010+stain.w*smoothstep(.8,1.,u)+.012*abs(side));
    p.y-=.10*going;

    if(part>3.5){
      // What else the blade cut loose goes its own way.
      bool fibre=part>4.5;
      float k=part-4., r=fract(seed*17.3+k*.618), q=fract(seed*41.7+k*.377), angle=6.283*q;
      h=fibre ? .74+.24*r : max(cut,.45);
      float life=fibre ? .9+1.0*q : 1.5+.8*q, fade=smoothstep(0.,.08,age)*(1.-smoothstep(.6,1.,age/life));
      vec3 blow=vec3(thrown.x,.8*thrown.y,thrown.z);
      p=stalkAt(h);
      if(fibre){
        p+=blow*(.08+.26*r)*(1.-exp(-age*3.2))+vec3(.42,-.16,-.12)*age
          +.07*vec3(sin(5.*age+9.*r),.6*sin(4.1*age+7.*q),cos(4.6*age+5.*r));
      }else{
        // A leaf planes to and fro on its way down.
        p+=blow*vec3(.8,1.,.8)*eased(age)-vec3(0.,.62*GRAVITY*DRAG*(age-eased(age)),0.);
        p.xz+=.10*sin(6.*age+angle)*vec2(cos(angle),sin(angle));
      }
      p.y=max(p.y,SOIL+.02);
      float moving=step(SOIL+.021,p.y);
      float spin=angle+age*(2.*r-1.)*(fibre ? 5. : 8.), tilt=moving*(.9*sin(4.*age+5.*r)+.2);
      vec3 lengthwise=vec3(cos(spin)*cos(tilt),sin(tilt),sin(spin)*cos(tilt)), eye2=normalize(cameraPosition-p);
      vec3 breadth=cross(eye2,lengthwise);
      breadth*=inversesqrt(max(.08,dot(breadth,breadth)));
      float s=position.y-.5, taper=1.-4.*s*s;
      p+=lengthwise*s*(fibre ? .035+.045*r : .30*size)*fade+breadth*side*(fibre ? .0022 : .003+.012*taper)*fade;
      // Both are a little curved.
      p.y+=(fibre ? .010 : .045)*taper*fade;
      if(!fibre && born.z>.62)p=vec3(0.,-9.,0.);
      tex=vec2(-1.);
      outward=vec3(0.);
      ear=fibre;
    }
    remaining=part>3.5 ? 5.-age : pressed.z-time;
    if(bloom.a<0. && ear)remaining=-1.;

    // The colors and the light of the stand that it came from.
    vec2 shadowUV=(p.xz+p.y*shadowSlope-shadowOrigin)/shadowSpan+.5;
    float opacity=weather.enabled ? weather.shadow.z : .94-.32*daylight.diffusion;
    float sun=cloudSun(p)*(1.-${maskOn("p","shadowUV")}*opacity);
    float gold=clamp(plant.z+.19*leafAxis.x,0.,1.);
    vec3 leaf,head;
    stalkTones(h,phase,size,gold,season,bloom,yearLook.x,spike,leaf,head);
    vec3 tone=(ear ? head : leaf*1.12)*(.81+.19*leafAxis.y+.18*surge);
    vec3 view=normalize(cameraPosition-p);
    float back2=pow(max(0.,dot(-view,daylight.direction)),3.);
    // Fibres on the side of the light are bright and those behind the shaft
    // are not, and light from behind shines through all of them.
    float round=dot(outward,daylight.direction)*side;
    float diffuse=.42+.22*abs(dot(axis,daylight.direction))+.13*leafAxis.x+(ear ? .17+.74*back2 : .23*back2);
    diffuse*=1.+.55*round*loose;
    float above=.78+.22*mix(1.,outward.y*side,loose);
    float low=mix(.62,1.,smoothstep(0.,.32,p.y-SOIL));
    vec3 heaven=low*above*daylight.ambient+mix(.75,1.,low)*daylight.direct*sun*diffuse;
    vec3 lamps=fairyIrradiance(fairy.position-p,vec3(0.,1.,0.))+amberIrradiance(fairy.amber-p,vec3(0.,1.,0.))
      +haloIrradiance(fairy.halo,fairy.bend,p.xz-fairy.halo.xy,p.y)
      +beaconIrradiance(fairy.beacon,fairy.course,p.xz-fairy.beacon.xy,p.y);
    irradiance=heaven+lamps;
    light=spike && ear ? moonlit(tone)*heaven+tone*lamps : tone*irradiance;
    float since=time-stain.z, load=part>3.5 ? 0. : stainOpacity*stain.x*smoothstep(0.,.04,since);
    splash=vec4(load,(h-stain.y)/(.025+.132*abs(load)),(.5*side+.30*leafAxis.y)/(.37+.43*abs(load)),1.-smoothstep(.25,7.,since));

    vec4 mvPosition=viewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }`;

export class CutHeads {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  private readonly fields: Record<"born" | "thrown" | "plant" | "pressed" | "bloom" | "stain", T.InstancedBufferAttribute>;
  // Heads float where this finds water.
  wet?: (x: number, z: number) => boolean;
  private next = 0;
  private expires = 0;

  constructor(field: T.ShaderMaterial) {
    const geometry = headGeometry();
    const attribute = (name: string, size: number) => {
      const made = new T.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(T.DynamicDrawUsage);
      geometry.setAttribute(name, made);
      return made;
    };
    this.fields = { born: attribute("born", 4), thrown: attribute("thrown", 4), plant: attribute("plant", 4),
      pressed: attribute("pressed", 4), bloom: attribute("bloom", 4), stain: attribute("stain", 4) };
    this.mesh = new T.Mesh(geometry, new T.ShaderMaterial({
      name: "Cut grass heads", fog: true, side: T.DoubleSide, uniforms: field.uniforms, fragmentShader,
      vertexShader: daylightShader + cloudShader + fairyLightShader + gustShader + seasonShader + yearShader + stalkShader + vertexShader,
    }));
    this.mesh.name = "Cut grass heads";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  add(head: CutHead, now: number) {
    const i = this.next, { born, thrown, plant, pressed, bloom, stain } = this.fields, { flower } = head;
    this.next = (i + 1) % most;
    // No two leave at quite the same speed.
    const speed = (flower ? .25 : 1) * (.7 + .6 * Math.random()), up = (flower ? .5 : .9) + 1.7 * Math.random();
    const middle = Math.max(head.at, .55) * .38 + .85 * .62, land = fallsFor(.95 * middle * head.size, up);
    // It comes down flat with the tip behind or in front, after a turn or more.
    const turns = Math.PI * (Math.random() < .55 ? .5 : 1.5);
    born.setXYZW(i, head.x, head.z, head.at, now);
    const vx = head.throwX * speed + Math.random() - .5, vz = head.throwZ * speed + Math.random() - .5, far = drag * (1 - Math.exp(-land / drag));
    thrown.setXYZW(i, vx, up, vz, land);
    plant.setXYZW(i, head.size, head.phase, head.gold, Math.random());
    pressed.setXYZW(i, head.bendX, head.bendZ, now + land + lies.least + lies.more * Math.random(), turns);
    // Its root is kept, as on the stalks.
    bloom.setXYZW(i, Math.sqrt(flower?.r ?? 0), Math.sqrt(flower?.g ?? 0), Math.sqrt(flower?.b ?? 0), flower ? 1 : head.bare ? -1 : 0);
    stain.setXYZW(i, head.blood, head.bloodAt, head.bloodSince, this.wet?.(head.x + vx * far + .3 * land * land, head.z + vz * far) ? waterTop : 0);
    // The one whose turn comes soon starts to go, so that nothing vanishes in sight.
    const old = (i + makeRoom) % most;
    if (pressed.getZ(old) > now + leaves) pressed.setZ(old, now + leaves);
    this.mesh.geometry.instanceCount = Math.max(this.mesh.geometry.instanceCount, i + 1);
    this.expires = Math.max(this.expires, pressed.getZ(i));
    for (const field of Object.values(this.fields)) field.needsUpdate = true;
  }

  update(time: number) { this.mesh.visible = time < this.expires; }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
