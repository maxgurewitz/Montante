// What the player's hands did during a recording. It lies beside the video, and
// the page draws keys and a cursor or two thumbs from it.

// One row for each picture of the video:
//   how far the fighter is asked to go, across and down the screen (-1 to 1)
//   where the mouse is, in parts of the picture's width and height
//   whether attack is held
//   where the right thumb is on its stick (-1 to 1)
//   whether Leap is held
export type HandRow = readonly [moveX: number, moveY: number, mouseX: number, mouseY: number, attack: number,
  thumbX: number, thumbY: number, leap: number];

export interface Track {
  id: string;
  // The state of the game that was filmed. Another one asks for a new take.
  source: string;
  // The script that was played.
  scene: string;
  fps: number;
  rows: HandRow[];
}

// The keys that ask for this direction.
export const keysFor = (x: number, y: number) => ({ KeyW: y < -.38, KeyA: x < -.38, KeyS: y > .38, KeyD: x > .38 });
