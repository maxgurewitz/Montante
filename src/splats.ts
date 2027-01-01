import { frontShader, frontUniforms } from "./solidFront";
import { baked } from "./baked";
import { decayShader, decayUniforms } from "./decaySurface";
import { dayNight, daylightShader } from "./dayNight";
import { bodyShadeVertex } from "./bodyShade";
import { cloudShader, cloudUniforms, fighterLightShader } from "./cloudLight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { killFlash, unaccented, killGrade } from "./killFlash";
import * as THREE from "three";
import { enemyAtlas } from "./enemyAtlases";
import { woundCapacity } from "./enemyWounds";
import { nearWounds, woundShader } from "./woundShader";
import { sleeveBendShader } from "./sleeveBend";
import { fighterInjuryShader } from "./fighterInjuries";
import { elderMaterial, elderLighting } from "./centipedeSurface";
import { cyclopsLighting, looseFlesh, cyclopsMaterial } from "./cyclopsSurface";
import { folkSplatAttributes, folkSplatVaryings, folkSplatVertex } from "./folkSplats";
import { solidSkinShader, solidVaryings } from "./solidSkin";
import { folkLighting, folkMaterial } from "./folkSurface";
import { grainOf, hornAttribute, type HornGrain, hornLighting, hornMaterial, hornShine, hornVertex } from "./hornSurface";
import { clayShader, clayVaryings } from "./claySkin";
import { minotaurMaterial } from "./minotaurSurface";
import { chimeraEyeShader } from "./chimeraEyes";
import { seasonShader, yearShader } from "./season";
import { treeShading } from "./treeSurface";
import { rewardLampShader } from "./rewardLamp";
import { liftLighting } from "./liftLighting";
import { greatsword, swordPoint } from "./greatsword";
import steelFinishUrl from "./steel-finish.webp?url";

let ironSampler: THREE.IUniform<THREE.Texture> | undefined;
function plateFinishSampler() {
  if (ironSampler) return ironSampler;
  const neutral=new THREE.DataTexture(new Uint8Array([128,128,128,255]),1,1);
  neutral.needsUpdate=true;
  const sampler={value:neutral as THREE.Texture};
  ironSampler=sampler;
  if (typeof document!=="undefined"){
    new THREE.TextureLoader().load(steelFinishUrl, texture=>{
      texture.wrapS=texture.wrapT=THREE.MirroredRepeatWrapping;
      texture.anisotropy=4;
      sampler.value=texture;
      neutral.dispose();
    });
  }
  return sampler;
}

export type Splat = {
  p: [number, number, number];
  s: [number, number, number];
  c: THREE.ColorRepresentation;
  q?: THREE.Quaternion;
  m?: number;
  rough?: number;
  fiber?: boolean;
  plume?: {root:[number,number,number]; shaft:[number,number,number]};
  rewardChart?: [number, number, number];
  clothFootprint?: [number, number];
  parentWeight?: number;
  parentSlope?: [number,number];
  // Horn, a tooth or a claw: the way it grows, and how near the tip (hornSurface.ts).
  horn?: HornGrain;
  plate?: {bend: [number, number, number]; edge: [number, number, number]};
  hairGuide?: [number, number];
  // A corner of a closed skin: how open it lies, where it is in the painted
  // study with how much of that shows, and on the first corner the triangles.
  // See claySkin.ts.
  clay?: { open: number; study?: [number, number, number, number]; fan?: Splat[] };
  skin?: "face" | "undercoat" | "scales" | "chin" | "eye" | "orbit" | "mouth" | "plume";
};

function beastTextures() {
  return {
    guardHair: enemyAtlas("./guard-hair.webp"),
    beastHide: enemyAtlas("./beast-hide.webp"),
    beastFront: enemyAtlas("./beast-front.webp"),
    headScale: { value: new THREE.Vector3(1, 1, 1) },
    faceSpec: { value: new THREE.Vector4() },
  };
}

export const brazierCenters = Array.from(
  { length: 4 },
  () => new THREE.Vector3(0, -1000, 0),
);

export function setSplatBrazierLights(
  fires: readonly THREE.Vector2[],
  height: number,
) {
  brazierCenters.forEach((center, i) => {
    const fire = fires[i];
    if (fire) center.set(fire.x, height, fire.y);
    else center.set(0, -1000, 0);
  });
}

