import * as T from "three";
import { dayNight } from "./dayNight";
import { cloudShader, cloudSpan, weather } from "./cloudLight";
import type { FigureShadows } from "./shadows";
import fieldURL from "./clouds.jpg?url";

export function atmosphereLight(solarHeight:number) {
  const daylight=T.MathUtils.smoothstep(solarHeight,-.13,.035);
  const lowSun=1-T.MathUtils.smoothstep(solarHeight,.08,.58);
  return {
    shade:.19+daylight*(.46+.08*lowSun),
    scatter:daylight*(.036+.34*lowSun),
    dust:daylight*(.30+.70*lowSun),
    warmth:lowSun,
  };
}

function screenPass(uniforms:T.ShaderMaterial["uniforms"],fragmentShader:string){
  const triangle=new T.BufferGeometry();
  triangle.setAttribute("position",new T.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  const quad=new T.Mesh(triangle,new T.ShaderMaterial({
    uniforms,depthTest:false,depthWrite:false,
    vertexShader:`varying vec2 screenUV;
      void main(){screenUV=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader,
  }));
  quad.frustumCulled=false;
  return new T.Scene().add(quad);
}

// Bake in coordinates moving with the main cloud bank. Only the finer layer
// shears relative to that frame. Store its current and next sample in RG, and
// the narrow sun-aligned openings in B. The clock interpolates between bakes.
const bakeClouds = /* glsl */ `
uniform sampler2D source;
uniform vec2 origin,along,shear;
uniform float tick;
varying vec2 screenUV;
void main(){
  vec2 wind=origin+(screenUV-.5)*${cloudSpan}.;
  vec3 bank=texture2D(source,wind/48.+vec2(.38,.57)).rgb;
  vec2 finer=wind/32.+vec2(.12,.28);
  vec2 density=.76*bank.r+.24*vec2(texture2D(source,finer-shear*tick).g,
                                 texture2D(source,finer-shear*(tick+1.)).g);
  vec2 uv=vec2(dot(wind,along),dot(wind,vec2(-along.y,along.x)));
  vec3 slits=texture2D(source,uv*vec2(.004,.139)+vec2(.42,.35)).rgb;
  float wisp=smoothstep(.38,.68,dot(slits,vec3(.34,.46,.2)));
  gl_FragColor=vec4(density,(.04+1.55*wisp*wisp*(.38+bank.g))/2.2,1.);
}`;

const wind=new T.Vector2(.92,.48), interval=.5;
export class CloudMap {
  private readonly target=new T.WebGLRenderTarget(512,512,{depthBuffer:false});
  private readonly uniforms={
    source:{value:null as T.Texture|null},origin:{value:weather.origin},
    along:{value:new T.Vector2()},tick:{value:-1},
    shear:{value:wind.clone().multiplyScalar(interval*.34/32)},
  };
  private readonly pass=screenPass(this.uniforms,bakeClouds);
  private readonly camera=new T.Camera();
  private readonly direction=new T.Vector2();

  update(renderer:T.WebGLRenderer,player:T.Vector3,seconds:number,source:T.Texture){
    const tick=Math.floor(seconds/interval);
    weather.phase=seconds/interval-tick;
    weather.drift.copy(wind).multiplyScalar(seconds);
    const x=player.x-weather.drift.x, z=player.z-weather.drift.y;
    const u=this.uniforms;
    this.direction.copy(weather.slope).normalize();
    if(u.tick.value===tick && u.along.value.equals(this.direction) &&
       Math.abs(x-weather.origin.x)<8 && Math.abs(z-weather.origin.y)<8)return;
    // Snap by whole groups of texels so the overlap survives recentering.
    weather.origin.set(Math.round(x/8)*8,Math.round(z/8)*8);
    u.source.value=source;
    u.along.value.copy(this.direction);
    u.tick.value=tick;
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.pass,this.camera);
    renderer.setRenderTarget(previous);
    weather.field=this.target.texture;
  }
}

// The second channel of the ordinary ground shadow records the highest
// occluder. A mote above a branch can still catch sunlight.
const openings = cloudShader + /* glsl */ `
uniform sampler2D figureMask;
uniform vec2 shadowOrigin,shadowSlope;
uniform float shadowSpan;
float opening(vec3 p) {
  vec2 q=(p.xz+p.y*shadowSlope-shadowOrigin)/shadowSpan;
  vec2 tree=texture2D(figureMask,q+.5).rg;
  float shade=tree.r*smoothstep(-.12,.14,tree.g*12.-p.y)
             *(1.-smoothstep(.47,.5,max(abs(q.x),abs(q.y))));
  vec2 light=cloudLight(p);
  return (1.-shade)*(1.-light.x)*light.y;
}
`;

const scatterFragment = openings + /* glsl */ `
uniform sampler2D sceneDepth;
uniform mat4 invProjection,eyeToWorld;
varying vec2 screenUV;
void main() {
  float z=texture2D(sceneDepth,screenUV).r;
  vec4 eye=invProjection*vec4(screenUV*2.-1.,z*2.-1.,1.);
  vec3 dir=mat3(eyeToWorld)*(eye.xyz/-eye.z);
  vec3 origin=eyeToWorld[3].xyz;
  float depth=-eye.z/eye.w;
  float down=max(.01,-dir.y);
  float start=max(0.,(origin.y-4.6)/down);
  float end=min(depth,origin.y/down);
  float stepZ=max(0.,end-start)/8.;
  // A thin, denser band of suspended dust at shoulder height gives the
  // individual gaps in the canopy definition against the broader glow.
  float sum=0.;
  for(int i=0;i<8;i++) {
    vec3 p=origin+dir*(start+(float(i)+.5)*stepZ);
    float haze=.4*(1.-smoothstep(1.4,4.6,p.y));
    float dust=1.45*(1.-smoothstep(.0,.95,abs(p.y-1.45)));
    sum+=opening(p)*(haze+dust);
  }
  gl_FragColor=vec4(sum*stepZ*length(dir)*.22,depth/64.,0.,1.);
}`;

function makeMotes(uniforms:T.ShaderMaterial["uniforms"]){
  const geometry=new T.BufferGeometry();
  const seeds=new Float32Array(360*3);
  let seed=853;
  for(let i=0;i<seeds.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    seeds[i]=seed/4294967296;
  }
  geometry.setAttribute("position",new T.BufferAttribute(seeds,3));
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:openings+/* glsl */`
      uniform vec2 focus;
      uniform float seconds, dustLight, pixels;
      uniform vec3 hue;
      varying vec3 glint;
      void main(){
        float phase=position.z*70.+position.x*17.;
        vec2 q=(position.xz-.5)*22.+weather.drift*.28
              +.21*vec2(sin(seconds*.67+phase),cos(seconds*.47+phase));
        q=mod(q-focus+11.,22.)-11.;
        vec3 p=vec3(focus.x+q.x,.36+position.y*3.+.23*sin(phase+seconds*.78),focus.y+q.y);
        float edge=1.-smoothstep(8.4,11.,max(abs(q.x),abs(q.y)));
        float sparkle=.62+.38*sin(seconds*(1.+position.x)+phase);
        glint=hue*opening(p)*sparkle*edge*dustLight*3.;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        gl_PointSize=clamp((.032+.033*position.z)*pixels/gl_Position.w,1.6,4.5);
      }`,
    fragmentShader:/* glsl */`
      varying vec3 glint;
      void main(){
        vec2 d=gl_PointCoord-.5;
        float falloff=max(0.,1.-dot(d,d)*4.);
        gl_FragColor=vec4(glint,falloff*falloff);
      }`,
  });
  const points=new T.Points(geometry,material);
  points.frustumCulled=false;
  points.renderOrder=20;
  return points;
}

const slider=(id:string)=>document.getElementById(id) as HTMLInputElement;

export class Atmosphere {
  private readonly clouds=new CloudMap();
  private source?:T.Texture;
  private windSeconds=0;
  private readonly volume=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  private readonly pass:T.Scene;
  private readonly camera=new T.Camera();
  private readonly uniforms;
  private readonly motes;
  private readonly enabled=slider("weather-enabled");
  private readonly coverage=slider("cloud-cover");
  private readonly speed=slider("cloud-speed");
  private readonly shafts=slider("shaft-power");
  private readonly dust=slider("dust-count");
  private readonly meter=document.getElementById("weather-fps")!;
  private frames=0;
  private elapsed=0;
  readonly composite={
    shaftMap:{value:this.volume.texture},
    shaftColor:{value:new T.Color()},
    shaftsOn:{value:false},
  };

  constructor(scene:T.Scene, shadows:FigureShadows){
    new T.TextureLoader().load(fieldURL,texture=>{
      texture.wrapS=texture.wrapT=T.RepeatWrapping;
      this.source=texture;
    },undefined,()=>{this.meter.textContent="Cloud map unavailable";});
    this.uniforms={
      ...shadows.receiverUniforms,
      sceneDepth:{value:null as T.Texture|null},invProjection:{value:new T.Matrix4()},
      eyeToWorld:{value:new T.Matrix4()},seconds:{value:0},focus:{value:new T.Vector2()},
      dustLight:{value:0},pixels:{value:1},hue:{value:new T.Color()},
    };
    this.pass=screenPass(this.uniforms,scatterFragment);
    this.motes=makeMotes(this.uniforms);
    scene.add(this.motes);
    this.reset();
  }

  reset(){
    weather.strength=0;
    this.windSeconds=0;
    this.uniforms.seconds.value=0;
    this.motes.visible=false;
    this.composite.shaftsOn.value=false;
    this.frames=this.elapsed=0;
    this.meter.textContent="";
  }

  update(renderer:T.WebGLRenderer,dt:number,elapsed:number,player:T.Vector3){
    this.frames++;
    this.elapsed+=elapsed;
    if(this.elapsed>=.7 && this.frames>2 && weather.field){
      const fps=this.frames/this.elapsed;
      this.meter.textContent=(fps<1 ? "<1" : Math.round(fps))+" fps";
      this.frames=this.elapsed=0;
    }
    const on=this.enabled.checked && !!this.source;
    const light=atmosphereLight(dayNight.uniform.value.solar.y);
    this.windSeconds+=dt*this.speed.valueAsNumber*.01;
    if(on && this.source)this.clouds.update(renderer,player,this.windSeconds,this.source);
    weather.cover=this.coverage.valueAsNumber*.01;
    weather.strength=on ? light.shade : 0;
    const u=this.uniforms;
    u.seconds.value+=dt;
    u.focus.value.set(player.x,player.z);
    u.pixels.value=renderer.domElement.height;
    u.hue.value.setRGB(1,.91-.45*light.warmth,.74-.58*light.warmth);
    u.dustLight.value=light.dust;
    const count=Math.round(this.dust.valueAsNumber*3.6);
    this.motes.geometry.setDrawRange(0,count);
    this.motes.visible=on && count>0 && light.dust>0;
    const power=this.shafts.valueAsNumber*.01*light.scatter;
    this.composite.shaftColor.value.copy(u.hue.value).multiplyScalar(power);
    this.composite.shaftsOn.value=on && power>0;
  }

  render(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera,depth:T.DepthTexture,size:T.Vector2){
    if(!this.composite.shaftsOn.value)return;
    this.volume.setSize(Math.ceil(size.x/4),Math.ceil(size.y/4));
    this.uniforms.sceneDepth.value=depth;
    this.uniforms.invProjection.value.copy(camera.projectionMatrixInverse);
    this.uniforms.eyeToWorld.value.copy(camera.matrixWorld);
    renderer.setRenderTarget(this.volume);
    renderer.render(this.pass,this.camera);
  }
}
