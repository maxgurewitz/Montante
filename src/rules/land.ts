import { MathUtils, Vector3, Vector4 } from "three";
import { PondLayout } from "../pondField";
import { meadowDensity, SoilField, soilSampler, stalkHeight } from "../soil";
import { Oak, treeSpacing } from "../trunk";
import { returnSite, type Landing } from "../worldSeed";
import { fixtureOf } from "./fixtures";
import { readRow } from "./columns";
import { arena, Run, Study } from "./schema";

// The country the fight is in. All of it follows from the run's seed, so no
// game has to remember it: what is kept here can be thrown away and worked out
// again, and it comes out the same on every machine.

const cell = (x: number, z: number) => (x + 32768) * 65536 + z + 32768;

// Asked about the same few metres again and again while the keeper looks for a spot.
class Soil extends SoilField {
  private readonly made = new Map<number, Uint8Array>();
  override write(x: number, z: number, data: Uint8Array, i: number) {
    const key = cell(x, z);
    let texel = this.made.get(key);
    if (!texel) {
      if (this.made.size > 8192) this.made.clear();
      super.write(x, z, texel = new Uint8Array(4), 0);
      this.made.set(key, texel);
    }
    data.set(texel, i);
  }
}

const field = new Vector4(), stand = new Vector3(), surface = { dirt: 0, rock: 0, grass: 0, damp: 0 };
export class Country {
  readonly ponds?: PondLayout;
  private readonly soil: Soil;
  private readonly sampler;
  private readonly oaks = new Map<number, Oak>();
  private readonly landing?: Landing;
  // How far from the middle of its cell an oak can stand. One that would be in
  // the water moves to the bank.
  private readonly drift: number;

  constructor(readonly seed: number, readonly varied: boolean, watered: boolean, landing?: Landing) {
    this.landing = landing && { x: landing.x, z: landing.z, standX: landing.standX, standZ: landing.standZ, yaw: landing.yaw };
    if (watered) this.ponds = new PondLayout(seed, !varied, this.landing && returnSite(this.landing));
    this.drift = watered ? 28 : 10;
    this.soil = new Soil(seed, this.ponds && ((x, z) => this.ponds!.depth(x, z)));
    this.sampler = soilSampler(this.soil);
  }
  is(seed: number, varied: boolean, watered: boolean, landing?: Landing) {
    const own = this.landing;
    return this.seed === seed && this.varied === varied && !!this.ponds === watered && !own === !landing &&
      (!own || !landing || own.x === landing.x && own.z === landing.z && own.standX === landing.standX && own.standZ === landing.standZ &&
        own.yaw === landing.yaw);
  }

  oak(column: number, row: number) {
    const key = cell(column, row);
    let oak = this.oaks.get(key);
    if (!oak) {
      if (this.oaks.size > 2048) this.oaks.clear();
      this.oaks.set(key, oak = new Oak(column, row, this.seed, this.varied, this.ponds && (p => this.ponds!.dryTree(p))));
    }
    return oak;
  }
  // Every oak that was planted between these lines, felled or not.
  *oaksWithin(left: number, right: number, near: number, far: number) {
    const { drift } = this, first = Math.ceil((left - drift) / treeSpacing), last = Math.floor((right + drift) / treeSpacing);
    for (let row = Math.ceil((near - drift) / treeSpacing); row <= Math.floor((far + drift) / treeSpacing); row++) {
      for (let column = first; column <= last; column++) {
        const oak = this.oak(column, row), { x, z } = oak;
        if (x >= left && x <= right && z >= near && z <= far) yield oak;
      }
    }
  }

  // Positive in the water.
  depth(x: number, z: number) { return this.ponds?.depth(x, z) ?? -Infinity; }
  // The share of bare soil under a boot, from none to all of it.
  dirt(x: number, z: number) { return this.sampler.sampleSurface(x, z, surface).dirt; }
  // How much of this circle tall grass covers, as the seed grew it.
  tallGrass(x: number, z: number, radius: number) {
    let cover = 0;
    for (let i = 0; i < grassSamples; i++) {
      // Evenly spread over the circle, however many there are.
      const r = radius * Math.sqrt((i + .5) / grassSamples), angle = i * 2.399963;
      const px = x + r * Math.cos(angle), pz = z + r * Math.sin(angle);
      this.soil.sample(px, pz, field);
      this.sampler.samplePatches(px, pz, field, stand);
      const density = meadowDensity(this.seed, field, stand, px, pz);
      cover += density * MathUtils.smoothstep(stalkHeight(density, stand.x, .5), .22, .85);
    }
    return Math.min(1, cover / grassSamples);
  }
}
const grassSamples = 24;

// It takes a while to lay out, so the last few are kept.
const known: Country[] = [];
export function land(): Country {
  const seed = Run.seed[arena], landing = Run.landing.on[arena] ? readRow(Run.landing, arena) as Landing : undefined, { campaign, id } = fixtureOf(Study.fixture.of(arena));
  const varied = !!campaign, watered = varied || id === "water";
  if (known[0]?.is(seed, varied, watered, landing)) return known[0];
  const i = known.findIndex(country => country.is(seed, varied, watered, landing));
  const country = i < 0 ? new Country(seed, varied, watered, landing) : known.splice(i, 1)[0];
  known.unshift(country);
  if (known.length > 4) known.pop();
  return country;
}