// The quad encloses the perspective projection of the oriented covariance
// ellipsoid. Its corners are not samples and never define the visible shape.
export const splatVertexShader = /* glsl */ `
#ifdef CLAY_SKIN
${clayShader}
#elif defined(SOLID_SKIN)
${solidSkinShader}
#else
#ifdef LIFT_OCCUPANT
uniform mat4 worldToLift;
flat varying float cabinLight;
${liftLighting}
#endif
#ifdef SWORD_BLADE
uniform float bladeStretch;
#endif
#ifdef CUT_SECTION
uniform vec4 cutPlane;
#endif
#if defined(ENEMY_WOUNDS) && !defined(PLANAR_SHADOW)
uniform vec4 cutCenters[${woundCapacity}], cutAxes[${woundCapacity}], cutWidths[${woundCapacity}];
flat varying int woundNear;
#endif
#ifdef TREE_FLEX
uniform vec4 treeFlex;
#endif
#if defined(TREE_BOTANY) || (defined(PLANAR_SHADOW) && defined(TREE_FLEX))
${seasonShader}
${yearShader}
#endif
#ifdef TREE_BOTANY
#ifdef TREE_TRANSFER
attribute vec4 skyTransfer;
flat varying vec4 treeExposure;
#endif
attribute vec4 treeSurface;
flat varying vec4 botany;
flat varying vec2 crownYear;    // spring and autumn in this crown
flat varying vec2 treeWinter;   // snow along this limb, and how bare the crown is
#endif
#ifdef CHIMERA_GAZE
uniform vec4 eyeRotation[2];
#endif
#ifdef LION_PAW
uniform vec2 pawLoad;
#endif
#ifdef HOUND_SKIN
attribute vec4 boneIds, boneWeights;
uniform mat4 houndPose[26];
#endif
#ifdef LION_LIMB
attribute vec4 coatChart;
uniform vec4 jointReturn;
flat varying vec4 hairUV;
#endif
attribute vec3 center;
attribute vec3 radii;
${folkSplatAttributes}
#ifdef PARENT_HINGE
attribute vec3 parentBind;
#endif
#if defined(PARENT_HINGE) || defined(SHOULDER_SKIN) || defined(FOREARM_SKIN) || defined(PANED_SLEEVE)
uniform vec4 garmentTurn;
#endif
#ifdef CYCLOPS_HIDE
attribute vec4 hideAt;       // where it was on him before he moved, and how open it lies
attribute vec4 jointFollow;  // which other joint pulls it, how much, and how fast that changes
uniform vec4 jointTurns[4];
uniform vec3 jointPivots[4];
uniform vec4 hideTurn;
uniform float forearmRoll;   // how far his hand has turned against the elbow
flat varying vec4 hideCenter;
flat varying vec4 hideRotation;
#endif
#ifdef LOOSE_FLESH
${looseFlesh}
#endif
#ifdef FOREARM_SKIN
uniform vec4 elbowRest,gripTurn;
uniform float gripRoll;
uniform vec3 gripCenter;
#endif
attribute vec4 rotation;
#ifdef CHIMERA_RAM
attribute vec3 ramMap;
flat varying vec3 ramSample;
#endif
#ifdef FITTED_STEEL
attribute vec3 plateBend;
attribute vec3 plateEdge;
flat varying vec3 bend, cutEdge;
#endif
attribute vec3 pigment;
attribute vec2 finish;
${hornAttribute}
uniform vec3 brazierCenters[4];
#ifdef FIGHTER_BLOOD
uniform vec4 bloodMarks[8];
flat varying int bloodNear; // a bit for each mark that reaches this splat
#endif

varying vec3 localPlane;
varying vec3 localRay;
varying mat3 inverseAxes;
varying vec3 baseColor;
varying vec2 cameraSlope;
flat varying vec4 emberLight;
flat varying vec2 materialFinish;
flat varying vec3 splatCenter;
#ifdef REWARD_SURFACE
flat varying vec3 textile;
#endif
flat varying vec3 splatRadii;
flat varying vec4 splatRotation;
varying float centerDepth;

#ifdef KEEPER_TEXTILE
attribute vec2 clothFootprint;
flat varying vec2 clothUVStep;
#endif
#if defined(REWARD_SURFACE) || defined(KEEPER_CLOTH) || defined(CHARTED_CLOTH)
attribute vec3 rewardChart;
#endif
${bodyShadeVertex}
vec3 rotateBy(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

#if defined(KEEPER_SLEEVE) || defined(KEEPER_HAND) || defined(SHOULDER_SKIN) || defined(FOREARM_SKIN) || defined(VULTURE_PLUMAGE) || defined(PANED_SLEEVE) || defined(CYCLOPS_HIDE) || defined(GRIZZLY_TONGUE) || defined(BENDING_BACK) || defined(FOLK_SPLAT)
vec4 followedBy(vec4 first,vec4 second){
  return vec4(second.w*first.xyz+first.w*second.xyz+cross(second.xyz,first.xyz),
              second.w*first.w-dot(second.xyz,first.xyz));
}
#endif
${sleeveBendShader}
#ifdef KEEPER_SLEEVE
uniform vec4 armOrient[3];
uniform vec3 armStart[3],armLengths;
// Ease the cloth around either elbow. The same circular cross-section
// continues across the joint when the arm folds or bears weight.
void poseSleeve(vec3 rest,inout vec3 p,inout vec4 q){
  float elbow=armLengths.x, next=elbow+armLengths.y;
  int link=rest.y<elbow?0:(rest.y<next?1:2);
  int bend=rest.y<(elbow+next)*.5?0:1;
  float at=bend==0?elbow:next;
  float halfWidth=bend==0?.132:.109;
  float local=rest.y-(link==0?0.:(link==1?elbow:next));
  vec4 turn=armOrient[link];
  vec3 axis=vec3(0.,1.,0.);
  vec3 spine=armStart[link]+rotateBy(turn,axis*local);
  vec3 crossSection=vec3(rest.x,0.,rest.z);
  if(abs(rest.y-at)<halfWidth){
    float t=.5+.5*(rest.y-at)/halfWidth;
    vec4 a=armOrient[bend],b=armOrient[bend+1];
    if(dot(a,b)<0.)b=-b;
    turn=normalize(mix(a,b,t));
    vec3 incoming=rotateBy(a,axis),outgoing=rotateBy(b,axis);
    spine=armStart[bend+1]+halfWidth*(outgoing*t*t-incoming*(1.-t)*(1.-t));
    // The inside compresses into folds; a straight or stretched sleeve lies flat.
    vec3 radial=crossSection/max(.001,length(crossSection));
    float gather=max(0.,dot(rotateBy(turn,radial),outgoing-incoming))*4.*t*(1.-t);
    float pleat=112.*(rest.y-at)+1.2*radial.z;
    crossSection*=1.+.075*gather*cos(pleat);
    spine+=rotateBy(turn,axis)*(.004*gather*sin(pleat));
  }
  p=spine+rotateBy(turn,crossSection);
  q=followedBy(q,turn);
}
#endif
#ifdef KEEPER_HAND
uniform float keeperGrip;
#endif
#ifdef CHIMERA_SERPENT
uniform vec3 tangentA,tangentB;
#endif
#if defined(CHIMERA_RAM_NECK) || defined(LION_SKIN) || defined(SHOULDER_SKIN) || defined(FOREARM_SKIN)
float smoothSlope(float lo,float hi,float x){
  float t=clamp((x-lo)/(hi-lo),0.,1.);
  return 6.*t*(1.-t)/(hi-lo);
}
#endif
#ifdef CHIMERA_RAM_NECK
uniform mat4 collarFrames[3];
uniform vec3 ramMount;
#endif
#ifdef CHIMERA_SPINE
uniform mat4 spineFrames[3];
#ifdef LION_SKIN
uniform mat4 limbFrames[4],bodyToSkin;
uniform vec3 bindOffset;
#endif
mat4 spineFrame(float z) {
  if(z<0.){
    float t=smoothstep(-.72,0.,z);
    return (1.-t)*spineFrames[0]+t*spineFrames[1];
  }
  float t=smoothstep(0.,.77,z);
  return (1.-t)*spineFrames[1]+t*spineFrames[2];
}
#endif
#ifdef FITTING_CLOAK
attribute vec3 folded_center, folded_radii;
attribute vec4 folded_rotation;
uniform mat4 heldCloth;
uniform vec4 heldTurn;
uniform float draped;
#endif
#if defined(CAPE_CLOTH) || defined(KEEPER_CLOTH)
uniform mat4 capeBones[40];
mat4 clothFrame(vec3 p){
  #ifdef KEEPER_CLOTH
    const int cols=8, rows=5;
    vec2 chart=clamp(rewardChart.xy,0.,1.);
    float freedom=smoothstep(.02,.30,chart.y);
  #elif defined(CHARTED_CLOTH)
    const int cols=5, rows=8;
    vec2 chart=rewardChart.xy;
    float freedom=smoothstep(.01,.12,chart.y);
  #else
    const int cols=5, rows=8;
    float t=clamp((.018-p.y)/1.14,0.,1.);
    vec2 chart=vec2(clamp(((p.x+.11*t*t)/(.18+.20*t)+1.)*.5,0.,1.),t);
    float freedom=smoothstep(.025,.23,-p.y);
  #endif
  vec2 uv=chart*vec2(cols-1,rows-1);
  ivec2 cell=min(ivec2(uv),ivec2(cols-2,rows-2));
  vec2 f=uv-vec2(cell);
  int i=cell.y*cols+cell.x;
  mat4 drape=(1.-f.y)*((1.-f.x)*capeBones[i]+f.x*capeBones[i+1])
    + f.y*((1.-f.x)*capeBones[i+cols]+f.x*capeBones[i+cols+1]);
  return (1.-freedom)*mat4(1.)+freedom*drape;
}
#endif
#if defined(REBUILT_CREATURE) || defined(VULTURE) || defined(JACKAL_COAT) || defined(VULTURE_PLUMAGE) || defined(GRIZZLY_COAT)
uniform vec3 furLag;
#endif
#ifdef GRIZZLY_TONGUE
// See grizzlyTongue.ts: the way of the tip to the side, up and out, its roll,
// and the curl of the last part.
uniform vec4 tongueReach;
uniform float tongueCurl;
#endif
#ifdef LIVING_FAT
// See grizzlyFlesh.ts. Each pad is a middle and one over its reach squared,
// where its fat has gone, and how fast that is going.
uniform vec3 coatOffset,furLoose,fatSag[LIVING_FAT],fatFlow[LIVING_FAT];
uniform vec4 fatPads[LIVING_FAT];
uniform int fatCount;
#endif
#ifdef BENDING_BACK
// Where two parts of the back meet their skin turns with both, more with the
// nearer one. For each joint: its place and half the length that bends, how far
// it is turned, and how far it has shifted. The last number says which side of
// the joint this skin is on: 0 behind it, 1 before it.
uniform vec4 backJoint[2],backShift[2];
uniform vec3 backTurn[2];
#endif
#ifdef VULTURE_PLUMAGE
attribute vec3 plumeRoot, plumeShaft;
#endif
#ifdef LION_MANE
attribute vec3 maneGuide;
uniform vec3 maneOffsets[96];
vec3 maneOffset(int joint){
  int a=int(floor(maneGuide.x))%12;
  int b=(a+1)%12;
  float w=fract(maneGuide.x);
  vec3 cheek=mix(maneOffsets[a*4+joint],maneOffsets[b*4+joint],w);
  vec3 nape=mix(maneOffsets[48+a*4+joint],maneOffsets[48+b*4+joint],w);
  return mix(cheek,nape,maneGuide.y);
}
#endif
#ifdef FLOWING_HAIR
attribute vec2 hairGuide;
attribute vec3 hairRestLink;
uniform sampler2D hairMantleDepth;
uniform vec3 hairOffsets[120];
#endif
#ifdef PLANAR_SHADOW
uniform vec2 shadowOrigin;
uniform float shadowSpan;
uniform vec2 shadowSlope;
varying vec2 disc;
#endif
#if (defined(GRIZZLY_COAT) || defined(BEAST_SURFACE)) && !defined(PLANAR_SHADOW)
uniform float coatPass;   // see coatLayer.ts
#endif
#if defined(REBUILT_CREATURE) || defined(VULTURE) || defined(JACKAL_COAT) || defined(GRIZZLY_COAT)
uniform float paintedLocks;
#endif
void main() {
  #if (defined(GRIZZLY_COAT) || defined(BEAST_SURFACE)) && !defined(PLANAR_SHADOW)
    // Feathers are solid but for their soft edge, so they take part in both.
    if(coatPass>0. && finish.x>=-8.5 && (coatPass>1.5)!=(finish.x==-1.)){gl_Position=vec4(2.,2.,2.,1.);return;}
  #endif
  #ifdef LION_LIMB
  hairUV=coatChart;
  #endif
  vec3 posed=center;
  vec3 size=radii;
  #if defined(PLANAR_SHADOW) && defined(TREE_FLEX)
    // A bare crown throws the shadow of its twigs only.
    if(snowCover>0. && finish.x<.8) {
      float bare=seasonTurn.w>0. ? smoothstep(0.,1.4,leafFallAge(modelMatrix[3].xz)-.9-5.*fract(sin(dot(center,vec3(12.99,78.23,37.72)))*437.585))
        : seasonTurn.w<0. ? winterPart(seasonAge(modelMatrix[3].xz)-.16*length(center-vec3(0.,.8,0.)),vec2(0.,1.),vec2(1.9,2.9)) : 1.;
      size*=mix(vec3(1.),vec3(.20,1.,.20),bare);
    }
  #endif
  vec4 posedRotation=rotation;
  #ifdef PARENT_HINGE
    vec4 undo=vec4(-garmentTurn.xyz,garmentTurn.w);
    float follow=parentBind.x;
    #ifdef FOLK_SPLAT
      // Halfway around the joint, rather than straight across it.
      if(undo.w<0.)undo=-undo;
      vec4 partTurn=normalize(mix(vec4(0.,0.,0.,1.),undo,follow));
      posed=rotateBy(partTurn,center);
      vec3 parentDelta=100.*(rotateBy(normalize(mix(vec4(0.,0.,0.,1.),undo,follow+.01)),center)-posed);
      posedRotation=followedBy(rotation,partTurn);
    #else
    vec3 parentDelta=rotateBy(undo,center)-center;
    posed+=follow*parentDelta;
    #endif
  #endif
  #ifdef CYCLOPS_HIDE
    // Skin near a joint takes a share of its turn, about the joint itself.
    // Whatever carries the skin on the far side works out the same place.
    vec3 rolled=center, hideShear=vec3(0.);
    #ifdef ROLLING_FOREARM
      float half_=.5*forearmRoll*(1.-smoothstep(-1.04,-.12,center.y));
      vec4 rolling=vec4(0.,sin(half_),0.,cos(half_));
      posed=rolled=rotateBy(rolling,center);
      posedRotation=followedBy(rotation,rolling);
    #endif
    if(jointFollow.y>0.) {
      int slot=int(jointFollow.x+.5);
      vec4 halfway=normalize(mix(vec4(0.,0.,0.,1.),jointTurns[slot],jointFollow.y));
      vec3 arm=rolled-jointPivots[slot];
      posed=jointPivots[slot]+rotateBy(halfway,arm);
      // The skin also shears here, as the share changes along it.
      vec4 further=normalize(mix(vec4(0.,0.,0.,1.),jointTurns[slot],jointFollow.y+.01));
      hideShear=100.*(rotateBy(further,arm)-rotateBy(halfway,arm));
      posedRotation=followedBy(posedRotation,halfway);
    }
    hideCenter=hideAt;
    hideRotation=followedBy(rotation,hideTurn);
  #endif
  #ifdef LOOSE_FLESH
    posed+=loosened(center);
  #endif
  #ifdef SHOULDER_SKIN
    // The deltoid originates on the shoulder girdle and inserts on the
    // humerus. Rotate between those frames through the top of the arm.
    vec4 socket=vec4(-garmentTurn.xyz,garmentTurn.w);
    if(socket.w<0.) socket=-socket;
    float shoulderWeight=smoothstep(-.046,.054,center.y);
    vec4 blend=mix(vec4(0.,0.,0.,1.),socket,shoulderWeight);
    vec4 shoulder=normalize(blend);
    posed=rotateBy(shoulder,center);
    posedRotation=followedBy(rotation,shoulder);
    vec3 shoulderShear=cross(2.*socket.xyz,posed)*smoothSlope(-.046,.054,center.y)/dot(blend,blend);
  #endif
  #ifdef FOREARM_SKIN
    // The wrist is a joint. Place it from the gripped palm, then run one
    // straight forearm from the elbow to that wrist. Pronation turns the
    // cross-sections about their centreline without bending the long bones.
    vec3 bindWrist=vec3(0.,-.275,gripCenter.z);
    vec3 wrist=gripCenter+rotateBy(gripTurn,bindWrist-gripCenter);
    vec3 from=normalize(bindWrist), to=normalize(wrist);
    vec4 aim=normalize(vec4(cross(from,to),1.+dot(from,to)));
    float t=center.y/bindWrist.y;
    float halfRoll=.5*gripRoll*smoothstep(.14,.94,t);
    vec4 roll=vec4(0.,sin(halfRoll),0.,cos(halfRoll));
    vec4 fore=followedBy(roll,aim);
    // Rotate the cross-section through the cuff. Blending two transformed
    // cross-sections directly pinches the wrist flat on a crossed grip.
    float hand=1.-smoothstep(-.293,-.254,center.y);
    vec4 palmTurn=dot(fore,gripTurn)<0. ? -gripTurn : gripTurn;
    vec4 cuffBlend=mix(fore,palmTurn,hand), cuff=normalize(cuffBlend);
    vec3 palmLine=gripCenter+rotateBy(palmTurn,t*bindWrist-gripCenter);
    vec3 radial=rotateBy(cuff,center-t*bindWrist);
    vec3 forearmPosition=mix(t*wrist,palmLine,hand)+radial;
    vec4 wristDelta=followedBy(vec4(-fore.xyz,fore.w),palmTurn);
    vec3 along=(mix(wrist,rotateBy(palmTurn,bindWrist),hand)-rotateBy(cuff,bindWrist)
      +cross(rotateBy(aim,vec3(0.,1.,0.)),radial)*(1.-hand)*gripRoll*smoothSlope(.14,.94,t))/bindWrist.y
      -(palmLine-t*wrist+cross(2.*wristDelta.xyz,radial)/dot(cuffBlend,cuffBlend))*smoothSlope(-.293,-.254,center.y);
    mat3 forearmAxes=mat3(rotateBy(cuff,vec3(1.,0.,0.)),
      rotateBy(cuff,vec3(0.,1.,0.))+along,rotateBy(cuff,vec3(0.,0.,1.)));

    vec3 jointAxis=rotateBy(vec4(-elbowRest.xyz,elbowRest.w),vec3(0.,1.,0.));
    float elbowHeight=dot(center,jointAxis);
    vec4 parentTurn=followedBy(elbowRest,vec4(-garmentTurn.xyz,garmentTurn.w));
    if(parentTurn.w<0.)parentTurn=-parentTurn;
    float elbow=smoothstep(-.066,.034,elbowHeight);
    vec4 blend=mix(vec4(0.,0.,0.,1.),parentTurn,elbow), joint=normalize(blend);
    posed=rotateBy(joint,mix(forearmPosition,center,elbow));
    mat3 turnAxes=mat3(rotateBy(joint,vec3(1.,0.,0.)),rotateBy(joint,vec3(0.,1.,0.)),rotateBy(joint,vec3(0.,0.,1.)));
    vec3 elbowGradient=jointAxis*smoothSlope(-.066,.034,elbowHeight);
    forearmAxes=turnAxes*((1.-elbow)*forearmAxes+elbow*mat3(1.))
      +outerProduct(rotateBy(joint,center-forearmPosition)+cross(2.*parentTurn.xyz,posed)/dot(blend,blend),elbowGradient);
    // The metal shell on a Gale Glove rides on the wrist as a single piece.
    if(finish.x>.4 && center.y>-.294){
      float halfTurn=.38*gripRoll;
      vec4 shell=followedBy(vec4(0.,sin(halfTurn),0.,cos(halfTurn)),aim);
      posed=wrist+rotateBy(shell,center-bindWrist);
      forearmAxes=mat3(rotateBy(shell,vec3(1.,0.,0.)),rotateBy(shell,vec3(0.,1.,0.)),rotateBy(shell,vec3(0.,0.,1.)));
    }
  #endif
  #ifdef PANED_SLEEVE
    SleevePose sleevePose=poseOfSleeve();
    posed=sleevePoint(center,sleevePose);
    #define GARMENT_POINT(p) sleevePoint(p,sleevePose)
  #endif
  #ifdef PAULDRON
    posed=pauldronPoint(center);
    #define GARMENT_POINT(p) pauldronPoint(p)
  #endif
  #ifdef KEEPER_SLEEVE
    poseSleeve(center,posed,posedRotation);
  #endif
  #ifdef KEEPER_HAND
    float finger=max(0.,center.z-.075);
    float curl=keeperGrip*1.63*smoothstep(.0,.095,finger);
    vec4 turn=vec4(sin(curl*.5),0.,0.,cos(curl*.5));
    posed.xyz+=rotateBy(turn,vec3(0.,center.y,finger))-vec3(0.,center.y,finger);
    posedRotation=followedBy(posedRotation,turn);
  #endif
  #ifdef LION_LIMB
    float cuff=smoothstep(-.16,.08,center.y);
    #ifdef LION_PAW
      cuff*=smoothstep(-.085,.052,center.z)*.53;
    #endif
    vec4 fold=normalize(mix(vec4(0.,0.,0.,1.),jointReturn,cuff*.88));
    posed=rotateBy(fold,posed);
    posedRotation=vec4(fold.w*rotation.xyz+rotation.w*fold.xyz+cross(fold.xyz,rotation.xyz),
                       fold.w*rotation.w-dot(fold.xyz,rotation.xyz));
  #endif
  #ifdef CHIMERA_GAZE
    if(finish.x == -6.) posedRotation=eyeRotation[center.x>0.?1:0];
  #endif
  #ifdef LION_PAW
    float toes=smoothstep(.06,.24,-center.z);
    posed.x*=1.+toes*(.11*pawLoad.x+.15*pawLoad.y);
    posed.y-=max(0.,center.y+.043)*pawLoad.x*.16;
    if(finish.y<.4) posed.z-=.048*pawLoad.y*toes;
  #endif
  #ifdef TREE_BOTANY
    botany=treeSurface;
    treeWinter=vec2(0.);
    if(yearTurn.w>0. || dot(yearTo,vec2(1.))>0.)yearAt(modelMatrix[3].xz,0.);
    crownYear=yearLook;
    if(snowCover>0.) {
      float along=.16*length(center-vec3(0.,.8,0.));
      if(seasonTurn.w>0.) {
        // The leaves come down first. Then the frost climbs from the trunk out to
        // the twigs.
        float fall=leafFallAge(modelMatrix[3].xz);
        treeWinter=vec2(smoothstep(6.,10.5,fall-along),smoothstep(1.2,7.,fall));
      } else {
        float age=seasonTurn.w==0. ? 0. : seasonAge(modelMatrix[3].xz)-along;
        treeWinter=vec2(winterPart(age,vec2(0.,1.),vec2(.1,1.)),winterPart(age,vec2(0.,1.),vec2(1.9,2.9)));
      }
      if(botany.w==0.) size.xz+=vec2(.007*treeWinter.x);   // snow along the twigs
    }
    #ifdef TREE_TRANSFER
      // Tree slots and fallen crowns use uniform scale. Carry the visibility
      // lobe with their rotation, without changing its magnitude.
      vec3 lobe=(15.*skyTransfer.rgb-7.)/7.;
      treeExposure=vec4(mat3(modelMatrix)*lobe/length(modelMatrix[0].xyz),skyTransfer.a);
    #endif
  #endif
  #ifdef TREE_FLEX
    float treeHeight=max(0.,center.y-.35)*.17, reach=min(1.25,length(center.xz)*.49);
    vec2 flex=treeFlex.xy+treeFlex.zw*reach;
    posed.xz+=flex*treeHeight*treeHeight;
    posed.y-=dot(center.xz,flex)*.34*treeHeight;
  #endif
  #if defined(REBUILT_CREATURE) || defined(VULTURE) || defined(JACKAL_COAT) || defined(GRIZZLY_COAT)
    if(finish.x == -1.){
      // Real hair covers for the locks.
      if(paintedLocks==0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      size*=vec3(paintedLocks,sqrt(paintedLocks),1.);
      vec3 rest=rotateBy(rotation,vec3(0.,1.,0.));
      vec3 trail=furLag;
      #ifdef LIVING_FAT
        // No two tufts are equally limp.
        float limp=fract(sin(dot(center,vec3(127.1,311.7,74.7)))*43758.55);
        trail=mix(furLag,furLoose,limp)*(.7+.6*fract(limp*7.31));
      #endif
      vec3 lateral=trail-rest*dot(trail,rest);
      #ifdef JACKAL_COAT
        // Keep a slick coat close to the skin. Motion can comb the hairs
        // sideways or lift them slightly, but never drive the tips through it.
        vec3 outward=rotateBy(rotation,vec3(0.,0.,1.));
        float lift=dot(lateral,outward);
        lateral-=outward*lift;
        vec3 bent=normalize(rest+lateral*min(3.4,radii.y*39.)+outward*clamp(lift*1.8,-.065,.27));
      #elif defined(CENTIPEDE_FACE)
        vec3 bent=normalize(rest+lateral*min(2.2,radii.y*14.));
      #elif defined(VULTURE) || defined(MINOTAUR)
        vec3 bent=normalize(rest+lateral*min(1.45,radii.y*24.));
      #elif defined(LIVING_FAT)
        // A bear's coat is dense. It tosses, but does not stream.
        vec3 bent=normalize(rest+lateral*min(3.1,radii.y*37.));
      #else
        vec3 bent=normalize(rest+lateral*min(9.,radii.y*104.));
      #endif
      // Rotate around the strand root, keeping its length under acceleration.
      vec4 swing=normalize(vec4(cross(rest,bent),1.+dot(rest,bent)));
      posedRotation=vec4(swing.w*rotation.xyz+rotation.w*swing.xyz+cross(swing.xyz,rotation.xyz),
                         swing.w*rotation.w-dot(swing.xyz,rotation.xyz));
      posed+=(bent-rest)*radii.y;
    }
  #endif
  #ifdef GRIZZLY_TONGUE
    if(finish.x==-8. && abs(finish.y-.49)<.003){
      // It bends more and more towards the tip, and every slice of it turns
      // with the line down its middle.
      const float long_=.29;
      float t=clamp((-.12-center.z)/long_,0.,1.), t3=t*t*t;
      vec3 middle=vec3(0.,mix(-.182,-.226,smoothstep(0.,.8,t)),center.z);
      float pitch=(2.*t*tongueReach.y+4.*t3*tongueCurl)/long_, yaw=-2.*t*tongueReach.x/long_;
      vec4 turned=normalize(vec4(.5*pitch,.5*yaw,.5*tongueReach.w*t,1.));
      posed=middle+rotateBy(turned,center-middle)+vec3(tongueReach.x*t*t,tongueReach.y*t*t+tongueCurl*t3*t,-tongueReach.z*t);
      posedRotation=followedBy(rotation,turned);
      size*=1.+tongueReach.z*2.4;
    }
  #endif
  #ifdef LIVING_FAT
    mat3 fatAxes=mat3(1.);
    for(int i=0;i<LIVING_FAT;i++){
      if(i>=fatCount)break;
      vec3 offPad=center+coatOffset-fatPads[i].xyz;
      float d2=dot(offPad,offPad), near=1.-d2*fatPads[i].w;
      if(near<=0.)continue;
      // The wave needs a while to run out to the rim.
      float d=sqrt(d2),late=4.2*d,c1=cos(late),s1=sin(late);
      vec3 moved=c1*fatSag[i]-s1*fatFlow[i];
      posed+=near*near*moved;
      fatAxes+=outerProduct(moved,-4.*near*fatPads[i].w*offPad)
        -outerProduct(near*near*4.2*(s1*fatSag[i]+c1*fatFlow[i]),offPad/max(d,.001));
    }
  #endif
  #ifdef BENDING_BACK
    for(int i=0;i<2;i++){
      if(backJoint[i].w<=0.)continue;
      float share=smoothstep(-1.,1.,(backJoint[i].z-center.z)/backJoint[i].w)-backShift[i].w;
      float angle=length(backTurn[i])*share;
      vec4 turned=vec4(backTurn[i]/max(1e-5,length(backTurn[i]))*sin(.5*angle),cos(.5*angle));
      posed=backJoint[i].xyz+rotateBy(turned,posed-backJoint[i].xyz)+backShift[i].xyz*share;
      posedRotation=followedBy(posedRotation,turned);
    }
  #endif
  #ifdef VULTURE_PLUMAGE
    // Rotate a feather and all of its down about the same quill. Long
    // primaries carry more lag than the stiff, short mantle feathers.
    if(finish.x==-9. || finish.x==-1.){
      vec4 lag=normalize(vec4(.64*cross(plumeShaft,furLag),1.));
      posed=plumeRoot+rotateBy(lag,posed-plumeRoot);
      posedRotation=followedBy(posedRotation,lag);
    }
  #endif
  #ifdef LION_MANE
  if(maneGuide.z>.001){
    float link=min(2.9999,maneGuide.z*3.);
    int j=int(link);
    vec3 root=maneOffset(j), tip=maneOffset(j+1);
    posed+=mix(root,tip,fract(link))*(finish.x<0.?1.:.75);
    float angle=maneGuide.x*.5235988;
    vec3 rest=normalize(vec3(.21*cos(angle),.13*sin(angle)-.25*maneGuide.z,.45));
    vec3 bent=normalize(rest+(tip-root)/.20);
    vec4 swing=normalize(vec4(cross(rest,bent),max(.001,1.+dot(rest,bent))));
    posedRotation=vec4(swing.w*rotation.xyz+rotation.w*swing.xyz+cross(swing.xyz,rotation.xyz),
                       swing.w*rotation.w-dot(swing.xyz,rotation.xyz));
  }
  #endif
  #ifdef FLOWING_HAIR
    float link = clamp(hairGuide.y*3.,0.,2.9999);
    int index = 4*int(hairGuide.x)+int(link);
    vec3 bend = hairOffsets[index+1]-hairOffsets[index];
    if(hairGuide.y >= 0.) {
      posed += mix(hairOffsets[index],hairOffsets[index+1],fract(link));
      // Interpolate the animated mantle between guide contacts too. A curved
      // fold can pass through the middle of a ribbon while its ends are clear.
      vec2 uv=(vec2(posed.x,.8*posed.y-.6*posed.z)/.023+18.5)/37.;
      vec4 mantle=texture2D(hairMantleDepth,uv);
      if(mantle.a>.12 && all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.)))) {
        float lift=max(0.,mantle.r/mantle.a-.5+.015-dot(posed.yz,vec2(.6,.8)));
        posed.yz+=vec2(.6,.8)*lift*smoothstep(.003,.035,center.z)*smoothstep(.015,.23,hairGuide.y);
      }
      vec3 rest = normalize(hairRestLink);
      vec3 tangent = normalize(hairRestLink + bend);
      vec4 swing = normalize(vec4(cross(rest,tangent),max(.0001,1.+dot(rest,tangent))));
      posedRotation = vec4(swing.w*rotation.xyz+rotation.w*swing.xyz+cross(swing.xyz,rotation.xyz),
                           swing.w*rotation.w-dot(swing.xyz,rotation.xyz));
    }
  #endif
  #ifdef CHIMERA_SERPENT
  // Hermite centerline and shared joint tangents round the skin across links.
  float s=clamp(.5-center.z/.32,0.,1.), t2=s*s;
  vec3 a=vec3(0.,0.,.16), b=-a;
  vec3 mid=mix(a,b,t2*(3.-2.*s))+.32*(s*(1.-s)*(1.-s)*tangentA+t2*(s-1.)*tangentB);
  vec3 dir=normalize((b-a)*(6.*s*(1.-s))+.32*((1.-4.*s+3.*t2)*tangentA+(3.*t2-2.*s)*tangentB));
  vec4 curve=normalize(vec4(cross(vec3(0.,0.,-1.),dir),max(.001,1.-dir.z)));
  posed=mid+rotateBy(curve,vec3(center.xy,center.z-(.16-.32*s)));
  posedRotation=vec4(curve.w*rotation.xyz+rotation.w*curve.xyz+cross(curve.xyz,rotation.xyz),
                     curve.w*rotation.w-dot(curve.xyz,rotation.xyz));
  #endif
  #if defined(CAPE_CLOTH) || defined(KEEPER_CLOTH)
    mat4 skin=clothFrame(center);posed=(skin*vec4(center,1.)).xyz;
    #ifdef FITTING_CLOAK
      // The collar lands first. The longer feathers follow, then join the live cloth.
      float fall=clamp(-center.y,0.,1.);
      float seat=smoothstep(.24*fall,.82+.18*fall,draped);
      posed=mix((heldCloth*vec4(folded_center,1.)).xyz,posed,seat);
      vec4 held=vec4(heldTurn.w*folded_rotation.xyz+folded_rotation.w*heldTurn.xyz
        +cross(heldTurn.xyz,folded_rotation.xyz),heldTurn.w*folded_rotation.w-dot(heldTurn.xyz,folded_rotation.xyz));
      if(dot(held,rotation)<0.)held=-held;
      posedRotation=normalize(mix(held,rotation,seat));
      size=mix(folded_radii,radii,seat);
      skin=(1.-seat)*mat4(1.)+seat*skin;
    #endif
  #endif
  #ifdef CHIMERA_SPINE
    #ifdef LION_SKIN
    vec3 bind=center+bindOffset;
    float longitudinal=abs(bind.z)-.76;
    float drop=1.-smoothstep(-.40,.24,bind.y),reach=1.-smoothstep(.14,.37,abs(longitudinal));
    float across=smoothstep(.069,.226,abs(bind.x)),weight=drop*reach*across;
    int limb=(bind.z>0.?2:0)+(bind.x>0.?1:0);
    mat4 backbone=spineFrame(bind.z),upper=limbFrames[limb];
    mat4 skin=bodyToSkin*((1.-weight)*backbone+weight*upper);
    vec4 restPoint=vec4(posed+bindOffset,1.);
    posed=(skin*restPoint).xyz;
    // Stretch and tilt each surface patch along with its neighbours through
    // the axilla. Moving only their centres leaves slits on a reaching leg.
    vec3 gradient=vec3(drop*reach*sign(bind.x)*smoothSlope(.069,.226,abs(bind.x)),
      -across*reach*smoothSlope(-.40,.24,bind.y),
      -drop*across*sign(longitudinal)*sign(bind.z)*smoothSlope(.14,.37,abs(longitudinal)));
    vec3 limbShear=((upper-backbone)*restPoint).xyz;
    vec3 spineShear=bind.z<0. ? ((spineFrames[1]-spineFrames[0])*restPoint).xyz*smoothSlope(-.72,0.,bind.z)
      : ((spineFrames[2]-spineFrames[1])*restPoint).xyz*smoothSlope(0.,.77,bind.z);
    mat3 coatAxes=mat3(skin)+mat3(bodyToSkin)*(outerProduct(limbShear,gradient)
      +outerProduct((1.-weight)*spineShear,vec3(0.,0.,1.)));
    #else
    mat4 skin=spineFrame(center.z);posed=(skin*vec4(posed,1.)).xyz;
    #endif
  #endif
  #ifdef CHIMERA_RAM_NECK
    float z=center.z+ramMount.z,upper=smoothstep(.25,.73,center.y);
    float longitudinal=z<0.?smoothstep(-.72,0.,z):smoothstep(0.,.77,z);
    mat4 base=z<0.?collarFrames[0]:collarFrames[1];
    mat4 span=(z<0.?collarFrames[1]:collarFrames[2])-base;
    mat4 back=base+longitudinal*span;
    mat4 skin=(1.-upper)*back+upper*mat4(1.);
    vec4 rest=vec4(center,1.);
    posed=(skin*vec4(posed,1.)).xyz;
    float collarSlope=z<0.?smoothSlope(-.72,0.,z):smoothSlope(0.,.77,z);
    mat3 collarAxes=mat3(skin)
      +outerProduct(center-(back*rest).xyz,vec3(0.,smoothSlope(.25,.73,center.y),0.))
      +outerProduct((span*rest).xyz,vec3(0.,0.,(1.-upper)*collarSlope));
  #endif
  #ifdef HOUND_SKIN
    mat4 skin=boneWeights.x*houndPose[int(boneIds.x)]+boneWeights.y*houndPose[int(boneIds.y)]
      +boneWeights.z*houndPose[int(boneIds.z)]+boneWeights.w*houndPose[int(boneIds.w)];
    posed=(skin*vec4(posed,1.)).xyz;
  #endif
  mat3 modelView = mat3(modelViewMatrix);
  #ifdef SWORD_BLADE
    if (center.y >= ${greatsword.heel}) {
      posed.y = ${greatsword.heel} + (posed.y - ${greatsword.heel}) * bladeStretch;
      modelView[1] *= bladeStretch;
    }
  #endif
  vec3 c = (modelViewMatrix * vec4(posed, 1.0)).xyz;
  #ifdef LIVING_FAT
    modelView*=fatAxes;
  #endif
  #ifdef FOREARM_SKIN
    modelView*=forearmAxes;
  #endif
  #ifdef LION_SKIN
    modelView*=coatAxes;
  #elif defined(CHIMERA_RAM_NECK)
    modelView*=collarAxes;
  #elif defined(CAPE_CLOTH) || defined(KEEPER_CLOTH) || defined(CHIMERA_SPINE) || defined(HOUND_SKIN)
    modelView=modelView*mat3(skin);
  #endif
  mat3 axes = modelView * mat3(
    rotateBy(posedRotation, vec3(size.x, 0., 0.)),
    rotateBy(posedRotation, vec3(0., size.y, 0.)),
    rotateBy(posedRotation, vec3(0., 0., size.z))
  );
  #ifdef CYCLOPS_HIDE
    if(jointFollow.y>0. && finish.x>=0.) {
      vec3 tx=rotateBy(posedRotation,vec3(1.,0.,0.))+hideShear*jointFollow.z,ty=rotateBy(posedRotation,vec3(0.,1.,0.))+hideShear*jointFollow.w;
      tx*=min(1.,4./length(tx)); ty*=min(1.,4./length(ty));
      vec3 tz=cross(tx,ty);
      axes=modelView*mat3(tx*size.x,ty*size.y,tz*size.z/max(.05,length(tz)));
    }
  #endif
  #ifdef SHOULDER_SKIN
    // Carry the change of rotation across each footprint as the muscle bends.
    vec3 viewShear=modelView*shoulderShear;
    axes[0]+=viewShear*rotateBy(rotation,vec3(size.x,0.,0.)).y;
    axes[1]+=viewShear*rotateBy(rotation,vec3(0.,size.y,0.)).y;
    axes[2]+=viewShear*rotateBy(rotation,vec3(0.,0.,size.z)).y;
  #endif
  #ifdef GARMENT_POINT
    // Lay each footprint in the folded surface, so the folds catch the light.
    vec3 sleeveX=rotateBy(rotation,vec3(1.,0.,0.)),sleeveY=rotateBy(rotation,vec3(0.,1.,0.));
    vec3 sx=(GARMENT_POINT(center+.002*sleeveX)-posed)*500.;
    vec3 sy=(GARMENT_POINT(center+.002*sleeveY)-posed)*500.;
    vec3 sn=cross(sx,sy);
    axes=modelView*mat3(sx*size.x,sy*size.y,sn*(size.z/max(.0001,length(sn))));
  #endif
  #ifdef PARENT_HINGE
    if(follow>0. || any(notEqual(parentBind.yz,vec2(0.)))){
      vec3 tx=rotateBy(rotation,vec3(1.,0.,0.)),ty=rotateBy(rotation,vec3(0.,1.,0.));
      #ifdef FOLK_SPLAT
      tx=rotateBy(partTurn,tx)+parentDelta*parentBind.y;
      ty=rotateBy(partTurn,ty)+parentDelta*parentBind.z;
      // A body that lies folded pulls the skin into slivers. The spare rim with
      // which they overlap is pulled along, and would stand off the body.
      float pulled=max(length(tx),length(ty)), trim=min(1.,mix(1.,.93,smoothstep(1.5,3.5,pulled))*min(1.,10./pulled));
      tx*=trim; ty*=trim;
      #else
      tx=mix(tx,rotateBy(undo,tx),follow)+parentDelta*parentBind.y;
      ty=mix(ty,rotateBy(undo,ty),follow)+parentDelta*parentBind.z;
      #endif
      axes=modelView*mat3(tx*size.x,ty*size.y,normalize(cross(tx,ty))*size.z);
    }
  #endif
  #ifdef PLANAR_SHADOW
    // This pass uses an identity view. Project the three world-space axes
    // onto the soil, then factor the 2D covariance into an oriented ellipse.
    vec3 u = vec3(axes[0].x, axes[1].x, axes[2].x);
    vec3 v = vec3(axes[0].z, axes[1].z, axes[2].z);
    vec3 h = vec3(axes[0].y, axes[1].y, axes[2].y);
    if(c.y + length(h) < -.035
      #ifdef CUT_SECTION
        || dot(vec4(center,1.),cutPlane) < 0.
      #endif
    ) { gl_Position=vec4(2.,2.,2.,1.); return; }
    u += shadowSlope.x*h;
    v += shadowSlope.y*h;
    float width = max(length(u), .0001);
    float shear = dot(u,v)/width;
    vec2 offset = vec2(width*position.x, shear*position.x + sqrt(max(.00000001,dot(v,v)-shear*shear))*position.y);
    vec2 shadow = c.xz + c.y*shadowSlope - shadowOrigin + offset;
    gl_Position = vec4(shadow * (2./shadowSpan), clamp(c.y/6.-1.,-.999,.999), 1.);
    disc = position.xy;
    return;
  #endif
  #ifdef GRIZZLY_COAT
    // Up close it fills the screen, and every splat that covers a pixel is
    // shaded there. The hide on the far side of it is never seen, so leave it
    // out. Hair that stands up along the outline stays.
    if(finish.y>.3 && (finish.x>=0. || finish.x==-1. || finish.x==-2. || finish.x==-3.)
      && dot(axes[2],c) > (finish.x==-1. ? .5 : .2)*length(axes[2])*length(c)) { gl_Position=vec4(2.,2.,2.,1.); return; }
  #endif
  #ifdef FOLK_SPLAT
    // The skin is closed, so nobody sees the far side of it.
    if(dot(axes[2],c) > .05*length(axes[2])*length(c)) { gl_Position=vec4(2.,2.,2.,1.); return; }
    ${folkSplatVertex}
  #endif
  inverseAxes = inverse(axes);
  baseColor = pigment;
  #ifdef CHIMERA_RAM
  ramSample=ramMap;
  #endif
  vec3 worldCenter = (modelMatrix * vec4(posed,1.)).xyz;
  #ifdef LIFT_OCCUPANT
    cabinLight = liftDaylight((worldToLift * vec4(worldCenter,1.)).xyz);
  #endif
  #ifdef BODY_SHADE
    vec3 upright=normalize(axes[2]);
    bodyLight=shadeBody(worldCenter,transpose(mat3(viewMatrix))*(dot(upright,c)>0. ? -upright : upright),mat3(modelMatrix));
  #endif
  emberLight = vec4(0.);
  // Only the starting abbey contains braziers. Evaluate their falloff once per
  // primitive, choosing the nearest since the four light pools do not overlap.
  if (max(abs(worldCenter.x),abs(worldCenter.z)) < 24. && abs(worldCenter.y)<8.) {
    float nearest = 36.;
    vec3 towardFire = vec3(0.);
    for (int i=0; i<4; i++) {
      vec3 delta = brazierCenters[i] - worldCenter;
      float d2 = dot(delta,delta);
      if (d2 < nearest) {
        nearest = d2;
        towardFire = delta;
      }
    }
    if (nearest < 36.) {
      float fade = 1.-smoothstep(16.,36.,nearest);
      emberLight = vec4(towardFire*inversesqrt(max(.002,nearest)),6.4*fade/(nearest+.75));
    }
  }
  materialFinish = finish;
  ${hornVertex}
  #ifdef FITTED_STEEL
    bend=plateBend; cutEdge=plateEdge;
  #endif
  splatCenter = center;
  #ifdef REWARD_SURFACE
  textile=rewardChart;
  #endif
  #ifdef KEEPER_TEXTILE
  clothUVStep=clothFootprint;
  #endif
  splatRadii = radii;
  #ifdef TREE_BOTANY
    splatRadii = size;
  #endif
  #ifdef FIGHTER_BLOOD
    bloodNear = 0;
    float bloodReach = 1.12*max(radii.x,max(radii.y,radii.z));
    for (int i=0; i<8; i++) {
      vec4 mark = bloodMarks[i];
      vec3 apart = center-mark.xyz;
      #ifdef BLADE_BLOOD
        apart *= vec3(1.,.45,.58);
      #endif
      if (mark.w != 0. && length(apart) < 1.45*abs(mark.w)+bloodReach) bloodNear |= 1<<i;
    }
  #endif
  splatRotation = rotation;
  #ifdef CHIMERA_GAZE
    if(finish.x == -6.) splatRotation=posedRotation;
  #endif
  #ifdef GRIZZLY_TONGUE
    splatRotation=posedRotation;
  #endif
  #if defined(CUT_SECTION) || defined(ENEMY_WOUNDS)
    // The fragments of a splat lie within 1.12 of its radii.
    vec4 turnBack=vec4(-splatRotation.xyz,splatRotation.w);
    #define across(d) (1.121*length(splatRadii*rotateBy(turnBack,d)))
  #endif
  #ifdef CUT_SECTION
    // Both halves of a cut part have all of its splats. Whatever lies wholly in
    // the other half is never drawn, and the fragments tell along the cut.
    if (dot(vec4(splatCenter,1.),cutPlane) < -across(cutPlane.xyz)) { gl_Position=vec4(2.,2.,2.,1.); return; }
  #endif
  #ifdef ENEMY_WOUNDS
    ${nearWounds}
  #endif
  #if defined(FRONT_ONLY) && defined(BEAST_SURFACE)
    // Hair, feathers and eyes are full of gaps, and a wound goes inwards.
    if ((finish.x<0. && (finish.x>-1.5 || finish.x<-5.5))
      #ifdef ENEMY_WOUNDS
        || woundNear!=0
      #endif
    ) { gl_Position=vec4(2.,2.,2.,1.); return; }
  #endif
  centerDepth = -c.z;

  // The support radius includes the feathered shoulder of the Gaussian.
  vec3 ax = 1.12 * vec3(axes[0].x, axes[1].x, axes[2].x);
  vec3 ay = 1.12 * vec3(axes[0].y, axes[1].y, axes[2].y);
  vec3 az = 1.12 * vec3(axes[0].z, axes[1].z, axes[2].z);
  float zz = dot(az, az);
  float d = centerDepth;
  float denom = d*d - zz;
  vec2 slope;
  if (d > sqrt(zz) + 0.001) {
    vec2 xz = vec2(dot(ax, az), dot(ay, az));
    vec2 xx = vec2(dot(ax, ax), dot(ay, ay));
    vec2 mid = (c.xy * d + xz) / denom;
    vec3 tx = d * ax + c.x * az;
    vec3 ty = d * ay + c.y * az;
    // Lay the quad along the ellipse. An upright box around a slanting hair
    // is nearly all empty, and is shaded all the same.
    vec2 spread = max(vec2(0.), vec2(dot(tx, tx), dot(ty, ty)) - (xx * zz - xz * xz));
    float slant = dot(tx, ty) - (dot(ax, ay) * zz - xz.x * xz.y);
    float tilt = .5 * (spread.x - spread.y), mean = .5 * (spread.x + spread.y);
    float reach = length(vec2(tilt, slant));
    vec2 along = reach > 1e-6 * mean ? vec2(tilt + reach, slant) : vec2(1., 0.);
    if (tilt < 0.) along = reach > 1e-6 * mean ? vec2(slant, reach - tilt) : vec2(0., 1.);
    along = normalize(along);
    slope = mid + (along * (position.x * sqrt(mean + reach))
      + vec2(-along.y, along.x) * (position.y * sqrt(max(0., mean - reach)))) / denom;
  } else {
    // A nearby ellipsoid can straddle the eye plane.
    slope = position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  }
  cameraSlope = slope;
  localPlane = inverseAxes * vec3(slope * d - c.xy, 0.);
  localRay = inverseAxes * vec3(slope, -1.);
  vec2 ndc = slope * vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  gl_Position = vec4(ndc, d + sqrt(zz) <= 0. ? 2. : 0., 1.);
  #ifdef FLAT_DEPTH
    // A flat splat is as deep as its quad, so the quad can carry the depth.
    // Then nothing is shaded where a nearer splat has been drawn already.
    if (d > sqrt(zz) + .001) {
      vec3 sight = normalize(c), plane = finish.x >= 0. && finish.y < .3 ? sight : normalize(axes[2]);
      #ifdef FOLK_SPLAT
        plane = normalize(axes[2]);
      #endif
      if (dot(plane, sight) < 0.) plane = -plane;
      plane = normalize(plane + sight*max(0., .25 - dot(plane, sight)));
      float inverseDepth = clamp(dot(vec3(slope, -1.), plane)/dot(c, plane), 1./(d + 1.3*sqrt(zz) + .01), 1./max(.001, d - 1.3*sqrt(zz) - .01));
      #if defined(GRIZZLY_COAT) && !defined(PLANAR_SHADOW)
        // Hair hides nothing, so it can lie just over the skin, and fade in at
        // the root instead of being cut off where the skin rises above it.
        if (coatPass > 1.5) inverseDepth = 1./max(.05, 1./inverseDepth - .10);
      #endif
      gl_Position.z = clamp(-projectionMatrix[2][2] + projectionMatrix[3][2]*inverseDepth, -1., 1.);
    }
  #endif
}
#endif
`;

