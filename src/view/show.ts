import { MathUtils, type Object3D, Triangle, type Vector3 } from "three";
import type { Undo } from "../cueLog";
import { Beacon, fairyLight, Vigil } from "../fairyLight";
import type { Hands } from "../hands";
import type { HeatHaze } from "../heatHaze";
import { killFlash } from "../killFlash";
import type { Input } from "../rules/input";
import { recallCyclops, showCyclops } from "../rules/cyclops";
import { recallCentipede, showCentipede } from "../rules/centipede";
import { recallChimera, showChimera } from "../rules/chimera";
import { recallGrizzly, showGrizzly } from "../rules/grizzly";
import { watchPoses } from "../rules/posing";
import { arena, Away, chimera, Downed, fighterAt, grizzly, GrizzlyMind, Hound, Mind, Position, Runner, seatOf, Study, Wave, type Seat } from "../rules/schema";
import { now } from "../rules/time";
import type { CueName, Effects } from "../rules/effects";
import { partnersPlace, ringClosed } from "../rules/gathering";
import { everyFighter, isHere, isStanding, recallStance } from "../rules/fighter";
import type { Entity } from "../rules/ecs";
import type { Controls } from "../input";
import type { Checkpoint } from "../checkpoint";
import type { Screen } from "../session";
import type { AirWake } from "../airWake";
import { FieldView } from "./fieldView";
import { FighterView, type Moment } from "./fighterView";
import type { Guide } from "./guide";
import type { Hud } from "./hud";
import { LiftView } from "./liftView";
import { Remains, Sweeps } from "./remains";
import type { Stage } from "./stage";

// Everything on the page that a cue can touch.
type Handlers = { [K in CueName]: (...args: Parameters<Effects[K]>) => Undo | void };
// These need nothing but the enemies and the ground.
const fieldCues = ["enemyActs", "enemyWarns", "enemyStrikes", "enemyLooses", "enemyStep", "enemyBrakes", "enemyLands", "enemyStomps", "enemyHit",
  "enemyWounded", "enemyKilled", "shotLanded", "acidEmitted", "acidSplashed", "chimeraPaw", "chimeraAttack", "chimeraRoar", "chimeraFell",
  "grizzlyPaw", "grizzlyAttack", "grizzlyMaul", "grizzlyQuake", "grizzlyOak", "grizzlyFell",
  "centipedeSound", "centipedeCry", "centipedeDirt", "centipedeCrawl", "centipedeStep", "centipedeSpill", "centipedeSevered",
  "cyclopsVoice", "cyclopsStep", "cyclopsWhoosh", "cyclopsImpact", "cyclopsCaught", "cyclopsThrew", "cyclopsPried",
] as const satisfies readonly CueName[];
type FieldCue = typeof fieldCues[number];

// What only the page can do about the course of a run.
export interface Host {
  checkpoint(stage: Checkpoint["stage"]): void;
  lost(): void;
}

// The game as one player sees and hears it. The rules say what is so, and this
// shows it: it takes the poses of every tick, draws the moment between the
// last two, and answers each cue once.
export class Show implements Screen {
  // The second fighter takes a while to build, and most runs have only one.
  readonly views: FighterView[];
  readonly remains: Remains;
  readonly field: FieldView;
  readonly lifts: LiftView;
  seat: Seat = 0;
  // The player's hands are off the game, as in a menu or a scene.
  handsOff = false;
  // Nothing on the field calls out or shakes the picture any more.
  mourning = false;
  // Where the last boss came down, until a new run.
  bossFellAt?: Vector3;
  private readonly sweeps = new Sweeps((heel, tip, nextHeel, nextTip) =>
    [new Triangle(heel, tip, nextTip), new Triangle(heel, nextTip, nextHeel)]);
  private readonly vigil = new Vigil();
  private readonly beacon = new Beacon();
  // Only where cuts can meet a blow.
  // Seconds since a blade bit into an attack.
  private bitten = Infinity;
  private add<Part extends { mesh: Object3D }>(part: Part) { this.stage.scene.add(part.mesh); return part; }

