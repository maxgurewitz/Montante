import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { openRules } from "./rules.support.mjs";

let rules, hostNamed, tickets;
const shelf = () => { const kept = new Map(); return { getItem: k => kept.get(k) ?? null, setItem: (k, v) => { kept.set(k, v); }, removeItem: k => { kept.delete(k); } }; };
before(async () => {
  rules = await openRules();
  ({ tickets } = await rules.load("/src/roomLink.ts"));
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
    const mine = { url: "https://rooms.example:1", local: false }, other = { url: "https://stranger.example:1", local: false };
    const ticket = { server: mine.url, code: "BCDFG", token: "secret" };
    tickets.save(ticket);
    assert.deepEqual(tickets.load(mine), ticket);
    assert.equal(tickets.resuming(mine), true);
    assert.equal(tickets.load(other), undefined);
    assert.equal(tickets.resuming(other), false);
    // A new tab has only what every tab shares.
    globalThis.sessionStorage.removeItem("montante-room-tab");
    assert.deepEqual(tickets.load(mine), ticket);
    assert.equal(tickets.load(other), undefined);

    // Only a run is worth going back to.
    assert.equal(tickets.back(mine), undefined);
    const run = { ...ticket, who: "friend", begun: true };
    tickets.save(run);
    assert.deepEqual(tickets.back(mine), run);
    // Stepping out of it keeps the place, but a reload no longer leads there.
    tickets.keep(run);
    assert.equal(tickets.resuming(mine), false);
    assert.equal(tickets.load(mine), undefined);
    assert.deepEqual([tickets.back(mine), tickets.back(other)], [run, undefined]);
    // Looking for somebody else doesn't lose it, and going back for good does.
    const next = { ...ticket, code: "XWNBG", token: "another" };
    tickets.save(next);
    assert.deepEqual([tickets.load(mine), tickets.back(mine)], [next, run]);
    tickets.forget(next);
    assert.deepEqual(tickets.back(mine), run);
    tickets.forget(run);
    assert.equal(tickets.back(mine), undefined);
  } finally {
    Object.defineProperty(globalThis, "sessionStorage", { value: tab, configurable: true });
    Object.defineProperty(globalThis, "localStorage", { value: all, configurable: true });
  }
});
