import type { Checkpoint } from "./checkpoint";
import { CueLog, type Play } from "./cueLog";
import { advance } from "./rules/advance";
import { Game, playing } from "./rules/ecs";
import { listen } from "./rules/effects";
import { idle, looked, repeat, setInputs, settle, steady, type Input } from "./rules/input";
import { watchPoses } from "./rules/posing";
import { layRun, resume, takeCheckpoint } from "./rules/run";
import { isAttending } from "./rules/presence";
import { arena, AsksAgain, Away, Clock, fighterAt, Run, type Seat } from "./rules/schema";
import { setTime, step } from "./rules/time";
import { packetTicks, writeUp, type Bytes, type Copy, type Decided, type Down, type Holding } from "./wire";

// What the screen gives to a game, and takes from it.
export interface Screen {
  // What the player is pressing, for the tick about to be played.
  read(): Input;
  play: Play;
  // A new tick is about to be played. What was newest is now the one before.
  turn(): void;
  // The newest tick is being played. Poses pass by while it is.
  posed: Parameters<typeof watchPoses>[0];
  // The newest tick has been played, and its game is entered.
  shown(): void;
  // The newest tick is about to be played again, with a better guess. Whatever
  // stood elsewhere a moment ago should ease to its new place, not jump.
  again?(): void;
}

export interface Session {
  // The game on the screen. Enter it to read it.
  readonly game: Game;
  readonly seat: Seat;
  // How far the clock is between the newest two ticks, from 0 to 1.
  readonly between: number;
  frame(seconds: number): void;
  rest?(): void;
}
// After a long pause, let the time go instead of racing through it.
const longestFrame = .2;

function playTick(game: Game, inputs: readonly Input[], hear: Parameters<typeof listen>[0], poses?: Screen["posed"], rules = advance) {
  game.enter();
  listen(hear);
  watchPoses(poses);
  rules(inputs);
  listen(undefined);
  watchPoses(undefined);
}

// ---- Alone, or with a companion: one game, and every tick counts at once.
// A scene after the run is played the same way, by rules of its own.
export class LocalSession implements Session {
  readonly cues: CueLog;
  constructor(private readonly screen: Screen, readonly game = new Game().enter(), readonly seat: Seat = 0,
    private readonly rules: typeof advance = advance, private time = 0) { this.cues = new CueLog(screen.play); }
  get between() { return this.time / step; }
  frame(seconds: number) {
    this.time += Math.min(longestFrame, seconds);
    this.game.enter();
    while (this.time >= step) {
      this.time -= step;
      this.advance(this.screen.read());
    }
  }
  advance(input: Input) {
    this.game.enter();
    const tick = Clock.tick[arena];
    this.cues.begin();
    this.screen.turn();
    playTick(this.game, [settle(input)], (name, args) => this.cues.hear(tick, true, name, args), this.screen.posed, this.rules);
    this.screen.shown();
    this.cues.flush();
    this.cues.settle(Clock.tick[arena]);
  }
}

// ---- Together: two copies of the game. One holds only what the room has
// decided. The other is that copy, played on to where this browser's clock is,
// with the player's own inputs and a guess at the partner's.
//
// The room counts ticks from the moment it opened. The game's own clock starts
// over with every run. Everything here goes by the room's count.
const longestGuess = 40;
// The camera is news ten times a second. The rules look at it now and then.
const viewEvery = 6;
// Both browsers report the state after the same ticks, for the room to compare.
const reportEvery = 60;
// How often a copy is put away, in case the page goes and nobody else has one.
const keepEvery = 300;
// The most that is played in one go to catch up with the room.
const longestCatchUp = 180;

// What the session has to say, and to whom.
export interface Outlet {
  packet(bytes: Bytes): void;
  report(tick: number, hash: number, about: Holding): void;
  // The game on the screen isn't the one of a moment ago, or `moved` is false
  // and it only skipped ahead. Its state is entered.
  arrive(moved: boolean): void;
  // The decided game has something worth keeping.
  keep(copy: Copy, about: Holding): void;
  saved(save: Checkpoint): void;
}

// A game for the room, from nothing but a seed or a checkpoint. Whoever sits
// in the second seat has to be in it.
export function layShared(seed: number, seat: Seat, save?: Checkpoint): Bytes {
  const game = new Game().enter();
  setInputs([]);
  layRun({ seed: save?.seed ?? seed, players: save || seat ? 2 : 1 });
  if (save) resume(save);
  return game.save();
}

