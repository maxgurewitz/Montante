import "./rules/stableMath";
import { Vector3 } from "three";
import type { Checkpoint } from "./checkpoint";
import { dayNight } from "./dayNight";
import { bossMusic, FordScore, fieldMusic } from "./ford";
import { Hands } from "./hands";
import { Controls } from "./input";
import { killFlash } from "./killFlash";
import { loadingProgress, paintLoadingProgress } from "./loading";
import { Menus, type Mode } from "./menus";
import { Party } from "./party";
import { Pointer } from "./pointer";
import { gameplayRecorder } from "./recording";
import { liftDescending } from "./keeperVisit";
import { cyclopsLives, cyclopsWaking } from "./rules/cyclops";
import { centipedeLives, walkingIn } from "./rules/centipede";
import { grizzlyLives, grizzlyWalksIn } from "./rules/grizzly";
import { chimeraLives, chimeraWalksIn } from "./rules/chimera";
import { readRow } from "./rules/columns";
import { Game } from "./rules/ecs";
import { fixtureOf, type FixtureId } from "./rules/fixtures";
import { setInputs, settle, viewOf } from "./rules/input";
import { begin, bringPartner, enlist, knownFixture, layRun, resume, takeCheckpoint, type Plan } from "./rules/run";
import { isHere, liftOf } from "./rules/fighter";
import { arena, BossStory, Clock, Companion, fighterAt, Lift, living, Position, Run, Wave } from "./rules/schema";
import { setTime, step, ticksPerSecond } from "./rules/time";
import { bossFalling } from "./rules/waves";
import { type RunKind, runStore, type Waiting } from "./runStore";
import { LocalSession, type Session, type SharedSession } from "./session";
import { devFixtures, query, StudyTools } from "./study";
import { Cameraman, type Subject } from "./view/cameraman";
import { Dawn, Farewell } from "./view/farewell";
import type { Moment } from "./view/fighterView";
import { Guide } from "./view/guide";
import { Hud } from "./view/hud";
import { Show } from "./view/show";
import { Stage, type Country } from "./view/stage";
import { openPack } from "./baked";
import { fetchModels } from "./modelPack";
import { openLooks, prepareLooks, prepareShaders, uploadLate } from "./view/warmup";
import { seasonOf } from "./season";
import { nextBoss } from "./bestiary";
import { isBossWave } from "./waves";
import { type Landing, nextWorldSeed, returnSite } from "./worldSeed";

const models = await fetchModels();
if (models) await openPack(models);
await paintLoadingProgress(50);
const el = (id: string) => document.getElementById(id)!;
const page = el("game"), canvas = el("field") as HTMLCanvasElement;

// ---- What is being played
const seedOverride = query.get("seed");
// The run waiting to resume, which the title already shows: as it was left, or
// at least its landscape.
const waiting: Waiting | undefined = seedOverride || query.get("fixture") || query.get("boss") ? undefined : runStore.best("solo");
let saved: Checkpoint | undefined = waiting?.state ? undefined : waiting?.save;
let seed = waiting?.seed ?? nextWorldSeed(seedOverride);
const requested = devFixtures && knownFixture(query.get("fixture") === "winter" ? "seasons" : query.get("fixture")) || (query.get("boss") === "chimera" ? "chimera" : undefined);
let fixture: FixtureId | undefined = requested;
const scene = () => fixtureOf(fixture), coop = () => fixture === "co-op", kind = (): RunKind => coop() ? "pair" : "solo";
const playsScore = () => !devFixtures || !!scene().campaign;
let mode: Mode = "ready";

const stage = new Stage(canvas, seed), { sound } = stage;
await stage.load();
await paintLoadingProgress(54);
// The game on this machine alone. A room's game has copies of its own.
const home = new Game().enter();
let session: Session;
let farewell: Farewell | undefined;
let dawn: Dawn | undefined;

const cameraman = new Cameraman(stage);
const hands = new Hands(cameraman, () => show.me);
const controls = new Controls(() => mode === "playing" && !dawn, toggle, launch,
  hands.strike, hands.refineAim, hands.leap, hands.trace, hands.press, hands.lift);
