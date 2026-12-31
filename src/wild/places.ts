import { MathUtils } from "three";
import { noise } from "../soil";
import { seeded, type Oak } from "../trunk";

// Where the reeds, stones, ferns and all the rest of the small things of the
// land are. It follows from the seed alone, one cell at a time, and touches
// neither the screen nor the rules.
export const cellSpan = 6;
export interface Land {
  seed: number;
  // Metres inside the shore of a pond, or below zero outside.
  depth?: (x: number, z: number) => number;
  // How thick the short grass is, from 0 to 1. Small things would be lost in it.
  turf?: (x: number, z: number) => number;
  // The oaks whose trunks stand in this square.
  oaks(x: number, z: number, span: number): Iterable<Pick<Oak, "x" | "z" | "turn" | "scale" | "model">>;
}

// Eight numbers for each thing: x, z, size, turn, then four of its own.
//   blades   kind of plant, a random number, whether it stands in water, -
//   ferns    -, random
//   pads     -, random, -, whether it is in flower
//   stones   height, random, how narrow, how mossy, or below zero by the water
//   roots    -, random
//   caps     which mushroom, random
//   acorns   -, random
export const sorts = ["blades", "ferns", "pads", "stones", "pebbles", "roots", "caps", "acorns"] as const;
export type Sort = typeof sorts[number];
export type Places = Record<Sort, number[]>;
export const width = 8;
export const cattail = 0, rush = 1, iris = 2, tuft = 3;

const { smoothstep, lerp } = MathUtils, tau = 2 * Math.PI;

export function placesIn(land: Land, i: number, j: number): Places {
  const { seed, depth = () => -99, turf = () => 0 } = land, left = i * cellSpan, top = j * cellSpan;
  const rand = seeded(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ seed ^ 0x3b9d1);
  rand();
  const between = (low: number, high: number) => lerp(low, high, rand());
  const places = Object.fromEntries(sorts.map(sort => [sort, []])) as unknown as Places;
  const put = (sort: Sort, x: number, z: number, size: number, turn: number, a = 0, b = 0, c = 0) => { places[sort].push(x, z, size, turn, a, rand(), b, c); };
  const oaks = [...land.oaks(left - cellSpan, top - cellSpan, 3 * cellSpan)];
  const clear = (x: number, z: number, room: number) => oaks.every(oak => Math.hypot(oak.x - x, oak.z - z) > room);
  // Visit an uneven grid of points.
  const scatter = (pitch: number, visit: (x: number, z: number, chance: number) => void) => {
    const across = Math.round(cellSpan / pitch), step = cellSpan / across;
    for (let v = 0; v < across; v++) for (let u = 0; u < across; u++) visit(left + (u + .1 + .8 * rand()) * step, top + (v + .1 + .8 * rand()) * step, rand());
  };

  // A few stones that belong together, sunk into the soil, with the grass that
  // the wind and the hooves have left around them.
  const group = (x: number, z: number, size: number, moss: number) => {
    const lie = (x: number, z: number, radius: number, height: number) => {
      const narrow = between(.62, .95);
      const turn = rand() * tau, c = Math.cos(turn), s = Math.sin(turn);
      put("stones", x, z, radius, turn, height, narrow, moss);
      if (moss < 0) return;
      for (let k = Math.round(17 * radius + 3); k > 0; k--) {
        // Close around its foot.
        const a = rand() * tau, r = radius * between(1.06, 1.24) + .05, u = r * Math.cos(a), v = r * narrow * Math.sin(a);
        put("blades", x + u * c + v * s, z - u * s + v * c, between(.24, .46), rand() * tau, tuft);
      }
    };
    lie(x, z, size, Math.min(.36, between(.36, .50) * size + .03));
    const side = rand() * tau;
    for (let k = 1 + Math.floor(rand() * 3); k > 0; k--) {
      const a = side + between(-1.3, 1.3), r = size * between(1.05, 1.7), small = size * between(.30, .58);
      lie(x + r * Math.cos(a), z + r * Math.sin(a), small, between(.34, .55) * small + .02);
    }
    for (let k = 4 + Math.floor(rand() * 5); k > 0; k--) {
      const a = rand() * tau, r = size * between(1.1, 2.3), small = between(.035, .10);
      put("pebbles", x + r * Math.cos(a), z + r * Math.sin(a), small, rand() * tau, small * between(.5, .8), between(.6, .95), moss);
    }
  };

  // ---- The shore
  const middle = depth(left + cellSpan / 2, top + cellSpan / 2);
  if (middle > -9) {
    const stand = (x: number, z: number) => smoothstep(noise(x * .19, z * .19, seed + 9001), .47, .60);
    scatter(.33, (x, z, chance) => {
      const d = depth(x, z);
      if (d < -1.3 || d > 1.5) return;
      const thick = stand(x, z), family = noise(x * .13, z * .13, seed + 9002);
      const kind = family < .47 ? cattail : family < .60 ? rush : iris;
      const fits = kind === cattail ? smoothstep(d, -.22, .10) * (1 - smoothstep(d, .85, 1.45)) : kind === rush ? smoothstep(d, -.62, -.30) * (1 - smoothstep(d, .25, .7)) : smoothstep(d, -.42, -.15) * (1 - smoothstep(d, .12, .4));
      if (chance < .62 * thick * fits)
        put("blades", x, z, kind === cattail ? between(1.05, 1.5) : kind === rush ? between(.55, .82) : between(.52, .74), rand() * tau, kind, Number(d > 0));
      // Coarse grass holds the bank where the lawn gives up.
      else if (d < -.24 && chance > 1 - .40 * smoothstep(noise(x * .55, z * .55, seed + 9004), .36, .60)) put("blades", x, z, between(.22, .42), rand() * tau, tuft);
      else if (d > -.62 && d < .22 && chance > 1 - .45 * smoothstep(noise(x * .42, z * .42, seed + 9005), .50, .66)) {
        const radius = .035 + .13 * rand() ** 2.4;
        put("pebbles", x, z, radius, rand() * tau, radius * between(.45, .75), between(.6, .95), -1);
      }
    });
    scatter(.50, (x, z, chance) => {
      const d = depth(x, z);
      if (d < .55 || d > 3) return;
      const room = smoothstep(noise(x * .21, z * .21, seed + 9003), .47, .60) * (1 - .9 * stand(x, z) * (1 - smoothstep(d, 1, 1.6)));
      if (chance < .70 * room) put("pads", x, z, between(.13, .245), rand() * tau, 0, 0, Number(rand() < .22));
    });
    if (rand() < .55) for (let k = 0; k < 12; k++) {
      const x = left + rand() * cellSpan, z = top + rand() * cellSpan, d = depth(x, z);
      if (d > -.35 && d < .45) { group(x, z, between(.28, .52), -1); break; }
    }
  }

  // ---- Open ground
  // The barest of a few places, where a stone can be seen.
  const barest = (tries: number, place: () => readonly [number, number]) =>
    Array.from({ length: tries }, place).map(at => ({ at, turf: turf(...at) })).reduce((best, next) => next.turf < best.turf ? next : best).at;
  if (rand() < .24) {
    const [x, z] = barest(6, () => [left + rand() * cellSpan, top + rand() * cellSpan]);
    if (depth(x, z) < -1.9 && clear(x, z, 2.6)) {
      group(x, z, between(.42, .80), between(.25, .75));
      if (rand() < .4) put("ferns", x + between(-.9, .9), z + between(-.9, .9), between(.36, .54), rand() * tau);
    }
  }

  // ---- Under the oaks
  for (const oak of oaks) {
    if (Math.floor(oak.x / cellSpan) !== i || Math.floor(oak.z / cellSpan) !== j) continue;
    const { scale } = oak, dry = (x: number, z: number) => depth(x, z) < -.5;
    const around = (angle: number, r: number) => [oak.x + r * scale * Math.cos(angle), oak.z + r * scale * Math.sin(angle)] as const;
    put("roots", oak.x, oak.z, scale, oak.turn);
    const side = rand() * tau, [x, z] = barest(5, () => around(side + between(-1.2, 1.2), between(1.35, 1.9)));
    if (dry(x, z)) group(x, z, between(.42, .66), between(.75, 1));
    // The ferns keep to the shady side, in two loose drifts.
    for (const [way, count] of [[side + between(1.5, 2.3), 6], [side + between(3.4, 4.4), 4]]) for (let k = count + Math.floor(rand() * 4); k > 0; k--) {
      const [x, z] = around(way + between(-.62, .62), between(.75, 2.7));
      if (dry(x, z)) put("ferns", x, z, between(.38, .70), rand() * tau);
    }
    for (let ring = 0; ring < 5; ring++) {
      const kind = Math.floor(rand() * 3), [cx, cz] = around(rand() * tau, between(.62, 2.5));
      for (let k = 3 + Math.floor(rand() * 5); k > 0; k--) {
        const x = cx + between(-.22, .22), z = cz + between(-.22, .22);
        if (dry(x, z) && turf(x, z) < .5) put("caps", x, z, between(.055, .115), rand() * tau, kind);
      }
    }
    for (let k = 0; k < 34; k++) {
      const [x, z] = around(rand() * tau, .55 + 3.1 * Math.sqrt(rand()));
      if (dry(x, z) && turf(x, z) < .3) put("acorns", x, z, between(.030, .040), rand() * tau);
    }
    for (let k = 0; k < 16; k++) {
      const [x, z] = around(rand() * tau, between(.48, 1.5));
      if (dry(x, z)) put("blades", x, z, between(.20, .38), rand() * tau, tuft);
    }
  }
  return places;
}

