import * as T from "three";
import { dayNight } from "./dayNight";
import { cloudShader, shadowProjection, weather } from "./cloudLight";
import type { FigureShadows } from "./shadows";
import fieldURL from "./atmosphere.bin?url";
import { atmosphereAt, atmosphereCycle, cloudSize, cloudSpan, fighterGrid, minuteStride } from "./atmosphereCycle";
import { winter } from "./season";
import { referenceSeed } from "./worldSeed";

async function loadCloudMaps(){
  const response=await fetch(fieldURL);
  if(!response.ok || !response.body)throw new Error("Cloud lighting unavailable");
  const stream=response.body.pipeThrough(new DecompressionStream("gzip"));
  return unpackLighting(await new Response(stream).arrayBuffer());
}

export function unpackLighting(data:ArrayBuffer){
  const cloudBytes=cloudSize*cloudSize*2*atmosphereCycle.length;
  const [x,y,z]=fighterGrid, fighterBytes=x*y*z*4;
  if(data.byteLength!==cloudBytes+fighterBytes+1440*minuteStride*4)
    throw new Error("Invalid atmosphere lighting bake");
  const field=new T.Data3DTexture(new Uint8Array(data,0,cloudBytes),cloudSize,cloudSize,atmosphereCycle.length);
  field.format=T.RGFormat;
  field.wrapS=field.wrapT=field.wrapR=T.RepeatWrapping;
  const fighter=new T.Data3DTexture(new Uint8Array(data,cloudBytes,fighterBytes),x,y,z);
  for(const map of [field,fighter]){
    map.minFilter=map.magFilter=T.LinearFilter;
    map.needsUpdate=true;
  }
  return {field,fighter,minutes:new Float32Array(data,cloudBytes+fighterBytes)};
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
  return (1.-shade)*2.2*cloudLight(p).g;
}
`;

const scatterFragment = openings + /* glsl */ `
uniform sampler2D sceneDepth;
uniform mat4 invProjection,eyeToWorld;
uniform float farthest;
varying vec2 screenUV;
void main() {
  float z=texture2D(sceneDepth,screenUV).r;
  vec4 eye=invProjection*vec4(screenUV*2.-1.,z*2.-1.,1.);
  vec3 dir=mat3(eyeToWorld)*(eye.xyz/-eye.z);
  vec3 origin=eyeToWorld[3].xyz;
  float depth=-eye.z/eye.w;
  float down=max(.01,-dir.y);
  float start=max(0.,(origin.y-4.6)/down);
  float end=min(min(depth,origin.y/down),start+farthest);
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
      uniform float seconds, dustLight, pixels, moteCount;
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
        glint=hue*opening(p)*sparkle*edge*dustLight*3.*clamp(moteCount-float(gl_VertexID),0.,1.);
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

export class Atmosphere {
  readonly ready:Promise<void>;
  private readonly volume=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  private readonly pass:T.Scene;
  private readonly camera=new T.Camera();
  private readonly uniforms;
  private readonly motes;
  // How much of a ray is looked through, which only matters near the horizon.
  set farthest(reach:number){this.uniforms.farthest.value=reach;}
  private lastHour=-1;
  private lastMood=0;
  // Fog and blown snow, which lie over the picture and under the shafts.
  veil?:{rehearse(renderer:T.WebGLRenderer):void;render(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera,depth:T.DepthTexture,size:T.Vector2):void};
  private light=atmosphereAt(dayNight.hour);
  private minutes?:Float32Array;
  readonly composite={
    shaftMap:{value:this.volume.texture},
    shaftColor:{value:new T.Color()},
    shaftsOn:{value:false},
    veilMap:{value:null as T.Texture|null},
    veilOn:{value:false},
  };

  constructor(scene:T.Scene, shadows:FigureShadows){
    this.ready=loadCloudMaps().then(({field,fighter,minutes})=>{
      weather.field=field;
      weather.fighter=fighter;
      this.minutes=minutes;
      this.lastHour=-1;
    }).catch(error=>{
      // The underlying day/night lighting remains usable if the asset fails.
      console.warn("Falling back to clear skies",error);
    });
    this.uniforms={
      ...shadows.receiverUniforms,
      sceneDepth:{value:null as T.Texture|null},invProjection:{value:new T.Matrix4()},
      eyeToWorld:{value:new T.Matrix4()},farthest:{value:1e4},seconds:{value:0},focus:{value:new T.Vector2()},
      dustLight:{value:0},moteCount:{value:0},pixels:{value:1},hue:{value:new T.Color()},
    };
    this.pass=screenPass(this.uniforms,scatterFragment);
    this.motes=makeMotes(this.uniforms);
    scene.add(this.motes);
    this.reset();
  }

  reset(seed=referenceSeed){
    weather.enabled=false;
    shadowProjection.value=dayNight.shadowSlope;
    // Shift the seamless bank without changing its bake or the time presets.
    const phase=Math.imul(seed ^ referenceSeed,0x9e3779b1);
    weather.drift.set(phase & 65535,phase >>> 16).multiplyScalar(cloudSpan/65536);
    this.uniforms.seconds.value=0;
    this.motes.visible=false;
    this.composite.shaftsOn.value=false;
    this.lastHour=-1;
  }

  update(dt:number,player:T.Vector3,height:number){
    const u=this.uniforms;
    if(this.lastHour!==dayNight.hour || this.lastMood!==dayNight.mood.stamp){
      this.lastHour=dayNight.hour;
      this.lastMood=dayNight.mood.stamp;
      const light=this.light=atmosphereAt(dayNight.hour);
      if(this.minutes){
        const offset=(Math.round(dayNight.hour*60)%1440)*minuteStride;
        weather.slope.fromArray(this.minutes,offset);
        weather.shadow.fromArray(this.minutes,offset+2);
        weather.diffusion=this.minutes[offset+5];
        weather.direct.fromArray(this.minutes,offset+6);
        weather.ambient.fromArray(this.minutes,offset+9);
        weather.direct.multiply(dayNight.left.direct);
        weather.ambient.multiply(dayNight.left.ambient);
      }
      weather.layer=light.layer;
      u.hue.value.setRGB(1,light.green,light.blue);
      u.dustLight.value=light.dustLight;
      u.moteCount.value=light.count;
      this.motes.geometry.setDrawRange(0,Math.ceil(light.count));
    }
    // Integrate drift so a change of hour never jumps the cloud bank.
    weather.drift.x+=dt*this.light.wind*.92;
    weather.drift.y+=dt*this.light.wind*.48;
    weather.enabled=!!this.minutes;
    shadowProjection.value=weather.enabled ? weather.slope : dayNight.shadowSlope;
    u.seconds.value+=dt;
    u.focus.value.set(player.x,player.z);
    u.pixels.value=height;
    // Snow lays the dust, so that no beam of light shows in it.
    const {cover,turn:{value:turn}}=winter, settling=T.MathUtils.smoothstep(turn.z,.5,4);
    const dusty=!cover.value ? 1 : turn.w>0 ? 1-settling : turn.w<0 ? settling : 0;
    this.composite.shaftColor.value.copy(u.hue.value).multiplyScalar(this.light.power*dusty*(1-dayNight.mood.gloom));
    this.motes.visible=!winter.cover.value && weather.enabled && this.light.count>0 && this.light.dustLight>0;
    this.composite.shaftsOn.value=weather.enabled && this.light.power*dusty>0;
  }

  // The shafts are out at noon and at night. Draw them once anyway.
  rehearse(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera,depth:T.DepthTexture){
    const {shaftsOn}=this.composite, on=shaftsOn.value, previous=renderer.getRenderTarget();
    shaftsOn.value=true;
    this.veil?.rehearse(renderer);
    try{ this.render(renderer,camera,depth,new T.Vector2(1,1)); }
    finally{ shaftsOn.value=on; renderer.setRenderTarget(previous); }
  }

  render(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera,depth:T.DepthTexture,size:T.Vector2){
    this.veil?.render(renderer,camera,depth,size);
    if(!this.composite.shaftsOn.value)return;
    this.volume.setSize(Math.ceil(size.x/4),Math.ceil(size.y/4));
    this.uniforms.sceneDepth.value=depth;
    this.uniforms.invProjection.value.copy(camera.projectionMatrixInverse);
    this.uniforms.eyeToWorld.value.copy(camera.matrixWorld);
    renderer.setRenderTarget(this.volume);
    renderer.render(this.pass,this.camera);
  }
}
