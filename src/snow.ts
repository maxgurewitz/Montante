import * as T from "three";
import { browShader } from "./brow";
import { cloudShader } from "./cloudLight";
import { daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { canvasPressShader } from "./rewardCanvas";
import { rewardLampShader } from "./rewardLamp";
import { seasonShader, snowLies, winter } from "./season";
import type { FigureShadows } from "./shadows";
import { shadowReceiver } from "./shadowReceiver";
import { bakedBytes, horizonShader, horizonSize } from "./lightingBake";
import { Painter, tilePainter } from "./paint";
import type { BloodPigment } from "./enemyWounds";
import type { PondLayout } from "./pondField";
import { SnowShed } from "./snowShed";
import { groundY, type createGround } from "./world";

// The snow remembers what trod on it in a map that moves along with the
// player. It repeats, so moving on only has to clear the strip that comes
// into it: a texel always belongs to the same place in the world.
export const mapSpan = 32, mapSize = 1024;
const half = mapSpan / 2, texel = mapSpan / mapSize, capacity = 256;
// The map moves in whole metres, and so do the sheets of snow.
// A fine one takes the marks. The others only carry the snow to the horizon.
// The finest is laid in tiles, so that those out of sight need not be drawn.
const tile = 3, finest = 6;
const sheets = [{ from: 5.8, to: 10, cell: .2 }, { from: 9, to: 32, cell: 1 }, { from: 30, to: 80, cell: 2 }, { from: 72, to: 224, cell: 8 }];
export type Mark = "boot" | "round" | "furrow" | "drop" | "pool" | "fan" | "slit" | "pile" | "cloth" | "paw";
const marks: Record<Mark, number> = { boot: 0, round: 1, furrow: 2, drop: 3, pool: 4, fan: 5, slit: 6, pile: 7, cloth: 8, paw: 9 };

// Smooth noise that repeats after one unit, with this many cells along each side.
function tiled(x: number, z: number, across: number, along: number, seed: number) {
  const { lerp, smoothstep } = T.MathUtils, u = x * across, v = z * along, i = Math.floor(u), j = Math.floor(v), s = smoothstep(u - i, 0, 1);
  const hash = (a: number, b: number) => {
    let h = Math.imul(wrap(a, across), 0x1a9757) ^ Math.imul(wrap(b, along), 0x64d987) ^ seed;
    h = Math.imul(h ^ h >>> 16, 0x21f0aaad);
    h = Math.imul(h ^ h >>> 15, 0x735a2d97);
    return ((h ^ h >>> 15) >>> 0) / 4294967296;
  };
  return lerp(lerp(hash(i, j), hash(i + 1, j), s), lerp(hash(i, j + 1), hash(i + 1, j + 1), s), smoothstep(v - j, 0, 1));
}

// The low waves that the wind leaves, and the wandering outline of the bare
// patches. They are the same in every land, so they are worked out only once.
const driftSize = 512, driftSpan = 25.6;
let drifts: Uint8Array<ArrayBuffer> | undefined;
export function driftBytes() {
  if (drifts) return drifts;
  const bytes = new Uint8Array(2 * driftSize ** 2);
  for (let j = 0; j < driftSize; j++) for (let i = 0; i < driftSize; i++) {
    const x = i / driftSize, z = j / driftSize, k = 2 * (j * driftSize + i);
    bytes[k] = 255 * (.52 * tiled(x, z, 11, 18, 3) + .33 * tiled(x, z, 28, 43, 5) + .15 * tiled(x, z, 69, 105, 7));
    bytes[k + 1] = 255 * (.62 * tiled(x, z, 23, 23, 11) + .38 * tiled(x, z, 59, 59, 13));
  }
  return drifts = bytes;
}

// The three kinds of winter. Each goes with a depth, given as a share of the
// usual one, and with the share of the flakes that fall there. How much of the
// ground is covered follows from the depth. Nothing in between ever rests.
export const snowfalls = [
  { label: "Light", depth: .5, fall: .05 },
  { label: "Steady", depth: 1, fall: .22 },
  { label: "Heavy", depth: 1.8, fall: 1 },
] as const;
const usualDepth = .09;
const levelSize = 128, levelPitch = 2, deepest = 2;
// Which of them reigns where: the depth, then the falling snow. The seed lays
// out regions some 60 to 100 metres across, a third of the land for each, with
// steady snow always between light and heavy. The tile repeats after 256
// metres. At a border the depth changes within a few steps, the air slowly.
// Given an amount, all of the land has that one.
export function snowRegions(seed: number, amount?: number) {
  const bytes = new Uint8Array(2 * levelSize ** 2), broad = new Float32Array(levelSize ** 2);
  for (let z = 0; z < levelSize; z++) for (let x = 0; x < levelSize; x++) {
    const u = x / levelSize, v = z / levelSize;
    broad[z * levelSize + x] = .93 * tiled(u, v, 4, 4, seed + 811) + .07 * tiled(u, v, 26, 26, seed + 977);
  }
  const { lerp, smoothstep } = T.MathUtils, sorted = broad.slice().sort(), at = (share: number) => sorted[Math.floor(share * (sorted.length - 1))];
  const thin = at(1 / 3), deep = at(2 / 3), [light, steady, heavy] = snowfalls;
  for (let i = 0; i < broad.length; i++) {
    const b = broad[i], kind = snowfalls[amount ?? (b < thin ? 0 : b < deep ? 1 : 2)];
    bytes[2 * i] = Math.round(255 * kind.depth / deepest);
    bytes[2 * i + 1] = 255 * (amount === undefined
      ? lerp(lerp(light.fall, steady.fall, smoothstep(b, at(.18), at(.45))), heavy.fall, smoothstep(b, at(.55), at(.82))) : kind.fall);
  }
  return bytes;
}

const wrap = (a: number, n: number) => (a % n + n) % n;
// The parts of the map, in texels, that come into it along one axis.
export function strips(from: number, to: number, span = mapSpan, size = mapSize): [start: number, length: number][] {
  const moved = to - from, length = Math.min(size, Math.round(Math.abs(moved) * size / span));
  if (!length) return [];
  if (length === size) return [[0, size]];
  const start = wrap(Math.round((moved > 0 ? from + span / 2 : to - span / 2) * size / span), size), first = Math.min(length, size - start);
  return first === length ? [[start, length]] : [[start, first], [0, length - first]];
}

// Red is how far the snow is trodden down, green what was pushed up beside it.
// Blue is the blood in it, and alpha the ichor.
export class SnowMap {
  readonly target = new T.WebGLRenderTarget(mapSize, mapSize, {
    depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping,
  });
  readonly center = new T.Vector2();
  private readonly place = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
  private readonly shape = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
  private readonly geometry = new T.InstancedBufferGeometry();
  private readonly material: T.ShaderMaterial;
  private readonly scene = new T.Scene();
  private readonly camera = new T.Camera();
  private readonly color = new T.Color();
  private stale = true;

  constructor() {
    const { geometry, place, shape } = this;
    this.target.texture.generateMipmaps = false;
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setAttribute("place", place);
    geometry.setAttribute("shape", shape);
    geometry.instanceCount = 0;
    this.material = new T.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true,
      // Tread on the same spot twice, and only the deeper mark counts.
      blending: T.CustomBlending, blendEquation: T.MaxEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor,
      vertexShader: /* glsl */`
        attribute vec4 place; // where in the map, half its width and half its length
        attribute vec4 shape; // yaw, kind, load, and the foot or the pigment
        varying vec2 at, extent;
        varying vec3 mark;
        varying float chance;
        void main() {
          chance=place.x*3.7+place.y*5.3;
          // The lip of a mark lies outside of it.
          extent=place.zw;
          at=position.xy*(extent*1.2+.075+.12*min(extent.x,extent.y));
          float c=cos(shape.x), s=sin(shape.x);
          vec2 p=place.xy+vec2(c*at.x+s*at.y,-s*at.x+c*at.y);
          at.x*=shape.w;
          mark=shape.yzw;
          gl_Position=vec4(p*2./${mapSpan}.-1.,0.,1.);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 at, extent;
        varying vec3 mark;
        varying float chance;
        void main() {
          // Metres from the edge of the mark, less than zero inside.
          float edge, press;
          if(mark.x>8.5) {
            // Four toes in an arc before a broad pad, all in one shallow dent.
            // Each is no wider than two texels, so their edges are left sharp.
            vec2 p=at/extent;
            float pad=length((p-vec2(0.,.50))/vec2(.60,.42))-1.;
            float inner=length((vec2(abs(p.x),p.y)-vec2(.34,-.72))/vec2(.25,.34))-1.;
            float outer=length((vec2(abs(p.x),p.y)-vec2(.92,-.20))/vec2(.25,.34))-1.;
            float hollow=max(1.-smoothstep(-.25,.25,pad),max(1.-smoothstep(-.4,.4,inner),1.-smoothstep(-.4,.4,outer)));
            float r=length(p/vec2(1.12,1.12));
            float dent=.16*(1.-smoothstep(.70,1.12,r));
            gl_FragColor=vec4(max(hollow,dent)*mark.y,.20*smoothstep(.95,1.20,r)*(1.-smoothstep(1.25,1.55,r))*mark.y,0.,0.);
            return;
          }
          if(mark.x>7.5) {
            // Swept flat, with what was there heaped up around it.
            vec2 q=abs(at)-extent+.06;
            edge=length(max(q,0.))+min(max(q.x,q.y),0.)-.10;
            edge+=.022*sin(at.x*9.+chance)*sin(at.y*11.-chance)+.012*sin(at.x*23.+at.y*17.);
            if(mark.y>.99) {
              float swept=1.-smoothstep(-.035,.035,edge);
              gl_FragColor=vec4(swept,.62*smoothstep(-.035,.035,edge)*(1.-smoothstep(.05,.20,edge)),0.,0.);
              return;
            }
            // Or only pressed flat by a cloth, in soft folds.
            float level=1.-smoothstep(-.07,.05,edge);
            float folds=.93+.07*sin(at.x*5.+1.6*sin(at.y*4.+chance))*sin(at.y*7.+at.x*2.);
            gl_FragColor=vec4(level*folds*mark.y,.16*smoothstep(-.05,.05,edge)*(1.-smoothstep(.05,.16,edge)),0.,0.);
            return;
          }
          if(mark.x>6.5) {
            // What was pushed along lies in front as a crescent, its horns
            // trailing past both ends of what pushed it.
            float u=at.x/extent.x, v=at.y/extent.y+.95*u*u;
            float r=u*u+v*v*(v>0. ? 1.5 : .8);
            r*=1.+.10*sin(u*5.+chance)+.06*sin(u*13.-2.*chance+v*4.);
            gl_FragColor=vec4(0.,(1.-smoothstep(.25,1.,r))*(.86+.14*sin(u*9.+v*7.+chance))*mark.y,0.,0.);
            return;
          }
          if(mark.x>5.5) {
            // Steel parts the snow and hardly pushes any of it aside.
            float off=length(vec2(at.x,max(0.,abs(at.y)-extent.y+extent.x)))/extent.x;
            gl_FragColor=vec4(exp(-1.4*off*off)*mark.y,.09*exp(-5.*(off-2.)*(off-2.))*mark.y,0.,0.);
            return;
          }
          if(mark.x<.5) {
            // A sole, waisted at the instep, with the heel dug in. Toes point to -Y.
            vec2 p=at/extent;
            float waist=.98-.27*exp(-9.*(p.y-.22)*(p.y-.22))-.10*smoothstep(.3,1.,p.y);
            float side=p.x+.13*(1.-p.y*p.y);
            float round=sqrt(max(0.,1.-pow(abs(p.y),3.4)));
            edge=(abs(side)-waist*round)*extent.x;
            edge=max(edge,(abs(p.y)-1.)*extent.y);
            press=.78+.18*smoothstep(.25,.62,abs(p.y+.12));
          } else if(mark.x<1.5) {
            // A blow throws snow out in tongues, never in a clean ring.
            float a=atan(at.y,at.x), r=length(at/extent);
            r*=1.+.08*sin(2.*a+chance)+.07*sin(3.*a-2.3*chance)+.045*sin(7.*a+1.7*chance)+.025*sin(13.*a-chance)*sin(5.*a+chance);
            edge=(r-1.)*min(extent.x,extent.y);
            press=(1.-.42*r*r);
          } else if(mark.x>2.5) {
            // Blood is warm. It sinks in where it lands and wicks outward.
            float r=length(at/extent), a=atan(at.y/extent.y,at.x/extent.x), stain;
            if(mark.x<3.5) {
              r*=1.+.12*sin(3.*a+chance)+.08*sin(5.*a-2.*chance);
              stain=.96*(1.-smoothstep(.40,1.18,r));
              press=.50*(1.-smoothstep(.25,.80,r));
            } else if(mark.x<4.5) {
              r*=1.+.10*sin(3.*a+chance)+.07*sin(5.*a-2.3*chance)+.05*sin(9.*a+chance);
              stain=1.-smoothstep(.62,1.22,r);
              press=.66*(1.-smoothstep(.40,1.,r));
            } else {
              // A fan of fine drops from the wound, in streaks along the cut.
              float t=.5+.5*at.y/extent.y, wide=extent.x*(.16+.84*clamp(t,0.,1.));
              float q=at.x/wide;
              float streak=.62+.38*sin(q*8.+chance)*sin(q*4.7-2.*chance);
              stain=.66*streak*(1.-smoothstep(.35,1.,abs(q)))*smoothstep(.0,.10,t)*(1.-smoothstep(.30,1.,t));
              press=0.;
            }
            gl_FragColor=vec4(press*mark.y,0.,mark.z>0. ? vec2(stain*mark.y,0.) : vec2(0.,stain*mark.y));
            return;
          } else {
            vec2 q=vec2(at.x,max(0.,abs(at.y)-extent.y+extent.x));
            edge=length(q)-extent.x;
            press=.87+.09*cos(at.x/extent.x*9.);
          }
          float size=min(extent.x,extent.y), soft=.018+.08*size;
          float inside=1.-smoothstep(-soft,soft,edge);
          float lip=smoothstep(-soft,soft,edge)*(1.-smoothstep(soft,.05+.12*size,edge));
          gl_FragColor=vec4(inside*press*mark.y,.4*lip*mark.y,0.,0.);
        }`,
    });
    const quads = new T.Mesh(geometry, this.material);
    quads.frustumCulled = false;
    this.scene.add(quads);
  }

  // Half the width and half the length in metres. The yaw turns its length away from Z.
  stamp(kind: Mark, x: number, z: number, yaw: number, width: number, length: number, load: number, side = 1) {
    const { center, geometry, place, shape } = this, reach = Math.hypot(width, length) * 1.32 + .11;
    if (Math.max(Math.abs(x - center.x), Math.abs(z - center.y)) > half - reach) return;
    const u = wrap(x, mapSpan), v = wrap(z, mapSpan);
    // A mark over the seam of the map is drawn on both sides of it.
    for (const du of u < reach ? [0, mapSpan] : u > mapSpan - reach ? [0, -mapSpan] : [0])
      for (const dv of v < reach ? [0, mapSpan] : v > mapSpan - reach ? [0, -mapSpan] : [0]) {
        const i = geometry.instanceCount;
        if (i === capacity) return;
        place.setXYZW(i, u + du, v + dv, width, length);
        shape.setXYZW(i, yaw, marks[kind], Math.min(1, load), side);
        geometry.instanceCount = i + 1;
      }
  }
  get pending() { return this.geometry.instanceCount; }

  clear() { this.stale = true; this.geometry.instanceCount = 0; }
  update(renderer: T.WebGLRenderer, x: number, z: number) {
    const { center, geometry, place, shape, target, color } = this, nextX = Math.round(x), nextZ = Math.round(z);
    const columns = this.stale ? [[0, mapSize]] : strips(center.x, nextX), rows = this.stale ? [] : strips(center.y, nextZ);
    if (!columns.length && !rows.length && !geometry.instanceCount) return;
    const previous = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
    renderer.getClearColor(color);
    renderer.setClearColor(0, 0);
    renderer.autoClear = false;
    target.scissorTest = true;
    for (const [start, length] of columns) this.wipe(renderer, start, 0, length, mapSize);
    for (const [start, length] of rows) this.wipe(renderer, 0, start, mapSize, length);
    target.scissorTest = false;
    if (geometry.instanceCount) {
      place.needsUpdate = shape.needsUpdate = true;
      renderer.setRenderTarget(target);
      renderer.render(this.scene, this.camera);
      geometry.instanceCount = 0;
    }
    renderer.setRenderTarget(previous);
    renderer.setClearColor(color, alpha);
    renderer.autoClear = auto;
    center.set(nextX, nextZ);
    this.stale = false;
  }
  private wipe(renderer: T.WebGLRenderer, x: number, y: number, width: number, height: number) {
    this.target.scissor.set(x, y, width, height);
    renderer.setRenderTarget(this.target);
    renderer.clear(true, false, false);
  }
  dispose() { this.target.dispose(); this.geometry.dispose(); this.material.dispose(); }
}