export class SharedSession implements Session {
  readonly game = new Game();
  private readonly verified = new Game();
  readonly cues: CueLog;
  private readonly mine = new Map<number, Input>();
  // What the guess in the predicted game assumed about the partner.
  private readonly guesses = new Map<number, Input>();
  // What the room decided, until it has been played. It comes in any order.
  private readonly news = new Map<number, Down["ticks"][number]["seats"]>();
  private last: [Input, Input] = [idle(), idle()];
  private time = 0;
  // The next tick to be played, in each copy, and the newest the room spoke of.
  private confirmedTo = 0;
  private playedTo = 0;
  private heardTo = 0;
  // The first input that hasn't been sent, and the first that may show the camera.
  private sentTo = 0;
  private viewAt = 0;
  // The room missed a camera that the predicted game has seen already.
  private unseen = false;
  private epoch = 0;
  private readonly slacks: number[] = [];
  // The newest input that the room had, when it last said so. And inputs before
  // this one were sent before the clock was put right.
  private reached = 0;
  private paceFrom = 0;
  private paced = false;
  private rate = 1;
  private lastMine = idle();
  private untold = 0;
  private keptAt = -Infinity;
  // Seconds until this device has caught its breath after the last replay.
  private tired = 0;
  // Waiting for a game to go on from.
  private lost = true;
  private begun = false;
  // Somebody waits for a copy that is no older than this tick.
  private owed?: { tick: number; give(copy: Copy): void };
  // The run is over for this player, and the scene that follows is played by
  // someone else. Only keep up with what the room decides.
  private resting = false;
  constructor(readonly seat: Seat, private readonly screen: Screen, private readonly out: Outlet) { this.cues = new CueLog(screen.play); }
  get between() { return this.time / step; }
  get ready() { return !this.lost; }
  // How far ahead of the room's news this browser is playing.
  get ahead() { return this.playedTo - this.confirmedTo; }

  // ---- The decided game, for whoever needs it
  private read<T>(what: () => T): T {
    const entered = playing();
    this.verified.enter();
    try { return what(); } finally { entered.enter(); }
  }
  private get about(): Holding {
    return { seed: Run.seed[arena], progress: Run.played[arena], begun: Run.stage.of(arena) !== "waiting" };
  }
  // Undefined until there has been a game at all.
  get stage() { return this.begun ? this.read(() => Run.stage.of(arena)) : undefined; }
  get holds() { return this.begun ? this.read(() => this.about) : undefined; }
  // Whose player has asked for another run, and who is still on the line.
  get table() { return this.read(() => ([0, 1] as const).map(fighterAt).map(f => ({ asks: AsksAgain.has(f), here: isAttending(f), away: Away.has(f) }))); }
  copy(): Copy { return { tick: this.confirmedTo, last: this.last, state: this.verified.save() }; }
  // The partner has only just come in, perhaps, and must be in their own copy.
  copyFrom(tick: number, give: (copy: Copy) => void) {
    this.owed = { tick, give };
    this.payUp();
  }
  private payUp() {
    const { owed } = this;
    if (!owed || this.lost || this.confirmedTo < owed.tick) return;
    this.owed = undefined;
    owed.give(this.copy());
  }
  keep() { if (this.begun) this.out.keep(this.copy(), this.holds!); }

  // ---- Starting, and starting again
  // Another copy is on its way. Hold everything until it is here.
  wait() { this.lost = true; }
  begin(epoch: number, { tick, last, state }: Copy) {
    const { verified, game } = this, before = this.begun && this.read(() => ({ seed: Run.seed[arena], tick: Clock.tick[arena] }));
    verified.load(state).enter();
    const clock = Clock.tick[arena];
    // A second is about as much as can pass without a cut.
    const moved = !before || before.seed !== Run.seed[arena] || Math.abs(clock - before.tick) > 60;
    this.resting &&= !moved && Run.stage.of(arena) === "falling";
    this.epoch = epoch;
    this.confirmedTo = this.playedTo = this.heardTo = this.sentTo = this.viewAt = this.paceFrom = this.reached = tick;
    this.last = [...last];
    this.news.clear();
    this.mine.clear();
    this.guesses.clear();
    this.cues.forget();
    this.slacks.length = 0;
    this.paced = this.unseen = this.lost = false;
    this.begun = true;
    this.owed = undefined;
    this.time = 0;
    this.rate = 1;
    game.copy(verified);
    this.look();
    this.out.arrive(moved);
    // A first guess at the way there and back. The room's answers tune it.
    this.run(6);
    this.tell();
  }
  // Back to the game on the screen, at the time that it shows.
  private look() { this.game.enter(); setTime(Clock.tick[arena] - 1); }
  rest() { this.resting = true; }

