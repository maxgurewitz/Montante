// Fills a real room server with pretend players in real time, and reports what
// each room costs. Build the server first.
// node tools/qa/server-load.mjs [rooms] [seconds]
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const count = Number(process.argv[2] ?? 2), seconds = Number(process.argv[3] ?? 20), port = 20000 + Math.floor(Math.random() * 20000);
const root = fileURLToPath(new URL("../../", import.meta.url)), shelf = mkdtempSync(join(tmpdir(), "rooms-"));
const child = spawn(process.env.BUN ?? "bun", ["server/main.ts"], { cwd: root, stdio: ["ignore", "pipe", "inherit"],
  env: { ...process.env, PORT: port, HOST: "127.0.0.1", ROOMS_DIR: shelf, MAX_ROOMS: count } });
await new Promise((ok, no) => { child.stdout.once("data", ok); child.once("exit", no); child.once("error", no); });
const protocol = Number(/protocol = (\d+)/.exec(readFileSync(root + "src/wire.ts", "utf8"))[1]);
const wait = ms => new Promise(r => setTimeout(r, ms));
const usage = () => {
  const stat = readFileSync(`/proc/${child.pid}/stat`, "utf8").split(") ")[1].split(" ");
  return { cpu: (Number(stat[11]) + Number(stat[12])) / 100, mb: Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${child.pid}/status`, "utf8"))[1]) / 1000 };
};

class Player {
  heard = {}; bytes = 0; gaps = []; health = 100;
  constructor(hello) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/play`);
    this.seated = new Promise(ok => { this.sit = ok; });
    this.entered = new Promise(ok => { this.enter = ok; });
    this.socket.onopen = () => this.say({ k: "hello", protocol, seed: 7, ...hello });
    this.socket.onmessage = ({ data }) => {
      this.bytes += data.length;
      const m = JSON.parse(data);
      this.heard[m.k] = (this.heard[m.k] ?? 0) + 1;
      if (m.k === "seat") { this.seat = m; this.sit(m); }
      if (m.k === "enter") { this.at = m.fighters[m.seat].at; this.say({ k: "ready" }); this.begin(); this.enter(); }
      if (m.k === "world") { const now = performance.now(); if (this.last) this.gaps.push(now - this.last); this.last = now; this.foes = m.foes; }
    };
  }
  say(m) { if (this.socket.readyState === 1) this.socket.send(JSON.stringify(m)); }
  begin() {
    // Take the first gift, then stroll in circles and cut down whatever comes near.
    this.say({ k: "deed", d: { k: "lift", at: [this.seat.seat * 6 - 3, 0, 0], yaw: 0, offers: ["cinder-bombs", "gale-gloves"], hold: false } });
    setTimeout(() => this.say({ k: "deed", d: { k: "pick", item: "cinder-bombs" } }), 1000);
    let t = 0;
    this.timer = setInterval(() => {
      t += 33;
      const x = this.at[0] + Math.sin(t / 900) * 2, z = this.at[2] + Math.cos(t / 900) * 2;
      const head = [t, -1000, 0, 0, ...[100, x, 0, z, 0, 1, 1, 0, 0, x, 12.5, z + 8.4, x, .5, z - 1.1, 1.2, 1.6, 0].map(n => Math.round(n * 1000))];
      this.say({ k: "motion", m: [...head, ...Array(9).fill(0), ...Array(14).fill([0, 0, 0, 2048]).flat()] });
      if (t % 1980 < 33 && this.foes?.length) this.say({ k: "deed", d: { k: "hit", id: this.foes[0][0], away: [0, -1, 1], damage: 1, cut: 1, carry: 1, skin: 0, strike: t,
        blow: { at: [0, 0, 0], normal: [1, 0, 0], travel: [0, 0, -1], speed: 12, edge: [.5, 1], sweep: [] } } });
    }, 33);
  }
}
try {
  const idle = usage(), players = [];
  await Promise.all(Array.from({ length: count }, async (_, i) => {
    const host = new Player({ want: "invite" }), { code } = await host.seated, guest = new Player({ want: "join", code });
    await guest.seated;
    players.push(host, guest);
    const asked = performance.now();
    host.say({ k: "begin" });
    await Promise.all([host.entered, guest.entered]);
    console.log(`room ${i + 1} opened in ${((performance.now() - asked) / 1000).toFixed(1)} s`);
  }));
  for (let i = 0; i < 60 && !players.every(p => p.heard.fight); i++) await wait(1000);
  await wait(4000);
  for (const p of players) { p.gaps.length = 0; p.bytes = 0; }
  const from = usage(), began = performance.now();
  await wait(seconds * 1000);
  const to = usage(), took = (performance.now() - began) / 1000, gaps = players.flatMap(p => p.gaps).sort((a, b) => a - b);
  console.log(JSON.stringify({ rooms: count, coreShareEach: +((to.cpu - from.cpu) / took / count).toFixed(3), idleMB: Math.round(idle.mb), MB: Math.round(to.mb), MBEach: Math.round((to.mb - idle.mb) / count),
    snapshotMs: { median: Math.round(gaps[gaps.length >> 1]), p99: Math.round(gaps[Math.floor(gaps.length * .99)]), worst: Math.round(gaps.at(-1)) },
    kbPerSecondDown: +(players.reduce((n, p) => n + p.bytes, 0) / players.length / took / 1000).toFixed(1) }));
  assert.ok(players.every(p => p.heard.fight && p.gaps.length > seconds * 18), "every room is fighting");
} finally { child.kill(); await new Promise(r => child.once("exit", r)); rmSync(shelf, { recursive: true, force: true }); }
process.exit(0);
