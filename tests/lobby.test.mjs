// Rooms, codes, seats and timers, with pretend lines, worlds and clock.
import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

let vite, Lobby, protocol;
before(async () => {
  vite = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), logLevel: "error", appType: "custom",
    server: { middlewareMode: true, hmr: false, watch: null, ws: false } });
  ({ Lobby } = await vite.ssrLoadModule("/server/lobby.ts"));
  ({ protocol } = await vite.ssrLoadModule("/src/wire.ts"));
});
after(() => vite.close());

let now, worlds, disk, lobby;
const limits = { worlds: 2, rooms: 4, graceMs: 60_000, emptyMs: 600_000, silentMs: 15_000, keepMs: 86_400_000 };
const makeWorld = hear => { const w = { told: [], stopped: false, hear, send(m) { this.told.push(m); }, stop() { this.stopped = true; } }; worlds.push(w); return w; };
const keeper = { write: file => disk.set(file.code, structuredClone(file)), remove: code => disk.delete(code) };
const open = () => new Lobby(makeWorld, keeper, () => now, limits, [...disk.values()]);
beforeEach(() => { now = 0; worlds = []; disk = new Map(); lobby = open(); });

class Player {
  constructor(hello) { this.heard = []; this.closed = false; if (hello) this.hello(hello); }
  send(text) { this.heard.push(JSON.parse(text)); }
  close() { this.closed = true; }
  say(m) { lobby.hear(this, JSON.stringify(m)); }
  hello(m) { this.say({ k: "hello", protocol, seed: 5, ...m }); }
  last(kind) { return this.heard.filter(m => m.k === kind).at(-1); }
  get seat() { return this.last("seat"); }
  get ticket() { return { want: "return", code: this.seat.code, token: this.seat.token }; }
}
const told = (world, kind) => world.told.filter(m => m.k === kind).map(m => m.place);
// Time passes. Whoever is listed keeps talking.
const pass = (ms, ...players) => { for (let t = 0; t < ms; t += 1000) { now += 1000; for (const p of players) p.say({ k: "tick" }); lobby.tick(); } };
function pair() {
  const host = new Player({ want: "invite" }), guest = new Player({ want: "join", code: host.seat.code });
  return [host, guest];
}
function running() {
  const [host, guest] = pair();
  guest.say({ k: "begin" });
  for (const place of [0, 1]) worlds[0].hear({ k: "admitted", place });
  worlds[0].hear({ k: "keep", save: { version: 1, seed: 5, wave: 3 } });
  return [host, guest];
}

test("a friend joins by code, in any case, and lands in the host's forest", () => {
  const host = new Player({ want: "invite", seed: 31 });
  assert.match(host.seat.code, /^[BCDFGHJKLMNPQRSTVWXZ]{5}$/);
  assert.deepEqual(host.last("room").seats, ["here", "open"]);
  host.say({ k: "begin" });
  assert.equal(worlds.length, 0, "nobody sets out alone");
  const guest = new Player({ want: "join", code: host.seat.code.toLowerCase(), seed: 99 });
  assert.deepEqual([guest.seat.seat, guest.seat.seed], [1, 31]);
  assert.notEqual(guest.seat.token, host.seat.token);
  assert.deepEqual(host.last("room").seats, ["here", "here"]);
  assert.equal(new Player({ want: "join", code: host.seat.code }).last("refused").why, "full");
  assert.equal(new Player({ want: "join", code: "ZZZZZ" }).last("refused").why, "unknown");
  assert.equal(new Player({ want: "invite", protocol: protocol + 1 }).last("refused").why, "version");
});

