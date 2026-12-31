// Two browsers and a room, without the pictures: the real sessions, with a slow
// line between them and a room that only puts their inputs in order.
import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { openRoom } from "./room.support.mjs";
import { brawler, openRules } from "./rules.support.mjs";

let r, wire, SharedSession, layShared, Room;
before(async () => {
  r = await openRules();
  // How fast this machine is must not matter here.
  mock.method(performance, "now", () => 0);
  wire = await r.load("/src/wire.ts");
  ({ SharedSession, layShared } = await r.load("/src/session.ts"));
  Room = openRoom(wire);
});
after(() => { mock.restoreAll(); return r.close(); });

const step = 1 / 60, save = { version: 1, seed: 99, wave: 3, stage: "fight", kills: 8, played: 4000, health: 100, owned: ["gale-gloves"], defeated: [], partner: { health: 100, owned: ["cinder-bombs"] } };
let dice = 1;
const roll = () => (dice = Math.imul(dice ^ dice >>> 15, 0x2c1b3c6d) + 0x9e3779b9 | 0, (dice >>> 0) / 2 ** 32);
// One browser. `lag` is how many ticks a packet is on its way, and `loss` how
// many of them never arrive.
class Browser {
  constructor(room, seat, hand, copy) {
    Object.assign(this, { room, seat, hand: hand?.(seat) ?? (() => r.idle()), lag: 3, loss: 0, news: [], posts: [], cues: [], packets: [],
      undone: 0, moved: 0, shown: 0, arrivals: [], kept: [], saves: [], reports: 0 });
    this.session = new SharedSession(seat, {
      read: () => { this.session.game.enter(); return r.settle(this.hand()); },
      play: (name, args) => { this.cues.push([name, ...args]); return () => { this.undone++; }; },
      turn: () => {}, posed: () => {}, shown: () => { this.shown++; }, again: () => { this.moved++; },
    }, {
      packet: bytes => { this.packets.push(bytes); if (roll() >= this.loss) this.posts.push({ in: this.lag, deliver: () => room.hear(seat, bytes) }); },
      report: (tick, hash) => { this.reports++; room.report(seat, tick, hash); },
      arrive: moved => this.arrivals.push(moved),
      keep: (copy, about) => this.kept.push({ copy, about }),
      saved: save => this.saves.push(save),
    });
    this.session.begin(room.start(seat, copy.tick), copy);
  }
  // Whatever has arrived by now, in order.
  static due(queue) { for (const m of queue) m.in--; const ready = []; while (queue.length && queue[0].in < 0) ready.push(queue.shift()); return ready; }
  send() { for (const { deliver } of Browser.due(this.posts)) deliver(); }
  hear() { if (roll() >= this.loss) this.news.push({ in: this.lag, bytes: this.room.packet(this.seat) }); }
  frame(seconds = step) {
    for (const { bytes } of Browser.due(this.news)) this.session.hear(wire.readDown(bytes));
    this.session.frame(seconds);
  }
  // The game as the room decided it, which only this browser has worked out.
  get verified() { return this.session.verified; }
}
const start = state => ({ tick: 0, last: [r.idle(), r.idle()], state });
function open(hands, change) {
  const room = new Room(), state = layShared(99, 0, { ...save, ...change });
  const pair = [0, 1].map(seat => new Browser(room, seat, hands, start(state)));
  // A third copy, played by nothing but what was decided.
  return { room, pair, truth: new r.Game().load(state), told: 0, last: [r.idle(), r.idle()] };
}
function run(world, seconds, each) {
  for (let t = 0; t < seconds * 60; t++) {
    for (const p of world.pair) p.send();
    world.room.step();
    for (const p of world.pair) { p.hear(); p.frame(); }
    each?.(t);
  }
}
const hashAt = game => { game.enter(); return [r.Clock.tick[r.arena], game.hash()]; };
// Plays what was decided without any guessing.
function tell(world) {
  const { room, truth } = world;
  truth.enter();
  for (; world.told < room.tick; world.told++) {
    world.last = room.decided[world.told].map((d, seat) => {
      const input = d.how === "input" ? d.input : d.how === "again" ? r.repeat(world.last[seat]) : r.idle();
      return { ...input, acts: [...d.more ?? [], ...input.acts] };
    });
    r.advance(world.last);
  }
  return truth;
}
// Catch both copies up with the room, which has stopped, and compare them.
function settle(world) {
  for (let i = 0; i < 90; i++) for (const p of world.pair) { p.send(); if (i % 10 === 9) p.hear(); p.frame(0); }
  const truth = hashAt(tell(world));
  for (const p of world.pair) assert.deepEqual(hashAt(p.verified), truth, `player ${p.seat + 1} holds the game that was decided`);
  assert.deepEqual(world.room.strays, []);
}

