import * as T from "three";
import { baked } from "./baked";
import { quakeSpeed } from "./rules/grizzly";
import { type Crack, patternRadius, patternSize, patternSpan, rupture } from "./rupturePattern";
import { ruptureShader } from "./groundSurface";
import { groundY } from "./world";

// The ground where the Hungry Bear's hands come down. While it rears up, the
// earth trembles: pebbles hop, the grass sways away from the spot in slow waves,
// and thin cracks creep out as far as the shock will run. When the hands land it
// breaks for good, as fast as the shock goes. In time it settles again.
const cells = 150, standsFor = 9, settlesIn = 7, closesIn = 1.6, reachBy = .7, waveEvery = .52, waveSpeed = 13;

export interface GivingWay { readonly at: T.Vector3; readonly radius: number; readonly share: number }
// What the rest of the world does about it. `dx` and `dz` lead away from the middle.
export interface Tremor {
  pebble(x: number, z: number, force: number): void;
  clod(x: number, z: number, dx: number, dz: number, force: number): void;
  dust(x: number, z: number, dx: number, dz: number, force: number): void;
  sway(x: number, z: number, dx: number, dz: number, weight: number): void;
  // A crack opens from here to there, this far to either side.
  part(from: Crack, to: Crack, width: number): void;
  rumble(strength: number): void;
}
interface Stretch { from: Crack; to: Crack; near: number; hair: boolean; split: boolean }

export class BrokenGround {
  readonly mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  private readonly cracks: readonly (readonly Crack[])[];
  private readonly state = new T.Vector4();
  private readonly place = new T.Vector4(0, 0, 1, 0);
  private readonly spot = new T.Vector3(Infinity, 0, 0);
  private stretches: Stretch[] = [];
  private struck = false;
  // Since the shaking ended.
  private rested = 0;
  private due = 0;
  private sinceWave = Infinity;
  private waves: number[] = [];
  private flung = 0;

