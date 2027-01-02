import "./rules/stableMath";
import { Vector3 } from "three";
import type { Checkpoint } from "./checkpoint";
import { dayNight } from "./dayNight";
import { bossMusic, FordScore, fieldMusic } from "./ford";
import { Hands } from "./hands";
import { Controls } from "./input";
import { killFlash } from "./killFlash";
import { loadingProgress, paintLoadingProgress } from "./loading";
import { Menus } from "./menus";
import { WaitingRoom } from "./coopView";
import { host, Party, device, reach } from "./party";
import { Pointer } from "./pointer";
import { TitleLook } from "./titleLook";
import { gameplayRecorder } from "./recording";
import { liftDescending } from "./keeperVisit";
import { cyclopsLives, cyclopsWaking } from "./rules/cyclops";
import { centipedeLives, walkingIn } from "./rules/centipede";
import { grizzlyLives, grizzlyWalksIn } from "./rules/grizzly";
import { chimeraLives, chimeraWalksIn } from "./rules/chimera";
import { readRow } from "./rules/columns";
import { Game } from "./rules/ecs";
import { fixtureOf, type FixtureId, outlooksOver } from "./rules/fixtures";
import { setInputs, settle, viewOf } from "./rules/input";
import { begin, bringPartner, enlist, knownFixture, layRun, resume, takeCheckpoint, type Plan } from "./rules/run";
import { isHere, liftOf } from "./rules/fighter";
import { arena, BossStory, Clock, Companion, fighterAt, Lift, living, Position, Run, Wave } from "./rules/schema";
import { setTime, step, ticksPerSecond } from "./rules/time";
import { bossFalling } from "./rules/waves";
import { type RunKind, runStore } from "./runStore";
import { LocalSession, type Session, type SharedSession } from "./session";
import { devFixtures, query, StudyTools } from "./study";
import { Desk } from "./ux/desk";
import { modeOf, type Mode } from "./ux/look";
import type { Kept } from "./ux/kept";
import { campaign, kindOf, pair, type Deed, type Ux } from "./ux/machine";
import { shelfFor } from "./ux/shelf";
import { tabWords } from "./ux/words";
import { Cameraman, type Subject } from "./view/cameraman";
import { Dawn, Farewell } from "./view/farewell";
import type { Moment } from "./view/fighterView";
import { Guide } from "./view/guide";
import { Hud } from "./view/hud";
import { Show } from "./view/show";
import { Stage, type Country } from "./view/stage";
import { openPacks } from "./baked";
import { baking, fetchBosses, fetchModels } from "./modelPack";
import { BodyShades } from "./view/bodyShades";
import { prepareBosses, prepareShaders, uploadLate } from "./view/warmup";
import { seasonOf, type SeasonName } from "./season";
import { bossOrder, nextBoss } from "./bestiary";
import { isBossWave } from "./waves";
import { type Landing, nextWorldSeed, returnSite } from "./worldSeed";

const models = await fetchModels();
if (models) await openPacks(models);
await paintLoadingProgress(50);
const el = (id: string) => document.getElementById(id)!;
const page = el("game"), canvas = el("field") as HTMLCanvasElement;

// ---- What is being played
const seedOverride = query.get("seed");
// The run waiting to resume, which the title already shows: as it was left, or
// at least its landscape.
const requested: FixtureId | undefined = devFixtures && knownFixture(query.get("fixture") === "winter" ? "seasons" : query.get("fixture"))
  || (query.get("boss") === "chimera" ? "chimera" : query.get("play") === pair || query.get("join") ? pair : undefined);
const waiting = seedOverride || requested ? undefined : runStore.best("solo");
// Nobody meets a boss in the first minutes of a new run, so the bosses can wait
// until the title is there. Not so if this run has come close to one, or a
// friend's may have. Fixtures go straight to them.
const near = [waiting, runStore.best("pair")].some(run => run && (!run.save || [0, 4].includes(run.save.wave % 5)));
const bossesLater = baking && !devFixtures && !near && !query.get("join");
async function openBosses() {
  const models = await fetchBosses();
  if (models) await openPacks(models);
}
if (!bossesLater) await openBosses().catch(console.warn);
let saved: Checkpoint | undefined = waiting?.state ? undefined : waiting?.save;
// The page has drawn it already, for its first picture (see opening.ts).
let seed = waiting?.seed ?? nextWorldSeed(document.documentElement.dataset.seed ?? seedOverride);
let fixture: FixtureId | undefined = requested;
const scene = () => fixtureOf(fixture);
const playsScore = () => !devFixtures || !!scene().campaign;

