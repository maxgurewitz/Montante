import { gameplayFar } from "../bossCamera";
import { PerspectiveCamera, Vector3 } from "three";
import type { GiftId } from "./schema";

// All that a player can do to a game. Everything else follows from the rules.
//
// Movement, the held leap and the view are repeated when a tick's input is
// late. Acts are not: each happens once, on the tick the server gives it.
export type Act =
  // A press without a direction swings at whatever is nearest.
  | { k: "strike"; heading?: number }
  // The blade stick moved during a stroke.
  | { k: "aim"; heading: number }
  | { k: "leap" }
  // A circle was drawn on the blade stick, kept up, and let go.
  | { k: "whirl"; way: number }
  | { k: "sustain" }
  // The pistol: a press, samples of the thumb while it is held, and the end.
  | { k: "press" }
  | { k: "hold"; x: number; y: number; heading?: number }
  | { k: "lift"; fired: boolean }
  | { k: "take"; gift: GiftId }
  // The waiting room's host is ready.
  | { k: "begin" }
  // Only the server may say these: a player's line dropped, or is back.
  | { k: "away"; leaving?: boolean }
  | { k: "back" };

// A game on one machine can wait for its music. Shared games never do.
export interface Score {
  // Let the bar finish before the next wave, then start it this early.
  hold?: boolean;
  lead?: number;
  // The victory theme is still playing, so the keeper's lift stays down.
  victory?: boolean;
}

export interface View {
  // Enemies arrive from outside what the players can see.
  eye: readonly [number, number, number];
  look: readonly [number, number, number];
  fov: number;
  aspect: number;
  yaw: number;
}
export interface Input {
  // Along the world's axes, up to a length of one.
  x: number;
  z: number;
  jump: boolean;
  // The thumb's bearing on the blade stick, while it is off center.
  sight?: number;
  view: View;
  acts: readonly Act[];
  score?: Score;
}

const plain: View = { eye: [0, 12.5, 8.4], look: [0, .5, -1.1], fov: 46, aspect: 1, yaw: 0 };
export const idle = (): Input => ({ x: 0, z: 0, jump: false, view: plain, acts: [] });
// A guess for a tick whose input hasn't come yet.
export const repeat = ({ x, z, jump, sight, view }: Input): Input => ({ x, z, jump, sight, view, acts: [] });

// A thumb is never quite still. Each tremble would tell the partner's browser
// that it guessed wrong, so keep to the last heading until this one is new.
export function steady(input: Input, { x, z }: Input): Input {
  const size = Math.hypot(input.x, input.z), before = Math.hypot(x, z);
  if (!size || !before || (size > .999) !== (before > .999) || Math.hypot(input.x - x, input.z - z) > .035) return input;
  return { ...input, x, z };
}

// Both machines must feed the rules the same bits, so a number is rounded
// before it is used, not only before it is sent. There is only one zero.
export const round = (n: number) => Math.fround(n) + 0;
const roundAll = (v: readonly [number, number, number]): [number, number, number] => [round(v[0]), round(v[1]), round(v[2])];
export function settle(input: Input): Input {
  const { view } = input;
  return { x: round(input.x), z: round(input.z), jump: input.jump, ...(input.sight !== undefined && { sight: round(input.sight) }),
    view: { eye: roundAll(view.eye), look: roundAll(view.look), fov: round(view.fov), aspect: round(view.aspect), yaw: round(view.yaw) },
    acts: input.acts.map(act => {
      const settled = { ...act } as Record<string, unknown>;
      for (const key in settled) if (typeof settled[key] === "number") settled[key] = round(settled[key] as number);
      return settled as Act;
    }), ...(input.score && { score: input.score }) };
}

// Whether a tick depended on where a player was looking. Most don't.
const asked = [false, false];
export const looked = (seat: number) => asked[seat];
export function viewOf(seat: number) { asked[seat] = true; return inputOf(seat).view; }

// The input of each seat for the tick being played.
let current: readonly Input[] = [];
export function setInputs(inputs: readonly Input[]) { current = inputs; seen.fill(undefined); asked.fill(false); }
export const inputOf = (seat: number): Input => current[seat] ?? (current[seat - 1] ? repeat(current[seat - 1]) : idle());

// What a player's screen shows, as a camera.
const lenses = [new PerspectiveCamera(), new PerspectiveCamera()], seen: (PerspectiveCamera | undefined)[] = [];
const target = new Vector3();
export function cameraOf(seat: number): PerspectiveCamera {
  if (seen[seat]) return seen[seat];
  const lens = lenses[seat], { eye, look, fov, aspect } = viewOf(seat);
  lens.fov = fov; lens.aspect = aspect; lens.near = .12; lens.far = gameplayFar;
  lens.updateProjectionMatrix();
  lens.position.set(eye[0], eye[1], eye[2]);
  lens.lookAt(target.set(look[0], look[1], look[2]));
  lens.updateMatrixWorld();
  return seen[seat] = lens;
}
