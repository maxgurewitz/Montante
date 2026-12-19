import * as T from "three";
import barkUrl from "./oak-bark.webp?inline";
import leafUrl from "./broadleaf.webp?inline";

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
}

export const treeShading = /* glsl */ `
#ifdef TREE_BOTANY
  float treeSky=1., treeSun=1.;
  #ifdef TREE_TRANSFER
    float openSky=clamp(treeExposure.a+.55*treeExposure.y,0.,1.);
    float visible=clamp(treeExposure.a+dot(treeExposure.xyz,key),0.,1.);
    treeSun=mix(1.,.12+.88*mix(visible,openSky,.38*daylight.diffusion),daylight.surfaceBake);
    treeSky=mix(1.,.48+.52*openSky,daylight.surfaceBake);
    lit=baseColor*(treeSky*fillLight+treeSun*sunlight*daylight.direct+emberColor*(.16+fireDiffuse))*mix(.82,1.13,coarse);
  #endif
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
    float sun = skyDiffuse(dot(barkNormal,key));
    float skyFill = .5+.5*barkNormal.y;
    vec3 light = daylight.ambient*treeSky*(.80+.41*skyFill)+daylight.direct*cloud*treeSun*.88*sun+emberColor*(.12+max(0.,dot(barkNormal,emberLight.xyz)));
    float ridge = smoothstep(.11,.89,scan.b);
    lit = baseColor*mix(.26,2.22,ridge)*light;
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
    lit = baseColor*(.28+1.44*leaf.rgb*leaf.rgb)*light;
  }
#endif
`;
