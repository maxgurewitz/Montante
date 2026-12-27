// Drives the real game in a headless browser with a clock the script controls.
// Every step advances the game by an exact interval, however long it takes to
// draw, so recordings play back at full speed and runs do not depend on the
// machine. Only this temporary local server exposes the reading hook.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../../", import.meta.url));
const hook = `
import * as rules from "/src/rules/schema.ts";
;{const draw=stage.renderer.render.bind(stage.renderer);window.qaDraw=on=>{stage.renderer.render=on?draw:()=>{}};}
{ const { arena, Wave, Run, Clock, living, Enemy, place, chimera, PartOf } = rules, v = new Vector3();
  const at=(x,y,z)=>{v.set(x,y,z).project(stage.camera);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight];};
  window.qaAt=(x,z)=>at(x,1,z);
  const fighter=f=>f&&{here:f.here,health:f.health,downed:!!f.downed,revival:f.downed?.revival??0,owned:[...f.belongings.gifts],
    at:f.at.toArray(),screen:at(f.at.x,f.at.y+1,f.at.z),swing:f.swing,swinging:f.swing>=0,helpless:f.offBalance,
    lift:f.lift?(f.lift.selectable?"offering":f.lift.descending?"departing":"arriving"):undefined};
  window.qaState=()=>{
    const { game } = farewell?.session ?? session;
    game.enter();
    const wave=Wave.of(arena), run=Run.of(arena), { boss } = hud;
    const gift=[...document.querySelectorAll("#reward-choices button")].find(b=>!b.hidden), box=gift?.getBoundingClientRect();
    return {mode,wave:wave.number,queued:wave.queued,kills:run.kills,stage:run.stage,seed:run.seed,yaw:cameraman.yaw,clock:stage.clock,tick:Clock.of(arena).tick,
      foes:living.enemies.list().map(e=>{const p=place(e),{form,hp}=Enemy.of(e);return {id:e,form,hp,at:[p.x,p.z],screen:at(p.x,p.y+1,p.z)};}),
      boss:boss&&{hp:boss.health,max:boss.maximum,parts:(living.crawlers.count?living.crawlers.list().flatMap(e=>PartOf.from(e).map(place)):boss.health>0?[place(chimera)]:[])
        .map(p=>({at:[p.x,p.z],screen:at(p.x,p.y+.6,p.z),radius:living.crawlers.count?.3:1}))},
      gift:gift&&{id:gift.dataset.item,x:box.x+box.width/2,y:box.y+box.height/2},
      waiting:run.stage==="waiting",online:party.online,notice:document.getElementById("coop-notice").textContent,
      me:fighter(show.me),partner:fighter(show.mate?.f),partnerVisible:!!show.mate?.view.figure.root.visible};
  };
}
`;
// For checks that only read the game's state. Skips every shader, which is
// most of the loading time without a graphics card.
export const blind = `;stage.renderer.render=()=>{};stage.renderer.compileAsync=async o=>o;stage.renderer.initTexture=()=>{};window.qaDraw=()=>{};`;
const chrome = process.env.CHROME_PATH ?? ["/opt/pw-browsers/chromium"].find(existsSync);

export async function serve(extra = "") {
  const server = await createServer({
    root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [{ name: "qa-hook", transform(code, id) { if (id === root + "src/main.ts") return code + hook + extra; } }],
  });
  await server.listen();
  return { url: server.resolvedUrls.local[0], close: () => server.close() };
}

