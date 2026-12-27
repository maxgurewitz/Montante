// The room server: one Bun process that serves the built game and hosts its
// rooms. Run it with "pnpm serve" after "pnpm build:server".
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { Lobby, limits, type Conn, type FromWorld, type RoomFile, type ToWorld, type World } from "./lobby";

declare const Bun: any;
const env = process.env, root = import.meta.dirname + "/..";
const number = (name: string, usual: number) => Number.isFinite(Number(env[name] || NaN)) ? Number(env[name]) : usual;
const site = env.SITE_DIR ?? join(root, "dist-qa"), shelf = env.ROOMS_DIR ?? join(root, "rooms");
const stepped = env.QA_STEPPED === "1", lagMs = stepped ? number("QA_LAG", 0) : 0;
mkdirSync(shelf, { recursive: true });

// ---- Checkpoints on disk
const fileOf = (code: string) => join(shelf, code + ".json");
const files: RoomFile[] = readdirSync(shelf).filter(name => /^[A-Z]{5}\.json$/.test(name)).flatMap(name => {
  try { return [JSON.parse(readFileSync(join(shelf, name), "utf8")) as RoomFile]; } catch { return []; }
});
const keeper = {
  write(file: RoomFile) {
    // Replace the old file in one move, so a crash never leaves half of one.
    writeFileSync(fileOf(file.code) + ".new", JSON.stringify(file));
    renameSync(fileOf(file.code) + ".new", fileOf(file.code));
  },
  remove(code: string) { rmSync(fileOf(code), { force: true }); },
};

// ---- Time. QA can stand in for the clock and add delay to every message.
let virtual = 0;
const now = () => stepped ? virtual : Date.now();
let parcels: { at: number; deliver(): void }[] = [];
const carry = (deliver: () => void) => { if (lagMs) parcels.push({ at: virtual + lagMs, deliver }); else deliver(); };

// ---- Worlds
type Running = World & { step(ms: number): Promise<void>; stats(): Promise<unknown> };
const worlds = new Set<Running>();
function makeWorld(hear: (m: FromWorld) => void): World {
  const worker = new Worker(join(root, "dist-server/room.js"));
  const waiting: ToWorld[] = [], stepping: (() => void)[] = [], asking: ((stats: unknown) => void)[] = [];
  let up = false;
  worker.onmessage = ({ data: m }: MessageEvent) => {
    if (m.k === "up") { up = true; for (const w of waiting.splice(0)) worker.postMessage(w); }
    else if (m.k === "stepped") stepping.shift()?.();
    else if (m.k === "stats") asking.shift()?.(m.stats);
    else hear(m);
  };
  worker.onerror = (e: ErrorEvent) => { console.error("room crashed:", e.message); hear({ k: "failed" }); };
  const world: Running = {
    send(m) { if (up) worker.postMessage(m); else waiting.push(m); },
    stop() { worlds.delete(world); worker.terminate(); for (const done of stepping.splice(0)) done(); },
    step: ms => up ? new Promise<void>(done => { stepping.push(done); worker.postMessage({ k: "step", ms }); }) : Promise.resolve(),
    stats: () => up ? new Promise(done => { asking.push(done); worker.postMessage({ k: "stats" }); }) : Promise.resolve(undefined),
  };
  worlds.add(world);
  return world;
}
const lobby = new Lobby(makeWorld, keeper, now, {
  ...limits, worlds: number("MAX_ROOMS", limits.worlds), graceMs: number("GRACE_MS", limits.graceMs), emptyMs: number("EMPTY_MS", limits.emptyMs),
}, files);
if (!stepped) setInterval(() => lobby.tick(), 250);

// QA names its lines and counts what crosses them, so a step can wait for
// everything already sent and no result depends on how busy the machine is.
type Line = { sent: number; heard: number };
const lines = new Map<string, Line>();
async function caughtUp(want: string) {
  for (const [id, count] of want.split(",").map(w => w.split(":")))
    for (let i = 0; i < 400 && lines.has(id) && lines.get(id)!.heard < Number(count); i++) await Bun.sleep(1);
}
async function advance(ms: number) {
  for (let left = ms; left > .01;) {
    const part = Math.min(left, 1000 / 60);
    left -= part;
    virtual += part;
    const due = parcels.filter(p => p.at <= virtual);
    parcels = parcels.filter(p => p.at > virtual);
    for (const p of due) p.deliver();
    await Promise.all([...worlds].map(world => world.step(part)));
    lobby.tick();
  }
}

// ---- The site
const entry = '<meta name="montante-rooms">';
async function page(path: string) {
  // The build may live under /qa/. Serve it from there and from the root.
  let inner = "..";
  try { inner = normalize(decodeURIComponent(path)).replace(/^\/(qa\/)?/, ""); } catch { /* A malformed address names no file. */ }
  if (inner.startsWith("..") || inner.includes("\0")) return new Response("Not found", { status: 404 });
  const file = Bun.file(join(site, inner || "index.html"));
  if (!await file.exists()) return new Response("Not found", { status: 404 });
  if (inner && inner !== "index.html") return new Response(file, { headers: { "cache-control": inner.startsWith("assets/") ? "public,max-age=31536000,immutable" : "no-cache" } });
  return new Response((await file.text()).replace("<head>", "<head>" + entry), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
}

type Socket = { data: { conn?: Conn; id: string; line: Line }; send(text: string): number; close(): void; getBufferedAmount(): number };
const server = Bun.serve({
  port: number("PORT", 8787), hostname: env.HOST ?? "0.0.0.0",
  async fetch(request: Request, self: any) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/play") return self.upgrade(request, { data: { id: searchParams.get("qa") ?? "", line: { sent: 0, heard: 0 } } }) ? undefined : new Response("This address speaks WebSocket", { status: 426 });
    if (pathname === "/health") return Response.json(lobby.status);
    if (stepped && pathname === "/step") {
      await caughtUp(searchParams.get("heard") ?? "");
      await advance(Number(searchParams.get("ms")) || 0);
      return Response.json({ now: virtual, sent: Object.fromEntries([...lines].map(([id, line]) => [id, line.sent])) });
    }
    if (stepped && pathname === "/stats") return Response.json(await Promise.all([...worlds].map(w => w.stats())));
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("", { status: 405 });
    return page(pathname);
  },
  websocket: {
    maxPayloadLength: 32 * 1024, idleTimeout: 60, perMessageDeflate: false,
    open(ws: Socket) {
      if (stepped) lines.set(ws.data.id, ws.data.line);
      ws.data.conn = {
        send: text => carry(() => {
          // Someone who can't keep up would only fall further behind. Start them afresh.
          if (ws.getBufferedAmount() > 2e6) ws.close(); else { ws.data.line.sent++; ws.send(text); }
        }),
        close: () => carry(() => ws.close()),
      };
    },
    message(ws: Socket, text: string | Uint8Array) { ws.data.line.heard++; if (typeof text === "string") carry(() => lobby.hear(ws.data.conn!, text)); },
    close(ws: Socket) { lines.delete(ws.data.id); const { conn } = ws.data; carry(() => lobby.drop(conn!)); },
  },
});
console.log(`Montante rooms on http://localhost:${server.port} (up to ${number("MAX_ROOMS", limits.worlds)} at once)`);
