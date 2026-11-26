import * as THREE from "three";

export type Splat = {
  p: [number, number, number];
  s: [number, number, number];
  c: THREE.ColorRepresentation;
  q?: THREE.Quaternion;
  m?: number;
  rough?: number;
  fiber?: boolean;
  hairGuide?: [number, number];
  skin?: "face" | "undercoat" | "scales" | "chin";
};

// The atlases are shared by every enemy and retained while the game is open.
let guardHair: THREE.Texture | undefined,
  beastHide: THREE.Texture | undefined,
  beastFront: THREE.Texture | undefined;
function beastTextures() {
  const loader = new THREE.TextureLoader();
  guardHair ??= loader.load(new URL("./guard-hair.webp", import.meta.url).href);
  beastHide ??= loader.load(new URL("./beast-hide.webp", import.meta.url).href);
  beastFront ??= loader.load(
    new URL("./beast-front.webp", import.meta.url).href,
  );
  beastFront.colorSpace = THREE.SRGBColorSpace;
  beastHide.colorSpace = THREE.SRGBColorSpace;
  return {
    guardHair: { value: guardHair },
    beastHide: { value: beastHide },
    beastFront: { value: beastFront },
    headScale: { value: new THREE.Vector3(1, 1, 1) },
    faceSpec: { value: new THREE.Vector4() },
  };
}

export const brazierCenters = Array.from(
  { length: 4 },
  () => new THREE.Vector3(0, -1000, 0),
);

export function setSplatBrazierLights(
  fires: readonly THREE.Vector2[],
  height: number,
) {
  brazierCenters.forEach((center, i) => {
    const fire = fires[i];
    if (fire) center.set(fire.x, height, fire.y);
    else center.set(0, -1000, 0);
  });
}