test("both browsers work out the same game, to the last bit", () => {
  const world = open(seat => brawler(r, seat, { seed: 5 + seat, dodge: .004 }));
  run(world, 20);
  settle(world);
  const [a, b] = world.pair;
  assert.ok(a.session.ahead >= 3 && a.session.ahead <= 12, `plays ${a.session.ahead} ticks ahead of the room`);
  assert.ok(a.moved > 0, "a wrong guess about the partner was replayed");
  assert.deepEqual([a.reports, b.reports], [20, 20], "once a second they tell the room what they hold");
  a.verified.enter();
  assert.ok(r.Run.kills[r.arena] > 8, "they fought");
});

test("packets may be lost and doubled, but no press is", () => {
  // Late enough that there is always somebody to swing at.
  const world = open(seat => brawler(r, seat, { seed: 3 + seat, dodge: .01 }), { wave: 8 }), pressed = [0, 0];
  for (const p of world.pair) {
    Object.assign(p, { loss: .12, lag: 5 });
    const hand = p.hand;
    p.hand = () => { const input = hand(); pressed[p.seat] += input.acts.length; return input; };
  }
  run(world, 20);
  for (const p of world.pair) p.loss = 0;
  run(world, 1);
  settle(world);
  for (const seat of [0, 1]) {
    const counted = world.room.decided.reduce((n, d) => n + [...d[seat].input?.acts ?? [], ...d[seat].more ?? []].filter(act => act.k !== "back").length, 0);
    const waiting = [...world.room.seats[seat].early.values()].reduce((n, input) => n + input.acts.length, 0);
    assert.ok(pressed[seat] > 15 && Math.abs(pressed[seat] - counted - waiting) <= 1, `${pressed[seat]} pressed and ${counted} counted`);
  }
});

test("official news comes once, and only when the room has decided it", () => {
  const world = open(seat => { const hand = brawler(r, seat); return () => { r.Health.left[r.fighterAt(seat)] = 100; return hand(); }; });
  // Healing here is a lie the room never hears, so this pair's guesses go wrong.
  run(world, 4);
  settle(world);
  const waves = world.pair[0].cues.filter(([name]) => name === "wave" || name === "checkpoint");
  assert.deepEqual(waves, []);
  // Whatever the first guess showed, each strike sounds once.
  run(world, 6);
  const swings = world.pair[0].cues.filter(([name, who]) => name === "swing" && who === r.fighterAt(0)).length;
  tell(world);
  assert.ok(swings > 0 && swings <= r.Run.strikes[r.arena] + 1);
});

test("what the player does shows at once, and the partner sees it a moment later", () => {
  const world = open(), [a, b] = world.pair;
  run(world, 5);
  let x = 0;
  a.hand = () => ({ ...r.idle(), x });
  const place = p => { p.session.game.enter(); return r.Position.x[r.fighterAt(0)]; };
  const [ownStart, farStart] = [place(a), place(b)];
  x = 1;
  let seen = 0;
  run(world, 1, t => {
    if (t === 1) assert.ok(place(a) > ownStart, "no waiting for the room");
    if (!seen && place(b) > farStart + .01) seen = t;
  });
  assert.ok(seen >= 3 && seen < 14, `the partner saw it after ${seen} ticks`);
  settle(world);
});

test("a trembling thumb is not news, but a turn of the stick is", () => {
  const world = open(), [a, b] = world.pair;
  let t = 0, turn = 0;
  a.hand = () => { t++; const way = turn + .02 * Math.sin(t); return { ...r.idle(), x: .8 * Math.cos(way), z: .8 * Math.sin(way) }; };
  run(world, 1);
  const before = b.moved;
  run(world, 2);
  // Only an enemy that came in from outside the partner's picture.
  assert.ok(b.moved - before < 10, `${b.moved - before} replays`);
  const place = p => { p.session.game.enter(); return r.Position.z[r.fighterAt(0)]; }, z = place(b);
  turn = Math.PI / 2;
  run(world, 1);
  assert.ok(place(b) > z + 1, "the partner sees a real turn");
  settle(world);
});

