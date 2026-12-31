import type { Encyclopedia } from "./encyclopedia/view";
import { onAudioInput } from "./audioStart";
import type { Checkpoint } from "./checkpoint";
import type { GameSound } from "./gameSound";
import { fixtureIds, fixtureOf, type FixtureId } from "./rules/fixtures";
import { devFixtures, query } from "./study";
import { romans } from "./view/hud";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const title = document.title, scenarioIds = [undefined, ...fixtureIds.filter(id => !fixtureOf(id).unlisted)];

// What the page is doing. Online, the fight goes on behind a pause.
export type Mode = "ready" | "menu" | "playing" | "paused" | "dying" | "dead";

export interface Occasion {
  mode: Mode;
  // How the run stands, for under the title.
  tally: string;
  // The run that waits behind the title.
  saved?: Checkpoint;
  // Who fights beside the player, in a run for two.
  partner?: "friend" | "partner" | "companion";
}
interface Actions {
  launch(): void;
  toggle(): void;
  leave(): void;
  // Somebody picked what to play, and meant it.
  start(scenario: FixtureId | undefined): void;
}

// The title, the pause menu and the dialogs, which know the game only by what
// they are told.
export class Menus {
  private readonly action = el("action") as HTMLButtonElement;
  private readonly pause = el("pause") as HTMLButtonElement;
  private readonly scenarios = el("scenario-dialog") as HTMLDialogElement;
  private readonly replacing = el("replace-run") as HTMLDialogElement;
  private readonly settings = el("settings") as HTMLDialogElement;
  private encyclopedia?: Encyclopedia;
  // A link to one entry leads straight to it.
  private asked = query.get("entry");
  private occasion?: Occasion;
  private pending?: { scenario: FixtureId | undefined };
  // The player wants to leave somebody, and has been asked if they mean it.
  private leaving = false;
  // Which one is being played now.
  scenario?: FixtureId;

  constructor(private readonly actions: Actions, sound: GameSound) {
    const { action, pause, scenarios, replacing, settings } = this;
    action.onclick = actions.launch;
    pause.onclick = actions.toggle;
    el("main-menu").onclick = () => {
      if (!this.online || this.occasion?.mode !== "paused" || this.leaving) { actions.leave(); return; }
      this.leaving = true;
      this.write();
      action.focus();
    };
    el("new-run").onclick = () => this.askForNew();
    el("cancel-scenario").onclick = () => scenarios.close();
    for (const dialog of [scenarios, replacing, settings]) dialog.onkeydown = e => e.stopPropagation();
    replacing.onclose = () => {
      const { pending } = this;
      this.pending = undefined;
      if (replacing.returnValue === "replace" && pending && this.midway) actions.start(pending.scenario);
    };
    if (devFixtures) for (const scenario of scenarioIds) {
      const button = document.createElement("button");
      button.textContent = fixtureOf(scenario).label;
      button.onclick = () => {
        scenarios.close();
        this.choose(scenario);
      };
      el("scenario-options").append(button);
    }
    this.wireSettings(sound);
    el("encyclopedia-open").onclick = () => void this.openEncyclopedia();
  }
  private async openEncyclopedia(entry?: string | null) {
    const { Encyclopedia } = await import("./encyclopedia/view");
    if (this.occasion?.mode === "playing" || (!entry && this.busy)) return;
    this.encyclopedia ??= new Encyclopedia();
    this.encyclopedia.open(entry);
  }
  // Something else is asking for the player's attention.
  get busy() { return !!game.dataset.boot || this.replacing.open || this.scenarios.open || this.settings.open || !!this.encyclopedia?.dialog.open; }
  private get midway() { const mode = this.occasion?.mode; return mode === "menu" || mode === "paused"; }
  private get online() { const partner = this.occasion?.partner; return !!partner && partner !== "companion"; }
  // One step back inside the menu, if there is one.
  back() {
    const { leaving } = this;
    this.leaving = false;
    if (leaving) this.write();
    return leaving;
  }

