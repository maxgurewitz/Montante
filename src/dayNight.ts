import * as T from "three";

export const startingHour = 7.5;
// Keep hours unwrapped across midnight. Each entry opens a wave, with the
// fifth encounter spanning the warm sunset stops and the tenth spanning dawn.
const waveHours = [startingHour, 9, 12, 15, 17.65, 18.35, 20.5, 23, 26, 29.25, startingHour+24];
export function waveHour(wave: number, progress = 0) {
  const cycle = waveHours.length-1, index = (wave-1)%cycle;
  return 24*Math.floor((wave-1)/cycle) + T.MathUtils.lerp(waveHours[index],waveHours[index+1],T.MathUtils.clamp(progress,0,1));
}

function skyStop(hour: number, key: number, power: number, fill: number, bounce: number,
  horizon: number, zenith: number, diffusion: number, fog: number) {
  return { hour, direct: new T.Color(key).multiplyScalar(power), ambient: new T.Color(fill).multiplyScalar(bounce),
    horizon: new T.Color(horizon), zenith: new T.Color(zenith), diffusion, fog };
}

// Light colors interpolate in linear space. The two horizons have distinct
// palettes so dawn lingers in rose mist and sunset cools through copper and plum.
const midnight = skyStop(0, 0xa9c9ff,1.10, 0xacbfeb,.82, 0x485572,0x1c2640,.48,.019);
const sky = [
  midnight,
  skyStop(4.7, 0xabbff0,.81, 0xb9badb,.71, 0x5e5c78,0x2a314f,.72,.023),
  skyStop(5.8, 0xffb8a1,.69, 0xd1b3ce,.61, 0xd493a1,0x555779,.85,.021),
  skyStop(6.8, 0xffc09b,1.78, 0xdfc4cf,.69, 0xdba7ad,0x727a91,.51,.0165),
  skyStop(9,   0xffe1bc,1.52, 0xd4dfed,.73, 0xb3a69c,0x657c96,.24,.015),
  skyStop(12,  0xffefcf,1.49, 0xd8e4ef,.76, 0xa6abb1,0x526d89,.11,.013),
  skyStop(16,  0xffcf98,1.56, 0xd6cfce,.67, 0xac9185,0x626d82,.27,.015),
  skyStop(17.65,0xff9c63,1.82, 0xc7a8a5,.69, 0xcd825e,0x665771,.51,.016),
  skyStop(18.35,0xff8264,.86, 0xc59bad,.59, 0xb46963,0x514865,.78,.019),
  skyStop(19.4,0xb0acdf,.70, 0xb6b6d9,.69, 0x6e5e77,0x313751,.84,.022),
  skyStop(21,  0xacc9ff,.98, 0xaabee7,.76, 0x4e5977,0x222c44,.56,.019),
  { ...midnight, hour:24 },
];

const lightColors = ["direct","ambient","horizon","zenith"] as const;

export class DayNightCycle {
  hour = startingHour;
  // Three retains a struct uniform's value when cloning a material. A severed
  // limb, a fresh wound and its living actor therefore all see the same sky.
  readonly uniform = { value: {
    direction:new T.Vector3(), solar:new T.Vector3(), lunar:new T.Vector3(), direct:new T.Color(), ambient:new T.Color(),
    horizon:new T.Color(), zenith:new T.Color(), diffusion:0, shadowStrength:0, fairyGlowScale:1, surfaceBake:1,
  }};
  readonly fog = new T.FogExp2(0);
  readonly shadowSlope = new T.Vector2();
  private readonly moonKey = new T.Vector3();
  constructor() { this.setHour(startingHour); }

