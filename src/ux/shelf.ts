import { runStore } from "../runStore";
import type { Kept, Ticket } from "./kept";

// Where the machine's memory lies in the browser. This tab's own ticket is in
// the tab's storage, so a reload finds it and another tab doesn't.
const places = { tab: "montante-room-tab", last: "montante-room", parted: "montante-room-kept" } as const;
type Place = keyof typeof places;
const names = Object.keys(places) as Place[];
const store = (place: Place) => place === "tab" ? sessionStorage : localStorage;

export interface Shelf { read(): Kept; write(before: Kept, after: Kept): void }
// A token is the only proof of who holds a place, so only the server that gave
// it may see it again. Tickets for another server stay where they are, unseen.
export function shelfFor(server: string | undefined): Shelf {
  const ticket = (place: Place): Ticket | undefined => {
    try {
      const t = JSON.parse(store(place).getItem(places[place]) ?? "null");
      return t && server && t.server === server && typeof t.code === "string" && typeof t.token === "string" ? t : undefined;
    } catch { return undefined; }
  };
  const run = (kind: "solo" | "pair") => {
    const found = runStore.best(kind);
    return found && { whole: !!found.state, wave: found.save?.wave, kills: found.save?.kills };
  };
  return {
    read: () => ({ solo: run("solo"), pair: run("pair"), tab: ticket("tab"), last: ticket("last"), parted: ticket("parted") }),
    write(before, after) {
      for (const kind of ["solo", "pair"] as const) if (before[kind] && !after[kind]) runStore.forget(kind);
      for (const place of names) if (after[place] !== before[place]) try {
        if (after[place]) store(place).setItem(places[place], JSON.stringify({ ...after[place], server }));
        else store(place).removeItem(places[place]);
      } catch { /* Optional storage. */ }
    },
  };
}
