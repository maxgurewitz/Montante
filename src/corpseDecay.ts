import * as T from "three";
import { castAlpha } from "./finer";
import { folkBuild } from "./beastfolk";
import { bodyShade, castShadeShader } from "./bodyShade";
import { beastBind } from "./creatureSculpt";
import { traceChimera, type ChimeraPart } from "./chimeraSkeleton";
import { dayNight, daylightShader } from "./dayNight";
import { apeFolk, bullForm, crocForm, jackalForm, ramFolk, vultureForm } from "./bestiary";

type Point = [number, number, number];
type Piece = { node: T.Group; tip: Point; side: number; skeleton: number | ChimeraPart; boneToCut?: T.Matrix4 };
// Bones that already know where they lie. They are drawn in spans that are at
// least this long, and longer where they are thick, or they would look beaded.
export type Laid = { matrix: T.Matrix4; samples: readonly Sample[]; span: number };
// The wind comes this long after a death, by the clock of the bones.
export const windAt = 7.58, bonesGoneAt = 9.65;
export type Sample = { a: T.Vector3; b: T.Vector3; r0: number; r1: number; tint: number };
const templates = new Map<string, Sample[]>();
// Match the prevailing breeze over the grass and ponds.
const wind = new T.Vector2(.14,-.08).normalize();

