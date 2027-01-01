import type { Encyclopedia } from "./encyclopedia/view";
import { onAudioInput } from "./audioStart";
import type { GameSound } from "./gameSound";
import { fixtureIds, fixtureOf } from "./rules/fixtures";
import { devFixtures } from "./study";
import { look, type Way } from "./ux/look";
import type { Kept } from "./ux/kept";
import type { Dialog, Happening, Ux } from "./ux/machine";
import { dialogWords, menuWords, soundWords, type Tally } from "./ux/words";

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T, game = el("game");
const scenarioIds = [undefined, ...fixtureIds.filter(id => !fixtureOf(id).unlisted)];
const labelOf = (id: string | undefined) => fixtureOf(scenarioIds.find(known => known === id)).label;

// The title, the menu over a run and the dialogs. They show what the state
// machine says (src/ux), and tell it what was pressed.
export class Menus {
  private readonly buttons = { action: el<HTMLButtonElement>("action"), "new-run": el<HTMLButtonElement>("new-run"), together: el<HTMLButtonElement>("together"), "main-menu": el<HTMLButtonElement>("main-menu") };
  private readonly pause = el<HTMLButtonElement>("pause");
  private readonly dialogs = { scenes: el<HTMLDialogElement>("scenario-dialog"), replace: el<HTMLDialogElement>("replace-run"), settings: el<HTMLDialogElement>("settings") };
  private encyclopedia?: Encyclopedia;
  private now?: Ux;
  private shown?: string;

  constructor(private readonly tell: (now: Happening) => void, private readonly sound: GameSound) {
    const { dialogs } = this;
    this.pause.onclick = () => tell({ k: "back" });
    el("encyclopedia-open").onclick = () => tell({ k: "encyclopedia" });
    el("settings-open").onclick = () => tell({ k: "settings" });
    el("cancel-scenario").onclick = () => tell({ k: "close" });
    // The browser closes a dialog by itself: with Escape, or with one of its buttons.
    for (const [is, dialog] of Object.entries(dialogs) as [Dialog["is"], HTMLDialogElement][]) {
      dialog.onkeydown = e => e.stopPropagation();
      dialog.onclose = () => { if (this.now?.dialog?.is === is) tell({ k: dialog.returnValue === "replace" ? "replace" : "close" }); };
    }
    if (devFixtures) for (const scene of scenarioIds) {
      const button = document.createElement("button");
      button.textContent = labelOf(scene);
      button.onclick = () => tell({ k: "pick", scene, named: scene && labelOf(scene) });
      el("scenario-options").append(button);
    }
    this.wireSettings();
  }

  show(ux: Ux, kept: Kept, tally: Tally) {
    const before = this.now, { mode, menu } = look(ux, kept), { action } = this.buttons, paused = mode === "paused";
    this.now = ux;
    game.dataset.mode = mode;
    game.toggleAttribute("data-company", !!menu && ["paused-together", "menu", "leaving", "both-fallen", "fallen-together"].includes(menu.is));
    el("overlay").hidden = !menu;
    this.pause.disabled = mode !== "playing" && !paused;
    this.pause.textContent = paused ? "▷" : "Ⅱ";
    this.pause.setAttribute("aria-label", paused ? "Resume game" : "Pause game");
    if (menu) {
      const words = menuWords(menu.is, ux, kept, tally);
      this.put(document.querySelector("h1")!, words.heading);
      // While it loads, and if that fails, the page itself says so there.
      this.put(el("subtitle"), words.line);
      this.lay("action", menu.ways, words.go);
      this.lay("new-run", menu.ways, words.fresh);
      this.lay("together", menu.ways, "Co-op");
      this.lay("main-menu", menu.ways, words.leave);
      if (menu.is === "leaving" && this.shown !== "leaving") action.focus();
    } else if (this.shown) action.blur();
    this.shown = menu?.is;
    this.showSound(ux.sound);
    if (ux.dialog !== before?.dialog) this.open(ux, kept, tally);
  }
  private put(node: HTMLElement, text: string) { if (node.textContent !== text) node.textContent = text; }
  private lay(id: keyof Menus["buttons"], ways: readonly Way[], label: string) {
    const button = this.buttons[id], way = ways.find(way => way.id === id);
    button.hidden = !way;
    this.put(button, label);
    button.onclick = way ? () => this.tell(way.says) : null;
  }

