import * as T from "three";
import { year } from "./season";
import { startingHour, waveHour } from "./waves";

export { startingHour, waveHour };

function skyStop(hour: number, key: number, power: number, fill: number, bounce: number,
  horizon: number, zenith: number, diffusion: number, fog: number) {
  return { hour, direct: new T.Color(key).multiplyScalar(power), ambient: new T.Color(fill).multiplyScalar(bounce),
    horizon: new T.Color(horizon), zenith: new T.Color(zenith), diffusion, fog };
}

// Interpolate in linear space. Cool, faint sky fill preserves directional
// moonlight after sunset, with rose mist returning at dawn.
const midnight = skyStop(0, 0xadcaff,1.00, 0x839ccf,.26, 0x1b2946,0x080f20,.13,.010);
export const sunriseHour = 6.40;
const sunrise = skyStop(sunriseHour,0xffbd91,2.40, 0x9eb7d8,.75, 0xeca182,0x5878ab,.27,.0115);
const goldenHour = skyStop(17.20,0xffbd75,2.18, 0xb0bbd3,.62, 0xe9a870,0x646c94,.22,.010);
const sky = [
  midnight,
  skyStop(4.7, 0xb4c7f6,.82, 0x929fd3,.31, 0x383753,0x101b35,.22,.011),
  skyStop(5.75,0xffae99,1.15, 0xa0add4,.75, 0xdf9396,0x535a83,.44,.013),
  sunrise,
  skyStop(7.20,0xffd29c,3.20, 0x91baff,.61, 0xffce9f,0x4988cc,.11,.0055),
  skyStop(9,   0xffe6bf,2.82, 0x88baff,.59, 0xa5d9ff,0x236fcb,.07,.0035),
  skyStop(12,  0xfff3dc,2.50, 0x8cbfff,.56, 0x99d5ff,0x1969c8,.04,.0025),
  skyStop(15,  0xffe3b5,2.79, 0x86b5fa,.57, 0xb1d8f6,0x316ec3,.07,.0035),
  skyStop(16,  0xffce8a,3.08, 0x96b9ef,.59, 0xf8cfab,0x567ec0,.11,.0055),
  goldenHour,
  skyStop(17.65,0xffa967,2.77, 0x96a6d3,.47, 0xe28c62,0x484b7c,.17,.008),
  skyStop(18.35,0xff825c,1.39, 0x929ccd,.35, 0xba5960,0x34345d,.23,.009),
  skyStop(19.4,0xb4b5ea,.70, 0x909aca,.30, 0x56364c,0x141934,.29,.011),
  skyStop(21,  0xacc9ff,.93, 0x869dcd,.27, 0x233053,0x0d142a,.16,.010),
  { ...midnight, hour:24 },
];

// What two of the seasons do to it: spring is clear and a little cool, autumn low
// and amber with more haze. Summer has the light as it is.
const seasonLight = {
  direct: [[.97,1.02,1.07],[1.10,.94,.74]],
  ambient: [[1.00,1.07,1.10],[1.06,.98,.90]],
  horizon: [[.96,1.03,1.05],[1.16,.98,.78]],
  zenith: [[.96,1.04,1.05],[1.05,.98,.90]],
} as const;

const lightColors = ["direct","ambient","horizon","zenith"] as const;

// Where the sun and the moon stand, and which way the light comes that throws the
// shadows: from the sun, and from the moon once it is down.
interface Keys { direction: T.Vector3; solar: T.Vector3; lunar: T.Vector3 }
const altitudeAt = (hour: number) => Math.sin((hour-6)*Math.PI/12);
const moonKey = new T.Vector3();
function keyAt(hour: number, out: Keys) {
  const altitude = altitudeAt(hour), east = Math.cos((hour-6)*Math.PI/12);
  out.solar.set(east,.91*altitude,-.30-.18*altitude).normalize();
  out.lunar.set(-east*.84,-altitude*.69,-.71).normalize();
  out.direction.copy(out.solar).setY(Math.max(.12,out.solar.y)).normalize();
  moonKey.copy(out.lunar).setY(Math.max(.17,out.lunar.y)).normalize();
  out.direction.lerp(moonKey,1-T.MathUtils.smoothstep(altitude,-.24,-.025)).normalize();
}
// How far a shadow lies from what throws it, for each metre of height.
const slantOf = ({ x, y, z }: T.Vector3, out: T.Vector2) => out.set(-x,-z).multiplyScalar(1/Math.max(.27,y));
const probe: Keys = { direction: new T.Vector3(), solar: new T.Vector3(), lunar: new T.Vector3() };
function slantAt(hour: number, out: T.Vector2) { keyAt(hour, probe); return slantOf(probe.direction, out); }
// About the most that it may change in a second. In the middle of the day and of the
// night it changes less than this in an hour, and there the clock is free.
const fastestSlant = .40;
const freeSlant = .7;

