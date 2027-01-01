import type { Object3D } from "three";
import { winter } from "./season";
import type { Stage } from "./view/stage";

// Times whole pictures on this very device, with everything in them and then
// without one part at a time. Reading a pixel back waits until the graphics
// card is done, so the pace of the display does not matter.
function drawing(stage: Stage) {
  const { renderer } = stage, gl = renderer.getContext(), pixel = new Uint8Array(4);
  return () => {
    stage.render();
    renderer.setRenderTarget(null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
}
export function measureFrame(stage: Stage) {
  const { snow, canvas } = stage, draw = drawing(stage), pictures = 6;
  const time = () => {
    draw();
    const start = performance.now();
    for (let i = 0; i < pictures; i++) draw();
    return (performance.now() - start) / pictures;
  };
  const without = (...parts: (Object3D | undefined)[]) => {
    const shown = parts.filter(part => part?.visible) as Object3D[];
    for (const part of shown) part.visible = false;
    try { return time(); } finally { for (const part of shown) part.visible = true; }
  };
  const all = time(), rows: [string, number][] = [
    ["snow", without(snow?.root)], ["short grass", without(stage.lawn?.root)], ["tall grass", without(stage.meadow?.root)],
    ["oaks", without(...stage.trees.slots.flatMap(({ mesh, litter }) => [mesh, litter.mesh]))], ["ponds", without(stage.ponds?.mesh)],
    ...stage.wilds ? [["small plants, stones and animals", without(stage.wilds.root)] as [string, number]] : [],
  ];
  const { cover } = winter, was = cover.value;
  cover.value = 0;
  try { rows.push(["winter", without(snow?.root)]); } finally { cover.value = was; }
  return `${canvas.width}×${canvas.height}: ${all.toFixed(1)} ms. Without ` + rows.map(([part, ms]) => `${part} ${ms.toFixed(1)}`).join(", ");
}

// Turns something off and hands back how to turn it on again.
export type Switch = () => () => void;
export interface Cost { ms: number; give: number }

const middle = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b), half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};
// What each switch costs. A card speeds up and slows down while it is measured,
// so every round times everything close together, there and back again, and only
// differences within a round count. `give` is about how far off each may be.
export function compareCosts(time: () => number, switches: Record<string, Switch>, rounds: number) {
  const names = Object.keys(switches), gaps = names.map((): number[] => []), whole: number[] = [];
  const without = (name: string) => { const on = switches[name](); try { return time(); } finally { on(); } };
  for (let round = 0; round < rounds; round++) {
    const sums = names.map(() => 0);
    let all = time();
    names.forEach((name, i) => { sums[i] += without(name); });
    for (let i = names.length - 1; i >= 0; i--) sums[i] += without(names[i]);
    all += time();
    whole.push(all / 2);
    sums.forEach((sum, i) => gaps[i].push((all - sum) / 2));
  }
  const costs = gaps.map((gap): Cost => {
    const ms = middle(gap), spread = 1.4826 * middle(gap.map(value => Math.abs(value - ms)));
    return { ms, give: 2 * 1.2533 * spread / Math.sqrt(rounds) };
  });
  return { all: middle(whole), costs: Object.fromEntries(names.map((name, i) => [name, costs[i]])) };
}
export function measureSwitches(stage: Stage, switches: Record<string, Switch>) {
  let pictures = 3;
  const draw = drawing(stage), time = () => {
    const start = performance.now();
    for (let i = 0; i < pictures; i++) draw();
    return (performance.now() - start) / pictures;
  };
  // Wake the card, then take as many rounds as fit in about four seconds.
  const began = performance.now();
  for (let i = 0; i < 200 && performance.now() - began < 700; i++) draw();
  const each = Math.max(.1, Math.min(time(), time()));
  if (each > 50) pictures = 1;
  const rounds = Math.max(6, Math.min(60, Math.round(4000 / (each * 2 * pictures * (Object.keys(switches).length + 1)))));
  const { all, costs } = compareCosts(time, switches, rounds), { width, height } = stage.canvas;
  return `${width}×${height}: ${all.toFixed(1)} ms a picture. Of that, ` + Object.entries(costs).map(([name, { ms, give }]) => `${name} ${ms.toFixed(2)} ± ${Math.max(.01, give).toFixed(2)}`).join(", ");
}
