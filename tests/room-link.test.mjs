import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, hostNamed, shelfFor, memory;
const shelf = () => { const kept = new Map(); return { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: k => { kept.delete(k); } }; };
before(async () => {
  rules = await openRules();
  ({ shelfFor } = await rules.load("/src/ux/shelf.ts"));
  memory = await rules.load("/src/ux/kept.ts");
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
test("a ticket is only ever shown to the server that gave it", () => {
  const { sessionStorage: tab, localStorage: all } = globalThis;
  Object.defineProperty(globalThis, "sessionStorage", { value: shelf(), configurable: true });
  Object.defineProperty(globalThis, "localStorage", { value: shelf(), configurable: true });
  try {
    const { seated, stepped, given, wayBack } = memory, server = "https://rooms.example:1";
    const mine = shelfFor(server), other = shelfFor("https://stranger.example:1"), nobody = shelfFor(undefined);
    const change = (shelf, how) => { const before = shelf.read(); shelf.write(before, how(before)); }, places = ({ tab, last, parted }) => ({ tab, last, parted });
    const none = { tab: undefined, last: undefined, parted: undefined }, ticket = { server, code: "BCDFG", token: "secret", guest: true };
    // A friend's invite led here. A clearing of one's own would only be the tab's.
    change(mine, kept => seated(kept, ticket));
    assert.deepEqual(places(mine.read()), { tab: ticket, last: ticket, parted: undefined });
    for (const shelf of [other, nobody]) assert.deepEqual(places(shelf.read()), none);
    // A new tab has only what every tab shares.
    globalThis.sessionStorage.removeItem("montante-room-tab");
    assert.deepEqual(places(mine.read()), { ...none, last: ticket });
    // Only a run is worth going back to.
    assert.equal(wayBack(mine.read()), undefined);
    const run = { ...ticket, who: "friend", begun: true };
    change(mine, kept => seated(kept, run));
    assert.deepEqual(wayBack(mine.read()), run);
    // Stepping out of it keeps the place, but a reload no longer leads there.
    change(mine, kept => stepped(kept, run));
    assert.deepEqual(places(mine.read()), { ...none, last: run });
    assert.deepEqual([wayBack(mine.read()), wayBack(other.read())], [run, undefined]);
    // Looking for somebody else doesn't lose it, and going back for good does.
    const next = { server, code: "XWNBG", token: "another" };
    change(mine, kept => seated(kept, next));
    assert.deepEqual(places(mine.read()), { tab: next, last: run, parted: undefined });
    const second = { ...next, begun: true };
    change(mine, kept => seated(kept, second));
    assert.deepEqual(places(mine.read()), { tab: second, last: second, parted: run });
    // Another server has no say in it.
    change(other, kept => given(kept, run.token));
    change(mine, kept => given(kept, next.token));
    assert.deepEqual(places(mine.read()), { ...none, parted: run });
    change(mine, kept => given(kept, run.token));
    assert.deepEqual(places(mine.read()), none);
    // What earlier editions wrote is no ticket if a part of it is missing.
    globalThis.localStorage.setItem("montante-room", JSON.stringify({ server, code: "BCDFG" }));
    assert.deepEqual(places(mine.read()), none);
  } finally {
    Object.defineProperty(globalThis, "sessionStorage", { value: tab, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: all, configurable: true });
  }
});