export class DayNightCycle {
  hour = startingHour;
  vignetteOpacity = 1;
  // Three retains a struct uniform's value when cloning a material. A severed
  // limb, a fresh wound and its living actor therefore all see the same sky.
  readonly uniform = { value: {
    direction:new T.Vector3(), solar:new T.Vector3(), lunar:new T.Vector3(), direct:new T.Color(), ambient:new T.Color(),
    horizon:new T.Color(), zenith:new T.Color(), twilight:0, diffusion:0, shadowStrength:0, fairyGlowScale:1,
    // What the weather adds, all of it nothing on a clear day: how wet the land
    // is, how much rain falls, how hard it blows (below zero the air stands
    // still), and a clock for the drops.
    wet:0, rain:0, gale:0, seconds:0,
    // Around which spot the land falls away, and how far from it (see brow.ts).
    // The last number is how far the view has come up to look out over it.
    brow:new T.Vector4(0,0,0,0),
  }};
  // How the weather dims and tints the light. `stamp` tells that it has changed.
  readonly mood = { gloom:0, green:0, flash:0, haze:0, stamp:0 };
  // What that left of the sun and of the sky, for light that was baked before.
  readonly left = { direct:new T.Color(1,1,1), ambient:new T.Color(1,1,1) };
  readonly fog = new T.FogExp2(0);
  readonly shadowSlope = new T.Vector2();
  constructor() { this.setHour(startingHour); }

  setHour(hour: number) {
    this.hour = T.MathUtils.euclideanModulo(hour,24);
    const daylight = T.MathUtils.smoothstep(this.hour,sunrise.hour,7.2) *
      (1-T.MathUtils.smoothstep(this.hour,16,goldenHour.hour));
    this.vignetteOpacity = 1-.8*daylight;
    let i = 1;
    while (sky[i].hour < this.hour) i++;
    const a = sky[i-1], b = sky[i];
    const t = T.MathUtils.smoothstep(this.hour,a.hour,b.hour);
    const light = this.uniform.value;
    for (const name of lightColors)
      light[name].lerpColors(a[name],b[name],t);
    const altitude = altitudeAt(this.hour);
    light.twilight = T.MathUtils.smoothstep(altitude,-.27,-.075)*(1-T.MathUtils.smoothstep(altitude,.17,.55));
    // A low sun is red enough by itself. Any more, and blood would be lost in it.
    const spring = year.look.value.x, autumn = year.look.value.y*(1-light.twilight);
    if (spring || autumn) for (const name of lightColors) {
      const tint = (c: number) => 1 + spring*(seasonLight[name][0][c]-1) + autumn*(seasonLight[name][1][c]-1);
      light[name].r *= tint(0); light[name].g *= tint(1); light[name].b *= tint(2);
    }
    light.diffusion = T.MathUtils.lerp(a.diffusion,b.diffusion,t);
    // Mist lies over the wet land of a spring morning.
    const morning = T.MathUtils.smoothstep(this.hour,4.5,6)*(1-T.MathUtils.smoothstep(this.hour,7.5,10));
    this.fog.density = T.MathUtils.lerp(a.fog,b.fog,t)*(1+1.1*spring*morning+.55*autumn);

    // The distant air catches the horizon glow. The foreground stays clear
    // enough for the low sun and the open sky to light opposite faces.
    this.fog.color.copy(light.horizon).lerp(light.zenith,.25*light.twilight);
    this.brood();
    light.fairyGlowScale = T.MathUtils.lerp(1, .5, T.MathUtils.smoothstep(altitude, -.20, .35));
    keyAt(this.hour, light);
    slantOf(light.direction, this.shadowSlope);
    const directLuma = .21*light.direct.r+.72*light.direct.g+.07*light.direct.b;
    const fillLuma = .21*light.ambient.r+.72*light.ambient.g+.07*light.ambient.b;
    light.shadowStrength = directLuma/(directLuma+fillLuma)*(.96-.34*light.diffusion);
  }