test("the camera is sent ten times a second, and never changes what was decided", () => {
  const world = open(), [a, b] = world.pair, view = { eye: [0, 12.5, 8.4], look: [0, .5, -1.1], fov: 46, aspect: 1.6, yaw: 0 };
  let t = 0;
  // It sways all the time.
  a.hand = () => ({ ...r.idle(), view: { ...view, yaw: Math.sin(t++ / 20) } });
  b.hand = () => ({ ...r.idle(), view });
  run(world, 1);
  a.packets.length = 0;
  run(world, 5);
  const shown = new Set(a.packets.flatMap(bytes => wire.readUp(bytes).inputs.filter(i => i.input.view).map(i => i.tick)));
  assert.ok(shown.size >= 48 && shown.size <= 52, `${shown.size} in five seconds`);
  settle(world);
  const yaw = r.Seeing.yaw[r.fighterAt(0)];
  assert.ok(yaw !== 0 && Math.abs(yaw) <= 1);
});

test("a slow device puts its guesses right less often, and is still right", t => {
  const world = open(), [a, b] = world.pair;
  let way = 0, clock = 0;
  // The partner never walks the same way twice.
  a.hand = () => { way += .3; return { ...r.idle(), x: Math.cos(way), z: Math.sin(way) }; };
  run(world, 1);
  const quick = b.moved;
  run(world, 2);
  assert.ok(b.moved - quick > 110, "a quick one keeps up with every tick");
  // Every look at the clock finds it 20 ms on, as if each replay took that long.
  const real = performance.now;
  performance.now = () => clock += 20;
  t.after(() => { performance.now = real; });
  const slow = b.moved;
  run(world, 2);
  assert.ok(b.moved - slow > 25 && b.moved - slow <= 60, `${b.moved - slow} replays in 120 frames`);
  assert.ok(b.session.ahead < 20);
  performance.now = real;
  run(world, .1);
  settle(world);
});

test("a late swing still lands, a late step does not", () => {
  const world = open(), [a] = world.pair;
  run(world, 1);
  // The line stalls for a fifth of a second, just as the player strikes.
  let press = true;
  a.hand = () => { const acts = press ? [{ k: "strike", heading: 1 }] : []; press = false; return { ...r.idle(), x: 1, acts }; };
  a.lag = 12;
  run(world, 1.5);
  tell(world);
  assert.equal(r.Run.strikes[r.arena], 1);
  a.lag = 3;
  a.hand = () => r.idle();
  run(world, 2);
  settle(world);
});

test("a browser that has lost its way is found out, and goes on from its partner's copy", async () => {
  const world = open(), [a, b] = world.pair, { room } = world;
  run(world, 1);
  b.verified.enter();
  r.Health.left[r.fighterAt(0)] = 12;
  run(world, 1.5);
  assert.ok(room.strays.length, "the two reports differ");
  b.session.wait();
  const epoch = room.start(1, a.session.confirmedTo), copy = await wire.unpackCopy(await wire.packCopy(a.session.copy()));
  for (const s of room.seats) s.reports.clear();
  // While the copy is on its way the partner plays on.
  run({ ...world, pair: [a] }, .5);
  b.session.begin(epoch, copy);
  assert.deepEqual(b.arrivals, [true, false], "it is the same fight, so the picture stays");
  run(world, 2);
  settle(world);
});

test("with no news, a browser stops guessing before it gets silly, and says it is still there", () => {
  const world = open(), [a] = world.pair;
  run(world, 1);
  a.packets.length = 0;
  for (let t = 0; t < 300; t++) a.frame();
  assert.ok(a.session.ahead <= 40);
  assert.ok(a.packets.length >= 295);
});

test("a gap on the line is not taken for being late", () => {
  for (const gap of [.5, 1, 3]) {
    const world = open(seat => brawler(r, seat));
    run(world, 2);
    const [host, guest] = world.pair, usual = guest.session.ahead;
    guest.loss = 1;
    run(world, gap);
    guest.loss = 0;
    // It leaps after the room, and is where it was within a second.
    run(world, 1);
    assert.ok(guest.session.ahead <= usual + 3, `${guest.session.ahead} ticks ahead after ${gap} s without a word, and ${usual} before`);
    run(world, 2);
    assert.ok(guest.session.ahead >= usual - 2 && host.session.ahead <= usual + 3);
    assert.deepEqual(world.room.strays, []);
  }
});

test("a dropped player is safe until they are back, and joins the game as it is", () => {
  const world = open(), [, b] = world.pair, { room } = world;
  run(world, 2);
  room.say(0, { k: "away" });
  room.start(0);
  world.pair = [b];
  run(world, 3);
  tell(world);
  assert.ok(r.Away.has(r.fighterAt(0)));
  world.pair = [new Browser(room, 0, undefined, b.session.copy()), b];
  run(world, 1);
  tell(world);
  assert.ok(!r.Away.has(r.fighterAt(0)));
  settle(world);
});