// Tapered shafts, joint ends and the skull share a capsule renderer.
// Author them in joint space so a cut carries its portion of the skeleton.
function anatomy(form: number | ChimeraPart, kind: string, tip: Point) {
  const key = [form, kind, ...tip].join("/");
  const cached = templates.get(key);
  if (cached) return cached;
  const samples: Sample[] = [];
  const path = (a: Point, b: Point, r0: number, r1 = r0, tint = 1) => {
    samples.push({a: new T.Vector3(...a), b: new T.Vector3(...b), r0, r1, tint});
  };
  const bead = (p: Point, radius: number, tint = 1) => path(p,p,radius,radius,tint);
  if(typeof form==="string"){
    traceChimera(form,tip,path,bead);
    // Both skulls pivot while hanging. Don't cache a neck pose per kill.
    if(form!=="ramNeck" && form!=="lionNeck")templates.set(key,samples);
    return samples;
  }
  const { shoulder, chest, neck, pelvis, nose } = folkBuild[form] ?? beastBind[form];
  const origin: Point = [0,0,0];
  const sides = [-1,1];
  if (kind === "spine") {
    const width = shoulder*.78;
    const back = (t:number) => .18*Math.sin(Math.PI*t)+nose*t*t*t*t;
    const spine = (t:number):Point => [0,neck*t,back(t)];
    for (let i=0; i<11; i++) {
      const t = i/11;
      path(spine(t),spine((i+1)/11),.039,.045,.64);
      bead([0,neck*t,back(t)+.013],.056,.94);
      path([0,neck*t,back(t)],[0,neck*t+.038,back(t)+.093],.033,.019,.70);
    }
    for (const s of sides) {
      // Clavicles and six swept pairs of ribs, open below the sternum.
      path([0,chest-.035,-.09],[s*shoulder,chest,0],.036,.047);
      for (let i=0; i<6; i++) {
        const t = i/5, y = chest*(.36+.57*t);
        const r = width*(.60+.40*Math.sin(.18+2.2*t));
        const depth = Math.min(.25,r*.69), z=back(y/neck);
        let prev: Point = [0,y,z];
        for (let j=1; j<=10; j++) {
          const a = j*(2.25+.83*t)/10;
          const next: Point = [s*r*Math.sin(a), y-.079*Math.sin(a), z-depth*(1-Math.cos(a))];
          path(prev,next,.019+.007*t,.018+.007*t,.85+.14*Math.sin(a));
          prev=next;
        }
      }
    }
  } else if (kind === "hip") {
    path([-pelvis,0,0],[pelvis,0,0],.058);
    for (const s of sides) {
      path([s*pelvis,0,0],[s*pelvis*1.2,.12,.045],.063,.087);
      path([s*pelvis*1.2,.12,.045],[0,.12,0],.075,.044);
    }
  } else if (kind === "head") {
    const r = form===bullForm ? .268 : form===vultureForm ? .13 : .163;
    const length = form===crocForm ? .82 : form===apeFolk ? .19 : form===jackalForm || form===bullForm ? .47 : .34;
    path([0,r,.17*r],[0,1.24*r,-.31*r],r*.87,r*.94,.92);
    path([0,1.47*r,-.55*r],[0,.41*r,-length],r*.47,r*.28,.85);
    for (const s of sides) {
      bead([s*r*.62,r*1.17,-.80*r],r*.36,.035);
      path([0,r*1.7,-.64*r],[s*r*.98,r*1.45,-.63*r],r*.23,r*.17);
      path([s*r*.97,r*1.45,-.63*r],[s*r*.88,r*.69,-.67*r],r*.12,r*.16);
      path([s*r*.72,r*1.61,-.52*r],[s*r*.71,r*1.23,.39*r],r*.15,r*.09,.77);
      path([s*r*.88,r*.69,-.67*r],[s*r*.27,.07,-length],r*.24,.029);
      for (let j=0; j<5; j++) bead([s*r*(.24+j*.11),.05,-length+j*.044],.023,.92);
      if (form===bullForm) {
        const horn:Point[] = [[.17,.42,-.095],[.35,.37,-.11],[.51,.35,-.14],[.64,.46,-.11],
          [.68,.59,-.13],[.64,.71,-.21],[.55,.78,-.31],[.51,.8,-.39]];
        for (const p of horn) p[0]*=s;
        for (let j=1; j<horn.length; j++) path(horn[j-1],horn[j],.138-.016*j,.122-.016*j,.77-.06*j);
      } else if (form===ramFolk) {
        path([s*.1,.21,0],[s*.21,.36,.06],.084,.055,.82);
        path([s*.21,.36,.06],[s*.225,.61,.23],.055,.015,.71);
      }
    }
  } else if (kind==="jaw") {
    const width = form===bullForm ? .116 : .079;
    for (const s of sides) {
      const hinge:Point = [s*width,tip[1]-.023,tip[2]*.29];
      const chin:Point = [s*width*.59,tip[1],tip[2]];
      path([s*width,.034,0],hinge,.032,.038,.77);
      path(hinge,chin,.038,.021,.86);
      path(chin,[0,tip[1]-.008,tip[2]-.012],.022);
    }
  } else if (kind==="neck" || kind==="tail" || kind==="belly") {
    const r = kind==="tail" ? .027 : .046;
    path(origin,tip,r,r*.8,.77);
    for (const t of [.08,.36,.64,.92]) bead([tip[0]*t,tip[1]*t,tip[2]*t],r*1.24);
    // A back as long as that has ribs all the way down.
    if (kind==="belly") for (const s of sides) for (const t of [.2,.5,.8]) {
      const y=tip[1]*t;
      path([0,y,.02],[s*.115,y-.02,.01],.019,.017);
      path([s*.115,y-.02,.01],[s*.045,y-.05,-.095],.017,.013);
    }
  } else if (kind!=="ear") {
    const major = ["arm","thigh","shin","forearm"].includes(kind);
    const r = major ? (kind==="thigh" ? .049 : .035) : .022;
    const curve:Point = [tip[0]*.46+.017,tip[1]*.46,tip[2]*.46-.022];
    path(origin,curve,r*1.28,r*.77);
    path(curve,tip,r*.77,r*1.12);
    for (const s of sides) {
      bead([s*r*.74,0,0],r*1.23,.88);
      bead([tip[0]+s*r*.71,tip[1],tip[2]],r*1.19,.94);
      if (kind==="foot" || kind==="hand")
        path(origin,[tip[0]+s*.069,tip[1],tip[2]],.018);
    }
    if (kind==="forearm" || kind==="shin")
      path([.054,0,0],[tip[0]+.043,tip[1],tip[2]],.017);
  }
  templates.set(key,samples);
  return samples;
}

