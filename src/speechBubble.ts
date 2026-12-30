import { MathUtils, type Camera, type Vector3 } from "three";

// Hang a caption over a point in the world, which this moves to the screen. It
// stays on the screen whether or not the speaker does. With `aside`, a caption
// that has no room above goes that far to one side, and never over a face.
export function placeBubble(bubble: HTMLElement, anchor: Vector3, camera: Camera, width: number, height: number, aside = 0) {
  camera.updateMatrixWorld();
  // The keeper can hold the camera while the fairy follows a distant fighter.
  // Pin the caption at the near edge if she passes behind the camera.
  anchor.applyMatrix4(camera.matrixWorldInverse);
  const behind = anchor.z >= 0;
  anchor.z = -Math.max(.001, Math.abs(anchor.z));
  anchor.applyMatrix4(camera.projectionMatrix);
  if (behind) anchor.y = -1;
  const x = (1 + MathUtils.clamp(anchor.x, -1, 1)) * width * .5;
  const y = (1 - MathUtils.clamp(anchor.y, -1, 1)) * height * .5;
  const box = bubble.offsetWidth, h = bubble.offsetHeight;
  const crowded = y - h - 10 < 8, beside = crowded && aside > 0, below = crowded && !beside;
  const middle = beside ? x + (x > width * .5 ? -1 : 1) * (aside + box * .5) : x;
  const left = MathUtils.clamp(middle - box * .5, 10, width - box - 10);
  const top = MathUtils.clamp(below ? y + 10 : y - h - 10, 8, height - h - 8);
  bubble.classList.toggle("below", below);
  bubble.classList.toggle("beside", beside);
  bubble.style.left = left + "px";
  bubble.style.top = top + "px";
  bubble.style.setProperty("--tail", MathUtils.clamp(x - left, 8, box - 8) + "px");
}