// A flat sheet of square cells between two half widths.
export function sheet(hole: number, size: number, step: number) {
  const n = Math.round(2 * size / step), row = n + 1, position = new Float32Array(row * row * 3), index: number[] = [];
  for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) position.set([i * step - size, 0, j * step - size], 3 * (j * row + i));
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = Math.abs((i + .5) * step - size), z = Math.abs((j + .5) * step - size), a = j * row + i;
    if (Math.max(x, z) > hole) index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

// The untrodden snow around the player, worked out once for every place and
// kept until the place is out of sight.
const bedSpan = 64, bedSize = 1024;
// How high the snow lies as it was laid down, before anything trod on it and
// before the change of season. Its height away from any edge, and how far a
// place is from the nearest bare patch: less than nothing inside the patch, and
// one where the rounded shoulder of the snow ends. The wind bares stones
// first, and thin snow has more holes.
const laid = /* glsl */`
uniform sampler2D groundCover, snowLevels, snowDrifts, iceMap;
vec2 laidSnow(vec2 p) {
  vec2 lie=textureLod(snowDrifts,p/${driftSpan}+.5/${driftSize}.,0.).rg;
  float stones=textureLod(groundCover,(p+.5)/128.,0.).g;
  float level=textureLod(snowLevels,(p/${levelPitch}.+.5)/${levelSize}.,0.).r*${deepest}.;
  float inland=(.44+.22*level-stones-.42*(lie.g-.5))/.075;
  float height=${usualDepth}*level*(.62+.76*lie.r);
  // The wind sweeps ice clear, but for some low drifts. On the wet bank the
  // snow melts from below. That leaves a margin of mud, broad here and thin or
  // none at all there.
  if(max(abs(p.x-mapCenter.x),abs(p.y-mapCenter.y))<60.) {
    float pond=(textureLod(iceMap,(p/1.5+.5)/96.,0.).r-.5)*6.;
    float ice=smoothstep(-.35,.65,pond);
    inland-=9.6*max(ice,smoothstep(-2.3,-.7,pond)*clamp(2.5*lie.r-.12,0.,1.3));
    height*=1.-.45*ice;
  }
  return vec2(height,inland);
}
// A layer of snow does not run out to nothing at its edge. It keeps its
// thickness and curls over, a little off the ground.
float curled(vec2 lie) {
  float k=1.-clamp(lie.y,0.,1.);
  return lie.x*(.34+.66*sqrt(1.-k*k));
}
`;
const bedShader = "uniform vec2 mapCenter;\n" + laid + /* glsl */`
void main() {
  // The texture repeats. Which of the places that share this texel is near?
  vec2 p=mapCenter+mod(gl_FragCoord.xy*${bedSpan / bedSize}-mapCenter+${bedSpan / 2}.,${bedSpan}.)-${bedSpan / 2}.;
  const float stride=.05;
  vec2 lie=laidSnow(p);
  vec2 slope=vec2(curled(laidSnow(p+vec2(stride,0.)))-curled(laidSnow(p-vec2(stride,0.))),
    curled(laidSnow(p+vec2(0.,stride)))-curled(laidSnow(p-vec2(0.,stride))))/(2.*stride);
  gl_FragColor=vec4(lie,slope);
}`;
// Loose crystals and crumbs: smooth noise at two sizes, twice each.
const grainSpan = 5.12;
const grainShader = /* glsl */`
float cell(vec2 p, float n, float own) { p=mod(p,n)+own; return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 uv, float n, float own) {
  vec2 p=uv*n, i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(cell(i,n,own),cell(i+vec2(1.,0.),n,own),f.x),mix(cell(i+vec2(0.,1.),n,own),cell(i+1.,n,own),f.x),f.y);
}
void main() {
  vec2 uv=gl_FragCoord.xy/512.;
  gl_FragColor=vec4(noise(uv,200.,3.),noise(uv,200.,331.),noise(uv,390.,57.),noise(uv,390.,709.));
}`;

