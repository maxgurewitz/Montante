import { bestiary } from "./bestiary";
import crocodile from "./creatures/crocodile.json";
import goat from "./creatures/goat.json";
import hyena from "./creatures/hyena.json";
import monkey from "./creatures/monkey.json";
import wolf from "./creatures/wolf.json";
import type { EnemyPart } from "./enemySurface";
import type { Splat } from "./splats";

// Where the skin of one of the beastfolk lies in the painted study of its kind,
// which shows a torso, an arm and a leg from the front, the side and behind.
// The body has another build than the one in the study. So its outline is laid
// on the painted outline, height by height, and the muscles, spots and tufts of
// the painting land where the body has them.
type Row = typeof hyena[number];
// Without the heads, which are sculpted from scratch (see beastfolk.ts). Row 0
// of the painting has only color for them.
const limbs: Record<string, readonly Row[]> = { crocodile, goat, wolf, hyena, monkey };
interface Extent { x0: number; x1: number; z0: number; z1: number }
const bins = 40, none = (): Extent => ({ x0: 9, x1: -9, z0: 9, z1: -9 });
const outlines = new WeakMap<Row, Extent[]>();
function filled(list: Extent[]) {
  // A height that nothing falls on takes after the nearest one, and the rest
  // are evened out, so that a stray hair doesn't pull the painting along.
  const found = list.map((_, i) => { for (let d = 0; d < bins; d++) for (const j of [i - d, i + d]) if (list[j] && list[j].x1 > list[j].x0) return list[j]; return list[i]; });
  return found.map((_, i) => { const near = [found[Math.max(0, i - 1)], found[i], found[Math.min(bins - 1, i + 1)]], mean = (k: keyof Extent) => near.reduce((sum, e) => sum + e[k], 0) / 3; return { x0: mean("x0"), x1: mean("x1"), z0: mean("z0"), z1: mean("z1") }; });
}
const widen = (e: Extent, x: number, z: number) => { e.x0 = Math.min(e.x0, x); e.x1 = Math.max(e.x1, x); e.z0 = Math.min(e.z0, z); e.z1 = Math.max(e.z1, z); };
const bin = (t: number) => Math.max(0, Math.min(bins - 1, Math.floor(t * bins)));
function outline(row: Row) {
  let list = outlines.get(row);
  if (!list) {
    const packed = atob(row.data), raw = Array.from({ length: bins }, none);
    for (let i = 0; i < packed.length; i += 6) widen(raw[bin(packed.charCodeAt(i + 1) / 255.01)], packed.charCodeAt(i) / 255, packed.charCodeAt(i + 2) / 255);
    outlines.set(row, list = filled(raw));
  }
  return list;
}
export interface Span { row: number; top: number; bottom: number; from: number; to: number }
// `shows` is how much of the painting is seen at a spot, from 0 to 1.
export function layStudy(splats: readonly Splat[], form: number, { row, top, bottom, from, to }: Span, side: number, shows: (p: readonly number[]) => number) {
  const painted = outline(limbs[bestiary[form].species][row - 1]), skin = splats.filter(s => s.clay), t = (y: number) => (top - y) / (top - bottom), raw = Array.from({ length: bins }, none);
  for (const { p: [x, y, z] } of skin) widen(raw[bin(t(y))], x, z);
  const own = filled(raw), flip = row >= 2 && side < 0 ? 1 : -1;
  const between = (list: Extent[], at: number): Extent => { const f = Math.max(0, Math.min(bins - 1.001, at * bins - .5)), i = Math.floor(f), k = f - i, a = list[i], b = list[i + 1], mix = (n: keyof Extent) => a[n] + (b[n] - a[n]) * k; return { x0: mix("x0"), x1: mix("x1"), z0: mix("z0"), z1: mix("z1") }; };
  const inset = .05;
  for (const s of skin) {
    const [x, y, z] = s.p, much = shows(s.p);
    if (much <= 0) continue;
    const h = Math.max(0, Math.min(1, t(y))), v = from + (to - from) * h, a = between(own, h), b = between(painted, v);
    const across = (n: number, lo: number, hi: number, to0: number, to1: number) => { const k = Math.max(0, Math.min(1, (n - lo) / Math.max(.01, hi - lo))); return to0 + (to1 - to0) * (inset + (1 - 2 * inset) * k); };
    s.clay!.study = [flip > 0 ? across(x, a.x0, a.x1, b.x0, b.x1) : across(x, a.x0, a.x1, b.x1, b.x0), v, across(z, a.z0, a.z1, b.z0, b.z1), much];
  }
}
