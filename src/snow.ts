import * as T from "three";
import { cloudShader } from "./cloudLight";
import { daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { rewardLampShader } from "./rewardLamp";
import { seasonShader, snowLies, winter } from "./season";
import type { FigureShadows } from "./shadows";
import { shadowReceiver } from "./shadowReceiver";
import type { BloodPigment } from "./enemyWounds";
import type { PondLayout } from "./pondField";
import { groundY, type createGround } from "./world";

// The snow remembers what trod on it in a map that moves along with the
// player. It repeats, so moving on only has to clear the strip that comes
// into it: a texel always belongs to the same place in the world.
export const mapSpan = 32, mapSize = 1024;
const half = mapSpan / 2, texel = mapSpan / mapSize, capacity = 256;
// The map moves in whole metres, and so do the sheets of snow.
// A fine one takes the marks. The others only carry the snow to the horizon.
const sheets = [{ from: 0, to: 10, cell: .1 }, { from: 9, to: 32, cell: 1 }, { from: 24, to: 224, cell: 8 }];
export type Mark = "boot" | "round" | "furrow" | "drop" | "pool" | "fan" | "slit";
const marks: Record<Mark, number> = { boot: 0, round: 1, furrow: 2, drop: 3, pool: 4, fan: 5, slit: 6 };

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
function driftBytes() {
  if (drifts) return drifts;
  const bytes = new Uint8Array(2 * driftSize ** 2);
  for (let j = 0; j < driftSize; j++) for (let i = 0; i < driftSize; i++) {
    const x = i / driftSize, z = j / driftSize, k = 2 * (j * driftSize + i);
    bytes[k] = 255 * (.52 * tiled(x, z, 11, 18, 3) + .33 * tiled(x, z, 28, 43, 5) + .15 * tiled(x, z, 69, 105, 7));
    bytes[k + 1] = 255 * (.62 * tiled(x, z, 23, 23, 11) + .38 * tiled(x, z, 59, 59, 13));
  }
  return drifts = bytes;
}

// Snow lies at one of three depths, given as shares of the usual one: a thin
// dusting, the common cover and deep drifts. Having only these keeps it
// possible to bake light for each of them.
export const depths = [.5, 1, 1.8] as const;
const levelSize = 128, levelPitch = 2, deepest = 2;
// Which depth lies where, in broad patches that the seed lays out. The tile
// repeats after 256 metres, and its filtering slopes one depth into the next.
export function depthMap(seed: number) {
  const bytes = new Uint8Array(levelSize ** 2);
  for (let z = 0; z < levelSize; z++) for (let x = 0; x < levelSize; x++) {
    const patch = .74 * tiled(x / levelSize, z / levelSize, 20, 20, seed + 811) + .26 * tiled(x / levelSize, z / levelSize, 52, 52, seed + 977);
    bytes[z * levelSize + x] = Math.round(255 * depths[patch < .40 ? 0 : patch < .60 ? 1 : 2] / deepest);
  }
  return bytes;
}

const wrap = (a: number, n: number) => (a % n + n) % n;
// The parts of the map, in texels, that come into it along one axis.
export function strips(from: number, to: number): [start: number, length: number][] {
  const moved = to - from, length = Math.min(mapSize, Math.round(Math.abs(moved) / texel));
  if (!length) return [];
  if (length === mapSize) return [[0, mapSize]];
  const start = wrap(Math.round((moved > 0 ? from + half : to - half) / texel), mapSize), first = Math.min(length, mapSize - start);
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
          if(mark.x>5.5) {
            // Steel parts the snow and hardly pushes any of it aside.
            float off=length(vec2(at.x,max(0.,abs(at.y)-extent.y+extent.x)))/extent.x;
            gl_FragColor=vec4(exp(-1.4*off*off)*mark.y,.22*exp(-5.*(off-2.)*(off-2.))*mark.y,0.,0.);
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
            press=.80+.20*smoothstep(.25,.62,abs(p.y+.12));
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
            press=.9+.1*cos(at.x/extent.x*9.);
          }
          float size=min(extent.x,extent.y), soft=.018+.08*size;
          float inside=1.-smoothstep(-soft,soft,edge);
          float lip=smoothstep(-soft,soft,edge)*(1.-smoothstep(soft,.05+.12*size,edge));
          gl_FragColor=vec4(inside*press*mark.y,lip*mark.y,0.,0.);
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

// How high the snow lies. All of its shaders ask, so they agree on every hollow.
const relief = seasonShader + /* glsl */`
uniform sampler2D snowMap, groundCover, snowLevels, snowDrifts, iceMap;
uniform vec2 mapCenter;
uniform float snowDepth;
float grainHash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float drift(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(grainHash(i),grainHash(i+vec2(1.,0.)),f.x),mix(grainHash(i+vec2(0.,1.)),grainHash(i+1.),f.x),f.y);
}
// Without a trace on it: its height, and how far a place is from the nearest
// bare patch. That is less than nothing inside the patch, and one where the
// rounded shoulder of the snow ends. The wind bares stones first, and thin
// snow has more holes. A layer of snow does not run out to nothing at its
// edge. It keeps its thickness and curls over, a little off the ground.
vec2 freshSnow(vec2 p) {
  vec2 lie=textureLod(snowDrifts,p/${driftSpan}+.5/${driftSize}.,0.).rg;
  float stones=textureLod(groundCover,(p+.5)/128.,0.).g;
  float level=textureLod(snowLevels,(p/${levelPitch}.+.5)/${levelSize}.,0.).r*${deepest}.;
  float inland=(.575+.085*level-stones-.42*(lie.g-.5))/.075;
  float full=1., drifted=1.;
  // The wind sweeps ice clear, but for some low drifts. On the wet bank the
  // snow melts from below. That leaves a margin of mud, broad here and thin or
  // none at all there.
  if(max(abs(p.x-mapCenter.x),abs(p.y-mapCenter.y))<60.) {
    float pond=(textureLod(iceMap,(p/1.5+.5)/96.,0.).r-.5)*6.;
    float ice=smoothstep(-.35,.65,pond);
    inland-=9.6*max(ice,smoothstep(-2.3,-.7,pond)*clamp(2.5*lie.r-.12,0.,1.3));
    drifted-=.45*ice;
  }
  if(seasonTurn.w!=0.) {
    // It gathers in the drifts first and lies there longest. In between, the
    // bare patches close or open, and the edge keeps its shape as it runs.
    full=winterPart(seasonAge(p),vec2(.5,2.7),vec2(0.,2.4));
    inland-=(1.-full)*(15.2-3.2*(level-1.));
  }
  float k=1.-clamp(inland,0.,1.);
  return vec2(snowDepth*level*(.62+.76*lie.r)*(.34+.66*sqrt(1.-k*k))*(.40+.60*full)*drifted,inland);
}
vec2 troddenAt(vec2 p) {
  vec2 q=abs(p-mapCenter);
  float inside=1.-smoothstep(${half - 3}.,${half - 1}.,max(q.x,q.y));
  return textureLod(snowMap,p/${mapSpan}.,0.).rg*inside;
}
// Blood, and ichor.
vec2 stainAt(vec2 p) {
  vec2 q=abs(p-mapCenter);
  return textureLod(snowMap,p/${mapSpan}.,0.).ba*(1.-smoothstep(${half - 3}.,${half - 1}.,max(q.x,q.y)));
}
float trodden(float fresh, vec2 mark) {
  // What is pressed never quite reaches the soil, except after a hard blow.
  return fresh*(1.-.86*mark.x)+(.012+.32*fresh)*mark.y*(1.-mark.x);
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
  private readonly flakes: T.Points<T.BufferGeometry, T.ShaderMaterial>;

  constructor(private readonly ground: ReturnType<typeof createGround>, shadows: FigureShadows, seed: number, private readonly ponds?: PondLayout) {
    const { map } = this;
    this.levels = new T.DataTexture(this.levelBytes = depthMap(seed), levelSize, levelSize, T.RedFormat);
    for (const texture of [this.levels, this.drifts, this.ice]) {
      texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.minFilter = texture.magFilter = T.LinearFilter;
      texture.needsUpdate = true;
    }
    this.root.name = "Snow";
    this.material = new T.ShaderMaterial({
      fog: true,
      uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), ...shadows.receiverUniforms, ...ground.lampUniforms,
        snowMap: { value: map.target.texture }, mapCenter: { value: map.center }, groundCover: { value: ground.cover.texture },
        snowCover: winter.cover, seasonTurn: winter.turn, snowDepth: winter.depth, snowLevels: { value: this.levels }, snowDrifts: { value: this.drifts }, iceMap: { value: this.ice }, liftOpening: { value: ground.hatch }, fairy: fairyLight },
      vertexShader: relief + /* glsl */`
        #include <fog_pars_vertex>
        varying vec3 shadowWorld;
        void main() {
          vec3 p=(modelMatrix*vec4(position,1.)).xyz;
          // A boot is as wide as two of these cells, so look at a whole cell.
          vec2 mark=.25*(troddenAt(p.xz+vec2(.03,.03))+troddenAt(p.xz+vec2(-.03,.03))+troddenAt(p.xz+vec2(.03,-.03))+troddenAt(p.xz-vec2(.03,.03)));
          p.y+=trodden(freshSnow(p.xz).x,mark);
          shadowWorld=p;
          vec4 mvPosition=viewMatrix*vec4(p,1.);
          gl_Position=projectionMatrix*mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: "#define FIGURE_MASK\n" + daylightShader + shadowReceiver + fairyLightShader + rewardLampShader + relief + /* glsl */`
        #include <fog_pars_fragment>
        uniform vec4 liftOpening;
        struct Fairy { vec3 position,amber; vec4 halo,bend; };
        uniform Fairy fairy;
        void main() {
          vec2 p=shadowWorld.xz;
          if(liftOpening.w>0. && distance(p,liftOpening.xy)<liftOpening.z)discard;
          vec3 toEye=cameraPosition-shadowWorld, eye=normalize(toEye);
          float footprint=max(length(dFdx(p)),length(dFdy(p)));
          float close=1.-smoothstep(.03,.12,footprint);
          // The slopes of the sheet are coarse. Take them again from the map.
          const float reach=${texel.toFixed(5)};
          vec2 mark=troddenAt(p), dx=vec2(reach,0.), dz=vec2(0.,reach);
          vec2 lie=freshSnow(p);
          float fresh=lie.x;
          // Off the edge, or trodden through to the soil.
          if(lie.y<0. || trodden(fresh,mark)<.002+(.009+.006*drift(p*17.))*smoothstep(.05,.4,mark.x))discard;
          vec2 slope=vec2(trodden(fresh,troddenAt(p+dx))-trodden(fresh,troddenAt(p-dx)),
            trodden(fresh,troddenAt(p+dz))-trodden(fresh,troddenAt(p-dz)))/(2.*reach);
          const float stride=.05;
          slope+=vec2(freshSnow(p+vec2(stride,0.)).x-freshSnow(p-vec2(stride,0.)).x,
            freshSnow(p+vec2(0.,stride)).x-freshSnow(p-vec2(0.,stride)).x)/(2.*stride)*(1.-.8*mark.x);
          slope*=1.35;
          // Loose crystals, and the crumbs that a boot turns up.
          float crumbs=.10+.5*mark.y;
          vec2 grit=vec2(drift(p*41.)-.5,drift(p*41.+57.)-.5)+.6*vec2(drift(p*97.)-.5,drift(p*97.+31.)-.5);
          slope*=1.35;
          slope+=grit*crumbs*close;
          vec3 normal=normalize(vec3(-slope.x,1.,-slope.y));
          vec3 sun=daylight.direction;
          // Light goes some way into snow and comes out again beyond the shadow line.
          float wrapped=clamp((dot(normal,sun)+.16)/1.16,0.,1.);
          float sunlit=projectedKeyVisibility();
          // A trodden hollow sees less of the sky, and its wall hides a low sun.
          float hollow=mark.x*(1.-.35*mark.y);
          float low=1.-smoothstep(.10,.75,sun.y);
          float sky=(.80+.20*normal.y)*(1.-.40*hollow);
          vec3 light=daylight.ambient*sky*vec3(.96,1.,1.05)
            +daylight.direct*sunlit*wrapped*(1.-hollow*(.18+.24*low))
            +fairyIrradiance(fairy.position-shadowWorld,normal)+amberIrradiance(fairy.amber-shadowWorld,normal)
            +haloIrradiance(fairy.halo,fairy.bend,p-fairy.halo.xy,0.);
          if(lampSource.w>0.) {
            vec4 lamp=lampAt(shadowWorld);
            light+=lampColor*lamp.w*max(0.,dot(normal,lamp.xyz))*.31831;
          }
          // Pressed snow is denser, bluer and a little darker than powder.
          vec3 powder=vec3(.385,.425,.480)*(.96+.08*drift(p*7.));
          vec3 skin=mix(powder,vec3(.250,.300,.370),.85*mark.x);
          vec2 dye=stainAt(p);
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
      fragmentShader: daylightShader + relief + /* glsl */`
        uniform vec4 liftOpening;
        varying vec2 p;
        void main() {
          if(liftOpening.w>0. && distance(p,liftOpening.xy)<liftOpening.z)discard;
          vec2 here=freshSnow(p);
          if(here.y<-1.8)discard;
          // Under the overhang, and close to it, hardly any sky is left.
          float dark=.74*smoothstep(-.85,.12,here.y);
          // Then towards the sun: does the snow stand above the ray?
          vec2 toward=daylight.direction.xz/max(.22,daylight.direction.y);
          float blocked=0.;
          for(int i=1;i<=3;i++) {
            float up=.018*float(i)*float(i);
            vec2 lie=freshSnow(p+toward*up);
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
    for (const { from, to, cell } of sheets) {
      const mesh = new T.Mesh(sheet(from, to, cell).translate(0, from ? -.006 : 0, 0), this.material);
      mesh.frustumCulled = false;
      // First of all, so that the ground under it need not be shaded.
      mesh.renderOrder = -10;
      this.root.add(mesh);
    }
    this.root.position.y = groundY;
    this.flakes = snowfall(shadows);
    this.root.add(this.flakes);
  }

  boot(x: number, z: number, yaw: number, right: boolean, load: number) { this.map.stamp("boot", x, z, yaw, .092, .205, .72 + .28 * load, right ? 1 : -1); }
  round(x: number, z: number, radius: number, load: number) { this.map.stamp("round", x, z, 0, radius, radius, load); }
  // From one place to the next. Each stretch overlaps the last.
  furrow(from: T.Vector3, to: T.Vector3, width: number, load: number) { this.line("furrow", from, to, width, load); }
  private line(kind: Mark, from: T.Vector3, to: T.Vector3, width: number, load: number) {
    const dx = to.x - from.x, dz = to.z - from.z;
    this.map.stamp(kind, (from.x + to.x) / 2, (from.z + to.z) / 2, Math.atan2(dx, dz), width, Math.hypot(dx, dz) / 2 + width, load);
  }

  // The depth of the untrodden snow here in metres, none on a bare patch. The
  // same as in freshSnow.
  depthAt(x: number, z: number) {
    if (!snowLies(x, z)) return 0;
    const level = between(this.levelBytes, levelSize, 1, 0, x / levelPitch, z / levelPitch) * deepest;
    const driftX = x / driftSpan * driftSize, driftZ = z / driftSpan * driftSize, high = between(this.driftData, driftSize, 2, 0, driftX, driftZ);
    const inland = (.575 + .085 * level - this.ground.cover.sample(x, z, this.soil).y - .42 * (between(this.driftData, driftSize, 2, 1, driftX, driftZ) - .5)) / .075;
    const pond = this.ponds?.depth(x, z) ?? -9, ice = smoothstep(pond, -.35, .65);
    const firm = inland - 9.6 * Math.max(ice, smoothstep(pond, -2.3, -.7) * T.MathUtils.clamp(2.5 * high - .12, 0, 1.3));
    if (firm < 0) return 0;
    const k = 1 - Math.min(1, firm);
    return (1 - .45 * ice) * winter.depth.value * level * (.62 + .76 * high) * (.34 + .66 * Math.sqrt(1 - k * k));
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
  // Snow that has fallen since, or none at all.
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
  clear() { this.pools.length = 0; this.map.clear(); }

  update(renderer: T.WebGLRenderer, player: T.Vector3, time: number, height: number) {
    this.root.visible = winter.cover.value > 0;
    this.findIce(player.x, player.z);
    this.map.update(renderer, player.x, player.z);
    this.root.position.x = this.map.center.x;
    this.root.position.z = this.map.center.y;
    const { uniforms } = this.flakes.material;
    uniforms.focus.value.set(player.x, player.z);
    uniforms.seconds.value = time;
    uniforms.pixels.value = height;
  }
  dispose() {
    this.root.removeFromParent();
    this.map.dispose();
    this.levels.dispose();
    this.drifts.dispose();
    this.ice.dispose();
    this.shade.dispose();
    this.material.dispose();
    this.flakes.material.dispose();
    for (const mesh of this.root.children) (mesh as T.Mesh).geometry.dispose();
  }
}

const mostFlakes = 1400;
function snowfall(shadows: FigureShadows) {
  const geometry = new T.BufferGeometry(), seeds = new Float32Array(mostFlakes * 3);
  let state = 40127;
  for (let i = 0; i < seeds.length; i++) seeds[i] = (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  geometry.setAttribute("position", new T.BufferAttribute(seeds, 3));
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { ...shadows.receiverUniforms, focus: { value: new T.Vector2() }, seconds: { value: 0 }, pixels: { value: 1 }, fall: winter.fall, snowCover: winter.cover, seasonTurn: winter.turn },
    vertexShader: daylightShader + cloudShader + seasonShader + /* glsl */`
      uniform vec2 focus, shadowOrigin, shadowSlope;
      uniform float seconds, pixels, fall, shadowSpan;
      uniform sampler2D figureMask;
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
        vec3 light=daylight.ambient*.80+daylight.direct*.30*cloudSun(p)*(1.-.8*shade);
        tint=vec4(min(vec3(.97),light),.85*edge*clamp(fall*${mostFlakes}.-float(gl_VertexID),0.,1.));
        if(seasonTurn.w!=0.)tint.a*=winterPart(seasonAge(p.xz),vec2(0.,.8),vec2(0.,.8));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
        gl_PointSize=clamp((.034+.040*own)*pixels/gl_Position.w,2.,10.);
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