  constructor(private readonly stage: Stage, private readonly guide: Guide, private readonly hud: Hud, private readonly hands: Hands,
    private readonly controls: Controls, private readonly host: Host) {
    this.views = [new FighterView(stage, 0)];
    const { dirt } = this.views[0];
    this.remains = new Remains(stage, dirt, () => this.mourning);
    this.field = new FieldView(stage, this.views, dirt, this.remains, this.sweeps, who => this.isMine(who));
    this.lifts = new LiftView(stage, this.views, guide.dialogue, () => this.me, gift => hands.push({ k: "take", gift }));
    stage.resolve.bodies = () => this.solid();
  }
  prepareSecond() {
    if (this.views.length < 2) this.views.push(new FighterView(this.stage, 1));
    this.lifts.prepareGhost();
    return this.views[1];
  }
  // Everyone who stands or lies in the clearing.
  private *solid() {
    for (const { figure } of this.views) yield figure.root;
    for (const { fig } of this.field.figures) yield fig.root;
    if (this.field.boss) yield this.field.boss.root;
    for (const { remains } of this.remains.bodies) yield remains;
  }
  // This player's own fighter, once the game has them.
  get me(): Entity | undefined { return this.present(this.seat); }
  get mine() { return this.views[this.seat]; }
  get mate() {
    const f = this.present(1 - this.seat as Seat), view = this.views[1 - this.seat];
    return f && view ? { f, view } : undefined;
  }
  // Where the ally stands, as long as there is one to be seen.
  get ally() { return this.views.find(view => view !== this.mine && view.visible)?.at; }
  private present(seat: Seat) {
    const f = fighterAt(seat);
    return Runner.has(f) ? f : undefined;
  }
  // Everyone with a body in the clearing, even one who is fading out of it.
  private *bodies(): Iterable<[FighterView, Entity]> {
    for (const view of this.views) {
      const f = this.present(view.seat);
      if (f) yield [view, f];
    }
  }
  // Another run begins, in whichever game was entered.
  begin(seat: Seat, fairyToo = true) {
    const { stage, views, lifts, remains, field } = this, shared = everyFighter().length > 1;
    if (seat || shared) this.prepareSecond();
    this.seat = seat;
    this.mourning = false;
    this.bossFellAt = undefined;
    field.clear();
    remains.clear();
    this.sweeps.clear();
    this.vigil.clear();
    this.beacon.clear();
    killFlash.reset();
    stage.shake = stage.quake = stage.flash = 0;
    lifts.seat(seat, shared);
    this.hud.clear();
    this.guide.reset();
    for (const view of views) {
      const f = this.present(view.seat);
      if (f) view.reset(Position.at(f), fairyToo);
      else view.hide();
    }
    this.stage.resolve.fighter = this.mine.torso;
    this.stage.ears.copy(this.mine.at);
    this.stand();
    this.shown();
  }
  // Everyone holds the pose that the rules would find them in.
  private stand() {
    for (const f of everyFighter()) {
      recallStance(f);
      this.views[seatOf(f)].track.forget();
    }
    recallChimera();
    recallCentipede();
    recallCyclops();
    recallGrizzly();
    watchPoses(this.posed);
    showChimera();
    showCentipede();
    showCyclops();
    showGrizzly();
    watchPoses(undefined);
  }
  // The partner has joined a run that is under way.
  private welcome(f: Entity) {
    const view = this.prepareSecond();
    this.lifts.seat(this.seat, true);
    view.reset(Position.at(f));
  }
  // Tell the player which wave this is.
  announce() {
    const number = Wave.number[arena];
    this.hud.announce(number);
    this.guide.wave(number);
  }

  // ---- What the session asks for
  read(): Input { return this.hands.read(this.controls); }
  turn() {
    for (const view of this.views) view.turn();
    this.field.turn();
  }
  again() {
    for (const view of this.views) view.again();
    this.field.again();
  }
  readonly posed: Screen["posed"] = (e, bones) => this.field.posed(e, bones);
  shown() {
    for (const f of everyFighter()) {
      if (!this.views[seatOf(f)]?.present) this.welcome(f);
      this.views[seatOf(f)].take(f);
    }
    this.field.shown();
  }
  readonly play: Screen["play"] = (name, args) => {
    const handler = this.handlers[name] as (...args: readonly unknown[]) => Undo | void;
    return handler(...args);
  };