test("trees felled while waiting come along to the fight", () => {
  const [host, guest] = pair();
  const cut = { tree: "3:4", ring: 2, at: [0, 1, 0], normal: [1, 0, 0], travel: [0, 0, 1], speed: 12, damage: 1 };
  host.say({ k: "deed", d: { k: "hit", id: 4 } });
  assert.equal(guest.last("deed"), undefined);
  host.say({ k: "deed", d: { k: "wood", cut } });
  assert.equal(guest.last("deed").by, 0);
  guest.say({ k: "begin" });
  assert.deepEqual(worlds[0].told[0].cuts, [cut]);
  assert.deepEqual(told(worlds[0], "join"), [0, 1]);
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

test("a dropped player has a minute, then waits for the next wave", () => {
  const [host, guest] = running();
  lobby.drop(guest);
  assert.deepEqual(host.last("room").seats, ["here", "away"]);
  assert.deepEqual(told(worlds[0], "drop"), [1]);
  pass(59_000, host);
  assert.deepEqual(told(worlds[0], "forget"), []);
  const back = new Player(guest.ticket);
  assert.equal(back.seat.seat, 1);
  // Loading the world can take a while. That is not an absence.
  pass(90_000, host, back);
  assert.deepEqual(told(worlds[0], "forget"), []);
  worlds[0].hear({ k: "admitted", place: 1 });
  assert.deepEqual(host.last("room").seats, ["here", "here"]);
  lobby.drop(back);
  pass(61_000, host);
  assert.deepEqual(told(worlds[0], "forget"), [1]);
  assert.deepEqual(host.last("room").seats, ["here", "gone"]);
  const late = new Player(guest.ticket);
  assert.deepEqual(host.last("room").seats, ["here", "gone"], "still out until the wave ends");
  worlds[0].hear({ k: "admitted", place: 1 });
  assert.deepEqual(late.last("room").seats, ["here", "here"]);
});

test("a line that has gone silent counts as dropped", () => {
  const [host, guest] = running();
  pass(16_000, host);
  assert.equal(guest.closed, true);
  assert.deepEqual(host.last("room").seats, ["here", "away"]);
  assert.ok(host.last("tick"), "quiet lines still hear something");
});

test("the newest tab takes the seat", () => {
  const [host, guest] = running(), again = new Player(guest.ticket);
  assert.equal(guest.closed, true);
  lobby.drop(guest);
  worlds[0].hear({ k: "admitted", place: 1 });
  assert.deepEqual(host.last("room").seats, ["here", "here"]);
  worlds[0].hear({ k: "post", to: 1, text: '{"k":"rest"}' });
  assert.ok(again.last("rest"));
  assert.equal(guest.last("rest"), undefined);
  assert.equal(new Player({ ...guest.ticket, token: "guess" }).last("refused").why, "unknown");
});

test("an empty room sleeps after ten minutes and wakes from its checkpoint", () => {
  const [host, guest] = running(), ticket = host.ticket, other = guest.ticket;
  lobby.drop(host); lobby.drop(guest);
  pass(599_000);
  assert.equal(worlds[0].stopped, false);
  pass(2000);
  assert.equal(worlds[0].stopped, true);
  const back = new Player(ticket);
  assert.equal(worlds.length, 2);
  assert.deepEqual([worlds[1].told[0].k, worlds[1].told[0].save.wave], ["start", 3]);
  assert.deepEqual(back.last("room").seats, ["away", "away"]);
  new Player(other);
  assert.deepEqual(told(worlds[1], "join"), [0, 1]);
});

test("rooms survive a restart of the server", () => {
  const [host, guest] = running(), tickets = [host.ticket, guest.ticket];
  lobby = open();
  const back = tickets.map(t => new Player(t));
  assert.deepEqual(back.map(p => p.seat.seat), [0, 1]);
  assert.equal(worlds[1].told[0].save.wave, 3);
  now += 2 * 86_400_000;
  lobby = open();
  assert.equal(disk.size, 0, "old rooms are cleared out");
});

test("a broken world restarts from the checkpoint", () => {
  const [host, guest] = running();
  worlds[0].hear({ k: "failed" });
  assert.ok(worlds[0].stopped && host.closed && guest.closed);
  lobby.drop(host); lobby.drop(guest);
  new Player(host.ticket);
  assert.equal(worlds[1].told[0].save.wave, 3);
});

test("leaving gives up the seat, and the last to leave ends the room", () => {
  const [host, guest] = running();
  guest.say({ k: "leave" });
  assert.deepEqual(host.last("room").seats, ["here", "open"]);
  assert.deepEqual(told(worlds[0], "forget"), [1]);
  assert.equal(new Player(guest.ticket).last("refused").why, "unknown");
  assert.equal(new Player({ want: "join", code: host.seat.code }).last("refused").why, "full", "no strangers mid-fight");
  host.say({ k: "leave" });
  assert.equal(worlds[0].stopped, true);
  assert.equal(disk.size, 0);
  assert.deepEqual(lobby.status, { rooms: 0, worlds: 0, players: 0 });
});

test("a full server says so and keeps what it has", () => {
  for (let i = 0; i < 2; i++) running();
  const [host, guest] = pair();
  guest.say({ k: "begin" });
  assert.equal(guest.last("refused").why, "busy");
  assert.equal(host.closed, false);
  assert.equal(host.last("room").phase, "gathering");
  new Player({ want: "invite" });
  assert.equal(new Player({ want: "invite" }).last("refused").why, "busy");
});

test("nonsense is ignored", () => {
  const [host, guest] = running(), before = worlds[0].told.length;
  for (const text of ["", "null", "[]", "{", '{"k":"motion","m":"x"}', '{"k":"motion","m":[1,2]}', '{"k":7}']) lobby.hear(host, text);
  lobby.hear(new Player(), '{"k":"deed","d":{}}');
  assert.equal(worlds[0].told.length, before);
  assert.equal(guest.last("motion"), undefined);
});
