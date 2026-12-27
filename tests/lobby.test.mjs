// Rooms, codes, seats and timers, with pretend lines and a pretend clock. The
// games are real ones.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let r, Lobby, wire, protocol;
before(async () => {
  r = await openRules();
  ({ Lobby } = await r.load("/server/lobby.ts"));
  wire = await r.load("/src/wire.ts");
  ({ protocol } = wire);
});
after(() => r.close());

let now, disk, lobby;
const limits = { rooms: 4, graceMs: 60_000, emptyMs: 600_000, silentMs: 15_000, keepMs: 86_400_000 };
const keeper = { write: file => disk.set(file.code, structuredClone(file)), remove: code => disk.delete(code) };
const open = () => new Lobby(keeper, () => now, limits, [...disk.values()]);
beforeEach(() => { now = 0; disk = new Map(); lobby = open(); });

class Player {
  constructor(hello) { this.heard = []; this.states = 0; this.played = 0; this.closed = false; if (hello) this.hello(hello); }
  send(data) {
    if (typeof data === "string") { this.heard.push(JSON.parse(data)); return; }
    if ("state" in wire.readFromRoom(data)) { this.states++; this.state = wire.readFromRoom(data).state; } else this.played++;
  }
  close() { this.closed = true; }
  say(m) { lobby.hear(this, JSON.stringify(m)); }
  hello(m) { this.say({ k: "hello", protocol, seed: 5, ...m }); }
  last(kind) { return this.heard.filter(m => m.k === kind).at(-1); }
  get seat() { return this.last("seat"); }
  get ticket() { return { want: "return", code: this.seat.code, token: this.seat.token }; }
  // Look into the last whole game this browser was sent.
  look(f) { new r.Game().load(this.state).enter(); return f(); }
}
// Look into the room's own game.
const inside = (player, f) => { const match = lobby.matchOf(player.seat.code); if (!match) return undefined; match.game.enter(); return f(match); };
const away = seat => r.fighterIn(seat).away, here = seat => r.fighterIn(seat).here, stage = () => r.Run.of(r.arena).stage;
// Time passes. Whoever is listed keeps talking.
const pass = (ms, ...players) => { for (let t = 0; t < ms; t += 1000) { now += 1000; for (const p of players) p.say({ k: "tick" }); lobby.tick(); } };
const steps = n => { for (let i = 0; i < n; i++) lobby.step(); };
function pair() {
  const host = new Player({ want: "invite" }), guest = new Player({ want: "join", code: host.seat.code });
  return [host, guest];
}
const save = { version: 1, seed: 5, wave: 3, stage: "fight", kills: 8, health: 90, owned: ["gale-gloves"], defeated: [], partner: { health: 80, owned: [] } };
// Two players in the middle of a run that has been saved.
function running(wave = 3) {
  const code = "BCDF" + "GHJK"[disk.size];
  disk.set(code, { code, tokens: [code + 0, code + 1], keptAt: now, save: { ...save, wave } });
  lobby = open();
  return [0, 1].map(seat => new Player({ want: "return", code, token: code + seat }));
}

test("a friend joins by code, in any case, and lands in the host's forest", () => {
  const host = new Player({ want: "invite", seed: 31 });
  assert.match(host.seat.code, /^[BCDFGHJKLMNPQRSTVWXZ]{5}$/);
  assert.deepEqual(host.last("room").seats, ["here", "open"]);
  host.say({ k: "begin" });
  steps(2);
  assert.equal(inside(host, stage), "waiting", "nobody sets out alone");
  const guest = new Player({ want: "join", code: host.seat.code.toLowerCase(), seed: 99 });
  assert.equal(guest.seat.seat, 1);
  assert.equal(guest.look(() => r.Run.of(r.arena).seed), 31);
  assert.ok(guest.look(() => here(0) && here(1)) && host.look(() => here(1)), "both are sent the clearing with two fighters");
  assert.notEqual(guest.seat.token, host.seat.token);
  assert.deepEqual(host.last("room").seats, ["here", "here"]);
  assert.equal(new Player({ want: "join", code: host.seat.code }).last("refused").why, "full");
  assert.equal(new Player({ want: "join", code: "ZZZZZ" }).last("refused").why, "unknown");
  assert.equal(new Player({ want: "invite", protocol: protocol + 1 }).last("refused").why, "version");
});