// All of the snow's shaders ask here, so they agree on every hollow.
const relief = seasonShader + /* glsl */`
uniform sampler2D snowMap, snowBed;
uniform float snowStain;
uniform vec2 mapCenter;
` + laid + /* glsl */`
float grainHash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float drift(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(grainHash(i),grainHash(i+vec2(1.,0.)),f.x),mix(grainHash(i+vec2(0.,1.)),grainHash(i+1.),f.x),f.y);
}
bool inBed(vec2 p) { vec2 q=abs(p-mapCenter); return max(q.x,q.y)<${bedSpan / 2 - 1}.; }
// How far winter has come here. Asked once for each pixel, since it varies slowly.
float snowShare(vec2 p) { return seasonTurn.w==0. ? 1. : winterPart(seasonAge(p),vec2(.5,2.7),vec2(0.,2.4)); }
// It gathers in the drifts first and lies there longest. In between, the bare
// patches close or open, and the edge keeps its shape as it runs.
vec2 settled(vec2 lie, float full) {
  if(full<1.) {
    lie.y-=(1.-full)*(16.5-lie.x/${usualDepth});
    lie.x*=.40+.60*full;
  }
  return vec2(curled(lie),lie.y);
}
vec2 freshSnow(vec2 p, float full) {
  return settled(inBed(p) ? textureLod(snowBed,p/${bedSpan}.,0.).rg : laidSnow(p),full);
}
// The same, and how it slopes.
vec4 snowLie(vec2 p) {
  float full=snowShare(p);
  if(inBed(p)) {
    vec4 bed=textureLod(snowBed,p/${bedSpan}.,0.);
    vec2 lie=settled(bed.rg,full);
    if(full>=1.)return vec4(lie,bed.ba);
    const float stride=${bedSpan / bedSize};
    return vec4(lie,vec2(freshSnow(p+vec2(stride,0.),full).x-freshSnow(p-vec2(stride,0.),full).x,
      freshSnow(p+vec2(0.,stride),full).x-freshSnow(p-vec2(0.,stride),full).x)/(2.*stride));
  }
  vec2 lie=freshSnow(p,full);
  return vec4(lie,vec2(freshSnow(p+vec2(.2,0.),full).x-lie.x,freshSnow(p+vec2(0.,.2),full).x-lie.x)/.2);
}
// Pressed, pushed up, blood and ichor.
vec4 tracesAt(vec2 p) {
  vec2 q=abs(p-mapCenter);
  float far=max(q.x,q.y);
  return far>${half - 1}. ? vec4(0.) : textureLod(snowMap,p/${mapSpan}.,0.)*(1.-smoothstep(${half - 3}.,${half - 1}.,far))*vec4(1.,1.,vec2(snowStain));
}
vec2 troddenAt(vec2 p) { return tracesAt(p).rg; }
float trodden(float fresh, vec2 mark) {
  // What is pressed never quite reaches the soil, except after a hard blow or
  // where it was swept.
  return fresh*(1.-.86*mark.x-.14*smoothstep(.97,1.,mark.x))+(.045+1.05*fresh)*mark.y*(1.-mark.x);
}
`;

