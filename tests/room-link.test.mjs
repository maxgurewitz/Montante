import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, hostNamed, shelfFor, browserFor, wayBack, roomStore;
const shelf = () => { const kept = new Map(); return { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: k => { kept.delete(k); } }; };
before(async () => {
  rules = await openRules();
  ({ shelfFor, browserFor } = await rules.load("/src/ux/shelf.ts"));
  ({ wayBack } = await rules.load("/src/ux/kept.ts"));
  ({ roomStore } = await rules.load("/src/roomStore.ts"));
  ({ hostNamed } = await rules.load("/src/roomTransport.ts"));
});
after(() => rules?.close());

const cert = "aB3-_".repeat(8) + "xyz";

test("a link names a server and the certificate to trust", () => {
  assert.deepEqual(hostNamed("some-name.example:41234", cert), { url: "https://some-name.example:41234", local: false, transport: "webtransport", cert });
  assert.deepEqual(hostNamed("203.0.113.7:8787", cert), { url: "https://203.0.113.7:8787", local: false, transport: "webtransport", cert });
  // One with a real certificate needs no introduction.
  assert.deepEqual(hostNamed("rooms.example:443", null), { url: "https://rooms.example", local: false, transport: "webtransport" });
  // One on this computer is asked for its own.
  assert.deepEqual(hostNamed("http://localhost:8787"), { url: "http://localhost:8787", local: true, transport: "webtransport" });
});
test("a link says how to reach its server", () => {
  assert.deepEqual(hostNamed("rooms.example:443", null, "websocket"), { url: "https://rooms.example", local: false, transport: "websocket" });
  assert.deepEqual(hostNamed("http://127.0.0.1:8787", null, "websocket"), { url: "http://127.0.0.1:8787", local: true, transport: "websocket" });
  assert.equal(hostNamed("rooms.example:443", null, "carrier-pigeon"), undefined);
});
test("a damaged link leads nowhere", () => {
  for (const server of ["", "rooms.example", "rooms.example:", "rooms.example:99999", "https://rooms.example:1", "http://rooms.example:1",
    "someone@rooms.example:1", "rooms.example:1/else", "rooms.example:1?a", "rooms.example:1#a", "rooms example:1", "http://localhost.example:1"])
    assert.equal(hostNamed(server, cert), undefined, server);
  for (const cut of [cert.slice(1), cert + "a", cert.slice(1) + "+"]) assert.equal(hostNamed("rooms.example:1", cut), undefined, cut);
});
// A browser without anything in it yet.
async function inNewBrowser(run) {
  const { localStorage: usual } = globalThis;
  Object.defineProperty(globalThis, "localStorage", { value: shelf(), configurable: true });
  try { await run(globalThis.localStorage); } finally { Object.defineProperty(globalThis, "localStorage", { value: usual, configurable: true }); }
}
test("a place in a room is remembered for the server that has the room", () => inNewBrowser(() => {
  const server = "https://rooms.example:1", mine = shelfFor(server), other = shelfFor("https://stranger.example:1"), nobody = shelfFor(undefined);
  const put = (shelf, seat) => { const before = shelf.read(); shelf.write(before, { ...before, seat }); };
  const seat = { code: "BCDFG", who: "partner", begun: false };
  put(mine, seat);
  assert.deepEqual(mine.read().seat, seat);
  for (const shelf of [other, nobody]) assert.equal(shelf.read().seat, undefined);
  // Only a run is worth going back to.
  assert.equal(wayBack(mine.read()), undefined);
  put(mine, { ...seat, begun: true });
  assert.deepEqual(wayBack(mine.read()), { ...seat, begun: true });
  // The copy of a run goes with the last way back to it, and not before.
  const holds = { seed: 3, progress: 700, seat: 1 };
  roomStore.keep("BCDFG", { tick: 0, last: [], state: new Uint8Array(rules.slotBytes()) }, holds);
  put(mine, { ...seat, begun: true, who: "friend" });
  assert.deepEqual(roomStore.best("BCDFG")?.holds, holds);
  put(mine, undefined);
  assert.deepEqual([mine.read().seat, roomStore.best("BCDFG")], [undefined, undefined]);
  // Whatever else lies there is no place.
  for (const odd of ["{", "null", JSON.stringify({ server }), JSON.stringify({ server, code: 7 })]) {
    globalThis.localStorage.setItem("montante-room", odd);
    assert.equal(mine.read().seat, undefined, odd);
  }
}));
test("every server knows this browser by another number, which it keeps", () => inNewBrowser(async store => {
  const [one, two] = ["https://one.example:1", "https://two.example:1"].map(server => [server, browserFor(server)]);
  assert.match(one[1], /^[0-9a-f]{32}$/);
  assert.notEqual(one[1], two[1]);
  assert.equal(browserFor(one[0]), one[1]);
  assert.deepEqual(JSON.parse(store.getItem("montante-browser")), Object.fromEntries([one, two]), "for the next visit");
  // The next visit finds it, unless somebody has tampered with it.
  const again = "https://again.example:1", known = "0123456789abcdef".repeat(2);
  store.setItem("montante-browser", JSON.stringify({ [again]: known }));
  assert.equal(browserFor(again), known);
  const odd = "https://odd.example:1";
  store.setItem("montante-browser", JSON.stringify({ [again]: known, [odd]: "somebody" }));
  assert.match(browserFor(odd), /^[0-9a-f]{32}$/);
  assert.equal(JSON.parse(store.getItem("montante-browser"))[again], known);
}));
