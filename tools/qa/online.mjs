// Two browsers and a room server on this machine, all on one scripted clock.
// ROOMS_SERVER is the server's program, which has a repository of its own.
// TRANSPORT=websocket has both sides use that instead of WebTransport.
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { blind, Game, launch, pairSave, serve } from "./game.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url)), binary = process.env.ROOMS_SERVER;
export const transport = process.env.TRANSPORT || "webtransport";

export async function hostRooms({ lag = 0, loss = 0, env = {}, port = 20000 + Math.floor(Math.random() * 20000) } = {}) {
  if (!binary || !existsSync(binary)) throw Error("Set ROOMS_SERVER to the room server's program, montante-rooms");
  const start = async () => {
    const child = spawn(binary, [], { cwd: root, stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, TRANSPORT: transport, PORT: port, HOST: "127.0.0.1", QA_STEPPED: "1", QA_LAG: lag, QA_LOSS: loss, ROOMS_KEY: "qa", ...env } });
    await new Promise((ok, no) => { child.stdout.once("data", ok); child.once("exit", code => no(Error("The room server stopped: " + code))); child.once("error", no); });
    return child;
  };
  let child = await start();
  const url = `http://127.0.0.1:${port}`, ask = path => fetch(url + path).then(r => r.json());
  const stop = () => new Promise(done => { child.once("exit", done); child.kill(); });
  return {
    url, step: (ms, heard = []) => ask(`/step?ms=${ms}&heard=${heard.join(",")}`), stats: () => ask("/stats"), health: () => ask("/health"),
    async restart() { await stop(); child = await start(); },
    close: stop,
  };
}
// The proof of who holds a seat, as the server would sign it.
export function tokenFor(code, seat, key = "qa") {
  const nonce = Buffer.alloc(8, seat + 1);
  return Buffer.concat([nonce, createHmac("sha256", key).update(code).update(Buffer.from([seat])).update(nonce).digest().subarray(0, 16)]).toString("hex");
}

// Notes where every enemy first shows up, or jumps to, and how far outside this
// player's real camera that is. The rules only know what the room was told of
// it. An enemy whose death was guessed and taken back has been seen before.
const watch = `
{ const { Matrix4, Frustum, Vector3 } = await import("three"), { bestiary } = await import("/src/bestiary.ts"), { serial } = await import("/src/rules/ecs.ts"), { cameraOf } = await import("/src/rules/input.ts");
  const frustum=new Frustum(), all=new Matrix4(), v=new Vector3(), known=new Map();
  const spawns=window.qaSpawns=[], round=n=>+n.toFixed(2);
  // Below zero, some of its body could be seen.
  const outside=(camera,x,z,size)=>{
    frustum.setFromProjectionMatrix(all.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    v.set(x,.9*size,z);
    return round(Math.max(...frustum.planes.map(p=>-p.distanceToPoint(v)))-1.1*size);
  };
  const look=()=>{
    if(mode!=="playing"||farewell||dawn)return;
    session.game.enter();
    stage.camera.updateMatrixWorld();
    const { arena, Clock, Enemy, Position, Run, Wave } = rules, tick=Clock.tick[arena];
    for(const e of rules.living.enemies.list()){
      const {x,z}=Position.at(e),form=Enemy.form[e],{size}=bestiary[form],id=[Run.seed[arena],serial(e),form,Enemy.variant[e]].join(":"), was=known.get(id);
      known.set(id,[x,z]);
      if(was&&Math.hypot(was[0]-x,was[1]-z)<4)continue;
      const mine=cameraOf(session.seat??0), {position:c}=stage.camera, {position:r}=mine;
      spawns.push({outside:outside(stage.camera,x,z,size),told:outside(mine,x,z,size),jumped:!!was,form,tick,wave:Wave.number[arena],at:[round(x),round(z)],
        eye:[c.x,c.y,c.z].map(round),toldEye:[r.x,r.y,r.z].map(round),aspect:[round(stage.camera.aspect),round(mine.aspect)]});
    }
  };
  const { render }=stage;
  stage.render=function(...a){look();return render.apply(this,a);};
}
`;

