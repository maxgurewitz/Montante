import { Vector3 } from "three";

// The shared struct lets cloned splat materials keep tracking the flying companion.
export const fairyLight = {value:{position:new Vector3(0,-1000,0)}};

export const fairyLightShader = /* glsl */ `
vec3 fairyIrradiance(vec3 toFairy, vec3 normal) {
  float d2 = dot(toFairy,toFairy);
  float radius = 6. * daylight.fairyGlowScale;
  float envelope = max(0.,1.-d2/(radius*radius));
  float facing = max(0.,dot(normal,toFairy)*inversesqrt(max(.04,d2)));
  float diffuse = (.32+.68*facing)*envelope*envelope/(1.+.39*d2);
  return vec3(.54,1.52,3.15)*diffuse;
}
`;
