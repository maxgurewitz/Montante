import * as T from "three";
import { dayNight } from "./dayNight";
import { cloudSpan } from "./atmosphereCycle";

export const weatherPreview = import.meta.env.DEV || import.meta.env.MODE === "qa";

// Cloned materials share the same moving field, even if prepared before the
// fixture opens. The texture is only requested by the atmosphere preview.
export const weather = {
  field:null as T.Data3DTexture | null, slope:dayNight.shadowSlope, drift:new T.Vector2(),
  layer:0, enabled:false,
};
export const cloudUniforms:Record<string,T.IUniform> = weatherPreview ? {weather:{value:weather}} : {};

export const cloudShader = weatherPreview ? /* glsl */ `
struct Weather {
  highp sampler3D field;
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