const { smoothstep } = T.MathUtils;
const between = (bytes: Uint8Array, size: number, channels: number, channel: number, x: number, z: number) => {
  const ix = Math.floor(x), iz = Math.floor(z), at = (i: number, j: number) => bytes[channels * (wrap(j, size) * size + wrap(i, size)) + channel] / 255;
  const { lerp } = T.MathUtils;
  return lerp(lerp(at(ix, iz), at(ix + 1, iz), x - ix), lerp(at(ix, iz + 1), at(ix + 1, iz + 1), x - ix), z - iz);
};
// How much a boot has to be dragged, from not at all to all the way.
export const wading = (depth: number) => smoothstep(depth, .07, .15);

export class Snow {
  readonly root = new T.Group();
  readonly map = new SnowMap();
  readonly shed = new SnowShed();
  private readonly soil = new T.Vector4();
  private readonly start = new T.Vector3();
  private readonly end = new T.Vector3();
  private readonly levelBytes: Uint8Array;
  private readonly driftData = driftBytes();
  private thrownFor = 0;
  private readonly ice = new T.DataTexture(new Uint8Array(96 * 96), 96, 96, T.RedFormat);
  private readonly iceAt = new T.Vector2(Infinity, 0);
  private readonly pools: { x: number; z: number; area: number; side: number }[] = [];
  private readonly material: T.ShaderMaterial;
  private readonly levels: T.DataTexture;
  private readonly drifts = new T.DataTexture(driftBytes(), driftSize, driftSize, T.RGFormat);
  private readonly shade: T.ShaderMaterial;
  private readonly horizon: T.DataTexture;
  private readonly bed: Painter;
  private readonly stain = { value: 1 };
  private seed = 0;
  private ponds?: PondLayout;
  private readonly bedAt = new T.Vector2(Infinity, 0);
  private readonly grain = tilePainter(512, grainShader);
  private grainy = false;
  private readonly flakes: T.Points<T.BufferGeometry, T.ShaderMaterial>;

