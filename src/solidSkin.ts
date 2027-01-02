import { trial } from "./looks";
import { BufferGeometry, DataTexture, Float32BufferAttribute, FloatType, NearestFilter, Quaternion, RGBAFormat, Vector3, type Object3D } from "three";
import { bindOf, bindOrder, childrenOf, cyclopsPatches, facing, type Sample } from "./cyclopsBody";
import { bodyShadeVertex } from "./bodyShade";
import { forearmRoll } from "./cyclopsPosture";

// The hide of the Mistaken Cyclops as one closed surface.
//
// Every point of it has a single place, worked out from the joint that carries
// it and one other. Triangles join the points, and run on from one joint to the
// next, so nothing can come apart however far he bends. The card draws the
// front of it once and skips whatever is behind something else.
//
//   place = pivot + scale * turn * (point - pivot, as he was modelled)
//   turn  = the turns of both joints, mixed
//
// Each joint still has a mesh of its own, because a wound belongs to a joint.
export const slotOf = (part: string) => bindOrder.indexOf(part);

// ---- Where the joints are. Every material reads the same few numbers.
//   0  how far it has turned since he was modelled
//   1  where it is, and how large
//   2  where it was when he was modelled
//   3  the axis that a forearm rolls about, and how far it has rolled
export class SkinJoints {
  private readonly numbers = new Float32Array(bindOrder.length * 16);
  readonly texture = new DataTexture(this.numbers, 4, bindOrder.length, RGBAFormat, FloatType);
  private readonly at = new Vector3();
  private readonly turn = new Quaternion();
  private readonly size = new Vector3();
  private readonly back = bindOrder.map(name => bindOf(name).turn.clone().invert());
  constructor() {
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    bindOrder.forEach((name, i) => {
      const { at, turn } = bindOf(name);
      at.toArray(this.numbers, i * 16 + 8);
      new Vector3(0, 1, 0).applyQuaternion(turn).toArray(this.numbers, i * 16 + 12);
    });
  }
  // `nodes` carry the joints. Their places in the world have to be up to date.
  read(nodes: ReadonlyMap<string, Object3D>) {
    const { numbers, at, turn, size } = this;
    bindOrder.forEach((name, i) => {
      nodes.get(name)!.matrixWorld.decompose(at, turn, size);
      turn.multiply(this.back[i]).toArray(numbers, i * 16);
      at.toArray(numbers, i * 16 + 4);
      numbers[i * 16 + 7] = size.x;
      const hand = name.startsWith("forearm") ? nodes.get(name.replace("forearm", "hand")) : undefined;
      if (hand) numbers[i * 16 + 15] = forearmRoll(hand.quaternion);
    });
    this.texture.needsUpdate = true;
  }
}