export const skyReflectionShader = `${daylightShader}
vec3 skyReflection(vec3 r, float roughness) {
  float upperSky = smoothstep(-.08,.72,r.y);
  vec3 reflection = mix(horizonLight(r)*.64,daylight.zenith*1.45,upperSky)
    *smoothstep(-.55,.04,r.y) + .045*daylight.ambient;
  float silver = dot(r,normalize(vec3(-.52,.81,.25)));
  reflection += 2.1*daylight.ambient*smoothstep(.79-.20*roughness,.975,silver);
  float source = max(dot(r,daylight.direction),0.);
  float spread = .14*roughness+.14*daylight.diffusion;
  reflection += 1.65*daylight.direct*smoothstep(.86-spread,.99,source);
  return reflection * (1.-.38*roughness);
}
`;

// Dense ichor absorbs almost all of its blue-green colour in linear light.
// Only the thinnest parts of a streak or drop show the original pigment.
export const ichorPigmentShader = /* glsl */ `
float ichorTransmission(float thinness) {
  return .014 + .046*smoothstep(.12,.7,thinness) + .94*smoothstep(.66,.91,thinness);
}
`;

export const bloodLightingShader = `
${ichorPigmentShader}
vec3 wetBlood(vec3 n, vec3 view, float thickness, vec3 fireDir, float fireEnergy, float pooled, bool teal, float transmission) {
  vec3 reflected = reflect(-view,n);
  float nv = clamp(dot(n,view),0.,1.);
  float fresnel = .025 + .975*pow(1.-nv,5.);
  vec3 key = daylight.direction;
  vec3 body = teal ? vec3(.002,.171,.143)*exp(-vec3(8.,2.85,2.65)*thickness)
                   : vec3(.21,.007,.009)*exp(-vec3(2.9,7.,8.)*thickness);
  body += pooled*(teal ? vec3(.0008,.070,.068) : vec3(.145,.0018,.005));
  body *= .22 + .64*daylight.ambient + .63*daylight.direct*skyDiffuse(dot(n,key)) + .18*fireEnergy*max(0.,dot(n,fireDir));
  vec3 env = skyReflection(reflected,.085)*mix(1.,.23,pooled);
  float sun = max(0.,dot(reflected,key));
  float flame = max(0.,dot(reflected,fireDir));
  float focus=mix(90.,47.,daylight.diffusion);
  vec3 fireGlint=fireEnergy*vec3(22.,7.,1.6)*pow(flame,40.);
  if(teal) {
    // Subdue broad reflections on dense ichor, retaining sharp wet glints.
    body *= transmission;
    env *= mix(.26,1.,transmission);
    env += mix(.036,1.,transmission)*(16.*daylight.direct*pow(sun,3.2*focus) + fireGlint);
  } else {
    env += 16.*daylight.direct*pow(sun,focus) + fireGlint;
  }
  return body*(1.-fresnel) + env*fresnel;
}
vec3 wetBlood(vec3 n, vec3 view, float thickness, vec3 fireDir, float fireEnergy, float pooled) {
  return wetBlood(n,view,thickness,fireDir,fireEnergy,pooled,false,1.);
}
vec3 wetBlood(vec3 n, vec3 view, float thickness, vec3 fireDir, float fireEnergy) {
  return wetBlood(n,view,thickness,fireDir,fireEnergy,0.);
}
`;