  constructor(private readonly ground: ReturnType<typeof createGround>, shadows: FigureShadows) {
    const { map } = this;
    this.levels = new T.DataTexture(this.levelBytes = new Uint8Array(2 * levelSize ** 2), levelSize, levelSize, T.RGFormat);
    for (const texture of [this.levels, this.drifts, this.ice]) {
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.minFilter = texture.magFilter = T.LinearFilter;
      texture.needsUpdate = true;
    }
    const horizon = new T.DataTexture(bakedBytes("snow", 4 * horizonSize ** 2), horizonSize, horizonSize);
    horizon.wrapS = horizon.wrapT = T.RepeatWrapping;
    horizon.minFilter = horizon.magFilter = T.LinearFilter;
    horizon.needsUpdate = true;
    this.horizon = horizon;
    this.bed = new Painter(new T.WebGLRenderTarget(bedSize, bedSize, { type: T.HalfFloatType, depthBuffer: false, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, magFilter: T.LinearFilter, minFilter: T.LinearFilter }),
      bedShader, { mapCenter: { value: map.center }, groundCover: { value: ground.cover.texture }, snowLevels: { value: this.levels }, snowDrifts: { value: this.drifts }, iceMap: { value: this.ice } });
    this.root.name = "Snow";
    winter.laid = this.laidAt.bind(this);
    winter.iced = (x, z) => !!this.ponds?.wet(x, z);
    this.material = new T.ShaderMaterial({
      fog: true,
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), ...shadows.receiverUniforms, ...ground.lampUniforms,
        snowMap: { value: map.target.texture }, snowStain: this.stain, mapCenter: { value: map.center }, groundCover: { value: ground.cover.texture },
        snowCover: winter.cover, seasonTurn: winter.turn, snowBed: { value: this.bed.target.texture }, snowGrain: { value: this.grain.target.texture }, snowHorizon: { value: horizon }, snowLevels: { value: this.levels }, snowDrifts: { value: this.drifts }, iceMap: { value: this.ice }, liftOpening: { value: ground.hatch }, canvasClearing: { value: ground.canvasClearing }, partnerCanvas: { value: ground.partnerCanvas }, fairy: fairyLight },
      vertexShader: daylightShader + browShader + relief + canvasPressShader + /* glsl */`
        #include <fog_pars_vertex>
        varying vec3 shadowWorld;
        void main() {
          vec3 p=(modelMatrix*vec4(position,1.)).xyz;
          // A boot is as wide as two of these cells, so look at a whole cell.
          vec2 mark=.25*(troddenAt(p.xz+vec2(.03,.03))+troddenAt(p.xz+vec2(-.03,.03))+troddenAt(p.xz+vec2(.03,-.03))+troddenAt(p.xz-vec2(.03,.03)));
          #ifdef ROOF
          // The foot of the wall.
          if(position.y>=0.)
          #endif
          p.y+=trodden(freshSnow(p.xz,snowShare(p.xz)).x,mark);
          // Nothing shows through a cloth that lies here.
          #ifndef ROOF
          if(canvasLies())p.y=min(p.y,mix(p.y,(modelMatrix*vec4(0.,position.y,0.,1.)).y+.022,canvasPress(p.xz,.12,.06)));
          #endif
          // The land falls away at the edge of the hill, and the snow with it.
          #ifndef ROOF
          // Its cells are not those of the soil, so it keeps a little above it there.
          float lower=fallAway(p.xz);
          p.y-=lower-min(.06,lower);
          #endif
          shadowWorld=p;
          vec4 mvPosition=viewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: "#define FIGURE_MASK\n" + daylightShader + shadowReceiver + fairyLightShader + rewardLampShader + horizonShader + relief + /* glsl */`
        uniform sampler2D snowGrain, snowHorizon;
        #include <fog_pars_fragment>
        uniform vec4 liftOpening;
        uniform FairyLight fairy;
        void main() {
          vec2 p=shadowWorld.xz;
          if(liftOpening.w>0. && distance(p,liftOpening.xy)<liftOpening.z)discard;
          vec3 toEye=cameraPosition-shadowWorld, eye=normalize(toEye);
          float footprint=max(length(dFdx(p)),length(dFdy(p)));
          float close=1.-smoothstep(.03,.12,footprint);
          // The slopes of the sheet are coarse. Take them again from the map.
          const float reach=${texel.toFixed(5)};
          vec4 traces=tracesAt(p), lie=snowLie(p);
          vec2 mark=traces.rg, dx=vec2(reach,0.), dz=vec2(0.,reach);
          vec4 grain=texture2D(snowGrain,p/${grainSpan});
          float coarse=texture2D(snowGrain,p*${(17 / 41 / grainSpan).toFixed(4)}).r, broad=texture2D(snowGrain,p*${(7 / 41 / grainSpan).toFixed(4)}).g;
          vec4 rise=texture2D(snowHorizon,p/${driftSpan}+.5/${driftSize}.);
          float fresh=lie.x;
          // Off the edge, or trodden through to the soil.
          if(lie.y<0. || trodden(fresh,mark)<.002+(.009+.006*coarse)*smoothstep(.05,.4,mark.x))discard;
          vec2 slope=lie.zw*(1.-.8*mark.x);
          if(max(abs(p.x-mapCenter.x),abs(p.y-mapCenter.y))<${half}.)
            slope+=vec2(trodden(fresh,troddenAt(p+dx))-trodden(fresh,troddenAt(p-dx)),
              trodden(fresh,troddenAt(p+dz))-trodden(fresh,troddenAt(p-dz)))/(2.*reach);
          // Loose crystals, and the crumbs that a boot turns up.
          float crumbs=.10+min(.7,1.25*mark.y);
          slope=1.8225*slope+(grain.rg-.5+.6*(grain.ba-.5))*crumbs*close;
          vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
          vec3 sun=daylight.direction;
          // Light goes some way into snow and comes out again beyond the shadow line.
          float wrapped=clamp((dot(normal,sun)+.16)/1.16,0.,1.);
          float sunlit=projectedKeyVisibility();
          // The bake knows how high the drifts stand around each spot in the
          // usual snow. In deeper snow they stand higher in proportion.
          rise*=.2*lie.x/${usualDepth};
          float away=dot(horizonWeights(sun.xz),rise);
          sunlit*=smoothstep(-.035,.035,asin(clamp(sun.y,0.,1.))*.6366-away);
          // A trodden hollow sees less of the sky, and its wall hides a low sun.
          float hollow=mark.x*(1.-.6*mark.y);
          float low=1.-smoothstep(.10,.75,sun.y);
          float sky=(.80+.20*normal.y)*(1.-.40*hollow)*(1.-dot(rise,vec4(.5)));
          vec3 light=daylight.ambient*sky*vec3(.96,1.,1.05)
            +daylight.direct*sunlit*wrapped*(1.-hollow*(.18+.24*low))
            +fairyIrradiance(fairy.position-shadowWorld,normal)+amberIrradiance(fairy.amber-shadowWorld,normal)
            +haloIrradiance(fairy.halo,fairy.bend,p-fairy.halo.xy,0.)
            +beaconIrradiance(fairy.beacon,fairy.course,p-fairy.beacon.xy,0.);
          if(lampSource.w>0.) {
            vec4 lamp=lampAt(shadowWorld);
            light+=lampColor*lamp.w*max(0.,dot(normal,lamp.xyz))*.31831;
          }
          // Pressed snow is denser, bluer and a little darker than powder.
          vec3 powder=vec3(.385,.425,.480)*(.96+.08*broad);
          vec3 skin=mix(powder,vec3(.250,.300,.370),.85*mark.x);
          vec2 dye=traces.ba;
          float stain=max(dye.x,dye.y), wet=0.;
          if(stain>.012) {
            // Fine drops lie as separate specks. Where there is more, the snow
            // between them drinks it and turns pink, and the middle stays deep
            // red and wet.
            bool ichor=dye.y>dye.x;
            float grain=.6*drift(p*31.)+.4*drift(p*71.);
            float specks=mix(smoothstep(.20,.75,stain),smoothstep(-.03,.07,grain+stain-.93),close);
            float wash=smoothstep(.05,.80,stain+.12*(drift(p*13.)-.5));
            wet=smoothstep(.72,.97,stain+.16*(grain-.5));
            vec3 pale=ichor ? vec3(.13,.36,.35) : vec3(.44,.130,.135);
            vec3 fresh=ichor ? vec3(.012,.150,.140) : vec3(.27,.012,.018);
            vec3 deep=ichor ? vec3(.004,.070,.068) : vec3(.105,.004,.007);
            skin=mix(skin,pale,.92*wash);
            skin=mix(skin,mix(fresh,deep,wet),.95*specks);
          }
          vec3 color=light*skin;
          // A few wet glints, never a sheet of glare.
          if(wet>0.)color+=daylight.direct*sunlit*wet*.10*close*smoothstep(.62,.85,drift(p*43.))*pow(max(0.,dot(normal,normalize(sun+eye))),70.);
          // Under the curl of the edge it is dim and blue.
          float shoulder=smoothstep(-.05,.42,lie.y);
          color*=mix(vec3(.34,.42,.56),vec3(1.),shoulder);
          // Single crystals catch the sun, each from its own direction.
          vec2 crystal=floor(p*62.);
          float facet=grainHash(crystal+floor(eye.xz*34.));
          float spark=smoothstep(.9972,.9996,facet)*close*(1.-mark.x);
          color+=daylight.direct*sunlit*spark*.38;
          // The brightest snow rolls off softly instead of clipping to paper.
          color=.94*(1.-exp(-1.18*color));
          gl_FragColor=vec4(color,1.);
          #include <fog_fragment>
        }`,
    });
    // The edge shades the ground beside it. Under the snow nothing of this is drawn.
    this.shade = new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.material.uniforms,
      vertexShader: /* glsl */`
        varying vec2 p;
        void main() {
          vec4 at=modelMatrix*vec4(position,1.);
          p=at.xz;
          gl_Position=projectionMatrix*viewMatrix*at;
        }`,
      fragmentShader: daylightShader + browShader + relief + /* glsl */`
        uniform vec4 liftOpening;
        varying vec2 p;
        void main() {
          if(fallAway(p)>0.)discard;
          if(liftOpening.w>0. && distance(p,liftOpening.xy)<liftOpening.z)discard;
          float full=snowShare(p);
          vec2 here=freshSnow(p,full);
          if(here.y<-1.8 || here.y>1.5)discard;
          // Under the overhang, and close to it, hardly any sky is left.
          float dark=.74*smoothstep(-.85,.12,here.y);
          // Then towards the sun: does the snow stand above the ray?
          vec2 toward=daylight.direction.xz/max(.22,daylight.direction.y);
          float blocked=0.;
          for(int i=1;i<=3;i++) {
            float up=.018*float(i)*float(i);
            vec2 lie=freshSnow(p+toward*up,full);
            blocked=max(blocked,smoothstep(0.,.02,lie.x-up)*smoothstep(-.12,.12,lie.y));
          }
          dark=max(dark,.62*blocked*(1.-daylight.diffusion));
          gl_FragColor=vec4(vec3(.012,.016,.030),dark*(1.-troddenAt(p).x*.6)*smoothstep(0.,.010,here.x));
        }`,
    });
    const shade = new T.Mesh(new T.PlaneGeometry(2 * half, 2 * half).rotateX(-Math.PI / 2).translate(0, .007, 0), this.shade);
    shade.frustumCulled = false;
    shade.renderOrder = -3;
    this.root.add(shade);
    // They overlap a little, so that no light comes through between them.
    // First of all, so that the ground under it need not be shaded.
    const lay = (geometry: T.BufferGeometry, x = 0, z = 0) => {
      const mesh = new T.Mesh(geometry, this.material);
      mesh.position.set(x, 0, z);
      mesh.renderOrder = -10;
      this.root.add(mesh);
      return mesh;
    };
    sheets.forEach(({ from, to, cell }, i) => { lay(sheet(from, to, cell).translate(0, -.006 - .004 * i, 0)).frustumCulled = false; });
    const fine = sheet(0, tile / 2, .1);
    fine.boundingSphere = new T.Sphere(new T.Vector3(0, .15, 0), tile / Math.SQRT2 + .2);
    for (let x = tile / 2 - finest; x < finest; x += tile) for (let z = tile / 2 - finest; z < finest; z += tile) lay(fine, x, z);
    this.root.position.y = groundY;
    this.flakes = snowfall(shadows, this.levels);
    this.root.add(this.flakes);
  }

  boot(x: number, z: number, yaw: number, right: boolean, load: number) { this.map.stamp("boot", x, z, yaw, .092, .205, .72 + .28 * load, right ? 1 : -1); }
  // Rather bigger than the paw itself, as snow gives way around it.
  paw(x: number, z: number, yaw: number, load: number) { this.map.stamp("paw", x, z, yaw, .060, .070, .66 + .34 * load); }
  round(x: number, z: number, radius: number, load: number) { this.map.stamp("round", x, z, 0, radius, radius, load); }
  // From one place to the next. Each stretch overlaps the last.
  furrow(from: T.Vector3, to: T.Vector3, width: number, load: number) { this.line("furrow", from, to, width, load); }
  // Something slides, and has been for `run` metres. The snow it clears gathers
  // in front of it and spills over at the sides. The wider and the longer the
  // slide, the more there is.
  push(from: T.Vector3, to: T.Vector3, width: number, load: number, run: number) {
    this.furrow(from, to, width, load);
    this.pile(to, to.x - from.x, to.z - from.z, width, run);
  }
  pile(at: T.Vector3, dx: number, dz: number, width: number, run: number) {
    const length = Math.hypot(dx, dz);
    if (length < 1e-4 || !run) return;
    const heap = Math.min(1, Math.sqrt(2 * width * run / .6)), ahead = .06 + .20 * heap, on = (width * .7 + ahead * .45) / length;
    this.map.stamp("pile", at.x + on * dx, at.z + on * dz, Math.atan2(dx, dz), width * (1.15 + .5 * heap) + .02, ahead, .15 + .85 * heap);
  }
  split(from: T.Vector3, to: T.Vector3, width: number) { this.line(width < .035 ? "slit" : "furrow", from, to, width * (width < .035 ? 1 : 1.25), 1); }
  private line(kind: Mark, from: T.Vector3, to: T.Vector3, width: number, load: number) {
    const dx = to.x - from.x, dz = to.z - from.z;
    this.map.stamp(kind, (from.x + to.x) / 2, (from.z + to.z) / 2, Math.atan2(dx, dz), width, Math.hypot(dx, dz) / 2 + width, load);
  }

  // The snow on the roof of the keeper's lift, which was cut out of the land with
  // it. It shows what lies there, and ends in a wall as high as that is deep.
  cap(radius: number) {
    const rings = 9, around = 48, position = [0, 0, 0], index: number[] = [], stride = around;
    for (let r = 1; r <= rings + 1; r++) for (let a = 0; a < around; a++) {
      const angle = 2 * Math.PI * a / around, reach = radius * Math.min(1, r / rings);
      position.push(reach * Math.sin(angle), r > rings ? -.03 : 0, reach * Math.cos(angle));
    }
    for (let a = 0; a < around; a++) {
      const b = (a + 1) % around;
      index.push(0, 1 + a, 1 + b);
      for (let r = 0; r < rings; r++) {
        const i = 1 + r * stride;
        index.push(i + a, i + stride + a, i + b, i + b, i + stride + a, i + stride + b);
      }
    }
    const geometry = new T.BufferGeometry().setIndex(index);
    geometry.setAttribute("position", new T.Float32BufferAttribute(position, 3));
    const { vertexShader, fragmentShader, uniforms } = this.material;
    const mesh = new T.Mesh(geometry, new T.ShaderMaterial({ fog: true, vertexShader, fragmentShader, defines: { ROOF: 1 }, uniforms: { ...uniforms, liftOpening: { value: new T.Vector4() } } }));
    mesh.name = "Snow on the lift";
    return mesh;
  }

  // The kind of winter in this region, one of `snowfalls`.
  kindAt(x: number, z: number) {
    const near = (a: number) => wrap(Math.round(a / levelPitch), levelSize), depth = this.levelBytes[2 * (near(z) * levelSize + near(x))] / 255 * deepest;
    return snowfalls.find(kind => Math.abs(kind.depth - depth) < .01)!;
  }
  // The depth of the untrodden snow here in metres, none on a bare patch.
  depthAt(x: number, z: number) { return snowLies(x, z) ? this.laidAt(x, z) : 0; }
  // The same in the middle of winter, whatever the season. As in laidSnow.
  laidAt(x: number, z: number) {
    const level = between(this.levelBytes, levelSize, 2, 0, x / levelPitch, z / levelPitch) * deepest;
    const driftX = x / driftSpan * driftSize, driftZ = z / driftSpan * driftSize, high = between(this.driftData, driftSize, 2, 0, driftX, driftZ);
    const inland = (.44 + .22 * level - this.ground.cover.sample(x, z, this.soil).y - .42 * (between(this.driftData, driftSize, 2, 1, driftX, driftZ) - .5)) / .075;
    const pond = this.ponds?.depth(x, z) ?? -9, ice = smoothstep(pond, -.35, .65);
    const firm = inland - 9.6 * Math.max(ice, smoothstep(pond, -2.3, -.7) * T.MathUtils.clamp(2.5 * high - .12, 0, 1.3));
    if (firm < 0) return 0;
    const k = 1 - Math.min(1, firm);
    return (1 - .45 * ice) * usualDepth * level * (.62 + .76 * high) * (.34 + .66 * Math.sqrt(1 - k * k));
  }
  // A blade goes through the snow, or so close over it that the air it drives
  // along parts it. The line it leaves is far narrower than a boot. Calls `thrown` wherever that sends up a sheet of it.
  sweep(from: T.Vector3, to: T.Vector3, thrown: (at: T.Vector3, force: number) => void) {
    const distance = from.distanceTo(to), count = Math.min(12, Math.ceil(distance / .21)), speed = Math.min(1, distance / .2);
    const { start, end } = this;
    start.copy(from);
    for (let i = 1; i <= count; i++) {
      end.lerpVectors(from, to, i / count);
      const depth = this.depthAt(end.x, end.z), over = Math.max(0, end.y - groundY - depth);
      // On ice it only leaves a scratch where it touches.
      const scratch = depth || !this.ponds?.wet(end.x, end.z) || !snowLies(end.x, end.z) ? 0 : 1 - smoothstep(over, .05, .30);
      if (scratch > .1) this.line("slit", start, end, .018, .8 * scratch * speed);
      const force = speed * smoothstep(depth, .025, .13) * (1 - smoothstep(over, .1, 1.05));
      if (force > .04) {
        this.line("slit", start, end, .026, Math.min(1, 1.3 * force));
        this.thrownFor += distance / count;
        if (this.thrownFor > .20) {
          this.thrownFor = 0;
          thrown(end, force);
        }
      }
      start.copy(end);
    }
  }

  // A sword lies in it, down on the soil. The hilt takes more room.
  bedBlade(grip: T.Vector3, tip: T.Vector3) {
    const dx = tip.x - grip.x, dz = tip.z - grip.z, length = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
    if (length < .1) return;
    this.sweepClear(grip.x + .46 * dx, grip.z + .46 * dz, yaw, .08, 1.12 * length);
    this.sweepClear(grip.x + .13 * dx / length, grip.z + .13 * dz / length, yaw, .42, .16);
  }
  // Swept down to the soil. The length turns away from Z by the yaw.
  private sweepClear(x: number, z: number, yaw: number, width: number, length: number) { this.map.stamp("cloth", x, z, yaw, width / 2, length / 2, 1); }
  // A cloth is spread over the snow. Whoever treads there later still leaves prints.
  pressFlat(x: number, z: number, yaw: number, width: number, length: number) { this.map.stamp("cloth", x, z, yaw, width / 2, length / 2, .66); }

  // One drop, or what keeps running into a pool. Unlike on soil it stays, for
  // as long as the snow does.
  bleed(p: T.Vector3, radius: number, deposit: number, pigment: BloodPigment = "red", speed?: T.Vector3) {
    const side = pigment === "teal" ? -1 : 1;
    if (!deposit) {
      const across = speed ? Math.hypot(speed.x, speed.z) : 0, width = Math.max(.034, radius * (1.55 + .2 * across));
      this.map.stamp("drop", p.x, p.z, speed ? Math.atan2(speed.x, speed.z) : 0, width, width * (1 + .17 * across), 1, side);
      return;
    }
    let pool = this.pools.find(q => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < .3 ** 2 && q.side === side);
    if (!pool) {
      this.pools.push(pool = { x: p.x, z: p.z, area: 0, side });
      if (this.pools.length > 48) this.pools.shift();
    }
    pool.area = Math.min(.8, pool.area + deposit);
    // Snow holds back what would spread over soil.
    const reach = .78 * Math.sqrt(pool.area);
    this.map.stamp("pool", pool.x, pool.z, pool.x * 9, reach, reach * .8, 1, side);
  }
  // The spray of a cut settles in a fan behind it.
  spatter(p: T.Vector3, travel: T.Vector3, lethal: boolean, pigment: BloodPigment = "red") {
    const run = Math.hypot(travel.x, travel.z);
    if (run < .05) return;
    const length = lethal ? 1.25 : .75, x = travel.x / run, z = travel.z / run;
    this.map.stamp("fan", p.x + .85 * x * length, p.z + .85 * z * length, Math.atan2(x, z), lethal ? .78 : .42, length, 1, pigment === "teal" ? -1 : 1);
  }
  // Which of the land around the player is under ice.
  private findIce(x: number, z: number) {
    const { ponds, ice, iceAt } = this;
    if (!ponds || Math.hypot(x - iceAt.x, z - iceAt.y) < 10) return;
    iceAt.set(x, z);
    const data = ice.image.data as Uint8Array, left = Math.round(x / 1.5) - 48, near = Math.round(z / 1.5) - 48;
    for (let j = near; j < near + 96; j++) for (let i = left; i < left + 96; i++)
      data[wrap(j, 96) * 96 + wrap(i, 96)] = 255 * T.MathUtils.clamp(ponds.depth(i * 1.5, j * 1.5) / 6 + .5, 0, 1);
    ice.needsUpdate = true;
  }
  // Fresh snow over another land.
  settle(seed: number, ponds?: PondLayout, amount?: number) {
    this.seed = seed;
    this.ponds = ponds;
    this.iceAt.x = Infinity;
    this.lay(amount);
    this.clear();
  }
  // What was spilled on it fades as it does on the soil.
  fadeBlood(amount: number) { this.stain.value = 1 - amount; }
  // Another amount of snow, one of `snowfalls` everywhere or each in its regions.
  lay(amount?: number) {
    this.levelBytes.set(snowRegions(this.seed, amount));
    this.levels.needsUpdate = true;
    this.bedAt.x = Infinity;
  }
  // Only the strips that come into sight as the player walks have to be worked out.
  private layBed(renderer: T.WebGLRenderer) {
    const { bedAt, map: { center } } = this;
    if (!this.grainy) { this.grain.paint(renderer); this.grainy = true; }
    if (bedAt.equals(center)) return;
    const anew = !Number.isFinite(bedAt.x);
    const columns = anew ? [[0, bedSize]] : strips(bedAt.x, center.x, bedSpan, bedSize), rows = anew ? [] : strips(bedAt.y, center.y, bedSpan, bedSize);
    this.bed.paint(renderer, [...columns.map(([x, width]) => [x, 0, width, bedSize] as const), ...rows.map(([y, height]) => [0, y, bedSize, height] as const)]);
    bedAt.copy(center);
  }
  // From 0, it snows as the region has it, to 1, not at all.
  hush = 0;
  // Snow that has fallen since, or none at all.
  clear() {
    this.pools.length = 0;
    this.map.clear();
    // A mark that leaves no trace, so that the first step finds its shader ready.
    this.map.stamp("round", this.map.center.x, this.map.center.y, 0, .1, .1, 0);
  }

  update(renderer: T.WebGLRenderer, player: T.Vector3, time: number, height: number) {
    this.root.visible = winter.cover.value > 0;
    this.shed.update();
    if (!this.root.visible) return;
    this.findIce(player.x, player.z);
    this.map.update(renderer, player.x, player.z);
    this.layBed(renderer);
    this.root.position.x = this.map.center.x;
    this.root.position.z = this.map.center.y;
    const { uniforms } = this.flakes.material;
    uniforms.focus.value.set(player.x, player.z);
    uniforms.seconds.value = time;
    uniforms.hush.value = this.hush;
    uniforms.pixels.value = height;
  }
  dispose() {
    this.root.removeFromParent();
    this.shed.dispose();
    this.map.dispose();
    this.levels.dispose();
    this.horizon.dispose();
    this.bed.dispose();
    this.grain.dispose();
    this.drifts.dispose();
    this.ice.dispose();
    this.shade.dispose();
    this.material.dispose();
    this.flakes.material.dispose();
    for (const mesh of this.root.children) (mesh as T.Mesh).geometry.dispose();
  }
}

const mostFlakes = 4200;
function snowfall(shadows: FigureShadows, levels: T.Texture) {
  const geometry = new T.BufferGeometry(), seeds = new Float32Array(mostFlakes * 3);
  let state = 40127;
  for (let i = 0; i < seeds.length; i++) seeds[i] = (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  geometry.setAttribute("position", new T.BufferAttribute(seeds, 3));
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { ...shadows.receiverUniforms, focus: { value: new T.Vector2() }, seconds: { value: 0 }, hush: { value: 0 }, pixels: { value: 1 }, snowLevels: { value: levels }, snowCover: winter.cover, seasonTurn: winter.turn },
    vertexShader: daylightShader + cloudShader + seasonShader + /* glsl */`
      uniform vec2 focus, shadowOrigin, shadowSlope;
      uniform float seconds, pixels, shadowSpan, hush;
      uniform sampler2D figureMask, snowLevels;
      varying vec4 tint;
      const vec3 room=vec3(26.,9.,26.);
      void main() {
        // Every flake keeps to its own place in the world and falls through
        // the same box over and over, wherever the player walks.
        float phase=position.x*41.+position.z*67., own=fract(phase);
        vec3 p=position*room;
        p.y-=seconds*(.42+.34*own);
        p.xz+=vec2(.30,.16)*seconds+(.12+.22*own)*vec2(sin(seconds*(.6+own)+phase),cos(seconds*(.5+own)+1.7*phase));
        p.xz=mod(p.xz-focus+.5*room.xz,room.xz)-.5*room.xz+focus;
        p.y=mod(p.y,room.y);
        vec2 q=abs(p.xz-focus)/(.5*room.xz);
        float edge=(1.-smoothstep(.8,1.,max(q.x,q.y)))*smoothstep(0.,.25,p.y)*(1.-smoothstep(.8,1.,p.y/room.y));
        float shade=texture2D(figureMask,(p.xz+p.y*shadowSlope-shadowOrigin)/shadowSpan+.5).r;
        vec3 light=daylight.ambient*1.35+daylight.direct*.55*cloudSun(p)*(1.-.8*shade);
        // Each region has its own share of them. The last ones are faint.
        float fall=textureLod(snowLevels,(p.xz/${levelPitch}.+.5)/${levelSize}.,0.).g*(1.-hush);
        tint=vec4(min(vec3(.97),light),.85*edge*clamp((fall*${mostFlakes}.-float(gl_VertexID))/60.,0.,1.));
        if(seasonTurn.w!=0.)tint.a*=winterPart(seasonAge(p.xz),vec2(0.,.8),vec2(0.,.8));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        gl_PointSize=clamp((.034+.040*own)*(1.+.8*fall)*pixels/gl_Position.w,2.,13.);
      }`,
    fragmentShader: /* glsl */`
      varying vec4 tint;
      void main() {
        vec2 d=gl_PointCoord-.5;
        float soft=1.-smoothstep(.12,.5,length(d));
        if(tint.a*soft<.01)discard;
        gl_FragColor=vec4(tint.rgb,tint.a*soft);
      }`,
  });
  const points = new T.Points(geometry, material);
  points.name = "Snowfall";
  points.frustumCulled = false;
  points.renderOrder = 21;
  return points;
}
