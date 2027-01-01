import * as T from "three";
import type { Figure } from "./figures";
import type { BloodPigment } from "./enemyWounds";
import type { HoundModel } from "./houndModel";
import type { FigureShadows } from "./shadows";
import { browShader } from "./brow";
import { daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { shadowReceiver } from "./shadowReceiver";
import { groundY } from "./world";
import { reveal } from "./rehearsal";
import { tilePainter } from "./paint";
import { seasonShader, snowLies, turnAge, winter, yearShader, yearUniforms } from "./season";
import { mapSpan, type SnowMap } from "./snow";
import type { ReturnSite } from "./worldSeed";
import { pondMaps, PondLayout, RippleField, waterSpan } from "./pondField";
import { PondSpray } from "./pondSpray";
import url from "./pond-foley.mp3?url";
import cues from "./pond-foley.json";
export const pondFoley={url,cues};

export const level=groundY+.105;
// Ice has to carry whoever stood in the water, so it lies at the level of their soles.
export const iceLevel=groundY+.004;
const up=new T.Vector3(0,1,0);
const widths:Record<string,number>={head:.138,neck:.103,spine:.232,hip:.174,arm:.081,
  forearm:.072,hand:.069,thigh:.112,shin:.085,foot:.081,jaw:.129,pastern:.072,tail:.055};

// One draw for all reflections. The live joints define tapered silhouettes
// under the water plane, including the blade's actual angle and length.
class Reflections {
  readonly target=new T.WebGLRenderTarget(1,1);
  // What stands in the water. It turns itself upside down.
  readonly also=new T.Group();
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
    this.scene.add(this.mesh,this.also);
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
  private hound({root,outline,tint}:HoundModel){
    root.updateMatrixWorld();
    for(const {from,to,wide} of outline){
      this.start.setFromMatrixPosition(from.matrixWorld);
      this.end.setFromMatrixPosition(to.matrixWorld);
      this.limb(wide,tint);
    }
  }
  draw(renderer:T.WebGLRenderer,camera:T.Camera,hero:Figure,enemies:readonly {fig:Figure}[],hounds:readonly HoundModel[],layout:PondLayout,surface:number){
    this.mesh.count=0;
    this.mesh.position.y=2*surface;
    const near=(fig:Figure)=>{
      const p=fig.root.position;
      if(layout.depth(p.x,p.z)>-4.5)this.actor(fig);
    };
    near(hero);
    for(const {fig} of enemies)if(hero.root.position.distanceToSquared(fig.root.position)<25**2)near(fig);
    for(const hound of hounds)if(layout.depth(hound.root.position.x,hound.root.position.z)>-2.5)this.hound(hound);
    const {count}=this.mesh;
    if(!count && !this.also.children.some(({visible})=>visible))return false;
    this.mesh.instanceMatrix.needsUpdate=true;
    if(count)this.mesh.instanceColor!.needsUpdate=true;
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
    const hide=reveal(this.also);
    try{renderer.render(this.scene,camera);}finally{hide();}
    renderer.setRenderTarget(old);
    mesh.count=0;
  }
  dispose(){
    this.target.dispose();
    this.mesh.dispose();this.mesh.material.dispose();this.mesh.geometry.dispose();
  }
}

const waterVertex=daylightShader+browShader+/* glsl */`
attribute vec2 chart;
varying vec2 shore;
varying vec3 shadowWorld;
varying vec4 screen;
void main(){
  shore=chart+vec2(uv.x,1.-uv.y)*.5;
  vec4 world=instanceMatrix*vec4(position.x,0.,-position.y,1.);
  // A little higher on the slope, where the soil under it is cut more coarsely.
  float lower=fallAway(world.xz);
  world.y-=lower-min(.05,lower);
  shadowWorld=world.xyz;
  screen=projectionMatrix*viewMatrix*world;
  gl_Position=screen;
}`;

// The seams of the ice repeat after this many metres. How far a spot is from
// the nearest one, and a number for its plate: large plates, then small ones.
const crackSpan=19.2;
const crackShader=/* glsl */`
vec2 iceHash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.xx+q.yz)*q.zy);
}
vec2 cracks(vec2 p,float n){
  vec2 cell=floor(p),f=p-cell,to=vec2(0.),own=vec2(0.);
  float nearest=9.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 g=vec2(i,j),r=g+iceHash(mod(cell+g,n))-f;
    float d=dot(r,r);
    if(d<nearest){nearest=d;to=r;own=mod(cell+g,n);}
  }
  float edge=9.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 g=vec2(i,j),r=g+iceHash(mod(cell+g,n))-f,across=r-to;
    if(dot(across,across)>.0001)edge=min(edge,dot(.5*(to+r),normalize(across)));
  }
  return vec2(sqrt(clamp(edge,0.,1.)),iceHash(own+7.).x);
}
void main(){
  vec2 uv=gl_FragCoord.xy/1024.;
  gl_FragColor=vec4(cracks(uv*6.,6.),cracks(uv*36.,36.));
}`;
const waterFragment=/* glsl */`
#define FIGURE_MASK
${daylightShader}
${shadowReceiver}
${fairyLightShader}
${seasonShader}
${yearShader}
uniform sampler2D atlas,eddies,bedRelief,field,reflections,snowMap,iceCracks;
uniform vec2 mapCenter;
uniform vec2 center;
uniform FairyLight fairies;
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
// Ice lies on the water as a clear sheet, and all that is in the water shows
// through it. How far each spot has come, from open to closed (x) and from a
// bare skin to thick and cracked (y), and how fresh its crystals are (z).
vec3 iceGrowth(vec2 p,float depth,vec4 sediment,vec2 wide,vec2 small){
  if(seasonTurn.w==0.)return vec3(1.,1.,0.);
  float age=seasonAge(p), seam=wide.x/.31, hair=small.x/1.9;
  if(seasonTurn.w>0.){
    // Needles shoot out from the bank, and from the middle of every plate, each
    // plate along a grain of its own. The plates meet last where the seams stay.
    float turn=6.283*wide.y, c=cos(turn), s=sin(turn);
    vec2 grain=vec2(c*p.x+s*p.y,c*p.y-s*p.x), cross60=vec2(.5*grain.x+.866*grain.y,.5*grain.y-.866*grain.x);
    float needle=max(texture2D(eddies,grain*vec2(.055,.85)).r,texture2D(eddies,cross60*vec2(.07,1.05)+.37).g);
    float feather=texture2D(eddies,grain*vec2(.5,2.6)).r;
    float comes=.62+1.05*min(depth,1.)-.42*min(1.,seam*.9)-1.5*(needle-.62)-.30*(feather-.5);
    comes=clamp(comes,.25,1.75);
    float since=age-comes;
    return vec3(smoothstep(0.,.10,since),smoothstep(.25,1.5,since),smoothstep(0.,.05,since)*exp(-2.6*max(0.,since))*(.35+.65*smoothstep(.45,.62,feather)));
  }
  // It goes grey and wet, opens along the seams and breaks into floes, which
  // shrink until the last of them is gone. The middle opens first.
  float goes=.55+.45*min(1.,seam/.8)+1.0*min(1.,hair/.19)-.30*min(depth,1.)+.5*(sediment.r-.5);
  return vec3(1.-smoothstep(goes,goes+.07,age),1.-smoothstep(.0,.9,age),.62*smoothstep(.1,.8,age)+.38*smoothstep(goes-.22,goes,age));
}
vec4 iceOver(vec4 under,vec2 p,float edge,vec2 wide,vec2 small,vec3 grown,vec3 light){
  vec2 warp=texture2D(eddies,p/7.3).rg-.5, fine=texture2D(eddies,p/1.9).rg-.5;
  vec2 q=abs(p-mapCenter);
  vec4 trace=textureLod(snowMap,p/${mapSpan}.,0.)*(1.-smoothstep(${mapSpan / 2 - 3}.,${mapSpan / 2 - 1}.,max(q.x,q.y)));
  float seam=wide.x/.31, hair=small.x/1.9, thick=grown.y;
  // White planes hang down from the cracks into the ice.
  float veil=.10*exp(-seam*9.)+.03*exp(-hair*28.)*step(.55,small.y);
  float seen=smoothstep(-.16,.12,warp.y+.5*fine.x);
  float line=.55*(.2+.8*seen)*(1.-smoothstep(.005,.020,seam))+.24*seen*(1.-smoothstep(.003,.017,hair))*step(.55,small.y);
  // Air that rose from the bottom froze on its way up.
  vec2 cell=floor(p*7.), own=iceHash(cell+91.);
  float bubble=step(.80,own.x)*smoothstep(.52,.72,texture2D(eddies,p/5.1).b+.32*own.y)*
    (1.-smoothstep(.10,.17,length(fract(p*7.)-.3-.4*own)));
  float frost=1.-smoothstep(.0,.060,edge+.045*fine.x+.02*warp.y);
  float rime=.05*smoothstep(.1,.42,warp.x+.6*fine.y);
  // Soles and steel scuff it. A hard blow shatters it white.
  float scuff=trace.r*(.30+.5*smoothstep(.55,1.,trace.r)*(1.-smoothstep(.0,.05,hair)));
  float white=clamp(thick*(veil+line+.18*bubble+.70*frost+rime+scuff)+.42*grown.z,0.,1.);
  // The sheet itself takes a little of the light, and gives back a cold tint.
  vec3 color=mix(under.rgb*mix(vec3(1.),vec3(.66,.90,1.02),thick),vec3(.10,.17,.19)*light,.05+.09*thick);
  color=mix(color,vec3(.27,.325,.375)*light,white);
  // Blood does not sink in here. It lies on top in a dark, wet film.
  float red=smoothstep(.10,.55,trace.b), teal=smoothstep(.10,.55,trace.a);
  color=mix(color,vec3(.11,.004,.006)*(light+.05),.92*red);
  color=mix(color,vec3(.003,.066,.064)*(light+.05),.92*teal);
  float solid=max(white,.92*max(red,teal));
  return vec4(color,smoothstep(-.006,.004,edge)*mix(under.a,1.,solid));
}
void main(){
  vec2 p=shadowWorld.xz;
  yearAt(p,0.);
  vec2 basin=texture2D(atlas,shore).rg;
  vec4 sediment=texture2D(eddies,p/3.6);
  float edge=basin.r-.5+.023*(sediment.r-.5)+.015*sediment.b+.016*yearLook.x;
  if(edge<-.006)discard;
  float depth=basin.g;
  vec3 grown=vec3(0.);
  vec2 wide=vec2(0.), small=vec2(0.), tilt=vec2(0.);
  float open=1.;
  if(snowCover>0.){
    vec2 warp=texture2D(eddies,p/7.3).rg-.5, fine=texture2D(eddies,p/1.9).rg-.5;
    wide=texture2D(iceCracks,(p+1.35*warp+.10*fine)/${crackSpan}).rg;
    small=texture2D(iceCracks,(p+.27*warp+.12*fine)/${crackSpan}).ba;
    wide.x*=wide.x; small.x*=small.x;
    grown=iceGrowth(p,depth,sediment,wide,small);
    // Every plate froze with a slight tilt of its own.
    tilt=.05*(vec2(wide.y,fract(wide.y*7.))-.5)+.03*fine;
    // The water falls still before it freezes, and wakes as the ice breaks up.
    open=1.-max(grown.x,.8*winterPart(seasonAge(p),vec2(0.,.7),vec2(1.,2.4)));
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
  if(daylight.rain>0.)ripple+=.20*rainRings(p);
  ripple*=open;
  vec2 slope=(wind*open+ripple*.94)+tilt*grown.x;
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
  // Under ice the water still moves a little, and the bottom wavers.
  vec2 floorPos=p-(.11+.24*depth)*(slope+.34*grown.x*(curl.rg-.5));
  vec2 relief=texture2D(bedRelief,floorPos/9.3+.022*(sediment.rg-.5)).rg;
  vec2 detail=clamp((relief*255.-60.)/195.,0.,1.);
  vec2 shade=clamp(relief*4.25,0.,1.);
  float flicker=texture2D(eddies,(p+wind*.52*open+breeze*.23)/4.8).a;
  vec3 bed=mix(vec3(.085,.057,.031),vec3(.036,.055,.036),depth);
  bed*=.56+.46*sediment.g+.34*sediment.r;
  bed+=vec3(.08,.068,.045)*sediment.b*smoothstep(.23,.73,curl.g);
  vec3 rock=mix(vec3(.019,.017,.014),vec3(.21,.19,.152),detail.r);
  bed=mix(bed*(.47+.53*shade.r),rock,smoothstep(.025,.16,detail.r));
  vec3 leaf=mix(vec3(.006,.013,.004),vec3(.094,.127,.039),detail.g);
  bed=mix(bed*(.62+.38*shade.g),leaf,smoothstep(.018,.18,detail.g));
  bed*=1.+.35*yearLook.x;
  vec3 color=bed*light*(.85+.34*(flicker+curl.a));
  // Still, warm water turns green, more where it is deep.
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
  color*=clamp(1.+(1.75*face+3.2*chop)*(1.-grown.x),.44,1.6);
  float glints=smoothstep(.086,.167,face)*(.22+.78*flicker)*open;
  color+=daylight.direct*direct*(gleam+.28*glints);
  color+=fairyIrradiance(fairies.position-shadowWorld,n)*(.046+.24*pow(max(0.,dot(ray,normalize(fairies.position-shadowWorld))),34.));
  // Water scatters part of the halo and flashes where a ripple faces it.
  if(fairies.halo.z>0.)color+=haloIrradiance(fairies.halo,fairies.bend,shadowWorld.xz-fairies.halo.xy,0.)*(.045+.5*max(0.,face));
  if(fairies.beacon.z>0.)color+=beaconIrradiance(fairies.beacon,fairies.course,shadowWorld.xz-fairies.beacon.xy,0.)*(.085+.5*max(0.,face));
  float line=1.-smoothstep(.0004,.006,abs(edge-.005+.004*b.x));
  float foam=open*wake.a*activeArea*smoothstep(-.35,.29,a.x+b.y);
  color+=light*(.18*foam+.067*open*line*(sediment.a+.3)+.29*max(0.,chop)+.12*length(ripple));
  float bank=smoothstep(-.006,.005,edge+.003*(b.x+b.y));
  gl_FragColor=vec4(color,bank*mix(.33,.85,smoothstep(0.,.76,depth)));
  if(grown.x>0.)gl_FragColor=mix(gl_FragColor,iceOver(gl_FragColor,p,edge,wide,small,grown,light),grown.x);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// The same for the ponds of every land.
const cracks=tilePainter(1024,crackShader);
let cracked=false;

export class Ponds {
  readonly layout:PondLayout;
  readonly field=new RippleField();
  readonly mirrors=new Reflections();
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
    const age=turnAge(site.x,site.z);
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
  heightOf(x:number,z:number){
    const {cover,turn:{value:turn}}=winter;
    if(!cover.value)return level;
    const age=turnAge(x,z), s=T.MathUtils.smoothstep(age,.5,2.2);
    return T.MathUtils.lerp(level,iceLevel,turn.w ? turn.w>0 ? s : 1-s : 1);
  }
  impact(p:T.Vector3,force:number,radius:number,dx=0,dz=0){
    if(!this.wet(p.x,p.z))return false;
    this.field.disturb(p.x,p.z,radius,force);
    this.spray.emit(p.x,p.z,force,radius,dx,dz);
    return true;
  }
  // Drops shaken off, over dry ground as well.
  fling(p:T.Vector3,force:number,dx:number,dz:number){this.spray.emit(p.x,p.z,force,-.5,dx,dz);}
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
    const geometry=new T.PlaneGeometry(2,2,12,12);
    geometry.setAttribute("chart",this.charts);
    const material=new T.ShaderMaterial({
      transparent:true, depthWrite:true, polygonOffsetUnits:-64,
      uniforms:{...shadows.receiverUniforms,atlas:{value:this.atlas},eddies:{value:this.eddies},field:{value:this.field.texture},
        bedRelief:{value:this.bed},fairies:fairyLight,now:{value:0},center:{value:this.field.center},
        reflections:{value:this.mirrors.target.texture},mirror:{value:false},
        ...yearUniforms,snowCover:winter.cover,seasonTurn:winter.turn,snowMap:{value:null},iceCracks:{value:cracks.target.texture},mapCenter:{value:new T.Vector2()}},
      vertexShader:waterVertex,fragmentShader:waterFragment,
    });
    this.mesh=new T.InstancedMesh(geometry,material,25);
    this.mesh.name="Shallow ponds";
    this.mesh.frustumCulled=false;
    this.mesh.renderOrder=-4;
    this.mesh.add(this.spray.mesh);
  }

  rehearse(renderer:T.WebGLRenderer,camera:T.Camera){
    this.mirrors.rehearse(renderer,camera);
    if(!cracked){cracks.paint(renderer);cracked=true;}
  }
  draw(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera,hero:Figure,enemies:readonly {fig:Figure}[],hounds:readonly HoundModel[],time:number,dt:number,p=hero.root.position){
    const {layout,mesh,pose}=this;
    if(winter.cover.value && !cracked){cracks.paint(renderer);cracked=true;}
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
    // Ice lies so close to the ground that depth alone cannot tell them apart.
    mesh.material.polygonOffset=winter.cover.value>0;
    this.charts.needsUpdate=true;
    mesh.instanceMatrix.needsUpdate=true;
    mesh.material.uniforms.now.value=time;
    mesh.material.uniforms.mirror.value=this.mirrors.draw(renderer,camera,hero,enemies,hounds,layout,this.heightOf(p.x,p.z));
  }
  dispose(){
    this.spray.dispose();
    this.mesh.removeFromParent();this.mesh.dispose();
    this.mesh.material.dispose();this.mesh.geometry.dispose();
    this.field.texture.dispose();this.atlas.dispose();this.eddies.dispose();this.bed.dispose();this.mirrors.dispose();
  }
}
