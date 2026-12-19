import * as T from "three";
import { dayNight } from "./dayNight";
import { cloudSpan, fighterGrid } from "./atmosphereCycle";

export const weatherPreview = import.meta.env.DEV || import.meta.env.MODE === "qa";

// Cloned materials share the same moving field, even if prepared before the
// fixture opens. The texture is only requested by the atmosphere preview.
export const weather = {
  field:null as T.Data3DTexture | null, slope:new T.Vector2(), drift:new T.Vector2(),
  fighter:null as T.Data3DTexture | null, shadow:new T.Vector3(),
  diffusion:0, direct:new T.Color(), ambient:new T.Color(),
  layer:0, enabled:false,
};
export const shadowProjection={value:dayNight.shadowSlope};
export const cloudUniforms:Record<string,T.IUniform> = weatherPreview ? {weather:{value:weather}} : {};

export const cloudShader = weatherPreview ? /* glsl */ `
#define WEATHER_PREVIEW
struct Weather {
  highp sampler3D field;
  vec3 shadow;
  #ifdef BAKED_FIGHTER
    highp sampler3D fighter;
    float diffusion;
    vec3 direct, ambient;
  #endif
  vec2 slope, drift;
  float layer;
  bool enabled;
};
uniform Weather weather;
// The third texture axis is time. One filtered lookup blends the two
// surrounding bakes at the same moving point on the projected cloud bank.
vec2 cloudLight(vec3 p) {
  vec2 uv=(p.xz+p.y*weather.slope-weather.drift)/${cloudSpan}.+.5;
  return texture(weather.field,vec3(uv,weather.layer)).rg;
}
float cloudSun(vec3 p) {
  return weather.enabled ? 1.-cloudLight(p).r : 1.;
}
` : "float cloudSun(vec3 p){return 1.;}\n";

export const fighterLightShader=weatherPreview ? /* glsl */ `
#ifdef BAKED_FIGHTER
vec4 fighterResponse(float cosine,float elevation){
  const vec2 grid=vec2(${fighterGrid[0]}.,${fighterGrid[1]}.);
  vec2 uv=(vec2(cosine,elevation)*(grid-1.)+.5)/grid;
  return texture(weather.fighter,vec3(uv,weather.diffusion));
}
// Keep the view-dependent reflection vector and live cloud visibility.
// The angular falloff and roughness-dependent lobes are already integrated.
vec3 fighterReflection(vec3 ray,float roughness,float cloud){
  float silver=dot(ray,normalize(vec3(-.52,.81,.25)));
  float rim=fighterResponse(max(silver,0.),roughness).a;
  float sun=fighterResponse(max(dot(ray,daylight.direction),0.),roughness).b;
  vec3 sky=mix(horizonLight(ray)*.64,daylight.zenith*1.45,smoothstep(-.08,.72,ray.y))
           *smoothstep(-.55,.04,ray.y)+(.045+2.1*rim)*weather.ambient;
  return sky*(1.-.38*roughness)+4.3*sun*cloud*weather.direct;
}
#endif
` : "";
