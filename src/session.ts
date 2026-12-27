import { CueLog, type Play } from "./cueLog";
import { advance } from "./rules/advance";
import { Game } from "./rules/ecs";
import { listen } from "./rules/effects";
import { idle, looked, repeat, settle, steady, type Input } from "./rules/input";
import { watchPoses } from "./rules/posing";
import { arena, Clock, type Seat } from "./rules/schema";
import { setTime, step } from "./rules/time";
import { type Bytes, type Played } from "./wire";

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

function playTick(game: Game, inputs: readonly Input[], cues: CueLog, confirmed: boolean, poses?: Screen["posed"], rules = advance) {
  game.enter();
  const { tick } = Clock.of(arena);
  listen((name, args) => cues.hear(tick, confirmed, name, args));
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
    this.cues.begin();
    this.screen.turn();
    playTick(this.game, [settle(input)], this.cues, true, this.screen.posed, this.rules);
    this.screen.shown();
    this.cues.flush();
    this.cues.settle(Clock.of(arena).tick);
  }
}

// ---- Together: two copies of the game. One holds only what the room has
// confirmed. The other is that copy, played on to where this browser's clock
// is, with the player's own inputs and a guess at the partner's.
const longestGuess = 40;
export class SharedSession implements Session {
  readonly game = new Game();
  private readonly verified = new Game();
  readonly cues: CueLog;
  private readonly mine = new Map<number, Input>();
  // What the guess in the predicted game assumed about the partner.
  private readonly guesses = new Map<number, Input>();
  private news: Played[] = [];
  private lastFrom: [Input, Input] = [idle(), idle()];
  private time = 0;
  // The next tick to be played, in each copy.
  private confirmedTo = 0;
  private playedTo = 0;
  private readonly slacks: number[] = [];
  private rate = 1;
  private lastMine = idle();
  // Seconds until this device has caught its breath after the last replay.
  private tired = 0;
  // Waiting for the whole state, after joining or falling out of step.
  private lost = true;
  constructor(readonly seat: Seat, private readonly screen: Screen, private readonly send: (first: number, inputs: readonly Input[]) => void,
    private readonly askAfresh: () => void) { this.cues = new CueLog(screen.play); }
  get between() { return this.time / step; }
  get ready() { return !this.lost; }
  // How far ahead of the room's news this browser is playing.
  get ahead() { return this.playedTo - this.confirmedTo; }

  // `arrive` is called with the new state entered, before it is played on.
  begin(state: Bytes, arrive: () => void) {
    this.verified.load(state).enter();
    this.confirmedTo = this.playedTo = Clock.of(arena).tick;
    this.news = [];
    this.mine.clear();
    this.guesses.clear();
    this.slacks.length = 0;
    this.cues.forget();
    this.game.copy(this.verified);
    this.lost = false;
    this.time = 0;
    this.look();
    arrive();
    // A first guess at the way there and back. The room's answers tune it.
    this.run(6);
  }
  // Back to the game on the screen, at the time that it shows.
  private look() { this.game.enter(); setTime(Clock.of(arena).tick - 1); }
  // The run is over for this player. Whatever else the room says can wait for
  // the next one.
  rest() { this.lost = true; this.news = []; }
  hear(played: Played) {
    if (this.lost) return;
    this.news.push(played);
    this.slacks.push(played.slack);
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
  }
  // Keep every input arriving just before the room needs it: early enough for
  // the bumps on the line, and no earlier, as that only adds guessing.
  private pace() {
    const { slacks } = this;
    if (slacks.length < 20) { this.rate = 1; return; }
    const least = slacks.reduce((a, b) => Math.min(a, b)), aim = 2;
    if (least < -4 && slacks.at(-1)! < 0) {
      // Far behind. Catch up in one go.
      this.time += Math.min(20, aim - least) * step;
      slacks.length = 0;
      return;
    }
    this.rate = 1 + Math.max(-.04, Math.min(.08, (aim - least) * .015));
  }

  // Play what the room has confirmed. If the guess was right all along, the
  // predicted game already holds it.
  private confirm() {
    if (!this.news.length) return;
    const { seat, verified, cues } = this, partner = 1 - seat;
    let right = true;
    cues.begin();
    for (const { tick, seats, hash } of this.news) {
      if (tick < this.confirmedTo) continue;
      if (tick > this.confirmedTo) { this.stray(); return; }
      const inputs = seats.map((counted, i) => {
        const input = counted === "repeated" ? repeat(this.lastFrom[i])
          : counted === "sent" ? i === seat ? this.mine.get(tick) : undefined : counted;
        return input;
      });
      if (!inputs[0] || !inputs[1]) { this.stray(); return; }
      right &&= tick < this.playedTo && same(inputs[seat]!, this.mine.get(tick)) && same(inputs[partner]!, this.guesses.get(tick));
      this.lastFrom = [inputs[0], inputs[1]];
      playTick(verified, this.lastFrom, cues, true);
      // The partner's camera moves all the time, but it only matters to
      // whatever comes in from outside their picture.
      if (looked(partner)) right = false;
      this.confirmedTo = tick + 1;
      this.mine.delete(tick);
      this.guesses.delete(tick);
      if (hash !== undefined && verified.hash() !== hash) { this.stray(); return; }
    }
    this.news = [];
    if (!right || this.playedTo < this.confirmedTo) this.replay();
    else cues.resume();
    this.look();
    cues.flush();
    cues.settle(this.confirmedTo);
  }
  // The two machines disagree. Ask for the room's own copy.
  private stray() {
    this.lost = true;
    this.news = [];
    this.askAfresh();
  }
  private replay() {
    const { game, verified, screen } = this, until = this.playedTo, began = performance.now();
    screen.again?.();
    game.copy(verified);
    this.playedTo = this.confirmedTo;
    while (this.playedTo < until) this.predict(this.mine.get(this.playedTo) ?? idle(), this.playedTo === until - 1);
    this.look();
    screen.shown();
    // Where this is slow, put a guess right a little later rather than have
    // every frame wait for it.
    this.tired = 2 * (performance.now() - began) / 1000;
  }
  private predict(input: Input, newest: boolean) {
    const { seat, game, cues, lastFrom } = this, guess = repeat(lastFrom[1 - seat]);
    this.guesses.set(this.playedTo, guess);
    playTick(game, seat ? [guess, input] : [input, guess], cues, false, newest ? this.screen.posed : undefined);
    this.playedTo++;
  }
  private run(ticks: number) {
    if (!ticks) { this.look(); return; }
    const first = this.playedTo, fresh: Input[] = [];
    for (let i = 0; i < ticks; i++) {
      const input = this.lastMine = steady(settle(this.screen.read()), this.lastMine);
      fresh.push(input);
      this.mine.set(this.playedTo, input);
      this.screen.turn();
      this.predict(input, true);
      this.screen.shown();
    }
    this.send(first, fresh);
    this.cues.flush();
  }
}

// Whether two inputs play the same, as long as nobody asked for the camera.
function same(a: Input, b: Input | undefined) {
  return a === b || !!b && a.x === b.x && a.z === b.z && a.jump === b.jump && a.sight === b.sight && a.acts.length === 0 && b.acts.length === 0;
}