const hud = new Hud(stage), guide = new Guide(sound);
const show: Show = new Show(stage, guide, hud, hands, controls, { checkpoint, lost });
const study = new StudyTools(stage, show, cameraman, change);
const pointer = new Pointer(canvas, controls, hands, cameraman, {
  open: () => mode === "playing" && !dawn,
  locked: () => cameraman.locked(subject()),
  at: () => show.mine.at,
  resized: resize,
});
const party = new Party(show, show, {
  seed: () => seed, enlist: bringCompanion, resume: goOn, clear, gather, leave: toTitle, arrive, tick: playUnseen,
  ready: on => hands.push({ k: "ready", on }),
  chime: () => sound.arrival(),
});
const menus = new Menus({ launch, toggle, leave: leaveRun, start: startRun }, sound);
const recorder = gameplayRecorder(canvas, sound, () => hud.summary);
menus.scenario = fixture;

// Online, opening the menu does not stop the fight.
const live = () => mode === "playing" || (party.online && mode === "paused");
// The clearing is the waiting room until both are ready to set off.
const gathering = () => coop() && !dawn && mode === "playing" && Run.stage.of(arena) === "waiting";
// The player's own fighter, or the partner while they are out of the game.
function subject(): Subject {
  const { mine, mate, lifts: lift, field } = show, me = show.me!, common = { lift, field, covered: party.covers };
  if (!isHere(me) && mate) return { me: mate.f, at: mate.view.at, ...common };
  return { me, at: mine.at, partner: mate && isHere(mate.f) ? { at: mate.view.at } : undefined, ...common };
}

// ---- Setting out a run
// The season that the run has come to by now. The study has a switch for that
// instead, and the other fixtures have open ground without a year.
const seasonNow = () => scene().campaign ? seasonOf(Run.seed[arena], Wave.number[arena], isBossWave(Wave.number[arena]) && !chimeraLives() && !centipedeLives() && !cyclopsLives() && !grizzlyLives()) : study.picked;
// The title shows the season that a waiting run has come to.
function country(at = saved?.seed === seed ? saved : undefined): Country {
  return { seed, varied: !!(scene().campaign || scene().ponds), grass: fixture !== "wheellock" && !scene().face, season: scene().campaign ? seasonOf(seed, at?.wave ?? 1, at?.stage === "reward") : study.picked };
}
// Everyone is in their place, and nobody has begun.
function lay(plan: Partial<Plan> = {}) {
  const [x, z] = scene().stand ?? [0, 3];
  if (!plan.landing) cameraman.place(new Vector3(x, 0, z));
  home.clear().enter();
  keptAt = 0;
  setInputs([]);
  layRun({ seed, players: 1, view: cameraman.view(), ...study.plan(fixture), ...plan });
  session = new LocalSession(show, home);
  show.begin(0, !plan.landing);
}
function clearScenes() {
  dawn?.dispose();
  farewell?.dispose();
  dawn = farewell = undefined;
  page.removeAttribute("data-returning");
}
function reset(newGround = mode !== "ready") {
  clearScenes();
  if (newGround) seed = nextWorldSeed(seedOverride, seed);
  study.reset(fixture);
  stage.plant(country());
  lay();
}
// Change the game between two ticks, as if the player had just looked up.
function change(what: () => void) {
  session.game.enter();
  setInputs([settle(show.read())]);
  what();
  show.shown();
}

