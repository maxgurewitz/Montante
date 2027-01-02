import "./encyclopedia.css";
import { type Entry, hasControls, howTo, kindNames, shown, type EntryKind, type Scheme } from "./entries";
import { Overlay } from "./overlay";
import type { Track } from "./track";

// The recordings lie beside the page (see tools/encyclopedia/record.mjs).
const clip = (id: string, ending: string) => new URL(__PUBLIC__ + "encyclopedia/" + id + ending, document.baseURI).href;
const game = document.getElementById("game")!;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}
function press(text: string, act: () => void) {
  const button = make("button", "", text);
  button.type = "button";
  button.onclick = act;
  return button;
}

// It shows the entry that it is told to, and says which one the player turns to.
export class Encyclopedia {
  readonly dialog = make("dialog", "game-dialog");
  private readonly list = make("nav");
  private readonly article = make("article");
  private readonly name = make("h3");
  private readonly about = make("p");
  private readonly how = make("p", "how");
  private readonly screen = make("div", "screen");
  private readonly video = make("video");
  private readonly hands = make("canvas");
  private readonly missing = make("p", "missing", "The recording for this entry isn’t ready yet.");
  private readonly schemes = make("div", "schemes");
  private readonly overlay = new Overlay(this.hands);
  private readonly tabs = new Map<string, HTMLButtonElement>();
  private readonly groups = new Map<EntryKind, { tab: HTMLButtonElement; section: HTMLElement }>();
  private scheme: Scheme = "desktop";
  private entry: Entry = shown[0];
  private track?: Track;
  private film = "";
  private wait?: AbortController;
  private frame = 0;

  constructor(private readonly turn: (entry: string) => void) {
    const { dialog, list, article, video, screen, hands, missing, schemes, name, about, how } = this;
    dialog.id = "encyclopedia";
    const title = make("h2", "", "Encyclopedia");
    title.id = "encyclopedia-title";
    dialog.setAttribute("aria-labelledby", title.id);
    list.setAttribute("aria-label", "Entries");
    const kinds = make("div", "kinds");
    kinds.setAttribute("role", "group");
    kinds.setAttribute("aria-label", "Kinds of entries");
    list.append(kinds);
    for (const kind of Object.keys(kindNames) as EntryKind[]) {
      const group = make("section"), kindTab = press(kindNames[kind], () => {
        if (this.entry.kind !== kind) turn(shown.find(entry => entry.kind === kind)!.id);
      });
      this.groups.set(kind, { tab: kindTab, section: group });
      kinds.append(kindTab);
      for (const entry of shown) if (entry.kind === kind) {
        const tab = press(entry.name, () => turn(entry.id));
        this.tabs.set(entry.id, tab);
        group.append(tab);
      }
      list.append(group);
    }
    Object.assign(video, { muted: true, loop: true, playsInline: true, preload: "auto" });
    // Tapping the picture stops it, to look at the hands.
    screen.onclick = () => { if (video.paused) void video.play().catch(() => {}); else video.pause(); };
    video.onerror = () => this.fail();
    screen.append(video, hands, missing);
    schemes.setAttribute("role", "group");
    schemes.setAttribute("aria-label", "Show controls for");
    for (const [scheme, label] of [["desktop", "Mouse and keys"], ["touch", "Touch"]] as const) {
      const button = press(label, () => this.choose(scheme));
      button.dataset.scheme = scheme;
      schemes.append(button);
    }
    article.append(name, screen, schemes, how, about);
    const pages = make("div", "pages"), actions = make("div", "menu-actions");
    pages.append(list, article);
    actions.append(press("Done", () => dialog.close()));
    dialog.append(title, pages, actions);
    dialog.onkeydown = e => e.stopPropagation();
    // This comes a little late, and the book may be open again by then.
    dialog.addEventListener("close", () => { if (!dialog.open) this.stop(); });
    game.append(dialog);
  }

  // Without a name it goes on where the player last stopped reading.
  open(id: string | undefined) {
    const entry = shown.find(e => e.id === id) ?? this.entry, opens = !this.dialog.open;
    if (opens) {
      this.dialog.showModal();
      this.choose(game.dataset.controls === "touch" ? "touch" : "desktop");
    }
    if (opens || entry !== this.entry) this.show(entry);
    if (opens) this.tabs.get(entry.id)!.focus();
    if (entry.id !== id) this.turn(entry.id);
  }

  private show(entry: Entry) {
    this.entry = entry;
    for (const [id, tab] of this.tabs) tab.setAttribute("aria-current", String(id === entry.id));
    for (const [kind, { tab, section }] of this.groups) {
      tab.setAttribute("aria-pressed", String(kind === entry.kind));
      section.hidden = kind !== entry.kind;
    }
    this.tabs.get(entry.id)!.scrollIntoView({ block: "nearest", inline: "nearest" });
    // The book prints other ornaments for each kind, and for each boss.
    Object.assign(this.name.closest("dialog")!.dataset, { kind: entry.kind, entry: entry.id });
    this.name.textContent = entry.name;
    this.about.textContent = entry.about;
    this.how.textContent = howTo(entry, this.scheme);
    this.schemes.hidden = !hasControls(entry);
    void this.load(entry);
  }
  private choose(scheme: Scheme) {
    this.scheme = scheme;
    for (const button of this.schemes.querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.scheme === scheme));
    this.how.textContent = howTo(this.entry, scheme);
  }

  private async load(entry: Entry) {
    const { video, overlay, screen } = this;
    screen.removeAttribute("data-missing");
    this.putAway();
    overlay.clear();
    video.poster = clip(entry.id, ".jpg");
    // Whoever turns the page or closes the book has no more use for it.
    const { signal } = this.wait = new AbortController();
    const get = async (ending: string) => {
      const reply = await fetch(clip(entry.id, ending), { signal });
      if (!reply.ok) throw Error(String(reply.status));
      return reply;
    };
    try {
      const track = await (await get(".json")).json() as Track;
      // A new address each time the recording changes. It comes whole, as
      // Safari asks for a film in pieces, shows nothing if it gets more than
      // that, and not every host cuts files up.
      const film = await (await get(".mp4?" + track.source)).blob();
      if (signal.aborted) return;
      this.track = track;
      video.src = this.film = URL.createObjectURL(film);
      if (!calm.matches) await video.play().catch(() => {});
    } catch { if (!signal.aborted) this.fail(); }
    if (signal.aborted) return;
    cancelAnimationFrame(this.frame);
    if (this.dialog.open) this.draw();
  }
  private fail() {
    if (!this.dialog.open) return;
    this.track = undefined;
    this.overlay.clear();
    this.screen.setAttribute("data-missing", "");
  }
  private readonly draw = () => {
    this.frame = requestAnimationFrame(this.draw);
    if (this.track && hasControls(this.entry)) this.overlay.draw(this.track, this.video.currentTime, this.scheme);
  };
  private stop() {
    cancelAnimationFrame(this.frame);
    this.putAway();
  }
  private putAway() {
    this.wait?.abort();
    this.track = undefined;
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    URL.revokeObjectURL(this.film);
  }
}
