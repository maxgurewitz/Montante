import { Color, MathUtils, Vector3, Vector4 } from "three";

// The shared struct lets cloned splat materials keep tracking the flying companion.
// amber belongs to the second fighter's fairy, buried while playing alone.
// halo is a fallen fighter's vigil: center x and z, strength, and how far the light has gathered.
export const fairyLight = {value:{position:new Vector3(0,-1000,0), amber:new Vector3(0,-1000,0),
  halo:new Vector4(), bend:new Vector4(1,1,1,0)}};
export const haloRadius = 1.9;

// A fairy keeping watch over the fallen bends her light into a halo, the way
// ice crystals ring the moon. A partner inside it feeds the light, which draws
// in and comes to a focus on the body.
export class Vigil {
  private readonly tint = new Color();
  update(dt: number, down: boolean, at: Vector3, revival: number, amber: boolean) {
    const { halo, bend } = fairyLight.value;
    halo.z = MathUtils.damp(halo.z, down ? 1 : 0, down ? 2.6 : 3.4, dt);
    if (halo.z < .004) halo.z = 0;
    bend.w += dt;
    // On waking, the gathered light rushes back out as it fades.
    if (!down) { halo.w = MathUtils.damp(halo.w, 0, 9, dt); return; }
    halo.x = at.x; halo.y = at.z; halo.w = revival;
    if (amber) this.tint.setRGB(1.28, 1.00, .62); else this.tint.setRGB(.60, .98, 1.42);
    bend.x = this.tint.r; bend.y = this.tint.g; bend.z = this.tint.b;
  }
  clear() { fairyLight.value.halo.set(0, 0, 0, 0); }
}

export const fairyLightShader = /* glsl */ `
float fairyDiffuse(vec3 toFairy, vec3 normal) {
  float d2 = dot(toFairy,toFairy);
  float radius = 6. * daylight.fairyGlowScale;
  float envelope = max(0.,1.-d2/(radius*radius));
  float facing = max(0.,dot(normal,toFairy)*inversesqrt(max(.04,d2)));
  return (.32+.68*facing)*envelope*envelope/(1.+.39*d2);
}
vec3 fairyIrradiance(vec3 toFairy, vec3 normal) {
  return vec3(.54,1.52,3.15)*fairyDiffuse(toFairy,normal);
}
vec3 amberIrradiance(vec3 toFairy, vec3 normal) {
  return vec3(3.05,1.42,.36)*fairyDiffuse(toFairy,normal);
}
// Red light bends least and rims the inside of the halo. Blue spills outward.
vec3 haloBand(float r, float radius, float inner, float outer) {
  vec3 x=r-radius*vec3(.958,1.,1.046);
  vec3 width=mix(vec3(inner),vec3(outer),step(0.,x));
  return exp(-x*x/(width*width));
}
vec3 haloIrradiance(vec4 halo, vec4 bend, vec2 from, float height) {
  float r=length(from);
  if(halo.z<=0. || r>3.6)return vec3(0.);
  // Beating wings never hold the light perfectly round or even.
  float a=atan(from.y,from.x), t=bend.w;
  float wander=1.+.016*sin(3.*a+.9*t)+.011*sin(5.*a-1.3*t);
  float shimmer=.80+.13*sin(2.*a-.55*t)+.10*sin(7.*a+1.1*t)*sin(3.*a-.7*t);
  float gather=halo.w*halo.w*(3.-2.*halo.w);
  vec3 rim=haloBand(r,${haloRadius.toFixed(2)}*wander,.10,.40)*shimmer;
  // The gathering light is a caustic: narrower and brighter as it closes in.
  float reach=mix(${haloRadius.toFixed(2)},.34,gather);
  vec3 focus=haloBand(r,reach*wander,mix(.12,.30,gather),mix(.24,.34,gather));
  float pool=exp(-r*r/mix(2.6,.55,gather));
  // Sunlight would drown a glow that is plain to see at night.
  float sun=dot(daylight.direct,vec3(.3,.5,.2));
  vec3 light=rim*(1.75-.25*gather)*(1.+.62*sun)+focus*smoothstep(0.,.08,halo.w)*(1.1+1.9*gather)+pool*(.16+.95*gather*gather);
  return bend.rgb*light*halo.z*(1.-smoothstep(.35,1.7,height));
}
`;
