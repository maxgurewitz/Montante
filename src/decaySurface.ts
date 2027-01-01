// Compile with the existing injury variants. Living creatures keep decay at zero.
export const decayUniforms = () => ({ decay: { value: 0 } });
export const decayShader = /* glsl */`
  #define CORPSE_DECAY
  uniform float decay;
  // How far this point is from the edge that advances, and a grain of its own.
  // Behind the edge nothing is left. That needs no light to tell, so whoever can
  // asks before working any out.
  vec2 witherAt(vec3 p) {
    // The same world-space fronts cross limbs, exposed organs and the cut
    // caps. The grain stays put as the edge advances, even if the view moves.
    vec3 a = sin(p*7.3 + 1.4*sin(p.zxy*5.5));
    vec3 b = sin(p.yzx*23. + 2.8*a);
    float fleck = fract(52.982*fract(dot(floor(p*102.),vec3(.067,.0058,.037))));
    float mottling = .50 + dot(a,vec3(.13,.09,.08)) + dot(b,vec3(.06,.038,.032)) + .07*(fleck-.5);
    float rim = mottling - (decay*1.44-.42);
    return vec2(rim,fleck);
  }
  vec3 wither(vec3 color, vec2 at) {
    float rim = at.x, fleck = at.y;
    if(rim < 0.) discard;
    float dry = smoothstep(.0,.29,decay)*(1.-smoothstep(.20,.97,rim));
    float light = dot(color,vec3(.26,.62,.12));
    vec3 hide = vec3(.42,.26,.16)*(.048+light)*(.68+.45*fleck);
    color = mix(color, hide, dry);
    return mix(color,vec3(.29,.20,.11),.72*(1.-smoothstep(0.,.046,rim)));
  }
  vec3 wither(vec3 color, vec3 p) { return wither(color,witherAt(p)); }
`;
