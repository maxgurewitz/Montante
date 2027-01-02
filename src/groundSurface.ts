import { trial } from "./looks";
import { bakedBytes, horizonShader, horizonSize } from "./lightingBake";
import type { Clearing } from "./worldSeed";
import { shadowReceiver } from "./shadowReceiver";
import { yearShader, yearUniforms } from "./season";
import * as T from "three";
import { browShader } from "./brow";
import { dayNight, daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { bedPeriod, gravelEdges, heightRange, lawnRange, patchPeriod, patchSize, patchWarp, familyGain, sampleTexel, shaleEdges, shalePeriod,
  slopeRange, soilBytes, SoilField, soilSampler, stoneHeight, texels, turfBoost, turfEdges, turfSpread, vigorBase, vigorGain } from "./soil";
import { patternSpan } from "./rupturePattern";
import { rewardLampShader, rewardLampUniforms } from "./rewardLamp";

export { bedPeriod, heightRange, noise, shalePeriod, slopeRange, type GroundMix } from "./soil";
const span = 128;
// How much further the turf reaches into bare soil in spring.
export const springTurf = .135;
const mask = span - 1;
const lerp = T.MathUtils.lerp;

// A moving window of world samples. Only the strips exposed by travel need new noise.
class GroundCover extends SoilField {
  setPonds(depth?: (x:number,z:number)=>number){
    this.pondDepth=depth;
    this.left=this.bottom=Infinity;
  }
  readonly data = new Uint8Array(span * span * 4);
  readonly texture = new T.DataTexture(this.data, span, span);
  private left = Infinity;
  private bottom = Infinity;

  constructor(seed: number) {
    super(seed);
    this.texture.magFilter = this.texture.minFilter = T.LinearFilter;
    this.texture.wrapS = this.texture.wrapT = T.RepeatWrapping;
  }

  private saved?:{area:Clearing; samples:Uint8Array};
  setSeed(seed:number,area?:Clearing){
    // Keep a bounded copy of the old texels, including the previous blend
    // if two deaths were nearby. Never chain samplers across playthroughs.
    this.saved=area ? {area,samples:this.data.slice()} : undefined;
    this.seed=seed;
    this.left=this.bottom=Infinity;
  }

  override write(x: number, z: number, data: Uint8Array=this.data, i=((z & mask)*span + (x & mask))*4) {
    super.write(x,z,data,i);
    if(this.saved){
      const {area,samples}=this.saved;
      const d2=(x-area.x)**2+(z-area.z)**2;
      // Preserve all four bilinear neighbours at the edge of the clearing.
      const outer=area.radius+3;
      if(d2<outer*outer){
        const weight=1-T.MathUtils.smoothstep(Math.sqrt(d2),area.radius+Math.SQRT2,outer);
        const source=((z & mask)*span + (x & mask))*4;
        for(let c=0;c<4;c++)data[i+c]=Math.round(lerp(data[i+c],samples[source+c],weight));
      }
    }
  }

  update(x: number, z: number) {
    const left = x-span/2, bottom = z-span/2;
    for (let j=bottom; j<bottom+span; j++) {
      if (j<this.bottom || j>=this.bottom+span) {
        for (let i=left; i<left+span; i++) this.write(i,j);
      } else {
        for (let i=left; i<Math.min(left+span,this.left); i++) this.write(i,j);
        for (let i=Math.max(left,this.left+span); i<left+span; i++) this.write(i,j);
      }
    }
    this.left = left;
    this.bottom = bottom;
    this.texture.needsUpdate = true;
  }

  override sample(x:number,z:number,out:T.Vector4){
    if(x>=this.left && x<this.left+span-1 && z>=this.bottom && z<this.bottom+span-1)
      return sampleTexel(this.data,span,x,z,out);
    return super.sample(x,z,out);
  }
}

// Water settles between clods. These parameters are shared by the offline
// material/horizon bake and the live parallax and normal calculations.
export const mudLevel = .25, mudFill = .78;
function tile(pixels: Uint8Array, size=texels, format:T.PixelFormat=T.RGBAFormat) {
  const texture = new T.DataTexture(pixels,size,size,format);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function makeDetail() {
  const {bed,slopes,shale,patches}=soilBytes();
  return {bed:tile(bed),slopes:tile(slopes),shale:tile(shale),patches:tile(patches,patchSize)};
}

// Calibrate against the clumps in the reference: cool fescue, deep meadow
// green and yellow-green blades; worn ground keeps ochre tips and pale thatch.
// The colors below are linear reflectances, before sky and sun illumination.
// The sole of a boot: how hard each part of it presses, and what it pushes up.
export const soleShader = /* glsl */`
// The toe and outside edge carry weight through the stride. The inside arch
// barely meets the soil, and a separate block heel cuts in at the back.
vec2 soleProfile(vec2 p,float grain,float looseSoil) {
  float arch=exp(-15.*(p.y+.18)*(p.y+.18));
  float center=.19*arch-.10*smoothstep(.25,.83,p.y);
  vec2 fore=vec2((p.x-center)/(.76-.26*arch),(p.y-.17)/.70);
  float toe=length(fore)-1.;
  vec2 h=abs(p-vec2(.035,-.59))-vec2(.31,.105);
  float heel=(length(max(h,0.))+min(max(h.x,h.y),0.)-.216)/.44;
  float edge=min(toe,heel)+.19*(grain-.5);
  const float bevel=.29;
  float contact=1.-smoothstep(-bevel*1.4,bevel,edge);
  float heelBreast=1.-smoothstep(.024,.105,abs(p.y+.27));
  float flex=p.y-.29+.10*p.x+.12*p.x*p.x;
  float crease=1.-smoothstep(.018,.085,abs(flex));
  float pressure=contact*(1.-.72*arch*(1.-smoothstep(-.08,.53,p.x)))
                  *(1.-.48*heelBreast)*(1.-.14*crease);
  // Push up clods ahead of the toe and beside the heel. The rim thins out
  // along the instep where little weight was applied.
  float rim=(1.-smoothstep(.01,.17+bevel+.10*looseSoil,abs(edge-.10-.055*looseSoil)))
             *(.40+.34*smoothstep(-.25,.75,p.y)+.28*grain)*(1.-.66*heelBreast);
  return vec2(pressure,rim);
}
`;
export const grassPigmentShader = yearShader + /* glsl */`
vec3 grassPigment(vec2 stand, float blade) {
  vec3 fescue=vec3(.075,.126,.058), meadow=vec3(.043,.111,.023), olive=vec3(.142,.157,.050);
  vec3 living=mix(fescue,meadow,smoothstep(.13,.38,stand.y));
  living=mix(living,olive,smoothstep(.39,.66,stand.y));
  vec3 thatch=mix(vec3(.150,.091,.046),vec3(.275,.207,.122),blade), worn=vec3(.155,.146,.060);
  if(yearLook.x+yearLook.y>0.) {
    // Cool and dewy in spring, olive and rust in autumn.
    float family=smoothstep(.13,.66,stand.y);
    living=mix(living,mix(vec3(.058,.144,.060),vec3(.133,.181,.082),family),yearLook.x);
    living=mix(living,mix(vec3(.098,.100,.030),vec3(.205,.125,.036),family),yearLook.y);
    thatch=mix(thatch,mix(vec3(.080,.095,.032),vec3(.170,.200,.070),blade),.42*yearLook.x);
    thatch=mix(thatch,mix(vec3(.135,.062,.026),vec3(.300,.165,.066),blade),.80*yearLook.y);
    worn=mix(mix(worn,vec3(.133,.181,.082),.6*yearLook.x),vec3(.185,.115,.036),yearLook.y);
  }
  float vigor=stand.x+.19*(blade-.5);
  vec3 faded=mix(thatch,worn,smoothstep(.24,.49,vigor));
  return mix(faded,living,smoothstep(.38,.59,vigor))*mix(.73,1.13,blade);
}
`;

// Use the same packed map and calibration for the ground, standing tufts
// and surface sampling. The world field shifts the local pattern as it repeats.
const patchGLSL = /* glsl */`
uniform sampler2D groundPatches;
vec3 patchMix(vec2 pos,vec4 field) {
  vec2 uv=pos/${patchPeriod}. + field.b*vec2(${patchWarp[0]},${patchWarp[1]}) + field.a*vec2(${patchWarp[2]},${patchWarp[3]});
  vec3 clump=texture2D(groundPatches,uv).rgb;
  float vigor=${vigorBase}+dot(vec4(clump.r-.5,field.b-.5,field.r-.43,field.a-.5),vec4(${vigorGain.join(",")}));
  return clamp(vec3(vigor,.5+${familyGain}*(clump.g-.5),clump.b),0.,1.);
}
`;

// Broken earth is the ground itself, with its own relief on top. In the state
// are how far the hairlines have run, how far it has broken, how much of that
// still stands, and how wide the cracks still are.
export const ruptureShader = /* glsl */`
uniform sampler2D ruptureMap;
uniform vec4 ruptureState;
uniform vec4 rupturePlace; // where, and the cosine and the sine of its turn
vec2 ruptureLocal(vec2 p) { p-=rupturePlace.xy; return vec2(rupturePlace.z*p.x+rupturePlace.w*p.y,-rupturePlace.w*p.x+rupturePlace.z*p.y); }
vec2 ruptureTurned(vec2 p) { return vec2(rupturePlace.z*p.x-rupturePlace.w*p.y,rupturePlace.w*p.x+rupturePlace.z*p.y); }
// How high it stands, how deep the crack is here, how bare the soil, and how far inside a crack.
vec4 ruptureAt(vec2 p) {
  vec4 m=texture2D(ruptureMap,p/${patternSpan.toFixed(1)}+.5);
  float r=length(p);
  float broke=1.-smoothstep(ruptureState.y-.8,ruptureState.y,r);
  float hair=(1.-smoothstep(ruptureState.x-1.6,ruptureState.x,r))*step(.004,m.b);
  float width=m.b*broke*ruptureState.w+hair*(1.-broke*(1.-ruptureState.w))*(.030+.21*m.b)*min(1.,ruptureState.w*4.);
  float inside=width<.004 ? 0. : 1.-smoothstep(.55*width,width+.012,m.g);
  float raised=m.r*broke*ruptureState.z;
  return vec4(raised,inside*(.02+1.7*width),max(m.a*broke*smoothstep(0.,.35,ruptureState.z),inside),inside*min(1.,.60+3.*width));
}
float ruptureHeight(vec2 p) { vec4 at=ruptureAt(p); return at.x-min(.22,at.y); }
float ruptureSun(vec2 p,vec3 sun) {
  float slope=sun.y/max(.12,length(sun.xz)), here=ruptureAt(p).x, lit=1.;
  vec2 way=vec2(rupturePlace.z*sun.x+rupturePlace.w*sun.z,-rupturePlace.w*sun.x+rupturePlace.z*sun.z)/max(.12,length(sun.xz));
  for(int i=1;i<=7;i++) {
    float along=.05*float(i)*(1.+.45*float(i));
    lit=min(lit,1.-smoothstep(.004,.05,ruptureAt(p+way*along).x-here-slope*along));
  }
  return mix(.12,1.,lit);
}
`;

const reliefShader = /* glsl */`
${grassPigmentShader}
${patchGLSL}
${rewardLampShader}
${daylightShader}
${shadowReceiver}
${fairyLightShader}
varying vec3 terrainWorld;
uniform vec3 fairyPosition;
uniform FairyLight fairies;
uniform vec2 undergrowth;
uniform vec2 understory;
uniform sampler2D groundCover,groundBed,groundSlopes,groundShale;
uniform sampler2D soilHorizon,turfHorizon,shaleHorizon,mudHorizon,mudMaterial;
const mat2 shaleTurn=mat2(.8,.6,-.6,.8);
const float bedPeriod=${bedPeriod}, shalePeriod=${shalePeriod}, heightRange=${heightRange};

struct GroundUV {
  vec2 bed, shale, bedDx, bedDy, shaleDx, shaleDy;
};
vec2 shaleOffset(vec2 offset) { return shaleTurn*offset/shalePeriod; }
vec4 bedAt(GroundUV uv,vec2 offset) {
  return textureGrad(groundBed,uv.bed+offset/bedPeriod,uv.bedDx,uv.bedDy);
}
vec4 shaleAt(GroundUV uv,vec2 offset) {
  return textureGrad(groundShale,uv.shale+shaleOffset(offset),uv.shaleDx,uv.shaleDy);
}
float reliefHeight(vec4 bed,vec4 shale,float turf,float stones,float damp) {
  float wetBed=bed.b+damp*${mudFill}*max(0.,${mudLevel}-bed.b);
  return (mix(wetBed,bed.a,turf)+shale.g*stones)*heightRange;
}
float heightAt(GroundUV uv,vec2 offset,float turf,float stones,float damp) {
  return reliefHeight(bedAt(uv,offset),shaleAt(uv,offset),turf,stones,damp);
}

// March from above the tallest chips down to the walking plane. Interpolate
// the crossing between layers so orbiting the camera doesn't reveal steps.
vec2 parallax(GroundUV uv,vec2 ray,float turf,float stones,float damp) {
  float top=.086+.074*stones, stepHeight=top*.25, previousGap=stepHeight;
  for(int i=1;i<=4;i++) {
    float level=top-float(i)*stepHeight;
    float gap=level-heightAt(uv,ray*level,turf,stones,damp);
    if(gap<=0.) return ray*(level+stepHeight*(-gap)/max(.0001,previousGap-gap));
    previousGap=gap;
  }
  return vec2(0.);
}

${horizonShader}
#ifdef BOOT_IMPRINT
varying vec2 imprintUV,skidCaps;
varying float imprintStrength,markSize;
${soleShader}// The tip presses a circular bowl into the bed. Grain breaks up the rim.
vec2 divotProfile(vec2 p,float grain) {
  float r=length(p)+.15*(grain-.5);
  float bowl=.78*(1.-smoothstep(.30,.95,r))+.22*(1.-smoothstep(.04,.31,r));
  float lip=(1.-smoothstep(.025,.27,abs(r-.96)))*(.54+.61*grain);
  return vec2(bowl,lip);
}
// A moving sole scours parallel flutes and rolls up earth along either side.
vec2 skidProfile(vec2 p,float grain,float halfLength){
  float across=p.x+.12*(grain-.5);
  vec2 taper=skidCaps*max(vec2(0.),1.-vec2(p.y,1.-p.y)*2.*halfLength/.11);
  float end=max(taper.x,taper.y);
  float r=length(vec2(across,end));
  float grooves=.82+.18*cos(17.*across+1.8*grain);
  float bed=(1.-smoothstep(.62,1.,r))*grooves;
  float rim=(1.-smoothstep(.015,.27,abs(abs(across)-.94)))*(1.-smoothstep(.2,1.,end));
  return vec2(bed,rim*(.44+.66*grain));
}
vec2 reliefGradient(float height,vec2 pos) {
  vec2 dx=dFdx(pos), dy=dFdy(pos);
  float det=dx.x*dy.y-dx.y*dy.x;
  vec2 rise=vec2(dFdx(height),dFdy(height));
  if(abs(det)<1e-11) return vec2(0.);
  return clamp(vec2(dy.y*rise.x-dx.y*rise.y,dx.x*rise.y-dy.x*rise.x)/det,-1.6,1.6);
}
#endif
#ifdef RUPTURE
${ruptureShader}
#endif
// Where rain gathers: a few crooked puddles in every few metres.
float hollowAt(vec2 p){
  vec2 cell=floor(p),f=p-cell;
  f=f*f*(3.-2.*f);
  return mix(mix(dropHash(cell).x,dropHash(cell+vec2(1.,0.)).x,f.x),mix(dropHash(cell+vec2(0.,1.)).x,dropHash(cell+1.).x,f.x),f.y);
}
vec3 groundColor() {
  vec2 pos=terrainWorld.xz;
#ifdef RUPTURE
  vec2 torn=ruptureLocal(pos);
  vec4 broken=ruptureAt(torn);
  float reach=max(.032,.8*max(length(dFdx(pos)),length(dFdy(pos))));
  vec2 tilt=vec2(ruptureHeight(torn+vec2(reach,0.))-ruptureHeight(torn-vec2(reach,0.)),
                 ruptureHeight(torn+vec2(0.,reach))-ruptureHeight(torn-vec2(0.,reach)))/(2.*reach);
  if(broken.x+broken.y+broken.z<.004 && dot(tilt,tilt)<.0004)discard;
  tilt=ruptureTurned(clamp(tilt,-1.7,1.7));
#endif
  yearAt(pos,0.);
  vec4 field=texture2D(groundCover,(pos+.5)/${span}.);
  GroundUV uv;
  uv.bed=pos/bedPeriod+field.b*vec2(.19,-.13);
  uv.shale=shaleOffset(pos)+field.bb*.17;
  uv.bedDx=dFdx(uv.bed); uv.bedDy=dFdy(uv.bed);
  uv.shaleDx=dFdx(uv.shale); uv.shaleDy=dFdy(uv.shale);
  float grain=bedAt(uv,vec2(0.)).r;
  vec3 stand=patchMix(pos,field);
  float deposit=smoothstep(${gravelEdges.join(",")},field.g+(grain-.5)*.18);
  float gravel=deposit*stand.z;
  float turf=smoothstep(${turfEdges.join(",")},field.r+${springTurf}*yearLook.x-deposit*.13-gravel*${turfSpread}+(grain-.5)*.24+${turfBoost}*(stand.x-.5));
  float stones=smoothstep(${shaleEdges.join(",")},field.g+(grain-.5)*.16)*(1.-.89*turf)*stand.z;
  float damp=smoothstep(.45,.68,field.a + .13*(.5-grain))*(1.-.72*gravel);
  damp=min(1.,damp+.22*yearLook.x*(1.-gravel)*(1.-turf));
  // Rain soaks the bare earth, and the hollows first.
  float rainy=daylight.wet;
  damp=max(damp,rainy*(1.-.6*gravel)*smoothstep(-.2,.55,rainy-.35+.6*field.a));
  vec3 view=cameraPosition-terrainWorld;
  float footprint=max(length(dFdx(pos)),length(dFdy(pos)));
  float resolved=1.-smoothstep(.045,.14,footprint);
  vec2 ray=view.xz/max(.01,max(view.y,.48*length(view.xz))) * resolved;
  vec2 offset=vec2(0.);
  if(resolved>.015) offset=parallax(uv,ray,turf,stones,damp);

  vec4 shale=shaleAt(uv,offset);
  float rock=smoothstep(${stoneHeight.join(",")},shale.g*heightRange*stones)*stones;
#ifdef BOOT_IMPRINT
  float looseSoil=(1.-damp)*(1.-turf)*(1.-gravel);
  vec2 mark=markSize>0. ? divotProfile(imprintUV,grain) : markSize<0.
    ? skidProfile(imprintUV,grain,-markSize) : soleProfile(imprintUV,grain,looseSoil);
  float yielding=(1.-rock)*(1.-.78*gravel);
  // Surface scuffs remain legible on shale, where the stone yields very little.
  float scuff=mark.x*imprintStrength*(markSize!=0. ? 1. : 1.9);
  float load=imprintStrength*yielding;
  float press=mark.x*load, ridge=mark.y*load;
  float soilDepth=mix(.070,.074,damp);
  float cutDepth=mix(soilDepth,.042,turf), lipHeight=mix(.013,.003,turf)+.012*looseSoil;
  if(markSize>0.){
    cutDepth=markSize*mix(.68,.52,turf);
    lipHeight=markSize*(.115+.10*looseSoil);
  }else if(markSize<0.){
    cutDepth=mix(.092,.05,turf);
    lipHeight=.033+.022*looseSoil;
  }
  float depression=ridge*lipHeight-press*cutDepth;
  // The rim screens some sky from the floor. Its apparent height is the
  // depth divided by the approximate distance to undisturbed ground.
  float rimSlope=max(0.,-depression)/max(.072,.72*markSize);
  vec2 bootSlope=reliefGradient(depression,pos);
  if(max(mark.x,mark.y)<.002)discard;
  // Move the actual grains/blades down the camera ray; the chips stay in place.
  offset+=ray*depression;
#endif
#ifdef RUPTURE
  offset-=ray*min(.30,broken.y);
#endif
  vec4 bed=bedAt(uv,offset);
  vec4 grad=textureGrad(groundSlopes,uv.bed+offset/bedPeriod,uv.bedDx,uv.bedDy);
  vec2 bedUV=uv.bed+offset/bedPeriod;
  vec2 mud=textureGrad(mudMaterial,bedUV,uv.bedDx,uv.bedDy).rg;
  vec2 soilSlope=(grad.rg-.5)*(1.-damp*${mudFill}*(1.-smoothstep(${mudLevel}-.02,${mudLevel}+.02,bed.b)));
  vec2 slope=mix(soilSlope,grad.ba-.5,turf);
  slope+=transpose(shaleTurn)*(shale.ba-.5)*stones;
  slope *= ${(2*slopeRange).toFixed(1)};
#ifdef BOOT_IMPRINT
  // Compacted grains and bent grass blades present a smoother surface.
  slope=slope*(1.-press*mix(.42,.78,turf))+bootSlope;
#endif
#ifdef RUPTURE
  slope+=tilt;
#endif
  vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
  vec3 soil=mix(vec3(.021,.009,.005),vec3(.13,.068,.037),bed.r*bed.r*1.65);
  // Spring rain has soaked it.
  soil*=(1.-.28*yearLook.x)*(1.-.34*rainy);
  soil*=mix(vec3(1.),mud.r*vec3(.97,.91,.87),damp);
  // bed.g carries the variation painted by each procedural blade stroke.
  float bladeTone=clamp(1.27*bed.g+.32*(bed.a-bed.b),0.,1.);
  vec3 grass=grassPigment(stand.xy,bladeTone);
#ifdef BOOT_IMPRINT
  grass*=1.+press*.19;
  // Loose, dry grains scatter light on the raised lip. The recessed soil
  // retains its own color and grain as the light moves across the trail.
  soil*=1.+ridge*(.19+looseSoil*(.34+.55*bed.r))-press*(.025+.045*damp);
  if(markSize!=0.)soil*=1.+.28*ridge-.28*press;
#endif
#ifdef RUPTURE
  // Fresh earth from below the dry skin.
  soil*=mix(1.,.50+.62*bed.r,broken.z);
#endif
  vec3 gravelBed=vec3(.059,.051,.040)*(.47+bed.r);
  // The blade channel is zero on bare soil, including gaps inside a grass patch.
  float leafy=smoothstep(.37,.66,stand.x);
  float bladeCover=turf*mix(min(1.,bed.g*1.12),smoothstep(.015,.38,bed.g),leafy);
#ifdef BOOT_IMPRINT
  // Parting the thatch exposes small gaps of soil between compressed blades.
  bladeCover*=1.-clamp(press*(markSize!=0. ? .87 : .12+.24*(1.-bladeTone)),0.,1.);
#endif
#ifdef RUPTURE
  bladeCover*=1.-broken.z;
#endif
  // Under standing blades lies shaded thatch. Where they fade out in the
  // distance, the painted ones take over again.
  float under=1.-smoothstep(${lawnRange.fade.toFixed(1)},${lawnRange.end.toFixed(1)},distance(pos,undergrowth));
  grass=mix(grass,grass*.62+soil*.40,under);
  // Pebbles sit in the earth. Fine gravel stains it between the chips.
  vec3 color=mix(mix(soil,gravelBed,gravel*(.32+.50*bed.r)),grass,bladeCover);
  color=mix(color,mix(vec3(.048,.040,.032),vec3(.20,.18,.15),shale.r)*(1.-.42*rainy),rock);

#ifdef BOOT_IMPRINT
  color+=vec3(.054,.042,.029)*scuff*(rock+.42*gravel*(1.-rock));
#endif
  vec3 sun=daylight.direction;
  vec4 soilSky=mix(textureGrad(soilHorizon,bedUV,uv.bedDx,uv.bedDy),
                   textureGrad(mudHorizon,bedUV,uv.bedDx,uv.bedDy),damp);
  vec4 horizon=mix(soilSky,
                   textureGrad(turfHorizon,bedUV,uv.bedDx,uv.bedDy),turf);
  vec4 chips=textureGrad(shaleHorizon,uv.shale+shaleOffset(offset),uv.shaleDx,uv.shaleDy)*stones;
  float bedAngle=dot(horizon,horizonWeights(sun.xz));
  float chipAngle=dot(chips,horizonWeights(shaleTurn*sun.xz));
  float obstruction=max(bedAngle,chipAngle);
  float elevation=asin(clamp(sun.y,0.,1.))*.63662;
  float softness=.035+.10*daylight.diffusion;
  float localSun=mix(.20,1.,smoothstep(-softness,softness,elevation-obstruction));
  // Preserve integrated crevice shade once individual blades become subpixel.
  float openSky=1.-min(.49,.36*dot(horizon,vec4(1.))+.29*dot(chips,vec4(1.)));
#ifdef BOOT_IMPRINT
  openSky/=1.+rimSlope*rimSlope;
  float sunSlope=sun.y/max(.1,length(sun.xz));
  localSun*=1.-.52*smoothstep(sunSlope,sunSlope+.40,rimSlope);
#endif
#ifdef RUPTURE
  under*=1.-broken.z;
  // Little sky reaches down a crack. Its walls and the raised turf hide the sun.
  openSky*=mix(1.,.10,broken.w);
  localSun*=(1.-.94*broken.w)*ruptureSun(torn,sun);
#endif
  if(under>0.){
    // What the blades overhead let through, from their own light bake.
    vec2 through=mix(vec2(1.),mix(vec2(.12+.22*daylight.diffusion,.30),vec2(1.),understory),under*turf*leafy);
    localSun*=through.x;openSky*=through.y;
  }
  float sunVisibility=localSun*projectedKeyVisibility();
  float ndl=dot(normal,sun);
  float direct=skyDiffuse(ndl)*sunVisibility;
  vec3 light=(daylight.ambient*openSky+daylight.direct*direct)*(.81+.36*field.b)
    +fairyIrradiance(fairyPosition-terrainWorld,normal);
  if(fairies.amber.y>-900.)light+=amberIrradiance(fairies.amber-terrainWorld,normal);
  // Light slanting out from the fairy picks out the relief it lands on.
  if(fairies.halo.z>0.){
    vec2 from=terrainWorld.xz-fairies.halo.xy;
    vec3 ray=normalize(vec3(-from.x,1.05,-from.y));
    light+=haloIrradiance(fairies.halo,fairies.bend,from,terrainWorld.y)*(.30+1.05*max(0.,dot(normal,ray)));
  }
  if(fairies.beacon.z>0.){
    vec3 ray=normalize(vec3(fairies.course.x,1.05,fairies.course.y));
    light+=beaconIrradiance(fairies.beacon,fairies.course,terrainWorld.xz-fairies.beacon.xy,terrainWorld.y)*(.30+1.05*max(0.,dot(normal,ray)));
  }
  if(lampSource.w>0.){
    vec4 lamp=lampAt(terrainWorld);
    light+=lampColor*lamp.w*max(0.,dot(normal,lamp.xyz))*.31831;
  }
  vec3 halfLight=normalize(sun+normalize(view));
  float glint=pow(max(0.,dot(normal,halfLight)),24.)*rock*.065*direct;
  // A thin film in the low spots reflects the moving sky. Raised grit
  // interrupts the sheen even inside a dark patch.
  float film=damp*mud.g*(1.-bladeCover)*(1.-rock);
#ifdef BOOT_IMPRINT
  film+=damp*press*(1.-bladeCover)*(1.-film)*.38;
#endif
  float pool=0.;
  if(rainy>0.){
    // Water stands where the earth is low, and drops ring in it.
    float hollow=.62*hollowAt(pos*.62+3.7)+.38*hollowAt(pos*1.7+field.b)+.16*(field.a-.5)+.13*(.5-bed.r)-.9*(1.-rainy)*.3;
    pool=(1.-bladeCover)*(1.-rock)*(1.-.5*gravel)*smoothstep(.60,.645,hollow)*smoothstep(.1,.6,rainy);
    film=max(film,.62*rainy*(1.-bladeCover)*(1.-.4*gravel));
    // The mud at its edge is the darkest.
    color*=1.-.30*rainy*smoothstep(.52,.60,hollow)*(1.-bladeCover);
    film=max(film,pool);
    vec2 rings=daylight.rain>0. && pool>.05 ? .30*rainRings(pos) : vec2(0.);
    normal=normalize(mix(normal,vec3(-rings.x,1.,-rings.y),.92*pool));
  }
  vec3 eye=normalize(view);
  float grazing=1.-max(0.,dot(normal,eye));
  vec3 reflected=reflect(-eye,normal);
  vec3 sky=mix(horizonLight(reflected),daylight.zenith,smoothstep(0.,.8,reflected.y));
  float fresnel=.012+.18*pow(grazing,5.)+.30*pool+.045*rainy*(1.-pool);
  if(rainy>0.){
    sky=mix(sky,max(sky,daylight.ambient*.9),rainy);
    // Torn clouds stand in the puddles, and drift with the view.
    if(pool>0.)sky*=mix(1.,.55+.85*hollowAt(pos*.45+2.6*reflected.xz+.06*daylight.seconds),pool);
  }
  float highlight=pow(max(0.,dot(normal,halfLight)),mix(26.,63.,mud.g));
  float backlit=daylight.twilight*bladeCover*bladeTone*sunVisibility*(.08+.18*max(0.,ndl));
  vec3 seen=grass*daylight.direct*backlit+color*light+daylight.direct*glint
    + film*(sky*(fresnel*openSky)+daylight.direct*(.11*highlight*direct));
  ${trial(/* glsl */`
  if(daylight.dew>0.){
    // Single wet grains, each of which faces its own way.
    vec2 grain=floor(pos*85.);
    float facet=dropHash(grain+floor(eye.xz*30.)).x;
    seen+=daylight.dew*daylight.direct*sunVisibility*smoothstep(.9965,.9998,facet)*(1.-bladeCover)*(.35+.65*damp)*1.5*(1.-smoothstep(.012,.035,footprint));
  }`)}
#ifdef RUPTURE
  // Whatever light finds its way down a crack does not come back up.
  seen*=1.-.80*broken.w;
#endif
  if(rainy>0.)seen+=rainy*rock*(sky*(.035+.25*pow(grazing,4.))+daylight.direct*direct*.16*pow(max(0.,dot(normal,halfLight)),40.));
  return seen;
}
`;

export function groundSurface(seed: number, fairyPosition=new T.Vector3(0,-1000,0), hatch=new T.Vector4(0,0,0,0)) {
  const cover = new GroundCover(seed), detail = makeDetail();
  const horizons=["soil","turf","shale","mud"].map(name=>tile(bakedBytes(name,4*horizonSize*horizonSize),horizonSize));
  const mudMaterial=tile(bakedBytes("mud-material",2*horizonSize*horizonSize),horizonSize,T.RGFormat);
  const lampUniforms=rewardLampUniforms();
  // Standing blades cover the turf around this point.
  // Understory holds the sun and the sky that reach the soil between them.
  const undergrowth=new T.Vector2(), understory=new T.Vector2(1,1);
  const material = new T.MeshBasicMaterial();
  material.customProgramCacheKey = () => "ground-relief-v13";
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,lampUniforms,{...yearUniforms,undergrowth:{value:undergrowth},understory:{value:understory},daylight:dayNight.uniform,
      liftOpening:{value:hatch},fairyPosition:{value:fairyPosition},fairies:fairyLight,
      groundCover:{value:cover.texture},groundPatches:{value:detail.patches},groundBed:{value:detail.bed},
      soilHorizon:{value:horizons[0]},turfHorizon:{value:horizons[1]},shaleHorizon:{value:horizons[2]},
      mudHorizon:{value:horizons[3]},mudMaterial:{value:mudMaterial},
      groundSlopes:{value:detail.slopes},groundShale:{value:detail.shale},
    });
    shader.vertexShader = 'varying vec3 terrainWorld;\n' + daylightShader + browShader + shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
      // The plane lies on its back. Marks in the soil are never that far away.
      #ifndef USE_INSTANCING
        transformed.z-=fallAway((modelMatrix*vec4(transformed,1.)).xz);
      #endif`).replace(
      '#include <worldpos_vertex>', `#include <worldpos_vertex>
      vec4 groundPoint=vec4(transformed,1.);
      #ifdef USE_INSTANCING
        groundPoint=instanceMatrix*groundPoint;
      #endif
      terrainWorld=(modelMatrix*groundPoint).xyz;`);
    shader.fragmentShader = 'uniform vec4 liftOpening;\n' + reliefShader + shader.fragmentShader.replace('void main() {',
      'void main() { if(liftOpening.w>0. && distance(terrainWorld.xz,liftOpening.xy)<liftOpening.z) discard;').replace(
      '#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= groundColor();');
  };
  material.addEventListener("dispose",()=>{
    horizons.forEach(texture=>texture.dispose());
    mudMaterial.dispose(); detail.bed.dispose(); detail.slopes.dispose(); detail.shale.dispose(); cover.texture.dispose();
  });
  const {samplePatches,sampleSurface}=soilSampler(cover);
  return { material, cover, undergrowth, understory, samplePatches, sampleSurface, lampUniforms };
}
