import { giveShader, grassFallShader, tallGive } from "./grassFall";
import * as T from "three";
import { daylightShader } from "./dayNight";
import { cloudShader } from "./cloudLight";
import { canvasPressShader } from "./rewardCanvas";
import { seasonShader, winter, yearShader, yearUniforms } from "./season";
import { bakedBytes, canopySize, horizonShader } from "./lightingBake";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { stalkHeight } from "./soil";
import type { FigureShadows } from "./shadows";

// A single cutout shared by all panicles. Pale fibres run out from a denser,
// slightly crooked shaft. Mipmaps merge them into silk at gameplay distance.
function silk() {
  const canvas=document.createElement("canvas");
  canvas.width=128; canvas.height=384;
  const ctx=canvas.getContext("2d")!;
  ctx.lineCap="round";
  let seed=8179;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const center=(t:number)=>64+11*Math.sin(t*3.1);
  function strand(t:number,side:number,w:number,h:number,width:number,gray:number) {
    const x=center(t),y=375-t*349;
    ctx.strokeStyle=`rgb(${gray},${gray},${gray})`;
    ctx.lineWidth=width;
    ctx.beginPath();ctx.moveTo(x,y);
    ctx.quadraticCurveTo(x+side*w*.88,y-h*.4,x+side*w,y-h);
    ctx.stroke();
  }
  for(let i=0;i<255;i++){
    const t=random(), s=random()<.5 ? -1 : 1;
    const w=(.12+.88*random())*(.25+Math.sin(t*3.14)*.81)*(s===1?45:56);
    strand(t,s,w,(.28+.72*random())*(1.-t*.85)*136,.95+random()*2.3,76+Math.floor(random()*179));
  }
  for(let i=0;i<44;i++)strand(i/44,1,center((i+1)/44)-center(i/44),10,5-i*.09,135);
  const tex=new T.CanvasTexture(canvas);
  tex.colorSpace=T.NoColorSpace;
  return tex;
}

// A gust passes across every kind of grass at once. X is where its wave
// stands at this root, Y how hard it blows there.
export const gustShader=/*glsl*/`
vec2 gustAt(vec2 root,float time){
  float wave=dot(root,vec2(.71,-.38))-time*1.81+.74*sin(.87*root.y+.53*time);
  return vec2(wave,smoothstep(-.69,1.,sin(wave)+.33*sin(2.43*wave-root.y*.61)));
}
`;

// At each cutoff the shader has already narrowed that detail to zero.
// The CPU can then skip its triangles for tiles entirely beyond the cutoff.
export const meadowRange={shortLeaves:14, tallLeaf:24, horizon:50} as const;

// Shared with the offline light bake.
export { stalkHeight };
export const canopyHeight=stalkHeight(1,1,1);

