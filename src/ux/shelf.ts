import { roomStore } from "../roomStore";
import { runStore } from "../runStore";
import type { Kept, Seat } from "./kept";

export interface Shelf { read(): Kept; write(before: Kept, after: Kept): void }
// Where the machine's memory lies in the browser. A place in a room is only of
// use on the server that has the room. One on another server stays unseen until
// this one gives the player a new place.
const seatKey = "montante-room";
export function shelfFor(server: string | undefined): Shelf {
  const run = (kind: "solo" | "pair") => {
    const found = runStore.best(kind);
    return found && { whole: !!found.state, wave: found.save?.wave, kills: found.save?.kills };
  };
  const seat = (): Seat | undefined => {
    try {
      const { server: from, code, who, begun } = JSON.parse(localStorage.getItem(seatKey) ?? "{}");
      return server && from === server && typeof code === "string" ? { code, who: who === "partner" ? who : "friend", begun: !!begun } : undefined;
    } catch { return undefined; }
  };
  return {
    read: () => ({ solo: run("solo"), pair: run("pair"), seat: seat() }),
    write(before, after) {
      for (const kind of ["solo", "pair"] as const) if (before[kind] && !after[kind]) runStore.forget(kind);
      if (after.seat === before.seat) return;
      // Nobody can go back to that run any more.
      if (before.seat?.begun && !(after.seat?.begun && after.seat.code === before.seat.code)) roomStore.forget();
      try {
        if (after.seat) localStorage.setItem(seatKey, JSON.stringify({ ...after.seat, server }));
        else localStorage.removeItem(seatKey);
      } catch { /* Optional storage. */ }
    },
  };
}

// By this number a server knows this browser again. The browser makes it up, a
// new one for every server, so that none of them can go to another in its name.
const browserKey = "montante-browser", drawn: Record<string, string> = {};
export function browserFor(server: string): string {
  if (drawn[server]) return drawn[server];
  let all: Record<string, unknown> = {};
  try { all = JSON.parse(localStorage.getItem(browserKey) ?? "{}"); } catch { /* Draw a new one. */ }
  const known = all[server];
  if (typeof known === "string" && /^[0-9a-f]{32}$/.test(known)) return drawn[server] = known;
  const id = drawn[server] = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
  try { localStorage.setItem(browserKey, JSON.stringify({ ...all, [server]: id })); } catch { /* It will do for as long as the page is open. */ }
  return id;
}
