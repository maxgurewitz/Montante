import { castAlpha, trial } from "../finer";
import * as T from "three";
import { cloudShader } from "../cloudLight";
import { browShader } from "../brow";
import { daylightShader } from "../dayNight";
import { fairyLight, fairyLightShader } from "../fairyLight";
import { grassPigmentShader } from "../groundSurface";
import { gustShader } from "../meadowRender";
import { tilePainter } from "../paint";
import { canvasPressShader } from "../rewardCanvas";
import { seasonShader, winter, yearUniforms } from "../season";
import type { FigureShadows } from "../shadows";
import { type Gore, goreShader } from "./gore";
import { stoneRoomShader } from "./room";
import { treadLook, treadNear, treadShader, type Treads } from "./treads";
import { barkScan } from "../treeSurface";
import { groundY } from "../world";

// How the small things of the land are drawn. All of them stand in the light,
// the wind and the season of the grass around them.
export const pondTop = groundY + .105;
// Seconds until what was cut off has gone.
export const cutLasts = 8;

// Light that a vertex gets. Something tall throws its shadow on whatever is
// lower, but nothing on itself.
export const lightShader = /* glsl */`
${daylightShader}
${browShader}
${cloudShader}
${fairyLightShader}
${seasonShader}
${grassPigmentShader}
${goreShader}
uniform float time, shadowSpan;
uniform vec2 shadowOrigin, shadowSlope;
uniform sampler2D figureMask;
uniform FairyLight fairy;
const float SOIL=${groundY.toFixed(4)}, WATER=${pondTop.toFixed(4)};
float sunAt(vec3 p){
  vec2 mask=texture2D(figureMask,(p.xz+p.y*shadowSlope-shadowOrigin)/shadowSpan+.5).rg;
  float opacity=weather.enabled ? weather.shadow.z : .94-.32*daylight.diffusion;
  float cover=mask.r*smoothstep(.10,.34,mask.g*12.-p.y);
  ${trial("if(weather.nearAt.w>0.){vec2 fine=quickCover_weather(p);cover=mix(cover,fine.x,fine.y);}")}
  return cloudSun(p)*(1.-cover*opacity);
}
vec3 lampsAt(vec3 p,vec3 n){
  return fairyIrradiance(fairy.position-p,n)+amberIrradiance(fairy.amber-p,n)
    +haloIrradiance(fairy.halo,fairy.bend,p.xz-fairy.halo.xy,p.y)+beaconIrradiance(fairy.beacon,fairy.course,p.xz-fairy.beacon.xy,p.y);
}
vec3 snowLight(vec3 light){return .94*(1.-exp(-1.18*vec3(.385,.425,.480)*light));}
`;
// What the lift or the keeper's canvas does to something that grows here.
const roomShader = canvasPressShader + /* glsl */`
void makeRoom(inout vec3 p,vec2 root,float reach){
  if(liftOpening.w>0. && distance(root,liftOpening.xy)<liftOpening.z)p.y+=liftOpening.w;
  else if(canvasLies())p=mix(p,vec3(root.x,SOIL-.06,root.y),canvasPress(root,reach));
}
`;
// Throws what is drawn on the ground, for the map of all shadows.
const castShader = /* glsl */`
vec4 shadowOf(vec3 p){
  vec2 at=p.xz+p.y*shadowSlope-shadowOrigin;
  return vec4(at*(2./shadowSpan),clamp(p.y/6.-1.,-.999,.999),1.);
}
`;
const castFragment = `void main(){gl_FragColor=vec4(1.,gl_FragCoord.z,0.,${castAlpha});}`;

export interface Ground { hatch: T.Vector4; canvasClearing: T.Vector3; partnerCanvas: T.Vector4 }
export const sharedUniforms = (shadows: FigureShadows, ground: Ground, gore: Gore, treads: Treads) => ({
  ...T.UniformsUtils.clone(T.UniformsLib.fog), ...shadows.receiverUniforms, ...yearUniforms, ...gore.uniforms, ...treads.uniforms, snowCover: winter.cover, seasonTurn: winter.turn, fairy: fairyLight,
  liftOpening: { value: ground.hatch }, canvasClearing: { value: ground.canvasClearing }, partnerCanvas: { value: ground.partnerCanvas },
  time: { value: 0 }, surface: { value: pondTop }, rockTile: { value: rock.target.texture }, barkScan,
});
export type Shared = ReturnType<typeof sharedUniforms>;

