import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { iceLevel } from "../ponds";
import type { Animals } from "./animals";
import { Batch } from "./batch";
import { lightShader, type Shared } from "./looks";

// The small animals on the screen: one draw call for each sort, and only while
// there is one of them to be seen.
const names = ["spot", "pose"] as const;

// `limb` says which part of the body it is, and `ink` which color it has.
function part(geometry: T.BufferGeometry, limb: number, ink: number) {
  const { count } = geometry.getAttribute("position"), flat = geometry.index ? geometry : geometry.setIndex(Array.from({ length: count }, (_, i) => i));
  flat.deleteAttribute("uv");
  if (!flat.getAttribute("normal")) flat.computeVertexNormals();
  flat.setAttribute("limb", new T.Float32BufferAttribute(Array.from({ length: count }, () => [limb, ink]).flat(), 2));
  return flat;
}
const ball = (across: number, down: number, scale: readonly [number, number, number], at: readonly [number, number, number], tilt = 0) =>
  new T.SphereGeometry(1, across, down).scale(...scale).rotateX(tilt).translate(...at);
const sheet = (corners: readonly (readonly [number, number, number])[]) => {
  const geometry = new T.BufferGeometry(), index: number[] = [];
  geometry.setAttribute("position", new T.Float32BufferAttribute(corners.flat(), 3));
  for (let i = 0; i < corners.length / 2 - 1; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
};

// All look along +Z.
function insectModel() {
  const parts = [part(ball(7, 9, [.5, .5, 1], [0, 0, 0]), 0, 0)];
  // Across the wing, along the body, and which pair.
  for (const side of [-1, 1]) for (const pair of [0, 1]) parts.push(part(sheet([[0, pair, -1], [0, pair, 1], [side, pair, -1], [side, pair, 1]]), 1 + pair, 1));
  return mergeGeometries(parts);
}
function birdModel() {
  const parts = [
    part(ball(8, 6, [.36, .36, .74], [0, .52, 0], -.16), 0, 0), part(ball(7, 5, [.26, .26, .28], [0, .84, .56]), 0, 1),
    part(new T.ConeGeometry(.075, .26, 4).rotateX(Math.PI / 2).translate(0, .81, .92), 0, 2),
    part(sheet([[-.10, .48, -.55], [.10, .48, -.55], [-.22, .44, -1.32], [.22, .44, -1.32]]), 0, 3),
  ];
  for (const side of [-1, 1]) parts.push(part(sheet([[.0, 0, .34], [0, 0, -.38], [.55, 0, .42], [.55, 0, -.44], [1.30, 0, .10], [1.18, 0, -.50]].map(([x, y, z]) => [side * x, y, z] as const)), side < 0 ? 1 : 2, 3));
  return mergeGeometries(parts);
}
function frogModel() {
  const parts = [part(ball(8, 6, [.44, .30, .62], [0, .34, -.05], -.34), 0, 0), part(ball(7, 5, [.36, .22, .36], [0, .50, .44], -.10), 0, 0)];
  for (const side of [-1, 1]) {
    parts.push(part(ball(8, 6, [.095, .10, .095], [side * .22, .67, .44]), 0, 2));
    // The hind leg folds beside the body and flies out behind it.
    parts.push(part(ball(6, 4, [.15, .15, .44], [side * .44, .19, -.30]), 1, 1), part(ball(5, 3, [.10, .06, .34], [side * .54, .05, -.02]), 2, 1));
    parts.push(part(ball(5, 4, [.085, .25, .11], [side * .29, .21, .34]), 3, 1));
  }
  return mergeGeometries(parts);
}
// Seen from above: a slim shape that bends, with its tail and two fins.
function fishModel() {
  const outline = [[1, .02], [.72, .17], [.30, .22], [-.15, .16], [-.55, .06], [-.66, .05], [-1, .21]];
  const fins = [-1, 1].map(side => part(sheet([[side * .17, 0, .42], [side * .17, 0, .20], [side * .42, 0, .12], [side * .36, 0, .04]]), 0, 1));
  return mergeGeometries([part(sheet(outline.flatMap(([z, x]) => [[-x, 0, z], [x, 0, z]] as const)), 0, 0), ...fins]);
}

const head = lightShader + /* glsl */`
#include <fog_pars_vertex>
attribute vec2 limb;
attribute vec4 spot; // where, and which way it looks
attribute vec4 pose;
varying vec3 light, skin;
varying vec4 mark;
vec3 turned(vec3 p,float yaw,float pitch,float roll){
  p.xy=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*p.xy;
  // Its nose goes down with the pitch.
  p.yz=mat2(cos(pitch),sin(pitch),-sin(pitch),cos(pitch))*p.yz;
  p.xz=mat2(cos(yaw),-sin(yaw),sin(yaw),cos(yaw))*p.xz;
  return p;
}
void finish(vec3 p,vec3 n,vec3 tone,float through){
  skin=position;
  float sun=sunAt(p), facing=dot(n,daylight.direction);
  light=tone*(daylight.ambient*(.70+.36*n.y)+daylight.direct*sun*mix(max(0.,facing),.30+.6*abs(facing),through)+lampsAt(p,n));
  vec4 mvPosition=viewMatrix*vec4(p.x,p.y-fallAway(p.xz),p.z,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}
`;
const tail = (tone: string) => /* glsl */`
#include <fog_pars_fragment>
varying vec3 light, skin; // skin: the place on the model
varying vec4 mark;
float speck(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float mottle(vec3 p){vec3 i=floor(p),f=p-i;f=f*f*(3.-2.*f);
  return mix(mix(mix(speck(i),speck(i+vec3(1.,0.,0.)),f.x),mix(speck(i+vec3(0.,1.,0.)),speck(i+vec3(1.,1.,0.)),f.x),f.y),
    mix(mix(speck(i+vec3(0.,0.,1.)),speck(i+vec3(1.,0.,1.)),f.x),mix(speck(i+vec3(0.,1.,1.)),speck(i+1.),f.x),f.y),f.z);}
void main(){
  vec3 rgb=light;
  float alpha=1.;
  ${tone}
  gl_FragColor=vec4(rgb,alpha);
  #include <fog_fragment>
}`;

// pose: kind, a random number, how much of it is here, whether it sits
const insectLook = [head + /* glsl */`
void main(){
  float own=pose.y, kind=pose.x, size=pose.z;
  bool moth=kind<.5, bee=kind>.5 && kind<1.5;
  vec3 p=position, n=normal, tone;
  mark=vec4(0.);
  float phase=time*(moth ? mix(27.,2.1,pose.w) : 95.)+40.*own;
  if(limb.x<.5){
    p*=moth ? vec3(.010,.010,.045) : bee ? vec3(.030,.028,.042) : vec3(.011,.011,.105);
    // Head, chest and tail are set off from each other.
    float along=position.z, waist=1.-.55*exp(-90.*(along-.52)*(along-.52))-.5*exp(-60.*(along-.08)*(along-.08));
    p.xy*=waist*(bee ? 1. : along>.0 ? 1.7 : mix(.75,1.,step(-.85,along)));
    if(bee)p.y+=.010*(1.-along*along)-.012*step(along,-.1)*along*along;
    if(kind>1.5)p.z-=.055;
    mark=vec4(0.,along,0.,kind+1.);
    tone=moth ? vec3(.055,.044,.036) : bee ? vec3(.52,.29,.045)
      : mix(vec3(.020,.20,.34),vec3(.06,.33,.16),step(.55,own));
    if(kind>1.5 && position.z>.72)tone=vec3(.05,.12,.06);
  }else{
    bool hind=limb.x>1.5;
    float side=sign(position.x), out_=abs(position.x), chord=position.z;
    // Flat out below, together above.
    float beat=moth ? mix(.10+1.15*(.5+.5*sin(phase)),.35+.95*(.5+.5*sin(phase)),pose.w) : .30*sin(phase+(hind ? 1.6 : 0.))+.12;
    float span=moth ? (hind ? .066 : .088) : bee ? .040 : .105, deep=moth ? (hind ? .052 : .056) : bee ? .017 : .017;
    float back=moth ? (hind ? -.040 : .028) : bee ? -.006 : (hind ? -.022 : .010);
    p=vec3(side*out_*span*cos(beat),out_*span*sin(beat)+.004,chord*deep+back+(moth ? (hind ? -.020 : .022)*out_ : 0.));
    n=vec3(-side*sin(beat),cos(beat),0.);
    vec3 wing=own<.25 ? vec3(.80,.60,.060) : own<.50 ? vec3(.78,.77,.70) : own<.75 ? vec3(.085,.215,.62) : vec3(.80,.33,.030);
    tone=moth ? wing : vec3(.55,.62,.66);
    mark=vec4(out_,chord,moth ? 1. : 2.,hind ? 1. : 0.);
  }
  float yaw=spot.w;
  p=turned(p*size,yaw,limb.x<.5 || !moth ? 0. : .0,0.);
  n=turned(n,yaw,0.,0.);
  if(n.y<0. && limb.x>.5)n=-n;
  finish(p+spot.xyz,normalize(n),tone,limb.x>.5 ? 1. : 0.);
}`, tail(/* glsl */`
  if(mark.z>.5){
    float out_=mark.x, chord=mark.y;
    if(mark.z<1.5){
      // Round wings with a dark hem and pale spots in it.
      float r=length(vec2((out_-.52)/.52,chord*(.72+.30*(1.-out_))));
      if(r>1.)discard;
      float hem=smoothstep(.70,.80,r+.05*sin(9.*chord));
      // Dark veins run out from the body, and each wing has an eye.
      float a=atan(chord+.25,out_), vein=smoothstep(.10,.03,abs(fract(a*3.1)-.5)*r);
      rgb*=(.70+.42*out_)*(1.-.55*vein*step(.2,r))*(.82+.36*mottle(skin*22.));
      float eye=length(vec2(out_-.66,.8*(chord-.18)));
      rgb*=mix(1.,.08,smoothstep(.15,.12,eye));
      rgb*=mix(1.,.12,hem*step(.25,out_));
      // Pale dots sit in the hem.
      float dots=length(vec2(fract(a*4.2)-.5,(r-.87)*5.));
      rgb=mix(rgb,vec3(1.5)*dot(light,vec3(.4)),.9*smoothstep(.30,.18,dots)*step(.3,out_));
    }else{
      // Clear wings show little but their shine.
      if(length(vec2((out_-.5)/.5,chord))>1.)discard;
      float cell=min(abs(fract(out_*7.)-.5),abs(fract(chord*2.5+out_)-.5));
      alpha=mix(.40,.20,smoothstep(.0,.16,cell))+.35*smoothstep(.10,.03,length(vec2(out_-.86,.4*(chord-.35))));
    }
  }else{
    float along=mark.y, fur=mottle(vec3(skin.xy*16.,skin.z*24.));
    rgb*=.45+1.1*fur;
    if(mark.w>1.5 && mark.w<2.5){
      // Fur on the chest, dark rings around the tail and a black head.
      rgb*=mix(1.,.10,along<.05 ? smoothstep(.40,.55,abs(fract(along*3.4)-.5)*2.) : 0.);
      if(along>.55)rgb*=.10;
      else if(along>.08)rgb=mix(rgb,rgb*vec3(1.5,1.35,1.5),fur);
    }else if(mark.w>2.5){
      rgb*=mix(1.,.22,smoothstep(.36,.46,abs(fract(along*5.)-.5))*step(along,.1));
      if(along>.62)rgb=mix(rgb,vec3(.10,.16,.05)*dot(light,vec3(3.)),.7);
    }
  }`)] as const;

// pose: pitch, how far the wings are open, the beat, a random number
const birdLook = [head + /* glsl */`
void main(){
  float own=pose.w, flock=floor(own*3.), open=pose.y, size=.125*(.92+.16*fract(own*13.));
  vec3 p=position, n=normal, tone;
  mark=vec4(0.);
  vec3 back=flock<.5 ? vec3(.120,.075,.040) : flock<1.5 ? vec3(.070,.080,.092) : vec3(.050,.135,.300);
  vec3 belly=flock<.5 ? vec3(.38,.31,.22) : flock<1.5 ? vec3(.56,.55,.51) : vec3(.50,.27,.11);
  if(limb.x>.5){
    // A wing beats from the shoulder, and its hand trails behind.
    float side=limb.x<1.5 ? -1. : 1., out_=abs(p.x), beat=sin(pose.z), hand=sin(pose.z-.9);
    float lift=.85*beat+.12, far=max(0.,out_-.55);
    vec3 q=vec3(min(out_,.55)*cos(lift)+far*cos(lift+.6*hand),min(out_,.55)*sin(lift)+far*sin(lift+.6*hand),p.z-.10*out_);
    // Folded it lies along the back.
    vec3 folded=vec3(.30+.05*out_,.10-.10*(p.z+.4)*.5,-.62*out_+.36*p.z+.12);
    q=mix(folded,q,open);
    p=vec3(side*q.x,q.y+.62,q.z);
    n=normalize(mix(vec3(side*.8,.6,0.),vec3(-side*sin(lift),cos(lift),0.),open));
    tone=mix(back,back*.55,smoothstep(.2,1.1,out_));
    mark=vec4(out_,position.z,1.,0.);
  }else{
    tone=mix(belly,back,smoothstep(-.15,.45,n.y+.25*position.z*0.));
    if(limb.y>.5 && limb.y<1.5)tone=mix(tone,back*.45,smoothstep(.0,.5,n.y));
    if(limb.y>1.5 && limb.y<2.5)tone=vec3(.21,.15,.06);
    if(limb.y>2.5){tone=back*.6;p.x*=1.+.9*open;}
  }
  p=turned((p-vec3(0.,.5,0.))*size,spot.w,pose.x,0.)+vec3(0.,.5*size,0.);
  n=turned(n,spot.w,pose.x,0.);
  if(limb.x>.5 && dot(n,cameraPosition-spot.xyz)<0.)n=-n;
  finish(p+spot.xyz,normalize(n),tone,limb.x>.5 ? .6 : 0.);
}`, tail(/* glsl */`
  // A pale bar across the wing.
  if(mark.z>.5){
    // Long quills with dark shafts, and shorter ones over them.
    float along=mark.y+.12*mark.x, quill=fract(mark.x*11.), row=step(along,-.02);
    rgb*=mix(.78+.45*abs(fract(mark.x*8.+.5*floor(along*9.))-.5),.62+.75*smoothstep(.0,.5,quill)*smoothstep(1.,.82,quill),row);
    rgb*=1.+1.4*smoothstep(.05,.0,abs(along-.02))*step(.2,mark.x);
  }else{
    // Small feathers lie over each other from the head back.
    vec2 f=vec2(atan(skin.x,skin.y-.5)*4.5,skin.z*11.);
    f.x+=.5*mod(floor(f.y),2.);
    vec2 q=fract(f)-.5;
    float scale=smoothstep(.62,.30,length(vec2(q.x,q.y-.15)));
    rgb*=(.60+.52*scale)*(.80+.40*mottle(skin*13.));
    // A dark bright eye on each side.
    float eye=length(vec2(skin.y-.88,skin.z-.70))/.055;
    if(abs(skin.x)>.12 && eye<1.)rgb=mix(vec3(.004),vec3(.9),smoothstep(.35,.15,length(vec2(skin.y-.90,skin.z-.715))/.055));
  }`)] as const;

// pose: how far it is stretched, its size, a random number, how steep it flies
const frogLook = [head + /* glsl */`
void main(){
  float own=pose.z, stretch=pose.x, size=.105*pose.y;
  vec3 p=position, n=normal;
  float breath=sin(5.*time+30.*own);
  if(limb.x<.5 && limb.y<.5)p.xy*=1.+.030*breath*(1.-stretch)*step(.2,p.z);
  if(limb.x>.5 && limb.x<1.5)p=mix(p,vec3(p.x*.62,p.y*.6+.18,p.z*1.05-.55),stretch);
  if(limb.x>1.5 && limb.x<2.5)p=mix(p,vec3(p.x*.55,p.y+.16,p.z*.9-1.30),stretch);
  if(limb.x>2.5)p=mix(p,vec3(p.x*.8,p.y*.7+.06,p.z-.20),stretch);
  vec3 skin=own<.6 ? vec3(.070,.165,.026) : own<.85 ? vec3(.125,.120,.035) : vec3(.110,.070,.034);
  vec3 tone=mix(vec3(.42,.43,.26),skin,smoothstep(-.35,.15,n.y));
  // A pale line down each side of a spotted back.
  float line=limb.x<.5 && limb.y<.5 ? smoothstep(.07,.02,abs(abs(position.x)-.20))*smoothstep(.2,.5,n.y) : 0.;
  tone=mix(tone,skin*2.3,.8*line);
  if(limb.y>.5 && limb.y<1.5)tone*=.80+.35*step(.0,sin(22.*position.z+own*9.));
  if(limb.y>1.5)tone=mix(vec3(.010,.009,.006),vec3(.42,.28,.05),step(.55,n.y));
  p=turned(p*size,spot.w,pose.w,0.);
  n=normalize(turned(n,spot.w,pose.w,0.));
  finish(p+spot.xyz,n,tone,0.);
  // It is always a little wet.
  vec3 ray=reflect(-normalize(cameraPosition-p-spot.xyz),n);
  light+=daylight.direct*.10*pow(max(0.,dot(ray,daylight.direction)),14.);
  mark=vec4(limb.y,own,0.,0.);
}`, tail(/* glsl */`
  if(mark.x<1.5){
    // Warts and dark blotches, and bars across the legs.
    float blot=mottle(skin*vec3(7.,5.,7.)+30.*mark.y), wart=mottle(skin*30.);
    float above=mark.x>.5 ? 1. : smoothstep(.18,.34,skin.y);
    rgb*=mix(1.,.26,above*smoothstep(.56,.64,blot));
    rgb*=.66+.72*wart;
    rgb+=light*.9*smoothstep(.74,.86,wart)*above;
  }else{
    // Gold eyes with a flat dark pupil and a spark of light.
    vec3 q=(skin-vec3(sign(skin.x)*.22,.67,.44))/.097;
    rgb*=.6+.8*mottle(q*7.);
    if(length(vec2((q.z-.35)*.62,(q.y-.12)*2.))<.40)rgb=vec3(.004);
    rgb+=light*4.*smoothstep(.30,.16,length(q-vec3(sign(q.x)*.62,.62,.35)));
  }`)] as const;

// pose: how much of it is here, the beat of its tail, a random number, how fast it swims
const fishLook = [head + /* glsl */`
void main(){
  float own=pose.z, size=.155*(.75+.6*own);
  vec3 p=position;
  // The bend runs down the body and is widest at the tail.
  float along=.5-.5*p.z;
  p.x+=(.05+.24*along*along)*(.55+.45*min(1.,pose.w))*sin(pose.y-3.4*along);
  p.xz=mat2(cos(spot.w),-sin(spot.w),sin(spot.w),cos(spot.w))*p.xz*size;
  p.y=0.;
  p+=spot.xyz;
  // It is drawn on the ice, moved to where it is seen through it.
  vec3 view=cameraPosition-p;
  float deep=.10+.16*own;
  p.xz-=view.xz/max(.35*length(view.xz)+.01,view.y)*deep;
  float sun=sunAt(p);
  vec3 lit=daylight.ambient+daylight.direct*sun*max(.1,daylight.direction.y);
  light=vec3(.020,.040,.048)*lit;
  skin=position;
  mark=vec4(position.x,position.z,pose.x*(limb.y>.5 ? .30 : .92-.9*deep),own);
  vec4 mvPosition=viewMatrix*vec4(p.x,p.y-fallAway(p.xz),p.z,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}`, tail(/* glsl */`
  // A paler back line, and dim ends.
  rgb*=(1.+1.5*smoothstep(.06,.0,abs(mark.x))*smoothstep(-.7,.2,mark.y))*(.6+.8*mottle(skin*vec3(26.,1.,18.)));
  alpha=mark.z*(1.-.35*smoothstep(.4,1.,abs(mark.y)));`)] as const;

// ---- Fireflies need nobody to move them: the graphics card does it all.
const lights = 56, around = 19;
function fireflies(uniforms: Shared) {
  const geometry = new T.InstancedBufferGeometry(), from = new Float32Array(4 * lights);
  geometry.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  for (let i = 0; i < lights; i++) from.set([(i * .7549) % 1, (i * .5698) % 1, (i * .3819) % 1, (i * .2360 + .11) % 1], 4 * i);
  geometry.setAttribute("from", new T.InstancedBufferAttribute(from, 4));
  geometry.instanceCount = lights;
  const own = { player: { value: new T.Vector3() }, glow: { value: 0 } };
  const mesh = new T.Mesh(geometry, new T.ShaderMaterial({ name: "Fireflies", transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { ...own, time: uniforms.time },
    vertexShader: /* glsl */`
    attribute vec4 from;
    uniform vec3 player; // where, and how frightened they are
    uniform float time, glow;
    varying vec2 at;
    varying vec3 shine;
    void main(){
      // They keep to their own places, and whoever is left behind turns up ahead.
      vec2 home=from.xy*${around}.;
      vec2 drift=vec2(sin(.31*time+40.*from.z)+.45*sin(.83*time+17.*from.w),cos(.27*time+31.*from.w)+.45*cos(.71*time+23.*from.z))*1.1;
      vec2 p=home+drift, off=mod(p-player.xy+${around / 2},${around}.)-${around / 2};
      float edge=1.-smoothstep(${(around / 2 - 2).toFixed(1)},${(around / 2).toFixed(1)},max(abs(off.x),abs(off.y)));
      float near=length(off), shy=1.4;
      off+=off/max(.05,near)*max(0.,shy-near)*.8;
      float high=.28+1.05*from.z+.16*sin(.9*time+50.*from.w)+.7*max(0.,shy-near);
      // A slow flash that swells and dies down, each in its own time.
      float beat=fract(time*(.13+.09*from.w)+from.z*7.);
      float flash=smoothstep(0.,.14,beat)*(1.-smoothstep(.20,.62,beat));
      vec3 centre=vec3(player.x+off.x,high,player.y+off.y);
      at=position.xy;
      shine=vec3(.78,1.,.22)*flash*glow*edge*(1.-player.z);
      vec4 mv=viewMatrix*vec4(centre,1.);
      mv.xy+=position.xy*.27;
      gl_Position=flash*glow*edge>.003 ? projectionMatrix*mv : vec4(2.,2.,2.,1.);
    }`,
    fragmentShader: /* glsl */`
    varying vec2 at;
    varying vec3 shine;
    void main(){
      float r=length(at);
      if(r>1.)discard;
      float halo=(1.-r)*(1.-r);
      gl_FragColor=vec4(shine*(.34*halo*halo+1.5*smoothstep(.16,.05,r))+vec3(.5,.5,.35)*smoothstep(.10,.02,r)*length(shine),1.);
    }` }));
  mesh.name = "Fireflies";
  mesh.frustumCulled = false;
  return { mesh, own };
}

export class Creatures {
  readonly root = new T.Group();
  private readonly crowds;
  private readonly glow;
  constructor(uniforms: Shared) {
    const crowd = (name: string, model: T.BufferGeometry, [vertexShader, fragmentShader]: readonly [string, string], room: number, look: Partial<T.ShaderMaterialParameters> = {}) => {
      const batch = new Batch(model, names, room), mesh = new T.Mesh(batch.geometry, new T.ShaderMaterial({ name, uniforms, vertexShader, fragmentShader, fog: true, side: T.DoubleSide, ...look }));
      mesh.name = name;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      return { batch, mesh };
    };
    this.crowds = {
      insects: crowd("Insects", insectModel(), insectLook, 24, { transparent: true, depthWrite: true }),
      birds: crowd("Birds", birdModel(), birdLook, 16),
      frogs: crowd("Frogs", frogModel(), frogLook, 8),
      // Over the ice, which hides what is below it from the depth buffer.
      fish: crowd("Fish", fishModel(), fishLook, 16, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -90 }),
    };
    this.crowds.fish.mesh.renderOrder = -3;
    this.glow = fireflies(uniforms);
    this.root.add(this.glow.mesh);
  }
  show({ insects, birds, frogs, fish }: Animals, floor: number, at: { x: number; z: number }, dusk: number, fright: number) {
    const { crowds, glow } = this;
    const list = <Animal>({ batch, mesh }: { batch: Batch; mesh: T.Mesh }, all: readonly Animal[], write: (one: Animal) => readonly number[] | undefined) => {
      let count = 0;
      for (const one of all) { const numbers = write(one); if (numbers) batch.numbers.set(numbers, 8 * count++); }
      batch.send(count);
      mesh.visible = count > 0;
    };
    list(crowds.insects, insects, o => o.here ? [o.x, floor + o.y, o.z, o.yaw, o.kind, o.own, o.here, o.seated] : undefined);
    list(crowds.birds, birds, o => o.state === "gone" || o.state === "hidden" ? undefined : [o.x, floor + o.y, o.z, o.yaw, o.pitch, o.open, o.beat % (200 * Math.PI), o.own]);
    list(crowds.frogs, frogs, o => o.state === "gone" ? undefined : [o.x, floor + o.y, o.z, o.yaw, o.stretch, o.size, o.own, o.state === "leaps" ? .9 * (2 * T.MathUtils.clamp(o.t / .46, 0, 1) - 1) : 0]);
    list(crowds.fish, fish, o => o.here ? [o.x, iceLevel, o.z, o.yaw, o.here, o.beat, o.own, Math.hypot(o.vx, o.vz)] : undefined);
    glow.mesh.visible = dusk > .01 && fright < 1;
    glow.own.player.value.set(at.x, at.z, fright);
    glow.own.glow.value = dusk;
  }
  dispose() {
    for (const { batch, mesh } of Object.values(this.crowds)) { batch.dispose(); mesh.material.dispose(); }
    this.glow.mesh.geometry.dispose(); this.glow.mesh.material.dispose();
  }
}
