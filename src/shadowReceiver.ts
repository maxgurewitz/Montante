import { cloudShader } from "./cloudLight";
import { trial } from "./finer";

// Only the sky's direct source casts this mask. Fairy light and the keeper's
// lamp can still illuminate a receiver inside a fighter or tree silhouette.
export const shadowReceiver = /* glsl */ `
#ifdef FIGURE_MASK
${cloudShader}
varying vec3 shadowWorld;
uniform vec2 shadowOrigin,shadowSlope;
uniform float shadowSpan;
uniform sampler2D figureMask;
${trial("float farKeyVisibility();")}
float projectedKeyVisibility() {
  ${trial(`
  if(weather.nearAt.w>0.){
    // Another turn for each pixel, and in each picture where many make one.
    float turn=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*weather.tick,vec2(.06711056,.00583715))));
    vec2 fine=fineCover_weather(shadowWorld,turn);
    if(fine.y>0.){
      float kept=weather.enabled ? weather.shadow.y : .98-.30*daylight.diffusion;
      return mix(farKeyVisibility(),cloudSun(shadowWorld)*(1.-kept*fine.x),fine.y);
    }
  }
  return farKeyVisibility();
}
float farKeyVisibility() {`)}
  vec2 uv=(shadowWorld.xz+shadowWorld.y*shadowSlope-shadowOrigin)/shadowSpan+.5;
  vec2 edge=min(uv,1.-uv);
  if(weather.enabled){
    // Four bilinear taps with the baked variance of the nine-tap filter.
    vec2 d=vec2(weather.shadow.x);
    float mask=texture2D(figureMask,uv+d).r+texture2D(figureMask,uv-d).r
              +texture2D(figureMask,uv+vec2(d.x,-d.y)).r+texture2D(figureMask,uv+vec2(-d.x,d.y)).r;
    return cloudSun(shadowWorld)*(1.-.25*mask*weather.shadow.y*smoothstep(0.,.025,min(edge.x,edge.y)));
  }
  float spread=(.55+3.15*daylight.diffusion)/1024.;
  float coverage=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    float w=(x==0 ? .5 : .25)*(y==0 ? .5 : .25);
    coverage+=w*texture2D(figureMask,uv+vec2(float(x),float(y))*spread).r;
  }
  return 1.-coverage*smoothstep(0.,.025,min(edge.x,edge.y))*(.98-.30*daylight.diffusion);
}
#else
float projectedKeyVisibility() { return 1.; }
#endif
`;
