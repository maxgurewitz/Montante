import type { Object3D } from "three";
import { winter } from "./season";
import type { Stage } from "./view/stage";

// Times whole pictures on this very device, with everything in them and then
// without one part at a time. Reading a pixel back waits until the graphics
// card is done, so the pace of the display does not matter.
// `switches` turn something else off and hand back how to turn it on again.
export function measureFrame(stage: Stage, switches: Record<string, () => () => void> = {}) {
  const { renderer, snow, canvas } = stage, gl = renderer.getContext(), pixel = new Uint8Array(4), pictures = 6;
  const draw = () => {
    stage.render();
    renderer.setRenderTarget(null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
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
  for (const [part, off] of Object.entries(switches)) {
    const on = off();
    try { rows.push([part, time()]); } finally { on(); }
  }
  return `${canvas.width}×${canvas.height}: ${all.toFixed(1)} ms. Without ` + rows.map(([part, ms]) => `${part} ${ms.toFixed(1)}`).join(", ");
}