// The quad encloses the perspective projection of the oriented covariance
// ellipsoid. Its corners are not samples and never define the visible shape.
export const splatVertexShader = /* glsl */ `
attribute vec3 center;
attribute vec3 radii;
attribute vec4 rotation;
attribute vec3 pigment;
attribute vec2 finish;
uniform vec3 brazierCenters[4];

varying vec3 localPlane;
varying vec3 localRay;
varying mat3 inverseAxes;
varying vec3 baseColor;
varying vec2 cameraSlope;
flat varying vec4 emberLight;
flat varying vec2 materialFinish;
flat varying vec3 splatCenter;
flat varying vec3 splatRadii;
flat varying vec4 splatRotation;
varying float centerDepth;

vec3 rotateBy(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

#ifdef CAPE_CLOTH
uniform mat4 capeBones[40];
mat4 clothFrame(vec3 p){
  float t=clamp((.018-p.y)/1.14,0.,1.);
  vec2 uv=vec2(clamp(((p.x+.11*t*t)/(.18+.20*t)+1.)*2.,0.,4.),t*7.);
  ivec2 cell=min(ivec2(uv),ivec2(3,6));
  vec2 f=uv-vec2(cell);
  int i=cell.y*5+cell.x;
  return (1.-f.y)*((1.-f.x)*capeBones[i]+f.x*capeBones[i+1])
    + f.y*((1.-f.x)*capeBones[i+5]+f.x*capeBones[i+6]);
}
#endif
#ifdef REBUILT_CREATURE
uniform vec3 furLag;
#endif
#ifdef FLOWING_HAIR
attribute vec2 hairGuide;
uniform vec3 hairOffsets[120];
#endif
#ifdef PLANAR_SHADOW
uniform vec2 shadowOrigin;
uniform float shadowSpan;
uniform vec2 shadowSlope;
varying vec2 disc;
#endif
void main() {
  vec3 posed=center;
  vec4 posedRotation=rotation;
  #ifdef REBUILT_CREATURE
    if(finish.x == -1.){
      vec3 rest=rotateBy(rotation,vec3(0.,1.,0.));
      vec3 lateral=furLag-rest*dot(furLag,rest);
      vec3 bent=normalize(rest+lateral*min(9.,radii.y*104.));
      // Rotate around the strand root, keeping its length under acceleration.
      vec4 swing=normalize(vec4(cross(rest,bent),1.+dot(rest,bent)));
      posedRotation=vec4(swing.w*rotation.xyz+rotation.w*swing.xyz+cross(swing.xyz,rotation.xyz),
                         swing.w*rotation.w-dot(swing.xyz,rotation.xyz));
      posed+=(bent-rest)*radii.y;
    }
  #endif
  #ifdef FLOWING_HAIR
    float link = clamp(hairGuide.y*3.,0.,2.9999);
    int index = 4*int(hairGuide.x)+int(link);
    vec3 bend = hairOffsets[index+1]-hairOffsets[index];
    if(hairGuide.y >= 0.) {
      posed += mix(hairOffsets[index],hairOffsets[index+1],fract(link));
      vec3 rest = vec3(0.,-1.,0.);
      vec3 tangent = normalize(rest + bend/.09);
      vec4 swing = normalize(vec4(cross(rest,tangent),max(.0001,1.+dot(rest,tangent))));
      posedRotation = vec4(swing.w*rotation.xyz+rotation.w*swing.xyz+cross(swing.xyz,rotation.xyz),
                           swing.w*rotation.w-dot(swing.xyz,rotation.xyz));
    }
  #endif
  #ifdef CAPE_CLOTH
    mat4 skin=clothFrame(center);posed=(skin*vec4(center,1.)).xyz;
  #endif
  vec3 c = (modelViewMatrix * vec4(posed, 1.0)).xyz;
  mat3 modelView = mat3(modelViewMatrix);
  #ifdef CAPE_CLOTH
    modelView=modelView*mat3(skin);
  #endif
  mat3 axes = modelView * mat3(
    rotateBy(posedRotation, vec3(radii.x, 0., 0.)),
    rotateBy(posedRotation, vec3(0., radii.y, 0.)),
    rotateBy(posedRotation, vec3(0., 0., radii.z))
  );
  #ifdef PLANAR_SHADOW
    // This pass uses an identity view. Project the three world-space axes
    // onto the soil, then factor the 2D covariance into an oriented ellipse.
    vec3 u = vec3(axes[0].x, axes[1].x, axes[2].x);
    vec3 v = vec3(axes[0].z, axes[1].z, axes[2].z);
    vec3 h = vec3(axes[0].y, axes[1].y, axes[2].y);
    u += shadowSlope.x*h;
    v += shadowSlope.y*h;
    float width = max(length(u), .0001);
    float shear = dot(u,v)/width;
    vec2 offset = vec2(width*position.x, shear*position.x + sqrt(max(.00000001,dot(v,v)-shear*shear))*position.y);
    vec2 shadow = c.xz + c.y*shadowSlope - shadowOrigin + offset;
    gl_Position = vec4(shadow * (2./shadowSpan), 0., 1.);
    disc = position.xy;
    return;
  #endif
  inverseAxes = inverse(axes);
  baseColor = pigment;
  vec3 worldCenter = (modelMatrix * vec4(posed,1.)).xyz;
  emberLight = vec4(0.);
  // Only the starting abbey contains braziers. Evaluate their falloff once per
  // primitive, choosing the nearest since the four light pools do not overlap.
  if (max(abs(worldCenter.x),abs(worldCenter.z)) < 24. && abs(worldCenter.y)<8.) {
    float nearest = 36.;
    vec3 towardFire = vec3(0.);
    for (int i=0; i<4; i++) {
      vec3 delta = brazierCenters[i] - worldCenter;
      float d2 = dot(delta,delta);
      if (d2 < nearest) {
        nearest = d2;
        towardFire = delta;
      }
    }
    if (nearest < 36.) {
      float fade = 1.-smoothstep(16.,36.,nearest);
      emberLight = vec4(towardFire*inversesqrt(max(.002,nearest)),6.4*fade/(nearest+.75));
    }
  }
  materialFinish = finish;
  splatCenter = center;
  splatRadii = radii;
  splatRotation = rotation;
  centerDepth = -c.z;

  // The support radius includes the feathered shoulder of the Gaussian.
  vec3 ax = 1.12 * vec3(axes[0].x, axes[1].x, axes[2].x);
  vec3 ay = 1.12 * vec3(axes[0].y, axes[1].y, axes[2].y);
  vec3 az = 1.12 * vec3(axes[0].z, axes[1].z, axes[2].z);
  float zz = dot(az, az);
  float d = centerDepth;
  float denom = d*d - zz;
  vec2 slope;
  if (d > sqrt(zz) + 0.001) {
    vec2 xz = vec2(dot(ax, az), dot(ay, az));
    vec2 xx = vec2(dot(ax, ax), dot(ay, ay));
    vec2 mid = (c.xy * d + xz) / denom;
    vec3 tx = d * ax + c.x * az;
    vec3 ty = d * ay + c.y * az;
    vec2 rad = sqrt(max(vec2(0.), vec2(dot(tx, tx), dot(ty, ty))
      - (xx * zz - xz * xz))) / denom;
    slope = mid + position.xy * rad;
  } else {
    // A nearby ellipsoid can straddle the eye plane.
    slope = position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  }
  cameraSlope = slope;
  localPlane = inverseAxes * vec3(slope * d - c.xy, 0.);
  localRay = inverseAxes * vec3(slope, -1.);
  vec2 ndc = slope * vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  gl_Position = vec4(ndc, d + sqrt(zz) <= 0. ? 2. : 0., 1.);
}
`;

export const skyReflectionShader = `vec3 skyReflection(vec3 r, float roughness) {
  // Three broad sources: dusk sky, a cold cloud break, and golden horizon.
  // Rough surfaces integrate a wider, dimmer angular footprint.
  float upperSky = smoothstep(-.08, .68, r.y);
  vec3 reflection = mix(vec3(.028,.022,.026), vec3(.13,.17,.24), upperSky);
  float silver = dot(r, normalize(vec3(-.52,.81,.25)));
  reflection += vec3(1.58,1.63,1.72) * smoothstep(.79-.20*roughness,.975,silver);
  float crown = dot(r, normalize(vec3(.27,.88,-.38)));
  reflection += vec3(1.12,1.04,.87) * smoothstep(.62-.16*roughness,.95,crown);
  float horizon = exp(-abs(r.y-.17) / (.09+.18*roughness));
  float sunset = smoothstep(-.22,.91,dot(r.xz,normalize(vec2(.30,-1.))));
  reflection += vec3(2.58,1.19,.34) * horizon * (.12+.88*sunset);
  return reflection * (1.-.38*roughness);
}
`;

