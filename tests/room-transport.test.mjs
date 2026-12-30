import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, dial, RoomLink;
const Real = globalThis.WebSocket, sockets = [];
// Stands in for the browser's own.
class Socket extends EventTarget {
  static OPEN = 1;
  readyState = 0; bufferedAmount = 0; sent = []; closed = false;
  constructor(url) { super(); this.url = url; sockets.push(this); }
  send(bytes) { this.sent.push([...bytes]); }
  close() { this.closed = true; }
  open() { this.readyState = 1; this.onopen(); }
  hear(...bytes) { this.onmessage({ data: Uint8Array.from(bytes).buffer }); }
}
before(async () => {
  rules = await openRules();
  ({ dial } = await rules.load("/src/roomTransport.ts"));
  ({ RoomLink } = await rules.load("/src/roomLink.ts"));
  globalThis.WebSocket = Socket;
});
afterEach(() => { sockets.length = 0; });
after(() => { globalThis.WebSocket = Real; rules?.close(); });

const host = { url: "https://rooms.example", local: false, transport: "websocket" };

test("a WebSocket carries packets and the reliable channel side by side", async () => {
  const heard = [], ears = { piece: b => heard.push(["piece", ...b]), packet: b => heard.push(["packet", ...b]), over: () => heard.push(["over"]) };
  const line = dial(host, ears, () => {});
  const [socket] = sockets;
  assert.equal(socket.url, "wss://rooms.example/play");
  socket.open();
  const way = await line;
  assert.equal(way.packet(Uint8Array.of(5, 6)), true);
  way.say(Uint8Array.of(7));
  assert.deepEqual(socket.sent, [[0, 5, 6], [1, 7]]);
  socket.hear(0, 1, 2); socket.hear(1, 3);
  socket.dispatchEvent(new Event("close"));
  assert.deepEqual(heard, [["packet", 1, 2], ["piece", 3], ["over"]]);
});
test("a packet that would have to wait is dropped, and a message isn't", async () => {
  const line = dial(host, { piece() {}, packet() {}, over() {} }, () => {}), [socket] = sockets;
  socket.open();
  const way = await line;
  socket.bufferedAmount = 5000;
  assert.equal(way.packet(Uint8Array.of(1)), false);
  way.say(Uint8Array.of(2));
  assert.deepEqual(socket.sent, [[1, 2]]);
});
test("a long message leaves in pieces that the server takes", async () => {
  const line = dial(host, { piece() {}, packet() {}, over() {} }, () => {}), [socket] = sockets, long = Uint8Array.from({ length: 40000 }, (_, i) => i);
  socket.open();
  (await line).say(long);
  assert.equal(socket.sent.length, 3);
  assert.ok(socket.sent.every(piece => piece[0] === 1 && piece.length <= 16385));
  assert.deepEqual(socket.sent.flatMap(piece => piece.slice(1)), [...long]);
});
test("a server on this computer needs no encryption", () => {
  dial({ url: "http://localhost:8787", local: true, transport: "websocket" }, { piece() {}, packet() {}, over() {} }, () => {});
  assert.equal(sockets[0].url, "ws://localhost:8787/play");
});
test("a link that can't get through calls again, and hangs up when it is closed", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const link = new RoomLink(host, undefined, { hello: () => assert.fail("nobody answered"), message() {}, packet() {}, line() {} });
  assert.equal(sockets.length, 1);
  sockets[0].onerror();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  t.mock.timers.tick(300);
  assert.equal(sockets.length, 2);
  assert.equal(sockets[0].closed, true);
  // Nobody answers this one either, and nobody says no. A sleeping server does that.
  t.mock.timers.tick(10_000);
  assert.equal(sockets[1].closed, true);
  t.mock.timers.tick(1000);
  assert.equal(sockets.length, 3);
  link.close();
  assert.equal(sockets[2].closed, true);
  t.mock.timers.tick(60_000);
  assert.equal(sockets.length, 3);
});
