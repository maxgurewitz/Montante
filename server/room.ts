// One room's fight, in its own worker. Messages and time come from main.ts.
import "./stage";
import type { FromWorld, ToWorld } from "./lobby";

declare const self: { postMessage(m: unknown): void; onmessage: ((e: { data: ToWorld | { k: "step"; ms: number } | { k: "stats" } }) => void) | null };
const say = (m: FromWorld | { k: "up" } | { k: "stepped" } | { k: "stats"; stats: unknown }) => self.postMessage(m);

const { room: world, combatReady } = await import("../src/main");
await combatReady;
const room = world!;
const texts = new WeakMap<object, string>();
room.listen({
  // The same news often goes to both players. Write it out once.
  post(to, m) {
    let text = texts.get(m);
    if (!text) texts.set(m, text = JSON.stringify(m));
    say({ k: "post", to, text });
  },
  keep: save => say({ k: "keep", save }),
  admitted: place => say({ k: "admitted", place }),
});

const tickMs = 1000 / 60, snapshotMs = 50;
let sinceSnapshot = 0, owed = 0, busy = 0, simulated = 0, worst = 0;
function advance(ms: number) {
  owed = Math.min(owed + ms, 250);
  while (owed >= tickMs - .01) {
    owed -= tickMs;
    const t = performance.now();
    room.step(tickMs / 1000);
    const took = performance.now() - t;
    busy += took; simulated += tickMs; worst = Math.max(worst, took);
    if ((sinceSnapshot += tickMs) >= snapshotMs - .01) { sinceSnapshot = 0; room.snapshot(); }
  }
}
self.onmessage = ({ data: m }) => {
  try {
    switch (m.k) {
      case "start": room.start(m.seed, m.save, m.cuts); break;
      case "join": room.join(m.place); break;
      case "ready": room.ready(m.place); break;
      case "drop": room.drop(m.place); break;
      case "forget": room.forget(m.place); break;
      case "motion": room.motion(m.place, m.m); break;
      case "deed": room.deed(m.place, m.d); break;
      case "again": room.again(m.seed); break;
      case "step": advance(m.ms); say({ k: "stepped" }); break;
      case "stats":
        say({ k: "stats", stats: { state: room.state, load: simulated ? busy / simulated : 0, worst, rss: process.memoryUsage().rss / 1e6 } });
        busy = simulated = worst = 0;
        break;
    }
  } catch (error) { console.error("room failed", error); say({ k: "failed" }); }
};
if (process.env.QA_STEPPED !== "1") {
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    try { advance(now - last); } catch (error) { console.error("room failed", error); say({ k: "failed" }); }
    last = now;
  }, 8);
}
say({ k: "up" });
