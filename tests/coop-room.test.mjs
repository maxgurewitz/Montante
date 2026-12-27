// Two browsers and a room, without the pictures: the real sessions and the
// real match, with a slow line between them.
import assert from "node:assert/strict";
import { after, before, mock, test } from "node:test";
import { brawler, openRules } from "./rules.support.mjs";

let r, wire, SharedSession, Match;
before(async () => {
  r = await openRules();
  // How fast this machine is must not matter here.
  mock.method(performance, "now", () => 0);
  wire = await r.load("/src/wire.ts");
  ({ SharedSession } = await r.load("/src/session.ts"));
  ({ Match } = await r.load("/server/room.ts"));
});
after(() => { mock.restoreAll(); return r.close(); });

const step = 1 / 60, save = { version: 1, seed: 99, wave: 3, stage: "fight", kills: 8, health: 100, owned: ["gale-gloves"], defeated: [], partner: { health: 100, owned: ["cinder-bombs"] } };
// One browser. `lag` is how many ticks a message is on its way.
class Browser {
  constructor(match, seat, hand) {
    Object.assign(this, { match, seat, hand: hand?.(seat) ?? (() => r.idle()), lag: 3, news: [], posts: [], cues: [], undone: 0, resyncs: 0, moved: 0, shown: 0 });
    this.session = new SharedSession(seat, {
      read: () => { this.session.game.enter(); return this.hand(); },
      play: (name, args) => { this.cues.push([name, ...args]); return () => { this.undone++; }; },
      turn: () => {}, posed: () => {}, shown: () => { this.shown++; }, again: () => { this.moved++; },
    }, (first, inputs) => this.post(() => match.hear(seat, wire.writeInputs(first, inputs))), () => { this.resyncs++; this.post(() => match.tell(seat)); });
    match.connect(seat, bytes => this.news.push({ in: this.lag, bytes: bytes.slice() }));
  }
  post(deliver) { this.posts.push({ in: this.lag, deliver }); }
  // Whatever has arrived by now, in order.
  static due(queue) { for (const m of queue) m.in--; const ready = []; while (queue.length && queue[0].in < 0) ready.push(queue.shift()); return ready; }
  send() { for (const { deliver } of Browser.due(this.posts)) deliver(); }
  frame(seconds = step) {
    for (const { bytes } of Browser.due(this.news)) {
      const news = wire.readFromRoom(bytes);
      if ("state" in news) this.session.begin(news.state, () => {}); else this.session.hear(news.played);
    }
    if (this.session.ready || this.session.confirmedTo) this.session.frame(seconds);
  }
  // What this browser has confirmed, by the room's own account.
  get verified() { return this.session.verified; }
}
function open(hands, change) {
  const match = new Match(new r.Game(), 99, 2, { ...save, ...change });
  const pair = [0, 1].map(seat => new Browser(match, seat, hands));
  return { match, pair };
}
function run(room, seconds, each) {
  for (let t = 0; t < seconds * 60; t++) {
    for (const p of room.pair) p.send();
    room.match.step();
    for (const p of room.pair) p.frame();
    each?.(t);
  }
}
const hashAt = game => { game.enter(); return [r.Clock.of(r.arena).tick, game.hash()]; };
// Catch both copies up with the room, which has stopped, and compare them.
function settle({ match, pair }) {
  for (let i = 0; i < 20; i++) for (const p of pair) p.frame(0);
  for (const p of pair) assert.deepEqual(hashAt(p.verified), hashAt(match.game), `player ${p.seat + 1} holds the room's game`);
}

test("both browsers and the room hold the same game to the last bit", () => {
  const room = open(seat => brawler(r, seat, { seed: 5 + seat, dodge: .004 }));
  run(room, 20);
  settle(room);
  const [a, b] = room.pair;
  assert.deepEqual([a.resyncs, b.resyncs], [0, 0]);
  assert.ok(a.session.ahead >= 3 && a.session.ahead <= 12, `plays ${a.session.ahead} ticks ahead of the room`);
  assert.ok(a.moved > 0, "a wrong guess about the partner was replayed");
  room.match.game.enter();
  assert.ok(r.Run.of(r.arena).kills > 8, "they fought");
});

