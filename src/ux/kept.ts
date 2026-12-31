// What this browser remembers when the page is gone, as far as the screens
// around the game care. The games themselves lie beside it (src/runStore.ts,
// src/roomStore.ts). Everything here is a plain value, and every change makes a
// new one, so that the checks can go through all of them.

// A run on this machine alone that can be gone on with.
export interface Run {
  // It is kept exactly as it was left, and not only as its last checkpoint.
  readonly whole: boolean;
  readonly wave?: number;
  readonly kills?: number;
}
export type RunKind = "solo" | "pair";

// A friend was invited or did the inviting. A partner was found.
export type Who = "friend" | "partner";

// The last place that this player had beside somebody else. The room knows this
// browser again, so the code is all it takes to go back there.
export interface Seat {
  readonly code: string;
  readonly who: Who;
  // The run has begun, so there is something to go back to.
  readonly begun: boolean;
}

export interface Kept {
  readonly solo?: Run;
  // With the AI companion.
  readonly pair?: Run;
  readonly seat?: Seat;
}

export const seatIn = ({ seat }: Kept, code: string | undefined): Seat | undefined => code && seat?.code === code ? seat : undefined;
// The run with somebody else that this player could go back to.
export const wayBack = ({ seat }: Kept): Seat | undefined => seat?.begun ? seat : undefined;