export const bloodLightingShader = `
vec3 wetBlood(vec3 n, vec3 view, float thickness, vec3 fireDir, float fireEnergy, float pooled) {
  vec3 reflected = reflect(-view,n);
  float nv = clamp(dot(n,view),0.,1.);
  float fresnel = .025 + .975*pow(1.-nv,5.);
  vec3 key = normalize(vec3(.30,.45,-1.));
  // Longer optical paths absorb the green and blue first. Reflection
  // comes from the clear interface and retains the light source's colour.
  vec3 body = vec3(.21,.007,.009)*exp(-vec3(2.9,7.,8.)*thickness);
  // The settled pigment gives deep pools a burgundy base in overhead light.
  body += pooled*vec3(.145,.0018,.005);
  body *= .48 + .73*max(0.,dot(n,key)) + .18*fireEnergy*max(0.,dot(n,fireDir));
  vec3 env = skyReflection(reflected,.085)*mix(1.,.23,pooled);
  float sun = max(0.,dot(reflected,key));
  float flame = max(0.,dot(reflected,fireDir));
  env += vec3(22.,16.,10.)*pow(sun,72.) + fireEnergy*vec3(22.,7.,1.6)*pow(flame,40.);
  return body*(1.-fresnel) + env*fresnel;
}
vec3 wetBlood(vec3 n, vec3 view, float thickness, vec3 fireDir, float fireEnergy) {
  return wetBlood(n,view,thickness,fireDir,fireEnergy,0.);
}
`;