const fragmentShader = /* glsl */ `
#if defined(BEAST_SURFACE) || defined(BLOODIED_BONE) || defined(BLOODIED_TISSUE) || defined(EXPOSED_ORGAN)
  ${decayShader}
#endif
#ifdef OFFER_GLOW
uniform float offerGlow;
#endif
#ifdef REWARD_LAMP
${rewardLampShader}
#endif
#ifdef SWORD_BLADE
uniform float cuttingLength;
// How far the steel that was added to the blade has rusted away.
uniform float graftRust;
#endif
#ifdef SWORD_AMETHYST
uniform float amethystPulse;
// How far the stone has faded away, setting and all.
uniform float amethystGone;
#endif
#ifdef FAIRY_HEAL
uniform float fairyHealing;
uniform vec3 fairyContact,fairyWash;
#endif
#ifdef LIFT_OCCUPANT
flat varying float cabinLight;
#endif
#ifdef CHIMERA_RAM
flat varying vec3 ramSample;
#endif
#ifdef SOLID_SKIN
#ifdef CLAY_SKIN
${clayVaryings}
#else
${solidVaryings}
#endif
vec2 cameraSlope;
const mat3 inverseAxes=mat3(1.);
#else
varying vec3 localPlane;
varying vec3 localRay;
varying mat3 inverseAxes;
varying vec2 cameraSlope;
#endif
varying vec3 baseColor;
#ifdef BODY_SHADE
flat varying vec2 bodyLight;
#endif
flat varying vec4 emberLight;
#ifdef FITTED_STEEL
uniform sampler2D steelFinish;
flat varying vec3 bend, cutEdge;
#endif
flat varying vec2 materialFinish;
#ifndef SOLID_SKIN
flat varying vec3 splatCenter;
#endif
#ifdef REWARD_SURFACE
flat varying vec3 textile;
#endif
${folkSplatVaryings}
#ifndef SOLID_SKIN
flat varying vec3 splatRadii;
flat varying vec4 splatRotation;
varying float centerDepth;
#endif
#ifdef REWARD_SURFACE
uniform sampler2D rewardAtlas,tailorAtlas;
#endif
#ifdef RIDING_OUTFIT
uniform sampler2D ridingAtlas;
#endif
#ifdef KEEPER_TEXTILE
uniform vec2 clothCutSize;
flat varying vec2 clothUVStep;
#endif
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
#ifdef TREE_SIGHTLINE
uniform vec3 treeViewer;
#endif
#ifdef TREE_BOTANY
#ifdef TREE_TRANSFER
flat varying vec4 treeExposure;
#endif
uniform sampler2D barkScan;
flat varying vec4 botany;
flat varying vec2 crownYear;
flat varying vec2 treeWinter;
#ifdef TREE_SHED
uniform float releasedLeaves;
#endif
#endif
#ifdef TREE_GOUGES
uniform vec4 woodCuts[3];
uniform vec3 woodNormals[3];
#endif
#if defined(CHIMERA_HIDE) || defined(CHIMERA_COAT)
uniform sampler2D bossHide;
#endif
#ifdef LION_LIMB
flat varying vec4 hairUV;
#endif
#ifdef CHIMERA_RAM_NECK
uniform vec3 ramMount;
#endif
#if defined(LION_LIMB) || defined(LION_SKIN) || defined(CHIMERA_RAM_NECK)
uniform sampler2D limbFur;
vec3 lionCoat(vec2 uv,vec2 tile){
  vec2 mirrored=1.-abs(mod(uv,2.)-1.);
  return texture2D(limbFur,.5*(tile+.015+.97*mirrored)).rgb;
}
#endif
#if defined(LION_SKIN) || defined(CHIMERA_RAM_NECK)
vec3 lionBodyFur(vec3 p,float depth){
  vec2 groom=vec2(.87*p.x+1.38*p.z,1.21*p.y-.40*p.z+.44*abs(p.x));
  vec3 fur=lionCoat(groom,vec2(0.,1.))*vec3(.82,.81,.81);
  return mix(fur,lionCoat(groom,vec2(1.,1.))*.70,.32*smoothstep(.45,.95,depth));
}
#endif
#ifdef CHIMERA_HIDE
uniform float hideTile;
#endif
#ifdef BEAST_SURFACE
#if defined(REBUILT_CREATURE) || defined(VULTURE) || defined(GRIZZLY_COAT)
uniform sampler2D creaturePlate;
#endif
#if defined(GRIZZLY_COAT) && !defined(REBUILT_CREATURE)
uniform vec3 coatOffset;
uniform vec2 coatGroom;
vec3 grizzlyTile(vec2 tile, vec2 uv, vec2 dx, vec2 dy) {
  uv=1.-abs(mod(uv,2.)-1.);
  const vec2 size=.976*vec2(1./3.,.25);
  return textureGrad(creaturePlate,vec2((tile.x+.012+.976*uv.x)/3.,1.-(1.+tile.y+.012+.976*uv.y)*.25),dx*size,dy*size).rgb;
}
// The hides are laid over the body along its hair, in the pose it was carved
// in, so that they run on from one part to the next.
vec3 grizzlyHide(vec2 tile, vec3 p, vec3 n, float size) {
  p=(p+coatOffset)*size;
  vec3 w=abs(n);
  w*=w; w*=w;
  w/=w.x+w.y+w.z;
  vec3 dx=dFdx(p),dy=dFdy(p);
  vec2 side=vec2(p.z*coatGroom.y+p.y*coatGroom.x,p.z*coatGroom.x-p.y*coatGroom.y);
  // Most skin faces one way, so most of the three views are left alone.
  w=max(vec3(0.),w-.08);
  w/=w.x+w.y+w.z;
  vec3 hide=vec3(0.);
  if(w.x>0.)hide+=w.x*grizzlyTile(tile,side,vec2(dx.z*coatGroom.y+dx.y*coatGroom.x,dx.z*coatGroom.x-dx.y*coatGroom.y),
    vec2(dy.z*coatGroom.y+dy.y*coatGroom.x,dy.z*coatGroom.x-dy.y*coatGroom.y));
  if(w.y>0.)hide+=w.y*grizzlyTile(tile,vec2(p.x+.31,p.z+.17),dx.xz,dy.xz);
  if(w.z>0.)hide+=w.z*grizzlyTile(tile,vec2(p.x+.62,-p.y),dx.xy,dy.xy);
  return hide;
}
#endif
#ifdef VULTURE_FOOT
uniform vec3 footOffset;
uniform sampler2D humanPlate;
vec3 vulturePatch(vec2 uv) {
  return texture2D(creaturePlate,vec2(uv.x/3.,1.-uv.y*.25)).rgb;
}
#endif
#ifdef REBUILT_CREATURE
uniform mat4 partToPlate;
uniform float plateRow;
#ifdef LION_MOUTH
uniform mat4 modelMatrix;
uniform float lionLowerJaw;
#endif
vec4 studyView(float column, vec2 uv) {
  #ifdef LION_MOUTH
  // Remove the old open-mouth impression from both projections. The
  // cavity, lip edges and dentition now occupy their own physical depths.
  if(column<1.5){
    float side=column<.5?abs(uv.x-.5):uv.x;
    float cheek=column<.5?1.-smoothstep(.105,.157,side):1.-smoothstep(.195,.250,side);
    float lips=smoothstep(.579,.605,uv.y)*(1.-smoothstep(.797,.828,uv.y));
    uv.y=mix(uv.y,.852+.09*(uv.y-.69),cheek*lips);
  }
  #endif
  uv=clamp(uv,vec2(.008),vec2(.992));
  return texture2D(creaturePlate,vec2((column+uv.x)/3.,1.-(plateRow+uv.y)/4.));
}
#endif
${elderMaterial}
${minotaurMaterial}
uniform sampler2D guardHair, beastHide, beastFront;
uniform vec3 headScale;
uniform vec4 faceSpec;
#endif
#if defined(BEAST_SURFACE) && !defined(GRIZZLY_COAT)
uniform float coatPass;
#endif
#ifdef CUT_SECTION
uniform vec4 cutPlane;
#endif
#ifdef USE_FOG
  uniform vec3 fogColor;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif

// A smoothly interpolated, object-space paint field. The short transitions
// leave broad irregular patches, and never index by time or screen pixel.
vec4 cellHash(vec4 n) {
  vec4 p = fract(n * .1031);
  p *= p + 33.33;
  return fract(p * (p + p));
}

float paintField(vec3 p) {
  vec3 cell = floor(p);
  vec3 t = smoothstep(vec3(.18), vec3(.82), fract(p));
  float key = dot(cell, vec3(1., 37., 139.));
  vec4 offsets = vec4(0., 1., 37., 38.);
  vec4 layers = mix(cellHash(key + offsets), cellHash(key + 139. + offsets), t.z);
  vec2 rows = mix(layers.xz, layers.yw, t.x);
  return mix(rows.x, rows.y, t.y);
}
${cyclopsMaterial}

${skyReflectionShader}
${cloudShader}
${fighterLightShader}
${fairyLightShader}
uniform FairyLight companion;
${chimeraEyeShader}
${folkMaterial}
${hornMaterial}
${killGrade}
${fighterInjuryShader}
${frontShader}
#ifdef FIGHTER_BLOOD
uniform vec4 bloodMarks[8];
flat varying int bloodNear;
#endif
#ifdef BLADE_BLOOD
uniform float bladeBloodOpacity;
#endif
#if defined(ENEMY_WOUNDS) || defined(LIQUID_BLOOD)
uniform bool tealBlood;
#endif
#ifdef BLOODIED_BONE
uniform mat4 boneFromPart;
uniform vec3 boneGrain;
#endif
#ifdef EYE_BLOOD
uniform float eyeBleedTime;
#endif
#if defined(BLOODIED_TISSUE) || defined(BLOODIED_BONE) || defined(EYE_BLOOD) || defined(LIQUID_BLOOD) || defined(FIGHTER_BLOOD) || defined(ENEMY_WOUNDS)
${bloodLightingShader}
#endif
#ifdef ENEMY_WOUNDS
${woundShader}
#endif

#if defined(JACKAL_COAT) || defined(HOUND_SKIN)
float coatLuster(vec3 tangent, vec3 normal, vec3 eye, vec3 light) {
  vec3 halfway=normalize(eye+light);
  float along=dot(tangent,halfway);
  float band=exp(-29.*along*along);
  return band*pow(max(0.,dot(normal,halfway)),3.)*smoothstep(-.14,.40,dot(normal,light));
}
#endif
#ifdef GREATARROW
uniform float arrowVisibility;
#endif

void main() {
  #ifdef SOLID_SKIN
  // A closed surface, which the card has cut into triangles already.
  cameraSlope=viewAt.xy/-viewAt.z;
  float depth=-viewAt.z, rr=0., opacity=1.;
  vec3 unitSurface=vec3(0.,0.,1.), surface=splatCenter, normal=normalize(viewNormal);
  #else
  // In unit-covariance coordinates, the squared distance of closest
  // approach is the Mahalanobis distance of this viewing ray.
  float dd = dot(localRay, localRay);
  float closest = -dot(localPlane, localRay) / dd;
  vec3 foot = localPlane + closest * localRay;
  float rr = dot(foot, foot);
  if (rr >= 1.2544) discard;
  // Dense Gaussian centers form continuous volumes. Only the short outer
  // shoulder blends with the scene, so small bones and stones stay solid.
  float density = 26. * exp(-2.65 * rr);
  float opacity = (1. - exp(-density)) * (1. - smoothstep(.95, 1.2544, rr));
  #ifdef GREATARROW
    opacity *= arrowVisibility;
  #endif
  if (opacity < .025) discard;
  #if defined(GRIZZLY_COAT) && !defined(PLANAR_SHADOW)
    // A soft rim would hide the skin behind it and show the ground instead.
    if (materialFinish.x != -1.) {
      if (rr > 1.06) discard;
      opacity = 1.;
    }
  #elif defined(CHARTED_CLOTH) || defined(FINE_FACE) || defined(FOLK_SPLAT)
    // Nor should the hollows of a cape's folds show the ground, or the skin of
    // a face what is behind it.
    if (rr > 1.06) discard;
    opacity = 1.;
  #endif

  float surfaceOffset = sqrt(max(0., 1. - rr) / dd);
  float depth = centerDepth + closest - surfaceOffset;
  if (depth <= 0.) discard;
  #ifdef BEHIND_FRONT
    if (behindFront(depth)) discard;
  #endif
  #ifdef TREE_SIGHTLINE
    // Open a small sightline through foreground foliage around the fighter.
    vec3 viewerEye=(viewMatrix*vec4(treeViewer,1.)).xyz;
    if(depth < -viewerEye.z) {
      float gap=length(cameraSlope*(-viewerEye.z)-viewerEye.xy);
      float coverage=smoothstep(.65,1.30,gap);
      if(coverage<1. && coverage<=fract(dot(floor(gl_FragCoord.xy),vec2(.7548777,.5698403)))) discard;
    }
  #endif
  vec3 unitSurface = foot - surfaceOffset * localRay;
  // Sample curvature in small, partially softened brush-sized patches.
  // Using the ellipsoid's own coordinates keeps the marks on animated limbs.
  vec3 subdivisions = clamp(splatRadii * 24., vec3(1.8), vec3(15.));
  vec3 cell = unitSurface * subdivisions + vec3(.37,.14,.62);
  vec3 sampled = floor(cell) + smoothstep(vec3(.28),vec3(.72),fract(cell));
  vec3 coarseSurface = unitSurface + (sampled - cell)/subdivisions;
  vec3 normal = normalize(transpose(inverseAxes) * mix(unitSurface,coarseSurface,.68));
  // For a surfel sampled from a continuous mesh, the thin local Z axis
  // already carries the authored surface normal across the footprint.
  float flatness = splatRadii.z / max(.001,min(splatRadii.x,splatRadii.y));
  if (flatness < .21) {
    vec3 planeNormal = normalize(transpose(inverseAxes)*vec3(0.,0.,1.));
    planeNormal *= dot(planeNormal,vec3(-cameraSlope,1.)) < 0. ? -1. : 1.;
    normal = normalize(mix(normal,planeNormal,.94*(1.-smoothstep(.08,.21,flatness))));
  }
  #ifdef FINE_FACE
  {
    // Small flakes of one smooth skin, each bent a little like a cheek.
    vec3 facing=normalize(transpose(inverseAxes)*vec3(0.,0.,1.));
    float side=dot(facing,vec3(-cameraSlope,1.))<0. ? -1. : 1.;
    normal=normalize(transpose(inverseAxes)*(vec3(unitSurface.xy*splatRadii.xy*11.,side)*splatRadii));
  }
  #endif
  #ifdef BEAST_SURFACE
  // Curved skin beneath the coat and across a muzzle rolls into shadow
  // continuously, including between adjacent oriented surface samples.
  if(flatness<.36 && materialFinish.x!=-1.){
    vec3 facing=normalize(transpose(inverseAxes)*vec3(0.,0.,1.));
    float side=dot(facing,vec3(-cameraSlope,1.))<0.?-1.:1.;
    #if defined(VULTURE) || defined(MINOTAUR) || defined(CENTIPEDE_FACE) || defined(CENTIPEDE_SHELL) || defined(CYCLOPS_HIDE)
    // Let the sampled brow and cheek planes carry highlights across splats.
    vec3 curved=vec3(unitSurface.xy*.064,side);
    #elif defined(HOUND_SKIN) || (defined(GRIZZLY_COAT) && defined(REBUILT_CREATURE))
    vec3 curved=vec3(unitSurface.xy*.045,side);
    #else
    vec3 curved=vec3(unitSurface.xy*.30,side);
    #endif
    normal=normalize(transpose(inverseAxes)*(curved*splatRadii));
  }
  #endif
  vec3 surface = splatRadii * unitSurface;
  #ifdef FOLK_SPLAT
  // Which way the skin faces here, and how light it is, change across it.
  vec2 patchAt=surface.xy;
  vec3 restNormal=vec3(dot(bendOfSkin.xy,patchAt),dot(bendOfSkin.yz,patchAt),1.);
  normal=normalize(transpose(inverseAxes)*(restNormal*splatRadii));
  restNormal=normalize(restNormal+2.*cross(splatRotation.xyz,cross(splatRotation.xyz,restNormal)+splatRotation.w*restNormal));
  float openSkin=clamp(bendOfSkin.w+dot(toneOfSkin.zw,patchAt),0.,1.);
  #endif
  surface = splatCenter + surface + 2. * cross(splatRotation.xyz,
    cross(splatRotation.xyz,surface) + splatRotation.w*surface);
  #ifdef FOLK_SPLAT
  vec4 studySpot=vec4(clamp(spotOfStudy.xyz+driftOfStudy*(surface-splatCenter),0.,1.),spotOfStudy.w);
  vec3 tintOfSkin=baseColor*clamp(1.+dot(toneOfSkin.xy,patchAt),.35,1.65);
  #define baseColor tintOfSkin
  #endif
  #endif
  vec3 viewDirection = transpose(mat3(viewMatrix)) * normalize(vec3(-cameraSlope, 1.));
  vec3 key = daylight.direction;
  #ifdef FITTED_STEEL
    if(cutEdge.x!=0.){
      vec2 d=splatRadii.xy*unitSurface.xy;
      vec2 uv=vec2(d.x-d.y*cutEdge.z,d.y);
      if(any(greaterThan(sign(cutEdge.xy)*uv,abs(cutEdge.xy)))) discard;
      vec3 face=vec3(dot(bend.xy,d),dot(bend.yz,d),1.);
      normal=normalize(transpose(inverseAxes)*(face*splatRadii));
      if(dot(normal,vec3(-cameraSlope,1.))<0.) normal=-normal;
      opacity=1.-smoothstep(1.16,1.2544,rr);
    }
  #endif
  #ifdef CINDER_VESSEL
    if(materialFinish.x>0.){
      // Carry the turned profile's normal across each plate, including its curved rim.
      vec3 axis = vec3(0.,0.,1.);
      vec3 face = axis + 2.*cross(splatRotation.xyz,cross(splatRotation.xyz,axis)+splatRotation.w*axis);
      float radial = length(face.xz);
      vec2 ring = surface.xz/max(.00001,length(surface.xz));
      float rise = face.y + (materialFinish.x<.1 ? mix(7.,18.,smoothstep(-.04,.05,surface.y)) : 0.)*(surface.y-splatCenter.y)*radial;
      normal = normalize(mat3(modelViewMatrix)*vec3(ring.x*radial,rise,ring.y*radial));
      if(dot(normal,vec3(-cameraSlope,1.)) < -.08) discard;
      opacity=max(opacity,1.-smoothstep(1.07,1.2544,rr));
    }
  #endif
  vec3 normalWorld = transpose(mat3(viewMatrix)) * normal;
  #ifdef SWORD_BLADE
    float rusty=0., flake=0.;
    if(graftRust>0.){
      // It spreads from pits until all of it is brown, and only then gives way,
      // the thin tip first and the sleeve at last.
      float pit=paintField(surface*vec3(95.,31.,95.)+4.3);
      flake=paintField(surface*vec3(310.,170.,310.)+9.1);
      float left=${(1/(swordPoint.tip-swordPoint.socket)).toFixed(5)}*(${swordPoint.tip.toFixed(5)}-surface.y);
      float holds=.64*clamp(left,0.,1.)+.25*pit+.11*flake;
      float eaten=1.04*smoothstep(.34,1.,graftRust)-.02;
      if(holds<eaten)discard;
      rusty=max(smoothstep(0.,.3,graftRust*5.2-.85*pit-.35*flake-.25*clamp(left,0.,1.)),step(0.,eaten)*(1.-smoothstep(0.,.10,holds-eaten)));
    }
  #endif
  #ifdef SWORD_AMETHYST
    // It thins out grain by grain, once the light in it has sunk.
    if(amethystGone>0. && .55*paintField(surface*230.+3.1)+.45*paintField(surface*610.+8.7)<smoothstep(.34,1.,amethystGone))discard;
  #endif
  #ifdef CUT_SECTION
  if (dot(vec4(surface,1.),cutPlane)<0.) discard;
  #endif
  #ifdef CORPSE_DECAY
    // A wound moves its surface inwards, and is asked again at the end.
    vec2 withering=vec2(1.,0.);
    #if !defined(ENEMY_WOUNDS)
      bool settled=decay>0.;
    #elif defined(SOLID_SKIN)
      bool settled=false;
    #else
      bool settled=decay>0. && woundNear==0;
    #endif
    if (settled) {
      withering=witherAt(cameraPosition+transpose(mat3(viewMatrix))*(depth*vec3(cameraSlope,-1.)));
      if (withering.x<0.) discard;
    }
  #endif
  #ifdef FRONT_ONLY
    float frontZ = -projectionMatrix[2][2] + projectionMatrix[3][2] / depth;
    #ifdef BEAST_SURFACE
      // Skin is solid or not there at all. Leave out all that may yet be
      // discarded: its rim, and whatever gives way to an eye.
      #if defined(JACKAL_COAT) || defined(HOUND_SKIN)
        if (rr > .9) discard;
      #else
        if (rr >= 1.) discard;
      #endif
      #if defined(CHIMERA_GAZE) || defined(HOUND_SKIN)
        if (length(orbitSpace(surface)) < 2.4) discard;
      #endif
    #else
      if (opacity < FRONT_SOLID) discard;
    #endif
    if (abs(frontZ) > 1.) discard;
    gl_FragDepth = frontZ * .5 + .5;
    gl_FragColor = vec4(1.);
  #else
  // The same brush coordinates span adjacent splats within an articulated part.
  vec3 brush = vec3(surface.x*11. + surface.y*2.2, surface.y*8. - surface.z*1.8, surface.z*10. + surface.x*2.);
  float coarse = paintField(brush);
  float metal = materialFinish.x;
  float roughness = materialFinish.y;
  #ifdef HORN_GRAIN
  // The colour of a horn without the light on it, and how much light reaches it.
  vec3 hornPigment=baseColor;
  float hornOpen=1.;
  #endif
  float cloud = cloudSun(cameraPosition+transpose(mat3(viewMatrix))*(depth*vec3(cameraSlope,-1.)));
  #ifdef BODY_SHADE
    cloud*=bodyLight.x;
  #endif
  float incidence=dot(normalWorld,key)+(coarse-.5)*.13;
  float sunlight,sky;
  vec3 directLight=daylight.direct, ambientLight=daylight.ambient;
  #ifdef BAKED_FIGHTER
  if(weather.enabled){
    vec2 response=fighterResponse(.5+.5*incidence,.5+.5*normalWorld.y).rg;
    sunlight=cloud*response.x;
    sky=response.y;
    directLight=weather.direct;
    ambientLight=weather.ambient;
  }else
  #endif
  {
    sunlight=cloud*skyDiffuse(incidence);
    sky=smoothstep(-.8,.9,normalWorld.y);
  }
  vec3 skyHere=daylight.ambient, sunHere=daylight.direct;
  #ifdef BODY_SHADE
    // Warm earth fills a shadow on a body as much as the blue sky does.
    vec3 shadowTint=bodyLight.y*mix(vec3(1.),dot(ambientLight,vec3(.28,.56,.16))*vec3(1.10,.96,.86)/max(ambientLight,vec3(.001)),.5*max(0.,1.-bodyLight.x));
    ambientLight*=shadowTint; skyHere*=shadowTint; sunHere*=min(1.,bodyLight.x);
    #ifdef FINE_FACE
      // Blue light alone makes brown skin gray. Blood and the lit ground keep it warm in the shade.
      if(roughness>.5 && roughness<.9)ambientLight=mix(ambientLight,dot(ambientLight,vec3(.28,.56,.16))*vec3(1.34,.96,.74),.8);
    #endif
  #endif
  vec3 fillLight = ambientLight*(.59+.68*sky);
  vec3 illumination = fillLight + sunlight*directLight;
  vec3 emberColor = vec3(1.0,.284,.056) * emberLight.w;
  float fireDiffuse = max(dot(normalWorld,emberLight.xyz),0.);
  illumination += emberColor * (.16 + fireDiffuse);
  vec3 lit = baseColor * illumination * mix(.82,1.13,coarse);
  #ifdef FINE_FACE
  {
    vec3 halfway=normalize(key+viewDirection);
    float toward=max(0.,dot(normalWorld,halfway)),grazing=pow(1.-abs(dot(normalWorld,viewDirection)),4.);
    if(roughness>.9){
      // Hair, with a dull light along it.
      lit=baseColor*illumination*(.88+.24*coarse)+directLight*cloud*.012*pow(toward,9.);
    }else if(roughness>.5){
      // Light goes a little way into skin, and comes out warm past the edge of the shade.
      float edge=incidence+.16,warm=smoothstep(-.12,.16,edge)*(1.-smoothstep(.16,.62,edge));
      lit=baseColor*(illumination+directLight*cloud*warm*vec3(.17,.055,.025))*mix(.94,1.05,coarse)
        +directLight*cloud*.030*pow(toward,14.)+fillLight*.050*grazing;
    }else{
      lit=baseColor*illumination*1.04+fillLight*(.018+.16*grazing)+directLight*cloud*.40*pow(toward,220.);
    }
  }
  #endif
  #ifdef RIDING_OUTFIT
    // The two swatches on the tailor's bottom row are suede and oiled
    // leather. Project in the moving bone's own frame, across patch seams.
    if(metal==0.){
      bool trousers=roughness>.92;
      bool velvet=roughness>.955,linen=roughness>.985,satin=roughness<.4;
      vec2 grain=vec2(surface.x+.71*surface.z,surface.y+.46*surface.z);
      vec2 uv=1.-abs(mod(grain*(trousers ? 5.4 : 5.9),2.)-1.);
      vec2 cell=vec2(trousers ? 0. : 2.,0.);
      vec3 dye=texture2D(ridingAtlas,(cell+.045+.91*uv)/vec2(3.,2.)).rgb;
      float nap=sqrt(dot(dye,vec3(.32,.58,.1)));
      float grainScale=1.-smoothstep(.003,.016,length(fwidth(surface)));
      float pores=grainScale*(paintField(surface*330.)-.5);
      float marbling=paintField(surface*91.+.57*coarse)-.5;
      if(linen){
        // Thin cloth scatters light through its folds, which keeps them pale.
        vec3 through=mix(illumination,vec3(dot(illumination,vec3(.28,.56,.16))),.35);
        float weave=grainScale*(paintField(surface*vec3(610.,370.,610.))-.5);
        lit=baseColor*(.66*through+.12*fillLight)*(1.+.12*weave+.09*marbling);
      }else if(velvet){
        // Upright pile is darkest face on and lights up where it turns away.
        float turned=1.-abs(dot(normalWorld,viewDirection));
        float pile=turned*turned*(.55+.45*turned);
        lit=baseColor*illumination*(.62+.35*pores+.25*marbling)
          +illumination*vec3(.052,.053,.062)*pile*(1.+.8*pores);
      }else if(satin){
        // Long threads lie side by side and throw a broad, soft gleam.
        vec3 halfway=normalize(viewDirection+key);
        float gleam=pow(max(0.,abs(dot(normalWorld,halfway))),9.),turned=1.-abs(dot(normalWorld,viewDirection));
        lit=baseColor*illumination*(.78+.10*marbling+.45*turned)
          +(baseColor*.75+vec3(.030,.022,.026))*gleam*(.34*fillLight+.55*directLight*cloud);
      }else if(trousers){
        float grazing=pow(1.-abs(dot(normalWorld,viewDirection)),3.);
        // Diffuse sky light through warm fibers without losing the tan in shade.
        vec3 fabricLight=mix(illumination,vec3(dot(illumination,vec3(.28,.56,.16))),.56);
        lit=baseColor*fabricLight*(.19+1.68*nap+.40*pores+.20*marbling+.09*grazing);
      }else{
        float shine=pow(max(0.,dot(normalWorld,normalize(viewDirection+key))),25.);
        float wear=clamp(.21+4.1*nap+.29*pores+.21*marbling,.45,1.73);
        vec3 gleam=(.045*fillLight+.15*directLight*cloud*shine)*wear;
        lit=lit*wear+gleam*(1.-roughness)*2.;
      }
    }
  #endif
  #ifdef FOREARM_SKIN
    if(splatCenter.y<-.162 && metal==0.){
      // Fine pores and shallow creases cross the glove in rest space.
      // Filter the grain away as individual pores become subpixel.
      float detail=1.-smoothstep(.35,1.3,length(fwidth(surface))*750.);
      float pore=paintField(surface*680.);
      float fold=paintField(vec3(surface.x*115.,surface.y*320.,surface.z*135.));
      lit*=1.+detail*(.25*(pore-.5)-.14*smoothstep(.61,.79,fold));
      float sheen=pow(max(dot(normalWorld,normalize(key+viewDirection)),0.),18.);
      lit+=.075*cloud*directLight*sheen*baseColor;
    }
  #endif
  #ifdef CINDER_VESSEL
    if(metal>0.){
      // Weathering spans the entire curved surface. Fine flecks fade into the
      // olive finish at gameplay distance so turning pots don't sparkle.
      float mottle=paintField(surface*37.)*.65+paintField(surface*89.+4.)*.35;
      float detail=1.-smoothstep(.45,1.5,length(fwidth(surface))*530.);
      float grain=paintField(surface*530.+13.);
      float pock=smoothstep(.71,.91,grain)*detail;
      vec3 patina=baseColor*mix(.68,1.20,mottle)*mix(.74,1.,smoothstep(-.105,.015,surface.y));
      patina+=vec3(.15,.13,.066)*pock;
      float sheen=pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),13.);
      lit=patina*illumination+sunHere*sheen*(.067+.045*mottle)*(1.-.65*pock);
    }
  #endif
  #ifdef REWARD_SURFACE
    #ifdef KEEPER_TEXTILE
    vec2 cutUV=textile.xy+unitSurface.xy*clothUVStep;
    if(textile.z>=13.){
      // Cut the weave in garment space. Splat footprints carry it across the
      // moving surface; fine yarn averages out as it approaches a screen pixel.
      vec2 loom=cutUV*clothCutSize;
      vec2 uv=1.-abs(mod(loom*2.7,2.)-1.);
      vec3 fibers=texture2D(rewardAtlas,(vec2(.025)+uv*.95)/vec2(3.,2.)).rgb;
      float nap=sqrt(dot(fibers,vec3(.26,.56,.18)));
      float chevron=abs(fract(loom.x/.060)-.5)*.060;
      float yarn=(loom.y+chevron)/.0105;
      float twill=cos(6.28318*yarn)*(1.-smoothstep(.16,.62,fwidth(yarn)));
      float rib=cos(6.28318*loom.x/.060)*(1.-smoothstep(.18,.66,fwidth(loom.x/.060)));
      float grazing=pow(1.-abs(dot(normalWorld,viewDirection)),3.);
      vec3 wool=baseColor*(.65+2.3*nap+.14*twill+.105*rib);
      if(textile.z==14.){
        float line=loom.x/.044, width=max(.045,.5*fwidth(line));
        float stripe=(1.-smoothstep(.035,.035+width,abs(fract(line+.5)-.5)))*(1.-smoothstep(.25,.7,width));
        wool=mix(wool,vec3(.156,.137,.130),.60*stripe);
      }
      lit=wool*(illumination+vec3(.29,.27,.27)*grazing)+baseColor*.16*grazing;
    }else
    #else
    vec2 cutUV=textile.xy+.012*unitSurface.xy;
    #endif
    if(textile.z>=7.){
      float tile=textile.z-7.;
      vec2 uv=cutUV;
      if(tile==2.)uv=vec2(.5+.5*(surface.x-textile.y)/textile.x,(surface.z+.234)/.307);
      if(tile==3. || tile==5.)uv=1.-abs(mod(vec2(surface.x*6.9+surface.y*4.1,surface.z*4.1+surface.y*1.7),2.)-1.);
      vec2 cell=vec2(mod(tile,3.),1.-floor(tile/3.));
      vec3 scan=texture2D(tailorAtlas,(cell+clamp(uv,.015,.985))/vec2(3.,2.)).rgb;
      if(tile==0.){
        float pile=sqrt(dot(scan,vec3(.35,.52,.13)));
        float rim=pow(1.-abs(dot(normalWorld,viewDirection)),2.);
        lit=baseColor*(.65+2.8*pile)*(illumination+vec3(.52,.38,.39)*rim);
      }else lit=mix(lit,scan*(.88*skyHere+.68*illumination),tile==2.?.97:tile==4.?.72:.82);
    }else if(textile.z>=0.){
      float tile=textile.z;
      vec2 uv=textile.xy;
      if(tile<.5){
        uv=clamp(vec2(.5+surface.x/.42,(surface.y+.245)/.58),.015,.985);
      }else if(abs(tile-4.)>.5){
        uv=1.-abs(mod(vec2(surface.x*3.8+surface.z*2.9,surface.y*3.4+surface.z*1.3),2.)-1.);
      }else{
        uv=vec2(.5+(uv.x-.5)*sin(3.14159*uv.y)*.48,.055+.89*uv.y);
      }
      vec2 offset=vec2(mod(tile,3.),1.-floor(tile/3.));
      vec3 albedo=texture2D(rewardAtlas,(offset+clamp(uv,.015,.985))/vec2(3.,2.)).rgb;
      float exposure=tile<.5?1.64:tile==3.?2.65:tile==2.?2.30:1.52;
      vec3 dyed=albedo*exposure*(.80*skyHere+.47*illumination);
      if(tile==2.)dyed=lit*(.64+3.4*sqrt(dot(albedo,vec3(.26,.55,.19))));
      lit=mix(lit,dyed,tile<.5?.94:tile==4.?.80:.67);
    }
  #endif
  ${treeShading}
  #ifdef TREE_GOUGES
    for(int i=0;i<3;i++){
      vec4 cut=woodCuts[i];
      if(cut.w<=0.)continue;
      vec3 offset=surface-cut.xyz;
      float span=length(offset)/cut.w;
      float lip=max(.0,1.-span*span);
      float across=dot(offset,woodNormals[i]);
      float grain=paintField(vec3(surface.x*138.,surface.y*24.,surface.z*138.));
      float width=.070*lip+.012*(grain-.5);
      float band=1.-smoothstep(width-.009,width+.006,abs(across));
      float groove=1.-smoothstep(.0,.032*lip+.001,abs(across));
      vec3 torn=mix(vec3(.36,.195,.084),vec3(.54,.34,.17),grain)
        *mix(.60,1.08,smoothstep(-.012,.022,across));
      lit=mix(lit,torn*illumination*(1.-.66*groove),band*(1.-smoothstep(.83,1.,span)));
    }
  #endif
  #ifdef LION_LIMB
    // Skin coordinates run around the leg and down the tendon, avoiding
    // the folding and bullseyes of a planar projection on round toes.
    vec2 uv=hairUV.xy+unitSurface.xy*hairUV.zw;
    vec2 tile=vec2(1.,1.);
    #ifdef LION_PAW
      tile=roughness>.8?vec2(0.):vec2(1.,0.);
    #endif
    vec3 fur=lionCoat(uv,tile);
    #ifndef LION_PAW
      vec3 upper=lionCoat(uv,vec2(0.,1.));
      fur=mix(fur,upper,.64*smoothstep(.56,.99,hairUV.y));
    #endif
    vec3 pigment=roughness>.8?mix(baseColor,fur*vec3(.75,.72,.68),.82):
      roughness>.5?mix(baseColor,fur,.61):baseColor;
    lit=pigment*(1.16*fillLight+.67*sunlight*sunHere+fireDiffuse*emberColor*.25);
  #endif
  #ifdef CHIMERA_HIDE
  vec2 hideUV=1.-abs(mod(vec2(surface.x+.63*surface.z,surface.y+.31*surface.z)*1.85,2.)-1.);
  vec2 tile=vec2(mod(hideTile,2.),1.-floor(hideTile*.5));
  vec3 coat=texture2D(bossHide,(tile+.02+.96*hideUV)*.5).rgb;
  lit=mix(baseColor,coat,.78)*illumination;
  #endif
  #ifdef BEAST_SURFACE
  #ifdef GRIZZLY_COAT
  // On the hides, the splat's own color is only a tint.
  vec3 hidePigment=baseColor;
  #endif
  #if defined(GRIZZLY_COAT) && !defined(REBUILT_CREATURE)
  if(metal>=0.){
    if(roughness<.30){
      // Worn horn.
      float shine=pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),34.);
      float grain=paintField(surface*vec3(160.,60.,160.));
      lit=baseColor*(.72+.5*grain)*(1.15*fillLight+.6*sunlight*sunHere)+sunHere*.11*shine;
    }else{
      vec3 nz=vec3(0.,0.,1.);
      vec3 localN=nz+2.*cross(splatRotation.xyz,cross(splatRotation.xyz,nz)+splatRotation.w*nz);
      vec3 hide;
      if(roughness>.90){
        // Under the long hair is only dark wool. A picture of fur would show
        // through between the hairs, flat as it is.
        hide=vec3(.062,.039,.026)*(.55+.9*paintField(surface*vec3(46.,46.,30.)));
      }else if(roughness>.80)hide=.55*grizzlyHide(vec2(2.,0.),surface,localN,2.2);
      else if(roughness>.70)hide=grizzlyHide(vec2(0.,1.),surface,localN,2.4);
      else if(roughness>.60)hide=grizzlyHide(vec2(1.,0.),surface,localN,1.7);
      else if(roughness>.50)hide=grizzlyHide(vec2(2.,1.),surface,localN,2.4);
      else hide=grizzlyHide(vec2(1.,1.),surface,localN,4.2);
      hidePigment=hide*baseColor*2.;
      lit=hidePigment*(1.30*fillLight+.52*sunlight*sunHere+emberColor*(.16+.50*fireDiffuse));
      // The sky catches the nap along the edge of every limb, and so sets the
      // brown of the coat off from the brown of the ground.
      float edge=1.-abs(dot(normalWorld,viewDirection));
      // Where hair grows, the hair does that.
      lit+=(roughness>.80 ? .12 : 1.)*(.055+.9*hidePigment)*skyHere*edge*edge*edge*(.35+.65*smoothstep(-.4,.7,normalWorld.y));
      if(roughness<.70)lit+=sunHere*.05*pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),18.);
    }
  }
  #endif
  #ifdef REBUILT_CREATURE
  #ifdef LION_MOUTH
  if(metal==-8.){
    float exposure=smoothstep(.13,.47,-surface.z);
    float grain=paintField(surface*vec3(177.,119.,162.));
    vec3 pigment=baseColor;
    vec3 nz=vec3(0.,0.,1.);
    vec3 localN=nz+2.*cross(splatRotation.xyz,cross(splatRotation.xyz,nz)+splatRotation.w*nz);
    if(roughness<.20){
      // Reconstruct the enamel normal across adjacent splats from the
      // canine's curved centerline. The highlight follows the full tooth.
      float side=sign(surface.x);
      float lengthY=mix(.119,.077,lionLowerJaw)*(side<0.?.97:1.);
      float down=mix(-1.,1.,lionLowerJaw);
      float t=clamp((surface.y-mix(-.115,-.243,lionLowerJaw))*down/lengthY,0.,.998);
      vec2 radius=mix(vec2(.0185,.027),vec2(.0135,.0195),lionLowerJaw);
      float hook=mix(.039,.014,lionLowerJaw);
      vec2 center=vec2(side*(mix(.115,.082,lionLowerJaw)-.115*lengthY*t*t),
        mix(-.444,-.442,lionLowerJaw)+hook*t*(.18+.82*t));
      vec2 radial=normalize((surface.xz-center)/(radius*radius));
      vec2 slope=vec2(-side*.23*lengthY*t,hook*(.18+1.64*t));
      localN=normalize(vec3(radial.x,down*(.12-dot(radial,slope)/lengthY),radial.y));
      float stain=1.-smoothstep(.03,.35,t+.045*(grain-.5));
      float angle=atan(radial.y,radial.x);
      float flute=.5+.5*cos(7.*angle+.8*sin(angle)-2.3*t);
      pigment*=mix(vec3(1.02,1.03,1.01),vec3(.49,.36,.24),stain);
      pigment*=(.96+.08*grain)*(1.-.09*flute*flute*(1.-t));
    }
    vec3 n=normalize(mat3(modelMatrix)*localN);
    if(dot(n,viewDirection)<0.) n=-n;
    vec3 lamp=key;
    float diffuse=skyDiffuse(dot(n,lamp));
    float sheen=pow(max(0.,dot(n,normalize(lamp+viewDirection))),roughness<.3?42.:25.);
    if(roughness>.75){
      vec3 plate=(partToPlate*vec4(surface,1.)).xyz;
      float furY=roughness>.85?clamp(.833+(-surface.y-.238)*.83,.826,.913)
                              :clamp(plate.y-.045,.48,.576);
      vec4 face=studyView(0.,vec2(plate.x,furY)),side=studyView(1.,vec2(plate.z,furY));
      float weight=smoothstep(.27,.88,abs(localN.x));
      pigment=mix(pigment,mix(face.rgb,side.rgb,weight*side.a),.80);
      lit=pigment*(1.12*fillLight+.52*diffuse*sunHere);
    }else{
      float enamel=1.-smoothstep(.29,.40,roughness);
      float cavity=mix(.23,1.,exposure)*mix(.84,1.,enamel);
      #ifdef HORN_GRAIN
      hornPigment=pigment;hornOpen=cavity;
      #endif
      vec3 light=skyHere*(.54+.35*max(n.y,0.))+.76*sunHere*diffuse
        +emberColor*.28*fireDiffuse;
      lit=pigment*light*cavity*(.91+.14*grain);
      lit+=sunHere*.16*sheen*cavity*mix(.27,1.,enamel);
      if(enamel>.5){
        // Broad reflected sky and a narrow catchlight roll over polished enamel.
        vec3 reflection=reflect(-viewDirection,n);
        float band=reflection.y-.29;
        float skyband=exp(-18.*band*band)*smoothstep(-.6,.6,-reflection.z);
        #ifdef GRIZZLY_COAT
        // Old, stained teeth hardly mirror the sky.
        lit=lit*vec3(.92,.82,.64)+skyHere*.03*skyband*cavity;
        #else
        lit+=skyHere*.13*skyband*cavity;
        #endif
      }else if(abs(roughness-.49)<.003){
        float papillae=paintField(surface*vec3(426.,178.,341.));
        lit*=.87+.26*papillae;
        lit+=vec3(.027,.020,.022)*pow(max(0.,1.-abs(dot(n,viewDirection))),3.)*cavity;
        #ifdef GRIZZLY_TONGUE
        // Wet, with small buds that break up the shine.
        float buds=smoothstep(.45,.75,paintField(surface*vec3(610.,300.,520.)));
        lit=pigment*light*(.62+.38*exposure)*(.76+.34*papillae-.16*buds);
        lit+=(sunHere*.30*pow(max(0.,dot(n,normalize(lamp+viewDirection))),46.)+skyHere*.10*pow(max(0.,1.-abs(dot(n,viewDirection))),2.))*(.25+1.3*papillae);
        #endif
      }
    }
  }else
  #endif
  #if defined(CENTIPEDE_FACE) || defined(MINOTAUR)
  if(metal==-8.){
    lit=baseColor*(.69*fillLight+.32*sunlight*sunHere)
      +sunHere*.038*pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),42.);
    #ifdef MINOTAUR
      // Muzzle leather follows the nostril hollows across the whole nose.
      vec2 uv=vec2(.504-.49*surface.x,.626-.84*(surface.y-.169));
      vec3 leather=studyView(0.,uv).rgb;
      float nose=1.-step(.4,roughness);
      float wet=pow(max(0.,dot(normalWorld,normalize(viewDirection+key))),28.);
      lit*=mix(vec3(1.),.51+3.2*leather,nose);
      lit+=sunHere*.038*wet*(.34+coarse)*smoothstep(.003,.041,baseColor.r)*nose;
    #endif
  }else
  #endif
  #ifdef CHIMERA_GAZE
  if(metal==-6.){
    if(rr>=1.)discard;
    vec3 pos=orbitSpace(surface);
    if(pos.z<.08)discard;
    vec3 n=normalize(transpose(mat3(viewMatrix))*transpose(inverseAxes)*unitSurface);
    #ifdef GRIZZLY_COAT
    lit=personEye(unitSurface,n,viewDirection,key,sky);
    #else
    lit=eyeball(unitSurface,n,viewDirection,key,sky,emberLight);
    #endif
  #ifdef GRIZZLY_COAT
  }else if(metal==-2.){
    // The nose is a person's: bare, weathered and a little greasy.
    float pore=paintField(surface*420.);
    hidePigment=baseColor*(.72+.38*coarse+.22*pore);
    lit=hidePigment*(1.30*fillLight+.52*sunlight*sunHere+emberColor*(.16+.50*fireDiffuse));
    lit+=sunHere*.075*pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),22.)*(.5+pore);
  #endif
  }else if(metal==-7.){
    #ifdef MINOTAUR
      float crease=1.-smoothstep(.04,.13,abs(roughness-.69));
      vec3 skin=minotaurFace(surface,coarse)*(.43+.57*smoothstep(.56,.91,roughness))*(1.-.42*crease);
    #else
      vec3 coord=(partToPlate*vec4(surface,1.)).xyz;
      vec3 front=orbitalStudy(0.,coord.xy,sign(surface.x)).rgb;
      vec3 side=orbitalStudy(1.,coord.zy,sign(surface.x)).rgb;
      vec3 skin=mix(front,side,.37*smoothstep(.67,.95,roughness));
    #endif
    #ifdef CENTIPEDE_FACE
      #ifdef ELDER_BROOD
        float crease=1.-smoothstep(.035,.17,abs(roughness-.69));
        skin*=mix(vec3(.30,.22,.27),vec3(1.),smoothstep(.56,.94,roughness))*(1.-.56*crease);
      #else
        vec3 lid=orbitSpace(surface);
        float fold=smoothstep(.04,.51,lid.y)*(1.-smoothstep(.76,1.33,lid.y));
        skin=mix(skin,vec3(.34,.205,.151)*(.77+.4*coarse),.52*fold*(1.-smoothstep(.75,.92,roughness)));
        skin*=.68+.32*smoothstep(.54,.62,roughness);
      #endif
    #endif
    lit=mix(skin,baseColor,.16*(1.-smoothstep(.75,.95,roughness)))*
      (1.30*fillLight+.52*sunlight*sunHere+emberColor*(.16+.50*fireDiffuse));
  }else
  #endif
  if(metal>=0.){
    #ifdef CHIMERA_GAZE
      vec3 pos=orbitSpace(surface);
      #ifdef ELDER_BROOD
        if(pos.z>-.8 && pos.z<2.1 && length(pos.xy)<1.075)discard;
      #else
        if(pos.z>-.8 && pos.z<2.1 && dot(pos.xy/vec2(1.06,.71),pos.xy/vec2(1.06,.71))<1.) discard;
      #endif
    #endif
    vec3 coord=(partToPlate*vec4(surface,1.)).xyz;
    vec3 nz=vec3(0.,0.,1.);
    vec3 normalLocal=nz+2.*cross(splatRotation.xyz,cross(splatRotation.xyz,nz)+splatRotation.w*nz);
    #ifdef CHIMERA_RAM
    vec3 pigment;
    if(ramSample.z<.5){
      #ifdef CHIMERA_GAZE
      float eyeSide=surface.x>=0.?1.:-1.;
      vec4 sideView=orbitalStudy(1.,coord.zy,eyeSide);
      vec4 faceView=orbitalStudy(0.,coord.xy,eyeSide);
      #else
      vec4 sideView=studyView(1.,coord.zy),faceView=studyView(0.,coord.xy);
      #endif
      float side=smoothstep(.29,.80,abs(normalLocal.x)-.32*abs(normalLocal.z));
      pigment=mix(mix(baseColor*.45,faceView.rgb,faceView.a),sideView.rgb,side*sideView.a);
      float poll=smoothstep(.55,.72,coord.z);
      vec4 wool=studyView(2.,vec2(.5+(coord.x-.5)*.67,.30+.48*coord.y));
      pigment=mix(pigment,wool.rgb,poll*wool.a);
    }else{
      vec3 localOffset=surface-splatCenter;
      vec2 uv=ramSample.xy+vec2(.45*localOffset.x,-.43*localOffset.y);
      if(ramSample.z<1.5){
        vec3 fiber=studyView(2.,uv).rgb;
        float collar=smoothstep(1.07,1.21,ramSample.z+.023*(coarse-.5));
        vec3 underwool=mix(vec3(.037,.028,.023),vec3(.22,.108,.052),collar);
        pigment=underwool*(.63+3.2*fiber)+fiber*.49;
        #ifdef CHIMERA_RAM_NECK
        vec3 bodyP=surface+ramMount;
        vec3 shortFur=lionBodyFur(bodyP,.5-bodyP.y/1.30);
        float roots=smoothstep(1.13,1.33,ramSample.z+.026*(coarse-.5));
        pigment=mix(pigment,mix(shortFur,vec3(.18,.093,.048),.15),roots);
        #endif
      }else if(ramSample.z<2.5){
        uv=ramSample.xy+vec2(localOffset.z/1.10,-localOffset.y/1.06)*.68;
        vec4 horn=studyView(1.,uv);
        vec3 keratin=mix(vec3(.16,.111,.065),horn.rgb*vec3(.78,.72,.61),.88*horn.a);
        pigment=keratin*(.94+.85*(ramSample.z-2.));
        #ifdef HORN_GRAIN
        hornPigment=pigment;
        #endif
        pigment+=vec3(.027,.024,.019)*pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),18.);
      }else{
        vec4 detail=studyView(0.,uv);
        pigment=mix(baseColor*.45,detail.rgb,detail.a);
      }
    }
    #else
    #ifdef CENTIPEDE_FACE
    normalLocal.z*=-1.;
    #endif
    float back=smoothstep(.39,.65,coord.z+.48*normalLocal.z);
    float side=smoothstep(.27,.90,abs(normalLocal.x)-.30*abs(normalLocal.z));
    #ifdef CHIMERA_GAZE
    float eyeSide=surface.x>=0.?1.:-1.;
    vec4 front=orbitalStudy(0.,coord.xy,eyeSide),profile=orbitalStudy(1.,coord.zy,eyeSide);
    #else
    vec4 front=studyView(0.,coord.xy),profile=studyView(1.,coord.zy);
    #endif
    vec4 rear=studyView(2.,vec2(1.-coord.x,coord.y));
    vec3 weights=vec3((1.-side)*(1.-back),side,(1.-side)*back)+.0001;
    weights*=vec3(front.a,profile.a,rear.a);
    float coverage=dot(weights,vec3(1.));
    vec3 pigment=coverage>.0001
      ? (front.rgb*weights.x+profile.rgb*weights.y+rear.rgb*weights.z)/coverage
      : baseColor*.45;
    #if defined(CENTIPEDE_FACE) && defined(CHIMERA_GAZE)
      // The lowered scalp faces the camera from above. Sample it along
      // the back of the skull instead of stretching a single forehead row.
      float crown=smoothstep(.26,.39,surface.y)*smoothstep(.27,.76,normalLocal.y);
      vec2 scalp=vec2(.5-.59*surface.x,.21+.27*surface.z);
      vec4 hide=studyView(2.,scalp);
      pigment=mix(pigment,hide.rgb,crown*hide.a);
      // The fold behind the ears turns into dark neck tissue beneath
      // the helmet. It is exposed when the head stretches out to bite.
      float nape=smoothstep(.315,.398,-surface.z+.014*(coarse-.5));
      pigment=mix(pigment,vec3(.013,.006,.008)*(.68+.6*coarse),nape);
      // Recess the amber roots in the brow rather than leaving pale hair
      // from the projected face underneath the moving feelers.
      float arch=surface.y-.28-.21*abs(surface.x);
      float brow=length(vec2((abs(surface.x)-.175)*.5,arch));
      float rim=1.-smoothstep(.04,.12,brow+.028*(coarse-.5));
      pigment*=1.-.81*rim*smoothstep(.17,.38,surface.z);
    #endif
    #ifdef VULTURE
    if(plateRow<.5){
      // The bill narrows to a hook. Project mostly from profile down its
      // sides so that the dark edge tracks the moving lower mandible.
      float bill=1.-smoothstep(.25,.42,coord.z);
      pigment=mix(pigment,profile.rgb,bill*profile.a*smoothstep(.15,.70,abs(normalLocal.x)));
      pigment=mix(pigment,vec3(.122,.049,.043),.38*(1.-smoothstep(.04,.35,coverage)));
    }
    #endif
    #ifdef JACKAL_COAT
    // Bare, leathery tendons emerge through the nap on the inner limbs.
    float flank=smoothstep(.33,.69,roughness)*smoothstep(.03,.83,-normalLocal.z);
    float bare=flank*smoothstep(.23,.76,coarse+.16*sin(coord.y*24.+coord.x*11.));
    pigment=mix(pigment,pigment*vec3(1.62,1.06,.83)+vec3(.039,.016,.011),bare);
    #endif
    #ifdef CHIMERA_COAT
    // The front/profile/rear studies have no view of the crown or spine.
    // Project short coat along the torso and lay mane fibers across the ruff.
    bool torso = plateRow > 2.5;
    float dorsal = smoothstep(.22,.67,abs(normalLocal.y))*(1.-smoothstep(.34,.61,coord.y));
    dorsal = max(dorsal,1.-smoothstep(.09,.31,coord.y));
    vec2 furUV = vec2(surface.x,surface.z);
    if(torso){
      float flank=smoothstep(.25,.66,abs(normalLocal.x))*smoothstep(.07,.21,coord.z)*(1.-smoothstep(.78,.97,coord.z));
      pigment=mix(pigment,profile.rgb,flank*profile.a);
      vec2 uv=vec2(.53,.77)+vec2(coord.x,coord.z)*vec2(.29,.21);
      vec3 grain=texture2D(bossHide,uv).rgb;
      vec3 average=textureLod(bossHide,uv,4.).rgb;
      vec3 undercoat=vec3(.18,.093,.048)*clamp((grain+.025)/(average+.025),.63,1.52);
      undercoat*=.82+.18*smoothstep(.05,.42,coord.z);
      pigment=mix(pigment,undercoat,dorsal);
      #ifdef LION_SKIN
      // A continuous coat across the flank, scapula and haunch. Use the
      // common rest coordinates on both sides of every moving joint.
      vec3 bodyP=(coord-.5)*vec3(-1.24,-1.30,2.55);
      vec3 fur=lionBodyFur(bodyP,coord.y);
      float neck=1.-smoothstep(.055,.26,coord.z);
      pigment=mix(fur,pigment,.17+.64*neck);
      #endif
    }else{
      float ruff=smoothstep(.23,.52,coord.z);
      vec2 uv=.5-.5*cos(vec2(surface.x*3.1,(surface.z-.38*abs(surface.x))*2.5)*3.14159);
      #ifdef GRIZZLY_COAT
      vec3 mane=texture2D(creaturePlate,vec2((.012+.976*uv.x)/3.,.744-.244*uv.y)).rgb;
      // The ears keep the short fur of the study.
      ruff*=1.-smoothstep(.20,.27,abs(surface.x))*smoothstep(.28,.34,surface.y);
      #else
      vec3 mane=texture2D(bossHide,vec2(.015,.52)+uv*vec2(.47,.46)).rgb;
      #endif
      pigment=mix(pigment,mane,dorsal*ruff);
    }
    #endif
    #ifdef CHIMERA_STUDY
    if(baseColor.g < .012 && baseColor.r > .10) pigment=baseColor;
    #endif
    #endif
    #ifdef MINOTAUR
      pigment=minotaurHide(pigment,surface+hideOffset,coord,baseColor,roughness,coarse);
      #ifdef HORN_GRAIN
      if(plateRow<.5 && roughness<.4)hornPigment=pigment;
      #endif
    #endif
    #ifdef GRIZZLY_COAT
    // No black pad: the skin of the cheeks runs on around the nose.
    float pad=(1.-smoothstep(.75,1.25,length(vec2(surface.x/.105,(surface.y-.005)/.085))))*smoothstep(.42,.48,-surface.z);
    pigment=mix(pigment,vec3(.235,.135,.105)*(.66+.62*coarse),pad);
    hidePigment=pigment;
    #endif
    lit=pigment*(1.30*fillLight+.52*sunlight*sunHere+emberColor*(.16+.50*fireDiffuse));
    #ifdef VULTURE
    // Keratin has a narrow, worn highlight. Keep the red skin matte and
    // the feathered areas dark even when the sun is high.
    float horn=plateRow<.5 ? 1.-smoothstep(.18,.36,coord.z) : 0.;
    float worn=paintField(surface*vec3(127.,131.,67.));
    float gloss=pow(max(dot(normalWorld,normalize(viewDirection+key)),0.),mix(16.,34.,horn));
    lit+=sunHere*gloss*mix(.024,.107,horn)*(.3+.89*worn);
    #endif
    #ifdef JACKAL_COAT
    float nap=clamp((.82-roughness)/.65,0.,1.);
    if(nap>.001){
      vec3 tangent=normalize(transpose(mat3(viewMatrix))*inverse(inverseAxes)[1]);
      float gloss=coatLuster(tangent,normalWorld,viewDirection,key);
      lit+=nap*(.032+.066*coarse)*gloss*sunHere;
    }
    #endif
  } else
  #endif
  #if defined(JACKAL_COAT) && !defined(REBUILT_CREATURE)
  if(metal>=0.){
    float grain=paintField(surface*vec3(119.,146.,133.));
    float crease=paintField(surface*vec3(76.,32.,51.)+coarse);
    vec2 uv=1.-abs(mod(vec2(surface.x+.42*surface.z,surface.y-.55*surface.z)*3.7,2.)-1.);
    float nap=texture2D(guardHair,.12+.76*uv).r;
    float wear=.19+.43*coarse+.55*grain+.47*nap-.28*smoothstep(.68,.89,crease);
    // Narrow bands of exposed skin run down the planes of the face and
    // chest. The ragged edge follows rest space through the animations.
    float streak=paintField(surface*vec3(47.,12.,30.)+.78*grain);
    float scab=smoothstep(.57,.83,streak)*smoothstep(.38,.76,crease);
    vec3 skin=baseColor*mix(vec3(1.),vec3(.55,.26,.23),scab);
    #ifdef CHIMERA_GAZE
      // Taper the dark facial markings from the sockets along the muzzle.
      float mark=abs(abs(surface.x)-.102+.059*(surface.y-.12)+.016*(streak-.5));
      float mask=(1.-smoothstep(.015,.057,mark))*smoothstep(.02,.17,-surface.z)
        *smoothstep(-.01,.095,surface.y)*(1.-smoothstep(.17,.25,surface.y));
      skin*=1.-.69*mask;
    #endif
    vec3 sheen=normalize(viewDirection+key);
    float gloss=pow(max(0.,dot(normalWorld,sheen)),19.);
    lit=skin*wear*(1.33*fillLight+.81*sunlight*sunHere+.45*emberColor*fireDiffuse)
      +sunHere*gloss*(.022+.044*grain);
  }
  #endif
  #if defined(JACKAL_COAT) && !defined(REBUILT_CREATURE) && defined(CHIMERA_GAZE)
  vec3 socketP=orbitSpace(surface);
  if(metal>=0. && socketP.z>-.75 && socketP.z<1.85 && length(socketP.xy/vec2(1.04,.65))<1.)discard;
  if(metal==-6.){
    if(rr>=1. || socketP.z<.08)discard;
    vec3 eyeNormal=normalize(transpose(mat3(viewMatrix))*transpose(inverseAxes)*unitSurface);
    lit=eyeball(unitSurface,eyeNormal,viewDirection,key,sky,emberLight);
  }else if(metal==-7.){
    float crease=1.-smoothstep(.04,.22,abs(roughness-.69));
    vec3 lid=mix(vec3(.047,.017,.014),vec3(.156,.088,.061),smoothstep(.61,.93,roughness));
    lit=lid*illumination*(1.-.38*crease)*(.5+coarse);
  }else
  #endif
  #if defined(BEASTFOLK) && defined(CHIMERA_GAZE) && !defined(SOLID_SKIN) && !defined(FOLK_SPLAT)
  if(metal==-6.){
    if(rr>=1.)discard;
    lit=eyeball(unitSurface,normalize(transpose(mat3(viewMatrix))*transpose(inverseAxes)*unitSurface),viewDirection,key,sky,emberLight);
  }else
  #endif
  #ifdef HOUND_SKIN
  vec3 socketP=orbitSpace(surface);
  if(metal>-1.5 && metal<1. && socketP.z>-.75 && socketP.z<1.9 && length(socketP.xy/vec2(1.0,.60))<1.)discard;
  if(metal==-6.){
    if(rr>=1. || socketP.z<.0)discard;
    vec3 eyeNormal=normalize(transpose(mat3(viewMatrix))*transpose(inverseAxes)*unitSurface);
    lit=eyeball(unitSurface,eyeNormal,viewDirection,key,sky,emberLight);
  }else if(metal==-7.){
    // Black lids, moist along the rim.
    float rim=1.-smoothstep(.56,.68,roughness);
    lit=vec3(.0042,.0036,.0040)*illumination*(.6+.8*coarse)
      +rim*.03*sunHere*pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),24.);
  }else if(metal==0. && roughness>.5){
    // A short coat, seen as hairs that run down the length of each patch.
    vec4 turn=splatRotation;
    vec3 over=vec3(1.,0.,0.),run=vec3(0.,1.,0.);
    over+=2.*cross(turn.xyz,cross(turn.xyz,over)+turn.w*over);
    run+=2.*cross(turn.xyz,cross(turn.xyz,run)+turn.w*run);
    vec3 nap=vec3(dot(surface,over)*760.,dot(surface,run)*70.,dot(splatCenter,vec3(91.,57.,73.)));
    float hairs=mix(paintField(nap),.5,smoothstep(.45,1.7,length(fwidth(nap.xy))));
    vec3 grain=normalize(transpose(mat3(viewMatrix))*inverse(inverseAxes)[1]);
    grain=normalize(grain+normalWorld*(hairs-.5)*.30);
    lit=baseColor*(1.2*fillLight+.95*sunlight*directLight+.4*emberColor*fireDiffuse)*(.55+.85*hairs);
    lit+=(.016+.075*hairs)*(cloud*coatLuster(grain,normalWorld,viewDirection,key)*directLight
      +coatLuster(grain,normalWorld,viewDirection,emberLight.xyz)*emberColor)
      +.050*hairs*ambientLight*(.22+pow(1.-max(0.,dot(normalWorld,viewDirection)),2.))*smoothstep(-.25,.95,normalWorld.y);
  }else if(metal==0.){
    // The wet, pebbled leather of the nose, and the inside of the mouth.
    float pebble=paintField(surface*vec3(1250.,1250.,900.));
    vec3 wetNormal=normalize(normalWorld+(pebble-.5)*.30*vec3(.6,1.,.4));
    float wet=pow(max(0.,dot(wetNormal,normalize(key+viewDirection))),mix(60.,26.,step(.2,roughness)));
    lit=baseColor*illumination*(.6+.7*pebble)+.30*wet*cloud*directLight+.050*ambientLight*smoothstep(.15,.95,wetNormal.y);
  }else
  #endif
  #ifdef VULTURE
  #ifndef REBUILT_CREATURE
  if(metal>=0.){
    #ifdef VULTURE_FOOT
    // Rest-space projection keeps the same hide across the ankle and toe
    // hinge. Stay inside the opaque skin patches on the original study.
    vec3 foot=surface+footOffset;
    vec2 plane=vec2(foot.x+.41*foot.y,-foot.z-.72*foot.y);
    vec2 tile=1.-abs(mod(plane*vec2(7.2,5.6)+.61,2.)-1.);
    vec3 tendon=vulturePatch(vec2(.36,2.31)+tile*vec2(.245,.20));
    vec2 detail=1.-abs(mod(plane*vec2(18.,13.)+tile*.18,2.)-1.);
    vec3 pores=vulturePatch(vec2(.31,.094)+detail*vec2(.32,.13));
    vec2 shin=1.-abs(mod(vec2(foot.x+.4*foot.z,foot.y+.4*foot.z)*vec2(10.,4.8),2.)-1.);
    vec3 scales=vulturePatch(vec2(.431,3.68)+shin*vec2(.126,.27));
    // A second, finer projection picks up the creases and veins from the
    // back of the centipede's hand, running lengthwise towards the toes.
    vec2 hand=1.-abs(mod(plane*vec2(3.9,3.4)+vec2(.48,.19),2.)-1.);
    vec3 veins=texture2D(humanPlate,vec2((.32+.36*hand.x)/3.,1.-(2.04+.413*hand.y)*.25)).rgb;
    vec3 hide=mix(tendon*vec3(.78,.72,.72),pores,.33)*(.23+2.31*veins);
    hide=mix(hide,scales*.78,smoothstep(-.01,.105,foot.y));
    vec3 pigment=mix(baseColor,hide,.78);
    float horn=1.-smoothstep(.4,.65,roughness);
    vec3 bill=vulturePatch(vec2(.454,.53)+detail*vec2(.094,.22));
    pigment=mix(pigment,baseColor*(.38+1.44*bill),horn);
    float shine=pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),mix(13.,36.,horn));
    lit=pigment*(1.19*fillLight+.54*sunHere*sunlight+emberColor*(.16+.5*fireDiffuse))
      +sunHere*shine*mix(.012,.084,horn);
    #else
    // Reuse the side study's creased wattle hide across the neck and
    // exposed digits. Stay within the folds, away from the beak and eyes.
    vec2 fold=1.-abs(mod(vec2(surface.x+.76*surface.z,surface.y+.28*surface.x)*4.,2.)-1.);
    vec2 uv=vec2(.479+.126*fold.x,.589+.193*fold.y);
    vec3 hide=texture2D(creaturePlate,vec2((1.+uv.x)/3.,1.-uv.y*.25)).rgb;
    lit*=.40+clamp(5.6*dot(hide,vec3(.56,.32,.12)),.14,1.19);
    #ifdef VULTURE_THROAT
      float arc=surface.y-.028*cos(surface.x*21.)+.015*sin(38.*surface.x+12.*surface.z);
      float wrinkle=sin(arc*149.+coarse*3.)+.29*sin(arc*273.);
      lit=mix(lit,hide*illumination,.69)*(.91+.129*wrinkle);
      lit*=.67+.33*smoothstep(-.06,.156,surface.y);
    #endif
    #endif
  }else
  #endif
  if(metal==-8.){
    lit=baseColor*(.65*fillLight+.38*sunlight*sunHere)
      +sunHere*.084*pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),42.);
  }else if(metal < -8.5){
    // The rachis bends through a two-sided vane. Filter out the individual
    // barbs as they become subpixel, retaining the distinct overlapping tips.
    float seed=fract(dot(splatCenter,vec3(71.2,19.6,52.8)));
    float t=clamp(.5+.5*unitSurface.y,0.,1.);
    float u=unitSurface.x+(seed-.5)*.31*sin(3.14*t);
    float lane=(t-.211*abs(u)+.036*u+.028*u*u)*max(10.,splatRadii.y*73.)+seed*7.;
    float grain=sin(6.283*lane)*(.5+.5*cos(lane*2.3));
    float detail=1.-smoothstep(.2,.7,fwidth(lane));
    float split=pow(max(0.,cos(1.47*lane+2.*sin(lane*.78))),9.);
    float edge=abs(u)/sqrt(max(.003,1.-unitSurface.y*unitSurface.y));
    float fray=edge+.19*split*detail+.12*t+.12*smoothstep(.78,.99,t);
    float softness=1.-smoothstep(.17,.31,splatRadii.y);
    float fringe=1.-smoothstep(.76-.23*softness,1.02,fray);
    if(fringe<.16)discard;
    opacity*=fringe;
    float shaft=1.-smoothstep(.01,.043+.43*fwidth(u),abs(u));
    float wear=smoothstep(.70,1.,max(t,edge))*(.5+seed);
    // Follow the rake of the barbs with fine, mip-filtered filament grain.
    float nap=texture2D(guardHair,vec2(.19+.63*(t-.20*abs(u)),.12+.77*abs(u))).r;
    vec3 pigment=baseColor*(.23+.55*t+.14*sign(u)+.50*detail*grain+.97*nap)
      +vec3(.017,.014,.011)*wear+vec3(.065,.057,.047)*shaft*(1.-.84*t)*(.31+.69*detail);
    vec3 axis=normalize(transpose(mat3(viewMatrix))*inverse(inverseAxes)[1]);
    float gloss=pow(max(0.,1.-abs(dot(axis,normalize(viewDirection+key)))),9.);
    lit=pigment*(fillLight+sunHere*(.22+.68*sunlight)+emberColor*fireDiffuse)
      +sunHere*vec3(.019,.023,.032)*gloss*(.4+seed);
  } else
  #endif
  if(metal < -1.5 && metal > -2.5){
    vec3 h=surface/headScale;
    float u=mix(.055,.64,clamp((h.z+faceSpec.x+.023)/(faceSpec.y+faceSpec.x+.023),0.,1.));
    u+=.35*clamp((h.z-faceSpec.y)/(.13-faceSpec.y),0.,1.);
    float v=clamp(.64+(h.y-faceSpec.z)*2.65-.12*(1.-smoothstep(.06,.64,u)),.025,.978);
    vec3 hide=texture2D(beastHide,vec2((faceSpec.w+u)/5.,v)).rgb;
    // Front and lateral reference plates meet behind the orbital arch.
    float halfWidth=faceSpec.w==1.? .245 : faceSpec.w==0.? .215:.194;
    float across=h.x/halfWidth;
    float frontU=clamp(.50+.46*across,.014,.986);
    float frontV=clamp(.665+2.10*(h.y-faceSpec.z)+.58*(h.z-faceSpec.y),.032,.986);
    vec3 front=texture2D(beastFront,vec2((faceSpec.w+frontU)/5.,frontV)).rgb;
    float temple=smoothstep(faceSpec.y+.015,faceSpec.y+.17,h.z)*smoothstep(.40,.92,abs(across));
    hide=mix(front,hide,temple);
    vec3 fill=fillLight+.62*sunlight*sunHere+.42*emberColor*fireDiffuse;
    lit=hide*fill;
    float eye=1.-smoothstep(.045,.105,length((vec2(u,v)-vec2(.64,.64))*vec2(1.,1.35)));
    lit+=vec3(.13,.105,.073)*eye*pow(max(dot(reflect(-viewDirection,normalWorld),key),0.),32.);
  }else if(metal < -4.5){
    vec3 h=surface/headScale;
    vec2 uv=vec2(clamp(.5+h.x*2.4,.03,.97),clamp(.12+1.4*h.y+.1*h.z,.025,.25));
    lit=texture2D(beastFront,vec2((faceSpec.w+uv.x)/5.,uv.y)).rgb*(fillLight+.46*sunlight*sunHere);
  }else if(metal < -3.5){
    vec2 uv=fract(vec2(surface.z*4.+surface.x*4.1,surface.y*5.));
    vec3 hide=texture2D(beastHide,vec2((1.+.10+uv.x*.26)/5.,.47+uv.y*.26)).rgb;
    lit=mix(lit,hide*(1.25*fillLight+.48*sunlight*sunHere),.66);
  }else if(metal < -2.5){
    // Mirror at boundaries to keep the dye and grain continuous across splats.
    vec2 uv=1.-abs(mod(vec2((surface.x+.67*surface.z)*4.4,surface.y*3.8),2.)-1.);
    float grain=texture2D(guardHair,vec2(.12+.76*uv.x,.10+.72*uv.y)).r;
    #if defined(CHIMERA_COAT) || defined(CHIMERA_RAM) || defined(CHIMERA_HIDE) || defined(GRIZZLY_COAT)
    // Short interlocking locks support the sparse, light-catching guard hairs.
    vec2 strandUV=.5+.5*unitSurface.xy;
    vec3 strands=texture2D(guardHair,strandUV).rgb;
    lit=baseColor*(1.24*fillLight+.50*sunlight*sunHere+.26*emberColor)*(.63+.58*grain+.63*strands.r);
    #else
    vec2 coatUV=vec2(.54+.28*uv.x,.77+.21*uv.y);
    vec3 pelt=texture2D(beastFront,vec2((faceSpec.w+coatUV.x)/5.,coatUV.y)).rgb;
    lit=mix(lit,pelt*illumination,.32)*(.78+.44*grain);
    #endif
  }else if(metal<0.){
    float t=clamp(.5+.5*unitSurface.y,0.,1.);
    float seed=fract(dot(splatCenter,vec3(31.7,29.1,51.3)));
    float u=.5+.5*unitSurface.x;
    vec4 fiber=texture2D(guardHair,vec2(mix(u,1.-u,step(.5,seed)),t));
    if(fiber.a<.24)discard;
    opacity*=fiber.a;
    #ifdef VULTURE
      // A tapered tuft separates into uneven filaments near its tip.
      // Integrate them into a soft lock when the gaps become subpixel.
      float strand=unitSurface.x+.17*sin(t*5.+seed*6.)*t;
      float lane=strand*(4.+3.*seed)+.48*sin(t*6.+seed*14.);
      float detail=1.-smoothstep(.19,.63,fwidth(lane));
      float nap=1.-smoothstep(.31,.98,abs(strand)+.53*t*t);
      float filament=.74+detail*(.22*cos(6.283*lane)+.10*sin(15.*lane));
      opacity*=nap*filament;
      if(opacity<.15)discard;
    #elif defined(REBUILT_CREATURE) || defined(JACKAL_COAT) || defined(GRIZZLY_COAT)
      // A guard-hair tuft tapers to separated filaments. Integrate thin
      // strands at distance so turning the head does not produce a shimmer.
      float across=unitSurface.x-.12*sin(4.*t+seed*6.)*t;
      float envelope=1.-smoothstep(.78,1.,abs(across)/max(.09,1.-.83*t));
      float lane=(across+.14*t*t)*4.6+seed;
      float width=min(.5,fwidth(lane));
      float filament=1.-smoothstep(.19-width*.28,.46+width*.28,abs(fract(lane)-.5));
      filament=mix(filament,.56,smoothstep(.19,.47,width));
      opacity*=envelope*(.24+.70*filament);
      #ifdef GRIZZLY_COAT
        // It comes out of the skin gradually, and thins to nothing.
        opacity*=smoothstep(0.,.30,t)*(1.-.55*smoothstep(.6,1.,t));
      #endif
      if(opacity<.085)discard;
    #endif
    vec3 tangent=normalize(transpose(mat3(viewMatrix))*inverse(inverseAxes)[1]);
    float sheen=pow(sqrt(max(0.,1.-pow(abs(dot(tangent,normalize(key+viewDirection))),2.))),14.);
    lit=baseColor*(1.33*fillLight+(.45*sunlight+.22*sheen)*sunHere)*(.39+1.30*fiber.r)
      +baseColor*emberColor*.23;
    #ifdef VULTURE
      lit*=.81+.43*t+.42*filament;
      lit+=vec3(.033,.029,.023)*sunHere*(.26+.74*sheen)*t;
    #endif
    #ifdef HOUND_SKIN
      // Each hair is lit as part of the body beneath it, and shines along it.
      vec3 bodyNormal=normalize(transpose(mat3(viewMatrix))*transpose(inverseAxes)*vec3(0.,0.,1.));
      bodyNormal=faceforward(bodyNormal,-viewDirection,bodyNormal);
      float hairSun=cloud*skyDiffuse(dot(bodyNormal,key));
      lit=baseColor*(1.25*ambientLight*(.55+.6*smoothstep(-.8,.9,bodyNormal.y))+1.05*hairSun*sunHere)*(.55+.9*fiber.r);
      lit+=(.012+.062*fiber.r)*(cloud*coatLuster(tangent,bodyNormal,viewDirection,key)*sunHere
        +coatLuster(tangent,bodyNormal,viewDirection,emberLight.xyz)*emberColor)
        +.045*fiber.r*ambientLight*(.22+pow(1.-max(0.,dot(bodyNormal,viewDirection)),2.))*smoothstep(-.25,.95,bodyNormal.y);
    #endif
    #ifdef JACKAL_COAT
      vec3 coatNormal=normalize(transpose(mat3(viewMatrix))*transpose(inverseAxes)*vec3(0.,0.,1.));
      float glint=coatLuster(tangent,coatNormal,viewDirection,key);
      float glimmer=coatLuster(tangent,coatNormal,viewDirection,emberLight.xyz);
      lit+=(.11+.17*fiber.r)*(glint*sunHere+glimmer*emberColor);
    #endif
  }
  #endif
  #ifdef CENTIPEDE_SHELL
  ${elderLighting}
  #else
  if (metal > .01) {
    // Water fills the scratches in steel.
    roughness*=1.-.42*daylight.wet;
    float small = paintField(brush*2.41 + vec3(12.7,5.1,8.3));
    // Filter fine brush relief when a fragment spans several marks.
    small = mix(small,.5,smoothstep(.55,1.8,length(fwidth(brush))));
    vec3 relief = vec3(coarse-.5, small-.5, .55-coarse*.42-small*.58);
    vec3 worldRelief = transpose(mat3(viewMatrix)) * mat3(modelViewMatrix) * relief;
    #if defined(SWORD_BLADE) || defined(GRAFTED_POINT)
      // Polished bevels carry a continuous reflection along the cutting edge.
      worldRelief *= .24;
    #endif
    #ifdef FITTED_STEEL
      vec2 ironGrain=vec2(.5);
      if(cutEdge.x!=0.){
        vec2 uv=vec2(surface.x+.63*surface.z, surface.y-.28*surface.z);
        ironGrain=texture2D(steelFinish,uv*7.2).rg;
        vec2 crossGrain=texture2D(steelFinish,vec2(uv.y+.32*uv.x,-uv.x)*13.7+.39).rg;
        ironGrain=mix(ironGrain,crossGrain,.24);
        worldRelief*=.14;
        roughness=clamp(roughness+.24*(.5-ironGrain.r),.17,.61);
      }
    #endif
    vec3 plateNormal = normalize(normalWorld + worldRelief * (.43+.36*roughness));
    vec3 reflected = reflect(-viewDirection,plateNormal);
    vec3 reflection;
    #ifdef BAKED_FIGHTER
    if(weather.enabled)reflection=fighterReflection(reflected,roughness,cloud);
    else
    #endif
    {
      reflection=skyReflection(reflected,roughness);
      float reflectedKey=max(dot(reflected,key),0.);
      reflection+=2.65*sunHere*pow(reflectedKey,mix(54.,12.,roughness+.17*daylight.diffusion*(1.-roughness)));
    }
    if (emberLight.w > 0.) {
      float fireGlint = pow(max(0.,dot(reflected,emberLight.xyz)),mix(34.,6.,roughness));
      reflection += emberColor * (.06 + .13*fireDiffuse + 1.8*fireGlint);
    }
    float pigmentValue = max(baseColor.r,max(baseColor.g,baseColor.b));
    vec3 tint = mix(vec3(.82,.86,.90),baseColor/max(.025,pigmentValue),.53);
    float polished = mix(.48,1.03,sqrt(pigmentValue)) * mix(.65,1.22,small);
    #ifdef FITTED_STEEL
      if(cutEdge.x!=0.){
        // Ground, horizon and sky occupy different parts of a curved plate's
        // reflection. Patina from the reference modulates the polish in object space.
        float openSky=smoothstep(-.07,.48,reflected.y);
        vec2 azimuth=reflected.xz/max(.001,length(reflected.xz));
        vec2 sunward=key.xz/max(.001,length(key.xz));
        float bearing=dot(azimuth,sunward);
        float horizonBand=smoothstep(-.38,.65,bearing)*smoothstep(-.38,.08,reflected.y)
                    *(1.-smoothstep(.30,.90,reflected.y));
        vec3 groundBounce=.011*ambientLight+.006*cloud*directLight;
        reflection=groundBounce+reflection*(.085+.96*openSky)
                   +(.43*ambientLight+.15*cloud*directLight)*horizonBand;
        float worn=.61*ironGrain.r+.24*ironGrain.g+.15*small;
        polished=(.27+.52*worn)*mix(.82,1.18,clamp((.54-roughness)*4.8,0.,1.));
        tint=mix(vec3(.96,.93,.87),tint,.28);
        lit*=.29+.93*worn;
      }
    #endif
    lit = mix(lit,baseColor*(.38*ambientLight+.30*directLight*sunlight) + reflection*tint*polished,metal);
  }
  #ifdef BEAST_SURFACE
  if(metal==0.){
    float fine=paintField(surface*vec3(116.,90.,123.));
    float visible=1.-smoothstep(.006,.033,length(fwidth(surface)));
    lit*=1.+(fine-.5)*.30*visible;
    #if defined(VULTURE) && !defined(VULTURE_FOOT)
    // Fold shadows, pitting and a moist specular sheen on the exposed hide.
    float skin=smoothstep(.006,.037,baseColor.r-1.6*baseColor.g);
    float wrinkles=paintField(surface*vec3(39.,81.,34.)+coarse*.87);
    float fold=smoothstep(.21,.46,wrinkles);
    lit*=mix(vec3(1.),vec3(.74,.81,.87)*(.49+.5*fold+.53*fine),skin);
    lit+=skin*.105*sunHere*pow(max(0.,dot(normalWorld,normalize(viewDirection+key))),21.)*fine;
    #endif
  }
  #endif
  #endif
  #ifdef CYCLOPS_HIDE
  // What later lights, such as the fairy's, fall on.
  vec3 litPigment=baseColor;
  {
  ${cyclopsLighting}
  }
  #endif
  #if defined(BEASTFOLK) && (defined(SOLID_SKIN) || defined(FOLK_SPLAT))
  vec3 litPigment=baseColor;
  {
  ${folkLighting}
  }
  #endif
  #if defined(HORN_GRAIN) && (defined(CYCLOPS_HIDE) || (defined(BEASTFOLK) && (defined(SOLID_SKIN) || defined(FOLK_SPLAT))))
  // The pores of the skin around it hardly show on horn.
  hornPigment=mix(litPigment,baseColor*.85,.75);
  #endif
  #if defined(HORN_GRAIN) && (defined(CLAY_SKIN) || defined(FOLK_SPLAT))
  hornOpen=mix(.45,1.,openSkin);
  #endif
  ${hornLighting}
  if(daylight.wet>0.){
    // Cloth, hide and bark darken. A film of water over them catches the sky.
    float matte=1.-clamp(metal,0.,1.), facing=max(0.,dot(normalWorld,viewDirection));
    lit*=1.-.24*daylight.wet*matte;
    lit+=daylight.wet*(.35+.65*matte)*max(0.,.3+.7*normalWorld.y)*(daylight.zenith*.16*pow(1.-facing,3.)
      +sunHere*.16*pow(max(0.,dot(normalWorld,normalize(key+viewDirection))),44.));
  }
  float accent=0.;
  #ifdef FIGHTER_INJURY
    shadeFighterInjury(surface,normalWorld,viewDirection,key,lit,accent);
  #endif
  #ifdef ENEMY_WOUNDS
    if (woundNear!=0) shadeWounds(surface,normalWorld,viewDirection,key,lit,depth,accent);
  #endif
  #ifdef BLOODIED_BONE
    vec3 fracture=(boneFromPart*vec4(surface,1.)).xyz;
    // Axial streaks carry the wet edge of the stump up only part of the shaft.
    // The recessed marrow can hold blood beyond that edge.
    vec3 grain=vec3(fracture.xy*2.8,fracture.z*.85)+boneGrain;
    float streak=paintField(grain);
    float edge=.18+.60*streak+.13*(paintField(grain*2.7)-.5);
    float aa=clamp(fwidth(fracture.z),.05,.20);
    float coating=1.-smoothstep(edge-aa,edge+aa,fracture.z);
    float marrow=(1.-smoothstep(.48,.84,length(fracture.xy)))*smoothstep(.56,.82,fracture.z);
    coating=max(coating,marrow);
    vec3 blood=wetBlood(normalWorld,viewDirection,.14+.25*coating,emberLight.xyz,emberLight.w,.32);
    lit=mix(lit,blood,.97*coating);
    accent=max(accent,coating);
  #endif
  #ifdef FIGHTER_BLOOD
    float stain=0.;
    bool tealMark=false;
    float stainTint=1.;
    if(bloodNear!=0)for(int i=0;i<8;i++){
      if((bloodNear>>i&1)==0)continue;
      vec4 mark=bloodMarks[i];
      vec3 offset=surface-mark.xyz;
      #ifdef BLADE_BLOOD
        offset*=vec3(1.,.45,.58);
      #endif
      float dist=length(offset)/abs(mark.w);
      if(dist<1.45){
        float grain=paintField(surface*83.+mark.xyz*29.);
        float irregular=dist + .55*(grain-.5);
        float core=1.-smoothstep(.65,1.,irregular);
        float fleck=smoothstep(.55,.78,grain)*(1.-smoothstep(1.,1.45,dist));
        #if defined(FITTED_STEEL) && !defined(BLADE_BLOOD)
        if(metal>.35){
          // Satellite drops bead up on steel. Intersect a field of tiny
          // round droplets with the curved plate around each larger splash.
          vec3 grid=(offset+.73*cross(vec3(.48,.64,.60),offset)) / (.28*abs(mark.w));
          vec4 seed=cellHash(dot(floor(grid),vec3(3.,37.,139.))+dot(mark.xyz,vec3(59.,73.,91.))+vec4(0.,13.,57.,89.));
          float radial=length(fract(grid)-.5-.35*(seed.xyz-.5));
          float radius=.14+.18*seed.w;
          fleck=(1.-smoothstep(.66*radius,radius,radial))*(1.-smoothstep(1.,1.45,dist));
        }
        #endif
        float opacityHere=max(core,fleck);
        if(opacityHere>stain){
          stain=opacityHere;
          tealMark=mark.w<0.;
          stainTint=tealMark ? ichorTransmission(grain+.24*(1.-core)) : 1.;
        }
      }
    }
    #ifdef BLADE_BLOOD
    stain*=bladeBloodOpacity;
    #endif
    if(stain>.001){
      #ifdef BLADE_BLOOD
      // A narrow polished edge reflects much more sky than cloth or skin.
      vec3 coating=wetBlood(normalWorld,viewDirection,.10+.28*stain,emberLight.xyz,emberLight.w,.55,tealMark,stainTint);
      lit=mix(lit,coating,stain);
      #else
      // Blood beads on polished harness. Its wet pigment covers the
      // steel reflection while thinner edges still show the plate below.
      float steel=smoothstep(.35,.68,metal);
      vec3 coating=wetBlood(normalWorld,viewDirection,.12+.42*stain,emberLight.xyz,emberLight.w,.44*steel,tealMark,stainTint);
      lit=mix(lit,coating,mix(.91,.99,steel)*stain);
      #endif
      accent=max(accent,stain);
    }
  #endif
  #ifdef EYE_BLOOD
    // Evaluate a continuous film on the visible skin in head-local space.
    // Where the eyes of tools/bake_hero_face.py end at the nose, after the head fit.
    const vec2 innerCorner = vec2(.0181, .1366);
    float side = step(0., surface.x);
    float down = innerCorner.y - surface.y;
    float flow = max(0.,eyeBleedTime - side*.18);
    float reach = mix(.149,.137,side)*(1.-exp(-1.58*flow));
    float path = innerCorner.x + .016*smoothstep(0.,.055,down)
      + .003*sin(down*85.+side)*smoothstep(0.,.022,down);
    float load = smoothstep(0.,.6,flow);
    float width = mix(.0028,.0098,smoothstep(0.,.023,down))
      - .0036*smoothstep(.07,.14,down);
    width *= .83 + .17*load + .08*sin(flow*5.-down*72.+side);
    float across = (abs(surface.x)-path)/width;
    // Overflow spreads over the cheekbone and separates into a second rivulet.
    float fork = smoothstep(.020,.072,down);
    float outer = (abs(surface.x)-path-.018*fork)/mix(.0045,.0028,fork);
    float edge = abs(across) + .12*(paintField(surface*320.)-.5);
    float feather = clamp(fwidth(across),.12,.65);
    float film = (1.-smoothstep(.84-feather,1.+feather,edge))
      * (1.-smoothstep(reach-.004,reach+.001,down));
    float branchReach = max(0.,reach*.85-.007);
    float branch = (1.-smoothstep(.64,1.24,abs(outer))) * fork
      * (1.-smoothstep(branchReach-.004,branchReach,down));
    film = max(film,branch) * smoothstep(0.,.0012,down)
      * (1.-smoothstep(-.06,-.031,surface.z))*smoothstep(0.,.12,flow);
    if(film>.001){
      vec3 ridge = transpose(mat3(viewMatrix))*mat3(modelViewMatrix)*vec3(sign(surface.x),0.,0.);
      vec3 n = normalize(normalWorld + normalize(ridge)*clamp(across,-1.,1.)*.23);
      vec3 liquid = wetBlood(n,viewDirection,.30,emberLight.xyz,emberLight.w,.48);
      lit = mix(lit,liquid,film*.96);
      accent=max(accent,film);
    }
  #endif
  #ifdef BLOODIED_TISSUE
    // Keep the marbling attached to each piece as it tumbles.
    float marble = paintField(unitSurface*3.2 + splatRadii*109.);
    float coating = .30 + .58*smoothstep(.28,.70,marble-.12*unitSurface.y);
    vec3 bloodFilm = wetBlood(normalWorld,viewDirection,.38,emberLight.xyz,emberLight.w,.36);
    lit = mix(lit,bloodFilm,coating);
  #endif
  #ifdef LIQUID_BLOOD
    vec3 wetNormal = normalize(transpose(mat3(viewMatrix)) * transpose(inverseAxes) * unitSurface);
    // The radius is stable in flight. Small satellite drops and the thin
    // ends of a stretched jet transmit more colour than the dense core.
    float dropTint=tealBlood ? ichorTransmission(.17+.52*(1.-smoothstep(.012,.044,splatRadii.x))
      +.44*rr+.17*unitSurface.y) : 1.;
    lit = wetBlood(wetNormal,viewDirection,sqrt(max(0.,1.-rr))*.63,emberLight.xyz,emberLight.w,0.,tealBlood,dropTint);
  #endif
  #if defined(JACKAL_COAT) || defined(HOUND_SKIN)
    // On black fur even a partly transparent depth-writing strand reveals
    // the bright sky behind the animal. Resolve subpixel coverage before depth.
    if(materialFinish.x==-1.){
      // The groom already resolves individual tapered filaments. A second
      // screen-space dither across overlapping locks produces a mesh pattern.
      if(opacity<.16)discard;
    }else{
      float coverage=1.-smoothstep(.91,1.2544,rr);
      if(coverage<=fract(dot(floor(gl_FragCoord.xy),vec2(.7548777,.5698403))))discard;
    }
    opacity=1.;
  #elif defined(BEAST_SURFACE) && !defined(GRIZZLY_COAT)
    // Whatever writes depth hides what is behind it, so it has to be solid. A
    // soft rim would blend with the sky or a tree that was there first, and
    // then keep the skin behind it from covering that up. Only the long hair
    // and the edges of feathers stay soft, in a pass that comes after all skin.
    if(materialFinish.x!=-1.){
      if((opacity<.5)!=(coatPass>1.5))discard;
      if(coatPass<1.5)opacity=1.;
    }
  #endif
  #ifdef SWORD_AMETHYST
    if(metal<.1){
      vec3 facetNormal=normalize(transpose(mat3(viewMatrix))*transpose(inverseAxes)*vec3(0.,0.,1.));
      facetNormal=faceforward(facetNormal,-viewDirection,facetNormal);
      float glint=pow(max(0.,dot(reflect(-key,facetNormal),viewDirection)),18.);
      float skyFacet=.5+.5*dot(facetNormal,normalize(vec3(-.55,.76,-.37)));
      float grazing=pow(1.-clamp(dot(facetNormal,viewDirection),0.,1.),3.);
      vec3 skyGlint=skyReflection(reflect(-viewDirection,facetNormal),.095);
      float zoning=.5+.5*cos(114.*surface.y+51.*surface.x+5.*paintField(surface*31.));
      lit=baseColor*(.65*skyHere+.85*skyFacet*sunHere)*(.79+.21*zoning)+vec3(.037,.006,.072)*skyFacet
        +skyGlint*(.058+.30*grazing)+sunHere*vec3(.62,.51,.79)*glint;
      lit+=amethystPulse*(.74+.26*skyFacet)*vec3(.66,.028,1.85);
    }
    lit*=1.-.78*smoothstep(0.,.5,amethystGone);
  #endif
  #ifdef FAIRY_HEAL
    if(fairyHealing>0.){
      vec3 toHand=(viewMatrix*vec4(fairyContact,1.)).xyz-depth*vec3(cameraSlope,-1.);
      float d2=dot(toHand,toHand);
      float wrap=.55+.45*dot(normal,toHand*inversesqrt(max(d2,.0001)));
      float rim=1.-clamp(dot(normalWorld,viewDirection),0.,1.);
      float light=(.13+1.35*wrap/(1.+6.*d2))*(.36+.64*rim*rim);
      lit+=fairyHealing*light*fairyWash;
    }
  #endif
  vec3 toCompanion=(viewMatrix*vec4(companion.position,1.)).xyz-depth*vec3(cameraSlope,-1.);
  vec3 diffusePigment=baseColor;
  #ifdef GRIZZLY_COAT
    diffusePigment=hidePigment;
  #endif
  #if defined(CYCLOPS_HIDE) || (defined(BEASTFOLK) && (defined(SOLID_SKIN) || defined(FOLK_SPLAT)))
    diffusePigment=litPigment;
  #endif
  #ifdef FIGHTER_BLOOD
    diffusePigment=mix(diffusePigment,tealMark ? vec3(.001,.10,.086)*stainTint : vec3(.13,.004,.006),stain);
  #endif
  #ifdef LIQUID_BLOOD
    if(tealBlood)diffusePigment=vec3(.001,.10,.086)*dropTint;
  #endif
  lit+=diffusePigment*fairyIrradiance(toCompanion,normal);
  if(companion.amber.y>-900.)
    lit+=diffusePigment*amberIrradiance((viewMatrix*vec4(companion.amber,1.)).xyz-depth*vec3(cameraSlope,-1.),normal);
  if(companion.halo.z>0. || companion.beacon.z>0.) {
    vec3 beneath=transpose(mat3(viewMatrix))*(depth*vec3(cameraSlope,-1.))+cameraPosition;
    lit+=diffusePigment*(haloIrradiance(companion.halo,companion.bend,beneath.xz-companion.halo.xy,beneath.y)
      +beaconIrradiance(companion.beacon,companion.course,beneath.xz-companion.beacon.xy,beneath.y));
  }
  // Whatever writes a depth of its own can't be skipped behind something else.
  #if !defined(SOLID_SKIN) && !defined(FLAT_DEPTH)
  float ndcZ = -projectionMatrix[2][2] + projectionMatrix[3][2] / depth;
  if (abs(ndcZ) > 1.) discard;
  gl_FragDepth = ndcZ * 0.5 + 0.5;
  #endif

  #ifdef REWARD_LAMP
    vec3 hitWorld = cameraPosition + transpose(mat3(viewMatrix)) * (depth*vec3(cameraSlope,-1.));
    vec4 lamp = lampAt(hitWorld);
    float diffuse = max(0.,dot(normalWorld,lamp.xyz));
    float gloss = pow(max(0.,dot(reflect(-lamp.xyz,normalWorld),viewDirection)),mix(76.,12.,roughness));
    vec3 pigment = mix(lit,baseColor,.25);
    lit += lampColor*lamp.w*(.42*pigment*diffuse + gloss*(.025+.28*max(0.,metal)));
  #endif
  #ifdef OFFER_GLOW
    float edgeLight=1.-clamp(dot(normalWorld,viewDirection),0.,1.);
    lit+=vec3(offerGlow*(.035+.95*edgeLight*edgeLight*edgeLight));
  #endif
  #ifdef LIFT_OCCUPANT
    lit *= cabinLight;
  #endif
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogAmount = 1. - exp(-fogDensity * fogDensity * depth * depth);
    #else
      float fogAmount = smoothstep(fogNear, fogFar, depth);
    #endif
    lit = mix(lit, fogColor, fogAmount);
  #endif
  #if defined(LIQUID_BLOOD) || defined(BLOODIED_TISSUE) || defined(EXPOSED_ORGAN)
    accent=1.;
  #endif
  #ifdef SWORD_BLADE
    // Rust is dull. It only takes the light that falls on it.
    lit=mix(lit,mix(vec3(.085,.026,.011),vec3(.33,.125,.036),flake)*illumination,.96*rusty);
    if(surface.y>=${greatsword.heel} && killPulse.x>.0001){
      float along=(surface.y-${greatsword.heel})/cuttingLength + surface.x*.34;
      float band=(along-mix(-.13,1.15,killPulse.y))/.081;
      float glint=exp(-band*band);
      lit+=vec3(1.28,1.46,1.65)*killPulse.x*(glint+.17*exp(-.14*band*band));
      // Leave headroom on the polished steel so the traveling reflection reads in daylight.
      accent=max(accent,.36+.64*glint);
    }
  #endif
  if(accent>.001 && killPulse.x>.0001)lit=mix(lit,gradeAccent(lit),clamp(accent,0.,1.));
  #ifdef CORPSE_DECAY
    if(settled) lit=wither(lit,withering);
    else if(decay>0.) lit=wither(lit,cameraPosition+transpose(mat3(viewMatrix))*(depth*vec3(cameraSlope,-1.)));
  #endif
  gl_FragColor = vec4(lit, opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #endif
}
`;