// ---- Around the game
// What the player presses, and what the page, the run and the room have to
// say, goes to the desk. A state machine (src/ux) decides what follows, and
// comes back here with what is to be done and what the page should show.
const desk: Desk = new Desk({
  pick: devFixtures, begins: requested && scene().offer ? requested : undefined, pinned: !!seedOverride, online: reach, device,
}, { scene: requested, invite: query.get("join")?.toUpperCase(), entry: query.get("entry") ?? undefined }, shelfFor(host?.url), { does, shows });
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
const controls = new Controls(() => mode === "playing" && !dawn, () => desk.tell({ k: "back" }), () => desk.tell({ k: "go" }),
  hands.strike, hands.refineAim, hands.leap, hands.trace, hands.press, hands.lift);
const hud = new Hud(stage), guide = new Guide(sound);
const show: Show = new Show(stage, guide, hud, hands, controls, { checkpoint, lost });
const study = new StudyTools(stage, show, cameraman, change);
const shades = new BodyShades();
// The scenes of a fixture that plays by itself lie in a land of their own, and
// each of them starts afresh.
study.stageAnew = (land, begun) => {
  seed = land;
  clearScenes();
  stage.plant(country());
  lay();
  change(() => { begin(); begun(); });
};
study.pilot = play => { hands.pilot = play; };
const pointer = new Pointer(canvas, controls, hands, cameraman, {
  open: () => mode === "playing" && !dawn,
  locked: () => cameraman.locked(subject()),
  at: () => show.mine.at,
  resized: resize,
});
// The far land lies all around the title.
const titleLook = new TitleLook(cameraman.glance, page, () => cameraman.title && mode === "ready" && !document.querySelector("dialog[open]"),
  () => 2 * Math.tan(stage.camera.fov * Math.PI / 360) / stage.camera.zoom / canvas.clientHeight);
const party = new Party(show, show, desk, { seed: () => seed, arrive, fall: lost, tick: playUnseen });
const menus = new Menus(now => desk.tell(now), sound), waitingRoom = new WaitingRoom(now => desk.tell(now));
const recorder = gameplayRecorder(canvas, sound, () => hud.summary);

// Online, opening the menu does not stop the fight.
const live = () => mode === "playing" || (party.online && mode === "paused");
// The clearing is the waiting room until both are ready to set off.
const gathering = () => desk.ux.place.at === "clearing";
// The player's own fighter, or the partner while they are out of the game.
function subject(): Subject {
  const { mine, mate, lifts: lift, field } = show, me = show.me!, common = { lift, field, covered: waitingRoom.covers };
  if (!isHere(me) && mate) return { me: mate.f, at: mate.view.at, ...common };
  return { me, at: mine.at, partner: mate && isHere(mate.f) ? { at: mate.view.at } : undefined, ...common };
}

