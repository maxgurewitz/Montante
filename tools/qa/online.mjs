// Two browsers and a room server on this machine, all on one scripted clock.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { blind, Game, launch, serve } from "./game.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

export async function hostRooms({ lag = 0, env = {}, dir = mkdtempSync(join(tmpdir(), "rooms-")), port = 20000 + Math.floor(Math.random() * 20000) } = {}) {
  const start = async () => {
    const child = spawn(process.env.BUN ?? "bun", ["server/main.ts"], { cwd: root, stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, PORT: port, HOST: "127.0.0.1", QA_STEPPED: "1", QA_LAG: lag, ROOMS_DIR: dir, ...env } });
    await new Promise((ok, no) => { child.stdout.once("data", ok); child.once("exit", code => no(Error("The room server stopped: " + code))); child.once("error", no); });
    return child;
  };
  let child = await start();
  const ask = path => fetch(`http://127.0.0.1:${port}${path}`).then(r => r.json());
  const stop = () => new Promise(done => { child.once("exit", done); child.kill(); });
  return {
    url: `ws://127.0.0.1:${port}/play`, step: (ms, heard = []) => ask(`/step?ms=${ms}&heard=${heard.join(",")}`), stats: () => ask("/stats"), health: () => ask("/health"),
    async restart() { await stop(); child = await start(); },
    async close() { await stop(); rmSync(dir, { recursive: true, force: true }); },
  };
}

export async function openPair({ lag = 40, width = 640, height = 360, scale = 1, env, extra = "", draw = false, save } = {}) {
  // Start from a saved room by leaving its file, and each player's ticket, where they belong.
  const dir = mkdtempSync(join(tmpdir(), "rooms-")), tokens = ["host-token", "guest-token"], code = "BCDFG";
  if (save) writeFileSync(join(dir, code + ".json"), JSON.stringify({ code, tokens, keptAt: 0,
    save: { version: 1, seed: 4242, wave: 2, stage: "fight", kills: 0, health: [100, 100], owned: [[], []], defeated: [], ...save } }));
  const rooms = await hostRooms({ lag, env, dir }), site = await serve(`;window.qaRoom=()=>({up:!!link?.up,entered,frozen:worldFrozen,code:link?.ticket?.code,seat:mySeat,sent:link?.sent});
window.qaLine=on=>link.sleep(!on);
window.qaHeal=()=>{if(health>0)setHealth(maxHealth);};
window.qaFoes=()=>enemies.map(e=>({id:e.id,hp:e.hp,at:[e.fig.root.position.x,e.fig.root.position.z],cycle:e.cycle,staggered:!!e.stagger}));
window.qaBoss=()=>elder?{hp:elder.hp,bodies:elder.bodies.filter(b=>b.hp>0).map(b=>b.length),rings:elder.bodies.flatMap(b=>b.hp?b.segments.map(r=>[r.pos.x,r.pos.z]):[]),states:elder.bodies.map(b=>b.attack?.kind??"-")}
  :boss?{hp:boss.hp,heads:[0,1,2].map(i=>boss.hasHead(i)),at:[boss.root.position.x,boss.root.position.z],state:boss.report()[1],moves:boss.report()[0]}:undefined;
// Strike everything within reach of a long arm, through the same path as the sword.
window.qaSmite=(damage=1)=>{
  if(health<=0||!entered)return 0;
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
};` + (draw ? "" : blind) + extra), browser = await launch();
  const at = extra => `${site.url}?fixture=co-op&server=${encodeURIComponent(rooms.url)}${extra}`;
  const open = (name, extra = "") => Game.open(browser, at(extra), { name, width, height, scale,
    storage: save ? { "montante-room": JSON.stringify({ server: rooms.url, code, token: name + "-token" }) } : {} });
  const pair = await Promise.all([open("host"), open("guest", "&seed=77")]);
  // Software rendering takes most of the time. Draw only what will be looked at.
  for (const g of pair) await g.draw(false);
  let late = 0;
  const step = async (count = 2) => {
    for (let i = 0; i < count; i++) {
      const open = pair.filter(g => !g.page.isClosed());
      const sent = (await Promise.all(open.map(g => g.page.evaluate(() => window.qaSent())))).flat();
      const { sent: told } = await rooms.step(1000 / 60 * 2, sent);
      await Promise.all(open.map(async g => {
        if (!await g.page.evaluate(told => window.qaHeard(told), told)) late++;
        await g.step(2);
      }));
    }
  };
  const until = async (what, test, seconds = 20) => {
    for (let t = 0; t < seconds; t += 4 / 30) { if (await test()) return; await step(4); }
    throw Error("Still waiting for " + what);
  };
  return {
    rooms, browser, pair, step, until, at,
    get late() { return late; },
    async shoot(name) {
      for (const g of pair) { await g.draw(true); await g.step(1); await g.shot(`${name}-${g.name}.png`); await g.draw(false); }
    },
    room: g => g.page.evaluate(() => window.qaRoom()),
    async gather() {
      const [host, guest] = pair;
      await host.page.click("#action"); await step(2);
      await host.page.click("#waiting-invite");
      await until("a code", async () => (await this.room(host)).code && await host.page.isVisible("#waiting-code"));
      const { code } = await this.room(host);
      await guest.page.click("#action"); await step(2);
      await guest.page.fill("#waiting-join input", code);
      await guest.page.click("#waiting-join button");
      await until("both to be seated", async () => !await host.page.isDisabled("#waiting-begin") && !await guest.page.isDisabled("#waiting-begin"));
      return code;
    },
    // Come back to the saved room, as if the page had been closed for a while.
    async rejoin() {
      for (const g of pair) { await g.page.click("#rejoin"); await step(2); }
      await until("both to be back", async () => (await Promise.all(pair.map(g => this.room(g)))).every(r => r.entered), 40);
    },
    async begin() {
      await pair[0].page.click("#waiting-begin");
      await until("the run to begin", async () => (await Promise.all(pair.map(g => this.room(g)))).every(r => r.entered), 40);
    },
    async close() { await browser.close(); await site.close(); await rooms.close(); },
  };
}