// Thin tangential splats interrupt the reflection on large steel plates.
// Their positions and finish are generated once, in the moving part's frame.
function metalBrushwork(splats: Splat[]): Splat[] {
  const strokes: Splat[] = [];
  const point = new THREE.Vector3(),
    normal = new THREE.Vector3();
  const tangent = new THREE.Vector3(),
    bitangent = new THREE.Vector3();
  const vec = new THREE.Vector3(),
    basis = new THREE.Matrix4();
  let seed = 31847;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const plate of splats) {
    if (!plate.m || plate.m < 0.5) continue;
    const sizes = [...plate.s].sort((a, b) => b - a);
    if (sizes[0] < 0.12 || sizes[1] < 0.072) continue;
    const count = Math.min(12, Math.ceil(sizes[0] * sizes[1] * 140));
    for (let i = 0; i < count && strokes.length < 80; i++) {
      const latitude = 2 * random() - 1,
        angle = random() * Math.PI * 2;
      const ring = Math.sqrt(1 - latitude * latitude);
      point.set(ring * Math.cos(angle), latitude, ring * Math.sin(angle));
      normal
        .set(point.x / plate.s[0], point.y / plate.s[1], point.z / plate.s[2])
        .normalize();
      point.multiply(vec.fromArray(plate.s));
      tangent.set(0.75 + random(), 0.24 + random(), random() - 0.4);
      tangent.addScaledVector(normal, -tangent.dot(normal)).normalize();
      // Each thin mark has a subtly different plane to catch the light.
      normal.addScaledVector(tangent, (random() - 0.5) * 0.28).normalize();
      bitangent.crossVectors(normal, tangent).normalize();
      tangent.crossVectors(bitangent, normal);
      basis.makeBasis(tangent, bitangent, normal);
      const q = new THREE.Quaternion().setFromRotationMatrix(basis);
      if (plate.q) {
        point.applyQuaternion(plate.q);
        q.premultiply(plate.q);
      }
      point.add(vec.fromArray(plate.p));
      strokes.push({
        p: point.toArray(),
        s: [
          sizes[1] * (0.17 + 0.22 * random()),
          sizes[1] * (0.09 + 0.12 * random()),
          sizes[1] * 0.022,
        ],
        q,
        c: plate.c,
        m: plate.m,
        rough: THREE.MathUtils.clamp(
          (plate.rough ?? 0.4) + (random() - 0.55) * 0.32,
          0.1,
          0.8,
        ),
      });
    }
    if (strokes.length >= 80) break;
  }
  return strokes.length ? [...splats, ...strokes] : splats;
}

