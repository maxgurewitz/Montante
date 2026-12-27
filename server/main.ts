// The room server: one Bun process that serves the built game and hosts its
// rooms. Run it with "pnpm serve" after "pnpm build:server".
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, normalize } from "node:path";
import type { Conn, RoomFile } from "./lobby";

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

// ---- The games. The build made one file of the shared rules and the lobby.
const { Lobby, limits, warmUp } = await import(join(root, "dist-server/lobby.js")) as typeof import("./lobby");
const lobby = new Lobby(keeper, now, {
  ...limits, rooms: number("MAX_ROOMS", limits.rooms), graceMs: number("GRACE_MS", limits.graceMs), emptyMs: number("EMPTY_MS", limits.emptyMs),
}, files);
warmUp();
const tickMs = 1000 / 60;
if (!stepped) {
  setInterval(() => lobby.tick(), 250);
  let due = performance.now();
  setInterval(() => {
    const at = performance.now();
    // After a long pause, let the time go instead of racing through it.
    if (at - due > 500) due = at;
    for (; due <= at; due += tickMs) lobby.step();
  }, 4);
}

// QA names its lines and counts what crosses them, so a step can wait for
// everything already sent and no result depends on how busy the machine is.
type Line = { sent: number; heard: number };
const lines = new Map<string, Line>();
async function caughtUp(want: string) {
  for (const [id, count] of want.split(",").map(w => w.split(":")))
    for (let i = 0; i < 400 && lines.has(id) && lines.get(id)!.heard < Number(count); i++) await Bun.sleep(1);
}
function advance(ms: number) {
  for (let left = ms; left > .01;) {
    const part = Math.min(left, tickMs);
    left -= part;
    virtual += part;
    const due = parcels.filter(p => p.at <= virtual);
    parcels = parcels.filter(p => p.at > virtual);
    for (const p of due) p.deliver();
    lobby.step();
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

type Socket = { data: { conn?: Conn; id: string; line: Line }; send(data: string | Uint8Array, compress?: boolean): number; close(): void; getBufferedAmount(): number };
const server = Bun.serve({
  port: number("PORT", 8787), hostname: env.HOST ?? "0.0.0.0",
  async fetch(request: Request, self: any) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/play") return self.upgrade(request, { data: { id: searchParams.get("qa") ?? "", line: { sent: 0, heard: 0 } } }) ? undefined : new Response("This address speaks WebSocket", { status: 426 });
    if (pathname === "/health") return Response.json(lobby.status);
    if (stepped && pathname === "/step") {
      await caughtUp(searchParams.get("heard") ?? "");
      advance(Number(searchParams.get("ms")) || 0);
      return Response.json({ now: virtual, sent: Object.fromEntries([...lines].map(([id, line]) => [id, line.sent])) });
    }
    if (stepped && pathname === "/stats") return Response.json(lobby.codes.map(code => {
      const match = lobby.matchOf(code);
      return { code, stage: match?.stage, hash: match?.game.enter().hash() };
    }));
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("", { status: 405 });
    return page(pathname);
  },
  websocket: {
    maxPayloadLength: 32 * 1024, idleTimeout: 60, perMessageDeflate: true,
    open(ws: Socket) {
      if (stepped) lines.set(ws.data.id, ws.data.line);
      ws.data.conn = {
        send: data => carry(() => {
          // Someone who can't keep up would only fall further behind. Start them afresh.
          if (ws.getBufferedAmount() > 2e6) ws.close(); else {
            ws.data.line.sent++;
            // Only a whole game is worth squeezing. A tick is a few bytes.
            ws.send(data, data.length > 1000);
          }
        }),
        close: () => carry(() => ws.close()),
      };
    },
    message(ws: Socket, data: string | Uint8Array) { ws.data.line.heard++; carry(() => lobby.hear(ws.data.conn!, data)); },
    close(ws: Socket) { lines.delete(ws.data.id); const { conn } = ws.data; carry(() => lobby.drop(conn!)); },
  },
});
console.log(`Montante rooms on http://localhost:${server.port} (up to ${number("MAX_ROOMS", limits.rooms)} at once)`);
