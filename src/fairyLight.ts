import { MathUtils, type PerspectiveCamera, Vector3, Vector4 } from "three";

// The shared struct lets cloned splat materials keep tracking the flying companion.
// amber belongs to the second fighter's fairy, buried while playing alone.
// halo is a fallen fighter's vigil: center x and z, strength, and how far the light has gathered.
// beacon shows the way to a partner out of view: x and z, strength and size. course is where it
// points, whether it is amber, and its own time.
export const fairyLight = {value:{position:new Vector3(0,-1000,0), amber:new Vector3(0,-1000,0),
  halo:new Vector4(), bend:new Vector4(1,1,1,0), beacon:new Vector4(0,0,0,1), course:new Vector4(1,0,0,0)}};
export const haloRadius = 1.9;

type Tint = readonly [number, number, number];
// The two fairies' colors: bent into a halo or a beacon, washing over a fighter
// she heals, and in the glints that she pours, with their cores.
const tints = {
  blue: { bent: [.60, .98, 1.42], wash: [.095, .45, 1], glint: [.13, .53, 1], core: [.72, .92, 1] },
  amber: { bent: [1.28, 1.00, .62], wash: [1, .50, .12], glint: [1, .57, .15], core: [1, .92, .70] },
} satisfies Record<string, Record<string, Tint>>;
export const fairyTint = (amber: boolean) => tints[amber ? "amber" : "blue"];

// A fairy keeping watch over the fallen bends her light into a halo, the way
// ice crystals ring the moon. A partner inside it feeds the light, which runs
// round the dimmed ring clockwise, from the top of the picture, until it closes.
// Before a run for two, it marks the partner's place in the same way, and closes
// as the two say that they are ready.
export class Vigil {
  update(dt: number, down: boolean, at: { readonly x: number; readonly z: number }, revival: number, amber: boolean) {
    const { halo, bend } = fairyLight.value;
    halo.z = MathUtils.damp(halo.z, down ? 1 : 0, down ? 2.6 : 3.4, dt);
    if (halo.z < .004) halo.z = 0;
    bend.w += dt;
    // On waking, the ring is whole, and flares as it fades.
    if (!down) { if (halo.w > .95) halo.w = 1; return; }
    halo.x = at.x; halo.y = at.z; halo.w = revival;
    [bend.x, bend.y, bend.z] = fairyTint(amber).bent;
  }
  clear() { fairyLight.value.halo.set(0, 0, 0, 0); }
}

export type Beckoning = { at: Vector3; amber: boolean; down: boolean; away: boolean };
// Out of view, a partner's fairy still throws her light this far. It bows into
// a band on the ground, at the edge of the picture, that leans toward them.
export class Beacon {
  private shown = 0;
  private beat = 0;
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly p = new Vector3();
  update(dt: number, camera: PerspectiveCamera, from: Vector3, mate?: Beckoning) {
    const { beacon, course } = fairyLight.value;
    camera.updateMatrixWorld();
    const hidden = !!mate && !this.framed(camera, this.p.copy(mate.at).setY(mate.at.y + .9), .96, .94, .94);
    this.shown = MathUtils.damp(this.shown, hidden ? mate.away ? .45 : 1 : 0, hidden ? 3.2 : 4.6, dt);
    if (this.shown < .004) this.shown = 0;
    course.w += dt;
    // It swells and fades, and rolls a little way toward them as it does. The
    // beat is that of a racing heart while they are down.
    this.beat = (this.beat + dt / (mate?.down ? .8 : 1.7)) % 1;
    const swell = (.5 - .5 * Math.cos(2 * Math.PI * this.beat)) ** 1.4;
    beacon.z = this.shown * (.4 + 1.45 * swell);
    if (!hidden) return;
    this.from.copy(from).setY(0);
    this.to.copy(mate.at).setY(0);
    // The last spot on the way to them that is well inside the picture.
    let near = 0, far = 1;
    for (let i = 0; i < 14; i++) {
      const middle = (near + far) / 2;
      if (this.framed(camera, this.p.lerpVectors(this.from, this.to, middle), .80, .68, .70)) near = middle;
      else far = middle;
    }
    const x = this.to.x - this.from.x, z = this.to.z - this.from.z, distance = Math.max(.001, Math.hypot(x, z));
    const reach = Math.max(1.5, near * distance) + beacon.w * .16 * (swell - .5);
    course.x = x / distance; course.y = z / distance; course.z = mate.amber ? 1 : 0;
    beacon.x = this.from.x + course.x * reach; beacon.y = this.from.z + course.y * reach;
    // As large on a phone as on a wide screen, however far the camera has backed away.
    const depth = -this.p.set(beacon.x, 0, beacon.y).applyMatrix4(camera.matrixWorldInverse).z;
    beacon.w = MathUtils.clamp(.31 * depth * Math.tan(MathUtils.degToRad(camera.fov / 2)) / camera.zoom * Math.min(1, Math.sqrt(camera.aspect)), .5, 4);
  }
  private framed(camera: PerspectiveCamera, p: Vector3, across: number, up: number, down: number) {
    const { x, y, z } = p.project(camera);
    return z < 1 && Math.abs(x) < across && y < up && y > -down;
  }
  clear() { this.shown = this.beat = fairyLight.value.beacon.z = 0; }
}