// ---- Reeds, rushes, irises and coarse grass
const bladesVertex = lightShader + roomShader + gustShader + castShader + /* glsl */`
#ifndef BARE
#include <fog_pars_vertex>
varying vec3 light;
varying vec3 across; // place on something round, and how round it is
varying vec4 grown;  // metres along the leaf, a random number, how veined it is, how withered
varying vec3 ink;     // blood on it, in this light
varying float gore;
#endif
#ifdef MIRROR
varying vec3 light;
uniform float surface;
#endif
attribute vec2 part;  // leaf 0, stem 1, ear 2 or petal 3 and 4, and below or above a cut
attribute vec4 shape; // angle, relative height, arch, distance from the crown
attribute vec4 spot;  // x, z, height, turn
attribute vec4 kind;  // which plant, a random number, whether it stands in water
attribute vec4 track; // bend, when it was touched, how far it was down by then
attribute vec4 cut;   // where along its height, when, and which way the blade went
void main(){
  vec2 root=spot.xy;
  float own=kind.y, side=position.x, u=position.y, type=part.x;
  bool reed=kind.x<.5, rush=!reed && kind.x<1.5, iris=kind.x>1.5 && kind.x<2.5, tuft=kind.x>2.5;
  yearAt(root,.4*own);
  float spring=yearLook.x, autumn=yearLook.y, season=0., cold=0.;
  if(snowCover>0.){season=seasonTurn.w==0. ? 0. : seasonAge(root)-.25*own;cold=winterPart(season,vec2(0.,1.1),vec2(1.,2.1));}
  float lone=fract(sin(shape.x*37.7+own*91.3)*43.7), size=spot.z*mix(1.,.80+.12*own,spring)*mix(1.,tuft ? .66 : .84,cold);
  bool leaf=type<.5, petal=type>2.5;
  // Rushes and grass have no ears, and only the iris flowers.
  float open=iris ? spring*(1.-cold) : 0.;
  if((!leaf && tuft) || (rush && type>.5) || (type==2. && iris) || (petal && open<.02)){gl_Position=vec4(2.,2.,2.,1.);return;}
  // No two leaves of a plant are alike: how old one is, and whether it has snapped.
  float age_=fract(lone*17.3+own*5.7), snap=leaf && !tuft && fract(lone*31.7+own*3.1)>.83 ? .46+.3*age_ : 9.;
  float wide=reed ? .0145 : rush ? .0050 : iris ? .0175 : .0085, arch=shape.z*(reed ? .42 : rush ? .55 : iris ? .50 : 1.35);
  // How tall this blade is, and where on it the sword went through.
  float full=leaf ? shape.y*(.84+.26*lone)*(reed ? .90 : iris ? .82 : 1.) : reed ? 1.04*shape.y : rush ? .72*shape.y : .95*shape.y;
  bool severed=cut.x>0. && cut.x<full, upper=part.y>.5;
  float through=severed ? cut.x/full : .55, s=upper ? mix(through,1.,u) : u*through;
  if(type==2.){s=reed ? mix(.79,.955,u) : mix(.90,.98,u);if(through>s)through=.55;}
  if(petal)s=1.;
  if(leaf)wide*=mix(.62,1.22,age_)*(reed ? 1.-.9*pow(s,3.2) : 1.-.94*pow(s,1.8))*mix(.62,1.,smoothstep(0.,.25,s));
  else if(type==2.)wide=reed ? .0235*(1.-.35*pow(abs(2.*u-1.),6.)) : .009;
  else wide=reed ? .0060*(1.-.45*s) : .0050;

  float angle=shape.x+spot.w;
  vec2 way=vec2(cos(angle),sin(angle));
  vec2 gust=gustAt(root,time);
  vec2 breeze=(vec2(.10+.20*gust.y,-.06+.05*cos(gust.x))+way*.035*sin(angle+4.3*time))*(reed ? .62 : iris ? .45 : 1.);
  if(snowCover>0.)breeze+=.7*seasonGust(root,season);
  float since=max(0.,time-track.z), far=length(track.xy);
  vec2 pressed=track.xy*mix(track.w,1.,1.-exp(-17.*since)*cos(9.*since))*(1.-smoothstep(.5,2.4+4.5*far,since));
  float fold=min(.97,length(pressed));
  vec2 curve=(way*arch*(.7+.6*lone)+breeze)*s*(1.-fold)+pressed*(.55+.42*lone);
  float upright=sqrt(max(.03,1.-min(.97,dot(curve,curve))));
  vec2 heart=root+way*(petal ? .012 : shape.w);
  vec3 crown=vec3(heart.x,SOIL,heart.y);
  vec3 p=crown+size*full*s*vec3(curve.x,upright,curve.y);
  vec3 tangent=normalize(vec3(curve.x*(2.-fold),upright,curve.y*(2.-fold)));
  if(s>snap && !(cut.x>0.)){
    // The rest of a snapped leaf hangs from the crease.
    float over=size*full*(s-snap);
    vec2 bend=(way*arch*(.7+.6*lone)+breeze)*snap*(1.-fold)+pressed*(.55+.42*lone);
    vec3 hang=normalize(vec3(way.x*.55+breeze.x,-.80,way.y*.55+breeze.y));
    p=crown+size*full*snap*vec3(bend.x,sqrt(max(.03,1.-min(.97,dot(bend,bend)))),bend.y)+hang*over;
    p.y=max(p.y,SOIL+.02);
    tangent=hang;
  }
  float thin=1.;
  if(severed && upper){
    // What was cut off tumbles over once, comes down flat and lies there.
    float age=time-cut.y, lands=.50+.30*lone, t=clamp(age/lands,0.,1.), middle=mix(through,1.,.45);
    vec2 bent=(way*arch*(.7+.6*lone)+breeze)*middle;
    vec3 pivot=crown+size*full*middle*vec3(bent.x,sqrt(max(.03,1.-dot(bent,bent))),bent.y);
    vec2 thrown=cut.zw*(.5+.8*lone)+way*(1.2+1.8*age_);
    vec3 axis=normalize(vec3(thrown.x,0.,thrown.y)+vec3(.001,0.,0.));
    float turn=(lone<.5 ? -1.571 : 1.571)*(1.-pow(1.-t,1.5));
    vec3 along=cos(turn)*vec3(0.,1.,0.)+sin(turn)*axis;
    float rest=(kind.z>.5 ? WATER+.012 : SOIL+.025)+.02*lone;
    vec3 centre=pivot+vec3(thrown.x,0.,thrown.y)*.34*(1.-exp(-2.6*t));
    centre.y=mix(pivot.y,rest,t*t)+1.5*t*(1.-t)*(.4+lone);
    p=mix(p,centre+along*size*full*(s-middle),smoothstep(0.,.10,age));
    tangent=along;
    thin=1.-smoothstep(${(cutLasts - 2).toFixed(1)}+lone,${(cutLasts - 1).toFixed(1)}+lone,age);
  }
#ifdef CAST
  vec3 eye=daylight.direction;
  wide=max(wide,.022);
#else
  vec3 eye=normalize(cameraPosition-p);
#endif
#ifdef MIRROR
  wide=max(wide,.024);
#endif
  if(petal){
    // Three petals hang and three stand.
    bool falls=type<3.5;
    float a=shape.w+spot.w, w=falls ? .034 : .022;
    vec3 d=vec3(cos(a),0.,sin(a)), e=vec3(-d.z,0.,d.x);
    p+=(d*u*(falls ? .075 : .026)+vec3(0.,falls ? .030*u-.062*u*u : .072*u,0.)+e*side*w)*open*(.85+.4*own)*thin;
  }else{
    vec3 sideways=cross(eye,tangent);
    p+=sideways*inversesqrt(max(.08,dot(sideways,sideways)))*side*wide*thin;
  }
  makeRoom(p,root,.14+.7*size);
#ifdef CAST
  gl_Position=shadowOf(p);
#else
  float climb=clamp(s+.25*(lone-.5),0.,1.);
  vec3 tone;
  if(tuft)tone=grassPigment(vec2(.50+.18*own-.25*(1.-smoothstep(.3,.9,own))*lone,.18+.42*own),clamp(.25+.5*lone+.3*s,0.,1.));
  else{
    vec3 fresh=reed ? vec3(.066,.098,.040) : rush ? vec3(.034,.062,.022) : vec3(.062,.112,.042);
    // Blue-green, olive or yellowish: first the plant, then each leaf of it.
    float hue=.45*own+.55*fract(lone*7.9);
    fresh*=mix(vec3(.74,.98,1.32),vec3(1.62,1.22,.66),hue)*mix(.70,1.24,fract(lone*13.1));
    tone=mix(fresh*.80,fresh*vec3(1.40,1.28,1.08),climb);
    tone=mix(tone,tone*vec3(1.12,1.30,1.),spring);
    // Pale where it comes out of its sheath, and stained by the water.
    tone=mix(mix(vec3(.150,.135,.070),vec3(.105,.062,.036),age_),tone,smoothstep(.02,.26,s+.08*lone));
    // Tips dry out, and the oldest leaves are straw already.
    float dries=mix(1.12,.60,age_*age_), old=leaf ? step(.86,fract(lone*23.9+own))*(1.-.65*spring) : 0.;
    vec3 straw=mix(vec3(.235,.170,.080),vec3(.150,.092,.044),fract(lone*19.));
    tone=mix(tone,straw,leaf ? max(.85*old,(1.-.7*spring)*smoothstep(dries-.10,dries+.12,s)) : .25);
    if(s>snap-.06)tone=mix(tone,straw,.62);
    // It turns from the tip down, one blade before the other.
    tone=mix(tone,mix(vec3(.300,.180,.055),vec3(.205,.110,.042),lone),autumn*smoothstep(1.15-.95*lone,1.45-.95*lone,climb+.35));
  }
  tone=mix(tone,mix(vec3(.200,.148,.082),vec3(.335,.262,.155),lone),.93*cold);
  if(type==2.)tone=mix(reed ? mix(vec3(.046,.025,.014),vec3(.098,.056,.030),own) : vec3(.095,.060,.026),vec3(.225,.160,.092),.72*cold);
  if(petal){tone=mix(vec3(.150,.085,.46),vec3(.235,.165,.60),own);if(u<.1)tone=vec3(.70,.42,.03);else if(type>3.5)tone*=1.25;tone=moonlit(tone);}
  // Rime at the foot, where it stands in the ice, and on every tip.
  if(cold>0.){
    float foot=kind.z*(1.-smoothstep(.0,.075,p.y-SOIL));
    tone=mix(tone,vec3(.46,.50,.54),cold*max(.85*foot,type==2. ? smoothstep(.55,.95,u) : .42*smoothstep(.62,1.,s)));
  }
#ifdef MIRROR
  // Upside down below the water, whose shader gives it light.
  light=tone*2.1;
  p.y=2.*surface-p.y;
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
#else
  // Rooted in the shade of its own leaves and of the stand.
  float low=mix(tuft ? .42 : .34,1.,smoothstep(0.,tuft ? .20 : .62,p.y-SOIL));
  float back=pow(max(0.,dot(-eye,daylight.direction)),3.);
  float diffuse=(petal ? .72 : .44+.26*abs(dot(tangent,daylight.direction))+.12*side*dot(way,vec2(.6,-.8)))+(.10*gust.y+.42*back)*s;
  float sun=sunAt(p);
  vec3 irradiance=low*(daylight.ambient*(petal ? 1.2 : 1.)+daylight.direct*sun*diffuse+lampsAt(p,vec3(0.,1.,0.)));
  light=rained(tone*irradiance,tangent,eye,sun,low*s,fract(lone*31.7+own));
  // Smooth leaves shine where they face the light.
  if(leaf && !tuft)light+=.014*(1.-cold)*low*daylight.direct*sun*pow(max(0.,1.-abs(dot(tangent,normalize(eye+daylight.direction)))),12.);
  // Some leaves of a plant catch more of it than others, and what has pooled
  // at the root soaks up from there.
  vec4 blood=bloodAt(root+way*(.03+.08*lone));
  float wet=bloodWet(blood,time), caught=max(blood.r,blood.g);
  gore=caught*smoothstep(-.15,.55,caught+.5-age_)+.8*min(1.,blood.a)*(1.-smoothstep(.05,.45,s));
  ink=bloodTone(blood,wet)*irradiance+.010*wet*low*daylight.direct*sun;
  across=vec3(side,type==2. ? 1. : 0.,s);
  grown=vec4(size*full*s+3.*lone,lone,leaf && !tuft ? 1. : 0.,age_);
  vec4 mvPosition=viewMatrix*vec4(p.x,p.y-fallAway(p.xz),p.z,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
#endif
#endif
}`;
const bladesFragment = /* glsl */`
#include <fog_pars_fragment>
varying vec3 light, across, ink;
varying vec4 grown;
varying float gore;
float speck(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float mottle(vec2 p){vec2 i=floor(p),f=p-i;f=f*f*(3.-2.*f);
  return mix(mix(speck(i),speck(i+vec2(1.,0.)),f.x),mix(speck(i+vec2(0.,1.)),speck(i+1.),f.x),f.y);}
void main(){
  float x=across.x, round=sqrt(max(0.,1.-x*x));
  vec3 rgb=light;
  // Where a leaf is finer than a pixel its grain only averages out.
  float fine=1.-smoothstep(.35,1.1,fwidth(x));
  if(across.y>.5){
    // The ear is a dense brown felt that has begun to come loose.
    float felt=mix(.5,mottle(vec2(9.*x,grown.x*420.)),fine), worn=mottle(vec2(1.7*x+9.*grown.y,grown.x*46.));
    rgb*=(.46+.62*round+.16*x)*(.62+.76*felt);
    rgb=mix(rgb,rgb*vec3(2.3,2.15,1.9),.45*smoothstep(.60,.82,worn));
  }else if(grown.z>.5){
    // Creased along the middle, so that its halves face the light differently,
    // with veins along it and blotches where it has aged.
    float vein=.5+.5*sin(x*17.+5.*grown.y), blotch=mottle(vec2(1.4*x+7.*grown.y,grown.x*21.)), dirt=mottle(vec2(3.*x,grown.x*95.+40.*grown.y));
    rgb*=mix(.80,1.17,smoothstep(-.12,.12,x*(grown.y<.5 ? -1. : 1.)));
    rgb*=mix(1.,.80+.36*vein,fine)*(.74+.52*blotch);
    rgb*=1.+.35*fine*smoothstep(.14,.04,abs(x));
    rgb=mix(rgb,rgb*vec3(1.55,1.02,.55),.75*grown.w*smoothstep(.52,.74,blotch));
    rgb*=1.-.45*fine*grown.w*smoothstep(.70,.82,dirt);
  }else rgb*=.86+.14*smoothstep(0.,.35,abs(x));
  if(gore>.02){
    // Drops and runs along the leaf, that join as there is more.
    float drops=.62*mottle(vec2(1.6*x+11.*grown.y,grown.x*38.))+.38*mottle(vec2(3.*x+5.*grown.y,grown.x*9.));
    rgb=mix(rgb,ink*(.7+.5*round),.94*smoothstep(.80-.62*min(1.,gore),.88-.62*min(1.,gore),drops));
  }
  gl_FragColor=vec4(rgb,1.);
  #include <fog_fragment>
}`;