// A single small, tileable noise volume for all corpses. Linear
// filtering gives continuous pores across adjacent bones and moving wisps.
let noise: T.Data3DTexture | undefined;
function grainTexture() {
  if (noise) return noise;
  const size = 32, data = new Uint8Array(size**3 * 4);
  let state = 2166136261;
  for (let i=0; i<data.length; i++) {
    state = (Math.imul(state,1664525)+1013904223) >>> 0;
    data[i] = state >>> 24;
  }
  noise = new T.Data3DTexture(data,size,size,size);
  noise.wrapS = noise.wrapT = noise.wrapR = T.RepeatWrapping;
  noise.minFilter = noise.magFilter = T.LinearFilter;
  noise.needsUpdate = true;
  return noise;
}

// Cut each shaft in the same local plane as the skin, then freeze both
// ends in the final ragdoll pose. Short spans also distribute dust over
// the full length of a limb without a second set of emission points.
function layBones(pieces: readonly (Piece | Laid)[], floor: number) {
  const centers: number[] = [], edges: number[] = [], grains: number[] = [];
  const a = new T.Vector3(), b = new T.Vector3(), p = new T.Vector3();
  const bounds = new T.Box3();
  let left=Infinity, right=-Infinity;
  for (const piece of pieces) {
    const whole = "samples" in piece, matrix = whole ? piece.matrix : piece.node.matrixWorld, boneToCut = whole ? undefined : piece.boneToCut;
    const plane: T.Vector4 | undefined = whole || !piece.side ? undefined :
      (piece.node.children[0] as T.Mesh<T.BufferGeometry,T.ShaderMaterial>).material.uniforms.cutPlane.value;
    const scale = matrix.getMaxScaleOnAxis(), length = whole ? piece.span : .085;
    const start = centers.length;
    let low = floor;
    for (const bone of whole ? piece.samples : anatomy(piece.skeleton,piece.node.name.split("-")[0],piece.tip)) {
      a.copy(bone.a);
      b.copy(bone.b);
      if(boneToCut){a.applyMatrix4(boneToCut);b.applyMatrix4(boneToCut);}
      let {r0,r1} = bone;
      if (plane) {
        const da = plane.x*a.x+plane.y*a.y+plane.z*a.z+plane.w;
        const db = plane.x*b.x+plane.y*b.y+plane.z*b.z+plane.w;
        if (da<0 && db<0) continue;
        if (da<0) { a.lerp(b,da/(da-db)); r0=T.MathUtils.lerp(r0,r1,da/(da-db)); }
        if (db<0) { b.lerp(a,db/(db-da)); r1=T.MathUtils.lerp(r1,r0,db/(db-da)); }
      }
      a.applyMatrix4(matrix);
      b.applyMatrix4(matrix);
      low = Math.min(low,a.y-scale*r0*.65,b.y-scale*r1*.65);
      bounds.expandByPoint(a).expandByPoint(b);
      const count = Math.max(1,Math.ceil(a.distanceTo(b)/(whole ? Math.max(length,5*scale*Math.max(r0,r1)) : length)));
      b.sub(a).divideScalar(count);
      for (let i=0; i<count; i++) {
        p.copy(a).addScaledVector(b,i+.5);
        centers.push(p.x,p.y,p.z);
        edges.push(b.x,b.y,b.z);
        grains.push(scale*T.MathUtils.lerp(r0,r1,i/count),
          scale*T.MathUtils.lerp(r0,r1,(i+1)/count),bone.tint,Math.random());
        const downwind = p.x*wind.x+p.z*wind.y;
        left=Math.min(left,downwind);
        right=Math.max(right,downwind);
      }
    }
    // The ragdoll tests joint contacts, so the underside of a jaw or a
    // severed rib can miss the floor. Seat the whole piece once, rigidly.
    if (low<floor) {
      for (let i=start+1; i<centers.length; i+=3) centers[i]+=floor-low;
    }
  }
  bounds.min.add(new T.Vector3(-1,-1,-6));
  bounds.max.add(new T.Vector3(8,4,2));
  return {centers,edges,grains,sphere:bounds.getBoundingSphere(new T.Sphere()),left,width:Math.max(.2,right-left)};
}