  // ---- Choosing what to play
  askForNew() {
    if (!devFixtures) { this.choose(this.scenario); return; }
    for (const [i, button] of el("scenario-options").querySelectorAll("button").entries())
      button.autofocus = scenarioIds[i] === this.scenario;
    this.scenarios.showModal();
  }
  private choose(scenario: FixtureId | undefined) {
    // A run with the companion waits in the clearing until another one begins.
    if (!this.midway || scenario === "co-op" && this.scenario === scenario) { this.actions.start(scenario); return; }
    this.pending = { scenario };
    el("replace-message").textContent = "Starting " + (scenario ? "the " + fixtureOf(scenario).label + " fixture" : "a new game") +
      " will overwrite your current run on " + this.occasion!.tally.split(" · ")[0].replace("Wave", "wave") + ".";
    this.replacing.returnValue = "cancel";
    this.replacing.showModal();
  }

  // ---- What stands on the page
  show(occasion: Occasion) {
    this.occasion = occasion;
    this.leaving = false;
    const { mode, partner, saved } = occasion, { action, pause } = this;
    game.dataset.mode = mode;
    game.toggleAttribute("data-company", !!partner && (mode === "paused" || mode === "dead"));
    action.disabled = false;
    if (this.asked && mode === "ready") void this.openEncyclopedia(this.asked);
    this.asked = null;
    const newRun = el("new-run");
    newRun.hidden = mode !== "menu" && !saved && !(devFixtures && mode === "paused" && !partner);
    newRun.textContent = mode === "paused" ? "Restart scenario" : "New game";
    el("main-menu").hidden = mode !== "paused" && mode !== "dead";
    el("overlay").hidden = mode === "playing" || mode === "dying";
    pause.disabled = mode !== "playing" && mode !== "paused";
    pause.textContent = mode === "paused" ? "▷" : "Ⅱ";
    pause.setAttribute("aria-label", mode === "paused" ? "Resume game" : "Pause game");
    if (mode === "playing" || mode === "dying") action.blur();
    else this.write();
  }
  private write() {
    const { action, leaving, online } = this, { mode, tally, saved, partner } = this.occasion!, paused = mode === "paused";
    const put = (heading: string, line: string, go: string, leave = "Main menu") => {
      document.querySelector("h1")!.textContent = heading;
      this.say(line);
      action.textContent = go;
      el("main-menu").textContent = leave;
    };
    if (mode === "dead" && partner) put("You have both fallen", tally, "Play again?", "Choose someone else");
    else if (mode === "dead") put(title, tally, "Play again?");
    else if (mode === "menu") put(title, tally, "Continue");
    else if (mode === "ready") put(title, saved ? "Wave " + romans(saved.wave) + " · " + saved.kills + " slain" : "", saved ? "Continue" : "New game");
    else if (leaving) put(`Leave your ${partner}?`, "You can come back for as long as they fight on.", "Stay", "Leave");
    else if (paused && online) put("Menu", "The fight goes on while this is open.", "Resume", "Leave the run");
    else if (paused && partner) put("Paused", tally, "Resume", "Leave the run");
    else put(title + " paused", tally, "Resume game");
  }
  say(text: string) { const line = el("subtitle"); if (line.textContent !== text) line.textContent = text; }
  // Both players have fallen, and it takes the two of them to go again.
  rematch({ note, waiting }: { note?: string; waiting: boolean }) {
    this.say(note ?? this.occasion!.tally);
    this.action.disabled = waiting;
  }

  // ---- Sound and settings
  private wireSettings(sound: GameSound) {
    const { settings } = this, toggle = el("sound-toggle") as HTMLButtonElement;
    const showPreference = () => {
      if (sound.awaitingPlayback) {
        toggle.textContent = sound.score && sound.volume.music && sound.volume.game ? "Play music" : "Play sound";
        toggle.removeAttribute("aria-pressed");
        toggle.removeAttribute("aria-label");
        return;
      }
      toggle.textContent = sound.enabled ? "Sound on" : "Sound off";
      toggle.setAttribute("aria-label", "Game sound");
      toggle.setAttribute("aria-pressed", String(sound.enabled));
    };
    sound.onPlaybackChange = showPreference;
    toggle.onclick = () => {
      if (sound.awaitingPlayback) sound.unlock();
      else sound.toggle();
      showPreference();
    };
    showPreference();
    el("settings-open").onclick = () => settings.showModal();
    const air = el("creature-air") as HTMLInputElement;
    air.checked = sound.creatureAirEnabled;
    air.onchange = () => sound.setCreatureAir(air.checked);
    for (const channel of ["game", "effects", "music"] as const) {
      const control = el("volume-" + channel) as HTMLInputElement;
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