test("either player sets out for both", () => {
  const [host, guest] = pair();
  steps(3);
  assert.equal(inside(host, stage), "waiting");
  guest.say({ k: "begin" });
  steps(1);
  assert.equal(inside(host, stage), "playing");
  assert.equal(host.last("room").phase, "running");
  assert.deepEqual([host.states, guest.states], [2, 1], "nobody needs the whole game again for that");
  assert.equal(host.played, guest.played);
});

test("find a game pairs strangers and leaves private rooms alone", () => {
  const friend = new Player({ want: "invite" }), first = new Player({ want: "find" }), second = new Player({ want: "find" });
  assert.notEqual(first.seat.code, friend.seat.code);
  assert.equal(second.seat.code, first.seat.code);
  const third = new Player({ want: "find" });
  assert.notEqual(third.seat.code, first.seat.code);
  // Nobody is sent to wait beside an empty chair.
  lobby.drop(third);
  assert.notEqual(new Player({ want: "find" }).seat.code, third.seat.code);
});

test("a dropped player is safe, and takes up the same place", () => {
  const [host, guest] = running();
  steps(2);
  assert.ok(inside(host, () => !away(0) && !away(1)));
  lobby.drop(guest);
  steps(1);
  assert.deepEqual(host.last("room").seats, ["here", "away"]);
  assert.ok(inside(host, () => away(1) && here(1)));
  pass(59_000, host);
  const back = new Player(guest.ticket);
  assert.equal(back.seat.seat, 1);
  assert.equal(back.states, 1);
  steps(1);
  assert.ok(inside(host, () => !away(1)));
  assert.deepEqual(host.last("room").seats, ["here", "here"]);
});

test("a line that has gone silent counts as dropped", () => {
  const [host, guest] = running();
  pass(16_000, host);
  assert.equal(guest.closed, true);
  assert.deepEqual(host.last("room").seats, ["here", "away"]);
  assert.ok(host.last("tick"), "quiet lines still hear something");
});

test("nobody waits in the clearing for someone who isn't coming back", () => {
  const [host, guest] = pair();
  lobby.drop(host);
  pass(59_000, guest);
  assert.equal(guest.seat.seat, 1);
  pass(2000, guest);
  assert.equal(guest.seat.seat, 0, "whoever stays becomes the host");
  assert.deepEqual(guest.last("room").seats, ["here", "open"]);
  assert.ok(guest.look(() => here(0) && !here(1)));
  assert.equal(new Player({ want: "join", code: guest.seat.code }).seat.seat, 1);
});

test("the newest tab takes the seat", () => {
  const [host, guest] = running(), again = new Player(guest.ticket);
  assert.equal(guest.closed, true);
  lobby.drop(guest);
  assert.deepEqual(host.last("room").seats, ["here", "here"]);
  const before = guest.played;
  steps(3);
  assert.equal(again.played, 3);
  assert.equal(guest.played, before);
  assert.equal(new Player({ ...guest.ticket, token: "guess" }).last("refused").why, "unknown");
});

test("an empty room stands still, sleeps after ten minutes and wakes from its checkpoint", () => {
  const [host, guest] = running(), { ticket } = host, other = guest.ticket;
  steps(30);
  lobby.drop(host); lobby.drop(guest);
  const tick = () => r.Clock.of(r.arena).tick, stopped = inside(host, tick);
  steps(30);
  assert.equal(inside(host, tick), stopped);
  pass(599_000);
  assert.ok(lobby.matchOf(ticket.code));
  pass(2000);
  assert.equal(lobby.matchOf(ticket.code), undefined);
  const back = new Player(ticket);
  assert.equal(back.look(() => r.Wave.of(r.arena).number), 3);
  assert.deepEqual(back.last("room").seats, ["here", "away"]);
  steps(1);
  assert.ok(inside(back, () => !away(0) && away(1)));
  new Player(other);
  steps(1);
  assert.ok(inside(back, () => !away(1)));
});