// Is there a stone here, or one so close that a plant would grow through it?
export function inStone(stones: ArrayLike<number>, x: number, z: number, margin = .05) {
  for (let k = 0; k < stones.length; k += width) {
    const dx = x - stones[k], dz = z - stones[k + 1], radius = stones[k + 2] + margin;
    if (dx * dx + dz * dz > radius * radius) continue;
    const c = Math.cos(stones[k + 3]), s = Math.sin(stones[k + 3]);
    const u = (dx * c - dz * s) / radius, v = (dx * s + dz * c) / (stones[k + 2] * stones[k + 6] + margin);
    if (u * u + v * v < 1) return true;
  }
  return false;
}

// How high the stones here lift a sole. They are round and low, so that nobody
// has to walk around them.
// `sunk` tells how much of one is in the ground at the moment, from 0 to 1.
export function stoneTop(stones: ArrayLike<number>, x: number, z: number, sunk?: (x: number, z: number, radius: number) => number) {
  let top = 0;
  for (let k = 0; k < stones.length; k += width) {
    const dx = x - stones[k], dz = z - stones[k + 1], radius = stones[k + 2];
    if (dx * dx + dz * dz > radius * radius) continue;
    const c = Math.cos(stones[k + 3]), s = Math.sin(stones[k + 3]);
    const u = (dx * c - dz * s) / radius, v = (dx * s + dz * c) / (radius * stones[k + 6]);
    const high = stones[k + 4] * smoothstep(1 - u * u - v * v, 0, .55);
    if (high > top) top = Math.max(top, high - (sunk?.(stones[k], stones[k + 1], radius) ?? 0) * (1.15 * stones[k + 4] + .04));
  }
  return top;
}
