import { gameplayFar } from "../bossCamera";
import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import { putRow } from "./columns";
import { Companion, fighterAt, Position, Seeing, type GiftId } from "./schema";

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
  // Before a run for two: ready to set off, or not yet.
  | { k: "ready"; on: boolean }
  // Only the room may say the rest. A second player has come into the clearing,
  // the host is ready, a player's line dropped, or is back, and both fell and
  // would like another run.
  | { k: "join" }
  | { k: "begin" }
  | { k: "away"; leaving?: boolean }
  | { k: "back" }
  | { k: "again"; seed: number };

// A game on one machine can wait for its music. Shared games never do.
export interface Score {
  // Let the bar finish before the next wave, then start it this early.
  hold?: boolean;
  lead?: number;
  // The victory theme is still playing, so the keeper's lift stays down.
  victory?: boolean;
}

export interface View {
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
  // Where this player is looking, whenever there is news of it. On the ground
  // it is measured from their fighter (see Seeing).
  view?: View;
  acts: readonly Act[];
  score?: Score;
}

export const idle = (): Input => ({ x: 0, z: 0, jump: false, acts: [] });
// A guess for a tick whose input hasn't come yet.
export const repeat = ({ x, z, jump, sight }: Input): Input => ({ x, z, jump, sight, acts: [] });

// A camera in the world, as steps from the fighter it follows.
type Ground = { readonly x: number; readonly z: number };
export function viewFrom({ eye, look, fov, aspect, yaw }: View, { x, z }: Ground): View {
  return { eye: [eye[0] - x, eye[1], eye[2] - z], look: [look[0] - x, look[1], look[2] - z],
    fov: MathUtils.clamp(fov, 6, 140), aspect: MathUtils.clamp(aspect, .2, 8), yaw };
}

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
    ...(view && { view: { eye: roundAll(view.eye), look: roundAll(view.look), fov: round(view.fov), aspect: round(view.aspect), yaw: round(view.yaw) } }),
    acts: input.acts.map(act => {
      const settled = { ...act } as Record<string, unknown>;
      for (const key in settled) if (typeof settled[key] === "number") settled[key] = round(settled[key] as number);
      return settled as Act;
    }), ...(input.score && { score: input.score }) };
}

// Whether a tick depended on where a player was looking. Most don't.
const asked = [false, false];
export const looked = (seat: number) => asked[seat];
// The camera of one player, in the world.
export function viewOf(seat: number): View {
  // A companion has no screen of its own. New enemies come from beyond its partner's.
  if (Companion.has(fighterAt(seat))) seat = 1 - seat;
  asked[seat] = true;
  const f = fighterAt(seat), { eye, look } = Seeing, x = Position.x[f], z = Position.z[f];
  return { eye: [x + eye.x[f], eye.y[f], z + eye.z[f]], look: [x + look.x[f], look.y[f], z + look.z[f]],
    fov: Seeing.fov[f], aspect: Seeing.aspect[f], yaw: Seeing.yaw[f] };
}
export function see(seat: number, { eye, look, ...lens }: View) {
  const f = fighterAt(seat);
  if (!Seeing.has(f)) return;
  putRow(Seeing, f, lens);
  Seeing.eye.at(f).set(...eye);
  Seeing.look.at(f).set(...look);
}

// The input of each seat for the tick being played.
let current: readonly Input[] = [];
export function setInputs(inputs: readonly Input[]) {
  current = inputs;
  seen.fill(undefined);
  asked.fill(false);
  inputs.forEach(({ view }, seat) => { if (view) see(seat, view); });
}
// For as long as this tick, the rules move this fighter and not their player.
export function steer(seat: number, x: number, z: number) {
  current = [0, 1].map(other => other === seat ? { ...idle(), x, z } : inputOf(other));
}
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