test("rooms survive a restart of the server", () => {
  const [host, guest] = running(), tickets = [host.ticket, guest.ticket];
  lobby = open();
  const back = tickets.map(t => new Player(t));
  assert.deepEqual(back.map(p => p.seat.seat), [0, 1]);
  assert.deepEqual(back[1].look(() => [r.Wave.of(r.arena).number, r.Run.of(r.arena).kills, r.fighterIn(1).health, [...r.fighterIn(0).belongings.gifts]]), [3, 8, 80, ["gale-gloves"]]);
  now += 2 * 86_400_000;
  lobby = open();
  assert.equal(disk.size, 0, "old rooms are cleared out");
});

test("a run is saved when a wave begins, and forgotten when it is lost", () => {
  const [host] = running(), { code } = host.seat;
  const hurt = () => { for (const seat of [0, 1]) r.fighterIn(seat).health = 1; };
  inside(host, () => { for (const e of [...r.living.enemies]) r.destroy(e); r.Wave.of(r.arena).queued = 0; });
  for (let i = 0; i < 1200 && disk.get(code).save.wave === 3; i++) steps(1);
  assert.equal(disk.get(code).save.wave, 4);
  assert.equal(disk.get(code).save.partner.health, 80 + 12, "with the health a cleared wave gives back");
  inside(host, hurt);
  for (let i = 0; i < 3600 && inside(host, stage) !== "falling"; i++) steps(1);
  assert.equal(inside(host, stage), "falling");
  const { seed } = inside(host, () => ({ seed: r.Run.of(r.arena).seed }));
  host.say({ k: "again" });
  assert.equal(host.look(stage), "playing");
  assert.notEqual(host.look(() => r.Run.of(r.arena).seed), seed);
  assert.equal(disk.has(code), false);
});

test("a broken game restarts from the checkpoint", t => {
  const [host, guest] = running(), match = lobby.matchOf(host.seat.code);
  t.mock.method(console, "error", () => {});
  match.step = () => { throw new Error("broken"); };
  steps(1);
  assert.ok(host.closed && guest.closed);
  assert.equal(lobby.matchOf(host.seat.code), undefined);
  assert.equal(new Player(host.ticket).look(() => r.Wave.of(r.arena).number), 3);
});

test("leaving gives up the seat, and the last to leave ends the room", () => {
  const [host, guest] = running();
  guest.say({ k: "leave" });
  steps(1);
  assert.deepEqual(host.last("room").seats, ["here", "open"]);
  steps(1);
  assert.ok(inside(host, () => !here(1)), "their fighter is gone at once");
  assert.equal(new Player(guest.ticket).last("refused").why, "unknown");
  assert.equal(new Player({ want: "join", code: host.seat.code }).last("refused").why, "full", "no strangers mid-fight");
  host.say({ k: "leave" });
  assert.equal(disk.size, 0);
  assert.deepEqual(lobby.status, { rooms: 0, playing: 0, players: 0 });
});

test("a full server says so and keeps what it has", () => {
  const hosts = Array.from({ length: 4 }, () => new Player({ want: "invite" }));
  assert.equal(new Player({ want: "invite" }).last("refused").why, "busy");
  assert.ok(hosts.every(h => !h.closed));
  hosts[0].say({ k: "leave" });
  assert.ok(new Player({ want: "invite" }).seat, "a room that ends makes place for another");
});

test("a second game in the same memory starts clean", () => {
  const fresh = new Player({ want: "invite", seed: 8 });
  steps(5);
  const hash = inside(fresh, match => match.game.hash());
  fresh.say({ k: "leave" });
  const [host] = running();
  steps(200);
  host.say({ k: "leave" });
  const rooms = Array.from({ length: 3 }, () => new Player({ want: "invite", seed: 8 }));
  steps(5);
  for (const p of rooms) assert.equal(inside(p, match => match.game.hash()), hash);
});

test("nonsense is ignored", () => {
  const [host, guest] = running(), before = guest.heard.length;
  for (const text of ["", "null", "[]", "{", '{"k":"motion","m":"x"}', '{"k":7}']) lobby.hear(host, text);
  lobby.hear(host, new Uint8Array([9, 9, 9]));
  lobby.hear(new Player(), '{"k":"begin"}');
  lobby.hear(new Player(), new Uint8Array(40));
  steps(2);
  assert.equal(guest.heard.length, before);
  assert.ok(inside(host, () => here(0) && here(1)));
});