  constructor(terrain: T.MeshBasicMaterial, private readonly wet: (x: number, z: number) => boolean) {
    const { map: { array: map }, cracks } = baked("rupture", () => { const { map, cracks } = rupture(); return { map: new T.BufferAttribute(map, 4), cracks }; }), half = new Uint16Array(map.length);
    for (let i = 0; i < map.length; i++) half[i] = T.DataUtils.toHalfFloat(map[i]);
    this.cracks = cracks;
    const texture = new T.DataTexture(half, patternSize, patternSize, T.RGBAFormat, T.HalfFloatType);
    texture.magFilter = texture.minFilter = T.LinearFilter;
    texture.needsUpdate = true;
    // Finer towards the middle, where the turf is thrown up.
    const geometry = new T.PlaneGeometry(2, 2, cells, cells).rotateX(-Math.PI / 2), { position } = geometry.attributes, bend = (u: number) => patternSpan / 2 * Math.sign(u) * (.45 * Math.abs(u) + .55 * u * u);
    for (let i = 0; i < position.count; i++) position.setXYZ(i, bend(position.getX(i)), 0, bend(position.getZ(i)));
    geometry.setAttribute("dry", new T.BufferAttribute(new Float32Array(position.count).fill(1), 1));
    const material = terrain.clone();
    material.transparent = true;
    material.depthWrite = false;
    material.customProgramCacheKey = () => terrain.customProgramCacheKey() + "|rupture";
    material.onBeforeCompile = (shader, renderer) => {
      terrain.onBeforeCompile(shader, renderer);
      Object.assign(shader.uniforms, { ruptureMap: { value: texture }, ruptureState: { value: this.state }, rupturePlace: { value: this.place } });
      shader.fragmentShader = "#define RUPTURE\nvarying float dryGround;\n" + shader.fragmentShader.replace("void main() {", "void main() { if(dryGround<.5)discard;");
      shader.vertexShader = "attribute float dry;varying float dryGround;\n" + ruptureShader + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
        dryGround=dry;
        transformed.y+=ruptureAt(ruptureLocal((modelMatrix*vec4(position,1.)).xz)).x;`);
    };
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.name = "Broken ground";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -2;
    this.mesh.visible = false;
  }

  // `giving` is there until the hands land. After that the ground settles.
  show(giving: GivingWay | undefined, dt: number, tremor: Tremor) {
    const { state } = this;
    if (giving) {
      if (!this.mesh.visible || this.rested || giving.at.distanceToSquared(this.spot) > .01) this.begin(giving.at);
      state.x = 1.2 + (patternRadius + .8) * T.MathUtils.smootherstep(giving.share, 0, reachBy);
      this.tremble(giving.share, dt, tremor);
    } else if (this.mesh.visible) {
      this.rested += dt;
      if (this.struck) this.shatter(dt, tremor);
      const age = this.rested - (this.struck ? standsFor : 0), whole = T.MathUtils.smootherstep(age, 0, this.struck ? settlesIn : closesIn);
      state.z = 1 - whole;
      state.w = 1 - whole;
      if (whole === 1) this.reset();
    }
  }
  burst() {
    if (!this.mesh.visible) return;
    this.struck = true;
    this.state.x = patternRadius + 2;
    this.state.y = 2.4;
  }
  reset() {
    this.mesh.visible = this.struck = false;
    this.rested = this.due = this.flung = 0;
    this.sinceWave = Infinity;
    this.waves.length = this.stretches.length = 0;
    this.state.set(0, 0, 1, 1);
    this.spot.x = Infinity;
  }

  private begin(at: T.Vector3) {
    this.reset();
    this.spot.copy(at);
    // It never breaks the same way twice.
    const turn = 2.4 * at.x + 1.7 * at.z, c = Math.cos(turn), s = Math.sin(turn), { position, dry } = this.mesh.geometry.attributes;
    this.place.set(at.x, at.z, c, s);
    this.mesh.position.set(at.x, groundY + .003, at.z);
    for (let i = 0; i < position.count; i++) dry.setX(i, Number(!this.wet(at.x + position.getX(i), at.z + position.getZ(i))));
    dry.needsUpdate = true;
    const world = ({ x, z, w }: Crack) => ({ x: at.x + c * x - s * z, z: at.z + s * x + c * z, w });
    this.stretches = this.cracks.flatMap(line => line.slice(1).map((to, i) => ({ from: world(line[i]), to: world(to), near: Math.hypot(line[i].x, line[i].z), hair: false, split: false })));
    this.mesh.visible = true;
  }
  private tremble(share: number, dt: number, tremor: Tremor) {
    const { spot: at, state, stretches } = this, force = .35 + .65 * share, { random, PI, sin, cos, sqrt } = Math;
    tremor.rumble(force);
    // Loose stones hop, more of them and higher as it goes on.
    for (this.due += dt * (16 + 46 * share); this.due >= 1; this.due--) {
      const angle = 2 * PI * random(), r = patternRadius * sqrt(.04 + .96 * random());
      tremor.pebble(at.x + r * sin(angle), at.z + r * cos(angle), force);
    }
    for (const stretch of stretches) {
      if (stretch.near > state.x - 1.2) continue;
      const { from, to } = stretch, dx = from.x - at.x, dz = from.z - at.z, away = Math.max(.1, stretch.near);
      if (!stretch.hair) { stretch.hair = true; tremor.part(from, to, .045 + .16 * from.w); }
      // Dust is shaken out of every crack, and most of all where they end.
      if (random() < dt * (.3 + share) * (stretch.near > patternRadius - .8 ? 1.5 : .25 + 2.4 * from.w)) tremor.dust(from.x, from.z, .7 * dx / away, .7 * dz / away, .55 + .55 * share);
    }
    this.sinceWave += dt;
    if (this.sinceWave >= waveEvery) { this.sinceWave = 0; this.waves.push(0); }
    this.waves = this.waves.map(was => {
      const now = was + waveSpeed * dt;
      if (Math.floor(now / .9) > Math.floor(was / .9)) this.ring(now, .30 + .26 * force, tremor);
      return now;
    }).filter(r => r < patternRadius);
  }
  private ring(r: number, weight: number, { sway }: Tremor) {
    const { spot: at } = this, count = Math.max(5, Math.ceil(2 * Math.PI * r / 1.1));
    for (let i = 0; i < count; i++) {
      const angle = 2 * Math.PI * (i + .5 * (Math.round(r) % 2)) / count, x = Math.sin(angle), z = Math.cos(angle);
      sway(at.x + r * x, at.z + r * z, x, z, weight);
    }
  }
  private shatter(dt: number, tremor: Tremor) {
    const { spot: at, state, stretches } = this, { random } = Math;
    if (state.y >= patternRadius + 1.6) return;
    state.y += quakeSpeed * dt;
    for (const stretch of stretches) {
      if (stretch.split || stretch.near > state.y - .5) continue;
      stretch.split = true;
      const { from, to } = stretch, dx = (from.x - at.x) / Math.max(.1, stretch.near), dz = (from.z - at.z) / Math.max(.1, stretch.near), strong = Math.min(1, from.w / .25);
      tremor.part(from, to, .8 * from.w);
      if (random() < .25 + .8 * strong) tremor.clod(from.x, from.z, dx, dz, .35 + .65 * strong);
      tremor.dust(from.x, from.z, (2 + 3 * random()) * dx, (2 + 3 * random()) * dz, .75 + .5 * strong);
    }
    for (; this.flung + 1 <= Math.min(patternRadius, state.y); this.flung++) {
      this.ring(this.flung + .5, 1.05, tremor);
      // Most of the earth is thrown out from under the hands.
      for (let i = Math.max(1, 20 - 5 * this.flung); i > 0; i--) {
        const angle = 2 * Math.PI * random(), x = Math.sin(angle), z = Math.cos(angle), r = this.flung + random();
        tremor.clod(at.x + r * x, at.z + r * z, x, z, 1.1 - .08 * this.flung);
      }
    }
  }
}
