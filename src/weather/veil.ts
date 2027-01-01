import * as T from "three";
import { cloudShader, cloudUniforms } from "../cloudLight";
import { dayNight, daylightShader } from "../dayNight";
import { fairyLight, fairyLightShader } from "../fairyLight";
import { Painter, tilePainter } from "../paint";
import { groundY } from "../world";

// Fog on the ponds, steam off warm earth and powder blown along the snow. They
// are one thin layer of air, worked out at a quarter of the picture's width.
// Nobody is lost in it: it opens around every fighter, and whoever runs through
// it drags it along and leaves curls behind.
const span = 26, cells = 104, mostWalkers = 10, mapCells = 64, mapPitch = 1, top = 1.75, deepest = 6;
const noise = tilePainter(256, /* glsl */`
float hash(vec2 p,float k){vec3 q=fract(vec3(p.xyx+k)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float value(vec2 p,float n,float k){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(mod(i,n),k),hash(mod(i+vec2(1.,0.),n),k),f.x),mix(hash(mod(i+vec2(0.,1.),n),k),hash(mod(i+1.,n),k),f.x),f.y);}
float cloud(vec2 p,float n,float k){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*value(p*n,n,k+float(i)*7.);n*=2.;a*=.5;}return s/.97;}
void main(){
  vec2 p=gl_FragCoord.xy/256.;
  // Billows are folded, so that they have round heads and sharp seams.
  float fold=0.,a=.5,n=4.;
  for(int i=0;i<4;i++){fold+=a*(1.-abs(2.*value(p*n,n,40.+float(i))-1.));a*=.5;n*=2.;}
  gl_FragColor=vec4(cloud(p,4.,1.),cloud(p,6.,90.),fold/.94,cloud(p,10.,170.));
}`);

// Which way the air moves close to the ground (xy), and how far it has been
// cleared (z). It is carried along by itself.
const airShader = /* glsl */`
uniform sampler2D was;
uniform vec2 shift, middle;
uniform float dt;
uniform vec4 walkers[${mostWalkers}];
uniform int count;
void main(){
  vec2 uv=gl_FragCoord.xy/${cells}., p=(uv-.5)*${span}.+middle;
  vec2 pace=texture2D(was,uv+shift).xy;
  vec2 from=uv+shift-pace*dt/${span}.;
  vec2 rim=smoothstep(vec2(0.),vec2(.05),from)*smoothstep(vec2(0.),vec2(.05),1.-from);
  vec4 air=texture2D(was,from)*rim.x*rim.y;
  // Curls are what it is worth looking at. They are kept alive where the
  // stream shears.
  vec2 e=vec2(1./${cells}.,0.);
  float right=texture2D(was,from+e.xy).y-texture2D(was,from-e.xy).y, up=texture2D(was,from+e.yx).x-texture2D(was,from-e.yx).x, curl=right-up;
  air.xy+=dt*1.6*curl*vec2(-air.y,air.x);
  air.xy*=exp(-.85*dt);
  air.z*=exp(-.16*dt);
  for(int i=0;i<${mostWalkers};i++){
    if(i>=count)break;
    vec4 w=walkers[i];
    vec2 d=p-w.xy;
    float pace_=length(w.zw), near=exp(-dot(d,d)/.55);
    air.z=max(air.z,.96*exp(-dot(d,d)/(1.5+.20*pace_)));
    if(pace_<.2)continue;
    vec2 ahead=w.zw/pace_;
    // He pushes it on, and it rolls in behind him from both sides.
    float beside=d.x*ahead.y-d.y*ahead.x, behind=dot(d,ahead);
    vec2 roll=vec2(-d.y,d.x)*sign(beside)*exp(-dot(d,d)/1.4);
    air.xy+=(min(1.,9.*dt)*near)*(w.zw*.75-air.xy)+min(1.,5.*dt)*pace_*.34*roll*step(behind,.4);
  }
  gl_FragColor=vec4(clamp(air.xy,-7.,7.),clamp(air.z,0.,1.),1.);
}`;