  setHour(hour: number) {
    this.hour = T.MathUtils.euclideanModulo(hour,24);
    let i = 1;
    while (sky[i].hour < this.hour) i++;
    const a = sky[i-1], b = sky[i];
    const t = T.MathUtils.smoothstep(this.hour,a.hour,b.hour);
    const light = this.uniform.value;
    for (const name of lightColors)
      light[name].lerpColors(a[name],b[name],t);
    light.diffusion = T.MathUtils.lerp(a.diffusion,b.diffusion,t);
    this.fog.density = T.MathUtils.lerp(a.fog,b.fog,t);
    this.fog.color.copy(light.horizon);

    const orbit = (this.hour-6)*Math.PI/12, altitude = Math.sin(orbit), east = Math.cos(orbit);
    light.fairyGlowScale = T.MathUtils.lerp(1, .5, T.MathUtils.smoothstep(altitude, -.20, .35));
    light.solar.set(east,.91*altitude,-.30-.18*altitude).normalize();
    light.lunar.set(-east*.84,-altitude*.69,-.71).normalize();
    light.direction.copy(light.solar).setY(Math.max(.12,light.solar.y)).normalize();
    this.moonKey.copy(light.lunar).setY(Math.max(.17,light.lunar.y)).normalize();
    light.direction.lerp(this.moonKey,1-T.MathUtils.smoothstep(altitude,-.24,-.025)).normalize();
    this.shadowSlope.set(-light.direction.x,-light.direction.z).multiplyScalar(1/Math.max(.27,light.direction.y));
    const directLuma = .21*light.direct.r+.72*light.direct.g+.07*light.direct.b;
    const fillLuma = .21*light.ambient.r+.72*light.ambient.g+.07*light.ambient.b;
    light.shadowStrength = directLuma/(directLuma+fillLuma)*(.96-.34*light.diffusion);
  }

  approachHour(target: number, dt: number) {
    const gap = T.MathUtils.euclideanModulo(target-this.hour+12,24)-12;
    this.setHour(this.hour + gap * -Math.expm1(-2*dt));
  }
}

export const dayNight = new DayNightCycle();
export const daylightShader = /* glsl */`
struct Daylight {
  vec3 direction, solar, lunar, direct, ambient, horizon, zenith;
  float diffusion, shadowStrength, fairyGlowScale, surfaceBake;
};
uniform Daylight daylight;
float skyDiffuse(float ndl) {
  float wrap=.54*daylight.diffusion;
  return clamp((ndl+wrap)/(1.+wrap),0.,1.);
}
`;

// Ordinary Three materials (the lift, the canvas and small props) share the
// same world-space direction as the splats. Their local lamps stay independent.
export function addWorldLighting(scene: T.Scene) {
  const key = new T.DirectionalLight(0xffffff,2.3);
  const fill = new T.HemisphereLight(0xffffff,0xffffff,1.55);
  scene.add(key,fill);
  scene.fog=dayNight.fog;
  const dome=new T.Mesh(new T.SphereGeometry(1,24,12),new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, uniforms:{daylight:dayNight.uniform},
    vertexShader:`varying vec3 skyRay;
      void main(){skyRay=position; vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=clip.xyww;}`,
    fragmentShader:daylightShader+`
      varying vec3 skyRay;
      void main(){
        vec3 ray=normalize(skyRay);
        float height=smoothstep(-.015,.70,ray.y);
        vec3 color=mix(daylight.horizon,daylight.zenith,height);
        float sun=max(dot(ray,daylight.solar),0.), moon=max(dot(ray,daylight.lunar),0.);
        float above=smoothstep(-.008,.014,ray.y);
        color+=daylight.direct*(.12*pow(sun,14.)+.25*pow(sun,150.)
          +.88*smoothstep(.99976,.99995,sun))*above*smoothstep(-.13,.01,daylight.solar.y);
        color+=vec3(.55,.71,1.)*(.055*pow(moon,64.)+.65*smoothstep(.99977,.99994,moon))
          *above*smoothstep(-.04,.12,daylight.lunar.y);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  }));
  dome.frustumCulled=false; dome.renderOrder=100;
  scene.add(dome);
  const sync=()=>{
    const light=dayNight.uniform.value;
    key.position.copy(light.direction); key.color.copy(light.direct);
    fill.color.copy(light.ambient); fill.groundColor.copy(light.ambient).multiplyScalar(.40);
  };
  sync();
  return sync;
}