test("official news comes once, and only when the room has confirmed it", () => {
  const room = open(seat => { const hand = brawler(r, seat); return () => { r.fighterIn(seat).health = 100; return hand(); }; });
  // Healing here is a lie the room never hears, so this pair falls out of step.
  run(room, 4);
  assert.ok(room.pair.every(p => p.resyncs === 0), "a guess never touches the confirmed game");
  const waves = room.pair[0].cues.filter(([name]) => name === "wave" || name === "checkpoint");
  assert.deepEqual(waves, []);
  // Whatever the first guess showed, each strike sounds once.
  run(room, 6);
  const swings = room.pair[0].cues.filter(([name, who]) => name === "swing" && who === r.fighterAt(0)).length;
  room.match.game.enter();
  assert.ok(swings > 0 && swings <= r.Run.of(r.arena).strikes);
});

test("what the player does shows at once, and the partner sees it a moment later", () => {
  const room = open(), [a, b] = room.pair;
  run(room, 5);
  let x = 0;
  a.hand = () => ({ ...r.idle(), x });
  const place = p => { p.session.game.enter(); return r.fighterIn(0).at.x; };
  const [ownStart, farStart] = [place(a), place(b)];
  x = 1;
  let seen = 0;
  run(room, 1, t => {
    if (t === 1) assert.ok(place(a) > ownStart, "no waiting for the room");
    if (!seen && place(b) > farStart + .01) seen = t;
  });
  assert.ok(seen >= 3 && seen < 14, `the partner saw it after ${seen} ticks`);
  settle(room);
});

test("a trembling thumb is not news, but a turn of the stick is", () => {
  const room = open(), [a, b] = room.pair;
  let t = 0, turn = 0;
  a.hand = () => { t++; const way = turn + .02 * Math.sin(t); return { ...r.idle(), x: .8 * Math.cos(way), z: .8 * Math.sin(way) }; };
  run(room, 1);
  const before = b.moved;
  run(room, 2);
  // Only an enemy that came in from outside the partner's picture.
  assert.ok(b.moved - before < 10, `${b.moved - before} replays`);
  const place = p => { p.session.game.enter(); return r.fighterIn(0).at.z; }, z = place(b);
  turn = Math.PI / 2;
  run(room, 1);
  assert.ok(place(b) > z + 1, "the partner sees a real turn");
  settle(room);
});

test("a slow device puts its guesses right less often, and is still right", t => {
  const room = open(), [a, b] = room.pair;
  let way = 0, clock = 0;
  // The partner never walks the same way twice.
  a.hand = () => { way += .3; return { ...r.idle(), x: Math.cos(way), z: Math.sin(way) }; };
  run(room, 1);
  const quick = b.moved;
  run(room, 2);
  assert.ok(b.moved - quick > 110, "a quick one keeps up with every tick");
  // Every look at the clock finds it 20 ms on, as if each replay took that long.
  const real = performance.now;
  performance.now = () => clock += 20;
  t.after(() => { performance.now = real; });
  const slow = b.moved;
  run(room, 2);
  assert.ok(b.moved - slow > 25 && b.moved - slow <= 60, `${b.moved - slow} replays in 120 frames`);
  assert.ok(b.session.ahead < 20);
  performance.now = real;
  run(room, .1);
  settle(room);
});