const fragmentShader = /* glsl */ `
varying vec3 localPlane;
varying vec3 localRay;
varying mat3 inverseAxes;
varying vec3 baseColor;
varying vec2 cameraSlope;
flat varying vec4 emberLight;
flat varying vec2 materialFinish;
flat varying vec3 splatCenter;
flat varying vec3 splatRadii;
flat varying vec4 splatRotation;
varying float centerDepth;
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
#ifdef BEAST_SURFACE
#ifdef REBUILT_CREATURE
uniform sampler2D creaturePlate;
uniform mat4 partToPlate;
uniform float plateRow;
vec4 studyView(float column, vec2 uv) {
  uv=clamp(uv,vec2(.008),vec2(.992));
  return texture2D(creaturePlate,vec2((column+uv.x)/3.,1.-(plateRow+uv.y)/4.));
}
#endif
uniform sampler2D guardHair, beastHide, beastFront;
uniform vec3 headScale;
uniform vec4 faceSpec;
#endif
#ifdef CUT_SECTION
uniform vec4 cutPlane;
#endif
#ifdef USE_FOG
  uniform vec3 fogColor;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif

// A smoothly interpolated, object-space paint field. The short transitions
// leave broad irregular patches, and never index by time or screen pixel.
vec4 cellHash(vec4 n) {
  vec4 p = fract(n * .1031);
  p *= p + 33.33;
  return fract(p * (p + p));
}

float paintField(vec3 p) {
  vec3 cell = floor(p);
  vec3 t = smoothstep(vec3(.18), vec3(.82), fract(p));
  float key = dot(cell, vec3(1., 37., 139.));
  vec4 offsets = vec4(0., 1., 37., 38.);
  vec4 layers = mix(cellHash(key + offsets), cellHash(key + 139. + offsets), t.z);
  vec2 rows = mix(layers.xz, layers.yw, t.x);
  return mix(rows.x, rows.y, t.y);
}

${skyReflectionShader}
#ifdef ENEMY_WOUNDS
uniform vec4 cutCenters[6],cutAxes[6],cutWidths[6];
#endif
#ifdef FIGHTER_BLOOD
uniform vec4 bloodMarks[8];
#endif
#ifdef EYE_BLOOD
uniform float eyeBleedTime;
#endif
#if defined(BLOODIED_TISSUE) || defined(EYE_BLOOD) || defined(LIQUID_BLOOD) || defined(FIGHTER_BLOOD) || defined(ENEMY_WOUNDS)
${bloodLightingShader}
#endif

void main() {
  // In unit-covariance coordinates, the squared distance of closest
  // approach is the Mahalanobis distance of this viewing ray.
  float dd = dot(localRay, localRay);
  float closest = -dot(localPlane, localRay) / dd;
  vec3 foot = localPlane + closest * localRay;
  float rr = dot(foot, foot);
  if (rr >= 1.2544) discard;
  // Dense Gaussian centers form continuous volumes. Only the short outer
  // shoulder blends with the scene, so small bones and stones stay solid.
  float density = 26. * exp(-2.65 * rr);
  float opacity = (1. - exp(-density)) * (1. - smoothstep(.95, 1.2544, rr));
  if (opacity < .025) discard;

  float surfaceOffset = sqrt(max(0., 1. - rr) / dd);
  float depth = centerDepth + closest - surfaceOffset;
  if (depth <= 0.) discard;
  float ndcZ = -projectionMatrix[2][2] + projectionMatrix[3][2] / depth;
  if (abs(ndcZ) > 1.) discard;
  gl_FragDepth = ndcZ * 0.5 + 0.5;

  vec3 unitSurface = foot - surfaceOffset * localRay;
  // Sample curvature in small, partially softened brush-sized patches.
  // Using the ellipsoid's own coordinates keeps the marks on animated limbs.
  vec3 subdivisions = clamp(splatRadii * 24., vec3(1.8), vec3(15.));
  vec3 cell = unitSurface * subdivisions + vec3(.37,.14,.62);
  vec3 sampled = floor(cell) + smoothstep(vec3(.28),vec3(.72),fract(cell));
  vec3 coarseSurface = unitSurface + (sampled - cell)/subdivisions;
  vec3 normal = normalize(transpose(inverseAxes) * mix(unitSurface,coarseSurface,.68));
  // For a surfel sampled from a continuous mesh, the thin local Z axis
  // already carries the authored surface normal across the footprint.
  float flatness = splatRadii.z / max(.001,min(splatRadii.x,splatRadii.y));
  if (flatness < .21) {
    vec3 planeNormal = normalize(transpose(inverseAxes)*vec3(0.,0.,1.));
    planeNormal *= dot(planeNormal,vec3(-cameraSlope,1.)) < 0. ? -1. : 1.;
    normal = normalize(mix(normal,planeNormal,.94*(1.-smoothstep(.08,.21,flatness))));
  }
  #ifdef BEAST_SURFACE
  // Curved skin beneath the coat and across a muzzle rolls into shadow
  // continuously, including between adjacent oriented surface samples.
  if(flatness<.36 && materialFinish.x!=-1.){
    vec3 facing=normalize(transpose(inverseAxes)*vec3(0.,0.,1.));
    float side=dot(facing,vec3(-cameraSlope,1.))<0.?-1.:1.;
    vec3 curved=vec3(unitSurface.xy*.30,side);
    normal=normalize(transpose(inverseAxes)*(curved*splatRadii));
  }
  #endif
  vec3 normalWorld = transpose(mat3(viewMatrix)) * normal;
  vec3 viewDirection = transpose(mat3(viewMatrix)) * normalize(vec3(-cameraSlope, 1.));
  vec3 key = normalize(vec3(.30,.45,-1.));
  vec3 surface = splatRadii * unitSurface;
  surface = splatCenter + surface + 2. * cross(splatRotation.xyz,
    cross(splatRotation.xyz,surface) + splatRotation.w*surface);
  #ifdef CUT_SECTION
  if (dot(vec4(surface,1.),cutPlane)<0.) discard;
  #endif
  // The same brush coordinates span adjacent splats within an articulated part.
  vec3 brush = vec3(surface.x*11. + surface.y*2.2, surface.y*8. - surface.z*1.8, surface.z*10. + surface.x*2.);
  float coarse = paintField(brush);
  float metal = materialFinish.x;
  float roughness = materialFinish.y;
  float sunlight = smoothstep(-.06,.8,dot(normalWorld,key) + (coarse-.5)*.18);
  float sky = smoothstep(-.8,.9,normalWorld.y);
  vec3 illumination = vec3(.27,.28,.35) + sky*vec3(.35,.37,.47)
    + sunlight*vec3(1.62,.94,.46);
  vec3 emberColor = vec3(1.0,.284,.056) * emberLight.w;
  float fireDiffuse = max(dot(normalWorld,emberLight.xyz),0.);
  illumination += emberColor * (.16 + fireDiffuse);
  vec3 lit = baseColor * illumination * mix(.82,1.13,coarse);
  #ifdef BEAST_SURFACE
  #ifdef REBUILT_CREATURE
  if(metal>=0.){
    vec3 coord=(partToPlate*vec4(surface,1.)).xyz;
    vec3 nz=vec3(0.,0.,1.);
    vec3 normalLocal=nz+2.*cross(splatRotation.xyz,cross(splatRotation.xyz,nz)+splatRotation.w*nz);
    float back=smoothstep(.39,.65,coord.z+.48*normalLocal.z);
    float side=smoothstep(.27,.90,abs(normalLocal.x)-.30*abs(normalLocal.z));
    vec4 front=studyView(0.,coord.xy), profile=studyView(1.,coord.zy), rear=studyView(2.,vec2(1.-coord.x,coord.y));
    vec3 weights=vec3((1.-side)*(1.-back),side,(1.-side)*back)+.0001;
    weights*=vec3(front.a,profile.a,rear.a);
    vec3 pigment=(front.rgb*weights.x+profile.rgb*weights.y+rear.rgb*weights.z)/max(.0001,dot(weights,vec3(1.)));
    lit=pigment*(vec3(.67,.70,.76)+.20*sky+.51*sunlight*vec3(1.,.87,.74)+emberColor*(.16+.50*fireDiffuse));
  } else
  #endif
  if(metal < -1.5 && metal > -2.5){
    vec3 h=surface/headScale;
    float u=mix(.055,.64,clamp((h.z+faceSpec.x+.023)/(faceSpec.y+faceSpec.x+.023),0.,1.));
    u+=.35*clamp((h.z-faceSpec.y)/(.13-faceSpec.y),0.,1.);
    float v=clamp(.64+(h.y-faceSpec.z)*2.65-.12*(1.-smoothstep(.06,.64,u)),.025,.978);
    vec3 hide=texture2D(beastHide,vec2((faceSpec.w+u)/5.,v)).rgb;
    // Front and lateral reference plates meet behind the orbital arch.
    float halfWidth=faceSpec.w==1.? .245 : faceSpec.w==0.? .215:.194;
    float across=h.x/halfWidth;
    float frontU=clamp(.50+.46*across,.014,.986);
    float frontV=clamp(.665+2.10*(h.y-faceSpec.z)+.58*(h.z-faceSpec.y),.032,.986);
    vec3 front=texture2D(beastFront,vec2((faceSpec.w+frontU)/5.,frontV)).rgb;
    float temple=smoothstep(faceSpec.y+.015,faceSpec.y+.17,h.z)*smoothstep(.40,.92,abs(across));
    hide=mix(front,hide,temple);
    vec3 fill=vec3(.53,.57,.64)+sunlight*vec3(.69,.52,.38)+.42*emberColor*fireDiffuse;
    lit=hide*fill;
    float eye=1.-smoothstep(.045,.105,length((vec2(u,v)-vec2(.64,.64))*vec2(1.,1.35)));
    lit+=vec3(.13,.105,.073)*eye*pow(max(dot(reflect(-viewDirection,normalWorld),key),0.),32.);
  }else if(metal < -4.5){
    vec3 h=surface/headScale;
    vec2 uv=vec2(clamp(.5+h.x*2.4,.03,.97),clamp(.12+1.4*h.y+.1*h.z,.025,.25));
    lit=texture2D(beastFront,vec2((faceSpec.w+uv.x)/5.,uv.y)).rgb*(.5+.34*sky+.46*sunlight);
  }else if(metal < -3.5){
    vec2 uv=fract(vec2(surface.z*4.+surface.x*4.1,surface.y*5.));
    vec3 hide=texture2D(beastHide,vec2((1.+.10+uv.x*.26)/5.,.47+uv.y*.26)).rgb;
    lit=mix(lit,hide*(.65+.48*sunlight+.32*sky),.66);
  }else if(metal < -2.5){
    // Mirror at boundaries to keep the dye and grain continuous across splats.
    vec2 uv=1.-abs(mod(vec2((surface.x+.67*surface.z)*4.4,surface.y*3.8),2.)-1.);
    float grain=texture2D(guardHair,vec2(.12+.76*uv.x,.10+.72*uv.y)).r;
    vec2 coatUV=vec2(.54+.28*uv.x,.77+.21*uv.y);
    vec3 pelt=texture2D(beastFront,vec2((faceSpec.w+coatUV.x)/5.,coatUV.y)).rgb;
    lit=mix(lit,pelt*illumination,.32)*(.78+.44*grain);
  }else if(metal<0.){
    float t=clamp(.5+.5*unitSurface.y,0.,1.);
    float seed=fract(dot(splatCenter,vec3(31.7,29.1,51.3)));
    float u=.5+.5*unitSurface.x;
    vec4 fiber=texture2D(guardHair,vec2(mix(u,1.-u,step(.5,seed)),t));
    if(fiber.a<.24)discard;
    opacity*=fiber.a;
    #ifdef REBUILT_CREATURE
      // A guard-hair tuft tapers to separated filaments. Integrate thin
      // strands at distance so turning the head does not produce a shimmer.
      float across=unitSurface.x-.12*sin(4.*t+seed*6.)*t;
      float envelope=1.-smoothstep(.78,1.,abs(across)/max(.09,1.-.83*t));
      float lane=(across+.14*t*t)*4.6+seed;
      float width=min(.5,fwidth(lane));
      float filament=1.-smoothstep(.19-width*.28,.46+width*.28,abs(fract(lane)-.5));
      filament=mix(filament,.56,smoothstep(.19,.47,width));
      opacity*=envelope*(.24+.70*filament);
      if(opacity<.085)discard;
    #endif
    vec3 tangent=normalize(transpose(mat3(viewMatrix))*inverse(inverseAxes)[1]);
    float sheen=pow(sqrt(max(0.,1.-pow(abs(dot(tangent,normalize(key+viewDirection))),2.))),14.);
    lit=baseColor*(.50+.58*sky+.45*sunlight+.22*sheen)*(.39+1.30*fiber.r)
      +baseColor*emberColor*.23;
  }
  #endif
  if (metal > .01) {
    float small = paintField(brush*2.41 + vec3(12.7,5.1,8.3));
    // Filter fine brush relief when a fragment spans several marks.
    small = mix(small,.5,smoothstep(.55,1.8,length(fwidth(brush))));
    vec3 relief = vec3(coarse-.5, small-.5, .55-coarse*.42-small*.58);
    vec3 worldRelief = transpose(mat3(viewMatrix)) * mat3(modelViewMatrix) * relief;
    vec3 plateNormal = normalize(normalWorld + worldRelief * (.43+.36*roughness));
    vec3 reflected = reflect(-viewDirection,plateNormal);
    vec3 reflection = skyReflection(reflected,roughness);
    if (emberLight.w > 0.) {
      float fireGlint = pow(max(0.,dot(reflected,emberLight.xyz)),mix(34.,6.,roughness));
      reflection += emberColor * (.06 + .13*fireDiffuse + 1.8*fireGlint);
    }
    float reflectedKey = max(dot(reflected,key),0.);
    reflection += vec3(3.5,2.28,1.13) * pow(reflectedKey,mix(54.,12.,roughness));
    float pigmentValue = max(baseColor.r,max(baseColor.g,baseColor.b));
    vec3 tint = mix(vec3(.82,.86,.90),baseColor/max(.025,pigmentValue),.53);
    float polished = mix(.48,1.03,sqrt(pigmentValue)) * mix(.65,1.22,small);
    lit = mix(lit,baseColor*(.22+.30*sunlight) + reflection*tint*polished,metal);
  }
  #ifdef BEAST_SURFACE
  if(metal==0.){
    float fine=paintField(surface*vec3(116.,90.,123.));
    float visible=1.-smoothstep(.006,.033,length(fwidth(surface)));
    lit*=1.+(fine-.5)*.30*visible;
  }
  #endif
  #ifdef ENEMY_WOUNDS
    for(int i=0;i<6;i++){
      vec4 mark=cutCenters[i];
      if(mark.w<=0.)continue;
      vec3 offset=surface-mark.xyz;
      vec4 axis=cutAxes[i],width=cutWidths[i];
      float along=dot(offset,axis.xyz)/axis.w;
      float depth=abs(dot(offset,cross(axis.xyz,width.xyz)))/mark.w;
      if(abs(along)>1.18 || depth>=1.)continue;
      float grain=paintField(surface*67.+mark.xyz*11.);
      float taper=sqrt(max(.01,1.-along*along));
      float flank=abs(dot(offset,width.xyz)/width.w+.26*sin(8.*along)+.36*(grain-.5));
      float edge=(flank+.22*depth)/taper;
      float endMask=(1.-smoothstep(.85,1.06,abs(along)))*(1.-smoothstep(.70,1.,depth));
      float smear=(1.-smoothstep(.9,2.8,edge))*endMask;
      if(smear<=.001)continue;
      vec3 wet=wetBlood(normalWorld,viewDirection,.18,emberLight.xyz,emberLight.w);
      lit=mix(lit,.55*wet+vec3(.11,.003,.005),smear*.80);
      float opening=(1.-smoothstep(.49,1.00,edge))*endMask;
      vec3 tissue=mix(vec3(.064,.002,.004),vec3(.41,.023,.025),smoothstep(.07,.62,edge));
      lit=mix(lit,tissue*(.76+.32*sunlight+.23*grain)+wet*.19,opening);
    }
  #endif
  #ifdef FIGHTER_BLOOD
    float stain=0.;
    for(int i=0;i<8;i++){
      vec4 mark=bloodMarks[i];
      if(mark.w<=0.)continue;
      vec3 offset=surface-mark.xyz;
      #ifdef BLADE_BLOOD
        offset*=vec3(1.,.45,.58);
      #endif
      float dist=length(offset)/mark.w;
      if(dist<1.45){
        float grain=paintField(surface*83.+mark.xyz*29.);
        float irregular=dist + .55*(grain-.5);
        float core=1.-smoothstep(.65,1.,irregular);
        float fleck=smoothstep(.55,.78,grain)*(1.-smoothstep(1.,1.45,dist));
        stain=max(stain,max(core,fleck));
      }
    }
    if(stain>.001){
      vec3 coating=wetBlood(normalWorld,viewDirection,.12+.42*stain,emberLight.xyz,emberLight.w);
      lit=mix(lit,coating,.91*stain);
    }
  #endif
  #ifdef EYE_BLOOD
    // Evaluate a continuous film on the visible skin in head-local space.
    // The nose-side endpoint in bake_face.py is (.023, .1422) in
    // absolute scan coordinates. Apply the head fit and mirror for the shut eye.
    const vec2 innerCorner = vec2(.01714, .12944);
    float side = step(0., surface.x);
    float down = innerCorner.y - surface.y;
    float flow = max(0.,eyeBleedTime - side*.18);
    float reach = mix(.149,.137,side)*(1.-exp(-1.58*flow));
    float path = innerCorner.x + .016*smoothstep(0.,.055,down)
      + .003*sin(down*85.+side)*smoothstep(0.,.022,down);
    float load = smoothstep(0.,.6,flow);
    float width = mix(.0028,.0098,smoothstep(0.,.023,down))
      - .0036*smoothstep(.07,.14,down);
    width *= .83 + .17*load + .08*sin(flow*5.-down*72.+side);
    float across = (abs(surface.x)-path)/width;
    // Overflow spreads over the cheekbone and separates into a second rivulet.
    float fork = smoothstep(.020,.072,down);
    float outer = (abs(surface.x)-path-.018*fork)/mix(.0045,.0028,fork);
    float edge = abs(across) + .12*(paintField(surface*320.)-.5);
    float feather = clamp(fwidth(across),.12,.65);
    float film = (1.-smoothstep(.84-feather,1.+feather,edge))
      * (1.-smoothstep(reach-.004,reach+.001,down));
    float branchReach = max(0.,reach*.85-.007);
    float branch = (1.-smoothstep(.64,1.24,abs(outer))) * fork
      * (1.-smoothstep(branchReach-.004,branchReach,down));
    film = max(film,branch) * smoothstep(0.,.0012,down)
      * (1.-smoothstep(-.06,-.031,surface.z))*smoothstep(0.,.12,flow);
    if(film>.001){
      vec3 ridge = transpose(mat3(viewMatrix))*mat3(modelViewMatrix)*vec3(sign(surface.x),0.,0.);
      vec3 n = normalize(normalWorld + normalize(ridge)*clamp(across,-1.,1.)*.23);
      vec3 liquid = wetBlood(n,viewDirection,.30,emberLight.xyz,emberLight.w,.48);
      lit = mix(lit,liquid,film*.96);
    }
  #endif
  #ifdef BLOODIED_TISSUE
    // Keep the marbling attached to each piece as it tumbles.
    float marble = paintField(unitSurface*3.2 + splatRadii*109.);
    float coating = .30 + .58*smoothstep(.28,.70,marble-.12*unitSurface.y);
    vec3 bloodFilm = wetBlood(normalWorld,viewDirection,.38,emberLight.xyz,emberLight.w,.36);
    lit = mix(lit,bloodFilm,coating);
  #endif
  #ifdef LIQUID_BLOOD
    vec3 wetNormal = normalize(transpose(mat3(viewMatrix)) * transpose(inverseAxes) * unitSurface);
    lit = wetBlood(wetNormal,viewDirection,sqrt(max(0.,1.-rr))*.63,emberLight.xyz,emberLight.w);
  #endif
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float fogAmount = 1. - exp(-fogDensity * fogDensity * depth * depth);
    #else
      float fogAmount = smoothstep(fogNear, fogFar, depth);
    #endif
    lit = mix(lit, fogColor, fogAmount);
  #endif
  gl_FragColor = vec4(lit, opacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Thin tangential splats interrupt the reflection on large steel plates.
// Their positions and finish are generated once, in the moving part's frame.
function metalBrushwork(splats: Splat[]): Splat[] {
  const strokes: Splat[] = [];
  const point = new THREE.Vector3(),
    normal = new THREE.Vector3();
  const tangent = new THREE.Vector3(),
    bitangent = new THREE.Vector3();
  const vec = new THREE.Vector3(),
    basis = new THREE.Matrix4();
  let seed = 31847;
  const random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const plate of splats) {
    if (!plate.m || plate.m < 0.5) continue;
    const sizes = [...plate.s].sort((a, b) => b - a);
    if (sizes[0] < 0.12 || sizes[1] < 0.072) continue;
    const count = Math.min(12, Math.ceil(sizes[0] * sizes[1] * 140));
    for (let i = 0; i < count && strokes.length < 80; i++) {
      const latitude = 2 * random() - 1,
        angle = random() * Math.PI * 2;
      const ring = Math.sqrt(1 - latitude * latitude);
      point.set(ring * Math.cos(angle), latitude, ring * Math.sin(angle));
      normal
        .set(point.x / plate.s[0], point.y / plate.s[1], point.z / plate.s[2])
        .normalize();
      point.multiply(vec.fromArray(plate.s));
      tangent.set(0.75 + random(), 0.24 + random(), random() - 0.4);
      tangent.addScaledVector(normal, -tangent.dot(normal)).normalize();
      // Each thin mark has a subtly different plane to catch the light.
      normal.addScaledVector(tangent, (random() - 0.5) * 0.28).normalize();
      bitangent.crossVectors(normal, tangent).normalize();
      tangent.crossVectors(bitangent, normal);
      basis.makeBasis(tangent, bitangent, normal);
      const q = new THREE.Quaternion().setFromRotationMatrix(basis);
      if (plate.q) {
        point.applyQuaternion(plate.q);
        q.premultiply(plate.q);
      }
      point.add(vec.fromArray(plate.p));
      strokes.push({
        p: point.toArray(),
        s: [
          sizes[1] * (0.17 + 0.22 * random()),
          sizes[1] * (0.09 + 0.12 * random()),
          sizes[1] * 0.022,
        ],
        q,
        c: plate.c,
        m: plate.m,
        rough: THREE.MathUtils.clamp(
          (plate.rough ?? 0.4) + (random() - 0.55) * 0.32,
          0.1,
          0.8,
        ),
      });
    }
    if (strokes.length >= 80) break;
  }
  return strokes.length ? [...splats, ...strokes] : splats;
}

function splatGeometry(splats: Splat[]): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
      3,
    ),
  );
  const centers = new Float32Array(splats.length * 3);
  const scales = new Float32Array(centers.length);
  const colors = new Float32Array(centers.length);
  const finishes = new Float32Array(splats.length * 2);
  const rotations = new Float32Array(splats.length * 4);
  const color = new THREE.Color();
  const box = new THREE.Box3();
  const bound = new THREE.Vector3();
  splats.forEach(({ p, s, c, q, m = 0, rough = 0.82, fiber, skin }, i) => {
    centers.set(p, i * 3);
    finishes.set(
      [
        fiber
          ? -1
          : skin === "face"
            ? -2
            : skin === "undercoat"
              ? -3
              : skin === "chin"
                ? -5
                : skin === "scales"
                  ? -4
                  : THREE.MathUtils.clamp(m, 0, 1),
        THREE.MathUtils.clamp(rough, 0.06, 1),
      ],
      i * 2,
    );
    const size = Math.max(0.001, ...s) * 1.12;
    for (let axis = 0; axis < 3; axis++)
      scales[i * 3 + axis] = Math.max(0.001, s[axis]);
    color.set(c).toArray(colors, i * 3);
    if (q) q.toArray(rotations, i * 4);
    else rotations[i * 4 + 3] = 1;
    box.expandByPoint(bound.fromArray(p).addScalar(-size));
    box.expandByPoint(bound.fromArray(p).addScalar(size));
  });
  if (splats.some(s => s.hairGuide)) {
    geometry.setAttribute("hairGuide",new THREE.InstancedBufferAttribute(
      Float32Array.from(splats.flatMap(s => s.hairGuide ?? [0,-1])),2));
  }
  geometry.instanceCount = splats.length;
  geometry.setAttribute(
    "center",
    new THREE.InstancedBufferAttribute(centers, 3),
  );
  geometry.setAttribute("radii", new THREE.InstancedBufferAttribute(scales, 3));
  geometry.setAttribute(
    "rotation",
    new THREE.InstancedBufferAttribute(rotations, 4),
  );
  geometry.setAttribute(
    "finish",
    new THREE.InstancedBufferAttribute(finishes, 2),
  );
  geometry.setAttribute(
    "pigment",
    new THREE.InstancedBufferAttribute(colors, 3),
  );
  geometry.boundingBox = box;
  geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

// Merge only nearby tangent samples with matching normal direction and finish.
// Dense scan detail can then cover a couple of pixels with one Gaussian while
// thin edges, strokes, rivets and other volumetric details retain their shape.
function reduceSurface(source: Splat[], spacing: number): Splat[] {
  const result: Splat[] = [];
  const cells = new Map<string, Splat[]>();
  const normal = new THREE.Vector3(),
    sumNormal = new THREE.Vector3();
  const tangent = new THREE.Vector3(),
    bitangent = new THREE.Vector3();
  const center = new THREE.Vector3(),
    offset = new THREE.Vector3(),
    axis = new THREE.Vector3();
  const inverse = new THREE.Quaternion(),
    basis = new THREE.Matrix4();
  const sampleColor = new THREE.Color(),
    finalColor = new THREE.Color();
  for (const sample of source) {
    const [a, b, c] = sample.s;
    if (
      sample.fiber ||
      !sample.q ||
      c > Math.min(a, b) * 0.36 ||
      Math.min(a, b) > spacing * 1.7
    ) {
      result.push(sample);
      continue;
    }
    normal.set(0, 0, 1).applyQuaternion(sample.q);
    // Octahedral normal bins keep front and back faces of a blade independent.
    const norm = Math.abs(normal.x) + Math.abs(normal.y) + Math.abs(normal.z);
    let x = normal.x / norm,
      y = normal.y / norm;
    if (normal.z < 0) {
      const ox = x;
      x = (1 - Math.abs(y)) * Math.sign(x || 1);
      y = (1 - Math.abs(ox)) * Math.sign(y || 1);
    }
    const direction =
      Math.min(4, Math.floor((x + 1) * 2.5)) +
      5 * Math.min(4, Math.floor((y + 1) * 2.5));
    const finish =
      Math.round((sample.m ?? 0) * 5) +
      6 * Math.round((sample.rough ?? 0.82) * 3);
    const key =
      sample.p.map((v) => Math.floor(v / spacing)).join("/") +
      "/" +
      direction +
      "/" +
      finish +
      "/" +
      (sample.skin ?? "");
    const members = cells.get(key);
    if (members) members.push(sample);
    else cells.set(key, [sample]);
  }

  for (const members of cells.values()) {
    if (members.length === 1) {
      result.push(members[0]);
      continue;
    }
    center.set(0, 0, 0);
    sumNormal.set(0, 0, 0);
    finalColor.setRGB(0, 0, 0);
    let weight = 0,
      metal = 0,
      roughness = 0,
      thickness = 0;
    for (const s of members) {
      const area = s.s[0] * s.s[1];
      weight += area;
      center.addScaledVector(axis.fromArray(s.p), area);
      sumNormal.addScaledVector(
        normal.set(0, 0, 1).applyQuaternion(s.q!),
        area,
      );
      finalColor.add(sampleColor.set(s.c).multiplyScalar(area));
      metal += area * (s.m ?? 0);
      roughness += area * (s.rough ?? 0.82);
      thickness = Math.max(thickness, s.s[2]);
    }
    center.divideScalar(weight);
    sumNormal.normalize();
    tangent.set(1, 0, 0).applyQuaternion(members[0].q!);
    tangent.addScaledVector(sumNormal, -sumNormal.dot(tangent)).normalize();
    bitangent.crossVectors(sumNormal, tangent);
    let width = 0,
      height = 0;
    for (const s of members) {
      inverse.copy(s.q!).invert();
      offset.fromArray(s.p).sub(center);
      // Project each member's covariance support onto the new tangent axes.
      // This preserves the footprint of sparse or elongated surface patches.
      axis.copy(tangent).applyQuaternion(inverse);
      width = Math.max(
        width,
        Math.abs(offset.dot(tangent)) +
          Math.hypot(axis.x * s.s[0], axis.y * s.s[1], axis.z * s.s[2]),
      );
      axis.copy(bitangent).applyQuaternion(inverse);
      height = Math.max(
        height,
        Math.abs(offset.dot(bitangent)) +
          Math.hypot(axis.x * s.s[0], axis.y * s.s[1], axis.z * s.s[2]),
      );
    }
    result.push({
      p: center.toArray(),
      s: [width, height, thickness],
      q: new THREE.Quaternion().setFromRotationMatrix(
        basis.makeBasis(tangent, bitangent, sumNormal),
      ),
      c: finalColor.clone().multiplyScalar(1 / weight),
      m: metal / weight,
      rough: roughness / weight,
      skin: members[0].skin,
    });
  }
  return result;
}

export function cloud(
  source: Splat[],
  character = false,
  beast = false,
): THREE.Mesh {
  const splats = metalBrushwork(source);
  const geometry = splatGeometry(splats);
  const material = new THREE.ShaderMaterial({
    vertexShader: splatVertexShader,
    fragmentShader,
    defines: beast ? { BEAST_SURFACE: 1 } : {},
    fog: true,
    transparent: true,
    depthWrite: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      ...(beast ? beastTextures() : {}),
      brazierCenters: { value: brazierCenters },
    },
  });
  const mesh = new THREE.Mesh(geometry, material);
  if (!character || geometry.hasAttribute("hairGuide") || splats.length < 160) return mesh;
  const reduced = reduceSurface(splats, beast ? 0.043 : 0.071);
  if (reduced.length > splats.length * 0.87) return mesh;
  const coarse = splatGeometry(reduced);
  // The template owns both buffers. Three's native LOD clones only the mesh
  // nodes; each actor can pick its own level while sharing the underlying GPU data.
  const levels = new THREE.LOD();
  levels.addLevel(new THREE.Mesh(geometry, material), 0);
  const distant = new THREE.Mesh(coarse, material);
  distant.visible = false;
  levels.addLevel(distant, 8, 0.1);
  mesh.layers.disableAll();
  mesh.add(levels);
  geometry.addEventListener("dispose", () => coarse.dispose());
  return mesh;
}

export function bloodDroplets(samples: Splat[]) {
  const mesh = cloud(samples);
  (mesh.material as THREE.ShaderMaterial).defines = { LIQUID_BLOOD: 1 };
  return mesh;
}
