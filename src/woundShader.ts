import { woundCapacity } from "./enemyWounds";

// In the vertex shader: which of the cuts can touch any part of this splat?
// `across(d)` is how far it reaches along d. The limits are those of shadeWounds.
export const nearWounds = /* glsl */ `
  woundNear = 0;
  for (int i=0; i<${woundCapacity}; i++) {
    vec4 cut = cutCenters[i], axis = cutAxes[i], width = cutWidths[i];
    if (cut.w <= 0.) continue;
    vec3 n = cross(axis.xyz,width.xyz), offset = splatCenter-cut.xyz;
    if (abs(dot(offset,axis.xyz)) < 1.05*axis.w+across(axis.xyz)
      && abs(dot(offset,width.xyz)) < 1.81*width.w+across(width.xyz)
      && abs(dot(offset,n)) < 1.01*max(1.9*cut.w,1.6*width.w)+across(n)) woundNear |= 1<<i;
  }
`;

// Cut coordinates are in the skin's rest pose. The splat's inverse axes
// already include the posed joint or blended spine frame and camera transform.
export const woundShader = /* glsl */ `
uniform vec4 cutCenters[${woundCapacity}], cutAxes[${woundCapacity}], cutWidths[${woundCapacity}];
uniform float cutSlopes[${woundCapacity}];
#ifdef SOLID_SKIN
const int woundNear=${(1 << woundCapacity) - 1};
#else
flat varying int woundNear;   // the cuts that reach this splat, see nearWounds
#endif

vec3 woundRotate(vec4 q, vec3 v) {
  return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

#ifdef CLAY_SKIN
vec3 woundNormalWorld(vec3 localNormal) { return normalize(transpose(mat3(viewMatrix)) * (mat3(modelViewMatrix) * localNormal)); }
#elif defined(SOLID_SKIN)
vec3 woundNormalWorld(vec3 localNormal) { return normalize(woundRotate(skinTurn, woundRotate(hideTurn, localNormal))); }
#else
vec3 woundNormalWorld(vec3 localNormal) {
  vec4 inverseRotation = vec4(-splatRotation.xyz, splatRotation.w);
  vec3 scaled = splatRadii * woundRotate(inverseRotation, localNormal);
  return normalize(transpose(mat3(viewMatrix)) * (transpose(inverseAxes) * scaled));
}
#endif

// Positive exit time for a ray starting inside a tapered wall, A*t²+B*t=C.
// The alternative form avoids cancellation when the ray travels along the cut.
float woundWallExit(float a, float b, float c) {
  float root = sqrt(b*b + 4.*a*c);
  if (b < 0.) return (root-b) / max(.000001, 2.*a);
  return 2.*c / max(.000001, root+b);
}

void shadeWounds(vec3 surface, vec3 skinLightNormal, vec3 viewDir, vec3 key,
                 inout vec3 lit, inout float eyeDepth,inout float accent) {
  #ifdef CLAY_SKIN
  vec3 bindRay = transpose(mat3(modelViewMatrix))*vec3(cameraSlope,-1.)/dot(modelViewMatrix[1].xyz,modelViewMatrix[1].xyz);
  vec3 sampleNormal = normalize(restNormal);
  #elif defined(SOLID_SKIN)
  vec4 backTurn = vec4(-hideTurn.xyz,hideTurn.w);
  vec3 bindRay = woundRotate(backTurn, woundRotate(vec4(-skinTurn.xyz,skinTurn.w), transpose(mat3(viewMatrix))*vec3(cameraSlope,-1.)))/skinSize;
  vec3 sampleNormal = woundRotate(backTurn, restNormal);
  #else
  vec3 bindRay = woundRotate(splatRotation, localRay*splatRadii);
  vec3 sampleNormal = woundRotate(splatRotation, vec3(0.,0.,1.));
  #endif
  bool fur = materialFinish.x == -1.;
  vec3 original = lit;
  vec3 wallColor = lit;
  float furthest = 0., coverage = 0., stain = 0.;
  float pixel = length(fwidth(surface));
  for (int i=0; i<${woundCapacity}; i++) {
    if ((woundNear>>i&1)==0) continue;
    vec4 cut = cutCenters[i];
    if (cut.w <= 0.) continue;
    vec4 axis = cutAxes[i], width = cutWidths[i];
    vec3 n = cross(axis.xyz,width.xyz);
    vec3 offset = surface - cut.xyz;
    float u = dot(offset,axis.xyz)/axis.w;
    float v = dot(offset,width.xyz)/width.w;
    float skinHeight = dot(offset,n);
    if (abs(u)>=1.05 || abs(v)>1.8 || abs(skinHeight)>max(1.9*cut.w,1.6*width.w)) continue;
    if (!fur && dot(sampleNormal,n)<-.25) continue;

    // Small bends break up the lips while preserving a coherent blade path.
    float seed = dot(cut.xyz,vec3(19.,31.,13.));
    float bend = .12*(sin(4.*u+seed)-sin(seed)) + .042*(sin(9.*u-seed)+sin(seed));
    float bendSlope = .48*cos(4.*u+seed)+.378*cos(9.*u-seed);
    float gape = .93+.075*sin(7.*u+seed)+.055*sin(17.*u-seed);
    float gapeSlope = .525*cos(7.*u+seed)+.935*cos(17.*u-seed);
    v = (v-bend)/gape;
    float taper = max(0.,1.-u*u);
    float opening = taper-abs(v);
    float grain = paintField(surface*66.+cut.xyz*13.);
    float aa = clamp(pixel/width.w*.35,.018,.25);
    float rim = 1.-smoothstep(-.02, .14+.33*grain+aa, -opening);
    stain = max(stain,rim*(1.-smoothstep(.90,1.05,abs(u))));
    if (opening<=0.) continue;
    float incidence = -dot(bindRay,n);
    if (incidence<=.012*length(bindRay)) continue;
    if (fur) discard;

    // Follow the viewing ray from the hide to the first exposed wall or
    // pooled floor. At a grazing angle the near lip hides the bottom.
    float du = dot(bindRay,axis.xyz)/axis.w;
    float dh = incidence/cut.w;
    float shear = cutSlopes[i]*cut.w/(width.w*gape);
    float lipSlope = bendSlope + v*gapeSlope;
    float dv = (dot(bindRay,width.xyz)/width.w - lipSlope*du)/gape - shear*dh;
    float b = 2.*u*du + dh;
    float right = woundWallExit(du*du,b+dv,taper-v);
    float left  = woundWallExit(du*du,b-dv,taper+v);
    float floorHit = (.71+.08*grain)/dh;
    float t = min(min(left,right),floorHit);
    if (t<=furthest) continue;
    furthest = t;

    float h = clamp(t*dh,0.,1.);
    float side = right<left ? 1. : -1.;
    float uHit = u+t*du;
    float grainHit = paintField((surface+bindRay*t)*79.+cut.xyz);
    // Fibres crossing the blade plane leave shallow grooves in exposed muscle.
    // Filter them out once the wound is only a few pixels across.
    float detail = 1.-smoothstep(.012,.035,pixel);
    float fibrePhase = 6.283*(uHit*axis.w*24. + .67*side*h + .32*grainHit);
    float groove = smoothstep(.35,.93,cos(fibrePhase)) * detail;
    float ridge = .28*sin(fibrePhase)*detail;
    vec3 wallNormal = n*(1.-side*shear)
      - axis.xyz*(cut.w/axis.w)*(2.*uHit-side*lipSlope/gape)
      - width.xyz*(side*cut.w/(width.w*gape));
    // Round the junction of wet tissue and collected blood.
    float floorBlend = smoothstep(-.085,.085,(min(left,right)-floorHit)*dh);
    wallNormal += ridge*axis.xyz + .17*(grainHit-.5)*width.xyz;
    vec3 wallN = woundNormalWorld(mix(wallNormal,n,floorBlend));
    float shelter = 1.-.76*smoothstep(.05,.8,h);
    float light = .33+.54*max(0.,dot(wallN,key))+.15*max(0.,wallN.y)
                  + .16*emberLight.w*max(0.,dot(wallN,emberLight.xyz));
    vec3 tissue = tealBlood ? mix(vec3(.003,.165,.135),vec3(.001,.042,.048),floorBlend)
                            : mix(vec3(.142,.0085,.012),vec3(.041,.0018,.004),floorBlend);
    tissue *= light*shelter*(.66+.48*grainHit)*(1.-.38*groove*(1.-floorBlend));
    float tint=tealBlood ? ichorTransmission(grainHit-.30*h+.13*groove) : 1.;
    tissue*=tint;
    vec3 wet = wetBlood(wallN,viewDir,.52+.47*h,emberLight.xyz,emberLight.w,.06,tealBlood,tint);
    wallColor = tissue + min(wet,vec3(.26,.19,.16))*shelter*(.18+.19*grainHit);
    #ifdef CENTIPEDE_SHELL
      // A narrow band of exposed membrane catches light above the dark
      // pool. Break the lip up where the chitin has chipped away.
      float lip=(1.-smoothstep(.03,.48,h))*(.12+.88*smoothstep(.23,.72,grainHit));
      wallColor+=vec3(.003,.186,.154)*lip*(.48+light);
    #endif
    coverage = smoothstep(0.,aa,opening);
  }
  // A narrow blood-soaked edge still carries the pattern of the coat.
  if (stain>0.) {
    float strength=tealBlood ? ichorTransmission(paintField(surface*46.)+.21*(1.-stain)) : 1.;
    vec3 wetEdge = wetBlood(skinLightNormal,viewDir,.55,emberLight.xyz,emberLight.w,tealBlood ? .32 : .08,tealBlood,strength);
    vec3 tint=tealBlood ? vec3(.05,.38,.36)*strength : vec3(.42,.13,.16);
    lit = mix(original,original*tint+min(wetEdge,vec3(.26))*.22,stain*.90);
  }
  lit = mix(lit,wallColor,coverage);
  accent=max(accent,max(stain,coverage));
  eyeDepth += furthest*coverage;
}
`;