export function splatGeometry(splats: Splat[]): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
      3,
    ),
  );
  const centers = new Float32Array(splats.length * 3);
  const scales = new Float32Array(centers.length);
  const colors = new Float32Array(centers.length);
  const finishes = new Float32Array(splats.length * 2);
  const rotations = new Float32Array(splats.length * 4);
  const color = new THREE.Color();
  const box = new THREE.Box3();
  const bound = new THREE.Vector3();
  splats.forEach(({ p, s, c, q, m = 0, rough = 0.82, fiber, skin }, i) => {
    centers.set(p, i * 3);
    finishes.set(
      [
        fiber
          ? -1
          : skin === "plume" ? -9 : skin === "mouth" ? -8 : skin === "eye" ? -6 : skin === "orbit" ? -7 : skin === "face"
            ? -2
            : skin === "undercoat"
              ? -3
              : skin === "chin"
                ? -5
                : skin === "scales"
                  ? -4
                  : THREE.MathUtils.clamp(m, 0, 1),
        THREE.MathUtils.clamp(rough, 0.06, 1),
      ],
      i * 2,
    );
    const size = Math.max(0.001, ...s) * 1.12;
    for (let axis = 0; axis < 3; axis++)
      scales[i * 3 + axis] = Math.max(0.001, s[axis]);
    color.set(c).toArray(colors, i * 3);
    if (q) q.toArray(rotations, i * 4);
    else rotations[i * 4 + 3] = 1;
    box.expandByPoint(bound.fromArray(p).addScalar(-size));
    box.expandByPoint(bound.fromArray(p).addScalar(size));
  });
  if(splats.some(s=>s.plume)){
    for(const key of ["root","shaft"] as const) {
      const values=new Float32Array(centers.length);
      splats.forEach((s,i)=>{if(s.plume) values.set(s.plume[key],i*3);});
      geometry.setAttribute(key==="root" ? "plumeRoot" : "plumeShaft",new THREE.InstancedBufferAttribute(values,3));
    }
  }
  if(splats.some(s=>s.parentWeight)){
    geometry.setAttribute("parentBind", new THREE.InstancedBufferAttribute(
      Float32Array.from(splats.flatMap(s=>[s.parentWeight??0,...(s.parentSlope??[0,0])])),3));
  }
  if(splats.some(s=>s.horn))geometry.setAttribute("hornGrain",new THREE.InstancedBufferAttribute(Float32Array.from(grainOf(splats)),4));
  if(splats.some(s=>s.plate)){
    geometry.setAttribute("plateBend", new THREE.InstancedBufferAttribute(
      Float32Array.from(splats.flatMap(s=>s.plate?.bend ?? [0,0,0])),3));
    geometry.setAttribute("plateEdge", new THREE.InstancedBufferAttribute(
      Float32Array.from(splats.flatMap(s=>s.plate?.edge ?? [0,0,0])),3));
  }
  if(splats.some(s=>s.clothFootprint)){
    geometry.setAttribute("clothFootprint",new THREE.InstancedBufferAttribute(
      Float32Array.from(splats.flatMap(s=>s.clothFootprint??[0,0])),2));
  }
  if(splats.some(s=>s.rewardChart)){
    geometry.setAttribute("rewardChart",new THREE.InstancedBufferAttribute(
      Float32Array.from(splats.flatMap(s=>s.rewardChart??[0,0,-1])),3));
  }
  if (splats.some(s => s.hairGuide)) {
    geometry.setAttribute("hairGuide",new THREE.InstancedBufferAttribute(
      Float32Array.from(splats.flatMap(s => s.hairGuide ?? [0,-1])),2));
  }
  geometry.instanceCount = splats.length;
  geometry.setAttribute(
    "center",
    new THREE.InstancedBufferAttribute(centers, 3),
  );
  geometry.setAttribute("radii", new THREE.InstancedBufferAttribute(scales, 3));
  geometry.setAttribute(
    "rotation",
    new THREE.InstancedBufferAttribute(rotations, 4),
  );
  geometry.setAttribute(
    "finish",
    new THREE.InstancedBufferAttribute(finishes, 2),
  );
  geometry.setAttribute(
    "pigment",
    new THREE.InstancedBufferAttribute(colors, 3),
  );
  geometry.boundingBox = box;
  geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