// Two quads per span. The solid pass draws the bone and its contact
// shadow. The transparent pass reuses them for a wisp and a fine mote.
function boneSpans(capacity:number) {
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute("position",new T.Float32BufferAttribute([
    -1,-1,0, 1,-1,0, 1,1,0, -1,1,0,
    -1,-1,1, 1,-1,1, 1,1,1, -1,1,1,
  ],3));
  geometry.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);
  for (const [name,size] of [["rest",3],["edge",3],["grain",4]] as const)
    geometry.setAttribute(name,new T.InstancedBufferAttribute(new Float32Array(capacity*size),size).setUsage(T.DynamicDrawUsage));
  geometry.instanceCount=0;
  return geometry;
}
const gust = /* glsl */`
  uniform float age;
  uniform vec2 wind, span;
  uniform highp sampler3D grainMap;
  float gustTime(vec3 p) {
    float across=clamp((dot(p.xz,wind)-span.x)/span.y,0.,1.);
    return age-${windAt.toFixed(2)}-1.62*across;
  }
`;

const solidVertex = /* glsl */`
  ${gust}
  ${daylightShader}
  ${castShadeShader}
  uniform float floorY;
  attribute vec3 rest, edge;
  flat varying vec2 lightHere;
  attribute vec4 grain;
  varying vec2 local;
  flat varying vec4 shape;
  flat varying vec3 spine;
  varying vec3 eye;
  void main() {
    lightHere=vec2(1.);
    if(position.z>0.) {
      // Where it touches the soil. Its shadow proper is cast like any other.
      float t=gustTime(rest);
      if(t>.52) {gl_Position=vec4(2.,2.,2.,1.);return;}
      float height=max(0.,rest.y-floorY);
      vec2 ground=rest.xz;
      local=position.xy;
      ground+=vec2(local.x,-local.y)*(.06+grain.x*1.25+height*.13);
      shape=vec4(-1.,0.,0.,.12*exp(-5.*height)*smoothstep(4.9,6.2,age)*(1.-smoothstep(0.,.52,t)));
      eye=(viewMatrix*vec4(ground.x,floorY,ground.y,1.)).xyz;
    } else {
      shape=grain;
      lightHere=castShade(rest,vec3(0.,.3,0.));
      spine=mat3(viewMatrix)*edge;
      float len=length(spine.xy);
      vec2 along=len>.00001 ? spine.xy/len : vec2(1.,0.);
      local=position.xy*(vec2(.5*len,0.)+max(grain.x,grain.y));
      vec2 offset=mat2(along,vec2(-along.y,along.x))*local;
      eye=(viewMatrix*vec4(rest,1.)).xyz+vec3(offset,0.);
    }
    gl_Position=projectionMatrix*vec4(eye,1.);
  }
`;