test("whatever a browser keeps is enough to go on from", () => {
  const world = open(seat => brawler(r, seat, { seed: 8 + seat })), [a] = world.pair;
  run(world, 11);
  assert.ok(a.kept.length === 2 || a.kept.length === 3, `${a.kept.length} copies in eleven seconds`);
  const { copy, about } = a.kept.at(-1);
  assert.deepEqual({ seed: about.seed, seat: about.seat }, { seed: 99, seat: 0 });
  assert.ok(about.progress > 4000 + 280 && about.progress <= 4000 + 660);
  const other = new r.Game().load(copy.state).enter();
  assert.deepEqual([r.Run.played[r.arena], r.Run.stage.of(r.arena)], [about.progress, "playing"]);
  assert.equal(other.save().length, copy.state.length);
  // A checkpoint knows how far it got as well.
  layShared(1, 0, { ...save, played: 1234 });
  assert.equal(r.Run.played[r.arena], 1234);
});

test("from the clearing to the end of a run, and back to the clearing", () => {
  const world = open(undefined), { room } = world;
  const state = layShared(41, 0);
  world.truth.load(state);
  world.pair = [new Browser(room, 0, undefined, start(state))];
  const [host] = world.pair, look = (p, f) => { p.verified.enter(); return f(); }, stage = () => r.Run.stage.of(r.arena);
  run(world, .5);
  assert.deepEqual(look(host, () => [stage(), r.Run.players[r.arena], r.isHere(r.fighterAt(1))]), ["waiting", 1, false]);
  // A friend comes, and takes the host's game.
  room.say(1, { k: "join" });
  // They are in it only from the next tick on, so the copy waits for that.
  const until = room.tick + 1;
  host.session.copyFrom(until, copy => { world.pair.push(new Browser(room, 1, undefined, copy)); });
  assert.equal(world.pair.length, 1);
  run(world, .2);
  const [, guest] = world.pair;
  assert.ok(room.seats[1].started >= until);
  run(world, .5);
  assert.ok(look(guest, () => r.isHere(r.fighterAt(0)) && r.isHere(r.fighterAt(1)) && !r.Away.has(r.fighterAt(1))));
  assert.equal(host.kept.length, 0, "nothing in the clearing is worth keeping");
  room.say(1, { k: "begin" });
  run(world, 1);
  assert.equal(look(host, stage), "playing");
  settle(world);
  // They take a gift each, walk apart, so neither can help the other up, and
  // wait for the wave.
  for (const p of world.pair) p.hand = () => {
    const f = r.fighterAt(p.seat), way = p.seat ? 1 : -1, gift = r.offered(f);
    return { ...r.idle(), x: !r.Lift.has(r.liftOf(f)) && r.Position.x[f] * way < 9 ? way : 0, acts: gift ? [{ k: "take", gift }] : [] };
  };
  for (let i = 0; i < 90 && look(host, stage) !== "falling"; i++) run(world, 1);
  assert.equal(look(host, stage), "falling");
  assert.equal(host.kept.at(-1).about.seed, 41);
  // One of them watches the scene that follows. Later both stand in the
  // clearing, on the same new ground.
  host.session.rest();
  const cues = host.cues.length;
  run(world, 1);
  assert.equal(host.cues.length, cues, "nobody hears the old run behind the scene");
  run(world, 14);
  assert.deepEqual(world.pair.map(p => look(p, stage)), ["waiting", "waiting"]);
  const [ground, same] = world.pair.map(p => look(p, () => r.Run.seed[r.arena]));
  assert.ok(ground === same && ground !== 41);
  assert.deepEqual(world.pair.map(p => p.arrivals.at(-1)), [true, true]);
  assert.ok(host.kept.every(({ about }) => about.seed === 41), "nothing in the clearing is worth keeping");
  // They may set off again.
  for (const p of world.pair) p.hand = () => r.idle();
  run(world, 8);
  room.say(1, { k: "ready", on: true });
  run(world, 2);
  assert.equal(look(host, stage), "waiting");
  room.say(0, { k: "ready", on: true });
  run(world, 3);
  assert.deepEqual(world.pair.map(p => look(p, stage)), ["playing", "playing"]);
  run(world, 6);
  assert.equal(host.kept.at(-1).about.seed, ground, "the new run is kept");
  settle(world);
});