// ---- Starting
async function startRun(next: FixtureId | undefined) {
  if (menus.busy) return;
  if (fixtureOf(next).hair && !await fetchLooks()) return;
  party.stepOut();
  // The title already shows the land of the run that is about to begin.
  const newGround = mode !== "ready" || !!saved, stale = newGround || next !== fixture;
  fixture = menus.scenario = next;
  if (devFixtures) nameInAddress(next);
  if (!next) forget();
  if (stale) reset(newGround);
  // Two fighters gather in the clearing first.
  if (!coop()) {
    change(begin);
    if (!scene().campaign && !scene().offer && !scene().music && !scene().face) show.announce();
  }
  ui("playing", mode !== "ready");
}
// The study of the new looks has models that nothing else needs. They come, and
// are made ready, behind the same bar as the game itself.
async function fetchLooks() {
  if (looksReady) return true;
  page.dataset.boot = "loading";
  try {
    await paintLoadingProgress(2, 0);
    // The picture holds still, or it would wait for every shader that is built.
    stage.renderer.setAnimationLoop(null);
    await openLooks(done => loadingProgress(2 + 38 * done, 200));
    await prepareLooks(stage, show, done => loadingProgress(40 + 60 * done, 200));
    return looksReady = true;
  } catch (error) {
    console.error(error);
    menus.say("The new looks could not load.");
    return false;
  } finally {
    delete page.dataset.boot;
    last = performance.now();
    stage.renderer.setAnimationLoop(frame);
  }
}
let looksReady = false;
// Reloading the page brings the same scenario back.
function nameInAddress(id: FixtureId | undefined) {
  const url = new URL(location.href), { searchParams: asks } = url;
  asks.delete("boss");
  asks.delete("entry");
  if (id) asks.set("fixture", id); else asks.delete("fixture");
  if (id !== "co-op") asks.delete("join");
  history.replaceState(history.state, "", url);
}
// ---- The clearing before a run for two
// Whoever was there with the player has gone, and the land stays.
function clear() {
  if (session.game !== home || show.mate) reset(false);
}
function bringCompanion() {
  clear();
  forget();
  change(() => enlist(true));
}
// This player is out of their run. They stand in another clearing, and choose
// who fights beside them.
function gather() {
  reset();
  ui("playing");
}
// Go on with the run that was left with the companion.
function goOn() {
  const run = runStore.best("pair");
  if (run && !pickUp(run, "paused") && run.save) resumeRun(run.save);
}
// Nobody looks at the page, but the room should go on hearing from it.
function playUnseen(seconds: number) {
  for (let left = seconds; left > 0; left -= .1) session.frame(Math.min(.1, left));
  session.game.enter();
  party.frame(gathering());
}
function resumeRun(save: Checkpoint) {
  // A solo run's land and hour are already on the screen behind the menu.
  saved = undefined;
  if (save.partner) {
    seed = save.seed;
    reset(false);
  }
  change(() => {
    if (save.partner) enlist(true);
    resume(save);
  });
  if (scene().campaign) stage.season.settle(seasonNow());
  if (save.stage === "fight") show.announce();
  else {
    dayNight.setHour(study.hour(save.wave, 1));
    stage.syncLighting();
  }
  ui("playing");
}
function forget() {
  if (!coop()) saved = undefined;
  runStore.forget(kind());
}
// Go back into a run exactly as it was left, but stopped, so that nobody is
// hit before they have found themselves on the screen.
function reopen(state: Uint8Array) {
  home.load(state).enter();
  setInputs([]);
  setTime(Clock.tick[arena] - 1);
  keptAt = Clock.tick[arena];
  seed = Run.seed[arena];
  // After a night in the grass the land lies around the old sword.
  stage.plant({ ...country(), season: seasonNow() }, Run.landing.on[arena] ? returnSite(readRow(Run.landing, arena) as Landing) : undefined);
  session = new LocalSession(show, home);
  show.begin(0);
  // A stopped game has a single picture to get everything right. The trees must
  // be there before the felled ones can lie down, and the keeper before the
  // camera can look for him.
  cameraman.place(show.mine.at);
  stage.center(show.mine.at);
  show.draw(moment(0));
  cameraman.resume(viewOf(0), subject());
  dayNight.setHour(hourNow());
  stage.syncLighting();
}
// Show the run that waits. If that fails, this copy of it must not get in the
// way again. The checkpoint is still there.
function pickUp({ state, save }: Waiting, next: "menu" | "paused") {
  if (!state) return false;
  try {
    reopen(state);
    ui(next);
    redraw = true;
    frame(last = performance.now());
    return true;
  } catch (error) {
    console.error(error);
    runStore.spoil(kind());
    if (!coop()) saved = save;
    seed = save?.seed ?? nextWorldSeed(seedOverride, seed);
    reset(false);
    return false;
  }
}

function launch() {
  if (menus.busy) return;
  if (mode === "dead" && party.online) party.playAgain();
  else if (mode === "dead" && scene().campaign && farewell) startDawn();
  else if (mode === "ready" && fixture && requested === fixture && (scene().offer || scene().face || coop())) startRun(fixture);
  else if (mode === "ready" && !fixture && saved) resumeRun(saved);
  else if (mode === "ready" || mode === "dead") menus.askForNew();
  else if (mode === "paused" || mode === "menu") ui("playing");
}
// Escape and the pause button. It is one step back, wherever the player is.
function toggle() {
  if (menus.busy) return;
  if (party.waiting) party.back();
  else if (mode === "playing") ui("paused");
  else if (mode === "paused") { if (!menus.back()) launch(); }
  else if (mode === "dead" && coop()) leaveRun();
}
// Out of the run: to the title, or for a run for two to the clearing.
function leaveRun() {
  if (mode !== "paused" && mode !== "dead") return;
  if (coop()) { party.stepOut(); gather(); }
  else if (mode === "paused") ui("menu");
  else toTitle();
}
function toTitle() {
  reset(!gathering());
  ui("ready");
}

