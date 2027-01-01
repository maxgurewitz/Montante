import type { Livery } from "./livery";
import { drawScanCode } from "./scanCode";
import { look, type SheetLook, type Way } from "./ux/look";
import type { Kept } from "./ux/kept";
import type { Happening, Ux } from "./ux/machine";
import { inviteTo, sheetWords, wayWords } from "./ux/words";

export const seatColors: Record<Livery, string> = { midnight: "#8fc4f2", bone: "#f0c16f" };
const el = (id: string) => document.getElementById(id)!;

export type PartnerState = { name: string; health: number; down: boolean; revival: number; away?: boolean; livery: Livery };

// The partner's name and vitality, under the local fighter's bar. While they
// are down it fills again as they are revived. The fairy says the rest.
export class PartnerVitals {
  private readonly vitals = el("partner-vitals");
  private shown = "";
  update(partner: PartnerState | undefined) {
    const { vitals } = this;
    vitals.hidden = !partner;
    if (!partner) return;
    const { health, down, revival, away, name, livery } = partner;
    vitals.dataset.state = away ? "away" : down ? "down" : "up";
    vitals.style.setProperty("--partner", seatColors[livery]);
    vitals.style.setProperty("--partner-fill", String(down ? revival : health / 100));
    if (name !== this.shown) vitals.firstElementChild!.textContent = this.shown = name;
  }
}

export const codeLength = 5;

// A swap that the player didn't ask for may come just as a finger is on its way
// down. What was pressed then isn't what they meant.
const settlesWithin = 350;