  // ---- A frame
  draw(moment: Moment) {
    const { dt } = moment, { stage, mourning } = this;
    for (const [view, f] of this.bodies()) view.draw(f, moment);
    this.remains.age(dt);
    this.field.draw(moment, !mourning && !this.handsOff);
    stage.flash = Math.max(0, stage.flash - dt * 1.8);
    stage.shake = Math.max(0, stage.shake - dt * .55);
    stage.quake = Math.max(0, stage.quake - dt * 1.25);
    this.lifts.draw(everyFighter(), moment);
    stage.ears.copy(this.mine.at);
  }
  // How fast time goes after this many more seconds. It all but stops as the steel
  // catches, and then it runs on again.
  tempo(elapsed: number) {
    this.bitten += elapsed;
    const held = .085, back = .16;
    return .06 + .94 * MathUtils.smoothstep(this.bitten, held, held + back);
  }
  // The fairies fly by the camera's side of things, after it has moved.
  // How far the ring around the partner's place has closed on this screen.
  private ring = 0;
  drawFairies(dt: number, { around, watch = true, gathering = false }: { around?: Vector3; watch?: boolean; gathering?: boolean } = {}) {
    for (const [view, f] of this.bodies()) view.fly(f, dt, view === this.mine ? around : undefined);
    const fallen = watch && this.views.length > 1 ? everyFighter().find(f => Downed.has(f) && isHere(f)) : undefined;
    // Before a run for two, the same light marks where the partner will stand.
    const wanted = gathering ? ringClosed() : 0;
    this.ring = gathering ? this.ring + MathUtils.clamp(wanted - this.ring, -3 * dt, 3 * dt) : 0;
    if (gathering) this.vigil.update(dt, true, partnersPlace, this.ring, true);
    else this.vigil.update(dt, !!fallen, fallen ? this.view(fallen).at : this.mine.at, fallen ? Downed.revival[fallen] : 0, !!fallen && seatOf(fallen) === 1);
    const mate = watch ? this.mate : undefined;
    this.beacon.update(dt, this.stage.camera, this.mine.at, mate && isHere(mate.f)
      ? { at: mate.view.at, amber: mate.view.fairy.amber, down: Downed.has(mate.f), away: Away.has(mate.f) } : undefined);
    for (const view of this.views) view.light();
    if (this.views.length < 2) fairyLight.value.amber.set(0, -1000, 0);
  }
  get wakes(): AirWake[] {
    const { shots, lionWake } = this.field;
    return [...this.mine.wakes, lionWake.air, ...shots.arrowWakes, ...this.views.flatMap(view => view === this.mine ? [] : view.wakes)];
  }
  // Everyone in the picture except the player's own fighter.
  get others() { return [...this.field.figures, ...this.views.filter(view => view !== this.mine && view.visible).map(({ figure }) => ({ fig: figure }))]; }
  // The dogs, for the shadows.
  get hounds() { return this.views.flatMap(({ kit: { hound } }) => hound?.root.visible ? [hound.model] : []); }
  heat(heat: HeatHaze) {
    for (const { steam, wokenFor, wokenAt } of this.views) {
      steam?.heat(heat, this.stage.clock);
      // The light rushes away from the one it woke, and bends the air as it goes.
      const t = wokenFor / .75;
      if (t < 1) heat.pulseAt(wokenAt, 2.7, .06 + .94 * t, .42 * (1 - t));
    }
    this.field.heat(heat);
  }

  // ---- What happened
  view(who: Entity) { return this.views[seatOf(who)]; }
  private isMine(who: Entity) { return seatOf(who) === this.seat; }
  // The player hears themselves, and a partner from where they stand.
  private from(who: Entity) { return this.isMine(who) ? undefined : this.view(who).at; }

