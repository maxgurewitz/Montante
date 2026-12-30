import { PartnerVitals } from "../coopView";
import { bombCooldown } from "../cinderBombs";
import { liftSelectable } from "../keeperVisit";
import { centipedeHealth, centipedeLives, centipedeMaximum } from "../rules/centipede";
import { grizzlyHealth, grizzlyLives, grizzlyMaximum, grizzlyWalksIn } from "../rules/grizzly";
import { chimeraHealth, chimeraLives, chimeraMaximum } from "../rules/chimera";
import { missing } from "../rules/columns";
import type { Entity } from "../rules/ecs";
import { healthOf, isHere, liftOf, maxHealth, owns } from "../rules/fighter";
import { reviveReach } from "../rules/harm";
import { held } from "../rules/presence";
import { arena, Away, BombBelt, Downed, Drawing, Gloves, GiftWalk, Lift, Position, Run, Wave, Whirling } from "../rules/schema";
import { now } from "../rules/time";
import { pistolStats } from "../wheellock";
import { glovesRemaining, whirlwindCooldown } from "../whirlwind";
import type { FighterView } from "./fighterView";
import type { Stage } from "./stage";

const el = (id: string) => document.getElementById(id)!, game = el("game");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function romans(n: number) {
  let s = "";
  for (const [v, r] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"],
    [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) while (n >= v) { s += r; n -= v; }
  return s;
}
const put = (node: HTMLElement, text: string) => { if (node.textContent !== text) node.textContent = text; };

// How things stand between this player and the rest of the room.
export interface Company {
  name: string;
  // This browser has lost the room.
  offline?: boolean;
}

// The numbers and rings around the picture. It is told nothing: each frame it
// reads the game and changes only what is different.
export class Hud {
  private health = NaN;
  private kills = NaN;
  private wave = NaN;
  private cloaked = false;
  // The partner was in the fight a moment ago, and leaving it is news for a while.
  private joined = false;
  private leftUntil = -Infinity;
  private readonly label = el("health");
  private readonly fill = el("fill");
  private readonly partner = new PartnerVitals();
  private readonly notice = el("coop-notice");
  private entrance?: Animation;
  constructor(private readonly stage: Stage) {}

  // The opponent whose life the bar at the bottom shows.
  get boss() {
    if (centipedeLives()) return { name: "The Contankerous Centipede", health: centipedeHealth(), maximum: centipedeMaximum() };
    if (chimeraLives()) return { name: "The Hollow Chimera", health: chimeraHealth(), maximum: chimeraMaximum() };
    if (grizzlyLives() && !grizzlyWalksIn()) return { name: "The Keening Grizzly", health: grizzlyHealth(), maximum: grizzlyMaximum() };
  }
  // What a recording writes over the picture.
  get summary() {
    return { health: this.health || 0, maximum: maxHealth, wave: romans(Math.max(1, this.wave || 1)), kills: this.kills || 0, boss: this.boss };
  }
  get tally() { return "Wave " + romans(Math.max(1, Wave.number[arena])) + " · " + Run.kills[arena] + " slain"; }

  draw(me: Entity, locked: boolean) {
    const kills = Run.kills[arena], wave = Wave.number[arena], { stage: { flash, sound } } = this;
    this.drawHealth(healthOf(me));
    if (kills !== this.kills) put(el("kills"), String(this.kills = kills).padStart(2, "0"));
    this.wave = wave;
    const { boss } = this;
    el("boss-hud").hidden = !boss;
    el("orbit-hint").hidden = locked;
    if (boss) {
      put(el("boss-name"), boss.name);
      const meter = el("boss-meter");
      meter.setAttribute("aria-valuemax", String(boss.maximum));
      meter.setAttribute("aria-valuenow", String(boss.health));
      el("boss-health").style.transform = `scaleX(${boss.health / boss.maximum})`;
    }
    this.drawCharges(me);
    const cloaked = owns(me, "feather-cloak");
    if (cloaked !== this.cloaked) {
      this.cloaked = cloaked;
      sound.setCloak(cloaked);
      el("cloak-hint").hidden = !cloaked;
    }
    el("impact").style.opacity = String(flash);
  }
  private drawHealth(health: number) {
    if (health === this.health) return;
    // A blow slides the bar. A refill is drawn at the pace of the game itself.
    this.fill.style.transitionDuration = health < this.health ? "" : "0s";
    this.health = health;
    const shown = health > 0 ? Math.max(1, Math.floor(health)) : 0;
    put(this.label, shown + " / " + maxHealth);
    this.fill.parentElement!.setAttribute("aria-valuenow", String(shown));
    this.fill.style.transform = `scaleX(${health / maxHealth})`;
  }

  // ---- The rings that fill as a gift gets ready again
  private readonly rings = { bombs: el("bomb-charge"), whirlwind: el("whirlwind-charge"), pistol: el("pistol-charge") };
  private readonly fills = { bombs: "--bomb-fill", whirlwind: "--whirl-fill", pistol: "--pistol-fill" };
  private drawCharges(f: Entity) {
    const drawing = Drawing.has(f) && !Drawing.released[f] && Drawing.drawAt[f] < Infinity;
    this.ring("bombs", BombBelt.has(f) ? BombBelt.readyAt[f] - now : undefined, bombCooldown);
    this.ring("whirlwind", Gloves.has(f) ? glovesRemaining(Gloves, f, now) : undefined, whirlwindCooldown, Whirling.has(f));
    this.ring("pistol", drawing ? Math.max(0, Drawing.drawAt[f] - now) : undefined, pistolStats.holdSeconds);
  }
  private ring(key: keyof typeof this.rings, remaining: number | undefined, duration: number, active = false) {
    const before = game.dataset[key], fill = this.fills[key];
    if (remaining === undefined) {
      if (!before) return;
      delete game.dataset[key];
      game.style.removeProperty(fill);
      return;
    }
    const state = active || remaining > 0 ? "charging" : "ready";
    if (state === "ready" && before === state) return;
    if (before !== state) game.dataset[key] = state;
    game.style.setProperty(fill, (active ? 0 : 1 - Math.min(1, Math.max(0, remaining) / duration)) + "turn");
    const ring = this.rings[key];
    const label = active ? "In use" : remaining <= 0 ? "Ready" : key === "pistol" ? "Preparing shot" : "Recharging";
    if (ring.ariaLabel !== label) ring.ariaLabel = label;
    if (before === "charging" && state === "ready" && game.dataset.controls === "desktop" && !reducedMotion.matches)
      ring.animate([{ filter: "brightness(1)" }, { filter: "brightness(1.45)", offset: .3 }, { filter: "brightness(1)" }],
        { duration: 420, easing: "ease-out" });
  }

  // ---- A wave is announced across the top of the picture
  announce(wave: number) {
    const label = el("wave");
    label.textContent = "Wave " + romans(wave);
    this.entrance?.cancel();
    this.entrance = label.parentElement!.animate([
      { opacity: 0, easing: "ease-in-out" }, { opacity: 1, offset: .30 }, { opacity: 1, offset: .60, easing: "ease-in-out" }, { opacity: 0 },
    ], 5000);
  }
  hush() { this.entrance?.cancel(); }

  // ---- The partner
  drawPartner(me: Entity, mate: { f: Entity; view: FighterView } | undefined, company: Company, gathering: boolean) {
    const { name } = company, playing = Run.stage.of(arena) === "playing";
    this.partner.update(!mate || gathering || !playing || !isHere(mate.f) ? undefined : { name, health: healthOf(mate.f), down: Downed.has(mate.f),
      revival: Downed.has(mate.f) ? Downed.revival[mate.f] : 0, away: Away.has(mate.f), livery: mate.view.livery });
    this.say(company.offline ? "Connection lost. Reconnecting…" : playing && !gathering && mate ? this.news(me, mate.f, company) : "");
  }
  private news(me: Entity, mate: Entity, { name }: Company) {
    const both = isHere(mate), down = Downed.has(me);
    if (this.joined && !both) this.leftUntil = this.stage.clock + 8;
    this.joined = both;
    if (!isHere(me)) return "The fight is under way. You join when the next wave begins.";
    if (held()) return "Waiting for " + name + " to reconnect…";
    if (!both) return this.stage.clock < this.leftUntil ? name + " has left. They can return when the next wave begins." : "";
    if (Away.has(mate) && !down) return name + " lost connection. Reconnecting…";
    if (down) return Downed.revival[me] > .02 ? "Hold on…" : "You’re down. " + name + " can revive you by standing close.";
    if (Downed.has(mate)) return Position.at(me).distanceTo(Position.at(mate)) < reviveReach ? "Stay close…" : "Stand beside " + name + " to revive them.";
    const hurryAt = Wave.hurryAt[arena], seconds = missing(hurryAt) ? Infinity : Math.ceil(hurryAt - now), visit = liftOf(me);
    if (seconds > 25) return "";
    return Lift.has(visit) && liftSelectable(Lift, visit) && !GiftWalk.has(me) ? name + " has chosen. The keeper leaves in " + seconds + "."
      : name + " is still choosing · " + seconds;
  }
  private say(text: string) {
    this.notice.hidden = !text;
    put(this.notice, text);
  }
  clear() {
    this.health = NaN;
    this.joined = false;
    this.leftUntil = -Infinity;
    this.partner.update(undefined);
    this.say("");
    el("impact").style.opacity = "0";
  }
}