// Merge only nearby tangent samples with matching normal direction and finish.
// Dense scan detail can then cover a couple of pixels with one Gaussian while
// thin edges, strokes, rivets and other volumetric details retain their shape.
function reduceSurface(source: Splat[], spacing: number): Splat[] {
  const result: Splat[] = [];
  const cells = new Map<string, Splat[]>();
  const normal = new THREE.Vector3(),
    sumNormal = new THREE.Vector3();
  const tangent = new THREE.Vector3(),
    bitangent = new THREE.Vector3();
  const center = new THREE.Vector3(),
    offset = new THREE.Vector3(),
    axis = new THREE.Vector3();
  const inverse = new THREE.Quaternion(),
    basis = new THREE.Matrix4();
  const sampleColor = new THREE.Color(),
    finalColor = new THREE.Color();
  for (const sample of source) {
    const [a, b, c] = sample.s;
    if (
      sample.parentWeight ||
      sample.plate || // Its curvature is specific to this tangent frame.
      sample.fiber || sample.skin === "plume" ||
      !sample.q ||
      c > Math.min(a, b) * 0.36 ||
      Math.min(a, b) > spacing * 1.7
    ) {
      result.push(sample);
      continue;
    }
    normal.set(0, 0, 1).applyQuaternion(sample.q);
    // Octahedral normal bins keep front and back faces of a blade independent.
    const norm = Math.abs(normal.x) + Math.abs(normal.y) + Math.abs(normal.z);
    let x = normal.x / norm,
      y = normal.y / norm;
    if (normal.z < 0) {
      const ox = x;
      x = (1 - Math.abs(y)) * Math.sign(x || 1);
      y = (1 - Math.abs(ox)) * Math.sign(y || 1);
    }
    const direction =
      Math.min(4, Math.floor((x + 1) * 2.5)) +
      5 * Math.min(4, Math.floor((y + 1) * 2.5));
    const finish =
      Math.round((sample.m ?? 0) * 5) +
      6 * Math.round((sample.rough ?? 0.82) * 3);
    const key =
      sample.p.map((v) => Math.floor(v / spacing)).join("/") +
      "/" +
      direction +
      "/" +
      finish +
      "/" +
      (sample.skin ?? "");
    const members = cells.get(key);
    if (members) members.push(sample);
    else cells.set(key, [sample]);
  }

  for (const members of cells.values()) {
    if (members.length === 1) {
      result.push(members[0]);
      continue;
    }
    center.set(0, 0, 0);
    sumNormal.set(0, 0, 0);
    finalColor.setRGB(0, 0, 0);
    let weight = 0,
      metal = 0,
      roughness = 0,
      thickness = 0;
    for (const s of members) {
      const area = s.s[0] * s.s[1];
      weight += area;
      center.addScaledVector(axis.fromArray(s.p), area);
      sumNormal.addScaledVector(
        normal.set(0, 0, 1).applyQuaternion(s.q!),
        area,
      );
      finalColor.add(sampleColor.set(s.c).multiplyScalar(area));
      metal += area * (s.m ?? 0);
      roughness += area * (s.rough ?? 0.82);
      thickness = Math.max(thickness, s.s[2]);
    }
    center.divideScalar(weight);
    sumNormal.normalize();
    tangent.set(1, 0, 0).applyQuaternion(members[0].q!);
    tangent.addScaledVector(sumNormal, -sumNormal.dot(tangent)).normalize();
    bitangent.crossVectors(sumNormal, tangent);
    let width = 0,
      height = 0;
    for (const s of members) {
      inverse.copy(s.q!).invert();
      offset.fromArray(s.p).sub(center);
      // Project each member's covariance support onto the new tangent axes.
      // This preserves the footprint of sparse or elongated surface patches.
      axis.copy(tangent).applyQuaternion(inverse);
      width = Math.max(
        width,
        Math.abs(offset.dot(tangent)) +
          Math.hypot(axis.x * s.s[0], axis.y * s.s[1], axis.z * s.s[2]),
      );
      axis.copy(bitangent).applyQuaternion(inverse);
      height = Math.max(
        height,
        Math.abs(offset.dot(bitangent)) +
          Math.hypot(axis.x * s.s[0], axis.y * s.s[1], axis.z * s.s[2]),
      );
    }
    result.push({
      p: center.toArray(),
      s: [width, height, thickness],
      q: new THREE.Quaternion().setFromRotationMatrix(
        basis.makeBasis(tangent, bitangent, sumNormal),
      ),
      c: finalColor.clone().multiplyScalar(1 / weight),
      m: metal / weight,
      rough: roughness / weight,
      skin: members[0].skin,
      ...members[0].horn && { horn: members[0].horn },
    });
  }
  return result;
}

