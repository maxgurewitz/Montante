import * as T from "three";
import { dayNight } from "./dayNight";

export const weatherPreview = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const cloudSpan = 64;

// Keep a single object across cloned splat materials, even those prepared before
// the preview opens. No texture is requested until the fixture is selected.
export const weather = {
  field:null as T.Texture | null, slope:dayNight.shadowSlope, drift:new T.Vector2(),
  origin:new T.Vector2(), phase:0, cover:0, strength:0,
};
export const cloudUniforms:Record<string,T.IUniform> = weatherPreview ? {weather:{value:weather}} : {};

export const cloudShader = weatherPreview ? /* glsl */ `
struct Weather {
  sampler2D field;
  vec2 slope, drift, origin;
  float phase, cover, strength;
};
uniform Weather weather;
// Project each receiver back to the same line of sunlight, including samples
// suspended above the ground. A single fetch supplies both time samples.
vec2 cloudLight(vec3 p) {
  vec2 uv=(p.xz+p.y*weather.slope-weather.drift-weather.origin)/${cloudSpan}.;
  vec3 field=texture2D(weather.field,uv+.5).rgb;
  float density=mix(field.r,field.g,weather.phase);
  float edge=smoothstep(.44,.50,max(abs(uv.x),abs(uv.y)));
  float shade=smoothstep(.36,.66,density+(weather.cover-.5)*1.38);
  return mix(vec2(shade,2.2*field.b),vec2(weather.cover,0.),edge);
}
float cloudSun(vec3 p) {
  if(weather.strength<=0.) return 1.;
  return 1.-weather.strength*cloudLight(p).x;
}
` : "float cloudSun(vec3 p){return 1.;}\n";