test("a late swing still lands, a late step does not", () => {
  const room = open(), [a] = room.pair;
  run(room, 1);
  // The line stalls for a fifth of a second, just as the player strikes.
  let press = true;
  a.hand = () => { const acts = press ? [{ k: "strike", heading: 1 }] : []; press = false; return { ...r.idle(), x: 1, acts }; };
  a.lag = 12;
  run(room, 1.5);
  room.match.game.enter();
  assert.equal(r.Run.of(r.arena).strikes, 1);
  a.lag = 3;
  a.hand = () => r.idle();
  run(room, 2);
  settle(room);
  assert.equal(a.resyncs, 0, "a bad line is no reason to disagree");
});

test("a browser that has lost its way gets the room's copy", () => {
  const room = open(), [a, b] = room.pair;
  run(room, 1);
  a.verified.enter();
  r.fighterIn(0).health = 12;
  run(room, 2.5);
  assert.deepEqual([a.resyncs, b.resyncs], [1, 0]);
  run(room, 1);
  settle(room);
  assert.equal(a.resyncs, 1);
});

test("with no news, a browser stops guessing before it gets silly", () => {
  const room = open(), [a] = room.pair;
  run(room, 1);
  for (let t = 0; t < 300; t++) a.frame();
  assert.ok(a.session.ahead <= 40);
});

test("a dropped player is safe until they are back, and joins the game as it is", () => {
  const room = open(), [a, b] = room.pair, { match } = room;
  run(room, 2);
  match.away(0);
  const alone = { match, pair: [b] };
  run(alone, 3);
  match.game.enter();
  assert.ok(r.fighterIn(0).away);
  const back = new Browser(match, 0);
  match.back(0);
  run({ match, pair: [back, b] }, 1);
  assert.ok(!r.fighterIn(0).away);
  settle({ match, pair: [back, b] });
  assert.ok(a.session.ahead > 0);
});

test("only the room says who is on the line, and nonsense is ignored", () => {
  const room = open(), { match } = room, input = act => ({ ...r.idle(), acts: [act] });
  match.game.enter();
  const { tick } = r.Clock.of(r.arena), sane = wire.writeInputs(tick + 1, [input({ k: "leap" })]);
  for (const bad of [new Uint8Array(0), new Uint8Array([1, 2, 3]), sane.slice(0, 20), wire.writeInputs(tick + 1, [input({ k: "away" })]),
    wire.writeInputs(tick + 1, [{ ...r.idle(), x: 40 }]), wire.writeInputs(tick + 1, [{ ...r.idle(), z: NaN }])]) match.hear(0, bad);
  assert.equal(wire.readInputs(wire.writeInputs(5, [input({ k: "away" })])), undefined);
  match.hear(0, wire.writeInputs(tick, [input({ k: "begin" })]));
  match.step();
  match.game.enter();
  assert.ok(!r.fighterIn(0).away && r.fighterIn(0).at.toArray().every(Number.isFinite));
  assert.ok(wire.readInputs(sane));
});

test("every input survives the wire", () => {
  const acts = [{ k: "strike", heading: .5 }, { k: "aim", heading: -2 }, { k: "leap" }, { k: "whirl", way: -1 }, { k: "sustain" }, { k: "press" },
    { k: "hold", x: .25, y: -.5, heading: 1 }, { k: "lift", fired: true }, { k: "take", gift: "wheellock" }, { k: "begin" }];
  const sent = r.settle({ x: -.6, z: .8, jump: true, sight: 1.1, view: { eye: [1.1, 12.5, 8.4], look: [0, .5, -1.1], fov: 46, aspect: 1.78, yaw: .3 }, acts });
  const { first, inputs } = wire.readInputs(wire.writeInputs(77, [sent, r.idle()]));
  assert.equal(first, 77);
  assert.deepEqual(inputs, [sent, r.settle(r.idle())]);
  assert.deepEqual(wire.readFromRoom(wire.writePlayed({ tick: 9, slack: -3, seats: ["sent", sent], hash: 4e9 })).played, { tick: 9, slack: -3, seats: ["sent", sent], hash: 4e9 });
  assert.ok(Object.is(r.settle({ ...r.idle(), x: -0 }).x, 0));
});