  // Clouds take the sun first, and most of the colour. A flash gives light of its own.
  private brood() {
    const { mood: { gloom, green, flash, haze }, left, uniform: { value: light }, fog } = this;
    if (!gloom && !flash && !haze) { left.direct.set(1,1,1); left.ambient.set(1,1,1); return; }
    const before = [light.direct, light.ambient].map(color => color.clone());
    const keeps = { direct: 1-.80*gloom, ambient: 1-.10*gloom, horizon: 1-.50*gloom, zenith: 1-.42*gloom };
    for (const name of lightColors) {
      const color = light[name], gray = .21*color.r+.72*color.g+.07*color.b, dull = .60*gloom;
      const shade = (c: number, tint: number, bolt: number) => (c+(gray*(1+(tint-1)*green)-c)*dull)*keeps[name]+flash*bolt*(name === "direct" ? 1.5 : name === "ambient" ? 1.1 : .9);
      color.setRGB(shade(color.r,.90,.80),shade(color.g,1.12,.94),shade(color.b,.86,1.22));
    }
    light.diffusion += (1-light.diffusion)*.8*gloom;
    fog.density += .012*haze;
    fog.color.copy(light.horizon).lerp(light.zenith,.35);
    [left.direct, left.ambient].forEach((share, i) => {
      const was = before[i], now = [light.direct, light.ambient][i];
      share.setRGB(now.r/Math.max(.03,was.r),now.g/Math.max(.03,was.g),now.b/Math.max(.03,was.b));
    });
  }

  // A kill takes the clock on by half an hour, and more than that at night. Where the
  // sun hands over to the moon, every shadow swings right round within that time, and
  // the trees' would strobe over whatever stands or lies there. So the clock slows
  // down there, and makes up for it later.
  approachHour(target: number, dt: number) {
    const gap = T.MathUtils.euclideanModulo(target-this.hour+12,24)-12, whole = gap * -Math.expm1(-2*dt);
    if (!whole) { this.setHour(this.hour); return; }
    const steps = Math.ceil(Math.abs(whole)*300), step = whole/steps;
    let hour = this.hour, left = dt;
    for (let i = 0; i < steps && left > 0; i++) {
      slantAt(hour, this.slantHere);
      const swing = slantAt(hour+step, this.slantNext).distanceTo(this.slantHere);
      const takes = Math.max(dt/steps, (swing-freeSlant*Math.abs(step))/fastestSlant), share = Math.min(1, left/takes);
      hour += step*share;
      left -= takes*share;
    }
    this.setHour(hour);
  }
  private readonly slantHere = new T.Vector2();
  private readonly slantNext = new T.Vector2();
}

