import * as T from "three";
import { cloudShader } from "../cloudLight";
import { daylightShader } from "../dayNight";
import type { FigureShadows } from "../shadows";
import { groundY } from "../world";

// Rain, blown snow and the splashes of both. Every drop keeps to its own place
// in a box that repeats over the land, and only the graphics card moves it.
const seeds = (many: number) => {
  const out = new Float32Array(4 * many);
  let state = 90017;
  for (let i = 0; i < out.length; i++) out[i] = (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  return new T.InstancedBufferAttribute(out, 4);
};
const quad = (many: number) => {
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.setAttribute("seed", seeds(many));
  geometry.instanceCount = 0;
  return geometry;
};
export const make = (name: string, many: number, uniforms: Record<string, T.IUniform>, vertexShader: string, fragmentShader: string, defines = {}) => {
  const mesh = new T.Mesh(quad(many), new T.ShaderMaterial({ name, defines, uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, side: T.DoubleSide }));
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 22;
  return mesh;
};
export const shared = daylightShader + cloudShader + /* glsl */`
uniform vec2 focus;
uniform vec3 travel, speed;
uniform float pixels, amount, many;
attribute vec4 seed;
// The last of them come and go faintly.
float share(){return clamp((amount*many-float(gl_InstanceID))/(.06*many+1.),0.,1.);}
`;
// Each is a thin streak along the way it goes, as long as an eye blurs it.
const streakVertex = shared + /* glsl */`
varying vec4 tint;
varying vec2 at;
const vec3 room=vec3(30.,11.,30.);
void main(){
  gl_Position=vec4(2.,2.,2.,1.);
  tint=vec4(0.); at=position.xy;
  float here=share();
  if(here<=0.)return;
  vec3 pace=vec3(1.);
  #ifdef SNOW
  pace=vec3(.72+.56*seed.w,.45+1.1*fract(seed.w*7.3),.72+.56*fract(seed.w*3.1));
  #else
  pace=vec3(.86+.28*seed.w);
  #endif
  vec3 p=seed.xyz*room+travel*pace, way=speed*pace;
  #ifdef SNOW
  // The wind tumbles it about.
  float turn=seed.w*41.+daylight.seconds*(1.1+1.7*fract(seed.w*5.7));
  vec3 swirl=vec3(.34*sin(turn),.20*cos(1.3*turn),.34*cos(.9*turn));
  p+=swirl; way+=vec3(.5*cos(turn),-.35*sin(1.3*turn),-.4*sin(.9*turn));
  #endif
  p.xz=mod(p.xz-focus+.5*room.xz,room.xz)-.5*room.xz+focus;
  p.y=mod(p.y,room.y)+(${groundY.toFixed(3)});
  vec2 q=abs(p.xz-focus)/(.5*room.xz);
  float edge=(1.-smoothstep(.8,1.,max(q.x,q.y)))*(1.-smoothstep(.85,1.,(p.y-(${groundY.toFixed(3)}))/room.y));
  vec3 eye=cameraPosition-p;
  float far=length(eye);
  // One that is right in front of the eye would be a bar across the picture.
  edge*=smoothstep(1.6,3.6,far);
  if(edge<=0.)return;
  eye/=far;
  #ifdef SNOW
  float own=.011+.013*fract(seed.w*13.7), blur=.021;
  #else
  float own=.0058+.0040*fract(seed.w*13.7), blur=.030;
  #endif
  // Never thinner than a pixel. It is fainter instead.
  float least=.62*far/(pixels*projectionMatrix[1][1]*.5), wide=max(own,least);
  vec3 side=normalize(cross(way,eye));
  vec3 world=p-way*blur*position.y+side*wide*position.x;
  #ifdef SNOW
  world-=normalize(way)*2.*own*position.y;
  #endif
  float sun=cloudSun(p), toward=max(0.,dot(-eye,daylight.direction));
  #ifdef SNOW
  vec3 light=daylight.ambient*1.30+daylight.direct*.50*sun;
  tint=vec4(min(vec3(.95),light),.80*min(1.,1.3*own/wide));
  #else
  // A drop is a lens. It gathers the sky, and throws the sun at whoever
  // stands where it looks. A few of them flash as they turn.
  float flash=step(.86,fract(seed.w*9.1+floor(daylight.seconds*9.)*.37));
  vec3 light=daylight.ambient*.62+daylight.zenith*.55+daylight.direct*sun*(.30+1.5*toward*toward*toward+1.7*flash);
  tint=vec4(light*1.25,(.46+.30*flash)*min(1.,1.6*own/wide));
  #endif
  tint.a*=edge*here;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
const streakFragment = /* glsl */`
varying vec4 tint;
varying vec2 at;
void main(){
  float across=1.-at.x*at.x;
  #ifdef SNOW
  float along=smoothstep(0.,.3,at.y)*(1.-smoothstep(.7,1.,at.y));
  #else
  // Brightest at its head.
  float along=(1.-at.y)*(1.-.4*at.y)*smoothstep(0.,.06,at.y);
  #endif
  gl_FragColor=vec4(tint.rgb,tint.a*across*along);
}`;
// Where a drop lands it throws up a crown of smaller ones.
const splashVertex = shared + /* glsl */`
varying vec3 tint;
varying vec3 at;
void main(){
  gl_Position=vec4(2.,2.,2.,1.);
  tint=vec3(0.); at=vec3(0.);
  float here=share();
  if(here<=0.)return;
  const float room=20.;
  float t=daylight.seconds*(2.6+1.2*seed.w)+seed.z*11., turn=floor(t);
  t-=turn;
  // Every splash is somewhere else than the last.
  vec2 spot=fract(seed.xy+vec2(.7549,.5698)*mod(turn,211.))*room;
  spot=mod(spot-focus+.5*room,room)-.5*room;
  float edge=1.-smoothstep(.8,1.,max(abs(spot.x),abs(spot.y))/(.5*room)), size=(.055+.065*fract(seed.w*7.7))*(.6+.4*amount);
  vec3 p=vec3(focus.x+spot.x,${(groundY + .012).toFixed(3)},focus.y+spot.y), eye=normalize(cameraPosition-p);
  vec3 side=normalize(vec3(eye.z,0.,-eye.x)), up=normalize(cross(eye,side));
  up*=sign(up.y);
  p+=side*position.x*size+up*(position.y*1.5-.35)*size+eye*.03;
  at=vec3(position.x,position.y*1.5-.35,t);
  tint=(daylight.ambient*.75+daylight.zenith*.45+daylight.direct*cloudSun(p)*.65)*edge*here;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const splashFragment = /* glsl */`
varying vec3 tint;
varying vec3 at;
void main(){
  float t=at.z, body=0.;
  // Five beads fly outward on their own arcs, over a ring that widens.
  for(int i=0;i<5;i++){
    float a=-1.+.5*float(i), reach=a*(.25+.62*t)+.05*sin(9.*float(i));
    float high=(1.15-.35*abs(a))*2.6*t*(1.-t);
    vec2 from=vec2(at.x-reach,at.y-high);
    body+=1.-smoothstep(.03,.11*(1.-.5*t),length(from));
  }
  float ring=length(vec2(at.x,at.y*2.1))-(.18+.62*t);
  body+=.50*exp(-260.*ring*ring);
  float alpha=min(1.,body)*(1.-t)*.62;
  if(alpha<.01)discard;
  gl_FragColor=vec4(tint,alpha);
}`;
// After the squall the frost in the still air glitters.
const glitterVertex = shared + /* glsl */`
varying vec4 tint;
varying vec2 at;
void main(){
  gl_Position=vec4(2.,2.,2.,1.);
  tint=vec4(0.); at=position.xy;
  float here=share();
  if(here<=0.)return;
  const vec3 room=vec3(18.,3.6,18.);
  float clock=daylight.seconds, turn=seed.w*60.;
  vec3 p=seed.xyz*room+vec3(.05,-.09-.07*seed.w,.03)*clock+.16*vec3(sin(.5*clock+turn),0.,cos(.43*clock+turn));
  p.xz=mod(p.xz-focus+.5*room.xz,room.xz)-.5*room.xz+focus;
  p.y=mod(p.y,room.y);
  vec2 q=abs(p.xz-focus)/(.5*room.xz);
  float edge=(1.-smoothstep(.75,1.,max(q.x,q.y)))*smoothstep(0.,.2,p.y)*(1.-smoothstep(.7,1.,p.y/room.y));
  p.y+=(${groundY.toFixed(3)});
  // A flat crystal turns over, and shines for the moment in which it faces us.
  float face=pow(max(0.,sin(clock*(1.3+1.9*seed.w)+turn*3.)),14.);
  float faint=.10+.90*face;
  vec3 eye=cameraPosition-p;
  float far=length(eye), size=max(.013+.022*face,1.25*far/(pixels*projectionMatrix[1][1]*.5));
  eye/=far;
  vec3 side=normalize(cross(vec3(0.,1.,0.),eye)), up=cross(eye,side);
  p+=(side*position.x+up*(2.*position.y-1.))*size*(1.+1.2*face);
  // Ice splits the light a little: most are white, and some lean to gold or blue.
  vec3 hue=mix(vec3(1.),.72+.42*cos(6.283*(seed.w*5.+vec3(0.,.33,.67))),.45);
  tint=vec4(hue*(daylight.ambient*.9+daylight.direct*(.35+4.*face)*cloudSun(p)),faint*edge*here);
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`;
const glitterFragment = /* glsl */`
varying vec4 tint;
varying vec2 at;
void main(){
  vec2 p=vec2(at.x,2.*at.y-1.);
  float r=length(p), star=exp(-5.*r*r)+.35*exp(-22.*abs(p.x*p.y))*max(0.,1.-r);
  gl_FragColor=vec4(tint.rgb,tint.a*min(1.,star)*(1.-smoothstep(.8,1.,r)));
}`;

const most = { rain: 4200, snow: 4200, splashes: 700, glitter: 900 } as const;
export class Fall {
  readonly root = new T.Group();
  private readonly common = { focus: { value: new T.Vector2() }, pixels: { value: 1 } };
  private readonly parts;
  constructor(shadows: FigureShadows) {
    const part = (name: string, many: number, vertex: string, fragment: string, defines = {}) => {
      const uniforms = { ...shadows.receiverUniforms, ...this.common, travel: { value: new T.Vector3() }, speed: { value: new T.Vector3(0, -1, 0) }, amount: { value: 0 }, many: { value: many } };
      const mesh = make(name, many, uniforms, vertex, fragment, defines);
      this.root.add(mesh);
      return { mesh, uniforms, many };
    };
    this.parts = {
      rain: part("Rain", most.rain, streakVertex, streakFragment), snow: part("Blown snow", most.snow, streakVertex, streakFragment, { SNOW: 1 }),
      splashes: part("Splashes", most.splashes, splashVertex, splashFragment), glitter: part("Glittering frost", most.glitter, glitterVertex, glitterFragment),
    };
    this.parts.glitter.mesh.material.blending = T.AdditiveBlending;
  }
  update(dt: number, { rain, snow, glitter, gale }: { rain: number; snow: number; glitter: number; gale: number }, at: { x: number; z: number }, height: number) {
    const { parts, common } = this, blow = Math.max(0, gale);
    common.focus.value.set(at.x, at.z);
    common.pixels.value = height;
    for (const [part, amount, fall, drive] of [[parts.rain, rain, 12.5, .8 + 6.2 * blow], [parts.snow, snow, 1.25, .9 + 7 * blow], [parts.splashes, rain, 0, 0], [parts.glitter, glitter, 0, 0]] as const) {
      const { mesh, uniforms, many } = part;
      mesh.visible = amount > .002;
      // No more of them are sent than are to be seen.
      mesh.geometry.instanceCount = Math.ceil(Math.min(1, amount) * many);
      uniforms.amount.value = amount;
      uniforms.speed.value.set(drive * .88, -fall, drive * -.47);
      if (mesh.visible) uniforms.travel.value.addScaledVector(uniforms.speed.value, dt); else uniforms.travel.value.set(0, 0, 0);
    }
  }
}