// ---- Setting out a run
// The season that the run has come to by now. The study has a switch for that
// instead, and the other fixtures have open ground without a year.
const seasonNow = () => scene().campaign ? seasonOf(Run.seed[arena], Wave.number[arena], isBossWave(Wave.number[arena]) && !chimeraLives() && !centipedeLives() && !cyclopsLives() && !grizzlyLives()) : study.picked;
// The title shows the season that a waiting run has come to. Until the game is
// there, that is the one of the picture that it comes into focus from.
const pictured = document.documentElement.dataset.season as SeasonName | undefined;
function country(at = saved?.seed === seed ? saved : undefined): Country {
  return { seed, varied: !!(scene().campaign || scene().ponds), grass: fixture !== "wheellock", season: scene().campaign ? !laidOut && pictured || seasonOf(seed, at?.wave ?? 1, at?.stage === "reward") : study.picked };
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
function reset(newGround: boolean) {
  clearScenes();
  if (newGround) seed = nextWorldSeed(seedOverride, seed);
  laid = fixture;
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

// ---- What the state machine asks for
function does(deed: Deed) {
  fixture = desk.ux.scene as FixtureId | undefined;
  switch (deed.k) {
    case "lay":
      if (deed.land === "kept" && (saved = runStore.best("solo")?.save)) seed = saved.seed;
      laysAnew(deed.land === "new");
      break;
    case "begin":
      anew = mode !== "ready";
      change(begin);
      if (!scene().campaign && !scene().offer && !scene().music) show.announce();
      break;
    case "night": startDawn(); break;
    case "enlist":
      laysAnew(false);
      change(() => enlist(true));
      break;
    case "stand": reopen(deed.kind); break;
    case "resume": resumeRun(runStore.best(deed.kind)!.save!); break;
    case "ready": hands.push({ k: "ready", on: deed.on }); break;
    case "rouse": party.rouse(); break;
    case "call": party.call(); break;
    case "hang up": party.hangUp(deed.leave); break;
    case "share": void party.share(deed.code); break;
    case "chime": sound.arrival(); break;
    case "sound":
      if (deed.to === "on" && sound.awaitingPlayback) sound.unlock();
      else if (sound.enabled !== (deed.to === "on")) sound.toggle();
      break;
    case "reload": location.reload(); break;
  }
}
// The clearing where nobody else has been yet is already as it should be.
let laid: FixtureId | undefined;
function laysAnew(newGround: boolean) {
  const empty = session.game === home && !show.mate && !farewell && !dawn && Run.stage.of(arena) === "waiting";
  if (newGround || laid !== fixture || !gathering() || !empty) reset(newGround);
}
// Nobody looks at the page, but the room should go on hearing from it.
function playUnseen(seconds: number) {
  for (let left = seconds; left > 0; left -= .1) session.frame(Math.min(.1, left));
  session.game.enter();
  party.report();
}
function resumeRun(save: Checkpoint) {
  // A solo run's land and hour are already on the screen behind the menu, unless
  // another tab has kept this one.
  if (save.partner || save.seed !== seed) {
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
}
// Go back into a run exactly as it was left, but stopped, so that nobody is
// hit before they have found themselves on the screen.
function pickUp(state: Uint8Array) {
  home.load(state).enter();
  setInputs([]);
  setTime(Clock.tick[arena] - 1);
  keptAt = Clock.tick[arena];
  seed = Run.seed[arena];
  if (laid !== fixture) study.reset(laid = fixture);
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
let stands: RunKind | undefined;
function reopen(kind: RunKind) {
  try {
    pickUp(runStore.best(kind)!.state!);
    stands = kind;
  } catch (error) { spoiled(kind, error); }
}
function spoiled(kind: RunKind, error: unknown) {
  console.error(error);
  runStore.spoil(kind);
  const save = runStore.best(kind)?.save;
  if (kind === "solo") saved = save;
  seed = save?.seed ?? nextWorldSeed(seedOverride, seed);
  desk.tell({ k: "spoiled", kind });
}

// ---- What the rules say about the run
function checkpoint(at: Checkpoint["stage"]) {
  // A run for two in two places is saved as the room decided it, by the party.
  if (party.online || !campaign(fixture)) return;
  runStore.save(kindOf(fixture), takeCheckpoint(at));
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
  if (!whole || party.online || !campaign(fixture) || dawn || farewell) return;
  session.game.enter();
  if (Run.stage.of(arena) !== "playing" || Clock.tick[arena] === keptAt) return;
  keptAt = Clock.tick[arena];
  runStore.keep(kindOf(fixture), session.game.bytes, { seed: Run.seed[arena], played: Run.played[arena], season: seasonNow() });
}
function lost() {
  if (show.me && isHere(show.me)) farewell = new Farewell(stage, show, session);
  desk.tell({ k: "fell", seen: !!farewell });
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
    desk.tell({ k: "woke" });
  });
  page.setAttribute("data-returning", "");
}

// ---- A room's game
function arrive(next: SharedSession, moved: boolean) {
  const falling = Run.stage.of(arena) === "falling", elsewhere = Run.seed[arena] !== seed || mode === "ready" || !!farewell && !falling;
  session = next;
  if (!moved && !elsewhere) { show.again(); return false; }
  clearScenes();
  seed = Run.seed[arena];
  stage.plant({ ...country(), season: seasonNow() });
  show.begin(next.seat);
  cameraman.place(Position.at(show.me!), elsewhere ? 0 : cameraman.yaw);
  if (elsewhere) {
    dayNight.setHour(study.hour(Wave.number[arena]));
    stage.syncLighting();
  }
  return true;
}

// ---- The page around the picture
// How the run stood when it was last stopped.
let tally = { wave: 1, kills: 0 }, anew = false;
// Until the first run lies there, the loading screen is all there is to show.
let laidOut = false, fresh = true;
function shows(ux: Ux, kept: Kept) {
  if (!laidOut) return;
  const next = modeOf(ux);
  if (next !== mode || fresh) turnTo(next);
  fresh = false;
  if (ux.boot === "ready" && page.dataset.boot) {
    delete page.dataset.boot;
    // It comes into focus from the loading picture, a run that waits as well.
    page.dataset.arrives = "";
    setTimeout(() => { delete page.dataset.arrives; }, 1200);
  }
  page.toggleAttribute("data-gathering", gathering());
  menus.show(ux, kept, tally);
  const chose = waitingRoom.open;
  waitingRoom.show(ux, kept);
  if (chose && !waitingRoom.open) canvas.focus();
  party.watch(ux);
  document.title = tabWords(ux);
  if (!stands) return;
  const kind = stands;
  stands = undefined;
  redraw = true;
  try { nextFrame(last = performance.now()); } catch (error) { spoiled(kind, error); }
}
function turnTo(next: Mode) {
  // After another run has been on the screen, the music starts over as well.
  const again = next === "playing" && anew;
  anew = false;
  mode = next;
  const playing = mode === "playing";
  session.game.enter();
  tally = { wave: Math.max(1, Wave.number[arena]), kills: Run.kills[arena] };
  show.lifts.cancel();
  if (!playing) hud.hush();
  if (playsScore()) {
    sound.score ??= new FordScore();
    if (mode !== "paused") sound.score.follow(musicScene(), again, openingMusic(), bossMusic[foe()]);
  } else if (sound.score) {
    sound.score.pause();
    sound.score = undefined;
  }
  el("music-setting").hidden = !playsScore() && !scene().music;
  syncMedia();
  study.open(playing);
  pointer.release();
  if (!playing) keep();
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
document.addEventListener("visibilitychange", () => {
  desk.tell({ k: "hidden", on: document.hidden });
  syncMedia();
});
window.addEventListener("pagehide", keep);
window.addEventListener("blur", () => desk.tell({ k: "blurred" }));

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
    if (mode === "playing" && desk.ux.place.at === "fight" && !party.online && campaign(fixture)) runStore.spoil(kindOf(fixture));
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
  const dt = halted ? 0 : Math.min(.2, elapsed) * study.pace;
  advance(dt);
  report();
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
// The ring has closed: the rules themselves have begun the run.
function report() {
  party.report();
  if (gathering() && session.game === home && Run.stage.of(arena) !== "waiting") desk.tell({ k: "begun" });
}
function moment(dt: number): Moment {
  const { between } = farewell?.session ?? session;
  return { dt, between, now: (Clock.tick[arena] - 1 + between) * step, idle: mode === "ready" };
}
function draw(dt: number) {
  const { camera, target, meadow, lawn, ponds, clock, renderer, shadows, resolve: { heat } } = stage, { mine, lifts, field, remains } = show;
  show.handsOff = !live() || !!dawn;
  if (!dawn) { show.draw(moment(dt)); }

  // The camera, and whatever only has to be right around it.
  if (dawn) dawn.frame(cameraman);
  else if (farewell) {
    farewell.update(dt);
    if (farewell.over && mode === "dying") desk.tell({ k: "settled" });
  } else if (dt) {
    cameraman.outward = outlooksOver(scene()) && stage.overlooks;
    cameraman.outlook = study.overlooks(mode === "ready");
    titleLook.update(dt);
    cameraman.follow(subject(), dt);
  }
  const leaving = !!farewell?.leaving, middle = leaving ? target : mine.at;
  stage.center(cameraman.easingBack ? target : middle, show.ally);
  if (!outlooksOver(scene()) || !stage.overlooks) stage.round(middle, dt);
  stage.edge = cameraman.edge;
  stage.beyond(middle, farewell || dawn ? 0 : cameraman.lifted, outlooksOver(scene()));
  if (dt) study.clocked(cameraman.lifted || (stage.seen ? .5 : 0), dt);
  meadow?.update(middle, clock, camera);
  lawn?.update(middle, clock, camera);
  stage.trees.breathe(clock, camera.position);
  if (stage.wilds) {
    const foes = field.footing(), boss = field.boss?.root.position;
    stage.wilds.update(live() || mode === "dying" ? dt : 0, clock, camera, [mine.at, ...show.others.map(({ fig }) => fig.root.position), ...show.hounds.map(({ root }) => root.position), ...foes], boss ? [...foes, boss] : foes);
  }
  dawn?.bedBlade();
  stage.footprints.update(clock);
  const waiting = gathering();
  show.drawFairies(dt, { around: dawn && !dawn.walking ? dawn.grip : undefined, watch: !farewell && !dawn, gathering: waiting });

  // The page over the picture.
  const me = show.me!;
  lifts.layButtons(mode === "playing" && !dawn);
  hud.draw(me, !dawn && cameraman.locked(subject()));
  hud.drawPartner(farewell || dawn ? undefined : show.mate, party.partnerName, waiting);
  if (live() && !dawn) guide.draw(me, mine, show.mate, { gathering: waiting, offline: party.offline }, lifts, stage, dt, show.field.cyclopsRig);

  // What is heard.
  mine.hearFeet(me, mode === "playing" && !dawn && dt > 0);
  if (mode !== "paused") sound.score?.follow(musicScene(), false, openingMusic(), bossMusic[foe()]);
  sound.updateMix();

  // The picture.
  const moving = live() || mode === "dying";
  if (moving) killFlash.update(dt);
  // The night after a run is clear.
  if (scene().campaign && !(outlooksOver(scene()) && stage.overlooks)) {
    const on = Run.stage.of(arena) === "playing" && !farewell && !dawn;
    stage.weather?.follow(on ? Wave.weather.of(arena) : undefined, (Run.played[arena] - Wave.weatherFrom[arena]) * step);
  }
  stage.weather?.update(dt, clock, camera, mine.at, [mine.at, ...show.others.map(({ fig }) => fig.root.position), ...show.hounds.map(({ root }) => root.position), ...field.footing()], stage.tall);
  stage.atmosphere.update(moving ? dt : 0, mine.at, stage.tall);
  const { others } = show;
  shadows.update(renderer, mine.figure, others, field.boss, remains.bodies, lifts.keeper?.keeper, show.hounds);
  stage.season.update(moving ? dt : 0);
  stage.follow();
  study.showSeason();
  study.showWeather();
  shades.update(show);
  stage.snow.update(renderer, middle, clock, stage.tall);
  ponds?.draw(renderer, camera, mine.figure, others, show.hounds, clock, moving ? dt : 0, middle);
  heat.begin();
  if (mode !== "dying" && mode !== "dead") show.heat(heat);
  stage.render(...show.wakes);
  dawn?.blend();
}

async function prepare() {
  // Decode the opening during shader preparation. The mixer stays silent until the title is there.
  if (playsScore()) {
    sound.score = new FordScore();
    sound.score.follow("title");
  }
  stage.resize();
  reset(false);
  await shades.load(stage);
  shades.update(show);
  await prepareShaders(stage, show, shades.wear, bossesLater ? [] : bossOrder);
  if (scene().farLand) await study.arrival;
  laidOut = true;
  menus.hear();
  if (document.hidden) desk.tell({ k: "hidden", on: true });
  desk.tell({ k: "loaded" });
  if (desk.ux.place.at !== "title" || !desk.ux.place.stopped) frame(last = performance.now());
  // The first whole picture belongs to the loading screen too.
  await stage.resolve.pace.drawn();
  stage.renderer.setAnimationLoop(frame);
}
export const combatReady = prepare();
// The loading screen has made way.
export function shown() {
  desk.tell({ k: "shown" });
  if (bossesLater) void followBosses().catch(console.warn);
}
// Get the bosses ready behind the title, or between two fights: a piece with
// each frame, and nothing while anybody could be hit. Should one of them be
// here sooner, it is built on the spot.
async function followBosses() {
  const { pace } = stage.resolve, calm = () => !document.hidden && !show.field.boss && !dawn && mode !== "dying" && (!live() || !show.field.figures.length);
  await openBosses();
  pace.turn = async () => {
    do await new Promise(done => setTimeout(done, live() ? 30 : 10));
    while (!calm());
  };
  try { await prepareBosses(stage, show, shades.wear, bossOrder); } finally { pace.turn = undefined; }
}