export async function launch() {
  return chromium.launch({ ...(chrome ? { executablePath: chrome } : { channel: "chrome" }),
    args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--mute-audio"] });
}

// Runs in the page before the game loads.
function controlClock() {
  const raf = requestAnimationFrame.bind(window), caf = cancelAnimationFrame.bind(window), real = performance.now.bind(performance);
  let on = false, t = 0, id = 1e9, queue = new Map();
  performance.now = () => on ? t : real();
  window.requestAnimationFrame = f => {
    if (!on) return raf(ts => on ? queue.set(++id, f) : f(ts));
    queue.set(++id, f); return id;
  };
  window.cancelAnimationFrame = i => { queue.delete(i) || caf(i); };
  window.qaTakeClock = () => { t = Math.max(1e6, real()); on = true; };
  window.qaStep = (ms, count = 1) => {
    for (let i = 0; i < count; i++) {
      t += ms;
      const due = queue; queue = new Map();
      for (const f of due.values()) f(t);
      for (const a of document.getAnimations()) {
        if (a.playState === "finished") continue;
        a.pause();
        const end = a.effect.getComputedTiming().endTime, next = (a.currentTime || 0) + ms;
        if (next >= end) a.finish(); else a.currentTime = next;
      }
    }
    // Wait for the picture so a screenshot shows this step and not the last.
    const gl = document.getElementById("field").getContext("webgl2");
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  };
}

// Counts what crosses each line to a room, so steps can wait for all of it.
function countLines() {
  const Real = window.WebSocket, open = new Map();
  window.WebSocket = class extends Real {
    constructor(url, ...rest) {
      const mine = /\/play$/.test(url), id = Math.random().toString(36).slice(2);
      super(mine ? url + "?qa=" + id : url, ...rest);
      if (!mine) return;
      this.qa = { sent: 0, heard: 0 };
      this.addEventListener("open", () => open.set(id, this.qa));
      this.addEventListener("message", () => this.qa.heard++);
      this.addEventListener("close", () => open.delete(id));
    }
    send(data) { if (this.qa) this.qa.sent++; super.send(data); }
    close(...how) { for (const [id, line] of open) if (line === this.qa) open.delete(id); super.close(...how); }
  };
  const clock = performance.now.bind(performance);
  window.qaClock = clock;
  window.qaSent = () => [...open].map(([id, line]) => id + ":" + line.sent);
  window.qaHeard = async want => {
    const until = clock() + 1000, behind = () => [...open].some(([id, line]) => line.heard < (want[id] ?? 0));
    while (behind() && clock() < until) await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
    return !behind();
  };
}

// A run for two, as it is kept between waves.
export const pairSave = save => ({ version: 1, seed: 4242, wave: 2, stage: "fight", health: 100, kills: 0, owned: [], defeated: [], partner: { health: 100, owned: [] }, ...save });

export class Game {
  constructor(page, name) {
    this.page = page; this.name = name; this.errors = []; this.held = new Set(); this.mouse = false; this.time = 0;
    page.on("pageerror", e => this.errors.push(e.stack ?? e.message));
    page.on("console", m => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) this.errors.push(m.text()); });
    page.on("response", r => { if (r.status() >= 400 && !r.url().endsWith("/favicon.ico")) this.errors.push(r.status() + " " + r.url()); });
  }
  static async open(browser, url, { name = "game", width = 640, height = 360, scale = 1, storage = {}, context } = {}) {
    context ??= await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale });
    const page = await context.newPage(), game = new Game(page, name);
    // Silent audio keeps the decoder's real-time clock out of the simulation.
    await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, { "montante-muted": "1", ...storage });
    await page.addInitScript(countLines);
    await page.addInitScript(controlClock);
    await page.goto(url);
    await game.ready();
    return game;
  }
  // Go on from a shared run that was saved on this machine.
  static async resume(browser, url, save, options = {}) {
    const game = await Game.open(browser, url + "?fixture=co-op", options);
    await game.draw(false);
    await game.page.evaluate(s => localStorage.setItem("montante-pair", s), JSON.stringify(pairSave(save)));
    await game.reload(); await game.draw(false);
    await game.page.click("#rejoin");
    return game;
  }
  async ready() {
    await this.page.waitForFunction(() => { const g = document.getElementById("game"); return !g.dataset.boot || g.dataset.boot === "failed"; },
      null, { timeout: 100000, polling: 200 });
    if (await this.page.evaluate(() => document.getElementById("game").dataset.boot))
      throw Error("The game failed to start: " + await this.page.textContent("#subtitle") + "\n" + this.errors.join("\n"));
    await this.page.evaluate(() => window.qaTakeClock());
    await new Promise(r => setTimeout(r, 250));
    this.held.clear(); this.mouse = false;
  }
  async reload() { await this.page.reload(); await this.ready(); }
  draw(on) { return this.page.evaluate(on => window.qaDraw(on), on); }
  state() { return this.page.evaluate(() => window.qaState()); }
  async step(count = 4, ms = 1000 / 60) { this.time += count * ms / 1000; await this.page.evaluate(([ms, n]) => window.qaStep(ms, n), [ms, count]); }
  async scenario(label) {
    await this.page.click("#action"); await this.step(1);
    await this.page.locator("#scenario-options button").filter({ hasText: label }).click();
  }
  async shot(path) { await this.page.screenshot({ path }); }
  async keys(...names) {
    const next = new Set(names);
    for (const k of this.held) if (!next.has(k)) await this.page.keyboard.up(k);
    for (const k of next) if (!this.held.has(k)) await this.page.keyboard.down(k);
    this.held = next;
  }
  async release() { if (this.mouse) { await this.page.mouse.up(); this.mouse = false; } }
  walk(dx, dy) {
    const l = Math.hypot(dx, dy) || 1, names = [];
    if (dx / l > .38) names.push("KeyD"); if (dx / l < -.38) names.push("KeyA");
    if (dy / l > .38) names.push("KeyS"); if (dy / l < -.38) names.push("KeyW");
    return this.keys(...names);
  }
  // A plain brawler: walk to the nearest enemy and swing. It never dodges.
  async brawl(s) {
    const [x, , z] = s.me.at, { screen } = s.me;
    const foe = [...s.foes, ...s.boss?.parts ?? []].map(f => ({ ...f, d: Math.hypot(f.at[0] - x, f.at[1] - z) - (f.radius ?? 0) })).sort((a, b) => a.d - b.d)[0];
    if (!foe) { await this.keys(); return this.release(); }
    const dx = foe.screen[0] - screen[0], dy = foe.screen[1] - screen[1], l = Math.hypot(dx, dy) || 1;
    if (foe.d > 2.2) await this.walk(dx, dy); else await this.keys();
    if (this.mouse) return this.release();
    if (foe.d < 3.6 && !s.me.swinging) {
      const { height } = this.page.viewportSize();
      await this.page.mouse.move(screen[0] + dx / l * height * .3, screen[1] + dy / l * height * .3);
      await this.page.mouse.down(); this.mouse = true;
    }
  }
  // Everything a run asks for: choose gifts, help a fallen partner, fight.
  async play(s) {
    const { me, partner: mate } = s;
    if (await this.takeGift(s)) return;
    if (!me.here || me.downed) { await this.keys(); return this.release(); }
    const near = [...s.foes, ...s.boss?.parts ?? []].some(f => Math.hypot(f.at[0] - me.at[0], f.at[1] - me.at[2]) < 4.5);
    if (mate?.here && mate.downed && !near) return this.stayBeside(s);
    return this.brawl(s);
  }
  async stayBeside({ me, partner: mate }) {
    await this.release();
    if (Math.hypot(mate.at[0] - me.at[0], mate.at[2] - me.at[2]) > 1.2) await this.walk(mate.screen[0] - me.screen[0], mate.screen[1] - me.screen[1]);
    else await this.keys();
  }
  async takeGift(s) {
    if (s.me.lift !== "offering" || !s.gift) return false;
    await this.page.mouse.click(s.gift.x, s.gift.y);
    return true;
  }
}
