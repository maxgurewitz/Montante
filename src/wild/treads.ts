import * as T from "three";
import { mapSpan, type SnowMap } from "../snow";
import { soleShader } from "../groundSurface";

// What a foot leaves on something hard: wet from the pond, or with the soil it
// carries. Few are in sight at once, so the stones get them as a short list
// and draw each sole as sharp as the picture is. In snow the map of all that
// trod on it is read instead, the same as for the drifts around the stone.
const most = 28, lasts = 34;
export const treadShader = /* glsl */`
uniform vec4 treadAt[${most}];  // place, yaw, and when
uniform vec4 treadHow[${most}]; // wet, soil, weight, and the foot: 1 or -1 for a boot, 2 for a paw
uniform float treadUntil;
`;
// A vertex asks whether there is any use in looking.
export const treadNear = /* glsl */`
float treadsNear(vec2 p){
  if(time>=treadUntil)return 0.;
  float near=0.;
  for(int i=0;i<${most};i++)if(time<treadAt[i].w+${lasts}.)near=max(near,1.-distance(p,treadAt[i].xy));
  return step(.01,near);
}
`;
export const treadLook = /* glsl */`
${soleShader}
uniform sampler2D snowMap;
uniform vec2 mapCenter;
float pawProfile(vec2 p){
  float pad=length((p-vec2(0.,-.50))/vec2(.60,.42))-1.;
  float inner=length((vec2(abs(p.x),p.y)-vec2(.34,.72))/vec2(.25,.34))-1., outer=length((vec2(abs(p.x),p.y)-vec2(.92,.20))/vec2(.25,.34))-1.;
  return max(1.-smoothstep(-.25,.2,pad),1.-smoothstep(-.4,.3,min(inner,outer)));
}
// How wet and how dirty it is here. Water dries from the thin places inwards.
vec2 treadsAt(vec2 p,float grit){
  vec2 left=vec2(0.);
  for(int i=0;i<${most};i++){
    vec4 at=treadAt[i], how=treadHow[i];
    float age=(time-at.w)/${lasts}.;
    vec2 d=p-at.xy;
    if(age<0. || age>=1. || dot(d,d)>.085)continue;
    float c=cos(at.z), s=sin(at.z), mark;
    vec2 q=vec2(c*d.x-s*d.y,-s*d.x-c*d.y);
    if(abs(how.w)>1.5)mark=pawProfile(q/vec2(.046,.054));
    else{
      q/=vec2(.109*how.w,.225);
      // The stone shows the bars of the sole, which soft soil swallows.
      float bar=abs(fract(3.6*q.y+.35*abs(q.x))-.5);
      mark=soleProfile(q,grit,0.).x*mix(.42,1.,smoothstep(.07,.17,bar));
    }
    mark*=how.z;
    // Each fades at its own pace, and breaks up as it does.
    float wet=how.x*mark*(1.-smoothstep(.10,.62,age)), soil=how.y*mark*(1.-smoothstep(.45,1.,age));
    left=max(left,vec2(smoothstep(.10,.34,wet-.22*grit*(.3+age)),smoothstep(.06,.50,1.15*soil-.34*grit)));
  }
  return left;
}
vec2 snowTrod(vec2 p){return texture2D(snowMap,p/${mapSpan}.).rg;}
// Pressed, pushed up, and how the snow slopes there.
vec4 snowTread(vec2 p){
  vec2 q=abs(p-mapCenter);
  float shown=1.-smoothstep(${mapSpan / 2 - 3}.,${mapSpan / 2 - 1}.,max(q.x,q.y));
  if(shown<=0.)return vec4(0.);
  const vec2 e=vec2(.031,0.);
  vec2 here=snowTrod(p), x=snowTrod(p+e.xy)-snowTrod(p-e.xy), z=snowTrod(p+e.yx)-snowTrod(p-e.yx);
  return vec4(here,(.055*vec2(x.g,z.g)-.040*vec2(x.r,z.r))/.062)*shown;
}
`;

// What one sole has on it, from none to all it can hold.
export interface Load { wet: number; soil: number }
export class Treads {
  readonly uniforms;
  private next = 0;
  constructor(map: SnowMap) {
    const many = (value: number) => Array.from({ length: most }, () => new T.Vector4(0, 0, 0, value));
    this.uniforms = { treadAt: { value: many(-1e6) }, treadHow: { value: many(1) }, treadUntil: { value: -1 }, snowMap: { value: map.target.texture }, mapCenter: { value: map.center } };
  }
  add(x: number, z: number, yaw: number, foot: 1 | -1 | 2, { wet, soil }: Load, weight: number, now: number) {
    const { treadAt, treadHow, treadUntil } = this.uniforms, k = this.next;
    this.next = (k + 1) % most;
    treadAt.value[k].set(x, z, yaw, now);
    treadHow.value[k].set(wet, soil, weight, foot);
    treadUntil.value = now + lasts;
  }
  clear() {
    for (const at of this.uniforms.treadAt.value) at.w = -1e6;
    this.uniforms.treadUntil.value = -1;
  }
}
