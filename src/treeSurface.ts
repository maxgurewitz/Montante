import * as T from "three";
import barkUrl from "./oak-bark.webp?inline";
import leafUrl from "./broadleaf.webp?inline";
import { winter, yearUniforms } from "./season";

// Inline both compact studies with the tree code so a missing texture request
// cannot leave a standing tree or a freshly severed crown black on a phone.
function scan(url: string, color: number[], repeat: boolean): T.IUniform<T.Texture> {
  const fallback = new T.DataTexture(new Uint8Array(color), 1, 1);
  fallback.needsUpdate = true;
  const uniform: T.IUniform<T.Texture> = { value: fallback };
  if (typeof document !== "undefined") {
    new T.TextureLoader().load(url, texture => {
      if (repeat) texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.anisotropy = 4;
      uniform.value = texture;
      fallback.dispose();
    });
  }
  return uniform;
}

const barkScan = scan(barkUrl, [128,128,115,255], true);
const leafScan = scan(leafUrl, [185,173,145,255], false);

export function dressTree(mat: T.ShaderMaterial) {
  mat.defines.TREE_BOTANY = 1;
  mat.uniforms.barkScan = barkScan;
  mat.uniforms.leafScan = leafScan;
  mat.uniforms.snowCover = winter.cover;
  mat.uniforms.seasonTurn = winter.turn;
  Object.assign(mat.uniforms, yearUniforms);
  mat.uniforms.snowPowder = { value: 0 };
}

