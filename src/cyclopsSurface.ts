import type { IUniform } from "three";
import { DataTexture, RepeatWrapping, type Texture, TextureLoader } from "three";
import { enemyAtlas } from "./enemyAtlases";

// The hide, the horn and the cloth of the Mistaken Cyclops, and his eye. All
// of it is laid out on him as he was modelled, so a fold runs on from one limb
// to the next and stays put as he moves. How rough a splat is says what it is
// made of.
export const cyclopsFinish = { hide: .92, cloth: .62, horn: .3, bone: .4 } as const;

// The relief of elephant skin, one tile that repeats. Red and green are how it
// slopes, and blue is how open it lies. tools/bake_cyclops_hide.py makes it.
let relief: IUniform<Texture> | undefined;
// Settles once the relief has come, or can't. Without it he is smooth.
let arrived: () => void;
export const hideReady = new Promise<void>(done => { arrived = done; });
export const hideTexture = () => relief?.value;
export function hideUniforms() {
  if (!relief) {
    const flat = new DataTexture(new Uint8Array([128, 128, 215, 255]), 1, 1);
    flat.needsUpdate = true;
    const uniform: IUniform<Texture> = relief = { value: flat };
    // Unit tests have no page and never show him.
    if (typeof document !== "undefined") new TextureLoader().load(new URL("./cyclops-hide.webp", import.meta.url).href, full => {
      full.wrapS = full.wrapT = RepeatWrapping;
      full.anisotropy = 8;
      uniform.value = full;
      flat.dispose();
      arrived();
    }, undefined, () => arrived());
  }
  return { hideRelief: relief, hornStudy: enemyAtlas("./chimera-hide.webp") };
}

const point = (p: readonly number[]) => `vec3(${p.map(n => n.toFixed(3)).join(",")})`;
// Fat that swings: the middle of each soft place and how far it reaches, and
// how far each has swung.
export const looseFlesh = /* glsl */`
uniform vec4 fleshAt[7];
uniform vec3 fleshSway[7];
vec3 loosened(vec3 at) {
  vec3 moved=vec3(0.);
  for(int i=0;i<7;i++){
    vec3 off=(at-fleshAt[i].xyz)/fleshAt[i].w;
    // It spreads as it drops, and draws in as it rises.
    float drop=clamp(-fleshSway[i].y,-.2,.3);
    moved+=exp(-dot(off,off))*(fleshSway[i]+vec3(off.x,0.,off.z)*fleshAt[i].w*drop*.55);
  }
  return moved;
}
`;
export const cyclopsMaterial = /* glsl */`
#ifdef CYCLOPS_HIDE
uniform sampler2D hideRelief;
uniform sampler2D hornStudy;
#ifdef SOLID_SKIN
varying vec4 hideCenter;
#else
flat varying vec4 hideCenter;
flat varying vec4 hideRotation;
#endif
vec3 hideTurned(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
// Look at the tile from three sides. Returns how open the skin lies, and bends
// the normal by the slope of the creases.
float hideCreases(vec3 p,vec3 n,float size,inout vec3 slope) {
  vec3 w=pow(abs(n),vec3(5.)); w/=w.x+w.y+w.z;
  // Bend the grid a little, so that the eye can't find the repeat.
  p+=.05*size*sin(p.yzx*(2.6/size)+1.3*sin(p.zxy*(1.7/size)));
  vec3 a=texture2D(hideRelief,vec2(p.z,p.y)/size).rgb;
  vec3 b=texture2D(hideRelief,vec2(p.x,p.z)/size+.37).rgb;
  vec3 c=texture2D(hideRelief,vec2(p.x,p.y)/size+.71).rgb;
  vec2 da=2.*a.rg-1.,db=2.*b.rg-1.,dc=2.*c.rg-1.;
  slope+=w.x*vec3(0.,da.y,da.x)+w.y*vec3(db.x,0.,db.y)+w.z*vec3(dc.x,dc.y,0.);
  return w.x*a.b+w.y*b.b+w.z*c.b;
}
#endif
#ifdef CYCLOPS_EYE
uniform vec4 cyclopsGaze;  // Where he looks, and how wide the pupil is.
uniform vec3 eyeGlow;      // The light that it gives off by itself.
uniform vec2 cyclopsSight; // 1 while he lives, and 1 once he is blind.
vec3 cyclopsGlobe(vec3 q,vec3 n,vec3 viewDir,vec3 key,vec3 light,vec3 direct,out vec3 pigment) {
  float along=clamp(dot(q,normalize(cyclopsGaze.xyz)),-1.,1.);
  float r=acos(along)/.60, a=atan(q.y-cyclopsGaze.y,q.x-cyclopsGaze.x);
  float fiber=.5+.5*sin(43.*a+3.7*sin(11.*a)+6.*r);
  float pupil=cyclopsGaze.w;
  vec3 iris=mix(vec3(.62,.25,.022),vec3(.20,.058,.007),smoothstep(.42,.98,r)-.22*fiber);
  iris=mix(iris,vec3(.95,.50,.08),(.35+.4*fiber)*exp(-pow((r-pupil-.13)/.10,2.)));
  iris=mix(vec3(.004,.002,.002),iris,smoothstep(pupil-.03,pupil+.05,r));
  iris*=1.-.8*smoothstep(.80,1.,r);
  float vein=smoothstep(.80,1.,sin(a*13.+4.*sin(5.*a+q.y*6.)+r*7.));
  vec3 white=mix(vec3(.27,.215,.15),vec3(.13,.055,.036),smoothstep(1.1,1.9,r));
  white=mix(white,vec3(.25,.030,.018),.65*vein*smoothstep(1.05,1.7,r));
  pigment=mix(iris,white,smoothstep(.96,1.05,r));
  // A wound clouds it over, and blood fills the rest.
  float torn=paintField(q*vec3(4.,9.,4.)+3.1);
  vec3 blind=mix(vec3(.20,.013,.009),vec3(.46,.37,.31),smoothstep(.52,.74,torn));
  pigment=mix(pigment,blind,cyclopsSight.y);
  float shine=pow(max(0.,dot(n,normalize(key+viewDir))),70.);
  float window=pow(max(0.,dot(n,normalize(viewDir+vec3(-.22,.42,.05)))),90.);
  // A little light comes back out of the iris, so that it reads at a distance.
  float glow=cyclopsSight.x*(1.-cyclopsSight.y)*smoothstep(1.02,.7,r)*smoothstep(pupil,pupil+.1,r);
  return eyeGlow*glow*(.45+.65*fiber)*(1.-.5*smoothstep(.35,.9,r))+pigment*(light+.16*glow)+(.24*direct*shine+vec3(.8,.78,.7)*window*(.10+.30*light))*(.25+.75*cyclopsSight.x);
}
#endif
`;

