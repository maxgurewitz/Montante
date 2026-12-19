import * as T from "three";
import { dayNight } from "./dayNight";

export const weatherPreview = import.meta.env.DEV || import.meta.env.MODE === "qa";

// Keep a single object across cloned splat materials, even those prepared before
// the preview opens. No texture is requested until the fixture is selected.
export const weather = {
  field:null as T.Texture | null, slope:dayNight.shadowSlope, drift:new T.Vector2(),
  cover:0, strength:0,
};
export const cloudUniforms:Record<string,T.IUniform> = weatherPreview ? {weather:{value:weather}} : {};

export const cloudShader = weatherPreview ? /* glsl */ `
struct Weather {
  sampler2D field;
  vec2 slope, drift;
  float cover, strength;
};
uniform Weather weather;
// Project each receiver back to the same line of sunlight, including samples
// suspended above the ground. Two different winds shear the cloud boundaries.
vec3 cloudLayers(vec3 p) {
  vec2 q=p.xz+p.y*weather.slope;
  vec3 a=texture2D(weather.field, (q-weather.drift)/48.+vec2(.38,.57)).rgb;
  vec3 b=texture2D(weather.field, (q-weather.drift*1.34)/32.+vec2(.12,.28)).rgb;
  return vec3(.76*a.r+.24*b.g, a.g, b.b);
}
float cloudOcclusion(float density) {
  return smoothstep(.36,.66,density+(weather.cover-.5)*1.38);
}
float cloudSun(vec3 p) {
  if(weather.strength<=0.) return 1.;
  return 1.-weather.strength*cloudOcclusion(cloudLayers(p).x);
}
` : "float cloudSun(vec3 p){return 1.;}\n";