export async function openPair({ lag = 40, loss = 0, width = 640, height = 360, scale = 1, env, extra = "", draw = false, save, linked = false } = {}) {
  // Start from a saved room by leaving the run, and a ticket, in each browser.
  const code = "BCDFG", rooms = await hostRooms({ lag, loss, env }), site = await serve(`
{ const { SharedSession: Shared } = await import("/src/session.ts"), { replay, begin } = Shared.prototype;
  let replays=0, played=0, longest=0, starts=0;
  const spent=[];
  Shared.prototype.begin=function(...a){starts++;return begin.apply(this,a);};
  Shared.prototype.replay=function(){replays++;const n=this.playedTo-this.confirmedTo;played+=n;longest=Math.max(longest,n);const from=qaClock();try{return replay.call(this);}finally{spent.push(qaClock()-from);}};
  window.qaRoom=()=>{const {link,session:s}=party;return {up:!!link?.up,entered:!!s&&!!link?.up&&!s.lost,code:link?.ticket?.code,seat:s?.seat,ahead:s?.ahead,starts,replays,played,longest,
    replayMs:[.5,.95,1].map(q=>+(spent.slice().sort((a,b)=>a-b)[Math.min(spent.length-1,Math.floor(spent.length*q))]??0).toFixed(1))};};
  window.qaLine=on=>party.sleep(!on);
  const line=()=>{const l=party.link?.line;return l?.way?.qa?{id:l.way.qa,...l.tally}:undefined;};
  window.qaSent=()=>{const l=line();return l?[l.id+":"+l.sent.packets+":"+l.sent.bytes]:[];};
  window.qaHeard=async told=>{
    const until=qaClock()+1000, behind=()=>{const l=line(),want=l&&told[l.id];return !!want&&(l.heard.packets<want[0]||l.heard.bytes<want[1]);};
    while(behind()&&qaClock()<until)await new Promise(r=>{const c=new MessageChannel();c.port1.onmessage=r;c.port2.postMessage(0);});
    return !behind();
  };
}
` + watch + (draw ? "" : blind) + extra), browser = await launch();
  // Either ask the server on this computer which certificate to trust, or have
  // the link say so, as it does for a server anywhere else.
  const { host } = new URL(rooms.url), server = linked ? `${host}&cert=${(await fetch(rooms.url + "/rooms.json").then(r => r.json())).hash}` : encodeURIComponent(rooms.url);
  const at = extra => `${site.url}?fixture=co-op&server=${server}&transport=${transport}${extra}`;
  const open = (name, seat, extra = "") => Game.open(browser, at(extra), { name, width, height, scale,
    storage: save ? { "montante-room": JSON.stringify({ server: rooms.url, code, token: tokenFor(code, seat), begun: true }), "montante-room-run": JSON.stringify({ room: code, save: pairSave(save) }) } : {} });
  const pair = await Promise.all([open("host", 0), open("guest", 1, "&seed=77")]);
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
    // How often the two browsers disagreed, or sent what the room couldn't
    // read. Neither should ever happen.
    async faults() { return (await rooms.stats()).reduce((n, room) => n + room.strays + room.odd, 0); },
    // Every enemy that came in, on either screen, and how far outside the picture.
    spawns: async () => (await Promise.all(pair.map(g => g.page.evaluate(() => window.qaSpawns)))).flat(),
    async gather() {
      const [host, guest] = pair;
      await host.page.click("#action"); await step(2);
      await host.page.click("#waiting-invite");
      await until("a code", async () => (await this.room(host)).code && await host.page.isVisible("#waiting-code"));
      const { code } = await this.room(host);
      await guest.page.click("#action"); await step(2);
      await guest.page.click("#waiting-code-in"); await step(2);
      await guest.page.fill("#waiting-join input", code);
      await guest.page.click("#waiting-join button");
      await this.meet();
      return code;
    },
    // Until each of them could say that they are ready.
    async meet() {
      await until("both to be there", async () => (await Promise.all(pair.map(g => g.page.isVisible("#waiting-ready")))).every(Boolean));
      // A press just after a change that nobody asked for doesn't count.
      await step(24);
    },
    // Come back to the saved room, as if the page had been closed for a while.
    async rejoin() {
      for (const g of pair) { await g.page.click("#action"); await step(2); await g.page.click("#waiting-return"); await step(2); }
      await until("both to be back", async () => (await Promise.all(pair.map(g => this.room(g)))).every(r => r.entered), 40);
    },
    async begin() {
      for (const g of pair) { await g.page.click("#waiting-ready"); await step(24); }
      await until("the run to begin", async () => (await Promise.all(pair.map(g => g.state()))).every(s => !s.waiting), 40);
    },
    async close() { await browser.close(); await site.close(); await rooms.close(); },
  };
}