// ---- What the rules say about the run
function checkpoint(at: Checkpoint["stage"]) {
  // A run for two in two places is saved as the room decided it, by the party.
  if (party.online) return;
  runStore.save(kind(), takeCheckpoint(at));
  // Keep the whole game with it, as soon as this frame is over.
  keptAt = -Infinity;
}
// A page can be gone at any time: it is closed or reloaded, or a phone needs
// the memory. So the whole game is kept every few seconds, and whenever it
// stops, but only as a whole frame left it.
const keepEvery = 5 * ticksPerSecond;
let keptAt = 0;
let whole = false;
function keep() {
  if (!whole || party.online || !scene().campaign || dawn || farewell) return;
  session.game.enter();
  if (Run.stage.of(arena) !== "playing" || Clock.tick[arena] === keptAt) return;
  keptAt = Clock.tick[arena];
  runStore.keep(kind(), session.game.bytes, { seed: Run.seed[arena], played: Run.played[arena] });
}
function lost() {
  if (scene().campaign && !party.online) forget();
  if (show.me && isHere(show.me)) farewell = new Farewell(stage, show, session);
  ui(farewell ? "dying" : "dead");
}
function startDawn() {
  const companion = Companion.has(fighterAt(1));
  dawn = new Dawn(stage, show, farewell!, landing => {
    // Even with a pinned seed, clear the path and lift site if the sword
    // landed in water or among the trees.
    seed = nextWorldSeed(seedOverride, seed);
    const next = country(), { name } = stage.season;
    stage.plant({ ...next, season: name }, returnSite(landing));
    return next.season !== name ? next.season : undefined;
  }, landing => {
    // The landscape already changed during the night. Now everyone else does.
    farewell!.dispose();
    farewell = undefined;
    lay({ landing });
  }, landing => {
    clearScenes();
    pointer.release();
    cameraman.take(landing.yaw, show.mine.at);
    change(() => {
      begin();
      if (companion) bringPartner(true);
    });
  });
  page.setAttribute("data-returning", "");
  ui("playing");
}

// ---- A room's game
function arrive(next: SharedSession, moved: boolean) {
  const falling = Run.stage.of(arena) === "falling", elsewhere = Run.seed[arena] !== seed || mode === "ready" || !!farewell && !falling;
  session = next;
  if (!moved && !elsewhere) { show.again(); return; }
  clearScenes();
  seed = Run.seed[arena];
  stage.plant({ ...country(), season: seasonNow() });
  show.begin(next.seat);
  cameraman.place(Position.at(show.me!), elsewhere ? 0 : cameraman.yaw);
  if (elsewhere) {
    dayNight.setHour(study.hour(Wave.number[arena]));
    stage.syncLighting();
  }
  if (falling) lost();
  else if (elsewhere || !live()) ui("playing", mode === "dead");
}

