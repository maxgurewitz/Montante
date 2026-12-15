// One shader for all the articulated links, including a detached arm. All
// coordinates live in the rigid part's frame so texture follows the joint.
export const elderPart = {trunk:0, upper:1, forearm:2, hand:3, pincer:4, tailLink:5, barb:6, neck:7} as const;

export const elderMaterial = /* glsl */`
#ifdef CENTIPEDE_SHELL
uniform sampler2D elderPlate;
uniform vec3 elderLink;

vec4 elderView(float col,float row,vec2 uv) {
  vec2 p=vec2(col,row)+clamp(uv,.009,.991);
  return texture2D(elderPlate,vec2(p.x/3.,1.-p.y*.25));
}

// Opaque patches from the same studies fill the returns of the cutouts.
vec3 elderSample(vec4 plate, vec3 base) {
  return mix(base,plate.rgb,smoothstep(.36,.95,plate.a));
}

vec3 elderSkin(vec3 p,float finish,out float gloss) {
  p.x*=elderLink.y;
  float kind=elderLink.x;
  float x=abs(p.x);
  vec2 tile=.5-.49*cos(vec2(p.z*4.3,p.x*4.7-p.y*5.6)+vec2(.78,.4));
  float seed=elderLink.z;
  vec3 dark=elderView(1.,3.,tile).rgb;
  gloss=.51;
  if(kind==${elderPart.trunk}.) {
    if(finish==0.)return dark*vec3(.54,.25,.29);
    // A sharpened median ridge, a shadow under the preceding shield and
    // a scuffed, lighter trailing lip. Wrap the mottling down the flanks.
    vec2 uv=vec2(.5+p.x*.626,.48-.79*p.z-.068*x);
    uv.y+=.051*sin(p.x*7.+seed*6.28);
    vec3 cap=elderSample(elderView(0.,1.,uv),dark);
    vec3 flank=elderSample(elderView(1.,1.,vec2(.54-.76*p.z,.99-1.48*p.y)),dark);
    vec3 end=elderSample(elderView(2.,1.,vec2(.5+.64*p.x,1.-1.24*p.y)),dark);
    vec3 pigment=mix(flank,cap,smoothstep(.04,.55,p.y));
    pigment=mix(pigment,end,smoothstep(.36,.54,p.z));
    float wear=smoothstep(.505,.606,-p.z-.09*x);
    pigment*=.58+.65*smoothstep(-.45,.16,-p.z);
    return pigment*(.86+.27*seed)*(1.+wear*vec3(.61,.43,.22));
  }
  if(kind==${elderPart.hand}. || kind==${elderPart.forearm}.) {
    vec3 skin=elderView(2.,3.,.23+.69*tile).rgb;
    if(kind==${elderPart.hand}.) {
      if(finish>0.)return dark*vec3(1.65,1.48,.83);
      float spread=mix(1.78,1.52,smoothstep(.2,.5,p.z));
      vec2 uv=vec2(.525+spread*p.x, .037+1.53*p.z);
      skin=elderSample(elderView(0.,2.,uv),skin);
      skin*=.67+.33*smoothstep(-.04,.24,p.z);
    }else{
      // The elbow shield tapers into the skin before the tendons diverge.
      float width=mix(.14,.086,smoothstep(.22,.76,p.z));
      vec2 uv=vec2(.525+p.x*.233/width,.091+.801*p.z+.14*(seed-.5));
      if(seed<.5)uv.x=1.-uv.x;
      skin=elderSample(elderView(1.,2.,uv),skin)*(.85+.16*seed);
      skin*=.51+.58*smoothstep(.07,.35,p.z);
      if(finish>0.)return mix(dark*.76,skin,smoothstep(.12,.25,p.z));
    }
    gloss=.092;
    return skin*vec3(.84,.76,.69);
  }
  // Striations follow the long axis of the hard links. Remap the full
  // curl on each mandible from the buried root out to the amber point.
  vec3 rib=elderView(0.,3.,vec2(.5-.49*cos(4.2*p.z),tile.y)).rgb;
  if(kind==${elderPart.pincer}.) {
    float t=clamp((p.z+.075)*.79+.8*max(0.,.08-p.x)*smoothstep(.78,1.05,p.z),0.,1.);
    vec2 uv=vec2(.063+.83*sin(t*1.54),.432-.14*cos(t*2.)+.35*t*t-1.39*p.y);
    vec3 horn=elderSample(elderView(2.,2.,uv),rib);
    if(finish<.21)return mix(dark,rib,.66)*vec3(1.30,1.17,.89);
    gloss=.79;
    return mix(dark*.61,horn,smoothstep(.15,1.,t)*.89);
  }
  if(kind==${elderPart.neck}.)return dark*vec3(1.01,.79,.74);
  if(kind==${elderPart.barb}. && p.z>.48) {
    gloss=.94;
    return mix(dark*.34,rib,smoothstep(.76,.99,p.z));
  }
  float rim=smoothstep(.72,.88,p.z)*(1.-smoothstep(.88,.97,p.z));
  float band=kind==${elderPart.tailLink}. ? smoothstep(.23,.35,p.z)*(1.-smoothstep(.42,.52,p.z)) : rim;
  return mix(dark,rib,.16+.45*band)*(.64+.41*sin(3.14*clamp(p.z,0.,1.)));
}
#endif
`;

export const elderLighting = /* glsl */`
  if(metal>=0.){
    float gloss;
    vec3 pigment=elderSkin(surface,metal,gloss);
    float wear=paintField(surface*vec3(142.,119.,101.));
    float halfAngle=max(0.,dot(normalWorld,normalize(key+viewDirection)));
    float edge=pow(1.-clamp(dot(normalWorld,viewDirection),0.,1.),3.);
    lit=pigment*(1.24*fillLight+.63*daylight.direct*sunlight+emberColor*(.18+.62*fireDiffuse));
    lit*=.78+.25*wear+.18*coarse;
    lit+=gloss*(.47+.73*wear)*(daylight.direct*.24*pow(halfAngle,32.)+daylight.ambient*.26*edge);
  }
`;