// Each instance has a tapered stalk, three folded leaves, and a curved
// plume. Negative UVs mark short leaves (-3), stems (-2) and tall leaves (-1).
export function stalkGeometry(){
  const pos:number[]=[],uv:number[]=[],ix:number[]=[];
  const point=(x:number,y:number,z:number,s:number,t:number)=>{
    pos.push(x,y,z);uv.push(s,t);
  };
  const strip=(i:number)=>ix.push(i,i+1,i+2,i+2,i+1,i+3);
  let distantStart=0;
  for(const i of [0,2,1]){
    // Distant plants retain the tallest leaf and everything after it.
    if(i===1)distantStart=ix.length;
    const kind=i===1 ? -1 : -3;
    const a=i*2.39,c=Math.cos(a),s=Math.sin(a);
    const h=[.59,.82,.70][i],reach=[.38,.23,.29][i];
    const start=pos.length/3;
    for(const [r,y,w] of [[0,.03,.012],[.31,.56,.027],[.72,.96,.018]]){
      for(const d of [-1,1])point(c*r*reach+s*d*w,h*y,s*r*reach-c*d*w,kind,.55+.14*i+.1*d);
    }
    point(c*reach,h*(i===0?.83:1.08),s*reach,kind,1);
    strip(start);strip(start+2);ix.push(start+4,start+5,start+6);
  }
  // The stem and the plume use the same center line, with a shared tangent.
  const base=pos.length/3,stemStart=ix.length;
  for(const h of [0,.36,.72]){
    for(const d of [-1,1])point(d*(.007-.004*h),h,0,-2,.87);
  }
  strip(base);strip(base+2);
  const ear=pos.length/3;
  for(const h of [0,.52,1]){
    for(const d of [-1,1])point(d*.052,.70+h*.30,0,(d+1)/2,h);
  }
  strip(ear);strip(ear+2);
  const geometry=new T.InstancedBufferGeometry();
  geometry.setAttribute("position",new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute("uv",new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(ix);
  return {geometry,distantStart,stemStart};
}

// How a stalk leans in the wind and what color it has, which a head that has
// been cut off takes along.
export const stalkShader=/*glsl*/`
vec2 swayAt(vec2 root,float h,float phase,float time,float season,out float surge){
  // A gust passes across the stand. Secondary ripples travel across
  // its front, and the ears trail the stem before springing back.
  vec2 gust=gustAt(root,time);
  surge=gust.y;
  float ripple=sin(2.4*root.x+1.6*root.y-3.8*time+phase*.38);
  float lag=sin(phase+4.1*time-h*1.45);
  vec2 axis=vec2(cos(phase),sin(phase));
  vec2 breeze=vec2(.14+.31*surge+.044*ripple,-.085+.076*cos(gust.x+root.x*.22));
  vec2 lean=breeze+axis*(.145+.065*lag);
  if(snowCover>0.)lean+=seasonGust(root,season-.12*h);
  return lean;
}
void stalkTones(float h,float phase,float size,float gold,float season,vec4 bloom,float bloomed,bool spike,out vec3 leaf,out vec3 head){
  leaf=mix(vec3(.038,.083,.024),vec3(.235,.185,.058),gold);
  head=mix(vec3(.53,.55,.54),vec3(.53,.381,.185),gold);
  if(yearLook.x+yearLook.y>0.) {
    leaf=mix(leaf,mix(vec3(.058,.144,.060),vec3(.133,.181,.082),gold),yearLook.x);
    leaf=mix(leaf,mix(vec3(.090,.088,.028),vec3(.270,.150,.045),gold),yearLook.y);
    // Full stems with soft golden tips.
    head=mix(head,mix(vec3(.55,.49,.40),vec3(.50,.32,.15),gold),yearLook.y);
  }
  if(snowCover>0.){
    // Bleached to straw from the root up, with rime on the plumes and the tips.
    float bleached=winterPart(season-.8*h,vec2(0.,.7),vec2(1.2,2.));
    float rime=winterPart(season,vec2(1.1,2.),vec2(.1,.9));
    leaf=mix(leaf,mix(vec3(.150,.112,.062),vec3(.265,.205,.118),gold),.92*bleached);
    leaf=mix(leaf,vec3(.40,.43,.47),.55*rime*smoothstep(.55,1.,h));
    head=mix(head,vec3(.46,.47,.48),.62*rime);
  }
  head=mix(leaf,head,smoothstep(.94,1.26,size));
  if(spike)head=mix(head,bloom.rgb*bloom.rgb*(.78+.40*fract(phase*3.7)),smoothstep(0.,.6,bloomed));
}
`;

export const fragmentShader=/*glsl*/`
#include <fog_pars_fragment>
uniform sampler2D silk;
varying vec2 tex;
varying vec3 light;
varying float remaining;
#ifdef ROOTED
varying vec4 splash;
varying vec3 irradiance;
#endif
void main(){
  if(remaining<0.)discard;
  vec3 rgb=light;
  float fibres=1.;
  if(tex.x>=1.5){
    // A spike of small flowers in staggered rows, tapering to buds at the top.
    vec2 q=vec2(2.*(tex.x-2.)-1.,tex.y);
    float row=q.y*10., place=fract(row)-.5;
    float wide=(.98-.70*q.y)*smoothstep(-.02,.09,q.y);
    if(abs(q.x)>wide*(.80+.20*cos(6.283*place)))discard;
    float side=fract(1.45*q.x/max(.2,wide)+.5*mod(floor(row),2.))-.5;
    float bell=length(vec2(side,place));
    fibres=.75;
    rgb*=mix(1.45,.30,smoothstep(.08,.56,bell));
    rgb=mix(rgb,rgb*vec3(.62,1.05,.58),smoothstep(.72,1.,q.y));
  }else if(tex.x>=0.){
    vec4 fiber=texture2D(silk,tex);
    if(fiber.a<.23)discard;
    fibres=(.34+.82*fiber.r)*(.54+.52*fiber.a)*(.64+.55*tex.y);
    rgb*=fibres;
  }
#ifdef ROOTED
  if(splash.x!=0.){
    // Coordinates live on the plant, so drops travel with the bent ear.
    // Each splash has a broken edge, a tapering run and smaller flecks.
    float load=abs(splash.x);
    float x=splash.z, y=splash.y;
    float ragged=.94+.25*sin(19.*y+9.*x)+.15*sin(34.*x-27.*y);
    float pool=length(vec2(x,y))*ragged;
    float run=length(vec2(2.8*x+.12*sin(6.*y),.59*(y+.62)));
    float fleck=length(vec2(x-.38,y-.98));
    float bead=length(vec2(x+.37,y+1.18));
    float edge=min(min(pool-.68,run-.42),min(fleck-.19,bead-.21));
    float coverage=(1.-smoothstep(-.12,.12,edge))*smoothstep(.05,.5,load);
    float wet=splash.w;
    float highlight=wet*(.31+.69*smoothstep(-.52,0.,edge));
    vec3 ink=splash.x<0. ? mix(vec3(.001,.009,.011),vec3(.005,.15,.14),highlight)
      : mix(vec3(.044,.002,.003),vec3(.26,.006,.004),highlight);
    float glint=wet*pow(max(0.,1.-abs(edge+.14)*9.),3.)*.16;
    rgb=mix(rgb,irradiance*(ink*(.31+.7*fibres)+glint),coverage);
  }
#endif
  gl_FragColor=vec4(rgb,1.);
  #include <fog_fragment>
}`;

export function meadowMaterial(shadows:FigureShadows,hatch:T.Vector4,canvasClearing:T.Vector3,partnerCanvas:T.Vector4) {
  const canopyLight=new T.DataTexture(bakedBytes("meadow",2*canopySize**2),canopySize,canopySize,T.RGFormat);
  canopyLight.minFilter=canopyLight.magFilter=T.LinearFilter;
  canopyLight.needsUpdate=true;
  return new T.ShaderMaterial({
    defines:{ROOTED:1,SHORT_END:meadowRange.shortLeaves.toFixed(1),
      LEAF_END:meadowRange.tallLeaf.toFixed(1),FIELD_END:meadowRange.horizon.toFixed(1)},
    fog:true,
    side:T.DoubleSide,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),...shadows.receiverUniforms,
      liftOpening:{value:hatch},canvasClearing:{value:canvasClearing},partnerCanvas:{value:partnerCanvas},stainOpacity:{value:1},
      fairy:fairyLight,silk:{value:silk()},canopyLight:{value:canopyLight},...yearUniforms,snowCover:winter.cover,seasonTurn:winter.turn,time:{value:0},focus:{value:new T.Vector2()}},
    vertexShader:daylightShader+cloudShader+fairyLightShader+horizonShader+gustShader+seasonShader+yearShader+grassFallShader+stalkShader+/*glsl*/`
    #include <fog_pars_vertex>
    uniform float time, stainOpacity;
    uniform vec2 focus, shadowOrigin, shadowSlope;
    ${canvasPressShader}
    uniform float shadowSpan;
    uniform sampler2D figureMask, canopyLight;
    uniform FairyLight fairy;
    attribute vec4 plant;   // world x,z, natural height, phase
    attribute vec4 track;   // horizontal bend, last contact time, surviving height
    attribute vec4 pigment; // ripeness, blood load, local hit height, arrival
    attribute vec4 shelter; // neighbouring density toward +X, +Z, -X, -Z
    attribute vec4 bloom;   // color of a flower spike, and whether there is one
    varying vec4 splash;
    varying vec3 irradiance;
    varying vec2 tex;
    varying vec3 light;
    varying float remaining;
    void main(){
      tex=uv;
      vec2 root=plant.xy;
      float h=position.y;
      float phase=plant.w;
      // Keep the plume at its natural height. Fade fine geometry by width
      // instead of making entire stands grow out of the soil as we run.
      float range=distance(root,focus);
      float size=plant.z;
      float coverage=1.-smoothstep(FIELD_END-15.-3.*sin(phase),FIELD_END,range);
      // Flowers come last, once the snow is off the stalks.
      yearAt(root,.09*phase);
      float spring=yearLook.x;
      if(snowCover>0.)spring*=1.-winterPart(seasonAge(root),vec2(0.,.3),vec2(1.8,3.4));
      bool spike=bloom.a>.5 && uv.x>=0. && spring>0.;
      if(uv.x>=0.) {
        // In spring a stalk ends in flowers or in nothing.
        coverage*=mix(1.,spike ? 1.35 : 0.,spring);
        if(spike)tex.x+=2.;
      }
      float age=max(0.,time-track.z);
      vec2 pressed=bentNow(track.xy*(1.-smoothstep(.4,2.1+5.8*length(track.xy),age)),time,.03*h,${giveShader(tallGive)});
      float fold=length(pressed);
      vec2 axis=vec2(cos(phase),sin(phase));
      float season=snowCover>0. && seasonTurn.w!=0. ? seasonAge(root) : 0.;
      float surge;
      vec2 lean=swayAt(root,h,phase,time,season,surge);
      vec2 curve=lean*h*(1.-fold)+pressed;
      float upright=sqrt(max(.025,1.-dot(curve,curve)));
      vec3 stem=vec3(root.x,0.,root.y)+size*h*vec3(curve.x,upright,curve.y);
      vec3 eye=normalize(cameraPosition-stem);
      vec3 tangent=normalize(vec3(curve.x*(2.-fold),upright,curve.y*(2.-fold)));
      vec3 across=cross(eye,tangent);
      across*=inversesqrt(max(.08,dot(across,across)));
      vec3 p=stem;
      if(uv.x == -1. || uv.x == -3.){
        float end=uv.x == -3. ? SHORT_END : LEAF_END;
        float detail=1.-smoothstep(end-(uv.x == -3. ? 4. : 7.),end,range);
        vec2 offsets=mat2(axis,vec2(-axis.y,axis.x))*position.xz;
        p.xz+=offsets*size*detail;
      }else{
        p+=across*position.x*size*(.80+.24*axis.y)*coverage;
      }
      remaining=track.w-h*plant.z;
      p.y+=modelMatrix[3].y;
      // The lift carries only its soil plug. The roll presses stalks down
      // temporarily without changing their underlying cut or trampled state.
      if(liftOpening.w>0. && distance(root,liftOpening.xy)<liftOpening.z){
        p.y+=liftOpening.w;
      }else if(canvasLies()){
        // Taller plumes can lean or project over the cloth from farther
        // away. Taper their full silhouette, including the wind offset.
        float press=canvasPress(root,.23+.78*size);
        p=mix(p,vec3(root.x,modelMatrix[3].y-.04,root.y),press);
      }
      // Sample the same projected mask as the ground, once per vertex.
      vec2 shadowUV=(p.xz+p.y*shadowSlope-shadowOrigin)/shadowSpan+.5;
      float opacity=weather.enabled ? weather.shadow.z : .94-.32*daylight.diffusion;
      float sun=cloudSun(p)*(1.-texture2D(figureMask,shadowUV).r*opacity);
      float gold=clamp(pigment.x+.19*axis.x,0.,1.);
      vec3 leaf,head;
      stalkTones(h,phase,plant.z,gold,season,bloom,spring,spike,leaf,head);
      vec3 tone=uv.x>=0.?head:leaf*(.53+.68*uv.y);
      tone*=.81+.19*axis.y+.18*surge;
      float back=pow(max(0.,dot(-eye,daylight.direction)),3.);
      float rim=uv.x>=0.?(.17+.74*back):.23*back;
      float diffuse=.42+.22*abs(dot(tangent,daylight.direction))+.13*axis.x+rim;
      float occlusion=mix(.18,1.,smoothstep(0.,.90,h));
      occlusion=mix(occlusion,.57+.24*h,fold);
      // Look up direct and sky transmission at the wind-bent height.
      // Grazing light enters from the bright edge of the stand.
      float up=daylight.direction.y;
      vec2 uvLight=vec2(up,stem.y/${canopyHeight.toFixed(4)});
      vec2 through=texture2D(canopyLight,(uvLight*${canopySize-1}.+.5)/${canopySize}.).rg;
      float sky=dot(shelter,vec4(.25));
      float toward=mix(dot(shelter,horizonWeights(daylight.direction.xz)),sky,up*up);
      // Open up trampled paths and cut stubble. Retain soft bounce in
      // dense stands, especially under diffuse light.
      float standing=1.-.68*max(fold,1.-smoothstep(0.,size,track.w));
      vec2 scatter=vec2(.14+.22*daylight.diffusion,.32);
      vec2 visibility=mix(vec2(1.),mix(scatter,vec2(1.),through),standing*vec2(toward,sky));
      visibility*=mix(.58,1.,smoothstep(0.,.36,stem.y));
      float since=time-pigment.w;
      float load=stainOpacity*pigment.y*smoothstep(0.,.04,since);
      float crosswise=uv.x>=0. ? uv.x-.5 : position.x*3.;
      splash=vec4(load,(h-pigment.z)/(.025+.132*load),
        (crosswise+.30*axis.y)/(.37+.43*load),1.-smoothstep(.25,7.,since));
      irradiance=visibility.y*daylight.ambient+visibility.x*daylight.direct*sun*diffuse
        +occlusion*(fairyIrradiance(fairy.position-p,vec3(0.,1.,0.))+amberIrradiance(fairy.amber-p,vec3(0.,1.,0.))
          +haloIrradiance(fairy.halo,fairy.bend,p.xz-fairy.halo.xy,p.y)
          +beaconIrradiance(fairy.beacon,fairy.course,p.xz-fairy.beacon.xy,p.y));
      light=tone*irradiance;
      vec4 mvPosition=viewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
    }`,
    fragmentShader,
  });
}