// The clearing is the waiting room. The choices lie over the edge of the
// picture, one question at a time. Which one it is, and what follows from a
// press, is up to the state machine (src/ux).
export class WaitingRoom {
  private readonly room = el("waiting-room");
  private readonly sheet = el("waiting-sheet");
  private readonly title = el("waiting-title");
  private readonly note = el("waiting-note");
  private readonly ways = el("waiting-ways");
  private readonly code = el("waiting-code");
  private readonly join = el("waiting-join") as HTMLFormElement;
  private readonly input = this.join.querySelector("input")!;
  private readonly boxes = this.join.querySelectorAll("i");
  private readonly server = el("waiting-server");
  private readonly heard = el("waiting-heard");
  private shown?: SheetLook;
  private text = "";
  // The player has just pressed something, so what comes next is their doing.
  private pressed = false;
  private changedAt = -Infinity;
  constructor(private readonly tell: (now: Happening) => void) {
    const { room, join, input } = this;
    el("waiting-back").onclick = () => this.press({ k: "back" });
    // Space and Enter press what has the focus here. They are no leap.
    room.onkeydown = e => { if (e.code === "Space" || e.code === "Enter") e.stopPropagation(); };
    // Typing a code must not walk the fighter around.
    input.onkeydown = input.onkeyup = e => { if (e.code !== "Escape") e.stopPropagation(); };
    input.oninput = () => { this.write(input.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, codeLength)); };
    join.onsubmit = e => {
      e.preventDefault();
      const code = input.value;
      if (code.length < codeLength) { this.say("A code has five letters."); input.focus(); return; }
      this.press({ k: "enter", code });
    };
    new ResizeObserver(() => this.measure()).observe(this.sheet);
    window.addEventListener("resize", () => this.measure());
    // A phone lays its keyboard over the page. Keep the code above it.
    const { visualViewport: view } = window;
    const clear = () => this.sheet.style.setProperty("--keyboard", Math.max(0, Math.round(innerHeight - view!.height - view!.offsetTop)) + "px");
    if (view) for (const change of ["resize", "scroll"]) view.addEventListener(change, clear);
  }
  get open() { return !this.room.hidden; }
  private lift(open: boolean) {
    if (open === this.open) return;
    this.room.hidden = !open;
    this.pressed = open;
    if (!open) { this.shown = undefined; this.text = ""; }
  }
  // How much of the picture the choices cover, from the bottom or from the right.
  private covered = { below: 0, beside: 0 };
  get covers() { return this.open ? this.covered : undefined; }
  private measure() {
    if (!this.open) return;
    const { left, top, width } = this.sheet.getBoundingClientRect(), aside = left > innerWidth * .25 && width < innerWidth * .6 && top < innerHeight * .2;
    this.covered = aside ? { below: 0, beside: 1 - left / innerWidth } : { below: Math.min(.7, 1 - top / innerHeight), beside: 0 };
  }

  private press(now: Happening) {
    if (performance.now() - this.changedAt < settlesWithin) return;
    this.pressed = true;
    this.tell(now);
  }
  // The letters, each in a box of its own.
  private write(code: string) {
    if (this.input.value !== code) this.input.value = code;
    for (const [i, box] of this.boxes.entries()) {
      box.textContent = code[i] ?? "";
      box.toggleAttribute("data-next", i === Math.min(code.length, codeLength - 1));
    }
  }
  // Say something about what was just entered, without going anywhere.
  private say(text: string) {
    this.note.hidden = false;
    this.note.textContent = this.heard.textContent = text;
  }
  // It only touches the page if something is different.
  show(ux: Ux, kept: Kept) {
    const { sheet } = look(ux, kept), { shown } = this;
    this.lift(!!sheet);
    if (!sheet) return;
    const { is: id, ways, code, server } = sheet, { title, note } = sheetWords(id, ux, kept), types = id === "code" || id === "wrong-code";
    const buttons = ways.map(way => ({ way, ...wayWords(way, id, ux, kept) }));
    const text = JSON.stringify([id, title, note, buttons, code, server]);
    this.shown = sheet;
    if (text === this.text) return;
    const asked = this.pressed, same = types && (shown?.is === "code" || shown?.is === "wrong-code"), focus = document.activeElement, here = this.room.contains(focus);
    this.text = text;
    this.pressed = false;
    if (!asked) this.changedAt = performance.now();
    this.sheet.dataset.sheet = id;
    this.title.textContent = title;
    this.note.textContent = note ?? "";
    this.note.hidden = !note;
    this.join.hidden = !types;
    this.code.hidden = !code;
    if (code && code !== shown?.code) {
      this.code.querySelector("output")!.value = code;
      drawScanCode(this.code.querySelector("svg")!, inviteTo(ux.can.online, code));
    }
    this.server.hidden = !server;
    this.server.textContent = server ? "Server: " + server : "";
    this.lay(buttons);
    this.measure();
    if (types) {
      if (!same) { this.write(""); this.input.focus(); }
      return;
    }
    // Whoever pressed something is led to what it brought. News that came by
    // itself is only read out, unless it took away what had the focus.
    if (asked || here && !this.room.contains(document.activeElement)) this.title.focus({ preventScroll: true });
    if (!asked) this.heard.textContent = note ? `${title}. ${note}` : title;
  }
  // A button that is still there keeps its place, and the focus.
  private lay(ways: readonly { way: Way; label: string; small?: string }[]) {
    const before = new Map(Array.from(this.ways.children, node => [node.id, node as HTMLButtonElement]));
    const buttons = ways.map(({ way: { id, look, says }, label, small }) => {
      const button = before.get("waiting-" + id) ?? document.createElement("button");
      button.id = "waiting-" + id;
      button.type = "button";
      button.className = look ?? "";
      const parts: (string | Node)[] = [label];
      if (small) {
        const line = document.createElement("small");
        line.textContent = small;
        parts.push(" ", line);
      }
      button.replaceChildren(...parts);
      button.onclick = () => this.press(says);
      return button;
    });
    for (const [id, node] of before) if (!ways.some(({ way }) => "waiting-" + way.id === id)) node.remove();
    buttons.forEach((button, i) => { if (this.ways.children[i] !== button) this.ways.insertBefore(button, this.ways.children[i] ?? null); });
  }
}
