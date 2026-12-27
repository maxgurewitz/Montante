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
;{const draw=renderer.render.bind(renderer);window.qaDraw=on=>{renderer.render=on?draw:()=>{}};}
window.qaAt=(x,z)=>{const v=new T.Vector3(x,1,z).project(camera);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight];};
window.qaState=()=>{
  const v=new T.Vector3(), at=(x,y,z)=>{v.set(x,y,z).project(camera);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight];};
  const actor=encounterBoss();
  const gift=[...document.querySelectorAll("#reward-choices button")].find(b=>!b.hidden), box=gift?.getBoundingClientRect();
  return {mode,wave,health,kills,swing,yaw:cameraYaw,seed:terrainSeed,clock,owned:[...ownedRewards],
    at:[player.x,player.y,player.z],screen:at(player.x,player.y+1,player.z),
    foes:enemies.map(e=>{const p=e.fig.root.position;return {form:e.fig.form,hp:e.hp,cycle:e.cycle,at:[p.x,p.z],screen:at(p.x,p.y+1,p.z)};}),
    boss:actor&&{hp:actor.hp,max:actor.maximum,dead:actor.dead},
    reward:game.dataset.reward,gift:gift&&{id:gift.dataset.item,x:box.x+box.width/2,y:box.y+box.height/2},
    downed, revival, gathering, swinging:swing>=0, notice:document.getElementById("coop-notice").textContent,
    partner:bench&&{health:bench.health,downed:bench.downed,revival:bench.revival,owned:[...bench.ownedRewards],
      at:[bench.player.x,bench.player.y,bench.player.z],screen:at(bench.player.x,bench.player.y+1,bench.player.z),
      reward:bench.reward&&(bench.reward.selectable?"offering":bench.reward.claimedItem?"departing":"arriving"),
      swinging:bench.swing>=0,helpless:!!bench.knockdown,visible:bench.hero.root.visible}};
};
`;
// Lets a script land a clean cut through the same path as the sword.
export const smite = `
// Strike everything within reach of a long arm, through the same path as the sword.
window.qaSmite=(damage=1)=>{
  if(health<=0||link&&!entered)return 0;
  strikeNumber=++strikesStarted;
  const blow=at=>{const s=[new T.Triangle(at.clone(),at.clone().setY(at.y+.6),at.clone().setX(at.x+.2)),new T.Triangle(at.clone().setX(at.x+.2),at.clone().setY(at.y+.6),at.clone().set(at.x+.2,at.y+.6,at.z))];
    return {point:at,travel:new T.Vector3(1,0,0),plane:new T.Plane().setFromNormalAndCoplanarPoint(new T.Vector3(0,0,1),at),speed:14,edgeFraction:.5,edgeSide:1,sweep:s};};
  if(elder&&!elder.dead){const b=elder.bodies.find(b=>b.hp>0),i=b.length>>1,mesh=b.segments[i].shell;const at=mesh.getWorldPosition(new T.Vector3());const w=blow(at);
    bladeStart.copy(w.sweep[0]);bladeFinish.copy(w.sweep[1]);strikeElder(elder,{body:b,index:i,mesh,point:at},w);return 1;}
  if(boss&&!boss.dead){const head=[0,1,2].find(i=>boss.hasHead(i)),mesh=boss.heads[head].mesh??boss.heads[head].node.children[0];const at=mesh.getWorldPosition(new T.Vector3());const w=blow(at);
    reportClaw(boss,{mesh,head,point:at},damage,w,w.sweep[0],w.sweep[1],true,"sword",strikeNumber);return 1;}
  for(const e of [...enemies]){const skin=e.fig.bones[1].node.children[0],at=skin.getWorldPosition(new T.Vector3()),p=e.fig.root.position;
    damageEnemy(e,p.x-player.x,p.z-player.z,Math.hypot(p.x-player.x,p.z-player.z),blow(at),damage,undefined,{skin});}
  return enemies.length;
};`;
// For checks that only read the game's state. Skips every shader, which is
// most of the loading time without a graphics card.
export const blind = `;renderer.render=()=>{};renderer.compileAsync=async o=>o;renderer.initTexture=()=>{};window.qaDraw=()=>{};`;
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
  window.qaSent = () => [...open].map(([id, line]) => id + ":" + line.sent);
  window.qaHeard = async want => {
    const until = clock() + 1000, behind = () => [...open].some(([id, line]) => line.heard < (want[id] ?? 0));
    while (behind() && clock() < until) await new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
    return !behind();
  };
}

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
    const [x, , z] = s.at;
    const foe = s.foes.map(f => ({ ...f, d: Math.hypot(f.at[0] - x, f.at[1] - z) })).sort((a, b) => a.d - b.d)[0];
    if (!foe) { await this.keys(); return this.release(); }
    const dx = foe.screen[0] - s.screen[0], dy = foe.screen[1] - s.screen[1], l = Math.hypot(dx, dy) || 1;
    if (foe.d > 2.2) await this.walk(dx, dy); else await this.keys();
    if (this.mouse) return this.release();
    if (foe.d < 3.6 && s.swing < 0) {
      const { height } = this.page.viewportSize();
      await this.page.mouse.move(s.screen[0] + dx / l * height * .3, s.screen[1] + dy / l * height * .3);
      await this.page.mouse.down(); this.mouse = true;
    }
  }
  async takeGift(s) {
    if (s.reward !== "offering" || !s.gift) return false;
    await this.page.mouse.click(s.gift.x, s.gift.y);
    return true;
  }
}