// ---- The page around the picture
function ui(next: Mode, restartMusic = false) {
  mode = next;
  const playing = mode === "playing", ready = mode === "ready";
  show.lifts.cancel();
  if (!playing) hud.hush();
  if (playsScore()) {
    sound.score ??= new FordScore();
    if (mode !== "paused") sound.score.follow(musicScene(), restartMusic, openingMusic(), bossMusic[foe()]);
  } else if (sound.score) {
    sound.score.pause();
    sound.score = undefined;
  }
  el("music-setting").hidden = !playsScore() && !scene().music;
  syncMedia();
  study.open(playing);
  pointer.release();
  if (!playing) keep();
  menus.show({ mode, tally: hud.tally, saved: ready && !fixture ? saved : undefined, partner: coop() ? party.online ? party.who : "companion" : undefined });
}
function syncMedia() {
  recorder.sync(mode);
  if (document.hidden) sound.setScene("silent");
  else if (mode === "ready" || mode === "menu" || mode === "dead") sound.setScene("menu");
  else if (mode === "playing" || mode === "dying") sound.setScene("game");
  else sound.setScene("silent");
}
// The waves have the music of their season. A run begins with its first wave,
// and the fall of a boss brings the next season in.
const seasonOfWave = (wave: number) => seasonOf(Run.seed[arena], Math.max(1, wave));
const field = (wave: number, intermission: number) => fieldMusic(wave, intermission, seasonOfWave(intermission > 0 ? wave + 1 : wave));
function openingMusic() {
  const number = Math.max(1, Wave.number[arena]);
  return field(isBossWave(number) ? number + 1 : number, 0);
}
const foe = () => centipedeLives() ? "centipede" : cyclopsLives() ? "cyclops" : grizzlyLives() ? "grizzly" : chimeraLives() ? "chimera" : nextBoss(BossStory.last.of(arena));
function musicScene() {
  if (mode === "ready" || mode === "menu") return "title";
  if (dawn || gathering()) return "merchant";
  if (mode === "dying" || mode === "dead") return mode === "dead" || farewell?.pulling ? "drag" : "fall";
  const number = Wave.number[arena], intermission = Wave.intermission[arena], visit = show.me ? liftOf(show.me) : 0, visiting = Lift.has(visit);
  const descending = visiting && liftDescending(Lift, visit);
  if (isBossWave(number)) {
    // Call for the roll as the feet plant, before the roar or jaw clacks.
    if (centipedeLives()) return walkingIn() ? "approach" : bossMusic.centipede;
    if (cyclopsLives()) return cyclopsWaking() ? "approach" : bossMusic.cyclops;
    if (chimeraLives()) return chimeraWalksIn() ? "approach" : bossMusic.chimera;
    if (grizzlyLives()) return grizzlyWalksIn() ? "approach" : bossMusic.grizzly;
    return descending || (!visiting && !bossFalling()) ? field(number + 1, 0) : "victory";
  }
  if (visiting) return descending ? field(number, 0) : "merchant";
  return field(number, intermission);
}
// On one machine, the next pack waits for the bar to end.
hands.score = () => {
  const { score, volume } = sound;
  if (!score || party.online || !sound.enabled || !volume.music || !volume.game) return;
  const number = Wave.number[arena], intermission = Wave.intermission[arena], lead = isBossWave(number) ? 0 : score.waveLead(number, intermission, seasonOfWave(number + 1));
  return { hold: lead === undefined, lead, victory: score.waitingForVictory };
};
// Nobody else is waiting, and something is at stake.
const stops = () => mode === "playing" && !party.online && !gathering();
document.addEventListener("visibilitychange", () => {
  party.sleep(document.hidden);
  if (document.hidden && stops()) ui("paused");
  else syncMedia();
});
window.addEventListener("pagehide", keep);
window.addEventListener("blur", () => { if (stops()) ui("paused"); });

// ---- A frame
let last = performance.now();
let redraw = true;
function resize() {
  redraw = true;
  if (stage.resize() || !farewell) cameraman.setZoom(cameraman.zoom());
}
window.addEventListener("resize", resize);
uploadLate(stage, () => { redraw = true; });

