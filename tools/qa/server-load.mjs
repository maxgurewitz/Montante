// Fills a real room server with pretend players in real time, all of them in
// the middle of a fight, and reports what each room costs. Build the server first.
// node tools/qa/server-load.mjs [rooms] [seconds] [wave]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pairSave } from "./game.mjs";

const [count = 2, seconds = 15, wave = 4] = process.argv.slice(2).map(Number), port = 20000 + Math.floor(Math.random() * 20000);
const root = fileURLToPath(new URL("../../", import.meta.url)), shelf = mkdtempSync(join(tmpdir(), "rooms-"));
// Each room was saved between waves, and its players come back with their tickets.
const letters = "BCDFGHJKLM", codes = Array.from({ length: count }, (_, i) => "BB" + [...String(i).padStart(3, "0")].map(n => letters[n]).join(""));
for (const [i, code] of codes.entries()) writeFileSync(join(shelf, code + ".json"), JSON.stringify({ code, tokens: ["host-" + i, "guest-" + i], keptAt: Date.now(),
  save: pairSave({ seed: 1000 + i, wave, defeated: wave > 5 ? ["chimera"] : [], owned: ["sanguine-amethyst", "cinder-bombs"], partner: { health: 100, owned: ["sanguine-amethyst", "gale-gloves"] } }) }));
const child = spawn(process.env.BUN ?? "bun", ["server/main.ts"], { cwd: root, stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, PORT: port, HOST: "127.0.0.1", ROOMS_DIR: shelf, MAX_ROOMS: count } });
await new Promise((ok, no) => { child.stdout.once("data", ok); child.once("exit", no); child.once("error", no); });
const wait = ms => new Promise(r => setTimeout(r, ms));
const usage = () => {
  const stat = readFileSync(`/proc/${child.pid}/stat`, "utf8").split(") ")[1].split(" ");
  return { cpu: (Number(stat[11]) + Number(stat[12])) / 100, mb: Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, "utf8"))[1]) / 1000 };
};

// The same words and the same inputs that a browser sends.
const { openRules } = await import("../../tests/rules.support.mjs"), rules = await openRules();
const { protocol, readFromRoom, writeInputs } = await rules.load("/src/wire.ts"), { idle, settle } = rules, { giftIds } = await rules.load("/src/rules/schema.ts");

class Player {
  bytes = 0; gaps = []; ticks = 0; hashes = 0; states = 0;
  constructor(hello) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/play`);
    this.socket.binaryType = "arraybuffer";
    this.seated = new Promise(ok => { this.sit = ok; });
    this.entered = new Promise(ok => { this.enter = ok; });
    this.socket.onopen = () => this.say({ k: "hello", protocol, seed: 7, ...hello });
    this.socket.onmessage = ({ data }) => {
      if (typeof data === "string") {
        this.bytes += data.length;
        const m = JSON.parse(data);
        if (m.k === "seat") { this.seat = m.seat; this.sit(m); }
        if (m.k === "tick") this.say({ k: "tick" });
        return;
      }
      this.bytes += data.byteLength;
      const news = readFromRoom(new Uint8Array(data)), now = performance.now();
      if ("state" in news) { this.states++; this.state = news.state; this.enter(); return; }
      if (this.last) this.gaps.push(now - this.last);
      this.last = now;
      this.ticks++;
      if (news.played.hash !== undefined) this.hashes++;
      this.tick = news.played.tick;
      if (!this.timer) this.begin();
    };
  }
  say(m) { if (this.socket.readyState === 1) this.socket.send(JSON.stringify(m)); }
  // Stroll in circles, swing at whatever is near and take the first gift there is.
  begin() {
    let next = this.tick + 6;
    this.timer = setInterval(() => {
      const until = this.tick + 8, inputs = [], first = next;
      for (; next <= until; next++) {
        const t = next / 60 + this.seat * 2, acts = [];
        if (next % 24 === this.seat * 12) acts.push({ k: "strike" });
        if (next % 7 === 0) acts.push({ k: "take", gift: giftIds[next / 7 % giftIds.length] });
        inputs.push(settle({ ...idle(), x: Math.sin(t) * .8, z: Math.cos(t) * .8, acts }));
      }
      if (inputs.length && this.socket.readyState === 1) this.socket.send(writeInputs(first, inputs));
    }, 16);
  }
}
try {
  const before = usage(), players = [];
  for (const [i, code] of codes.entries()) for (const who of ["host-", "guest-"]) players.push(new Player({ want: "return", code, token: who + i }));
  await Promise.all(players.map(p => p.entered));
  await wait(4000);
  for (const p of players) { p.gaps.length = p.bytes = p.ticks = 0; }
  const from = usage(), began = performance.now();
  await wait(seconds * 1000);
  const to = usage(), took = (performance.now() - began) / 1000, gaps = players.flatMap(p => p.gaps).sort((a, b) => a - b);
  console.log(JSON.stringify({ rooms: count, coreShareEach: +((to.cpu - from.cpu) / took / count).toFixed(4), idleMB: Math.round(before.mb), MB: Math.round(to.mb),
    tickGapMs: { median: +gaps[gaps.length >> 1].toFixed(1), p99: +gaps[Math.floor(gaps.length * .99)].toFixed(1), worst: Math.round(gaps.at(-1)) },
    kbPerSecondDown: +(players.reduce((n, p) => n + p.bytes, 0) / players.length / took / 1000).toFixed(2) }));
  console.log(JSON.stringify(await fetch(`http://127.0.0.1:${port}/health`).then(r => r.json())));
  // What is going on in there? Ask each room for its whole game.
  for (const p of players) p.say({ k: "resync" });
  await wait(500);
  const at = players.filter((_, i) => i % 2 === 0).map(({ state }) => { new rules.Game().load(state).enter(); return { stage: rules.Run.of(rules.arena).stage, foes: rules.living.enemies.count + (rules.livingChimera() || rules.livingCentipede() ? 1 : 0), kills: rules.Run.of(rules.arena).kills }; });
  const sum = key => at.reduce((n, room) => n + room[key], 0);
  console.log(JSON.stringify({ fighting: at.filter(r => r.stage === "playing").length, foes: sum("foes"), kills: sum("kills") }));
  assert.ok(sum("foes") + sum("kills") > count, "nobody was fighting");
  assert.ok(players.every(p => p.ticks > seconds * 55 && p.hashes > 0 && p.states < 4), "every room keeps time");
} finally { child.kill(); await new Promise(r => child.once("exit", r)); rmSync(shelf, { recursive: true, force: true }); }
process.exit(0);