// ---- The surface of one joint
export interface SkinPoint { sample: Sample; owner: number; other: number; share: number; pivot: number; rolls: readonly [number, number] }
const ease = (x: number, a: number, b: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Whom a sample follows, and about which point.
export function pulls(sample: Sample): SkinPoint {
  const { part, follow, p } = sample, owner = slotOf(part);
  // A hand turns with the whole forearm behind it.
  const own = part.startsWith("forearm") ? 1 - ease(p.y, -1.04, -.12) : 0;
  if (!follow) return { sample, owner, other: owner, share: 0, pivot: owner, rolls: [own, own] };
  const { parent } = bindOf(part), name = follow.slot ? childrenOf[part][follow.slot - 1] : parent!, other = slotOf(name);
  return { sample, owner, other, share: follow.weight, pivot: follow.slot ? other : owner, rolls: [own, name.startsWith("forearm") && part.startsWith("hand") ? 1 : 0] };
}

let surfaces: Map<string, BufferGeometry> | undefined;
// The triangles that each joint draws. One that lies across two joints goes to
// the joint with more of it. `pigment` paints a sample.
export function skinSurfaces(pigment: (sample: Sample) => { r: number; g: number; b: number }) {
  if (surfaces) return surfaces;
  surfaces = new Map();
  const triangles = new Map<string, Sample[]>();
  for (const { samples, corners } of cyclopsPatches()) for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [samples[corners[i]], samples[corners[i + 1]], samples[corners[i + 2]]], part = b.part === c.part ? b.part : a.part;
    const list = triangles.get(part);
    if (list) list.push(a, b, c); else triangles.set(part, [a, b, c]);
  }
  const paints = new Map<Sample, ReturnType<typeof pigment>>();
  const p = new Vector3(), n = new Vector3(), undo = new Quaternion(), lie = new Quaternion(), up = new Vector3(0, 1, 0);
  for (const [part, corners] of triangles) {
    const { at, turn } = bindOf(part), numbers = new Map<Sample, number>(), index: number[] = [];
    // Its own samples first: a wound looks for the closest one.
    for (const sample of corners) if (sample.part === part && !numbers.has(sample)) numbers.set(sample, numbers.size);
    for (const sample of corners) { if (!numbers.has(sample)) numbers.set(sample, numbers.size); index.push(numbers.get(sample)!); }
    const geometry = new BufferGeometry(), columns: Record<string, [number, number[]]> = { center: [3, []], rotation: [4, []], finish: [2, []], pigment: [3, []], hideAt: [4, []], pulled: [4, []], pulling: [3, []], rolls: [2, []] };
    undo.copy(turn).invert();
    for (const sample of numbers.keys()) {
      const { owner, other, share, pivot, rolls } = pulls(sample), { at: spot, shade, follow } = sample;
      let paint = paints.get(sample);
      if (!paint) paints.set(sample, paint = { ...pigment(sample) });
      p.fromArray(spot).sub(at).applyQuaternion(undo);
      n.copy(sample.n).applyQuaternion(bindOf(sample.part).turn);
      lie.copy(facing(n, up)).premultiply(undo);
      columns.center[1].push(p.x, p.y, p.z);
      columns.rotation[1].push(lie.x, lie.y, lie.z, lie.w);
      columns.finish[1].push(0, .92);
      columns.pigment[1].push(paint.r, paint.g, paint.b);
      columns.hideAt[1].push(...spot, shade);
      columns.pulled[1].push(owner, other, share, pivot);
      columns.pulling[1].push(...follow?.slope ?? [0, 0, 0]);
      columns.rolls[1].push(...rolls);
    }
    for (const [name, [size, values]] of Object.entries(columns)) geometry.setAttribute(name, new Float32BufferAttribute(values, size));
    geometry.setAttribute("position", geometry.getAttribute("center"));
    geometry.setIndex(index);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    // Room for how far it can bend away from its joint.
    geometry.boundingSphere!.radius += 1.2;
    surfaces.set(part, geometry);
  }
  return surfaces;
}
// ---- On the graphics card
export const solidVaryings = /* glsl */`
varying vec3 viewAt, viewNormal, splatCenter, restNormal;
varying vec4 skinTurn;     // from where he was modelled to where he stands
flat varying float skinSize;
uniform vec4 hideTurn;     // how this joint was turned while he was modelled
const vec3 splatRadii=vec3(.047,.047,.0094);
`;
export const solidSkinShader = /* glsl */`
attribute vec3 center, pigment, pulling;
attribute vec4 rotation, hideAt, pulled;
attribute vec2 finish, rolls;
uniform highp sampler2D skinJoints;
uniform vec4 softAt[7];
uniform vec3 softSway[7];  // in the world
uniform float ownJoint;
uniform vec3 brazierCenters[4];
${solidVaryings}
${bodyShadeVertex}
varying vec3 baseColor;
flat varying vec4 emberLight;
flat varying vec2 materialFinish;
varying vec4 hideCenter;
vec3 rotateBy(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
vec4 followedBy(vec4 first,vec4 second){
  return vec4(second.w*first.xyz+first.w*second.xyz+cross(second.xyz,first.xyz),second.w*first.w-dot(second.xyz,first.xyz));
}
vec4 joint(float which,int what){return texelFetch(skinJoints,ivec2(what,int(which+.5)),0);}
vec4 turnOf(float which,float share){
  vec4 turn=joint(which,0), roll=joint(which,3);
  float half_=.5*roll.w*share;
  return followedBy(vec4(sin(half_)*roll.xyz,cos(half_)),turn);
}
void main() {
  vec4 one=turnOf(pulled.x,rolls.x), two=turnOf(pulled.y,rolls.y);
  if(dot(one,two)<0.)two=-two;
  vec4 q=normalize(mix(one,two,pulled.z));
  float size=mix(joint(pulled.x,1).w,joint(pulled.y,1).w,pulled.z);
  vec3 arm=hideAt.xyz-joint(pulled.w,2).xyz;
  vec3 at=joint(pulled.w,1).xyz+size*rotateBy(q,arm);
  // Fat that swings. It spreads as it drops, and draws in as it rises.
  for(int i=0;i<7;i++){
    vec3 off=(hideAt.xyz-softAt[i].xyz)/softAt[i].w;
    float drop=clamp(-softSway[i].y/size,-.2,.3);
    at+=exp(-dot(off,off))*(softSway[i]+size*softAt[i].w*drop*.55*rotateBy(q,vec3(off.x,0.,off.z)));
  }
  // Carry two directions along the skin through the bend, and stand on them.
  vec3 tx=rotateBy(hideTurn,rotateBy(rotation,vec3(1.,0.,0.))), ty=rotateBy(hideTurn,rotateBy(rotation,vec3(0.,1.,0.)));
  restNormal=cross(tx,ty);
  vec3 shear=pulled.z>0. ? 100.*(rotateBy(normalize(mix(one,two,pulled.z+.01)),arm)-rotateBy(q,arm)) : vec3(0.);
  vec3 plain=rotateBy(q,restNormal), bent=cross(rotateBy(q,tx)+shear*dot(pulling,tx),rotateBy(q,ty)+shear*dot(pulling,ty));
  bent/=max(.05,length(bent));
  // Skin that is folded right over would face inwards.
  bent=normalize(bent+plain*max(.15,.4-dot(bent,plain)));
  vec4 seen=viewMatrix*vec4(at,1.);
  viewAt=seen.xyz;
  viewNormal=mat3(viewMatrix)*bent;
  skinTurn=q;
  // A turn can be told in two ways. Use the same one over all of this mesh.
  if(dot(q,joint(ownJoint,0))<0.)skinTurn=-q;
  skinSize=size;
  splatCenter=center;
  hideCenter=hideAt;
  baseColor=pigment;
  materialFinish=finish;
  #ifdef BODY_SHADE
    vec2 shade=castShade(at,bent);
    sunOnBody=shade.x; skyOnBody=shade.y;
  #endif
  emberLight=vec4(0.);
  if(max(abs(at.x),abs(at.z))<24.) {
    float nearest=36.;
    vec3 fire=vec3(0.);
    ${trial("float power=0.;")}
    for(int i=0;i<4;i++){vec3 d=brazierCenters[i]-at;${trial("float level=max(0.,floor(brazierCenters[i].y/16.));d.y-=16.*level;")}float d2=dot(d,d);if(d2<nearest){nearest=d2;fire=d;${trial("power=level*.01;")}}}
    if(nearest<36.)emberLight=vec4(fire*inversesqrt(max(.002,nearest)),6.4*(1.-smoothstep(16.,36.,nearest))/(nearest+.75));
    ${trial("emberLight.w*=power;")}
  }
  gl_Position=projectionMatrix*seen;
}
`;