export const treeShading = /* glsl */ `
#ifdef TREE_BOTANY
  float treeSky=1., treeSun=1.;
  #ifdef TREE_TRANSFER
    float openSky=clamp(treeExposure.a+.55*treeExposure.y,0.,1.);
    float visible=clamp(treeExposure.a+dot(treeExposure.xyz,key),0.,1.);
    // The bake is of a crown with the usual leaves. Light has to pass this much
    // more or less of them in the other seasons.
    float leaves=1.+dot(crownYear,vec3(-.40,.55,-.30));
    if(leaves!=1.) {
      openSky=pow(max(openSky,1e-3),leaves);
      visible=pow(max(visible,1e-3),leaves);
    }
    treeSun=.12+.88*mix(visible,openSky,.38*daylight.diffusion);
    treeSky=.48+.52*openSky;
    // The bake is of a crown in full leaf. Far more light comes through a bare one.
    treeSun=mix(treeSun,1.,.62*treeWinter.y);
    treeSky=mix(treeSky,1.,.70*treeWinter.y);
    lit=baseColor*(treeSky*fillLight+treeSun*sunlight*daylight.direct+emberColor*(.16+fireDiffuse))*mix(.82,1.13,coarse);
  #endif
  vec3 snowNormal=normalWorld;
  if (botany.w > 0.) {
    // Each limb has its own unwrapped coordinate frame. Continue the scan
    // across every Gaussian on it, even after the crown has fallen.
    vec2 uv = botany.xy + unitSurface.xy * splatRadii.xy * botany.zw;
    vec3 scan = texture2D(barkScan,uv).rgb;
    vec3 shaftX = vec3(1.,0.,0.), shaftY = vec3(0.,1.,0.);
    shaftX += 2.*cross(splatRotation.xyz,cross(splatRotation.xyz,shaftX)+splatRotation.w*shaftX);
    shaftY += 2.*cross(splatRotation.xyz,cross(splatRotation.xyz,shaftY)+splatRotation.w*shaftY);
    mat3 worldFromModel = transpose(mat3(viewMatrix))*mat3(modelViewMatrix);
    vec3 fiberX = normalize(worldFromModel*shaftX);
    vec3 fiberY = normalize(worldFromModel*shaftY);
    vec3 face = normalize(cross(fiberX,fiberY));
    vec2 slope = (scan.rg*2.-1.)*.98;
    vec3 barkNormal = normalize(face + fiberX*slope.x + fiberY*slope.y);
    snowNormal=normalize(face+.35*(barkNormal-face));
    float sun = skyDiffuse(dot(barkNormal,key));
    float skyFill = .5+.5*barkNormal.y;
    vec3 light = daylight.ambient*treeSky*(.80+.41*skyFill)+daylight.direct*cloud*treeSun*.88*sun+emberColor*(.12+max(0.,dot(barkNormal,emberLight.xyz)));
    float ridge = smoothstep(.11,.89,scan.b);
    lit = baseColor*mix(.26,2.22,ridge)*light;
  } else if (botany.w < 0. && snowPowder > 0.) {
    // What falls out of the crown in winter: loose lumps of snow.
    float r2=dot(unitSurface.xy,unitSurface.xy);
    float wrapped=clamp((dot(normalWorld,key)+.45)/1.45,0.,1.);
    opacity*=1.-smoothstep(.50,.92,r2+.35*(paintField(surface*31.)-.5));
    vec3 light=daylight.ambient*(.80+.20*normalWorld.y)*vec3(.96,1.,1.05)+daylight.direct*cloud*wrapped;
    lit=.94*(1.-exp(-1.18*vec3(.385,.425,.480)*light));
  } else if (botany.w < 0.) {
    float variant = floor(fract(dot(baseColor,vec3(31.2,97.1,13.4)))*4.);
    vec2 tile = vec2(mod(variant,2.),floor(variant*.5));
    vec2 uv = tile*.5+clamp(.5+vec2(.54,.52)*unitSurface.xy,.001,.999)*.5;
    vec4 leaf = texture2D(leafScan,uv);
    if(leaf.a < .30) discard;
    opacity *= smoothstep(.27,.76,leaf.a);
    float facing = dot(normalWorld,key);
    float transmission = .30*max(0.,-facing);
    vec3 light = daylight.ambient*treeSky+daylight.direct*cloud*treeSun*.90*(skyDiffuse(facing)+transmission)+emberColor*(.18+.42*abs(dot(normalWorld,emberLight.xyz)));
    vec3 grown=baseColor;
    if(crownYear.x+crownYear.y+crownYear.z>0.) {
      // The sprays keep their own light and dark in every season.
      float tone=clamp((dot(baseColor,vec3(.3,.6,.1))-.05)/.42,0.,1.);
      vec3 lime=mix(vec3(.10,.20,.024),vec3(.44,.58,.11),tone), petal=mix(vec3(.50,.30,.36),vec3(.92,.80,.80),tone);
      grown=mix(grown,mix(lime,petal,botany.y),crownYear.x);
      grown=mix(grown,mix(vec3(.020,.078,.012),vec3(.115,.260,.034),tone),crownYear.y);
      grown=mix(grown,baseColor*vec3(1.10,.80,.52),crownYear.z);
    }
    vec3 blade=botany.x>0. ? mix(grown,vec3(.150,.082,.042)*(.6+3.*baseColor.g),.85*botany.x) : grown;
    lit = blade*(.28+1.44*leaf.rgb*leaf.rgb)*light;
  }
  if (treeWinter.x>0. && botany.w>=0.) {
    // Snow lies along the top of every limb, and the wind has plastered one
    // side of the trunk. Up is the tree's own, so a felled crown keeps its load.
    mat3 treeAxes=transpose(mat3(viewMatrix))*mat3(modelViewMatrix);
    vec3 above=normalize(treeAxes*vec3(0.,1.,0.));
    vec3 at=surface;
    float lumps=.6*paintField(at*5.3)+.4*paintField(at*19.);
    float lie=dot(snowNormal,above)+.34*max(0.,dot(snowNormal,vec3(-.86,0.,-.51)))*(1.-smoothstep(1.4,3.6,at.y));
    float held=0.;
    #ifdef TREE_SHED
      // A blow shakes it off, first where it lies thinnest.
      held=.80*smoothstep(0.,150.,releasedLeaves);
    #endif
    float snow=smoothstep(.34,.52,lie+.62*(lumps-.5)-held-1.3*(1.-treeWinter.x));
    float wrapped=clamp((dot(snowNormal,key)+.16)/1.16,0.,1.);
    vec3 light=daylight.ambient*treeSky*(.76+.24*snowNormal.y)*vec3(.96,1.,1.05)+daylight.direct*cloud*treeSun*wrapped
      +emberColor*(.12+max(0.,dot(snowNormal,emberLight.xyz)));
    lit=mix(lit,.94*(1.-exp(-1.18*vec3(.385,.425,.480)*light)),snow);
  }
#endif
`;