const trunkRoot = point([0, 5.05, .60]), trunkAxis = point([0, Math.cos(.8), -Math.sin(.8)]);
export const cyclopsLighting = /* glsl */`
  // The faded rim of a splat writes depth before its neighbours fill it in, and
  // dots of whatever is behind him would show along every fold.
  if(rr>=.97)discard;
  opacity=max(opacity,1.-.45*smoothstep(.62,.97,rr));
  vec3 sunny=sunlight*daylight.direct;
  #ifdef CYCLOPS_EYE
  if(roughness<.2){
    vec3 q=normalize(surface-splatCenter);
    vec3 n=normalize(normalize(transpose(mat3(viewMatrix))*mat3(modelViewMatrix)*q));
    // The brow keeps the light off the upper half.
    vec3 shaded=(.95*fillLight+.42*sunny)*mix(.42,1.,smoothstep(.55,-.15,q.y));
    lit=cyclopsGlobe(q,n,viewDirection,key,shaded,daylight.direct*sunlight,litPigment);
    opacity=1.;
  }else
  #endif
  {
    #ifdef SOLID_SKIN
    vec3 at=hideCenter.xyz, rest=normalize(restNormal);
    #else
    vec3 at=hideCenter.xyz+hideTurned(hideRotation,splatRadii*unitSurface);
    vec3 rest=hideTurned(hideRotation,vec3(0.,0.,1.));
    #endif
    float footprint=length(fwidth(at));
  if(roughness>.8){
    vec3 slope=vec3(0.);
    float open=hideCreases(at,rest,.92,slope);
    #ifdef CYCLOPS_TRUNK
    // Rings, closer together towards the tip, that never quite meet.
    float down=-dot(at-${trunkRoot},${trunkAxis}), way=clamp(down/1.83,0.,1.);
    float phase=(down+.010*sin(at.x*31.+down*9.))*6.2832/mix(.092,.058,way);
    float ring=pow(.5+.5*cos(phase),7.)*(.55+.45*paintField(at*vec3(7.,3.,3.)))*smoothstep(-.10,.06,down);
    slope-=${trunkAxis}*sin(phase)*pow(.5+.5*cos(phase),3.)*.62*smoothstep(-.10,.06,down);
    open=mix(.5+.5*open,.12,.80*ring);
    #endif
    // Pores and hairline cracks, from close by.
    float near=1.-smoothstep(.003,.013,footprint);
    vec3 finer=vec3(0.);
    float pores=near>0. ? mix(.82,hideCreases(at.zxy+3.1,rest.zxy,.31,finer),near) : .82;
    slope+=.55*near*finer.yzx;
    // Turn the slope with the skin.
    #ifdef SOLID_SKIN
    vec3 tilt=hideTurned(normalize(skinTurn),slope);
    #else
    vec4 undo=vec4(-hideRotation.xyz,hideRotation.w);
    vec3 tilt=transpose(mat3(viewMatrix))*(mat3(modelViewMatrix)*hideTurned(splatRotation,hideTurned(undo,slope)));
    #endif
    vec3 bumped=normalize(normalWorld-1.05*tilt);
    float crease=1.-smoothstep(.16,.86,open);
    float blotch=paintField(at*2.3+4.4), dust=paintField(at*vec3(5.1,3.3,5.1)+9.);
    vec3 skin=baseColor*mix(vec3(.44,.46,.50),vec3(.80,.76,.70),blotch);
    // Old dirt lies in the creases, and dry dust on whatever faces up.
    skin=mix(skin,vec3(.026,.018,.014),.80*crease);
    skin*=mix(.62,1.12,smoothstep(.45,.95,pores));
    skin=mix(skin,vec3(.20,.16,.12)*(.4+.6*open),.30*smoothstep(.25,.95,normalWorld.y)*smoothstep(.35,.75,dust)*hideCenter.w);
    float facingSun=dot(bumped,key);
    float sunlit=cloud*skyDiffuse(facingSun);
    float open3=mix(.42,1.,hideCenter.w);
    vec3 sun=sunlit*daylight.direct;
    lit=skin*(1.22*fillLight*open3+.60*sun*mix(.55,1.,hideCenter.w)+emberColor*(.16+.5*fireDiffuse));
    // Thick dry skin has a waxy sheen on the ridges, and none in the creases.
    float gloss=pow(max(0.,dot(bumped,normalize(viewDirection+key))),19.);
    lit+=.050*sun*gloss*open*open3*hideCenter.w;
    float rim=pow(1.-clamp(dot(bumped,viewDirection),0.,1.),4.);
    lit+=skin*rim*.35*fillLight*open3;
    litPigment=skin*open3;
    #ifdef SOLID_SKIN
    // The inside of his cheeks, seen through his open mouth.
    if(!gl_FrontFacing){litPigment=vec3(.030,.010,.009);lit=litPigment*(.9*fillLight+.12*sunny);}
    #endif
  }else if(roughness>.5){
    // Heavy cotton, folded many times over, and filthy.
    float visible=1.-smoothstep(.002,.012,footprint);
    float weave=sin(at.x*310.)*sin(at.y*290.+at.z*250.);
    float wear=paintField(at*vec3(6.,17.,6.)), stain=paintField(at*vec3(3.1,2.3,3.1)+2.);
    float folds=.5+.5*sin(at.y*74.+5.*wear+2.*sin(at.x*5.));
    vec3 dye=mix(baseColor,vec3(.085,.062,.043),.50*smoothstep(.45,.85,stain));
    float nap=pow(1.-clamp(dot(normalWorld,viewDirection),0.,1.),3.);
    lit=dye*(1.20*fillLight+.62*sunny+emberColor*(.16+.5*fireDiffuse))*(.52+.40*wear+.34*folds+.10*weave*visible)+dye*nap*fillLight*.5;
    litPigment=dye*(.52+.40*wear+.34*folds);
  }else{
    // Horn, tusk and bone: the ram horn of the Chimera, laid around him.
    vec2 turn=vec2(atan(rest.x,rest.z)*.35,at.y*1.9+at.x*.9);
    vec2 uv=abs(fract(turn*.5+.13)*2.-1.);
    vec3 study=texture2D(hornStudy,vec2(.13,.06)+uv*vec2(.09,.20)).rgb;
    float grain=dot(study,vec3(.4,.45,.15));
    // Old bone is smoother, and stained in patches.
    if(roughness>.35)grain=mix(.20,grain,.22)*(.72+.56*paintField(at*vec3(3.7,2.9,3.7)));
    lit=baseColor*(1.20*fillLight+.55*sunny+emberColor*(.16+.5*fireDiffuse))*(.42+2.6*grain);
    litPigment=baseColor*(.42+2.6*grain);
    lit+=sunny*.10*pow(max(0.,dot(normalWorld,normalize(viewDirection+key))),38.);
  }
  }
`;