export const dayNight = new DayNightCycle();
export const daylightShader = /* glsl */`
struct Daylight {
  vec3 direction, solar, lunar, direct, ambient, horizon, zenith;
  float twilight, diffusion, shadowStrength, fairyGlowScale;
  float wet, rain, gale, seconds;
  vec4 brow;
};
uniform Daylight daylight;
float skyDiffuse(float ndl) {
  float wrap=.54*daylight.diffusion;
  return clamp((ndl+wrap)/(1.+wrap),0.,1.);
}
// By moonlight an eye sees little color, and yellow and pink fade first. Flowers
// keep more of theirs than is true, for a faint glow of their own. A lamp
// brings the rest back, so its light is added with the full one.
float nightFall(){return 1.-smoothstep(-.22,.10,daylight.solar.y);}
vec3 moonlit(vec3 tone){
  float night=nightFall();
  if(night<=0.)return tone;
  vec3 gray=dot(tone,vec3(.10,.50,.40))*vec3(.84,.97,1.06);
  return mix(tone,.80*mix(gray,tone,.62),night);
}
// Rain darkens a leaf and leaves a film on it that shines along its edges, and
// drops that flash where they hang toward the sun. Luck is the leaf's own.
vec3 rained(vec3 lit,vec3 along,vec3 eye,float sun,float open,float luck){
  float wet=daylight.wet;
  if(wet<=0.)return lit;
  float across=dot(along,normalize(eye+daylight.direction)), edge=1.-abs(dot(along,eye));
  float shine=pow(max(0.,1.-across*across),14.);
  float drop=step(.90,luck)*pow(max(0.,1.-across*across),5.)*open;
  return lit*(1.-.26*wet)+wet*open*(daylight.zenith*.085*edge*edge+daylight.direct*sun*(.13*shine+.85*drop));
}
vec3 dropHash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yxz+33.33);
  return fract((q.xxy+q.yzz)*q.zyx);
}
// The rings that falling drops leave on water, as its slope.
vec2 rainRings(vec2 p){
  vec2 sum=vec2(0.);
  for(int i=0;i<3;i++){
    vec2 q=p*(1.7+.8*float(i))+17.3*float(i), cell=floor(q);
    float t=daylight.seconds*(.85+.3*float(i))+9.*dropHash(cell).x, turn=floor(t);
    vec3 own=dropHash(cell+7.31*mod(turn,97.));
    t-=turn;
    if(own.z>daylight.rain*1.1)continue;
    vec2 from=q-cell-.32-.36*own.xy;
    float far=length(from), off=far-.03-.29*t;
    sum+=from/max(far,.01)*cos(52.*off)*exp(-420.*off*off)*(1.-t)*(1.-t);
  }
  return sum;
}
// Only the sunward horizon carries the warm band. Keep the far side cool;
// the same distribution is visible in grazing reflections off steel and mud.
vec3 horizonLight(vec3 ray) {
  float facing=dot(ray.xz,daylight.solar.xz);
  vec3 shadowSky=mix(daylight.zenith,daylight.ambient,.28);
  float opposite=1.-smoothstep(-.36,.84,facing);
  return mix(daylight.horizon,shadowSky,daylight.twilight*opposite);
}
`;

// The clear sky, with the sun and the moon in it.
export const skyShader = /* glsl */`
vec3 skyLight(vec3 ray) {
  float height=smoothstep(-.015,.70,ray.y);
  vec3 horizon=horizonLight(ray);
  vec3 color=mix(horizon,daylight.zenith,height);
  // The afterglow sits in a shallow layer above the limb.
  float belt=exp(-70.*(ray.y-.105)*(ray.y-.105));
  color+=daylight.twilight*belt*vec3(.090,.022,.049)*(1.-max(dot(ray,daylight.solar),0.));
  float sun=max(dot(ray,daylight.solar),0.), moon=max(dot(ray,daylight.lunar),0.);
  float above=smoothstep(-.008,.014,ray.y);
  color+=daylight.direct*(.12*pow(sun,14.)+.25*pow(sun,150.)
    +.88*smoothstep(.99976,.99995,sun))*above*smoothstep(-.13,.01,daylight.solar.y);
  color+=vec3(.55,.71,1.)*(.055*pow(moon,64.)+.65*smoothstep(.99977,.99994,moon))
    *above*smoothstep(-.04,.12,daylight.lunar.y);
  vec3 farAir=mix(daylight.horizon,daylight.zenith,.25*daylight.twilight);
  color=mix(color,farAir,daylight.twilight*(1.-smoothstep(-.025,.095,ray.y)));
  return color;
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
    fragmentShader:daylightShader+skyShader+`
      varying vec3 skyRay;
      void main(){
        vec3 color=skyLight(normalize(skyRay));
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`,
  }));
  dome.name="Sky"; dome.frustumCulled=false; dome.renderOrder=100;
  scene.add(dome);
  const sync=()=>{
    const light=dayNight.uniform.value;
    key.position.copy(light.direction); key.color.copy(light.direct);
    fill.color.copy(light.ambient); fill.groundColor.copy(light.ambient).multiplyScalar(.40);
  };
  sync();
  return sync;
}