const veilShader = daylightShader + cloudShader + fairyLightShader + /* glsl */`
uniform sampler2D sceneDepth, noiseMap, airMap, pondMap;
uniform mat4 invProjection, eyeToWorld;
uniform vec2 middle, pondMiddle, carried, ribbons, hero;
uniform vec3 bow;
uniform float mist, steam, powder, bowLight;
uniform FairyLight fairies;
varying vec2 screenUV;
void main(){
  float z=texture2D(sceneDepth,screenUV).r;
  vec4 eye=invProjection*vec4(screenUV*2.-1.,z*2.-1.,1.);
  vec3 dir=mat3(eyeToWorld)*(eye.xyz/-eye.z), origin=eyeToWorld[3].xyz;
  float depth=-eye.z/eye.w, down=max(.02,-dir.y), unit=length(dir);
  float start=max(0.,(origin.y-${(top + groundY).toFixed(3)})/down), end=min(depth,(origin.y-(${groundY.toFixed(3)}))/down);
  vec3 light=vec3(0.);
  float through=1.;
  if(mist+steam+powder>0. && end>start){
    const int steps=8;
    float pace=(end-start)/float(steps), jitter=.28+.44*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
    float clock=daylight.seconds;
    vec3 heart=origin+dir*mix(start,end,.7);
    vec3 glow=daylight.ambient*1.02+daylight.zenith*.16+daylight.direct*.42*cloudSun(heart)*(1.+1.6*pow(max(0.,dot(dir/unit,daylight.direction)),4.));
    glow+=.55*fairyIrradiance(fairies.position-heart,vec3(0.,1.,0.));
    if(fairies.amber.y>-900.)glow+=.55*amberIrradiance(fairies.amber-heart,vec3(0.,1.,0.));
    for(int i=0;i<steps;i++){
      vec3 p=origin+dir*(start+(float(i)+jitter)*pace);
      float y=(p.y-(${groundY.toFixed(3)}))/${top.toFixed(2)};
      vec2 q=(p.xz-middle)/${span}., rim=1.-smoothstep(vec2(.42),vec2(.5),abs(q));
      vec3 air=texture2D(airMap,q+.5).xyz*rim.x*rim.y;
      // The pattern is dragged along by whoever has passed.
      vec2 at=p.xz-.42*air.xy;
      float thick=0.;
      if(mist>0.){
        float wet=texture2D(pondMap,(p.xz-pondMiddle)/${(mapCells * mapPitch).toFixed(1)}+.5).r;
        float broad=texture2D(noiseMap,(at-carried)/31.).r, billow=texture2D(noiseMap,(at-carried*1.35+vec2(0.,.6*p.y))/8.3).b;
        float fine=texture2D(noiseMap,(at-carried*1.9)/2.9+.07*clock*vec2(.3,-.2)).a;
        // It lies deep over water and in hollows, and thinly in between.
        float high=mix(.24,.86,wet)*(.55+.9*broad), body=1.-smoothstep(.25,1.,y/max(.05,high*(.72+.56*billow)));
        thick+=mist*body*mix(.16,1.,wet)*smoothstep(.40,.80,.46*broad+.34*billow+.20*fine+.16*wet)*1.55;
      }
      if(steam>0.){
        // Wisps rise, lean and come apart.
        float patchy=smoothstep(.44,.66,texture2D(noiseMap,at/13.+.004*clock).r);
        vec2 curl=.9*(texture2D(noiseMap,at/5.3+vec2(.02*clock,-.31*p.y)).rg-.5);
        float wisp=texture2D(noiseMap,(at+curl)/4.6+vec2(.43*p.y-.035*clock,.21*p.y)).r;
        thick+=steam*patchy*smoothstep(.38,.78,wisp)*(1.-y)*(.35+.65*smoothstep(0.,.3,y))*.55;
      }
      if(powder>0.){
        // Long ribbons run close over the snow, one behind the other.
        vec2 along=vec2(.88,-.47);
        vec2 s=vec2(dot(at,along),dot(at,vec2(-along.y,along.x)));
        s.y+=.55*sin(.42*s.x-.4*clock)+.25*sin(1.1*s.x-1.*clock);
        float ribbon=texture2D(noiseMap,vec2(s.x-ribbons.x,s.y*4.6)/25.).b, gust=texture2D(noiseMap,vec2(s.x-ribbons.y,s.y)/37.).r;
        float low=1.-smoothstep(.05,.34+.3*gust,y);
        thick+=powder*low*(smoothstep(.60,.86,ribbon+.30*(gust-.5))*3.6+.14);
      }
      thick*=1.-.90*air.z;
      float passes=exp(-thick*pace*unit*.52);
      // Its foot lies in its own shade.
      light+=through*(1.-passes)*glow*mix(.74,1.06,clamp(1.4*y,0.,1.));
      through*=passes;
    }
  }
  // However thick it is, the land stays in sight.
  float most=.68;
  light*=most; through=1.-most*(1.-through);
  if(powder>0.){
    // Blown snow shuts off the distance. Banks of it drift past, now nearer and
    // now further off, but never into the reach of a sword.
    vec3 p=origin+dir*min(depth,(origin.y-(${groundY.toFixed(3)}))/down);
    vec2 drift=p.xz-vec2(.88,-.47)*ribbons.y;
    float bank=.62*texture2D(noiseMap,drift/33.).r+.38*texture2D(noiseMap,(drift-.5*vec2(.88,-.47)*ribbons.y)/12.).b;
    float off=distance(p.xz,hero)+9.*(bank-.5);
    float white=powder*(.10+.80*smoothstep(3.5,10.5,off));
    vec3 pale=daylight.ambient*.86+daylight.zenith*.12+daylight.direct*.16;
    light=mix(light,pale,white); through*=1.-white;
  }
  if(bowLight>0.){
    // Red outside and violet inside, as broad as four moons, and only in the
    // air between here and what lies some way off.
    float away=acos(clamp(dot(dir/unit,bow),-1.,1.))*57.296, t=(away-38.)/4.4;
    vec3 band=exp(-18.*(t-vec3(.84,.54,.22))*(t-vec3(.84,.54,.22)));
    band+=vec3(.10,0.,.16)*exp(-40.*(t-.02)*(t-.02));
    float inside=.10*(1.-smoothstep(-2.5,.3,t))*smoothstep(-7.,-1.,t);
    vec3 sky=.6*bowLight*smoothstep(12.,19.,depth)*(band*vec3(.95,.80,1.)+inside);
    light+=sky*(.045+.055*daylight.direct);
  }
  gl_FragColor=vec4(light,through);
}`;