  private readonly handlers: Handlers = {
    ...Object.fromEntries(fieldCues.map(name => [name, (...args: unknown[]) =>
      (this.field[name] as (...args: unknown[]) => Undo | void)(...args)])) as unknown as Pick<Handlers, FieldCue>,

    // Fighters
    step: (who, foot, load, at) => this.view(who).step(foot, load, at, Runner.velocity.at(who)),
    catchStep: (who, foot, heading, strength) => { this.view(who).dirt.catchStep(foot, heading, strength); },
    takeoff: (who, foot, forward, travel) => this.view(who).takeoff(foot, forward, travel),
    landed: (who, travel) => this.view(who).landed(travel),
    featherBeat: who => { this.stage.sound.featherBeat(this.view(who).at); },
    windup: who => {
      this.stage.sound.windup(this.from(who));
      this.view(who).dirt.beginCut();
    },
    swing: (who, slam, carry, side) => this.stage.sound.swing(slam, carry, side, this.from(who)),
    blade: (who, heel, tip, nextHeel, nextTip, spin, dt) => {
      this.sweeps.crossed(who, heel, tip, nextHeel, nextTip);
      this.view(who).blade(heel, tip, nextHeel, nextTip, spin, dt);
    },
    slam: (who, at, tip, radius, reach) => this.view(who).slam(at, tip, radius, reach),
    bump: (who, tree, strength) => this.stage.sound.bump(tree, strength, this.from(who)),
    hurt: (who, lost, heavy, launched, from, travel) => {
      this.view(who).hurt(who, lost, from, travel);
      this.stage.sound.hurt(heavy, launched, this.from(who));
      if (!this.isMine(who)) return;
      this.stage.flash = .8;
      this.stage.shakeBy(heavy ? .21 : .12);
    },
    thrown: (who, at, direction) => this.view(who).thrown(at, direction),
    rollPlant: (who, _foot, at) => this.view(who).rollPlant(at),
    down: () => {},
    revived: who => {
      this.view(who).woke();
      this.stage.sound.featherBeat(this.view(who).at);
      if (this.isMine(who)) this.guide.revived();
    },
    shooed: who => { if (this.isMine(who)) this.guide.shooed(); },
    shoved: who => { this.view(who).shoved(); },
    rage: (who, tier, velocity) => {
      this.stage.sound.rage(tier, this.from(who));
      this.view(who).steam?.burst(tier, this.stage.clock, velocity);
    },
    flourish: (who, move, side) => { this.stage.sound.flourish(move === "shoulder" || move === "salute", side, this.from(who)); },
    cutInto: (who, into, past) => {
      if (into) this.field.carried(into, past);
      if (!this.isMine(who)) return;
      this.bitten = 0;
      this.stage.shakeBy(.13);
    },
    pommel: (who, into, at, past) => {
      this.field.carried(into, past, 3.4);
      this.stage.sound.pommel(at);
      if (!this.isMine(who)) return;
      this.bitten = 0;
      this.stage.shakeBy(.10);
    },
    cut: (who, blow, lethal, first) => {
      if (first) this.stage.sound.cut(blow.point, Math.min(1, blow.speed / 16), lethal);
      // The others say themselves whose blood it was.
      if (Mind.has(chimera) || GrizzlyMind.has(grizzly)) this.view(who).stain(blow, lethal);
    },
    attacked: who => { if (this.isMine(who)) this.guide.attacked(); },
    shake: (who, strength) => { if (this.isMine(who)) this.stage.shakeBy(strength); },

    // Their gifts
    bombsThrown: (_who, from) => { this.stage.sound.castBombs(from); },
    bombBurst: (who, slot, at, blast, time) => this.view(who).burst(slot, at, blast, time),
    pistolLost: (_who, at) => this.stage.sound.pistolKnock(at),
    pistolSlipped: (_who, at) => this.stage.sound.pistolScrape(at),
    cocked: (_who, at) => this.stage.sound.lockClick(at),
    shot: (who, muzzle, direction, span) => {
      this.view(who).kit.pistol?.fire(now, muzzle, direction, span);
      this.stage.sound.wheellock(muzzle);
    },
    liftCalled: () => {},
    liftGone: () => {},
    giftChosen: () => {},
    giftDropped: () => {},
    giftTaken: (who, gift) => {
      if (gift === "wheellock") this.stage.sound.prepareWheellock();
      if (gift === "dog-collar") this.stage.sound.hound("yap", Hound.at.at(who), 1, 1, who);
      if (this.isMine(who)) this.lifts.describe(gift);
    },

    // Their dog
    houndBarks: (who, at) => { this.stage.sound.hound(Math.random() < .65 ? "bark" : "boof", at, 1, 1, who); },
    houndBites: (who, at) => { this.stage.sound.houndBite(at, who); },
    houndLands: (who, at, speed) => { this.view(who).dirt.pawContact(at, "step", Hound.yaw[who], speed); },

    // The wood
    bark: (column, row, blow, outward, push, strength, felled) => {
      this.stage.trees.bite(column, row, blow, outward, push, strength, felled);
      this.stage.sound.wood(blow.point, felled);
    },
    treeShaken: (column, row, push, strength) => { this.stage.trees.shake(column, row, push, strength); },
    treeDown: () => {},

    // The bosses, when the fairy has something to say
    chimeraWound: (by, wound) => {
      const undo = this.field.chimeraWound(by, wound);
      if (wound.dead) this.guide.chimeraFell();
      else if (wound.fallen !== undefined) this.guide.headFell(wound.fallen);
      return undo;
    },
    grizzlyScream: at => {
      this.field.grizzlyScream(at);
      this.guide.grizzlyRose();
    },
    grizzlyVoice: (moment, pick, at) => {
      // Look for its head anew each time. It isn't there yet when it first speaks.
      this.guide.hunger(moment, pick, at, () => this.field.bear?.parts.head);
    },
    grizzlyWound: (by, wound) => {
      const undo = this.field.grizzlyWound(by, wound);
      if (wound.dead) this.guide.grizzlyFell();
      return undo;
    },
    centipedeStruck: (by, wound, outcome) => {
      const undo = this.field.centipedeStruck(by, wound, outcome);
      if (outcome.over) this.guide.hush();
      else if (outcome.split && outcome.bodies === 2) this.guide.elderSplit();
      return undo;
    },
    cyclopsStruck: (by, wound, outcome) => {
      const undo = this.field.cyclopsStruck(by, wound, outcome);
      if (outcome.killed) this.guide.hush();
      else if (outcome.blinded) this.guide.giantBlinded();
      return undo;
    },

    // The run
    wave: () => this.announce(),
    bossFell: (kind, at) => { this.bossFellAt = at.clone(); if (kind === "centipede") this.guide.elderBurst(); if (kind === "cyclops") this.guide.giantFell(); },
    checkpoint: stage => this.host.checkpoint(stage),
    lost: () => this.host.lost(),
  };
}
