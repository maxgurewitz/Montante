import * as T from "three";
import { downwind } from "../gale";
import type { FigureShadows } from "../shadows";
import { gravelEdges, turfBoost, turfCover, turfEdges } from "../soil";
import { groundY } from "../world";
import { make, shared } from "./fall";

// Dust that the wind lifts from dry, bare soil. It rises where a gust passes,
// runs low over the ground and sinks again. Only the graphics card moves it:
// every bit of it looks for itself whether it began over bare soil.
const birth = shared + /* glsl */`
uniform float gale;
uniform sampler2D groundCover;
const vec2 along=vec2(${downwind.x},${downwind.z}), across=vec2(${-downwind.z},${downwind.x});
float own(float n){return fract(seed.w*n);}
// How bare and dry the ground is, without the finest grain of its edges.
float bareAt(vec2 p){
  vec4 field=textureLod(groundCover,(p+.5)/128.,0.);
  float deposit=smoothstep(${gravelEdges.join(",")},field.g);
  float turf=smoothstep(${turfEdges.join(",")},field.r-.13*deposit-.07*deposit+${turfBoost}*.12);
  return (1.-turf)*(1.-smoothstep(.56,.74,field.a))*(1.-.5*deposit);
}
// The fronts that run through the grass raise the dust as well.
float gustWas(vec2 p,float time){
  float front=.43*p.x-.23*p.y-3.7*time+.9*sin(.31*p.y+.4*time);
  return smoothstep(-.5,1.,sin(front)+.35*sin(2.7*front+.5*p.y));
}
// Where this one began, and how far it is through its life. Less than none if it never rose.
vec3 born(float room,float life){
  float t=daylight.seconds/life+seed.z*17., turn=floor(t);
  t-=turn;
  vec2 spot=fract(seed.xy+vec2(.7549,.5698)*mod(turn,211.))*room;
  spot=mod(spot-focus+.5*room,room)-.5*room;
  float edge=1.-smoothstep(.8,1.,max(abs(spot.x),abs(spot.y))/(.5*room));
  spot+=focus;
  float rises=bareAt(spot)*(.16+.84*gustWas(spot,daylight.seconds-t*life))*edge*amount;
  return vec3(spot,rises>.05+.42*fract(seed.w*37.+turn*.618) ? t : -1.);
}
vec3 dustLight(vec3 p,vec3 eye){
  // Fine dust glows when the sun stands behind it.
  float through=max(0.,dot(-eye,daylight.direction));
  return daylight.ambient*.95+daylight.direct*cloudSun(p)*(.34+.30*daylight.direction.y+.75*through*through*through);
}
const vec3 paleDust=vec3(.44,.335,.225), brownDust=vec3(.30,.208,.126);
`;
const wispVertex = birth + /* glsl */`
varying vec4 tint;
varying vec4 at;
void main(){
  gl_Position=vec4(2.,2.,2.,1.);
  tint=vec4(0.); at=vec4(0.);
  float life=1.7+1.1*own(7.3);
  vec3 start=born(26.,life);
  float t=start.z;
  if(t<0.)return;
  float age=t*life, run=(2.0+3.6*gale)*(.75+.5*own(3.7)), far=run*(1.-exp(-.85*age))/.85;
  vec2 q=start.xy+along*far+across*(.30*sin(1.9*age+seed.w*40.)*t);
  float grow=sqrt(t), wide=mix(.34,1.25,grow)*(.7+.6*own(11.9)), high=mix(.08,.27,grow)*(.75+.5*own(5.1));
  vec3 p=vec3(q.x,${groundY.toFixed(3)}+.04+.30*high+(.08+.26*own(13.3))*t,q.y), eye=normalize(cameraPosition-p);
  // It lies along the wind, and turns its face to whoever looks.
  vec3 way=vec3(along.x,0.,along.y), up=normalize(cross(eye,way));
  up*=sign(up.y);
  vec2 corner=vec2(position.x,2.*position.y-1.);
  p+=way*corner.x*wide*1.5+up*corner.y*high;
  at=vec4(corner,seed.w*60.+far*.5,p.y-(${groundY.toFixed(3)}));
  tint=vec4(mix(brownDust,paleDust,.35+.65*own(17.7))*dustLight(p,eye),.42*smoothstep(0.,.14,t)*(1.-smoothstep(.35,1.,t)));
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const wispFragment = /* glsl */`
varying vec4 tint;
varying vec4 at;
void main(){
  vec2 p=at.xy;
  // Torn into threads that trail behind its head.
  p.y+=.16*sin(p.x*3.7+at.z)+.05*sin(p.x*9.+at.z*2.);
  float torn=.5+.5*sin(p.x*3.1+at.z+1.7*sin(p.y*3.3+at.z*.7)), fine=.5+.5*sin(p.y*15.+2.4*sin(p.x*2.3+at.z)+at.z*3.);
  float r=dot(p,p)*(1.+.9*torn), body=exp(-2.6*r)*(1.-smoothstep(.55,1.,dot(at.xy,at.xy)));
  float alpha=tint.a*body*(.50+.50*fine*fine)*(.55+.45*smoothstep(-1.,.5,p.x))*smoothstep(-.01,.13,at.w);
  if(alpha<.004)discard;
  gl_FragColor=vec4(tint.rgb,alpha);
}`;
// Grains and bits of straw that skip along under it.
const grainVertex = birth + /* glsl */`
varying vec4 tint;
varying vec2 at;
void main(){
  gl_Position=vec4(2.,2.,2.,1.);
  tint=vec4(0.); at=position.xy;
  float life=1.0+.8*own(7.3);
  vec3 start=born(20.,life);
  float t=start.z;
  if(t<0.)return;
  bool straw=own(23.1)>.80;
  float age=t*life, run=(1.5+4.2*gale)*(.55+.8*own(3.7));
  vec2 q=start.xy+along*run*age+across*(.5*(own(9.7)-.5)*age);
  // Each leap is lower than the last.
  float beat=t*(2.+2.*own(5.9)), hop=fract(beat);
  float high=4.*hop*(1.-hop)*(.05+.36*own(13.1)*own(13.1))*(1.-.6*t);
  vec3 p=vec3(q.x,${(groundY + .012).toFixed(3)}+high,q.y), eye=cameraPosition-p;
  float off=length(eye);
  eye/=off;
  float turn=seed.w*50.+(straw ? 7. : 15.)*age;
  vec3 way=straw ? normalize(vec3(sin(turn),.45*sin(turn*1.7),cos(turn))) : normalize(vec3(along.x,.2*cos(6.283*hop),along.y));
  vec3 side=normalize(cross(way,eye));
  float size=straw ? .0075 : .008+.012*own(19.3)*own(19.3), least=.62*off/(pixels*projectionMatrix[1][1]*.5), wide=max(size,least);
  float reach=straw ? .040+.045*own(29.1) : 1.9*wide;
  p+=side*wide*position.x+way*reach*(2.*position.y-1.);
  vec3 skin=straw ? vec3(.62,.48,.25) : mix(vec3(.20,.13,.078),vec3(.42,.31,.20),own(31.7));
  tint=vec4(skin*dustLight(p,eye)*1.15,(1.-smoothstep(.75,1.,t))*smoothstep(0.,.06,t)*min(1.,1.2*size/wide));
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const grainFragment = /* glsl */`
varying vec4 tint;
varying vec2 at;
void main(){
  vec2 p=vec2(at.x,2.*at.y-1.);
  float alpha=tint.a*(1.-smoothstep(.55,1.,dot(p,p)));
  if(alpha<.02)discard;
  gl_FragColor=vec4(tint.rgb,alpha);
}`;
// Where a small whirl of dust turns. Leaves fly on the same course, so it is told only here.
export const whirlShader = /* glsl */`
uniform vec4 whirl; // where, how strong it is, and for how long it has turned
vec3 whirling(vec4 own,out float high){
  high=fract(own.z+whirl.w*(.20+.22*own.y));
  float spin=6.283*own.x+whirl.w*(7.5-4.*high)*(.85+.3*own.y);
  float reach=(.13+.62*high*high+.26*exp(-9.*high))*(.62+.60*own.w)*(.4+.6*whirl.z);
  float tall=2.1*whirl.z;
  vec2 lean=vec2(${downwind.x},${downwind.z})*.42*high*high+.17*high*vec2(sin(1.7*whirl.w+2.2*high),cos(1.3*whirl.w+2.6*high));
  return vec3(whirl.x+lean.x+reach*sin(spin),${(groundY + .03).toFixed(3)}+tall*high,whirl.y+lean.y+reach*cos(spin));
}
`;
const whirlVertex = birth + whirlShader + /* glsl */`
varying vec4 tint;
varying vec4 at;
void main(){
  gl_Position=vec4(2.,2.,2.,1.);
  tint=vec4(0.); at=vec4(0.);
  if(whirl.z<=.01)return;
  float high;
  vec3 p=whirling(seed,high), eye=cameraPosition-p;
  float off=length(eye);
  eye/=off;
  bool grain=own(23.1)>.60;
  vec3 about=normalize(vec3(p.z-whirl.y,0.,whirl.x-p.x)+vec3(1e-4,.0,0.)), up=normalize(cross(eye,about)+vec3(0.,1e-4,0.));
  float size=grain ? .010+.011*own(19.3) : (.05+.085*high+.06*exp(-9.*high))*(.7+.6*own(11.9)), least=.62*off/(pixels*projectionMatrix[1][1]*.5), wide=max(size,least);
  vec2 corner=vec2(position.x,2.*position.y-1.);
  p+=(about*corner.x*(grain ? 1.8 : 3.6)+up*corner.y)*wide;
  at=vec4(corner,seed.w*60.+whirl.w,grain ? 1. : p.y-(${groundY.toFixed(3)}));
  float there=smoothstep(0.,.35,whirl.z)*(1.-smoothstep(.55,1.,high));
  tint=vec4((grain ? brownDust*.8 : mix(brownDust,paleDust,.3+.7*own(17.7)))*dustLight(p,eye),there*(grain ? .9*min(1.,1.2*size/wide) : .46*smoothstep(0.,.05,high)));
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;

const most = { wisps: 1400, grains: 2600, whirl: 460 } as const;
// As much of the land as a whirl needs to know.
export interface Soil { bare(x: number, z: number): number; wet(x: number, z: number): boolean }
// Asks the same maps as the shader, with the true edge of the turf.
export function soilOf(ground: { cover: { sample(x: number, z: number, out: T.Vector4): unknown; texture: T.Texture }; samplePatches(x: number, z: number, field: T.Vector4, out: T.Vector3): unknown }, wet: Soil["wet"]): Soil {
  const field = new T.Vector4(), stand = new T.Vector3();
  return { wet, bare(x, z) {
    ground.cover.sample(x, z, field);
    ground.samplePatches(x, z, field, stand);
    return (1 - turfCover(field, stand)) * (1 - T.MathUtils.smoothstep(field.w, .56, .74));
  } };
}

export class Dust {
  readonly root = new T.Group();
  // Shared with the leaves that are drawn into it.
  readonly whirl = { value: new T.Vector4() };
  private readonly parts;
  private readonly common;
  private placed = false;
  constructor(shadows: FigureShadows, cover: T.Texture, private readonly soil: Soil) {
    this.common = { focus: { value: new T.Vector2() }, pixels: { value: 1 }, gale: { value: 0 }, groundCover: { value: cover }, whirl: this.whirl };
    const part = (name: string, many: number, vertex: string, fragment: string) => {
      const uniforms = { ...shadows.receiverUniforms, ...this.common, travel: { value: new T.Vector3() }, speed: { value: new T.Vector3() }, amount: { value: 0 }, many: { value: many } }, mesh = make(name, many, uniforms, vertex, fragment);
      this.root.add(mesh);
      return { mesh, uniforms, many };
    };
    this.parts = { wisps: part("Dust on the wind", most.wisps, wispVertex, wispFragment), grains: part("Skipping grains", most.grains, grainVertex, grainFragment), whirl: part("Whirl of dust", most.whirl, whirlVertex, wispFragment) };
  }
  update(dt: number, { dust, whirl, gale, wet }: Record<"dust" | "whirl" | "gale" | "wet", number>, at: { x: number; z: number }, ahead: { x: number; z: number }, height: number) {
    const { parts, common } = this, dry = dust * (1 - T.MathUtils.smoothstep(wet, .1, .45));
    common.focus.value.set(at.x, at.z);
    common.pixels.value = height;
    common.gale.value = Math.max(0, gale);
    for (const { mesh, uniforms, many } of [parts.wisps, parts.grains]) {
      mesh.visible = dry > .01;
      mesh.geometry.instanceCount = mesh.visible ? many : 0;
      uniforms.amount.value = dry;
    }
    this.turn(dt, whirl, gale, at, ahead);
    parts.whirl.mesh.visible = this.whirl.value.z > .01;
    parts.whirl.mesh.geometry.instanceCount = parts.whirl.mesh.visible ? most.whirl : 0;
  }
  // It wanders off with the wind, and dies over water.
  private turn(dt: number, strength: number, gale: number, at: { x: number; z: number }, ahead: { x: number; z: number }) {
    const spot = this.whirl.value;
    if (strength <= .01) { this.placed = false; spot.z = 0; return; }
    if (!this.placed || Math.hypot(spot.x - at.x, spot.y - at.z) > 15) {
      this.placed = true;
      const place = this.find(at, ahead);
      spot.set(place?.x ?? 0, place?.z ?? 0, 0, 0);
      if (!place) { spot.x = Infinity; return; }
    }
    if (!Number.isFinite(spot.x)) { spot.z = 0; return; }
    const sway = .55 * Math.sin(.9 * spot.w), pace = .45 + .6 * Math.max(0, gale);
    spot.w += dt;
    spot.x += dt * (downwind.x * pace - downwind.z * sway);
    spot.y += dt * (downwind.z * pace + downwind.x * sway);
    const feeds = this.soil.wet(spot.x, spot.y) ? 0 : .62 + .38 * this.soil.bare(spot.x, spot.y);
    spot.z += (strength * feeds - spot.z) * -Math.expm1(-1.8 * dt);
  }
  // Over the barest soil in sight that is a few steps away.
  private find(at: { x: number; z: number }, ahead: { x: number; z: number }) {
    let best: { x: number; z: number } | undefined, most = .35;
    const far = Math.hypot(ahead.x, ahead.z) || 1;
    for (let i = 0; i < 48; i++) {
      const turn = 2.39996 * i, reach = 3 + 4.5 * (i / 48), dx = Math.sin(turn) * reach, dz = Math.cos(turn) * reach, x = at.x + dx, z = at.z + dz;
      if ((dx * ahead.x + dz * ahead.z) / far < -.2 * reach || this.soil.wet(x, z)) continue;
      const score = this.soil.bare(x, z) * (1 - .05 * reach);
      if (score > most) { most = score; best = { x, z }; }
    }
    return best;
  }
}
