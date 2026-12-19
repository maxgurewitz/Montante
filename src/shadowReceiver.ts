import { cloudShader } from "./cloudLight";

// Only the sky's direct source casts this mask. Fairy light and the keeper's
// lamp can still illuminate a receiver inside a fighter or tree silhouette.
export const shadowReceiver = /* glsl */ `
#ifdef FIGURE_MASK
${cloudShader}
varying vec3 shadowWorld;
uniform vec2 shadowOrigin,shadowSlope;
uniform float shadowSpan;
uniform sampler2D figureMask;
float projectedKeyVisibility() {
  vec2 uv=(shadowWorld.xz+shadowWorld.y*shadowSlope-shadowOrigin)/shadowSpan+.5;
  vec2 edge=min(uv,1.-uv);
  float spread=(.55+3.15*daylight.diffusion)/1024.;
  float coverage=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    float w=(x==0 ? .5 : .25)*(y==0 ? .5 : .25);
    coverage+=w*texture2D(figureMask,uv+vec2(float(x),float(y))*spread).r;
  }
  return cloudSun(shadowWorld)*(1.-coverage*smoothstep(0.,.025,min(edge.x,edge.y))*(.98-.30*daylight.diffusion));
}
#else
float projectedKeyVisibility() { return 1.; }
#endif
`;