  hear({ newest, early, ticks }: Down) {
    if (this.lost) return;
    for (const { tick, seats } of ticks) {
      if (tick < this.confirmedTo || this.news.has(tick)) continue;
      // Something from before this browser started afresh. The room will say it in full.
      if (seats[this.seat].how === "sent" && !this.mine.has(tick)) continue;
      this.news.set(tick, seats);
      this.heardTo = Math.max(this.heardTo, tick + 1);
    }
    // Only an input that has just arrived tells how early they are. While none
    // do, the line is at fault and not the clock. The room counts no further
    // back than this.
    const reached = newest + early;
    if (early <= -128 || reached <= this.reached) return;
    this.reached = reached;
    if (reached < this.paceFrom) return;
    this.slacks.push(early);
    if (this.slacks.length > 120) this.slacks.shift();
  }

  frame(seconds: number) {
    this.tired = Math.max(0, this.tired - seconds);
    if (!this.lost && !this.tired) this.confirm();
    if (this.lost) { this.look(); return; }
    this.pace();
    this.time += Math.min(longestFrame, seconds) * this.rate;
    let ticks = Math.floor(this.time / step);
    this.time -= ticks * step;
    // Without news from the room, stop guessing before it gets silly.
    if (this.ahead + ticks > longestGuess) ticks = Math.max(0, longestGuess - this.ahead);
    this.run(ticks);
    // Even then the room should know that somebody is there, and what is missing.
    this.untold += seconds;
    if (ticks || this.untold >= step) this.tell();
  }
  // Keep every input arriving just before the room needs it: early enough for
  // the bumps on the line, and no earlier, as that only adds guessing.
  private pace() {
    const { slacks } = this, aim = 2;
    if (slacks.length < (this.paced ? 20 : 3)) { this.rate = 1; return; }
    const least = slacks.reduce((a, b) => Math.min(a, b)), latest = slacks.at(-1)!;
    if (least < (this.paced ? -4 : 0) && latest < 0) {
      // Far behind, or only just here. Catch up in one go.
      this.time += Math.min(longestGuess, aim - latest) * step;
      slacks.length = 0;
      this.paceFrom = this.playedTo;
      this.paced = true;
      return;
    }
    this.paced ||= slacks.length >= 20;
    this.rate = 1 + Math.max(-.04, Math.min(.08, (aim - least) * .015));
  }