export function splatMesh(geometry: THREE.BufferGeometry, beast = false) {
  const material = new THREE.ShaderMaterial({
    vertexShader: splatVertexShader,
    fragmentShader,
    defines: { ...(beast && { BEAST_SURFACE: 1 }), ...(geometry.hasAttribute("plateBend") && { FITTED_STEEL: 1 }), ...(geometry.hasAttribute("hornGrain") && { HORN_GRAIN: 1 }) },
    fog: true,
    transparent: true,
    depthWrite: true,
    uniforms: {
      ...decayUniforms(),
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      daylight:dayNight.uniform,
      ...cloudUniforms,
      companion:fairyLight,
      // Everything with this shader has to say so, or it takes the last one's.
      ...(beast ? { ...beastTextures(), coatPass: { value: 0 }, paintedLocks: { value: 1 } } : {}),
      ...(geometry.hasAttribute("plateBend") && {steelFinish:plateFinishSampler()}),
      ...(geometry.hasAttribute("hornGrain") && { hornShine }),
      killFrame: killFlash.frame, killPulse: unaccented,
      ...frontUniforms(),
      brazierCenters: { value: brazierCenters },
    },
  });
  return new THREE.Mesh(geometry, material);
}

// Some of the splats of a surface, by where they are.
export function pickSplats(from: THREE.InstancedBufferGeometry, take: (center: THREE.Vector3) => boolean) {
  const picked = new THREE.InstancedBufferGeometry().setIndex(from.index), { center, radii } = from.attributes;
  const at = new THREE.Vector3(), rows: number[] = [], box = new THREE.Box3();
  for (let i = 0; i < center.count; i++) {
    if (!take(at.fromBufferAttribute(center, i))) continue;
    rows.push(i);
    const reach = 1.12 * Math.max(radii.getX(i), radii.getY(i), radii.getZ(i));
    box.expandByPoint(at.addScalar(reach)).expandByPoint(at.addScalar(-2 * reach));
  }
  for (const [name, all] of Object.entries(from.attributes)) {
    if (!(all instanceof THREE.InstancedBufferAttribute)) { picked.setAttribute(name, all); continue; }
    const { itemSize: size, array } = all, some = new Float32Array(rows.length * size);
    rows.forEach((row, i) => some.set(array.subarray(row * size, (row + 1) * size), i * size));
    picked.setAttribute(name, new THREE.InstancedBufferAttribute(some, size));
  }
  picked.instanceCount = rows.length;
  picked.boundingBox = box;
  picked.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return picked;
}

// One surface, and sometimes a reduced one for farther away.
interface CloudShapes { near: THREE.BufferGeometry; far?: THREE.BufferGeometry }
function cloudShapes(source: Splat[], character: boolean, beast: boolean): CloudShapes {
  const splats = metalBrushwork(source);
  const near = splatGeometry(splats);
  if (!character || near.hasAttribute("hairGuide") || splats.length < 160) return { near };
  const reduced = reduceSurface(splats, beast ? 0.043 : 0.071);
  return reduced.length > splats.length * 0.87 ? { near } : { near, far: splatGeometry(reduced) };
}
function dressCloud({ near, far }: CloudShapes, beast: boolean): THREE.Mesh {
  const mesh = splatMesh(near, beast);
  return far ? withDistant(mesh, far) : mesh;
}
export const cloudShape = (source: Splat[]) => cloudShapes(source, false, true).near;
export function cloud(source: Splat[], character = false, beast = false) {
  return dressCloud(cloudShapes(source, character, beast), beast);
}
// For models that are always the same. The build makes them (see baked.ts).
export function bakedCloud(name: string, source: () => Splat[], character = false, beast = false) {
  return dressCloud(baked(name, () => cloudShapes(source(), character, beast)), beast);
}
// The same clothes cut twice, near and far. Some parts have none.
export function bakedPair(name: string, near: () => Splat[] | undefined, far: () => Splat[]) {
  const shapes = baked(name, () => {
    const splats = near();
    return splats && { near: splatGeometry(metalBrushwork(splats)), far: splatGeometry(metalBrushwork(far())) };
  });
  return shapes && dressCloud(shapes, false);
}
function withDistant(mesh: THREE.Mesh, coarse: THREE.BufferGeometry) {
  const { geometry, material } = mesh;
  // The template owns both buffers. Three's native LOD clones only the mesh
  // nodes; each actor can pick its own level while sharing the underlying GPU data.
  const levels = new THREE.LOD();
  levels.addLevel(new THREE.Mesh(geometry, material), 0);
  const distant = new THREE.Mesh(coarse, material);
  distant.visible = false;
  levels.addLevel(distant, 8, 0.1);
  mesh.layers.disableAll();
  mesh.add(levels);
  geometry.addEventListener("dispose", () => coarse.dispose());
  return mesh;
}

export function bloodDroplets(samples: Splat[]) {
  const mesh = cloud(samples);
  const material=mesh.material as THREE.ShaderMaterial;
  material.defines = { LIQUID_BLOOD: 1 };
  material.uniforms.tealBlood={value:false};
  return mesh;
}