// Recycle the same slots for flying seed heads and thin blade fragments.
// Ballistic motion is evaluated on the GPU and never enters the physics world.
export class Chaff {
  private readonly origin=new T.InstancedBufferAttribute(new Float32Array(224*4),4).setUsage(T.DynamicDrawUsage);
  private readonly travel=new T.InstancedBufferAttribute(new Float32Array(224*4),4).setUsage(T.DynamicDrawUsage);
  // The color of a flower spike, and whether it is one.
  private readonly tint=new T.InstancedBufferAttribute(new Float32Array(224*4),4).setUsage(T.DynamicDrawUsage);
  private next=0;
  private expires=0;
  readonly mesh:T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>;

  constructor(field:T.ShaderMaterial){
    const geo=new T.InstancedBufferGeometry();
    geo.setIndex([0,1,2,2,1,3]);
    geo.setAttribute("position",new T.Float32BufferAttribute([-1,0,0,1,0,0,-1,1,0,1,1,0],3));
    geo.setAttribute("origin",this.origin);geo.setAttribute("travel",this.travel);geo.setAttribute("tint",this.tint);
    geo.instanceCount=0;
    this.mesh=new T.Mesh(geo,new T.ShaderMaterial({
      side:T.DoubleSide,uniforms:field.uniforms,fragmentShader,
      vertexShader:daylightShader+/*glsl*/`
      attribute vec4 origin,travel,tint;
      uniform float time;
      varying vec2 tex;
      varying vec3 light;
      varying float remaining;
      void main(){
        float age=time-origin.w;
        float t=clamp(age,0.,1.);
        float a=travel.w+6.*sin(travel.w)*t;
        vec3 p=origin.xyz+travel.xyz*t*(1.-.38*t)+vec3(.69*t*t,-5.4*t*t,0.);
        bool ear=travel.w>0.;
        float width=ear?.065+.030*tint.a:.013;
        tex=ear?vec2(.5+.5*position.x+2.*tint.a,position.y):vec2(-1.);
        remaining=min(1.-age,p.y);
        vec4 pos=viewMatrix*vec4(p,1.);
        pos.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*vec2(position.x*width,(position.y-.5)*.29);
        light=(ear?mix(vec3(.65,.54,.34),tint.rgb,tint.a):vec3(.25,.21,.065))*(daylight.ambient+.68*daylight.direct);
        gl_Position=projectionMatrix*pos;
      }`,
    }));
    this.mesh.frustumCulled=false;
    this.mesh.visible=false;
  }

  emit(x:number,y:number,z:number,vx:number,vz:number,time:number,ear:boolean,flower?:T.Color){
    const i=this.next;
    this.next=(i+1)%this.origin.count;
    this.origin.setXYZW(i,x,y,z,time);
    this.tint.setXYZW(i,flower?.r ?? 0,flower?.g ?? 0,flower?.b ?? 0,Number(!!flower));
    this.travel.setXYZW(i,vx+Math.random()*2-1,1+Math.random()*2.2,vz+Math.random()*2-1,(ear?1:-1)*Math.random()*6.28);
    this.mesh.geometry.instanceCount=Math.max(this.mesh.geometry.instanceCount,i+1);
    this.expires=time+1;
    this.origin.needsUpdate=this.travel.needsUpdate=this.tint.needsUpdate=true;
  }
  update(time:number){ this.mesh.visible=time<this.expires; }
}