// ---- Ferns and water lilies
const leavesVertex = lightShader + roomShader + gustShader + /* glsl */`
#include <fog_pars_vertex>
attribute vec3 shape;
attribute vec4 spot, kind, track, cut;
varying vec3 light, glint, lit;
varying vec2 hit;   // where it is on the map of blood
varying vec4 leafy; // place on the leaf, a random number, and what it is
void main(){
  vec2 root=spot.xy;
  float own=kind.y, size=spot.z;
  yearAt(root,.4*own);
  float season=0., cold=0.;
  if(snowCover>0.){season=seasonTurn.w==0. ? 0. : seasonAge(root)-.3*own;cold=winterPart(season,vec2(.2,1.3),vec2(1.1,2.4));}
  float since=max(0.,time-track.z), far=length(track.xy);
  vec2 pressed=track.xy*mix(track.w,1.,1.-exp(-14.*since))*(1.-smoothstep(.5,2.4+4.5*far,since));
  vec3 p, n, tone;
  float glow=0., low=1.;
#ifdef PADS
  // They sink under the ice as the pond freezes.
  size*=mix(1.,.80,yearLook.x)*(1.-cold)*(cut.x>0. ? 1.-.5*smoothstep(0.,.4,time-cut.y) : 1.);
  if(size<.004){gl_Position=vec4(2.,2.,2.,1.);return;}
  float c=cos(spot.w), s=sin(spot.w);
  // They drift off from whoever wades through, tip and come back.
  vec2 afloat=pressed*.42+.022*vec2(sin(.7*time+9.*own),cos(.6*time+7.*own));
  vec3 q=position;
  float flower=shape.y*kind.w*smoothstep(.12,.55,max(yearLook.x*.6,1.-yearLook.x-yearLook.y))*(cut.x>0. ? 0. : 1.);
  if(shape.y>.5){
    q=q*.125/size;
    q.y=q.y*1.05;
    if(flower<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
    q*=flower*(1.-.3*nightFall());
  }
  q.xz=mat2(c,-s,s,c)*q.xz;
  float edge=shape.x*(1.-shape.y);
  p=vec3(root.x+afloat.x,WATER+.007+.006*own,root.y+afloat.y)+q*size;
  float wave=sin(1.9*time+3.*own+dot(p.xz,vec2(5.,3.)));
  p.y+=.003*wave+dot(q.xz,-pressed)*size*.7-.05*far*(1.-smoothstep(.1,1.6,since))+edge*edge*.012*(.4+own);
  n=normalize(vec3(-pressed.x*.6+.05*wave,1.,.04*wave-pressed.y*.6));
  if(shape.y>.5){
    n=normalize(vec3(q.x,.55,q.z)+vec3(.001,0.,0.));
    tone=mix(mix(vec3(.80,.78,.72),vec3(.82,.50,.60),step(.62,own)),vec3(.86,.62,.10),shape.z*(1.-smoothstep(.2,.7,shape.x)));
    tone=moonlit(tone*(.72+.42*shape.x));
    glow=.35;
  }else{
    tone=mix(vec3(.040,.105,.026),vec3(.078,.150,.036),fract(own*7.3));
    tone=mix(tone,tone*vec3(1.25,1.38,1.1),yearLook.x);
    tone=mix(tone,mix(vec3(.300,.215,.040),vec3(.205,.105,.032),fract(own*5.1)),yearLook.y*smoothstep(.15,.45,own+.5*edge));
  }
  leafy=vec4(position.xz,own,shape.y>.5 ? 2. : 1.);
  hit=root+q.xz*size;
#else
  float up=position.y, lone=fract(sin(shape.x*51.7+own*77.1)*43.7), angle=shape.x+spot.w+.5*(lone-.5);
  size*=mix(1.,.78,yearLook.x)*mix(1.,.70,cold);
  vec2 way=vec2(cos(angle),sin(angle)), gust=gustAt(root,time);
  float stands=shape.z*mix(1.,1.25,yearLook.x)*mix(1.,.34,cold)*(1.-.85*min(1.,far));
  // The frond rises from the crown, arches over and hangs at its tip.
  float along=size*shape.y*(.85+.3*lone), rise=stands*(1.35*up-1.02*up*up);
  p=vec3(root.x,SOIL+.01,root.y)+along*vec3(way.x*(up*.92+.10*up*up),max(0.,rise),way.y*(up*.92+.10*up*up));
  p.xz+=(vec2(.05+.10*gust.y,-.04)+.018*sin(3.7*time+angle*3.))*along*up*up+pressed*along*up*.7;
  vec3 tangent=normalize(vec3(way.x,stands*(1.35-2.04*up),way.y)), across=vec3(-way.y,0.,way.x);
  float half_=along*.235*pow(sin(3.1416*(.06+.94*pow(up,.62))),.8);
  p+=across*position.x*half_-vec3(0.,.16*half_*abs(position.x),0.);
  n=normalize(cross(across,tangent)+across*position.x*.35);
  if(n.y<0.)n=-n;
  tone=mix(vec3(.030,.082,.020),vec3(.062,.135,.030),up*.6+.4*lone);
  tone=mix(tone,mix(vec3(.066,.165,.034),vec3(.125,.225,.052),up),yearLook.x);
  // One frond is copper while the next is still green.
  tone=mix(tone,mix(vec3(.265,.115,.026),vec3(.330,.200,.045),lone),yearLook.y*smoothstep(.10,.40,lone+.25*up));
  tone=mix(tone,mix(vec3(.105,.058,.028),vec3(.175,.110,.058),lone),cold);
  low=mix(.40,1.,smoothstep(0.,.20,p.y-SOIL));
  glow=.22;
  leafy=vec4(position.x,up,own,0.);
  hit=root+along*up*way+across.xz*position.x*half_;
#endif
  makeRoom(p,root,.10+size);
  vec3 eye=normalize(cameraPosition-p);
  float sun=sunAt(p), facing=dot(n,daylight.direction);
  // Leaves let some of the light through.
  float diffuse=max(0.,facing)*.86+glow*(.35+pow(max(0.,dot(-eye,daylight.direction)),2.))+.05;
  lit=low*(daylight.ambient*(.72+.36*n.y)+daylight.direct*sun*diffuse+lampsAt(p,n));
  if(tone.g>tone.r)tone=mix(tone,dot(tone,vec3(.10,.50,.40))*vec3(.80,1.10,1.),.5*nightFall());
  light=tone*lit;
  glint=vec3(0.);
#ifdef PADS
  if(shape.y<.5){
    vec3 ray=reflect(-eye,n);
    glint=.05*mix(horizonLight(ray),daylight.zenith,smoothstep(.1,1.,ray.y))+daylight.direct*sun*.22*pow(max(0.,dot(ray,daylight.direction)),24.);
  }
#endif
  light=mix(light,snowLight(daylight.ambient+daylight.direct*sun*max(0.,facing)),.35*cold*smoothstep(.55,.9,n.y));
  vec4 mvPosition=viewMatrix*vec4(p.x,p.y-fallAway(p.xz),p.z,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
const leavesFragment = /* glsl */`
#include <fog_pars_fragment>
varying vec3 light, glint, lit;
varying vec2 hit;
varying vec4 leafy;
uniform sampler2D rockTile;
uniform float time;
${goreShader}
void main(){
  vec3 rgb=light+glint;
#ifdef PADS
  if(leafy.w<1.5){
    // Veins run out from the notch.
    float r=length(leafy.xy), a=atan(leafy.y,leafy.x);
    float vein=abs(fract(a*2.228+.5)-.5)*r;
    float worn=.5+.25*sin(9.*leafy.x+40.*leafy.z+2.*sin(7.*leafy.y))+.25*sin(11.*leafy.y+23.*leafy.z+2.*sin(8.*leafy.x));
    rgb*=mix(1.22,.94,smoothstep(.0,.055,vein))*(.80+.40*worn);
    // A bronze hem, and holes that something has eaten.
    rgb=mix(rgb,rgb*vec3(1.75,.95,.62),smoothstep(.70,1.,r+.18*worn)*(.35+.65*fract(leafy.z*3.7)));
    if(worn>.965 && r>.45 && fract(leafy.z*11.3)>.55)discard;
  }
#else
  // Leaflets on both sides of a rib, slanted towards the tip.
  float x=abs(leafy.x), row=leafy.y*17.-x*1.5, fine=fwidth(row), place=abs(fract(row)-.5);
  float leaflet=.47*sqrt(max(0.,1.-x*x*.98))*(1.-.25*x);
  leaflet-=.045*abs(sin(38.*x))*(1.-smoothstep(.1,.4,fine));
  if(fine<.75 && x>.07 && place>leaflet+.10*fine)discard;
  // Every leaflet has its own green, a pale vein and a hem that dries first.
  float which=fract(sin(floor(row)*12.7+sign(leafy.x)*4.1+leafy.z*57.)*43.7), hem=smoothstep(leaflet-.16,leaflet,place), near=1.-smoothstep(.3,.9,fine);
  rgb*=mix(.62,1.10,smoothstep(.05,.45,x))*(.74+.50*which);
  rgb*=mix(vec3(1.),mix(vec3(.92,1.02,1.15),vec3(1.22,1.04,.72),fract(which*5.3)),.8);
  rgb*=1.+near*(.42*smoothstep(.07,.02,place)-.30*smoothstep(.10,.40,place)+.12*sin(46.*x+9.*place));
  rgb=mix(rgb,rgb*vec3(1.85,1.02,.48),(.25+.6*step(.72,which))*max(hem*near,smoothstep(.80,1.,x)));
#endif
  vec4 blood=bloodAt(hit);
  float load=max(blood.r,blood.g)+.25*min(1.,blood.a);
  if(load>.02){
    float wet=bloodWet(blood,time), drops=.45*texture2D(rockTile,hit*5.3).b+.55*texture2D(rockTile,hit*15.1+.3).b;
    float cover=smoothstep(1.02-.95*load,1.10-.95*load,drops);
    rgb=mix(rgb,mix(rgb*(blood.g>blood.r ? vec3(.2,.6,.5) : vec3(1.1,.09,.07)),bloodTone(blood,wet)*lit,.35+.6*smoothstep(1.05-.95*load,1.35-.95*load,drops))+.25*glint*wet,cover);
  }
  gl_FragColor=vec4(rgb,1.);
  #include <fog_fragment>
}`;

// ---- Stones, roots, mushrooms and acorns
// The rock repeats after a metre and a bit: the slope of its grain, how light
// it is, and where moss and lichen take hold.
const rockSpan = 1.35;
const rock = tilePainter(512, /* glsl */`
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float field(vec2 p,float n){vec2 i=floor(p),f=p-i;f=f*f*f*(f*(6.*f-15.)+10.);
  return mix(mix(hash(mod(i,n)),hash(mod(i+vec2(1.,0.),n)),f.x),mix(hash(mod(i+vec2(0.,1.),n)),hash(mod(i+1.,n)),f.x),f.y);}