  // ---- What the room decided
  private meaning({ more, ...decided }: Decided, seat: number, tick: number): Input {
    const input = decided.how === "input" ? decided.input : decided.how === "sent" ? this.mine.get(tick)!
      : decided.how === "again" ? repeat(this.last[seat]) : idle();
    return more ? { ...input, acts: [...more, ...input.acts] } : input;
  }
  // Play what has been decided. If the guess was right all along, the
  // predicted game already holds it.
  private confirm() {
    if (!this.news.has(this.confirmedTo)) return;
    const { seat, verified, cues, news, mine, guesses, out } = this, partner = 1 - seat, until = this.confirmedTo + longestCatchUp;
    let right = true, renewed = false, keep = false;
    cues.begin();
    for (let seats; this.confirmedTo < until && (seats = news.get(this.confirmedTo));) {
      const tick = this.confirmedTo, sent = mine.get(tick);
      const inputs = this.last = [this.meaning(seats[0], 0, tick), this.meaning(seats[1], 1, tick)];
      right &&= tick < this.playedTo && same(inputs[seat], sent) && same(inputs[partner], guesses.get(tick));
      if (sent?.view && !inputs[seat].view) { this.unseen = true; this.viewAt = 0; }
      else if (inputs[seat].view) this.unseen = false;
      playTick(verified, inputs, (name, args) => {
        if (name === "checkpoint") out.saved(takeCheckpoint(args[0] as Checkpoint["stage"]));
        else if (name === "lost") keep = true;
        if (!this.resting) cues.hear(tick, true, name, args);
      });
      // The partner's camera moves all the time, but it only matters to
      // whatever comes in from outside their picture.
      if (looked(partner) || this.unseen && looked(seat)) right = false;
      this.confirmedTo = tick + 1;
      for (const past of [news, mine, guesses]) past.delete(tick);
      const { about } = this;
      if (tick % reportEvery === 0) out.report(tick, verified.hash(), about);
      // The rules laid a new run. Nothing that was shown belongs to it.
      if (Clock.tick[arena] === 0) { renewed = keep = true; cues.forget(); }
      keep ||= about.begun && this.confirmedTo - this.keptAt >= keepEvery;
    }
    this.keptAt = Math.min(this.keptAt, this.confirmedTo);
    if (renewed) this.resting = right = false;
    // The room went on without this browser, which now leaps after it. How late
    // its inputs were before that says nothing about the next ones.
    if (this.playedTo < this.confirmedTo) {
      this.slacks.length = 0;
      this.paceFrom = this.confirmedTo;
      this.paced = false;
    }
    if (this.resting) this.playedTo = Math.max(this.playedTo, this.confirmedTo);
    else if (!right || this.playedTo < this.confirmedTo) this.replay();
    else cues.resume();
    this.look();
    if (renewed) out.arrive(true);
    cues.flush();
    cues.settle(this.confirmedTo);
    this.payUp();
    if (!keep) return;
    this.keptAt = this.confirmedTo;
    this.keep();
    this.look();
  }
  private replay() {
    const { game, verified, screen } = this, until = this.playedTo, began = performance.now();
    screen.again?.();
    game.copy(verified);
    this.playedTo = this.confirmedTo;
    this.unseen = false;
    while (this.playedTo < until) this.predict(this.mine.get(this.playedTo) ?? idle(), this.playedTo === until - 1);
    this.look();
    screen.shown();
    // Where this is slow, put a guess right a little later rather than have
    // every frame wait for it.
    this.tired = 2 * (performance.now() - began) / 1000;
  }

  // ---- Ahead of the room
  private predict(input: Input, newest: boolean) {
    const { seat, game, cues, last, playedTo: tick } = this, guess = repeat(last[1 - seat]);
    this.guesses.set(tick, guess);
    playTick(game, seat ? [guess, input] : [input, guess], (name, args) => cues.hear(tick, false, name, args), newest ? this.screen.posed : undefined);
    this.playedTo++;
  }
  private run(ticks: number) {
    if (!ticks) { this.look(); return; }
    for (let i = 0; i < ticks; i++) {
      const input = this.lastMine = this.resting ? idle() : this.show(steady(settle(this.screen.read()), this.lastMine));
      this.mine.set(this.playedTo, input);
      if (this.resting) { this.playedTo++; continue; }
      this.screen.turn();
      this.predict(input, true);
      this.screen.shown();
    }
    this.cues.flush();
  }
  private show(input: Input): Input {
    if (this.playedTo >= this.viewAt) { this.viewAt = this.playedTo + viewEvery; return input; }
    const { view, ...rest } = input;
    return rest;
  }
  // Every packet repeats the two inputs before the newest, as one lost packet
  // is common and three in a row are not. Whatever was pressed goes along until
  // the room has decided its tick.
  private tell() {
    const { mine, news, confirmedTo, playedTo, sentTo, epoch, heardTo: heard } = this, urgent: number[] = [];
    for (let tick = playedTo - 1; tick >= confirmedTo; tick--) {
      const input = mine.get(tick);
      if (input && (tick >= sentTo || tick >= playedTo - 3 || input.acts.length && !news.has(tick))) urgent.push(tick);
    }
    let confirmed = confirmedTo;
    while (news.has(confirmed)) confirmed++;
    this.untold = 0;
    this.sentTo = playedTo;
    do {
      const { bytes, count } = writeUp({ epoch, confirmed, heard: Math.max(heard, confirmed),
        inputs: urgent.slice(0, packetTicks).map(tick => ({ tick, input: mine.get(tick)! })) });
      this.out.packet(bytes);
      urgent.splice(0, Math.max(1, count));
    } while (urgent.length);
  }
}

// Whether two inputs play the same, as long as nobody asked for the camera.
function same(a: Input, b: Input | undefined) {
  return a === b || !!b && a.x === b.x && a.z === b.z && a.jump === b.jump && a.sight === b.sight && a.acts.length === 0 && b.acts.length === 0;
}