const solidFragment = /* glsl */`
  ${gust}
  ${daylightShader}
  varying vec2 local;
  flat varying vec4 shape;
  flat varying vec3 spine;
  flat varying vec2 lightHere;
  varying vec3 eye;
  uniform mat4 projectionMatrix;
  void main() {
    if(shape.x<0.) {
      float falloff=1.-dot(local,local);
      if(falloff<=0.) discard;
      gl_FragDepth=gl_FragCoord.z;
      gl_FragColor=vec4(.035,.013,.01,falloff*falloff*shape.w);
      return;
    }
    // Intersect an oriented shaft with rounded ends. Continuous normals
    // across its length avoid the repeated scallops of a string of spheres.
    float len=length(spine.xy);
    float slope=spine.z/max(.00001,length(spine));
    float r=mix(shape.x,shape.y,clamp(.5+local.x/max(len,.00001),0.,1.));
    float section=r*r-local.y*local.y;
    if(section<=0.) discard;
    float x=local.x+slope*sqrt(section);
    float u=len>.00001 ? clamp(x/len,-.5,.5) : 0.;
    float dx=local.x-u*len;
    if(dx*dx>section) discard;
    float dz=sqrt(max(0.,section-dx*dx));
    vec2 along=len>.00001 ? spine.xy/len : vec2(1.,0.);
    vec2 normalXY=mat2(along,vec2(-along.y,along.x))*vec2(dx,local.y);
    vec3 n=transpose(mat3(viewMatrix))*vec3(normalXY,dz)/r;
    vec3 hit=eye+vec3(0.,0.,u*spine.z+dz);
    vec3 p=cameraPosition+transpose(mat3(viewMatrix))*hit;
    vec4 weathering=texture(grainMap,p*.24);
    vec4 pores=texture(grainMap,p*1.36);
    vec4 grit=texture(grainMap,p*3.78);
    float mottling=weathering.r*.48+pores.g*.34+grit.b*.18;
    float front=gustTime(p)-(.04+.26*mottling+.12*grit.g);
    if(front>0. || (age-4.88)<mottling*1.06) discard;

    // Ochre in the cavities, pale straw on exposed ridges, with dark
    // mineral seams and a broken, porous surface rather than a gloss.
    float pits=smoothstep(.66,.91,pores.r*.68+grit.r*.32);
    float seam=1.-smoothstep(.006,.043,abs(weathering.g+.23*pores.b-.56));
    float patina=smoothstep(.24,.71,mottling+.1*n.y);
    vec3 bone=mix(vec3(.185,.073,.012),vec3(.79,.575,.205),patina);
    bone=mix(bone,vec3(.88,.767,.494),.64*smoothstep(.49,.78,pores.a+.1*weathering.b));
    bone*=1.-.64*pits-.34*seam;
    bone*=.68+.53*grit.a;
    float key=skyDiffuse(dot(normalize(n+.30*(pores.rgb-.5)),daylight.direction));
    vec3 shade=bone*shape.z*((.115+.53*daylight.ambient)*lightHere.y+.43*key*lightHere.x*daylight.direct);
    shade*=.53+.47*dz/r;
    shade*=.73+.27*smoothstep(.025,.26,p.y);
    float dry=smoothstep(-.17,0.,front);
    gl_FragColor=vec4(mix(shade,vec3(.42,.281,.118),.55*dry),1.);
    vec4 clip=projectionMatrix*vec4(hit,1.);
    gl_FragDepth=.5+.5*clip.z/clip.w;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Powder has its own blend pass. No bone-sized primitive ever takes
// flight, and translucent layers can overlap without punching depth holes.
const powderVertex = /* glsl */`
  ${gust}
  attribute vec3 rest,edge;
  attribute vec4 grain;
  varying vec2 uvDust;
  varying vec3 dustField;
  flat varying vec3 plume;
  void main() {
    bool veil=position.z>0.;
    float seed=grain.w;
    float jitter=fract(37.12*seed), ripple=fract(9.71*seed);
    vec3 p=rest+edge*(ripple-.5);
    float t=gustTime(p)-.065-.25*jitter;
    float life=1.54+.83*ripple;
    if(t<=0. || t>=life || (veil && mod(float(gl_InstanceID),4.)>0.)) {
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    vec2 across=vec2(-wind.y,wind.x);
    float swirl=sin(dot(p.xz,vec2(2.4,3.1))+t*3.2);
    float flight=t/life;
    float spread=1.-exp(-2.1*t);
    p.xz+=wind*t*(.93+.86*seed+.37*spread);
    p.xz+=across*spread*(.24*swirl+(.24+.51*t)*(ripple-.5));
    p.y+=spread*(.055+.21*seed+.10*swirl)+.085*t;
    float density=smoothstep(0.,.24,t)*(1.-smoothstep(.12,1.,flight));
    vec2 extent=veil ? vec2(.125+.48*t,.058+.185*t)*(.64+.64*jitter)
                     : vec2(.009+.016*seed,.004+.005*ripple);
    vec3 flow=mat3(viewMatrix)*vec3(wind.x,.1+.18*swirl,wind.y);
    vec2 dir=normalize(flow.xy);
    vec4 eye=viewMatrix*vec4(p,1.);
    uvDust=position.xy;
    vec2 offset=mat2(dir,vec2(-dir.y,dir.x))*(uvDust*extent);
    eye.xy+=offset;
    // Sample one moving field across neighboring wisps so thin, broken
    // streams of powder survive even where many ribs overlap.
    vec3 world=p+transpose(mat3(viewMatrix))*vec3(offset,0.);
    dustField=vec3(.18*(dot(world.xz,wind)-1.62*age),.39*dot(world.xz,across),.27*world.y-.045*age);
    plume=vec3(density*(veil ? .075 : .8),veil ? 1. : 0.,seed);
    gl_Position=projectionMatrix*eye;
  }
`;

const powderFragment = /* glsl */`
  ${gust}
  ${daylightShader}
  varying vec2 uvDust;
  varying vec3 dustField;
  flat varying vec3 plume;
  void main() {
    float shape=1.-dot(uvDust,uvDust);
    if(shape<=0.) discard;
    float alpha=plume.x*shape*shape;
    float seed=plume.z;
    if(plume.y>0.) {
      vec4 drift=texture(grainMap,dustField+.026*seed);
      vec3 turbulence=texture(grainMap,dustField*2.7+.065*(drift.xyz-.5)+.01*seed).rgb;
      float density=.60*drift.r+.30*turbulence.g+.10*turbulence.b;
      alpha*=smoothstep(.24,.74,density)*1.35;
    }
    if(alpha<.004) discard;
    vec3 tone=mix(vec3(.33,.215,.096),vec3(.78,.631,.37),seed);
    tone*=.18+.63*daylight.ambient+.32*daylight.direct;
    gl_FragColor=vec4(tone,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// The shadow of a bone, drawn into the picture of all shadows (see shadows.ts).
const castVertex = /* glsl */`
  ${gust}
  struct Frame { vec2 origin,slope; float span; };
  uniform Frame shadowFrame;
  attribute vec3 rest, edge;
  attribute vec4 grain;
  varying vec2 across;      // along the bone and across it, in widths
  flat varying float reach, strength;
  void main() {
    strength=smoothstep(4.9,6.,age)*(1.-smoothstep(0.,.52,gustTime(rest)));
    if(position.z>0. || strength<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
    vec2 way=edge.xz+edge.y*shadowFrame.slope;
    float len=length(way), radius=.5*(grain.x+grain.y);
    way=len>.00001 ? way/len : vec2(1.,0.);
    // A slender bone falls between the dots of the picture. Draw it as wide as
    // one of them, and as much fainter.
    float wide=max(radius,.75*shadowFrame.span/1024.);
    strength*=min(1.,radius/wide);
    reach=.5*len/wide;
    across=vec2(position.x*(reach+1.),position.y);
    vec2 at=rest.xz+rest.y*shadowFrame.slope-shadowFrame.origin+wide*(way*across.x+vec2(-way.y,way.x)*across.y);
    gl_Position=vec4(at*(2./shadowFrame.span),clamp(rest.y/6.-1.,-.999,.999),1.);
  }
`;
const castFragment = /* glsl */`
  varying vec2 across;
  flat varying float reach, strength;
  void main() {
    float past=max(0.,abs(across.x)-reach);
    if(past*past+across.y*across.y>1.)discard;
    // How high it lies goes along with how dark it is.
    gl_FragColor=vec4(strength,strength*gl_FragCoord.z,0.,${castAlpha});
  }
`;
function decayMaterials(floor: number, span: T.Vector2) {
  const uniforms = {
    daylight:dayNight.uniform, age:{value:0}, floorY:{value:floor},
    wind:{value:wind}, span:{value:span}, grainMap:{value:grainTexture()}, bodyShade,
  };
  const bone=new T.ShaderMaterial({
    uniforms, transparent:true, vertexShader:solidVertex, fragmentShader:solidFragment,
  });
  const powder=new T.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, vertexShader:powderVertex, fragmentShader:powderFragment,
  });
  const cast=new T.ShaderMaterial({
    uniforms:{age:uniforms.age, wind:uniforms.wind, span:uniforms.span, shadowFrame:bodyShade}, vertexShader:castVertex, fragmentShader:castFragment,
    blending:T.CustomBlending, blendEquation:T.MaxEquation, depthTest:false, depthWrite:false,
  });
  return {bone,powder,cast};
}

// The bones and the dust of one body. The next body uses them again.
export class Skeleton {
  readonly bones: T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>;
  readonly dust: T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>;
  // This one hangs among whatever throws shadows, and is never seen.
  private readonly shadow: T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>;
  private readonly span=new T.Vector2(0,1);
  constructor(capacity=0, casts?: T.Object3D) {
    const {bone,powder,cast}=decayMaterials(0,this.span), geometry=boneSpans(capacity);
    this.bones=new T.Mesh(geometry,bone);
    this.dust=new T.Mesh(geometry,powder);
    this.bones.name="Settled bones";
    this.bones.renderOrder=2;
    this.shadow=new T.Mesh(geometry,cast);
    this.shadow.frustumCulled=this.shadow.visible=false;
    casts?.add(this.shadow);
    this.dust.name="Bone dust";
    this.dust.renderOrder=3;
  }
  // How long the wind has been at a place, as the shaders have it.
  blown(at: T.Vector3, age: number) {
    return age-windAt-1.62*T.MathUtils.clamp((at.x*wind.x+at.z*wind.y-this.span.x)/this.span.y,0,1);
  }
  // Its clock. It keeps no other, so whoever laid it out can hold it still.
  set age(age: number) {
    this.bones.material.uniforms.age.value=age;
    this.bones.visible=this.shadow.visible=age>=4.9 && age<bonesGoneAt;
    this.dust.visible=age>=windAt;
  }
  lay(pieces: readonly (Piece | Laid)[], floor: number) {
    const {centers,edges,grains,sphere,left,width}=layBones(pieces,floor), count=grains.length/4;
    let {geometry}=this.bones;
    if (geometry.getAttribute("rest").count<count) {
      geometry.dispose();
      this.bones.geometry=this.dust.geometry=this.shadow.geometry=geometry=boneSpans(count);
    }
    for (const [name,values] of [["rest",centers],["edge",edges],["grain",grains]] as const) {
      const attribute=geometry.getAttribute(name) as T.InstancedBufferAttribute;
      attribute.array.set(values);
      attribute.needsUpdate=true;
    }
    geometry.instanceCount=count;
    geometry.boundingSphere=sphere;
    this.span.set(left,width);
    // Both materials share their uniforms.
    this.bones.material.uniforms.floorY.value=floor;
  }
  detach() { this.bones.removeFromParent(); this.dust.removeFromParent(); this.shadow.visible=false; }
  dispose() {
    this.detach();
    this.shadow.removeFromParent();
    this.shadow.material.dispose();
    this.bones.geometry.dispose();
    this.bones.material.dispose();
    this.dust.material.dispose();
  }
}
export type Skeletons = { take():Skeleton; give(skeleton:Skeleton):void };

export class CorpseDecay {
  private layers?: Skeleton;
  private progress=0;
  private readonly unbind:(()=>void)[]=[];
  constructor(private readonly skeletons:Skeletons) {}

  private bind = (object:T.Object3D) => {
    if (!(object instanceof T.Mesh) || !object.material.uniforms?.decay) return;
    // LOD surfaces can share materials with living enemies. Scope the
    // uniform to one draw, preserving their existing fur callbacks.
    const before=object.onBeforeRender, after=object.onAfterRender;
    this.unbind.push(()=>{ object.onBeforeRender=before; object.onAfterRender=after; });
    object.onBeforeRender=(...args)=>{
      before.call(object,...args);
      object.material.uniforms.decay.value=this.progress;
      object.material.uniformsNeedUpdate=true;
    };
    object.onAfterRender=(...args)=>{
      after.call(object,...args);
      object.material.uniforms.decay.value=0;
      object.material.uniformsNeedUpdate=true;
    };
  };

  update(age:number, remains:T.Group, pieces:Piece[], organs:{mesh:T.Mesh}[], floor:number) {
    if (!this.layers) {
      remains.updateWorldMatrix(true,true);
      remains.traverse(this.bind);
      for (const organ of organs) this.bind(organ.mesh);
      this.layers=this.skeletons.take();
      this.layers.lay(pieces,floor);
      remains.add(this.layers.bones,this.layers.dust);
    }
    const previous=this.progress;
    this.progress=Math.min(1,(age-4)/2.7);
    this.layers.age=age;
    if (previous<1 && this.progress===1) {
      for (const piece of pieces) piece.node.visible=false;
      for (const organ of organs) organ.mesh.visible=false;
    }
  }

  dispose() {
    for (const undo of this.unbind.splice(0)) undo();
    if (this.layers) this.skeletons.give(this.layers);
    this.layers=undefined;
  }
}