float crags(vec2 p,float n){float sum=0.,w=.5;for(int i=0;i<5;i++){sum+=w*(1.-abs(2.*field(p*n+3.*float(i),n)-1.));w*=.52;n*=2.;}return sum;}
// The nearest and the second nearest of some scattered points.
vec3 cells(vec2 p,float n){vec2 i=floor(p*n),f=p*n-i;vec3 d=vec3(9.);
  for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 o=vec2(float(x),float(y)),k=mod(i+o,n);vec2 at=o+vec2(hash(k+.7),hash(k+9.3))-f;float r=length(at);
    if(r<d.x)d=vec3(r,d.x,hash(k+4.1));else if(r<d.y)d.y=r;}
  return d;}
float relief(vec2 p){
  vec2 bent=p+.10*vec2(field(p*5.,5.),field(p*5.+3.,5.))+.022*vec2(field(p*19.,19.),field(p*19.+7.,19.));
  float rough=crags(bent,4.), grit=field(p*96.,96.);
  // Split along a few old seams, chipped between them and pitted all over.
  vec3 plate=cells(bent,3.);
  // A seam opens and closes along its way.
  float seam=mix(1.,smoothstep(.0,.05,plate.y-plate.x),smoothstep(.45,.62,field(p*7.+2.,7.))), chip=floor(5.*rough+1.4*plate.z)/5.;
  float pit=smoothstep(.10,.26,cells(p,34.).x);
  return .34*rough+.30*chip+.13*grit+.20*seam+.09*pit;
}
void main(){
  vec2 p=gl_FragCoord.xy/512.; float e=.9/512., h=relief(p);
  vec2 slope=vec2(relief(p+vec2(e,0.))-relief(p-vec2(e,0.)),relief(p+vec2(0.,e))-relief(p-vec2(0.,e)));
  // Lichen grows in rings, which touch but do not mix.
  vec3 spot=cells(p+.012*vec2(field(p*24.,24.),field(p*24.+5.,24.)),7.);
  float ring=step(.52,spot.z)*smoothstep(.40,.34,spot.x)*(.62+.38*smoothstep(.15,.34,spot.x))*(.80+.2*field(p*60.,60.));
  gl_FragColor=vec4(clamp(.5+2.0*slope,0.,1.),clamp(1.25*h-.20,0.,1.),.5*ring+.5*(.55*field(p*4.+1.,4.)+.3*field(p*11.,11.)+.15*field(p*40.,40.))*(1.-step(.05,ring)));
}`);
let painted = false;
export function paintRock(renderer: T.WebGLRenderer) {
  if (painted) return;
  rock.paint(renderer);
  painted = true;
}

const solidsVertex = lightShader + roomShader + stoneRoomShader + castShader + /* glsl */`
#ifndef CAST
#include <fog_pars_vertex>
varying vec3 at, facing, local, year3;
varying vec4 paint;  // from the model: a color or a place on the bark, and the sort
varying vec4 nature; // height, a random number, how narrow, moss
varying float trodden;
${treadShader}${treadNear}
#endif
attribute vec4 tone, spot, kind;
void main(){
  vec2 root=spot.xy;
  float sort=tone.w, c=cos(spot.w), s=sin(spot.w);
  yearAt(root,.3*kind.y);
  float cold=0.;
  if(snowCover>0.)cold=winterPart(seasonTurn.w==0. ? 0. : seasonAge(root)-.25*kind.y,vec2(.4,1.7),vec2(.7,2.));
  vec3 scale=vec3(spot.z), q=position;
  if(sort<.5){
    scale=vec3(spot.z,kind.x,spot.z*kind.z);
    // Each has been weathered in its own way.
    q*=1.+.13*sin(3.1*q.zxy+kind.y*vec3(21.,37.,53.))*step(.0001,abs(q.y));
  }else if(sort>1.5){
    // Mushrooms come with the autumn rain and acorns fall then. A few are there early.
    float much=sort<2.5 ? max(yearLook.y,.24+.10*yearLook.x) : .10+.90*yearLook.y;
    scale*=smoothstep(kind.y-.10,kind.y+.02,much)*(1.-cold);
    if(sort<2.5){
      // Wide and flat, tall and pointed, or a funnel.
      if(kind.x>.5 && kind.x<1.5)scale*=vec3(.66,1.25,.66);
      if(kind.x>1.5 && q.y>.8)q.y=.9+.45*length(q.xz)+.10*(q.y-.9);
      q.xz+=.16*q.y*vec2(sin(19.*kind.y),cos(23.*kind.y));
    }
    if(scale.x<.002){gl_Position=vec4(2.,2.,2.,1.);return;}
  }
  mat2 turn=mat2(c,-s,s,c);
  vec3 p=q*scale;
  p.xz=turn*p.xz;
  p+=vec3(root.x,SOIL,root.y);
  if(sort<.5)p.y-=stoneSunk(root,spot.z)*(1.15*kind.x+.04);
  else makeRoom(p,p.xz,.12+scale.y);
#ifdef CAST
  gl_Position=shadowOf(p);
#else
  vec3 n=normal/scale;
  n.xz=turn*n.xz;
  facing=normalize(n);
  at=p; local=sort<.5 ? p-vec3(root.x,SOIL,root.y) : position; paint=tone;
  nature=vec4(kind.x,kind.y,kind.z,kind.w);
  trodden=sort<1.5 ? treadsNear(p.xz) : 0.;
  year3=vec3(yearLook,cold);
  vec4 mvPosition=viewMatrix*vec4(p.x,p.y-fallAway(p.xz),p.z,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
#endif
}`;
const solidsFragment = /* glsl */`
#include <fog_pars_fragment>
${lightShader}
uniform sampler2D rockTile, barkScan;
varying vec3 at, facing, local, year3;
varying vec4 paint, nature;
varying float trodden;
${treadShader}${treadLook}
void main(){
  vec3 n=normalize(facing), eye=normalize(cameraPosition-at), color;
  float high=at.y-SOIL, open=mix(.42,1.,smoothstep(0.,.11,high)), wet=0., rough=0.;
  if(paint.w<.5){
    // Painted on from above and from both sides, wherever each of them faces.
    vec3 w=pow(abs(n),vec3(5.)), q=local/${rockSpan}+vec3(7.3,2.9,4.1)*nature.y;
    w/=w.x+w.y+w.z;
    vec4 above=texture2D(rockTile,q.xz), side=texture2D(rockTile,q.zy), front=texture2D(rockTile,q.xy);
    vec4 grain=w.y*above+w.x*side+w.z*front;
    vec3 slope=w.y*vec3(above.r-.5,0.,above.g-.5)+w.x*vec3(0.,side.g-.5,side.r-.5)+w.z*vec3(front.r-.5,front.g-.5,0.);
    n=normalize(n-1.5*slope);
    vec3 stone=mix(vec3(.088,.086,.083),vec3(.110,.095,.076),smoothstep(.3,.8,fract(nature.y*3.7)));
    color=stone*mix(.30,1.75,smoothstep(.15,.85,grain.b));
    // Paler where it has been chipped, stained with iron, and speckled.
    vec3 broad=texture2D(rockTile,.37*q.xz+.21*q.y).rgb;
    color=mix(color,color*vec3(1.42,1.02,.70),.75*smoothstep(.42,.70,broad.b));
    color*=.72+.75*smoothstep(.2,.8,broad.b)*grain.b+.22*n.y;
    // Rings of pale lichen on the dry sides, and moss wherever water stays.
    float lichen=smoothstep(.27,.34,grain.a)*step(.0,nature.w)*smoothstep(.03,.10,high)*smoothstep(.05,.45,n.y);
    color=mix(color,mix(vec3(.300,.310,.225),mix(vec3(.330,.215,.050),vec3(.250,.275,.260),step(.35,fract(nature.y*5.3))),step(.4,broad.b))*(.55+.75*grain.b),.78*lichen);
    // It grows in cushions, thick in the hollows and thin where it ends.
    vec4 tuft=mix(texture2D(rockTile,4.3*q.xy+4.3*q.zy),texture2D(rockTile,4.3*q.xz),step(.5,n.y)), drift=texture2D(rockTile,.61*q.xz+.33*q.y+.4);
    float cushion=.55*tuft.b+.45*drift.b;
    float moss=smoothstep(.61,.73,.20*n.y+.52*drift.b+.24*(1.-grain.b)+.20*nature.w-.10+.20*(1.-smoothstep(.0,.14,high))+.16*(tuft.b-.5));
    vec3 mossy=mix(vec3(.012,.024,.007),mix(vec3(.085,.098,.024),vec3(.046,.082,.028),smoothstep(.45,.85,broad.b)),smoothstep(.38,.88,cushion));
    mossy=mix(mossy,mossy*vec3(1.05,1.36,1.),year3.x);
    mossy=mix(mossy,mossy*vec3(1.22,.96,.85),year3.y);
    moss*=step(0.,nature.w);
    n=normalize(n-moss*vec3(tuft.r-.5,0.,tuft.g-.5)*1.1);
    color=mix(color*(1.-.35*smoothstep(0.,.5,moss)),mossy,moss);
    // The pond keeps the lower part of its stones dark and shining.
    if(nature.w<0.){
      wet=1.-smoothstep(.045,.115,high+.05*(broad.b-.5));
      color*=mix(1.,.40,wet);
      color=mix(color,vec3(.026,.046,.014),.6*smoothstep(.40,.60,broad.b)*(1.-smoothstep(.05,.14,high)));
      wet=(.35+.65*wet)*(1.-year3.z);
    }
    rough=grain.b;
  }else if(paint.w<1.5){
    vec3 scan=texture2D(barkScan,paint.xy).rgb;
    color=vec3(.112,.084,.064)*mix(.30,2.1,smoothstep(.11,.89,scan.b));
    vec2 slope=scan.rg*2.-1.;
    n=normalize(n+.55*vec3(slope.x,0.,slope.y));
    float moss=smoothstep(.72,.96,.62*texture2D(rockTile,at.xz/1.1).b+.34*n.y+.20*paint.z);
    color=mix(color,mix(vec3(.040,.066,.020),vec3(.064,.062,.022),year3.y)*(.35+1.1*texture2D(rockTile,at.xz/.31).b),.85*moss);
    open=mix(.34,1.,smoothstep(-.01,.07,high));
    rough=scan.b;
  }else if(paint.w<2.5){
    vec3 cap=nature.x<.5 ? vec3(.205,.098,.036) : nature.x<1.5 ? vec3(.33,.245,.150) : vec3(.48,.235,.030);
    float r=length(local.xz), a=atan(local.z,local.x), grit=texture2D(rockTile,3.*local.xz+nature.y).b;
    if(paint.x>.5){
      // Darker in the middle, thin and pale at the hem, streaked and scaly.
      color=cap*mix(.55,1.35,smoothstep(.05,.48,r))*(.72+.56*grit);
      color*=1.-.20*smoothstep(.2,.5,r)*(.5+.5*sin(31.*a+3.*sin(5.*a)));
      if(nature.x<.5)color=mix(color,vec3(.52,.42,.29),.8*smoothstep(.60,.70,texture2D(rockTile,5.*local.xz+7.*nature.y).b)*smoothstep(.45,.2,r));
      color=mix(color,cap*2.0,.55*smoothstep(.43,.50,r));
    }else if(paint.x>.2)color=mix(cap,vec3(.50,.42,.31),.6)*(.35+.55*abs(sin(22.*a)));
    else color=mix(vec3(.46,.39,.29),vec3(.25,.18,.11),smoothstep(.75,.0,local.y))*(.80+.25*sin(17.*a+3.*local.y))*(.75+.5*grit);
    wet=.25;
  }else{
    // A streaked nut in a cup of small scales.
    float a=atan(local.y-.55,local.z), scales=abs(sin(5.*a+1.57*floor(7.*local.x)))*abs(sin(22.*local.x));
    vec3 nut=mix(vec3(.155,.115,.030),vec3(.215,.100,.030),nature.y)*(.72+.45*pow(.5+.5*sin(13.*a+2.*sin(3.*a)),2.))*(.70+.6*smoothstep(1.3,-.2,local.x));
    color=mix(nut,mix(vec3(.045,.030,.017),vec3(.185,.135,.080),scales),paint.x);
    wet=.18*(1.-paint.x);
  }
  if(trodden>0.){
    // Only what faces up was under the sole. Soil stays on the rough of the
    // stone, and water turns it dark and shining. Moss is pressed flat.
    vec2 tread=treadsAt(at.xz,rough)*smoothstep(.45,.75,normalize(facing).y)*(1.-year3.z);
    color*=1.-.30*max(tread.x,tread.y);
    color=mix(color,vec3(.058,.034,.020)*(.50+.9*rough),.86*tread.y*(1.-.5*daylight.wet));
    color*=1.-.42*tread.x;
    // A film of water lies smooth over the grain.
    n=normalize(mix(n,normalize(facing),.75*tread.x));
    wet=max(wet,.34*tread.x);
  }
  if(daylight.wet>0.){
    color*=1.-.36*daylight.wet*(.4+.6*max(0.,n.y));
    wet=max(wet,daylight.wet*(.30+.55*max(0.,n.y))*(1.-year3.z));
  }
  float sun=sunAt(at), facingSun=dot(n,daylight.direction);
  vec3 light=daylight.ambient*open*(.62+.42*n.y)+daylight.direct*sun*mix(open,1.,.5)*(paint.w>1.5 && paint.w<2.5 ? clamp((facingSun+.35)/1.35,0.,1.) : max(0.,facingSun))+open*lampsAt(at,n);
  color*=light;
  if(wet>0.){
    vec3 ray=reflect(-eye,n);
    float grazing=pow(1.-max(0.,dot(n,eye)),4.);
    color+=wet*open*(mix(horizonLight(ray),daylight.zenith,smoothstep(.0,1.,ray.y))*(.045+.40*grazing)+daylight.direct*sun*.55*pow(max(0.,dot(ray,daylight.direction)),42.));
  }
  if(year3.z>0. && paint.w<1.5){
    // Snow lies on whatever faces up.
    // A boot packs it down, dense and blue, and here and there through to what is below.
    vec4 tread=snowTread(at.xz);
    float snow=smoothstep(.52,.66,n.y*.72+.34*rough+.05*nature.y-1.2*(1.-year3.z)-(nature.w<0. && paint.w<.5 ? .10 : 0.)-tread.x*(.07+.34*(1.-rough))+.10*tread.y);
    vec3 lies=normalize(n-2.5*vec3(tread.z,0.,tread.w));
    float sunny=clamp((dot(lies,daylight.direction)+.16)/1.16,0.,1.)*(1.-.42*tread.x);
    vec3 glow=daylight.ambient*(.78+.22*lies.y)*(1.-.34*tread.x)*vec3(.96,1.,1.05)+daylight.direct*sun*sunny;
    color=mix(color,snowLight(glow*mix(vec3(1.),vec3(.65,.71,.77),.85*tread.x)),snow);
  }
  // Blood lies in blots on top, gathers in the pits, and runs down the sides.
  vec4 blood=bloodAt(at.xz);
  float load=max(blood.r,blood.g), much=min(1.5,blood.a);
  if(load>.02){
    float steep=1.-smoothstep(.35,.75,n.y), fresh=bloodWet(blood,time);
    vec2 wall=vec2(dot(at.xz,normalize(vec2(-facing.z,facing.x)+vec2(.0001,0.))),at.y);
    vec4 blot=texture2D(rockTile,at.xz*1.9), run=texture2D(rockTile,wall*vec2(3.1,.22));
    float drops=mix(.34*blot.b+.36*texture2D(rockTile,at.xz*7.3+.4).b+.30*texture2D(rockTile,at.xz*17.+.7).b,.7*run.b+.3*blot.b,steep);
    float edge=1.0-.88*load-.22*much-.10*(1.-rough), cover=smoothstep(edge,edge+.05,drops);
    float body=smoothstep(edge+.05,edge+.42,drops+.12*much);
    vec3 ray=reflect(-eye,normalize(mix(n,normalize(facing),.6*body))), pigment=bloodTone(blood,fresh);
    // Thin at its rim, where the stone shows through, and nearly black where deep.
    vec3 film=mix(color*(blood.g>blood.r ? vec3(.10,.55,.46) : vec3(.62,.075,.06)),pigment*light*mix(1.,.48,body),.35+.65*body);
    film+=fresh*open*(horizonLight(ray)*(.004+.16*pow(1.-max(0.,dot(n,eye)),4.))+daylight.direct*sun*.42*body*pow(max(0.,dot(ray,daylight.direction)),60.));
    color=mix(color,film,cover);
  }
  gl_FragColor=vec4(color,1.);
  #include <fog_fragment>
}`;

const cast = (vertexShader: string, uniforms: Shared) => new T.ShaderMaterial({ name: "Shadows of small things", defines: { CAST: 1, BARE: 1 }, uniforms, vertexShader, fragmentShader: castFragment,
  side: T.DoubleSide, blending: T.CustomBlending, blendEquation: T.MaxEquation, depthTest: false, depthWrite: false });
const plain = (name: string, vertexShader: string, fragmentShader: string, uniforms: Shared, defines = {}) =>
  new T.ShaderMaterial({ name, defines, uniforms, vertexShader, fragmentShader, fog: true, side: T.DoubleSide });
export const makeLooks = (uniforms: Shared) => ({
  blades: plain("Blades by the water", bladesVertex, bladesFragment, uniforms),
  ferns: plain("Ferns", leavesVertex, leavesFragment, uniforms),
  pads: plain("Water lilies", leavesVertex, leavesFragment, uniforms, { PADS: 1 }),
  solids: Object.assign(plain("Stones and roots", solidsVertex, solidsFragment, uniforms), { side: T.FrontSide }),
  bladesShadow: cast(bladesVertex, uniforms),
  solidsShadow: cast(solidsVertex, uniforms),
  bladesMirror: new T.ShaderMaterial({ name: "Reeds in the water", defines: { MIRROR: 1, BARE: 1 }, uniforms, vertexShader: bladesVertex, side: T.DoubleSide,
    fragmentShader: "varying vec3 light;void main(){gl_FragColor=vec4(light,1.);}" }),
});

// ---- The wet rim of a pond
export const rimMaterial = (uniforms: Shared) => new T.ShaderMaterial({ name: "Wet rim", uniforms, fog: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -8,
  vertexShader: lightShader + /* glsl */`
  #include <fog_pars_vertex>
  varying vec3 at;
  varying float inside, cold;
  void main(){
    vec4 world=modelMatrix*vec4(position.x,0.,position.z,1.);
    // The mesh holds how far inside the shore a corner is, in half widths of the pond.
    inside=position.y*length(modelMatrix[2].xyz);
    at=vec3(world.x,SOIL+.006,world.z);
    cold=snowCover>0. ? winterPart(seasonTurn.w==0. ? 0. : seasonAge(at.xz),vec2(.3,1.4),vec2(1.,2.)) : 0.;
    vec4 mvPosition=viewMatrix*vec4(at.x,at.y-fallAway(at.xz),at.z,1.);
    gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }`,
  fragmentShader: /* glsl */`
  #include <fog_pars_fragment>
  ${lightShader}
  uniform sampler2D rockTile;
  varying vec3 at;
  varying float inside, cold;
  void main(){
    vec4 grain=texture2D(rockTile,at.xz/1.9), broad=texture2D(rockTile,at.xz/6.7);
    // Waves have soaked the soil as far as they reach, a little further each time.
    float dry=-inside-.05*(grain.b-.5), reach=.42+.50*broad.b+.05*sin(.9*time+3.*broad.b);
    float damp=(1.-smoothstep(.45*reach,reach,dry))*(1.-smoothstep(.02,.10,inside))*(1.-cold);
    if(damp<.01)discard;
    float film=1.-smoothstep(.0,.42*reach,dry);
    vec3 n=normalize(vec3(-.35*(grain.r-.5),1.,-.35*(grain.g-.5))*vec3(1.-.7*film,1.,1.-.7*film)), eye=normalize(cameraPosition-at), ray=reflect(-eye,n);
    float sun=sunAt(at), grazing=pow(1.-max(0.,dot(n,eye)),4.);
    vec3 light=daylight.ambient+daylight.direct*sun*max(0.,dot(n,daylight.direction))+lampsAt(at,n);
    vec3 color=vec3(.022,.0145,.0095)*mix(.85,1.25,grain.b)*light;
    vec3 sky=mix(horizonLight(ray),daylight.zenith,smoothstep(0.,1.,ray.y));
    color+=film*(sky*(.010+.42*grazing)+daylight.direct*sun*.30*pow(max(0.,dot(ray,daylight.direction)),60.));
    gl_FragColor=vec4(color,damp*mix(.55,.86,film));
    #include <fog_fragment>
  }` });