export interface Walker { x: number; z: number }
export class Veil {
  private readonly view = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly painter: Painter;
  private readonly air: Painter;
  private readonly flows: T.WebGLRenderTarget[];
  private readonly empty = new T.DataTexture(new Uint8Array(4), 1, 1);
  private readonly pondBytes = new Uint8Array(mapCells ** 2);
  private readonly ponds = new T.DataTexture(this.pondBytes, mapCells, mapCells, T.RedFormat);
  private readonly pondMiddle = new T.Vector2(NaN, NaN);
  private readonly middle = new T.Vector2();
  private readonly last = new WeakMap<Walker, { x: number; z: number }>();
  private readonly walkers = Array.from({ length: mostWalkers }, () => new T.Vector4());
  private readonly flowing: boolean;
  private settled = false;
  readonly uniforms;
  on = false;
  constructor(private readonly renderer: T.WebGLRenderer, private readonly depth: (x: number, z: number) => number, private readonly out: { veilMap: { value: T.Texture | null }; veilOn: { value: boolean } }) {
    noise.paint(renderer);
    this.ponds.minFilter = this.ponds.magFilter = T.LinearFilter;
    // Without floats there are no curls, and all else is the same.
    this.flowing = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
    if (this.flowing) this.view.texture.type = T.HalfFloatType;
    this.flows = Array.from({ length: this.flowing ? 2 : 0 }, () => new T.WebGLRenderTarget(cells, cells, { depthBuffer: false, type: T.HalfFloatType, magFilter: T.LinearFilter, minFilter: T.LinearFilter }));
    this.air = new Painter(this.flows[1] ?? this.view, airShader, { was: { value: null }, shift: { value: new T.Vector2() }, middle: { value: this.middle }, dt: { value: 0 }, walkers: { value: this.walkers }, count: { value: 0 } });
    this.empty.needsUpdate = true;
    this.uniforms = {
      ...cloudUniforms, daylight: dayNight.uniform, fairies: fairyLight, sceneDepth: { value: null as T.Texture | null }, noiseMap: { value: noise.target.texture },
      airMap: { value: this.empty as T.Texture }, pondMap: { value: this.ponds }, invProjection: { value: new T.Matrix4() }, eyeToWorld: { value: new T.Matrix4() },
      middle: { value: this.middle }, pondMiddle: { value: this.pondMiddle }, carried: { value: new T.Vector2() }, ribbons: { value: new T.Vector2() }, hero: { value: new T.Vector2() },
      mist: { value: 0 }, steam: { value: 0 }, powder: { value: 0 }, bow: { value: new T.Vector3(0, -1, 0) }, bowLight: { value: 0 },
    };
    this.painter = new Painter(this.view, veilShader, this.uniforms);
    this.painter.material.vertexShader = "varying vec2 screenUV; void main() { screenUV=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }";
  }
  // How near the water is, for every metre around here.
  private mapPonds(x: number, z: number) {
    const { pondMiddle: at, pondBytes } = this, mid = mapCells / 2;
    if (Math.abs(x - at.x) < 8 && Math.abs(z - at.y) < 8) return;
    at.set(Math.round(x), Math.round(z));
    for (let j = 0; j < mapCells; j++) for (let i = 0; i < mapCells; i++)
      pondBytes[j * mapCells + i] = 255 * (1 - T.MathUtils.smoothstep(-this.depth(at.x + (i + .5 - mid) * mapPitch, at.y + (j + .5 - mid) * mapPitch), 0, deepest));
    this.ponds.needsUpdate = true;
  }
  update(dt: number, { mist, steam, powder, bow, gale }: Record<"mist" | "steam" | "powder" | "bow" | "gale", number>, camera: T.PerspectiveCamera, at: Walker, walkers: readonly Walker[]) {
    const { uniforms: u, middle } = this, thin = (v: number) => v < .004 ? 0 : v;
    u.mist.value = thin(mist); u.steam.value = thin(steam); u.powder.value = thin(powder); u.bowLight.value = thin(bow);
    const foggy = u.mist.value + u.steam.value + u.powder.value > 0;
    this.out.veilOn.value = this.on = foggy || u.bowLight.value > 0;
    if (!this.on) { this.settled = false; return; }
    const drift = .22 + 2.4 * Math.max(0, gale);
    u.carried.value.x += dt * drift * .88; u.carried.value.y -= dt * drift * .47;
    u.ribbons.value.x += dt * (1.3 + 3.2 * Math.max(0, gale)); u.ribbons.value.y += dt * (.9 + 2.2 * Math.max(0, gale));
    // A true bow stands opposite the sun, where this camera hardly ever looks.
    // This one keeps to the upper part of the picture, and leans to that side.
    const { solar } = dayNight.uniform.value, ahead = camera.getWorldDirection(new T.Vector3()), pitch = Math.asin(ahead.y) - .22;
    const facing = Math.atan2(ahead.x, ahead.z), turn = T.MathUtils.euclideanModulo(Math.atan2(-solar.x, -solar.z) - facing + Math.PI, 2 * Math.PI) - Math.PI, side = facing + .34 * Math.sin(T.MathUtils.clamp(turn, -Math.PI / 2, Math.PI / 2));
    u.bow.value.set(Math.sin(side) * Math.cos(pitch), Math.sin(pitch), Math.cos(side) * Math.cos(pitch));
    if (!foggy) return;
    u.hero.value.set(at.x, at.z);
    if (u.mist.value) this.mapPonds(at.x, at.z);
    if (!this.flowing) return;
    const cell = span / cells, x = Math.round(at.x / cell) * cell, z = Math.round(at.z / cell) * cell, { air, flows } = this, a = air.material.uniforms;
    if (!this.settled || Math.hypot(x - middle.x, z - middle.y) > span / 2) {
      this.settled = true;
      middle.set(x, z);
      const before = this.renderer.getRenderTarget();
      for (const flow of flows) { this.renderer.setRenderTarget(flow); this.renderer.clearColor(); }
      this.renderer.setRenderTarget(before);
    }
    a.shift.value.set((x - middle.x) / span, (z - middle.y) / span);
    middle.set(x, z);
    let n = 0;
    for (const walker of walkers) {
      const was = this.last.get(walker);
      if (!was) { this.last.set(walker, { x: walker.x, z: walker.z }); continue; }
      const dx = walker.x - was.x, dz = walker.z - was.z;
      was.x = walker.x; was.z = walker.z;
      if (n === mostWalkers || Math.hypot(walker.x - x, walker.z - z) > span / 2 + 1) continue;
      const pace = dt ? Math.min(1, 9 * dt / (Math.hypot(dx, dz) || 1)) / dt : 0;
      this.walkers[n++].set(walker.x, walker.z, dx * pace, dz * pace);
    }
    a.count.value = n;
    a.dt.value = Math.min(dt, .05);
    a.was.value = flows[0].texture;
    (air as { target: T.WebGLRenderTarget }).target = flows[1];
    air.paint(this.renderer);
    flows.reverse();
    u.airMap.value = flows[0].texture;
  }
  // Draw all of it once while the game loads.
  rehearse(renderer: T.WebGLRenderer) {
    for (const flow of this.flows) { this.air.material.uniforms.was.value = this.empty; (this.air as { target: T.WebGLRenderTarget }).target = flow; this.air.paint(renderer); }
    this.uniforms.sceneDepth.value = this.empty;
    this.painter.paint(renderer);
  }
  render(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, depth: T.DepthTexture, size: T.Vector2) {
    this.out.veilMap.value = this.view.texture;
    if (!this.on) return;
    this.view.setSize(Math.ceil(size.x / 4), Math.ceil(size.y / 4));
    const { uniforms: u } = this;
    u.sceneDepth.value = depth;
    u.invProjection.value.copy(camera.projectionMatrixInverse);
    u.eyeToWorld.value.copy(camera.matrixWorld);
    this.painter.paint(renderer);
  }
}