const color = (tint: Tint) => `vec3(${tint.map(n => n.toFixed(3)).join(",")})`;
export const fairyLightShader = /* glsl */ `
struct FairyLight { vec3 position,amber; vec4 halo,bend,beacon,course; };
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
  // How far round this is, as the player sees it, and how far the light has come.
  vec2 right=normalize(vec2(viewMatrix[0][0],viewMatrix[2][0])+vec2(1e-5,0.));
  vec2 ahead=vec2(right.y,-right.x);
  float turn=fract(atan(dot(from,right),dot(from,ahead))/6.2831853+1.), done=clamp(halo.w,0.,1.);
  // It fades in from where it set out, and inside the ring both its sides melt away.
  float soft=.012/max(.3,r), melt=.02+.13*(1.-done), closed=smoothstep(.985,1.,done);
  float begun=smoothstep(0.,melt,turn)*smoothstep(0.,.02,done);
  float full=max(closed,begun*(1.-smoothstep(done-soft,done+soft,turn)));
  float filled=max(closed,begun*(1.-smoothstep(done-melt,done,turn)));
  vec3 rim=haloBand(r,${haloRadius.toFixed(2)}*wander,.10,.40)*shimmer;
  vec3 lane=haloBand(r,${haloRadius.toFixed(2)}*wander,.21,.27);
  // The end that is still running burns brightest.
  float gap=6.2831853*r*min(abs(turn-done),1.-abs(turn-done));
  vec3 head=exp(-gap*gap/.045)*haloBand(r,${haloRadius.toFixed(2)},.24,.26)*smoothstep(.0,.03,done)*(1.-closed);
  float pool=exp(-r*r/2.6), within=1.-smoothstep(1.55,1.95,r);
  // Sunlight would drown a glow that is plain to see at night.
  float sun=dot(daylight.direct,vec3(.3,.5,.2));
  // Untouched, the ring is as bright as ever. Once it fills, the rest of it dims.
  float waiting=mix(1.75,.55,smoothstep(0.,.06,done));
  vec3 light=(rim*waiting*(1.-full)+lane*full*(3.1+1.3*closed)+head*4.6)*(1.+.62*sun)
    +within*filled*(.34+.30*closed)*(1.+.8*sun)+pool*(.16+.45*done*done);
  return bend.rgb*light*halo.z*(1.-smoothstep(.35,1.7,height));
}
// One bowed band, like an arc of ice light around the sun. Its crest leans the
// way it points, and its two flanks fall back and thin out to nothing. Behind
// the crest lies the light that didn't bend as far.
vec3 beaconIrradiance(vec4 beacon, vec4 course, vec2 from, float height) {
  vec2 q=from/beacon.w;
  if(beacon.z<=0. || dot(q,q)>5.)return vec3(0.);
  float t=course.w, across=dot(q,vec2(-course.y,course.x));
  // Beating wings never hold it perfectly even.
  float along=dot(q,course.xy)+.020*sin(4.*across+.9*t)+.012*sin(9.*across-1.3*t);
  float s=sqrt(across*across+.12), lean=1.12*across/s;
  float bow=(along+1.12*(s-.3464))/sqrt(1.+lean*lean);
  float shimmer=.86+.11*sin(3.*across-.6*t)+.09*sin(8.*across+1.1*t)*sin(3.*across-.7*t);
  float taper=1.-smoothstep(.05,1.10,abs(across));
  vec3 x=bow-vec3(-.036,0.,.044);
  vec3 width=mix(vec3(.080),vec3(.250),step(0.,x))*(.34+.66*taper);
  vec3 band=exp(-x*x/(width*width))*taper;
  float behind=exp(-1.7*dot(q,q))*smoothstep(.10,-.25,bow);
  // Sunlight would drown a glow that is plain to see at night.
  float sun=dot(daylight.direct,vec3(.3,.5,.2));
  vec3 light=(band*shimmer*3.7+.42*behind)*(1.+.85*sun);
  return mix(${color(tints.blue.bent)},${color(tints.amber.bent)},course.z)*light*beacon.z*(1.-smoothstep(.35,1.7,height));
}
`;