function frame(at: number) {
  try { nextFrame(at); } catch (error) {
    // What was kept a moment ago would lead back here. Its checkpoint won't.
    if (mode === "playing" && !party.online) runStore.spoil(kind());
    throw error;
  }
}
function nextFrame(at: number) {
  const elapsed = Math.max(0, (at - last) / 1000), halted = (mode === "paused" || mode === "menu") && !party.online;
  last = at;
  if (halted && !redraw) {
    if (mode === "menu") sound.updateMix();
    return;
  }
  if (!halted) stage.adapt(elapsed);
  redraw = whole = false;
  const dt = halted ? 0 : Math.min(.2, elapsed);
  advance(dt);
  draw(dt);
  recorder.render(at);
  whole = true;
  if (mode === "playing" && Clock.tick[arena] - keptAt >= keepEvery) keep();
}
// The light belongs to how far the wave has come.
function hourNow() {
  const { boss } = hud, size = Wave.size[arena];
  return study.hour(Wave.number[arena], 1 - (boss ? boss.health / boss.maximum : size ? (Wave.queued[arena] + living.enemies.count) / size : 0));
}
// The season changes from where the boss fell, under the sky it fell under.
function followSeason() {
  if (!scene().campaign) return;
  const name = seasonNow()!;
  if (stage.season.name !== name) stage.turnSeason(name, show.bossFellAt ?? show.mine.at);
}
// Bring the game, or the scene that is played after it, to this moment.
function advance(dt: number) {
  stage.clock += dt;
  if (dawn) { dawn.update(dt); return; }
  if (live()) {
    followSeason();
    dayNight.approachHour(hourNow(), dt);
    stage.syncLighting();
  }
  if (!dt || !live() && !farewell) return;
  const scene = farewell?.session;
  if (!scene || scene === session) { session.frame(dt); return; }
  // The room goes on meanwhile, and says when the next run begins.
  if (session.rest) session.frame(dt);
  if (farewell) scene.frame(dt);
}
function moment(dt: number): Moment {
  const { between } = farewell?.session ?? session;
  return { dt, between, now: (Clock.tick[arena] - 1 + between) * step, idle: mode === "ready" };
}
function draw(dt: number) {
  const { camera, target, meadow, lawn, ponds, clock, renderer, shadows, resolve: { heat } } = stage, { mine, lifts, field, remains } = show;
  show.handsOff = !live() || !!dawn;
  if (!dawn) show.draw(moment(dt));

  // The camera, and whatever only has to be right around it.
  if (dawn) dawn.frame(cameraman);
  else if (farewell) {
    farewell.update(dt);
    if (farewell.over && mode === "dying") ui("dead");
  } else if (study.near && mode === "playing") study.frame();
  else if (dt) cameraman.follow(subject(), dt);
  const leaving = !!farewell?.leaving, middle = leaving ? target : mine.at;
  stage.center(cameraman.easingBack ? target : middle);
  meadow?.update(middle, clock, camera);
  lawn?.update(middle, clock, camera);
  if (devFixtures) stage.trees.breathe(clock, camera.position);
  dawn?.bedBlade();
  stage.footprints.update(clock);
  const waiting = gathering();
  show.drawFairies(dt, { around: dawn && !dawn.walking ? dawn.grip : undefined, watch: !farewell && !dawn, gathering: waiting });

  // The page over the picture.
  const me = show.me!, choosing = party.waiting;
  party.frame(waiting);
  if (choosing && !party.waiting) canvas.focus();
  lifts.layButtons(mode === "playing" && !dawn);
  hud.draw(me, !dawn && cameraman.locked(subject()));
  hud.drawPartner(farewell || dawn ? undefined : show.mate, party.partnerName, waiting);
  if (mode === "dead" && party.online) menus.rematch(party.rematch);
  if (live() && !dawn) guide.draw(me, mine, show.mate, { gathering: waiting, offline: party.offline }, lifts, stage, dt, show.field.cyclopsRig);

  // What is heard.
  mine.hearFeet(me, mode === "playing" && !dawn && dt > 0);
  if (mode !== "paused") sound.score?.follow(musicScene(), false, openingMusic(), bossMusic[foe()]);
  sound.updateMix();

  // The picture.
  const moving = live() || mode === "dying";
  if (moving) killFlash.update(dt);
  stage.atmosphere.update(moving ? dt : 0, mine.at, canvas.height);
  const { others } = show;
  shadows.update(renderer, mine.figure, others, field.boss, remains.bodies, lifts.keeper?.keeper, show.hounds);
  stage.season.update(moving ? dt : 0);
  stage.follow();
  study.showSeason();
  stage.snow.update(renderer, middle, clock, canvas.height);
  ponds?.draw(renderer, camera, mine.figure, others, show.hounds, clock, moving ? dt : 0, middle);
  heat.begin();
  if (mode !== "dying" && mode !== "dead") show.heat(heat);
  stage.render(...show.wakes);
  dawn?.blend();
}

async function prepare() {
  // Decode the opening during shader preparation. The mixer stays silent until ui("ready").
  if (playsScore()) {
    sound.score = new FordScore();
    sound.score.follow("title");
  }
  stage.resize();
  if (scene().hair) await openLooks(done => loadingProgress(54 + 4 * done));
  reset(false);
  await prepareShaders(stage, show);
  if (scene().hair) await prepareLooks(stage, show, done => loadingProgress(99 - 12 * (1 - done)));
  // An invitation, a place in a room and an address that asks for certain land
  // all come before the run that was left here. The first two lead straight to
  // the clearing.
  const expected = coop() && party.expected, left = expected ? undefined : !coop() ? waiting : !seedOverride ? runStore.best("pair") : undefined;
  if (!left || !pickUp(left, "menu")) {
    frame(last = performance.now());
    ui(expected ? "playing" : "ready");
  }
  // The first whole picture belongs to the loading screen too.
  await stage.resolve.pace.drawn();
  stage.renderer.setAnimationLoop(frame);
}
export const combatReady = prepare();
