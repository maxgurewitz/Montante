import * as T from "three";
import type { Figure } from "./figures";
import type { BloodPigment } from "./enemyWounds";
import type { FigureShadows } from "./shadows";
import { daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { shadowReceiver } from "./shadowReceiver";
import { groundY } from "./world";
import { seasonShader, snowLies, turnArrival, winter } from "./season";
import { mapSpan, type SnowMap } from "./snow";
import type { ReturnSite } from "./worldSeed";
import { pondMaps, PondLayout, RippleField, waterSpan } from "./pondField";
import { PondSpray } from "./pondSpray";
import url from "./pond-foley.mp3?url";
import cues from "./pond-foley.json";
export const pondFoley={url,cues};

const level=groundY+.105;
// Ice has to carry whoever stood in the water, so it lies at the level of their soles.
const iceLevel=groundY+.004;
const up=new T.Vector3(0,1,0);
const widths:Record<string,number>={head:.138,neck:.103,spine:.232,hip:.174,arm:.081,
  forearm:.072,hand:.069,thigh:.112,shin:.085,foot:.081,jaw:.129,pastern:.072,tail:.055};

// One draw for all reflections. The live joints define tapered silhouettes
// under the water plane, including the blade's actual angle and length.
class Reflections {
  readonly target=new T.WebGLRenderTarget(1,1);
  private scene=new T.Scene();
  private mesh=new T.InstancedMesh(new T.SphereGeometry(1,8,6),new T.MeshBasicMaterial(),256);
  private start=new T.Vector3();
  private end=new T.Vector3();
  private axis=new T.Vector3();
  private pose=new T.Object3D();
  private color=new T.Color();
  private size=new T.Vector2();
  private clear=new T.Color();
  constructor(){
    this.mesh.frustumCulled=false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.position.y=2*level;
    this.mesh.scale.y=-1;
    this.scene.add(this.mesh);
  }
  private limb(w:number,tint:number){
    const axis=this.axis.subVectors(this.end,this.start);
    const length=axis.length();
    if(length<.001 || this.mesh.count>=256)return;
    this.pose.position.lerpVectors(this.start,this.end,.5);
    this.pose.quaternion.setFromUnitVectors(up,axis.multiplyScalar(1/length));
    this.pose.scale.set(w,.5*length+.66*w,w);
    this.pose.updateMatrix();
    this.mesh.setMatrixAt(this.mesh.count,this.pose.matrix);
    this.mesh.setColorAt(this.mesh.count++,this.color.setHex(tint));
  }
  private actor(fig:Figure){
    if(!fig.root.visible)return;
    fig.root.updateMatrixWorld();
    for(const {node,tip} of fig.bones){
      const part=node.name.split("-")[0], r=widths[part];
      if(!r || !node.visible)continue;
      this.start.setFromMatrixPosition(node.matrixWorld);
      this.end.fromArray(tip).applyMatrix4(node.matrixWorld);
      const w=fig.beast ? (part==="head"?2.1:1.45) : 1;
      const tint=fig.beast ? (part==="head"?0x513432:0x372a26)
        : part==="spine" ? 0x453d36 : part==="arm" ? 0x5f5852 : part==="thigh" ? 0x7d6044 : 0x241c1e;
      this.limb(w*r*fig.root.scale.x,tint);
    }
    if(!fig.beast){
      this.start.setFromMatrixPosition(fig.bladeHeel.matrixWorld);
      this.end.setFromMatrixPosition(fig.bladeTip.matrixWorld);
      this.limb(.047,0xc4d0d4);
    }
  }
  draw(renderer:T.WebGLRenderer,camera:T.Camera,hero:Figure,enemies:readonly {fig:Figure}[],layout:PondLayout,surface:number){
    this.mesh.count=0;
    this.mesh.position.y=2*surface;
    const near=(fig:Figure)=>{
      const p=fig.root.position;
      if(layout.depth(p.x,p.z)>-4.5)this.actor(fig);
    };
    near(hero);
    for(const {fig} of enemies)if(hero.root.position.distanceToSquared(fig.root.position)<25**2)near(fig);
    if(!this.mesh.count)return false;
    this.mesh.instanceMatrix.needsUpdate=true;
    this.mesh.instanceColor!.needsUpdate=true;
    const size=renderer.getDrawingBufferSize(this.size);
    this.target.setSize(Math.max(1,Math.ceil(size.x/4)),Math.max(1,Math.ceil(size.y/4)));
    const old=renderer.getRenderTarget(), alpha=renderer.getClearAlpha();
    renderer.getClearColor(this.clear);
    renderer.setClearColor(0,0);
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene,camera);
    renderer.setRenderTarget(old);
    renderer.setClearColor(this.clear,alpha);
    return true;
  }
  // Something to reflect may not come near for a while.
  rehearse(renderer:T.WebGLRenderer,camera:T.Camera){
    const {mesh}=this, old=renderer.getRenderTarget();
    mesh.setMatrixAt(0,this.pose.matrix.makeScale(0,0,0));
    mesh.setColorAt(0,this.color.setHex(0));
    mesh.count=1;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene,camera);
    renderer.setRenderTarget(old);
    mesh.count=0;
  }
  dispose(){
    this.target.dispose();
    this.mesh.dispose();this.mesh.material.dispose();this.mesh.geometry.dispose();
  }
}

