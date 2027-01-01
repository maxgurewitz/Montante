import type { Kept } from "./kept";
import { addressOf, open, pair, step, type Address, type Can, type Deed, type Happening, type Ux } from "./machine";
import type { Shelf } from "./shelf";

interface Page {
  // Carry this out. Whatever comes of it is told to the desk.
  does(deed: Deed): void;
  // This is how things stand now. Show it.
  shows(ux: Ux, kept: Kept): void;
}

// Everything around the game comes past this desk: what the player presses, and
// what the page, the run and the room have to say. It asks the state machine
// what follows, and sees to it. Nothing else decides what the page shows.
export class Desk {
  ux: Ux;
  private address: Address;
  private readonly waiting: Happening[] = [];
  private busy = false;
  constructor(can: Can, address: Address, private readonly shelf: Shelf, private readonly page: Page) {
    this.ux = open(can, address);
    this.address = addressOf(this.ux);
  }
  // One thing after the other, even if carrying out one brings about the next.
  tell(now: Happening) {
    this.waiting.push(now);
    if (this.busy) return;
    this.busy = true;
    try { for (let next; (next = this.waiting.shift());) this.take(next); } finally { this.busy = false; }
  }
  private take(now: Happening) {
    // Another tab may have written there since.
    const kept: Kept = this.shelf.read(), next = step(this.ux, now, kept);
    if (next.ux === this.ux && next.kept === kept && !next.does.length) return;
    this.ux = next.ux;
    this.shelf.write(kept, next.kept);
    this.rename();
    for (const deed of next.does) this.page.does(deed);
    this.page.shows(this.ux, next.kept);
  }
  // Reloading the page, or opening its address elsewhere, leads to the same thing.
  private rename() {
    const before = this.address, { scene, invite, entry } = this.address = addressOf(this.ux);
    if (scene === before.scene && invite === before.invite && entry === before.entry) return;
    // To the players it is no fixture.
    const url = new URL(location.href), put = (name: string, value: string | undefined) => { if (value) url.searchParams.set(name, value); else url.searchParams.delete(name); };
    if (scene !== before.scene || scene === pair) { put(this.ux.can.pick ? "fixture" : "play", scene); put("boss", undefined); }
    if (invite !== before.invite) put("join", invite);
    if (entry !== before.entry) put("entry", entry);
    history.replaceState(history.state, "", url);
  }
}
