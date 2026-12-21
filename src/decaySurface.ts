// Keep the study out of the production shaders. In QA, compile it along
// with the existing injury variants, never in the middle of a death.
const qa = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const decayUniforms = (): Record<string,{value:number}> => qa ? { decay: { value: 0 } } : {};
export const decayShader = qa ? /* glsl */`
  #define CORPSE_DECAY
  uniform float decay;
  vec3 wither(vec3 color, vec3 p) {
    // The same world-space fronts cross limbs, exposed organs and the cut
    // caps. The grain stays put as the edge advances, even if the view moves.
    vec3 a = sin(p*7.3 + 1.4*sin(p.zxy*5.5));
    vec3 b = sin(p.yzx*23. + 2.8*a);
    float fleck = fract(52.982*fract(dot(floor(p*102.),vec3(.067,.0058,.037))));
    float mottling = .50 + dot(a,vec3(.13,.09,.08)) + dot(b,vec3(.06,.038,.032)) + .07*(fleck-.5);
    float rim = mottling - (decay*1.44-.42);
    if(rim < 0.) discard;
    float dry = smoothstep(.0,.29,decay)*(1.-smoothstep(.20,.97,rim));
    float light = dot(color,vec3(.26,.62,.12));
    vec3 hide = vec3(.42,.26,.16)*(.048+light)*(.68+.45*fleck);
    color = mix(color, hide, dry);
    return mix(color,vec3(.29,.20,.11),.72*(1.-smoothstep(0.,.046,rim)));
  }
` : "";