const waterVertex=/* glsl */`
attribute vec2 chart;
varying vec2 shore;
varying vec3 shadowWorld;
varying vec4 screen;
void main(){
  shore=chart+vec2(uv.x,1.-uv.y)*.5;
  vec4 world=instanceMatrix*vec4(position.x,0.,-position.y,1.);
  shadowWorld=world.xyz;
  screen=projectionMatrix*viewMatrix*world;
  gl_Position=screen;
}`;

const waterFragment=/* glsl */`
#define FIGURE_MASK
${daylightShader}
${shadowReceiver}
${fairyLightShader}
${seasonShader}
uniform sampler2D atlas,eddies,bedRelief,field,reflections,snowMap;
uniform vec2 mapCenter;
uniform vec2 center;
uniform vec3 companion;
uniform vec4 vigilHalo,vigilBend;
uniform float now;
uniform bool mirror;
varying vec2 shore;
varying vec4 screen;
vec2 iceHash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.xx+q.yz)*q.zy);
}
// How far it is to the nearest crack, and a number for the floe inside it.
vec2 cracks(vec2 p){
  vec2 cell=floor(p),f=p-cell,to=vec2(0.),own=vec2(0.);
  float nearest=9.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 g=vec2(i,j),r=g+iceHash(cell+g)-f;
    float d=dot(r,r);
    if(d<nearest){nearest=d;to=r;own=cell+g;}
  }
  float edge=9.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 g=vec2(i,j),r=g+iceHash(cell+g)-f,across=r-to;
    if(dot(across,across)>.0001)edge=min(edge,dot(.5*(to+r),normalize(across)));
  }
  return vec2(edge,iceHash(own+7.).x);
}
// Black ice over the dark bottom, cracked and frosted along the bank.
vec4 iceOver(vec2 p,float depth,float edge,vec4 sediment,vec2 bedX,vec2 bedY){
  vec2 warp=texture2D(eddies,p/7.3).rg-.5, fine=texture2D(eddies,p/1.9).rg-.5;
  vec2 q=abs(p-mapCenter);
  vec4 trace=textureLod(snowMap,p/${mapSpan}.,0.)*(1.-smoothstep(${mapSpan / 2 - 3}.,${mapSpan / 2 - 1}.,max(q.x,q.y)));
  vec3 eye=normalize(cameraPosition-shadowWorld);
  vec2 wide=cracks(p*.31+.42*warp+.03*fine);
  vec2 small=cracks(p*1.9+.5*warp+.22*fine);
  float seam=wide.x/.31, hair=small.x/1.9;
  // Every floe froze with a slight tilt of its own.
  vec3 n=normalize(vec3(.05*(wide.y-.5)+.035*fine.x,1.,.05*(fract(wide.y*7.)-.5)+.035*fine.y));
  vec3 ray=reflect(-eye,n);
  float direct=projectedKeyVisibility();
  vec3 light=daylight.ambient+daylight.direct*direct*max(.05,daylight.direction.y);
  // The bottom shows through, less and less with the depth.
  vec2 relief=textureGrad(bedRelief,(p-.10*depth*eye.xz)/9.3,bedX,bedY).rg;
  vec3 below=mix(vec3(.050,.060,.052),vec3(.012,.034,.044),smoothstep(0.,.7,depth));
  below*=.62+.9*relief.r;
  // White planes hang down from the cracks into the ice.
  float veil=.16*exp(-seam*8.)+.05*exp(-hair*26.)*step(.55,small.y);
  float seen=smoothstep(-.16,.12,warp.y+.5*fine.x);
  float line=.62*(.25+.75*seen)*(1.-smoothstep(.006,.022,seam))+.30*seen*(1.-smoothstep(.002,.011,hair))*step(.55,small.y);
  // Air that rose from the bottom froze on its way up.
  vec2 cell=floor(p*7.), own=iceHash(cell+91.);
  float bubble=step(.80,own.x)*smoothstep(.52,.72,texture2D(eddies,p/5.1).b+.32*own.y)*
    (1.-smoothstep(.10,.17,length(fract(p*7.)-.3-.4*own)));
  float frost=1.-smoothstep(.0,.085,edge+.045*fine.x+.02*warp.y);
  float rime=.10*smoothstep(.1,.42,warp.x+.6*fine.y);
  // Soles and steel scuff it. A hard blow shatters it white.
  float scuff=trace.r*(.34+.5*smoothstep(.55,1.,trace.r)*(1.-smoothstep(.0,.05,hair)));
  float white=clamp(veil+line+.20*bubble+.78*frost+rime+scuff,0.,1.);
  vec3 color=mix(below,vec3(.27,.325,.375),white)*light;
  vec3 sky=mix(horizonLight(ray),daylight.zenith,smoothstep(.11,1.12,ray.y));
  float grazing=1.-max(0.,dot(n,eye)), smoothIce=1.-.75*white;
  color=mix(color,sky,(.07+.70*pow(grazing,3.6))*smoothIce);
  if(mirror){
    vec4 silhouette=texture2D(reflections,screen.xy/screen.w*.5+.5+.012*fine);
    color=mix(color,silhouette.rgb*light*.40,.55*silhouette.a*smoothIce);
  }
  // Blood does not sink in here. It lies on top in a dark, wet film.
  float red=smoothstep(.10,.55,trace.b), teal=smoothstep(.10,.55,trace.a);
  color=mix(color,vec3(.11,.004,.006)*(light+.05),.92*red);
  color=mix(color,vec3(.003,.066,.064)*(light+.05),.92*teal);
  float sun=max(dot(ray,daylight.direction),0.);
  color+=daylight.direct*direct*(.10*pow(sun,60.)+1.1*pow(sun,700.))*smoothIce;
  color+=fairyIrradiance(companion-shadowWorld,n)*(.05+.20*pow(max(0.,dot(ray,normalize(companion-shadowWorld))),40.));
  if(vigilHalo.z>0.)color+=haloIrradiance(vigilHalo,vigilBend,shadowWorld.xz-vigilHalo.xy,0.)*.06;
  return vec4(color,smoothstep(-.006,.004,edge));
}
void main(){
  vec2 p=shadowWorld.xz;
  vec2 basin=texture2D(atlas,shore).rg;
  vec4 sediment=texture2D(eddies,p/3.6);
  float edge=basin.r-.5+.023*(sediment.r-.5)+.015*sediment.b;
  if(edge<-.006)discard;
  float depth=basin.g, frozen=0.;
  vec4 ice=vec4(0.);
  vec2 bedX=dFdx(p)/9.3, bedY=dFdy(p)/9.3;
  if(snowCover>0.){
    // It freezes from the bank inwards, and the middle opens first.
    float age=seasonAge(p)-.35*(sediment.r-.5);
    frozen=winterPart(age,.5+.9*depth+vec2(0.,.35),1.1-.7*depth+vec2(0.,.35));
    if(frozen>0.)ice=iceOver(p,depth,edge,sediment,bedX,bedY);
    if(frozen>=1.){
      gl_FragColor=ice;
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
  }
  // Wind moves along the same prevailing direction as the tall grass.
  vec2 breeze=vec2(.14,-.08)*now;
  vec2 a=texture2D(atlas,(p-breeze*3.5)/5.3).ba-.5;
  vec2 b=texture2D(atlas,(p.yx+vec2(.13,-.21)*now)/2.18).ab-.5;
  float gust=.5+.5*sin(dot(p,vec2(.71,-.38))-1.81*now+.74*sin(.87*p.y+.53*now));
  vec2 wind=(a+.46*b)*(.066+.164*gust);
  vec2 uv=(p-center)/${waterSpan}.;
  float activeArea=1.-smoothstep(.41,.49,max(abs(uv.x),abs(uv.y)));
  vec4 wake=texture2D(field,uv+.5);
  vec2 ripple=(wake.rg-128./255.)*activeArea;
  vec2 slope=wind+ripple*.94;
  vec3 n=normalize(vec3(slope.x,1.,slope.y));
  vec3 eye=normalize(cameraPosition-shadowWorld);
  vec3 ray=reflect(-eye,n);
  float grazing=1.-max(0.,dot(n,eye));
  vec3 sky=mix(horizonLight(ray),daylight.zenith,smoothstep(.11,1.12,ray.y));
  float sun=max(dot(ray,daylight.direction),0.);
  float direct=projectedKeyVisibility();
  vec3 light=daylight.ambient+daylight.direct*direct*max(.03,daylight.direction.y);
  // Refract the bottom through local slopes. The silt stays visible even
  // in the centre. Reserve strong sky reflections for glancing angles.
  vec4 curl=texture2D(eddies,(p-breeze*.29)/5.6);
  vec2 floorPos=p-(.11+.24*depth)*slope;
  vec2 relief=texture2D(bedRelief,floorPos/9.3+.022*(sediment.rg-.5)).rg;
  vec2 detail=clamp((relief*255.-60.)/195.,0.,1.);
  vec2 shade=clamp(relief*4.25,0.,1.);
  float flicker=texture2D(eddies,(p+wind*.52+breeze*.23)/4.8).a;
  vec3 bed=mix(vec3(.085,.057,.031),vec3(.036,.055,.036),depth);
  bed*=.56+.46*sediment.g+.34*sediment.r;
  bed+=vec3(.08,.068,.045)*sediment.b*smoothstep(.23,.73,curl.g);
  vec3 rock=mix(vec3(.019,.017,.014),vec3(.21,.19,.152),detail.r);
  bed=mix(bed*(.47+.53*shade.r),rock,smoothstep(.025,.16,detail.r));
  vec3 leaf=mix(vec3(.006,.013,.004),vec3(.094,.127,.039),detail.g);
  bed=mix(bed*(.62+.38*shade.g),leaf,smoothstep(.018,.18,detail.g));
  vec3 color=bed*light*(.85+.34*(flicker+curl.a));
  color=mix(color,sky,.026+.037*depth+.78*pow(grazing,3.4));
  if(mirror){
    vec2 q=screen.xy/screen.w*.5+.5;
    vec2 bend=(viewMatrix*vec4(slope.x,0.,slope.y,0.)).xy;
    vec4 silhouette=texture2D(reflections,q+bend*vec2(.12,.18));
    color=mix(color,silhouette.rgb*light*.48,.79*silhouette.a);
  }
  // Warped fronts separate a dark centre from fine, curling veils.
  vec2 turbulence=curl.rg-.5;
  vec2 drift=texture2D(eddies,(p+.7*turbulence+breeze*.52)/2.76).rg-.5;
  vec2 flow=uv+.5+(.86*turbulence+.35*drift+.20*slope)/${waterSpan}.;
  float dye=(texture2D(field,flow).b-128./255.)*2.*activeArea;
  float veins=clamp(1.+1.8*drift.x+1.35*turbulence.y-.54*curl.a,.14,2.);
  float density=abs(dye)*veins;
  vec3 blood=mix(vec3(.206,.004,.007),vec3(.037,.0008,.003),smoothstep(.025,.55,density));
  if(dye<0.)blood=mix(vec3(.002,.078,.075),vec3(.0004,.006,.008),smoothstep(.025,.55,density));
  color=mix(color,blood*(light+.09),.96*(1.-exp(-8.*density)));
  float gleam=.14*pow(sun,22.)+1.65*pow(sun,294.);
  // Even outside the sun's specular cone a passing wave has a bright
  // crest and a shaded trough. Tint both with the current daylight.
  float face=dot(slope,vec2(.68,-.73));
  float chop=dot(ripple,vec2(.68,-.73));
  color*=clamp(1.+1.75*face+3.2*chop,.44,1.6);
  float glints=smoothstep(.086,.167,face)*(.22+.78*flicker);
  color+=daylight.direct*direct*(gleam+.28*glints);
  color+=fairyIrradiance(companion-shadowWorld,n)*(.046+.24*pow(max(0.,dot(ray,normalize(companion-shadowWorld))),34.));
  // Water scatters part of the halo and flashes where a ripple faces it.
  if(vigilHalo.z>0.)color+=haloIrradiance(vigilHalo,vigilBend,shadowWorld.xz-vigilHalo.xy,0.)*(.045+.5*max(0.,face));
  float line=1.-smoothstep(.0004,.006,abs(edge-.005+.004*b.x));
  float foam=wake.a*activeArea*smoothstep(-.35,.29,a.x+b.y);
  color+=light*(.18*foam+.067*line*(sediment.a+.3)+.29*max(0.,chop)+.12*length(ripple));
  float bank=smoothstep(-.006,.005,edge+.003*(b.x+b.y));
  gl_FragColor=vec4(color,bank*mix(.33,.85,smoothstep(0.,.76,depth)));
  if(frozen>0.)gl_FragColor=mix(gl_FragColor,ice,frozen);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Ponds {
  readonly layout:PondLayout;
  readonly field=new RippleField();
  private readonly mirrors=new Reflections();
  private readonly atlas=new T.DataTexture(pondMaps.shore,256,256);
  private readonly eddies=new T.DataTexture(pondMaps.currents,128,128);
  private readonly bed=new T.DataTexture(pondMaps.bed,384,384,T.RGFormat);
  private readonly spray=new PondSpray(level);
  private bladeDistance=0;
  private readonly charts=new T.InstancedBufferAttribute(new Float32Array(25*2),2);
  private readonly view=new T.Frustum();
  private readonly bounds=new T.Sphere();
  private readonly projection=new T.Matrix4();
  private readonly pose=new T.Object3D();
  readonly mesh:T.InstancedMesh<T.PlaneGeometry,T.ShaderMaterial>;
  readonly bleed=(p:T.Vector3,radius:number,deposit:number,pigment:BloodPigment="red")=>{
    if(!this.wet(p.x,p.z))return false;
    const ink=(.27+radius*10+deposit*7)*(pigment==="teal" ? -1 : 1);
    this.field.disturb(p.x,p.z,.16+radius*4,.04+radius*1.5,ink);
    return true;
  };
  // Open water, and ice.
  readonly wet=(x:number,z:number)=>this.layout.wet(x,z) && !snowLies(x,z);
  // The middle of the frozen pond that is within earshot.
  nearIce(x:number,z:number,out:T.Vector3){
    const site=this.layout.site(this.layout.column(x),this.layout.row(z));
    out.set(site.x,0,site.z);
    return snowLies(site.x,site.z) && this.layout.depth(x,z)>-6;
  }
  // Tells of every pond in sight as the change of season comes to it.
  turned?:(at:{x:number;z:number},freezes:boolean)=>void;
  private readonly told=new Set<object>();
  private listen(site:{x:number;z:number}){
    const turn=winter.turn.value;
    if(!turn.w || turn.z<.3){this.told.clear();return;}
    const age=turn.z-turnArrival(site.x,site.z);
    if(this.told.has(site) || age<.5 || age>1.6)return;
    this.told.add(site);
    this.turned?.(site,turn.w>0);
  }
  readonly frozen=(x:number,z:number)=>snowLies(x,z) && this.layout.wet(x,z);
  // The marks of the fight lie on the ice as they do in the snow.
  ice(map?:SnowMap){
    if(!map)return;
    const {uniforms}=this.mesh.material;
    uniforms.snowMap.value=map.target.texture;
    uniforms.mapCenter.value=map.center;
  }
  private heightOf(x:number,z:number){
    const {cover,turn:{value:turn}}=winter;
    if(!cover.value)return level;
    const age=turn.z-turnArrival(x,z), s=T.MathUtils.smoothstep(age,.5,2.2);
    return T.MathUtils.lerp(level,iceLevel,turn.w ? turn.w>0 ? s : 1-s : 1);
  }
  impact(p:T.Vector3,force:number,radius:number,dx=0,dz=0){
    if(!this.wet(p.x,p.z))return false;
    this.field.disturb(p.x,p.z,radius,force);
    this.spray.emit(p.x,p.z,force,radius,dx,dz);
    return true;
  }
  sweep(from:T.Vector3,to:T.Vector3){
    const distance=from.distanceTo(to);
    const count=Math.min(12,Math.ceil(distance/.21));
    for(let i=1;i<=count;i++){
      const t=i/count, height=T.MathUtils.lerp(from.y,to.y,t);
      if(height>1.5)continue;
      const x=T.MathUtils.lerp(from.x,to.x,t),z=T.MathUtils.lerp(from.z,to.z,t);
      if(!this.wet(x,z))continue;
      this.field.disturb(x,z,.24+.14*Math.max(0,height),
        Math.min(1,distance/.2)*(.36-.21*Math.max(0,height)));
      if(height<.65){
        this.bladeDistance+=distance/count;
        if(this.bladeDistance>.62){
          this.bladeDistance-=.62;
          this.spray.emit(x,z,.64-.46*Math.max(0,height),.25,to.x-from.x,to.z-from.z);
        }
      }
    }
  }
  constructor(seed:number,shadows:FigureShadows,clearing?:ReturnSite){
    this.layout=new PondLayout(seed,clearing);
    for(const tex of [this.atlas,this.eddies,this.bed]){
      tex.minFilter=tex.magFilter=T.LinearFilter;
      tex.wrapS=tex.wrapT=T.RepeatWrapping;
      tex.needsUpdate=true;
    }
    this.bed.generateMipmaps=true;
    this.bed.minFilter=T.LinearMipMapLinearFilter;
    const geometry=new T.PlaneGeometry(2,2);
    geometry.setAttribute("chart",this.charts);
    const material=new T.ShaderMaterial({
      transparent:true, depthWrite:true,
      uniforms:{...shadows.receiverUniforms,atlas:{value:this.atlas},eddies:{value:this.eddies},field:{value:this.field.texture},
        bedRelief:{value:this.bed},companion:{value:fairyLight.value.position},
        vigilHalo:{value:fairyLight.value.halo},vigilBend:{value:fairyLight.value.bend},now:{value:0},center:{value:this.field.center},
        reflections:{value:this.mirrors.target.texture},mirror:{value:false},
        snowCover:winter.cover,seasonTurn:winter.turn,snowMap:{value:null},mapCenter:{value:new T.Vector2()}},
      vertexShader:waterVertex,fragmentShader:waterFragment,
    });
    this.mesh=new T.InstancedMesh(geometry,material,25);
    this.mesh.name="Shallow ponds";
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=-4;
    this.mesh.add(this.spray.mesh);
  }

  rehearse(renderer:T.WebGLRenderer,camera:T.Camera){ this.mirrors.rehearse(renderer,camera); }
  draw(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera,hero:Figure,enemies:readonly {fig:Figure}[],time:number,dt:number,p=hero.root.position){
    const {layout,mesh,pose}=this;
    this.field.follow(p.x,p.z);
    this.field.update(dt);
    this.spray.update(dt);
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const cx=layout.column(p.x),cz=layout.row(p.z);
    mesh.count=0;
    for(let i=cx-2;i<=cx+2;i++)for(let j=cz-2;j<=cz+2;j++){
      const site=layout.site(i,j);
      this.listen(site);
      this.bounds.center.set(site.x,this.heightOf(site.x,site.z),site.z);
      this.bounds.radius=site.rx;
      if(!this.view.intersectsSphere(this.bounds))continue;
      // Chart V increases towards +Z, while plane UV increases upwards.
      pose.position.copy(this.bounds.center);
      pose.rotation.y=site.yaw;
      pose.scale.set(site.rx,1,site.rz);
      pose.updateMatrix();
      this.charts.setXY(mesh.count,.5*(site.chart%2),.5*(site.chart>>1));
      mesh.setMatrixAt(mesh.count++,pose.matrix);
    }
    mesh.visible=mesh.count>0;
    if(!mesh.visible)return;
    this.charts.needsUpdate=true;
    mesh.instanceMatrix.needsUpdate=true;
    mesh.material.uniforms.now.value=time;
    mesh.material.uniforms.mirror.value=this.mirrors.draw(renderer,camera,hero,enemies,layout,this.heightOf(p.x,p.z));
  }
  dispose(){
    this.spray.dispose();
    this.mesh.removeFromParent();this.mesh.dispose();
    this.mesh.material.dispose();this.mesh.geometry.dispose();
    this.field.texture.dispose();this.atlas.dispose();this.eddies.dispose();this.bed.dispose();this.mirrors.dispose();
  }
}