  // ---- The dialogs
  private open(ux: Ux, kept: Kept, tally: Tally) {
    const { dialogs } = this, { dialog } = ux;
    for (const [is, node] of Object.entries(dialogs)) if (node.open && dialog?.is !== is) node.close();
    if (dialog?.is !== "encyclopedia") this.encyclopedia?.dialog.close();
    switch (dialog?.is) {
      case "scenes":
        // The one that the page is on, whether it was picked or came with the address.
        for (const [i, button] of el("scenario-options").querySelectorAll("button").entries()) {
          button.autofocus = scenarioIds[i] === ux.scene;
          button.setAttribute("aria-current", String(button.autofocus));
        }
        break;
      case "replace": {
        const { heading, line, confirm } = dialogWords(ux, kept, tally)!;
        this.put(el("replace-title"), heading);
        this.put(el("replace-message"), line);
        this.put(el("confirm-new"), confirm);
        dialogs.replace.returnValue = "cancel";
        break;
      }
      case "encyclopedia": void this.read(dialog.entry); return;
      case undefined: return;
    }
    if (!dialogs[dialog!.is as keyof typeof dialogs].open) dialogs[dialog!.is as keyof typeof dialogs].showModal();
  }
  // Its pages are fetched when somebody first wants to read them.
  private async read(entry: string | undefined) {
    try {
      const { Encyclopedia } = await import("./encyclopedia/view");
      if (!this.encyclopedia) {
        this.encyclopedia = new Encyclopedia(entry => this.tell({ k: "turn", entry }));
        this.encyclopedia.dialog.addEventListener("close", () => { if (this.now?.dialog?.is === "encyclopedia") this.tell({ k: "close" }); });
      }
    } catch (error) {
      console.error(error);
      this.tell({ k: "close" });
      return;
    }
    // They may have thought better of it meanwhile.
    const { dialog } = this.now!;
    if (dialog?.is === "encyclopedia") this.encyclopedia.open(dialog.entry ?? entry);
  }

  // ---- Sound and settings
  private showSound(now: Ux["sound"]) {
    const toggle = el("sound-toggle");
    this.put(toggle, soundWords(now));
    if (now === "on" || now === "off") {
      toggle.setAttribute("aria-label", "Game sound");
      toggle.setAttribute("aria-pressed", String(now === "on"));
    } else for (const name of ["aria-pressed", "aria-label"]) toggle.removeAttribute(name);
  }
  // Whether the browser lets anything be heard yet is for the browser to say.
  hear() {
    const { sound } = this, waits = sound.score && sound.volume.music && sound.volume.game ? "music waits" : "sound waits";
    this.tell({ k: "heard", sound: sound.awaitingPlayback ? waits : sound.enabled ? "on" : "off" });
  }
  private wireSettings() {
    const { sound, dialogs: { settings } } = this, toggle = el("sound-toggle");
    sound.onPlaybackChange = () => this.hear();
    toggle.onclick = () => { this.tell({ k: "sound" }); this.hear(); };
    const air = el<HTMLInputElement>("creature-air");
    air.checked = sound.creatureAirEnabled;
    air.onchange = () => sound.setCreatureAir(air.checked);
    for (const channel of ["game", "effects", "music"] as const) {
      const control = el<HTMLInputElement>("volume-" + channel);
      const output = settings.querySelector(`output[for="${control.id}"]`) as HTMLOutputElement;
      control.value = String(sound.volume[channel]);
      output.value = control.value + "%";
      control.oninput = () => {
        sound.setVolume(channel, control.valueAsNumber);
        output.value = control.value + "%";
      };
    }
    // The sound button handles its own click. Unlocking on pointerdown there
    // would turn the same tap into a mute when the click reaches the button.
    onAudioInput(event => { if (event.target !== toggle) sound.unlock(); });
  }
}
