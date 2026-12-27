import { Wheellock, pistolStats, type PistolRound } from "./wheellock";
import { RidingOutfit } from "./ridingOutfit";
import { gameplayRecorder } from "./recording";
import { Atmosphere } from "./atmosphere";
import { fairyWords, fallenHeadLines } from "./fairyScript";
import { FairyTutorial } from "./fairyTutorial";
import { FairyDialogue } from "./fairyDialogue";
import { killFlash, type KillPulse } from "./killFlash";
import { Chimera, type ChimeraHead } from "./chimera";
import { CentipedeBoss, type SegmentHit } from "./centipede";
import { advanceAttack, heavyAttacks, greatarrowImpact, stompStagger, HeavyStumble, lethalLaunch, type HeavyAttack, type StaggerImpact } from "./heavyAttack";
import { PlayerKnockdown, rollPlants } from "./playerKnockdown";
import { PoseHistory, type FallMotion } from "./weightedRagdoll";
import { DeathScene } from "./deathScene";
import { DawnReturn, approachDistance } from "./dawnReturn";
import { DeathDrag } from "./deathDrag";
import { ObstacleStumble } from "./stumble";
import * as T from "three";
import {
  armArc,
  steer,
  turnSkid,
  SkidApproach,
  BladeTurn,
  BerserkerArmbands,
  stepFrequency,
  combatCadence,
  recoverFacing,
  swingTiming,
  swingPhase,
  cutProgress,
  slashArc,
  slashDriveStart,
  swordContactInterval,
  cutStart,
  cutEnd,
  sprintSpeed,
  wingedSprintSpeed, sprintCameraEffort,
  type RunPose,
} from "./motion";
import { SwingRedirect, StrokeAim, catchArc, strikeTurn } from "./swingRedirect";
import { WheelingStroke } from "./wheelingStroke";
import { verticalAim } from "./verticalAim";
import { SlashSteps } from "./slashSteps";
import { featherCloak } from "./featherCloak";
import { AttackCircle, DizzySteps, Whirlwind, whirlwindBladeScale, whirlwindCooldown } from "./whirlwind";
import { berserkerArmband, galeGlove } from "./heroSurface";
import { cloud } from "./splats";
import { CinderBombs, bombCooldown, bombDamage, mainBlast, fixtureBlast, blastContact, blastBlow } from "./cinderBombs";
import { SlamWave } from "./slamWave";
import { RageSteam } from "./rageSteam";
import { PairedFitting, CloakFitting, BeltFitting, PistolFitting, swordFitAt, type RewardFitting } from "./rewardFitting";
import { BossCamera, bossZoom, gameplayFar, placeBossOffscreen } from "./bossCamera";
import { featherJump, LeapArc, normalLeapCeiling, slamDamageFraction, slamRadius } from "./leapArc";
import { liftRadius } from "./keeperLift";
import { BossRewards, openingDistance, openingLiftDistance, rewards, type RewardId, type RewardSlot } from "./bossRewards";
import { clothCenterZ } from "./rewardCanvas";
import { Navigation } from "./navigation";
import { amethystOnCloth, amethystSeat, swordAmethyst } from "./swordAmethyst";
import { moccasin } from "./rewardModels";
import { Fairy } from "./fairy";
import { Vigil, fairyLight, haloRadius } from "./fairyLight";
import { FairyHealing } from "./fairyHealing";
import { isBossWave, waveHealTarget } from "./waves";
import { FigureShadows } from "./shadows";
import { AirWake } from "./airWake";
import { enemyImageLoads } from "./enemyAtlases";
import { SplatResolve } from "./resolve";
import { bindRewardChoices, Controls } from "./input";
import { ChimeraWake } from "./chimeraWake";
import { Footprints } from "./footprints";
import { GroundDirt, type PawContact } from "./groundDirt";
import { BloodSpill, type BloodReceiver, type IchorEvent } from "./blood";
import type { EnemyWounds } from "./enemyWounds";
import { FighterBlood } from "./spatter";
import { bladeBlow, bladeContact, type Blow } from "./sever";
import { greatsword, graftSections, pointCenter, pointStandZ } from "./greatsword";
import { BladeSweepPath, SwordHitbox } from "./swordHitbox";
import { EnemyProjectiles, fighterContact, type ProjectileKind } from "./enemyProjectiles";
import { trackGreatarrow } from "./greatbow";
import { jackalMeleeTravel } from "./jackalMotion";
import { trackAcid, VultureAcid, type VultureCast } from "./vultureAcid";
import { vultureForm, vultureSpit, acidReleased, bestiary, hitsBySize, meleeAttacks, attackTravel, advanceMelee, meleeTiming, strikeBeat, monkeyAttack, monkeyForm, monkeyThrow, greatbow, jackalAttack, jackalForm, jackalFirstWave, jackalMelee, waveSpawnSlot, type BossKind, type JackalMelee } from "./bestiary";
import { Figure, DeathFX } from "./figures";
import { creatureSurfaces, ImpactPrograms } from "./impactPrograms";
import { TreeField } from "./trees";
import { GameSound } from "./gameSound";
import { onAudioInput } from "./audioStart";
import { FordScore, fieldMusic, entranceSeconds as scoredEntranceSeconds } from "./ford";
import { addWorldLighting, dayNight, waveHour } from "./dayNight";
import { createGround, groundY } from "./world";
import { nextWorldSeed, type ReturnSite } from "./worldSeed";
import { Meadow } from "./meadow";
import { loadingProgress, paintLoadingProgress } from "./loading";
import { chance, seedChance } from "./chance";
import { loadRun, saveRun, type Checkpoint } from "./checkpoint";
import { Companion, type Sight } from "./companion";
import { haunt } from "./ghostLift";
import { Wardrobe, type Livery } from "./livery";
import { PartnerMarker, WaitingRoom } from "./coopView";

const pondAssets=import("./ponds");
await paintLoadingProgress(32);
const el = (id: string) => document.getElementById(id)!;
const game = el("game");

const action = el("action") as HTMLButtonElement;
const replaceDialog = el("replace-run") as HTMLDialogElement;
const pause = el("pause") as HTMLButtonElement;
const canvas = el("field") as HTMLCanvasElement;
let renderer: T.WebGLRenderer;
try {
  renderer = new T.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance",
  });
} catch (error) {
  const failure = new Error("Could not create the WebGL 2 renderer", { cause: error });
  failure.name = "WebGLStartupError";
  throw failure;
}

const scene = new T.Scene();
const syncSceneLights = addWorldLighting(scene);
const vignette = game.querySelector<HTMLElement>(".vignette")!;
let lastVignette = -1;
function syncWorldLighting() {
  syncSceneLights();
  if (lastVignette !== dayNight.vignetteOpacity) {
    lastVignette = dayNight.vignetteOpacity;
    vignette.style.opacity = String(lastVignette);
  }
}
let camera = new T.PerspectiveCamera(46, 1, 0.12, gameplayFar);
let bossCamera = new BossCamera();
const cameraHeight = 12.5,
  cameraBack = 8.4,
  cameraAimHeight = .5,
  lookAhead = 1.1;
const keeperBaseRange = Math.hypot(cameraHeight-cameraAimHeight,cameraBack+lookAhead);
const query = new URLSearchParams(location.search);
const seedOverride=query.get("seed");
// The title screen already shows the landscape of the run waiting to resume.
let savedRun=seedOverride || query.get("fixture") || query.get("boss") ? undefined : loadRun();
let terrainSeed=savedRun?.seed ?? nextWorldSeed(seedOverride);
let fairy = new Fairy();
fairyLight.value.position = fairy.root.position;
// World XZ, cut radius and vertical displacement of the turf over the lift.
const liftOpening=new T.Vector4(0,0,0,0), clothClearing=new T.Vector3();
const ground=createGround(scene,terrainSeed,fairy.root.position,liftOpening,clothClearing);
const {update:updateGround,sampleSurface,lampUniforms,material:terrainMaterial,turf}=ground;
const trees = new TreeField(scene,groundY);
updateGround(0, 0);
await paintLoadingProgress(46);
let hero = new Figure(false, 0);
function weather(fighter:Figure) {
  fighter.root.traverse(part=>{
    if(part instanceof T.Mesh && part.material instanceof T.ShaderMaterial && part.material.uniforms.weather)
      part.material.defines.BAKED_FIGHTER=1;
  });
}
weather(hero);
let rageSteam=new RageSteam(hero.root.getObjectByName("head")!);
scene.add(rageSteam.mesh);
let fighterTorso = hero.root.getObjectByName("spine")!;
let healing = new FairyHealing(fairy, hero.root);
for (const { node } of hero.bones) healing.bind(node.children[0] as T.Mesh);
let fighterBlood = new FighterBlood(hero);
let groundDirt = new GroundDirt(hero.root);
const footprints=new Footprints(sampleSurface,liftOpening,terrainMaterial,turf);
scene.add(footprints.mesh);
let slamWave = new SlamWave();
let bombs = new CinderBombs(hero.root.getObjectByName("thigh-left"), at=>sound.castBombs(at),
  {player:hero.root.position, targets:bombTargets});
const enemyProjectiles = new EnemyProjectiles(groundDirt);
const vultureAcid = new VultureAcid((at,first)=>sound.acidSplash(at,first));
let playerBeforeStep = new T.Vector3();
let observedPlayerVelocity = new T.Vector2();
const shotOrigin = new T.Vector3();
const rockOrientation = new T.Quaternion();
const rangedScreen = new T.Vector3();
const previousFist=new T.Vector3(), meleePoint=new T.Vector3();
scene.add(bombs.root,enemyProjectiles.root);
hero.bones[0].node.add(bombs.belt);
scene.add(hero.root, groundDirt.mesh, fairy.root, healing.sparks, slamWave.mesh);
// Two fighters can share the field. The code below always works on the one
// whose state is loaded in the module's variables: normally the local player.
// asFighter() swaps in the other one for the length of a call.
type Seat = 0 | 1;
interface Pilot {
  readonly jumpHeld: boolean;
  // Set when movement already points along the world's axes, not the screen's.
  readonly world?: boolean;
  heading?: number;
  movement(out: T.Vector2): T.Vector2;
  sighting(): number | undefined;
}
let pilot: Pilot;
let seat: Seat = 0;
type Mode = "ready" | "menu" | "playing" | "paused" | "dying" | "dead";
let deathScene: DeathScene | undefined;
type Enemy = {
  fig: Figure;
  hp: number;
  damage: number;
  phase: number;
  timer: number;
  cycle: number;
  hit: boolean;
  stagger?: {
    age: number;
    duration: number;
    distance: number;
    direction: T.Vector2;
  };
  pace: number;
  pursuit: number;
  attackDistance: number;
  aimPoint?: T.Vector3;
  acidCast?: VultureCast;
  lastJackalMelee?: JackalMelee;
  velocity: T.Vector3;
  attackSide: number;
  ordinaryBeforeHeavy: number;
  voiceIn: number;
  heavy?: HeavyAttack;
  // The fighter it is after.
  prey?: Seat;
};
const maxHealth = 100;
const incomingDamageScale = 3 / 4; // A full vitality bar absorbs 133⅓ points of incoming damage.
let mode: Mode = "ready",
  health = maxHealth,
  kills = 0,
  wave = 0,
  phase = 0,
  clock = 0,
  swing = -1,
  side = 1;
let flash = 0,
  shake = 0,
  intermission = 0,
  packLead = 0,
  queued = 0,
  spawnDelay = 0;
let waveSize = 0, fixtureHourOffset = 0;
let cameraYaw = 0;
let spinStart = 0,
  spinTravel = 0;
const spinLock = 0.12;
let strokeAim = new StrokeAim();
let returnOnCatch = false;
let unwinding = false,
  leavingFollowThrough = false;
const aimRay = new T.Raycaster();
const aimOrigin = new T.Vector3(),
  aimPoint = new T.Vector3();
const aimScreen = new T.Vector2();
const aimPlane = new T.Plane(new T.Vector3(0, 1, 0), 0);

// Unproject a screen direction at the player's feet using the camera that
// actually drew the last frame, including follow lag and ground foreshortening.
function stickHeading(x: number, y: number) {
  // A companion or a distant player already knows the bearing in the world.
  if (pilot.heading !== undefined) return pilot.heading;
  aimOrigin.copy(player).project(camera);
  const length = Math.hypot(x, y);
  aimScreen.set(
    aimOrigin.x + (0.04 * x) / (length * camera.aspect),
    aimOrigin.y - (0.04 * y) / length,
  );
  aimRay.setFromCamera(aimScreen, camera);
  aimPlane.constant = -player.y;
  if (aimRay.ray.intersectPlane(aimPlane, aimPoint))
    return angle(aimPoint.x - player.x, aimPoint.z - player.z);
  return hero.root.rotation.y;
}
let aimAngle = 0,
  hurt = 0,
  stride = 0;
const enemies: Enemy[] = [],
  deaths: DeathFX[] = [];
const hitSprays: BloodSpill[] = [];
const spareSprays = Array.from({length:8}, () => new BloodSpill(scene));
function takeSpill() {
  // Keep a severed head's blood in flight even if other hits fill the pool.
  const oldest=spareSprays.length ? -1 : hitSprays.findIndex(spray=>!spray.isReturning);
  const spill=spareSprays.pop() ?? (oldest>=0 ? hitSprays.splice(oldest,1)[0] : undefined);
  if(spill){
    spill.waterContact=ponds?.bleed;
    hitSprays.push(spill);
  }
  return spill;
}
function sprayHit(blow: Blow, lethal: boolean, wounds: EnemyWounds, receiver?:BloodReceiver) {
  const spill=takeSpill();
  if(!spill)return;
  spill.begin(blow, lethal, wounds.blood, wounds.pigment);
  if(receiver)spill.recall(receiver);
}
function spillIchor(event:IchorEvent,point:T.Vector3,yaw:number,recall=false) {
  const spill=takeSpill();
  spill?.ichor(event,point,yaw,elder?.wounds.blood);
  if(recall && ownedRewards.has("sanguine-amethyst"))spill?.recall(bossBloodReceiver);
  if(event==="burst")shake=Math.max(shake,.29);
}
function recycleSpray(spill: BloodSpill) {
  spill.waterContact=undefined;
  spill.detach();
  spareSprays.push(spill);
}
let struck = new Set<Enemy>();
let motion = new T.Vector2(),
  velocity = new T.Vector2();
let cameraTarget = new T.Vector3();
let player = hero.root.position;
// Read the camera's horizontal right axis during orbit and lock-on transitions.
const sound = new GameSound(player,
  () => Math.atan2(-camera.matrixWorld.elements[2], camera.matrixWorld.elements[0]), sampleSurface);
const soundToggle = el("sound-toggle") as HTMLButtonElement;
function showSoundPreference() {
  if (sound.awaitingPlayback) {
    soundToggle.textContent = sound.score && sound.volume.music && sound.volume.game ? "Play music" : "Play sound";
    soundToggle.removeAttribute("aria-pressed");
    soundToggle.removeAttribute("aria-label");
    return;
  }
  soundToggle.textContent = sound.enabled ? "Sound on" : "Sound off";
  soundToggle.setAttribute("aria-label", "Game sound");
  soundToggle.setAttribute("aria-pressed", String(sound.enabled));
}
sound.onPlaybackChange = showSoundPreference;
soundToggle.onclick = () => {
  if (sound.awaitingPlayback) sound.unlock();
  else sound.toggle();
  showSoundPreference();
};
showSoundPreference();
const settings = el("settings") as HTMLDialogElement;
el("settings-open").onclick = () => settings.showModal();
settings.onkeydown = e => e.stopPropagation();
const creatureAirToggle = el("creature-air") as HTMLInputElement;
creatureAirToggle.checked = sound.creatureAirEnabled;
creatureAirToggle.onchange = () => sound.setCreatureAir(creatureAirToggle.checked);
for (const channel of ["game", "effects", "music"] as const) {
  const control = el("volume-"+channel) as HTMLInputElement;
  const output = settings.querySelector('output[for="'+control.id+'"]') as HTMLOutputElement;
  control.value = String(sound.volume[channel]);
  output.value = control.value+"%";
  control.oninput = () => {
    sound.setVolume(channel, control.valueAsNumber);
    output.value = control.value+"%";
  };
}
// The sound button handles its own click. Unlocking on pointerdown there
// would turn the same tap into a mute when the click reaches the button.
onAudioInput(event => {
  if (event.target !== soundToggle) sound.unlock();
});
let gait: RunPose = {
  phase: 0,
  lean: 0,
  bank: 0,
  travelAngle: 0,
  carry: 0,
  brace: 0,
};
let entryVelocity = new T.Vector2();
let slashSteps = new SlashSteps();
let attackTime = 0,
  attack = swingTiming(0, 0);
const centipedeName="The Contankerous Centipede";
const fixtures: { id: string; label: string; wave: number; startingRewards?: RewardId[] }[] = [
  { id: "co-op", label: "Co-op · two fighters", wave: 1 },
  { id: "wheellock", label: "Wheellock pistol", wave: 1, startingRewards: query.get("gloves")==="1" ? ["gale-gloves"] : [] },
  { id: "riding-boots", label: "Tan breeches & riding boots", wave: 2 },
  { id: "vertical-aim", label: "Contextual vertical aiming", wave: 2 },
  { id: "water", label: "Water · shallow ponds", wave: 2 },
  { id: "footwork", label: "Footwork", wave: 2 },
  { id: "lighting-study", label: "Terrain lighting bake", wave: 1 },
  { id: "chimera", label: "Chimera boss", wave: 5 },
  { id: "centipede", label: centipedeName, wave: 5 },
  { id: "boss-reward", label: "Post-boss reward", wave: 5 },
  { id: "cinder-bombs", label: "Cinder bombs combat", wave: 3, startingRewards: ["cinder-bombs"] },
  { id: "gale-gloves", label: "Gale gloves combat", wave: 3, startingRewards: ["gale-gloves"] },
  { id: "grafted-whirlwind", label: "Gale gloves + Grafted point", wave: 3, startingRewards: ["gale-gloves", "grafted-point"] },
  { id: "berserker-armbands", label: "Berserker armbands combat", wave: 3, startingRewards: ["berserker-armbands"] },
  { id: "minotaur", label: "Minotaur heavy attack", wave: 1 },
  { id: "monkey", label: "Rock-throwing monkey", wave: 1 },
  { id: "turkey-vulture", label: "Turkey vulture · acid stream", wave: 2 },
  { id: "jackal", label: "Jackal greatbow", wave: jackalFirstWave, startingRewards: ["feather-cloak"] },
];
const devFixtures = import.meta.env.DEV || import.meta.env.MODE === "qa";
const {Ponds,pondFoley}=await pondAssets;
let ponds:import("./ponds").Ponds | undefined;
let nextSkidSplash=0;
const pondEnemies=el("pond-enemies") as HTMLInputElement;
pondEnemies.onchange=()=>{
  if(!pondStudy())return;
  pondEnemies.blur();
  clearEnemies();
  queued=0;
  if(pondEnemies.checked)nextWave();
};
const scenarioDialog = el("scenario-dialog") as HTMLDialogElement;
const requestedFixture = (devFixtures && query.get("fixture")) ||
  (query.get("boss") === "chimera" ? "chimera" : undefined);
let fixture = fixtures.find(f => f.id === requestedFixture);
const coop = () => fixture?.id === "co-op";
const soloRun = () => !fixture;
// Both the ordinary game and a shared one run through the full campaign.
const standardRun = () => !fixture || coop();
// The two fighters gather in the clearing before a shared run begins.
let gathering = false;
let dawn:DawnReturn|undefined;
const playsScore = () => !devFixtures || standardRun();
const verticalAimStudy = () => fixture?.id === "vertical-aim";
// The comparison switch belongs to fixtures. Leaving a study must restore
// the same guard, footwork and swing selection as the published game.
const wheelControl = el("wheel-enabled") as HTMLInputElement;
const canCompareStyles = () => devFixtures && !standardRun() && !verticalAimStudy();
const wheelingEnabled = () => !canCompareStyles() || wheelControl.checked;
const aimLeadControl = el("jackal-aim-lead") as HTMLInputElement;
const aimLeadValue = el("jackal-aim-value") as HTMLOutputElement;
let fixtureAimLead: number = greatbow.aimLead;
aimLeadControl.value = String(fixtureAimLead);
aimLeadValue.value = fixtureAimLead.toFixed(2);
aimLeadControl.oninput = () => {
  fixtureAimLead = aimLeadControl.valueAsNumber;
  aimLeadValue.value = fixtureAimLead.toFixed(2);
};
const pondStudy = () => fixture?.id === "water";
const bakeStudy = () => fixture?.id === "lighting-study";
const pistolStudy = () => devFixtures && fixture?.id === "wheellock";
let pistol:Wheellock<Enemy>|undefined;
let ranksHoldUntil=0;
const ridingStudy = () => devFixtures && fixture?.id === "riding-boots";
const poseStudy = () => fixture?.id === "footwork" || ridingStudy();
let ridingOutfit: RidingOutfit | undefined;
const ridingToggle = el("riding-toggle");
const turnOutfit = el("riding-turn");
ridingToggle.onclick = () => {
  ridingToggle.blur();
  ridingToggle.ariaPressed = String(ridingToggle.ariaPressed !== "true");
  ridingOutfit?.show(ridingToggle.ariaPressed === "true");
};
turnOutfit.onclick = () => {
  turnOutfit.blur();
  cameraYaw += Math.PI / 2;
};
const heightAim = el("height-aim");
const aimCombat = el("aim-combat");
const liveTargets = () => aimCombat.ariaPressed === "true";
heightAim.onclick = () => {
  heightAim.blur();
  heightAim.ariaPressed = String(heightAim.ariaPressed !== "true");
  heightAim.textContent = heightAim.ariaPressed === "true" ? "Height aim on" : "Height aim off";
};
aimCombat.onclick = () => {
  aimCombat.blur();
  aimCombat.ariaPressed = String(!liveTargets());
  startRun(fixture);
};
el("aim-reset").onclick = () => {
  el("aim-reset").blur();
  startRun(fixture);
};
const poseHistory=new PoseHistory();
let meadow:Meadow | undefined;
let nextGrassRustle=0, skidGrassContact=0;
const stanceView = el("stance-view");
const stanceSlow = el("stance-slow");
const stanceFreeze = el("stance-freeze");
const stanceCloak = el("stance-cloak");
let cloak = hero.root.getObjectByName("cape")!;
const stanceViews = ["Low view", "High view", "Wide view"];
const ridingViews = ["Detail", "Full", "Wide"];
let stanceAngle = 0;
const poseFrozen = () => poseStudy() && stanceFreeze.ariaPressed === "true";
stanceView.onclick = () => {
  stanceView.blur();
  const views = ridingStudy() ? ridingViews : stanceViews;
  stanceAngle = (stanceAngle + 1) % views.length;
  stanceView.textContent = views[stanceAngle];
};
for (const button of [stanceSlow, stanceFreeze, stanceCloak]) {
  button.onclick = () => {
    button.ariaPressed = String(button.ariaPressed !== "true");
    cloak.visible = stanceCloak.ariaPressed === "true";
    stanceFreeze.textContent = poseFrozen() ? "Play" : "Freeze";
  };
}
const studyTime = el("study-time") as HTMLInputElement;
const studyBake = el("study-bake") as HTMLInputElement;
function applyStudyTime() {
  const minutes=studyTime.valueAsNumber;
  const time=[Math.floor(minutes/60),minutes%60].map(n=>String(n).padStart(2,"0")).join(":");
  el("study-hour").textContent=time;
  studyTime.setAttribute("aria-valuetext",time);
  dayNight.setHour(minutes/60);
  syncWorldLighting();
}
studyTime.oninput=applyStudyTime;
studyTime.onpointerup=()=>{if(pondStudy())studyTime.blur();};
studyBake.onchange=()=>{if(bakeStudy())dayNight.uniform.value.surfaceBake=studyBake.checked ? 1 : 0;};
el("lighting-study").onkeydown=e=>{
  if(e.key!=="Escape")e.stopPropagation();
};
let pendingFixture: typeof fixture;
if (devFixtures) {
  for (const scenario of [undefined, ...fixtures]) {
    const button = document.createElement("button");
    button.textContent = scenario?.label ?? "Normal game";
    button.autofocus = scenario === fixture;
    button.onclick = () => {
      scenarioDialog.close();
      chooseScenario(scenario);
    };
    el("scenario-options").append(button);
  }
}
let boss: Chimera | undefined;
let elder: CentipedeBoss | undefined;
let elderBurstAge = 0;
const elderVictoryDelay = .5;
function elderEncounterActive() {
  return !!elder && elderBurstAge<elderVictoryDelay;
}
function encounterBoss() { return elder ?? boss; }
let brushingBoss: Chimera | undefined;
let bossHit = false;
let ownedRewards=new Set<RewardId>();
let attackCircle=new AttackCircle();
let whirlwind=new Whirlwind();
let cutLungeVelocity=new T.Vector2();
let equippedGloves:T.Mesh[] | undefined;
let equippedArmbands:T.Mesh[] | undefined;
let berserker:BerserkerArmbands | undefined;
let bombCast: {elapsed:number; windup:number; heading:number; released:boolean} | undefined;
const chargeIndicators={bombs:el("bomb-charge"), whirlwind:el("whirlwind-charge"), pistol:el("pistol-charge")};
const reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
function chargeRing(key:keyof typeof chargeIndicators, fill:string, remaining:number, duration:number, active=false) {
  const state=active || remaining>0 ? "charging" : "ready";
  const previous=game.dataset[key];
  if(state==="ready" && previous===state)return;
  if(previous!==state)game.dataset[key]=state;
  const progress=active ? 0 : 1-Math.min(1,remaining/duration);
  game.style.setProperty(fill,progress+"turn");
  const ring=chargeIndicators[key];
  const label=active ? "In use" : remaining<=0 ? "Ready" : key==="pistol" ? "Preparing shot" : "Recharging";
  if(ring.ariaLabel!==label)ring.ariaLabel=label;
  if(previous==="charging" && state==="ready" && game.dataset.controls==="desktop" && !reducedMotion.matches)
    ring.animate([{filter:"brightness(1)"},{filter:"brightness(1.45)",offset:.3},{filter:"brightness(1)"}],
      {duration:420,easing:"ease-out"});
}
function updatePistolRing(){
  if(seat)return;
  const remaining=pistol?.drawRemaining(clock);
  if(remaining!==undefined)chargeRing("pistol","--pistol-fill",remaining,pistolStats.holdSeconds);
  else if(game.dataset.pistol){
    delete game.dataset.pistol;
    game.style.removeProperty("--pistol-fill");
  }
}
function updateChargeRings() {
  if(seat)return;
  if(pistol)updatePistolRing();
  if(ownedRewards.has("cinder-bombs"))chargeRing("bombs","--bomb-fill",bombs.remaining(clock),bombCooldown);
  if(ownedRewards.has("gale-gloves"))chargeRing("whirlwind","--whirl-fill",
    whirlwind.remaining(clock),whirlwindCooldown,whirlwind.active);
}
let equippedGem: T.Group | undefined;
let gemFlash = {value:0};
const gemOrientation = new T.Quaternion(), canvasOrientation = new T.Quaternion();
function amethystReceiver(source: "enemy" | "boss", owner: Seat = seat): BloodReceiver {
  return {
    torso: fighterTorso,
    alive: () => asFighter(owner, () => health > 0),
    absorb: points => asFighter(owner, () => {
      if (health <= 0) return;
      if (source === "enemy") gemFlash.value = 1;
      const gain = Math.min(maxHealth - health, points);
      if (gain > 0) {
        healing.credit(gain);
        setHealth(health + gain);
      }
    }),
  };
}
let enemyBloodReceiver = amethystReceiver("enemy");
let bossBloodReceiver = amethystReceiver("boss");
let equippedCloak: T.Mesh | undefined;
let equippedBoots: T.Mesh[] | undefined;
let reward: BossRewards | undefined;
let keeperReturnTime = 0;
let pickup: {slot:RewardSlot;stand:T.Vector3;route:Navigation;elapsed:number;fitting?:RewardFitting} | undefined;
const pickupHand=new T.Vector3();

const choicesUI=el("reward-choices");
const dialogue=new FairyDialogue(el("fairy-speech"),sound);
const tutorial = new FairyTutorial();
const tutorialToggle = el("tutorial-enabled") as HTMLInputElement;
tutorialToggle.checked = tutorial.enabled;
tutorialToggle.onchange = () => {
  tutorial.setEnabled(tutorialToggle.checked);
  dialogue.clearTutorial();
  queueWaveLesson(game.dataset.controls === "touch");
};
const cancelRewardPress=bindRewardChoices(choicesUI,handleRewardChoice);
const marker=new T.Vector3(), choiceEdge=new T.Vector3();
// Each stroke, shot and bomb has its own number across both fighters.
let strikeNumber=0, strikesStarted=0;
const nextStrike=()=>strikeNumber=++strikesStarted;
let fatalBossCut: {blow: Blow; mesh?: T.Mesh; age: number; pulse?:KillPulse} | undefined;
let bossHeadsHit = new Set<ChimeraHead>();
let jostledHeads = new Set<number>();
const shadows = new FigureShadows(scene,trees.slots);
const atmosphere = new Atmosphere(scene,shadows);
const resolve = new SplatResolve(renderer, fighterTorso, atmosphere);
const impactPrograms = new ImpactPrograms(resolve,scene,camera);
function bossFootfall(point:T.Vector3,kind:PawContact,yaw:number,pace:number){
  groundDirt.pawContact(point,kind,yaw,pace);
  const force=kind==="land" ? 1.55 : kind==="push" ? 1.1 : .56+.25*Math.min(1,pace/6);
  const wet=ponds?.impact(point,force,kind==="land" ? .88 : .5,Math.sin(yaw),Math.cos(yaw));
  if(wet)sound.splash(point,force);
  if(meadow?.root.visible)meadow.grid.press(point,-Math.sin(yaw)*pace,-Math.cos(yaw)*pace,
    kind==="land" ? 1.5 : .85,1.18,clock);
  return !!wet;
}
function createChimera() {
  return new Chimera((point,kind,yaw,pace)=>{
    const wet=bossFootfall(point,kind,yaw,pace);
    sound.chimeraPaw(point,kind,pace,wet);
  },sound.boss.bind(sound),sound.bossBreath.bind(sound));
}
let preparedBoss:Chimera | undefined;
function finishShaderPreparation() {
  // Three defers link diagnostics and uniform lookups until first use, even
  // after compileAsync resolves. Pay that driver cost before the hit frame.
  for (const program of renderer.info.programs ?? []) program.getUniforms();
}
const romans = (n: number) => {
  let s = "";
  for (const [v, c] of [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ] as const) {
    while (n >= v) {
      s += c;
      n -= v;
    }
  }
  return s;
};
const angle = (x: number, z: number) => Math.atan2(-x, -z);
const delta = (a: number, b: number) =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));
const face = (figure: Figure, target: number, t: number) => {
  figure.root.rotation.y +=
    delta(figure.root.rotation.y, target) * Math.min(t, 1);
};
const primaryTouch = matchMedia("(pointer: coarse)");
let sprintView = 0;
let bossView = 0;
// 1 while the view opens up to keep the partner in frame as well.
let pairView = 0;
function gameplayZoom(sprint=sprintView,bossLock=bossView) {
  const longEdge = Math.max(1,camera.aspect);
  const base = primaryTouch.matches ? longEdge : Math.min(1.28,.74*longEdge);
  const zoom = (pistolStudy() ? Math.min(1,base) : base) * (1 - .085*sprint);
  // Open the lens as well as pulling back. A narrow landscape phone lens
  // would otherwise push a distant opponent deep into the scene fog.
  const framedZoom = T.MathUtils.lerp(zoom,bossZoom(zoom),bossLock);
  // Apply the extra widening after lock-on framing so it also reads during a duel.
  return framedZoom * (reducedMotion.matches ? 1 : 1 - .03*sprint);
}
game.dataset.controls = primaryTouch.matches ? "touch" : "desktop";
function selectControls(touch: boolean) {
  const scheme = touch ? "touch" : "desktop";
  if (scheme === game.dataset.controls) return;
  controls.reset();
  lookPointer = mouseStrikePointer = -1;
  game.dataset.controls = scheme;
}
primaryTouch.addEventListener("change", e => { selectControls(e.matches); resize(); });
game.addEventListener("pointerdown", e => selectControls(e.pointerType !== "mouse"), true);
window.addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches("input,textarea,select"))) return;
  if (e.key.toLowerCase() === "r") {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (/^(Key[WASD]|Arrow(Up|Down|Left|Right)|Space)$/.test(e.code)) selectControls(false);
}, true);
const waveLabel = el("wave");
let waveEntrance: Animation | undefined;
const recorder=gameplayRecorder(canvas,sound,()=>{
  const opponent=encounterBoss();
  return {
    health, maximum:maxHealth, wave:romans(wave), kills,
    boss:opponent && !opponent.dead ? {
      name:el("boss-name").textContent!, health:opponent.hp, maximum:opponent.maximum,
    } : undefined,
  };
});
function musicScene() {
  if (mode==="ready" || mode==="menu") return "title";
  if (dawn || gathering) return "merchant";
  if (mode==="dying" || mode==="dead") return mode==="dead" || deathScene?.procession?.pulling ? "drag" : "fall";
  if (isBossWave(wave)) {
    const actor=encounterBoss();
    // Call for the roll as the feet plant, before the roar or jaw clacks.
    if (actor && !actor.dead) return actor.walkingIn ? "approach" : "battle";
    if(reward?.descending || (!actor && !reward))return fieldMusic(wave+1,0);
    return "victory";
  }
  if (reward) return reward.descending ? fieldMusic(wave,0) : "merchant";
  return fieldMusic(wave,intermission);
}
function syncMediaScene(state: Mode) {
  recorder.sync(state);
  if (document.hidden) sound.setScene("silent");
  else if (state === "ready" || state === "menu" || state === "dead") sound.setScene("menu");
  else if (state === "playing" || state === "dying") sound.setScene("game");
  else sound.setScene("silent");
}
const ui = (state: Mode, restartMusic=false) => {
  cancelRewardPress();
  if (state !== "playing") waveEntrance?.cancel();
  mode = state;
  if (playsScore()) {
    sound.score ??= new FordScore();
    if (state!=="paused") sound.score.follow(musicScene(),restartMusic);
  } else if (sound.score) {
    sound.score.pause();
    sound.score=undefined;
  }
  el("music-setting").hidden = !playsScore();
  syncMediaScene(state);
  game.dataset.mode = state;
  el("wheel-setting").hidden = !canCompareStyles();
  el("jackal-aim-setting").hidden = !devFixtures || fixture?.id!=="jackal";
  const studying = bakeStudy() && state === "playing";
  game.toggleAttribute("data-study", studying);
  const practicing = poseStudy() && state === "playing";
  game.toggleAttribute("data-footwork", practicing);
  el("footwork-tools").hidden = !practicing;
  game.toggleAttribute("data-riding", ridingStudy() && practicing);
  ridingToggle.hidden = turnOutfit.hidden = !ridingStudy();
  el("aim-tools").hidden = !(verticalAimStudy() && state === "playing");
  const waterControls=pondStudy() && state==="playing";
  game.toggleAttribute("data-ponds",waterControls);
  el("lighting-study").hidden = !studying && !waterControls;
  controls.reset();
  lookPointer = mouseStrikePointer = -1;
  const newRun = el("new-run");
  const waiting = state === "ready" && soloRun() ? savedRun : undefined;
  newRun.hidden = state !== "menu" && !waiting && !(devFixtures && state === "paused");
  newRun.textContent = state === "paused" ? "Restart scenario" : "New game";
  el("main-menu").hidden = state !== "paused" && state !== "dead";
  el("overlay").hidden = state === "playing" || state === "dying";
  pause.disabled = state !== "playing" && state !== "paused";
  pause.textContent = state === "paused" ? "▷" : "Ⅱ";
  pause.setAttribute(
    "aria-label",
    state === "paused" ? "Resume game" : "Pause game",
  );
  if (state === "playing" || state === "dying") {
    action.blur();
    return;
  }
  document.querySelector("h1")!.textContent = state === "paused" ? document.title + " paused" : document.title;
  el("subtitle").textContent =
    state === "dead" || state === "menu" || state === "paused"
      ? "Wave " + romans(wave) + " · " + kills + " slain"
      : waiting ? "Wave " + romans(waiting.wave) + " · " + waiting.kills + " slain" : "";
  action.textContent =
    state === "dead"
      ? "Play again?"
      : state === "paused" || state === "menu"
        ? "Resume game"
        : waiting ? "Continue" : "New game";
};
const healthLabel = el("health");
const healthFill = el("fill");
const healthMeter = healthFill.parentElement!;
function setHealth(value: number, attacker?: T.Object3D) {
  health = Math.min(maxHealth,value);
  if (health===maxHealth && healing.active) healing.finish();
  hero.injuries!.setHealth(health, attacker);
  if (seat) return;
  const shown = health > 0 ? Math.max(1, Math.floor(health)) : 0;
  healthLabel.textContent = shown + " / " + maxHealth;
  healthMeter.setAttribute("aria-valuenow", String(shown));
  // While healing, the game clock drives the bar, including across a pause.
  healthFill.style.transitionDuration = attacker ? "" : "0s";
  healthFill.style.transform = "scaleX(" + health / maxHealth + ")";
}
function hud() {
  el("kills").textContent = String(kills).padStart(2, "0");
  const bossHud=el("boss-hud");
  const opponent=encounterBoss();
  bossHud.hidden=!opponent || opponent.dead;
  el("orbit-hint").hidden=cameraLocked();
  if(opponent) {
    el("boss-name").textContent=elder ? centipedeName : "The Hollow Chimera";
    const meter=el("boss-meter");
    meter.setAttribute("aria-valuemax",String(opponent.maximum));
    meter.setAttribute("aria-valuenow",String(opponent.hp));
    el("boss-health").style.transform="scaleX("+opponent.hp/opponent.maximum+")";
  }
}
function queueWaveLesson(touch: boolean) {
  const lesson = tutorial.waveLesson(touch);
  if (!lesson) return false;
  dialogue.say(lesson, true);
  dialogue.queueTutorialPrompt(tutorial.movementPrompt(touch));
  return true;
}
function announceWave() {
  if(pondStudy())return;
  waveLabel.textContent = "Wave " + romans(wave);
  waveEntrance?.cancel();
  waveEntrance = waveLabel.parentElement!.animate([
    { opacity: 0, easing: "ease-in-out" },
    { opacity: 1, offset: 0.30 },
    { opacity: 1, offset: 0.60, easing: "ease-in-out" },
    { opacity: 0 },
  ], 5000);
  tutorial.enterWave(wave, standardRun());
  // The wave lesson covers the whole cast in landscape on small screens.
  if (fixture?.id==="turkey-vulture" && wave===fixture.wave) return;
  if (encounterBoss()) {
    dialogue.clear();
    dialogue.say(elder ? fairyWords.centipede : fairyWords.boss);
  } else if (!queueWaveLesson(game.dataset.controls === "touch")) {
    dialogue.say(wave === 1 ? fairyWords.firstPack : fairyWords.moreEnemies);
  }
}
function livingBossBody() {
  const actor=encounterBoss();
  return actor && !actor.dead ? actor.solid : undefined;
}

function cameraOpponent() {
  if(mode!=="playing")return;
  if(elderEncounterActive())return elder;
  return boss && !boss.dead ? boss : undefined;
}

function keeperCameraSubject() {
  return reward && !pickup && !reward.claimedItem ? reward : undefined;
}

function cameraLocked() {
  return !!dawn || !!boss || elderEncounterActive() || !!keeperCameraSubject();
}

function move(fig: Figure, x: number, z: number) {
  const p = fig.root.position;
  p.x += x;
  p.z += z;
  trees.slide(p,fig.beast ? .48*fig.root.scale.x : .24);
  if (fig === hero && livingBossBody()?.separate(p)) trees.slide(p, .24);
}
const spawnBag: number[] = [];
const defeatedBosses = new Set<BossKind>();
let lastBossDefeated: BossKind | undefined;
const spawnFrustum = new T.Frustum();
const partnerFrustum = new T.Frustum();
const viewProjection = new T.Matrix4();
function readView(frustum: T.Frustum, view: T.Camera) {
  view.updateMatrixWorld();
  frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
}
// Includes the tallest horns, the crocodile's tail and a margin for the
// first step into view. Test the whole monster, not just its ground position.
const spawnBounds = new T.Sphere(new T.Vector3(), 3.6);
function drillForm() {
  if (!fixture || wave!==fixture.wave) return;
  if (fixture.id==="minotaur") return 0;
  if (fixture.id==="monkey") return monkeyForm;
  if (fixture.id==="turkey-vulture") return vultureForm;
  if (fixture.id==="jackal") return jackalForm;
}
function spawn() {
  const drill=drillForm();
  const slot = drill === undefined
    ? waveSpawnSlot(spawnBag, defeatedBosses, enemies.map(e => e.fig.form))
    : -1;
  const form = drill ?? spawnBag[slot];
  const species = bestiary[form];
  spawnBounds.radius = 3.6 * species.size;
  // Come for either fighter who can still fight, from outside both views.
  const prey = bench && standing(bench) && (downed || health <= 0 || chance() < .5) ? bench.player : player;
  readView(spawnFrustum, camera);
  if (bench) readView(partnerFrustum, bench.camera);
  let x = 0,
    z = 0,
    ok = false;
  for (let attempt = 0; attempt < 32 && !ok; attempt++) {
    const bearing = drill!==undefined ? Math.PI : chance() * Math.PI * 2,
      dx = Math.sin(bearing),
      dz = Math.cos(bearing);
    // Walk outwards until this bearing leaves the current viewport. Stay
    // inside the 35-unit despawn range even on ultrawide screens.
    for (let distance = 7 + chance() * 2; distance < 32; distance += 1.5) {
      x = prey.x + distance * dx;
      z = prey.z + distance * dz;
      spawnBounds.center.set(x, 1.4 * species.size, z);
      if (spawnFrustum.intersectsSphere(spawnBounds)) continue;
      if (bench && partnerFrustum.intersectsSphere(spawnBounds)) continue;
      if (
        !enemies.some(
          (e) =>
            Math.hypot(e.fig.root.position.x - x, e.fig.root.position.z - z) <
            0.5 * (species.size + e.fig.root.scale.x),
        )
      ) {
        ok = true;
        break;
      }
    }
  }
  if (!ok) return false;
  if (drill===undefined) spawnBag.splice(slot, 1);
  addEnemy(form,x,z,drill===0);
  return true;
}
function addEnemy(form:number,x:number,z:number,heavyOpener=false) {
  const species=bestiary[form];
  const variant = form + bestiary.length * Math.floor(chance() * 200);
  const fig = new Figure(true, variant);
  fig.root.position.set(x, 0, z);
  fig.root.rotation.y = angle(player.x - x, player.z - z);
  scene.add(fig.root);
  const enemy:Enemy={
    fig,
    hp: hitsBySize[species.sizeClass],
    damage: Math.round(
      species.damage * (1 + Math.min(0.6, Math.max(0, wave - 1) * 0.03)),
    ),
    phase: variant * 0.7,
    timer: 0.65 + chance(),
    cycle: -1,
    hit: false,
    pursuit: 0,
    attackDistance: 0,
    velocity: new T.Vector3(),
    attackSide: chance()<.5 ? 1 : -1,
    voiceIn: form===vultureForm ? .42 : form===0 ? .65+chance()*.65 : .75 + chance()*3.1,
    ordinaryBeforeHeavy: heavyOpener ? 0 : Math.floor(chance() * (form===0 ? 3 : 4)),
    pace: species.pace + Math.min(2, wave * 0.05),
  };
  enemies.push(enemy);
  return enemy;
}
function spawnFirstPack() {
  for (let i = 0, n = Math.min(queued, 3); i < n; i++) if (spawn()) queued--;
}
function spawnPistolRanks(){
  // Look for a clear lane ahead of the camera. The last target survives a
  // clean pass with one hit left so both damage and fallback can be tested.
  const from=player.clone().setY(1);
  let yaw=cameraYaw;
  for(const offset of [0,.32,-.32,.65,-.65,1,-1,1.6,-1.6,Math.PI]){
    const candidate=cameraYaw+offset;
    const end=from.clone().add(new T.Vector3(-10*Math.sin(candidate),0,-10*Math.cos(candidate)));
    if(projectileBlock(from,end,.55)>1){yaw=candidate;break;}
  }
  for(const [i,form] of [monkeyForm,2,0].entries()){
    const distance=5+i*2.2;
    addEnemy(form,player.x-distance*Math.sin(yaw),player.z-distance*Math.cos(yaw));
  }
  ranksHoldUntil=clock+pistolStats.holdSeconds+5;
  intermission=0;
}
function clearBoss() {
  eachFighter(() => { brushingBoss = undefined; });
  boss?.dispose();
  boss=undefined;
  elder?.dispose();
  elder=undefined;
  elderBurstAge=0;
}
function checkpoint(stage:Checkpoint["stage"]){
  if(!soloRun() || health<=0)return;
  saveRun({version:1,seed:terrainSeed,wave,stage,health,kills,owned:[...ownedRewards],
    defeated:[...defeatedBosses],lastBoss:lastBossDefeated});
}
function forgetRun(){
  savedRun=undefined;
  saveRun(undefined);
}
function resumeRun(save:Checkpoint){
  // The world, fighter and hour are already on screen behind the menu.
  savedRun=undefined;
  clearEnemies();
  for(const id of save.owned){ownedRewards.add(id);equipReward(id);}
  for(const kind of save.defeated)defeatedBosses.add(kind);
  lastBossDefeated=save.lastBoss;
  kills=save.kills;
  setHealth(save.health);
  if(save.stage==="reward"){
    wave=save.wave;
    clearBoss();
    queued=waveSize=0;
    seedChance(terrainSeed,wave);
    dayNight.setHour(waveHour(wave,1));
    syncWorldLighting();
    beginReward(player.clone().add(new T.Vector3(0,0,30)));
  }else{
    wave=save.wave-1;
    nextWave();
  }
  hud();
  ui("playing");
}
function nextWave(staged = false, lead = 0) {
  packLead=lead;
  clearBoss();
  wave++;
  seedChance(terrainSeed,wave);
  if (!staged) checkpoint("fight");
  if (bakeStudy()) { queued=waveSize=0; hud(); return; }
  // Repeat a small encounter in the study, keeping the chosen hour.
  if(pondStudy() || pistolStudy())wave=fixture!.wave;
  if(!pondStudy())dayNight.setHour(waveHour(wave)+fixtureHourOffset);
  syncWorldLighting();
  if(pondStudy() && !pondEnemies.checked){ queued=waveSize=0; hud(); return; }
  if (pistolStudy()) {
    queued=0;waveSize=3;
    if (!staged) spawnPistolRanks();
    hud();
    return;
  }
  if (poseStudy()) { queued = waveSize = 0; hud(); return; }
  if (verticalAimStudy()) {
    // Fixed starting bearings for A/B tests. Let the same pack fight
    // normally in live mode, including the monkey's rock pickup.
    queued = 0;
    waveSize = 3;
    addEnemy(monkeyForm, player.x, player.z - 2);
    const scooping = addEnemy(monkeyForm, player.x - 2.45, player.z - 3.65);
    addEnemy(2, player.x + 2.45, player.z - 3.65);
    if (!liveTargets()) scooping.cycle = .17;
    hud();
    return;
  }
  queued = drillForm()!==undefined ? 1 : 3 + 2 * (wave - 1);
  spawnDelay = 0.4;
  intermission = 0;
  const entranceSeconds=playsScore() ? scoredEntranceSeconds : undefined;
  const centipedeScenario=devFixtures && fixture?.id==="centipede" && wave===fixture.wave;
  if(isBossWave(wave) && (centipedeScenario || lastBossDefeated==="chimera")) {
    queued=0;
    readView(spawnFrustum,camera);
    const entry=new T.Vector3();
    const yaw=placeBossOffscreen(entry,player,cameraYaw,spawnFrustum,3.3,CentipedeBoss.entryDistance);
    // The centipede's face looks along local +Z, opposite the Chimera rig.
    while(spareSprays.length+hitSprays.length<16)spareSprays.push(new BloodSpill(scene));
    elder=new CentipedeBoss(entry,yaw-Math.PI,{
      ichor:spillIchor,
      dirt:bossFootfall,
      crawl(point,direction,pace,scale,hand){
        groundDirt.crawl(point,direction,pace,scale,hand);
        // Many hands touch down together. Disturb the shared water grid for
        // each one and reserve the large spray sheets for attacks and charges.
        if(ponds?.wet(point.x,point.z)){
          if(!hand && pace>7)ponds.impact(point,.67,.42,-direction.x,-direction.z);
          else ponds.field.disturb(point.x,point.z,(hand ? .2 : .42)*scale,hand ? .17 : .33);
        }
        if(meadow?.root.visible)meadow.grid.press(point,direction.x*pace,direction.z*pace,
          (hand ? .4 : .89)*scale,hand ? .84 : 1.25,clock);
      },
      clack:sound.centipedeStep.bind(sound),
      slide:trees.slide.bind(trees),
      sound:sound.centipede.bind(sound),
    },entranceSeconds);
    scene.add(elder.root);
  } else if(isBossWave(wave)){
    queued=0;
    boss=preparedBoss ?? createChimera();
    preparedBoss=undefined;
    scene.add(boss.root);
    readView(spawnFrustum,camera);
    boss.root.rotation.y=placeBossOffscreen(boss.root.position,player,cameraYaw,spawnFrustum,4*boss.size,Chimera.entryDistance,trees.slots);
    if(fixture?.id==="boss-reward" && wave===fixture.wave)stageBossAftermath(boss);
    else boss.beginEntrance(sound.chimeraRoar.bind(sound),entranceSeconds);
  }
  // New runs stage wave one for the HUD. Its pack arrives after the keeper leaves.
  waveSize = queued;
  if(pondStudy() && staged){
    addEnemy(3,player.x-1.25,player.z-7.3);
    addEnemy(2,player.x+2.5,player.z-9.5);
    queued-=2;
    spawnDelay=4;
  }else if (!staged || !standardRun()) spawnFirstPack();
  if (!staged && !packLead) announceWave();
  hud();
}
function stageBossAftermath(actor:Chimera){
  // Keep the staged remains in view, clear of the oak on the left.
  actor.root.position.copy(player).add(new T.Vector3(3.9,0,-2.6));
  actor.hp=0; kills=1;
  setHealth(35); // Give the post-boss fixture a visible refill.
  const point=actor.root.position.clone().add(new T.Vector3(.18,1.8,0));
  const normal=new T.Vector3(.9,.22,.12).normalize();
  const blow:Blow={point,plane:new T.Plane().setFromNormalAndCoplanarPoint(normal,point),
    sweep:[],travel:new T.Vector3(-.92,.16,-.24).normalize(),speed:8,edgeFraction:.72,edgeSide:1};
  fatalBossCut={blow,age:1};
}
function fighterArmbands(){
  return equippedArmbands??=[-1,1].map(side=>{
      const band=cloud(berserkerArmband(side));
      band.name="Berserker armband";
      band.visible=false;
      hero.root.getObjectByName(side<0 ? "arm-left" : "arm-right")!.add(band);
      healing.bind(band);
      return band;
  });
}
function fighterGloves(){
  return equippedGloves??=[-1,1].map(sign=>{
    const glove=cloud(galeGlove(sign));
    const forearm=hero.root.getObjectByName(sign<0 ? "forearm-left" : "forearm-right")!;
    const skin=(forearm.children[0] as T.Mesh<T.BufferGeometry,T.ShaderMaterial>).material;
    const material=glove.material as T.ShaderMaterial;
    material.defines.FOREARM_SKIN=1;
    for(const name of ["elbowRest","garmentTurn","gripCenter","gripTurn","gripRoll"])
      material.uniforms[name]=skin.uniforms[name];
    forearm.add(glove);
    glove.visible=false;
    healing.bind(glove);
    return glove;
  });
}
function fighterPistol(){
  if(!pistol){
    pistol=new Wheellock<Enemy>(hero);
    scene.add(pistol.effects.root,pistol.sight);
  }
  return pistol;
}
function fighterBoots(){
  return equippedBoots??=["foot-left","foot-right"].map((name,i)=>{
    const boot=moccasin(i===0?-1:1);
    boot.visible=false;
    healing.bind(boot);
    hero.root.getObjectByName(name)!.add(boot);
    return boot;
  });
}
function fighterCloak(){
  if(!equippedCloak){
    const cape=hero.root.getObjectByName("cape")!;
    equippedCloak=featherCloak(false);
    const material=equippedCloak.material as T.ShaderMaterial;
    material.defines.CAPE_CLOTH=1;
    material.uniforms.capeBones={value:hero.cloth!.bones};
    equippedCloak.frustumCulled=false;
    equippedCloak.visible=false;
    healing.bind(equippedCloak);
    cape.add(equippedCloak);
  }
  return equippedCloak;
}
function equipReward(id:RewardId){
  if(id==="berserker-armbands"){
    for(const band of fighterArmbands())band.visible=true;
    berserker??=new BerserkerArmbands();
    return;
  }
  if(id==="gale-gloves"){
    for(const glove of fighterGloves())glove.visible=true;
    gait.galeEntry=whirlwind.entryPose;
    hero.animate(clock,stride,swing,side,hurt,gait);
    updateChargeRings();
    return;
  }
  if(id==="wheellock"){
    fighterPistol().equip();
    sound.prepareWheellock();
    updateChargeRings();
    return;
  }
  if(id==="cinder-bombs"){
    bombs.belt.equip();
    updateChargeRings();
    return;
  }
  if(id==="grafted-point"){
    hero.setSwordPoint(true);
    return;
  }
  if(id==="sanguine-amethyst"){
    if(!equippedGem){
      equippedGem=swordAmethyst(gemFlash);
      equippedGem.position.copy(amethystSeat);
      hero.bladeHeel.parent!.add(equippedGem);
    }
    equippedGem.visible=true;
    gemFlash.value=.16;
    return;
  }
  if(id==="feather-cloak"){
    fighterCloak().visible=true;
    if(seat)return;
    sound.setCloak(true);
    el("cloak-hint").hidden=false;
    return;
  }
  for(const boot of fighterBoots()){boot.parent!.children[0].visible=false;boot.visible=true;}
}
// The page follows the local fighter's own visit to the keeper.
function stageReward(stage:"arriving"|"offering"|"collecting"|"departing"|"empty") {
  if(!seat)game.dataset.reward=stage;
}
function clearReward(){
  if(pickup?.fitting)endFitting();
  pickup=undefined;gait.pickup=undefined;reward?.close();reward=undefined;
  if(seat)return;
  cancelRewardPress();
  dialogue.dismissInvitation();
  choicesUI.replaceChildren();
  delete game.dataset.reward;liftOpening.set(0,0,0,0);clothClearing.z=0;
}
function postBossRewardSite(corpse:T.Vector3){
  // Keep the lift and the walk to the canvas clear of trees and any fallen boss.
  let best=-Infinity;
  const spot=new T.Vector3();
  const surface={dirt:0,grass:0,rock:0,damp:0};
  const ahead=new T.Vector3(-Math.sin(cameraYaw),0,-Math.cos(cameraYaw));
  const right=new T.Vector3(Math.cos(cameraYaw),0,-Math.sin(cameraYaw));
  camera.updateMatrixWorld();
  // Consider farther sites along the bank if the fight ends in a pond.
  for(const distance of [1.25,2.4,3.6,5,7,9,11,13])for(const lateral of [0,1.8,-1.8,3.3,-3.3,5.5,-5.5,8,-8,11,-11]){
    if(!ponds && (distance>5 || Math.abs(lateral)>3.3))continue;
    if(distance<2 && Math.abs(lateral)<1.5)continue;
    const p=player.clone().addScaledVector(ahead,distance).addScaledVector(right,lateral);
    if(ponds && !ponds.layout.dryClearing(p,ahead))continue;
    const roof=p.clone().addScaledVector(ahead,1.5);
    // Prefer bare soil across the lift's footprint, including clearings
    // the fighter has cut out of a stand of tall grass.
    const stalks=meadow?.grid.standingCover(roof.x,roof.z,liftRadius+.25) ?? 0;
    const dirt=sampleSurface(roof.x,roof.z,surface).dirt;
    roof.y=2.54;
    const screen=roof.clone().project(camera);
    const sightline=new T.Line3(camera.position,roof);
    const nearest=new T.Vector3();
    let clear=Math.min(p.distanceTo(corpse)-2,6);
    const fitting=p.clone().addScaledVector(ahead,-pointStandZ);
    let fittingSpace=Infinity;
    for(const tree of trees.slots)if(!tree.top){
      const trunk=tree.mesh.position;
      // Allow for the three positions along the cloth and the fighter's radius.
      if(!ownedRewards.has("grafted-point")){
        const width=T.MathUtils.clamp(right.dot(trunk.clone().sub(fitting)),-.85,.85);
        const stand=fitting.clone().addScaledVector(right,width);
        fittingSpace=Math.min(fittingSpace,stand.distanceTo(trunk)-.60-.34*tree.mesh.scale.x);
      }
      const crown=trunk.clone();crown.y+=3.4*tree.mesh.scale.y;
      sightline.closestPointToPoint(crown,true,nearest);
      clear=Math.min(clear,p.distanceTo(trunk)-2,nearest.distanceTo(crown)-2.8*tree.mesh.scale.x);
    }
    // Each fighter has a lift, and neither should come up under the other.
    if(bench?.reward)clear-=6*Math.max(0,5-p.distanceTo(bench.reward.root.position));
    if(bench)clear-=3*Math.max(0,2-p.distanceTo(bench.player));
    let outside=0;
    for(const side of [-1,1])for(const back of [true,false]){
      const corner=p.clone().addScaledVector(ahead,back?2.63:-1.58).addScaledVector(right,side*1.3);
      corner.y=back?2.54:.06;corner.project(camera);
      outside=Math.max(outside,Math.abs(corner.x)-.91,corner.y-.74,-corner.y-.87);
    }
    const score=Math.min(3,clear)+32*Math.min(0,fittingSpace)-distance*.14-Math.abs(screen.x)*.75-16*outside
      +.8*dirt-2.5*Math.sqrt(stalks);
    if(score>best){best=score;spot.copy(p);}
  }
  return spot;
}
function beginReward(corpse?:T.Vector3){
  reward=rewardStage;
  if(corpse){
    const preview=devFixtures && fixture?.id==="boss-reward"
      ? rewards.find(item=>item.id===query.get("reward"))?.id : undefined;
    reward.openAfterBoss(ownedRewards,postBossRewardSite(corpse),cameraYaw,preview);
  } else if (coop()) {
    // Both lifts rise at once, so each looks for its own clear ground.
    reward.open(ownedRewards,postBossRewardSite(player.clone().add(new T.Vector3(0,0,30))),cameraYaw,"sanguine-amethyst");
  } else {
    reward.openAtGameStart(ownedRewards,player,hero.root.rotation.y,pistolStudy() ? "wheellock" : undefined);
  }
  openStage(reward);
}
function openStage(reward:BossRewards){
  giftOwed=undefined;
  scene.add(reward.root);
  if(seat)return;
  const cloth=reward.root.localToWorld(new T.Vector3(0,0,clothCenterZ));clothClearing.set(cloth.x,cloth.z,0);
  liftOpening.set(reward.opening.x,reward.opening.z,liftRadius,0);
  game.dataset.reward="arriving";
  hud();
  for(const slot of reward.slots){
    const button=document.createElement("button");button.type="button";button.hidden=true;button.dataset.item=slot.id;
    const item=reward.choices.find(item=>item.id===slot.id)!;
    button.setAttribute("aria-label","Equip "+item.name);
    choicesUI.append(button);
  }
}
function describeReward(item:typeof rewards[number]){
  if(seat)return;
  dialogue.explain(game.dataset.controls==="touch" ? item.touchDescription : item.description);
}
function wearableFitting(slot:RewardSlot):RewardFitting|undefined {
  switch(slot.id){
    case "berserker-armbands": return new PairedFitting(slot,fighterArmbands(),slot.id);
    case "gale-gloves": return new PairedFitting(slot,fighterGloves(),slot.id);
    case "feathered-moccasins": return new PairedFitting(slot,fighterBoots(),slot.id);
    case "wheellock": return new PistolFitting(slot,fighterPistol().socket);
    case "cinder-bombs": return new BeltFitting(slot,bombs.belt);
    case "feather-cloak": return new CloakFitting(slot,fighterCloak());
    // The sword fittings use the blade's socket and the pommel as their targets.
    case "sanguine-amethyst": case "grafted-point": return undefined;
    default: return slot.id satisfies never;
  }
}
function handleRewardChoice(button:HTMLButtonElement,action:"inspect"|"equip"){
  if(mode!=="playing" || !reward?.selectable || pickup || button.hidden)return;
  const slot=reward.slots.find(slot=>slot.id===button.dataset.item);
  if(!slot)return;
  if(action==="inspect"){
    describeReward(reward.choices.find(item=>item.id===slot.id)!);
    return;
  }
  walkToGift(reward,slot);
  dialogue.dismissInvitation();
  button.hidden=true;
  hud();
}
function walkToGift(reward:BossRewards,slot:RewardSlot){
  const stand=slot.id==="grafted-point"
    ? new T.Vector3(slot.offset-.075,0,pointStandZ)
    : new T.Vector3(slot.offset+.12,0,1.51);
  reward.root.localToWorld(stand);
  const opening=reward.opening;
  const route=new Navigation((x,z,r)=>
    Math.hypot(x-opening.x,z-opening.z)>1.16+r &&
    trees.slots.every(t=>!t.key || t.top || Math.hypot(x-t.mesh.position.x,z-t.mesh.position.z)>.34*t.mesh.scale.x+r),.47);
  pickup={slot,stand,route,elapsed:-1};
  pickup.fitting=wearableFitting(slot);
  stageReward("collecting");
}
function claimPickup(){
  if(!pickup || !reward)return;
  const item=reward.choices.find(item=>item.id===pickup!.slot.id)!;
  if(reward.select(item.id,ownedRewards)){
    equipReward(item.id);
    stageReward("departing");
    describeReward(item);
  }
}
function endFitting(){
  if(pickup?.fitting)pickup.fitting.finish(ownedRewards.has(pickup.slot.id));
  hero.restoreSwordHand();
}
function cancelPickup(){
  if(!pickup)return;
  if(pickup.fitting)endFitting();
  const {slot}=pickup;
  if(ownedRewards.has(slot.id)){
    pickup=undefined;gait.pickup=undefined;
    return;
  }
  if(slot.inHand && reward){
    reward.root.worldToLocal(slot.model.position.copy(slot.mark));
    slot.model.children[0].quaternion.copy(amethystOnCloth);
    slot.inHand=false;
  }
  pickup=undefined;gait.pickup=undefined;stageReward("offering");
  hud();
}
function approachPickup(dt:number){
  if(!pickup || !reward)return;
  const {stand,slot,route}=pickup;
  const distance=Math.hypot(stand.x-player.x,stand.z-player.z);
  if(pickup.elapsed<0 && (distance>.075 || velocity.length()>.18)){
    const direction=route.direction(player.x,player.z,stand.x,stand.z);
    motion.copy(direction).multiplyScalar(Math.min(1.48,distance*5)/sprintSpeed);
    return;
  }
  motion.set(0,0);
  const heading=angle(slot.mark.x-player.x,slot.mark.z-player.z);
  face(hero,heading,1-Math.exp(-dt*14));
  if(Math.abs(delta(hero.root.rotation.y,heading))>.19)return;
  const before=pickup.elapsed;
  pickup.elapsed=Math.max(0,before)+dt;
  const t=pickup.elapsed;
  sound.fitItem(slot.id,before,t,slot.id==="grafted-point" ? slot.mark : player);
  if(pickup.fitting){
    const p=pickup.fitting.sample(t);
    gait.pickup={target:p.target,weight:p.crouch,dressing:p};
    return;
  }
  if(slot.id==="grafted-point"){
    // Brace the loose socket on the cloth. Keeping both hands on the grip,
    // feed the last stretch of the original point inside, then lift the blade.
    const lower=T.MathUtils.smootherstep(t,0,.72);
    const lift=1-T.MathUtils.smootherstep(t,1.34,2.08);
    const rotation=slot.model.children[0].getWorldQuaternion(new T.Quaternion());
    const leadIn=.23*(1-T.MathUtils.smootherstep(t,.75,1.25));
    const grip=new T.Vector3(0,-pointCenter-leadIn,0).applyQuaternion(rotation).add(slot.mark);
    gait.pickup={target:slot.mark,weight:lower*lift,fitPoint:{grip,rotation}};
    return;
  }
  gait.pickup={target:slot.mark,weight:T.MathUtils.smootherstep(t,0,.50)*(1-T.MathUtils.smootherstep(t,.58,1.07)),
    fitGem:slot.id==="sanguine-amethyst" ? T.MathUtils.smootherstep(t,.58,1.24)*(1-T.MathUtils.smootherstep(t,1.33,1.65)) : 0};
}
function updateRewardChoice(){
  if(!reward)return;
  if(reward.empty && reward.guiding && game.dataset.reward==="arriving"){
    game.dataset.reward="empty";dialogue.say(fairyWords.noGifts);
  }
  camera.updateMatrixWorld();
  const width=canvas.clientWidth,height=canvas.clientHeight;
  for(const slot of reward.slots){
    const button=choicesUI.querySelector<HTMLButtonElement>(`button[data-item="${slot.id}"]`)!;
    button.hidden=!reward.selectable || !!pickup || mode!=="playing";
    if(button.hidden)continue;
    game.dataset.reward="offering";
    marker.copy(slot.mark).project(camera);
    if(Math.abs(marker.x)>1 || Math.abs(marker.y)>1 || marker.z< -1 || marker.z>1){button.hidden=true;continue;}
    const x=(marker.x+1)*width*.5, y=(1-marker.y)*height*.5;
    const unit=.5*height*camera.zoom/(Math.tan(T.MathUtils.degToRad(camera.fov/2))*camera.position.distanceTo(slot.mark));
    let w=Math.max(48,Math.min(1.17,2.12/reward.slots.length)*unit), h=Math.max(46,.70*unit);
    if(slot.id==="grafted-point"){
      const point=slot.model.children[0];
      for(const [y,halfWidth] of graftSections){
        for(const side of [-1,1]){
          point.localToWorld(choiceEdge.set(side*halfWidth,y,0)).project(camera);
          w=Math.max(w,Math.abs(choiceEdge.x-marker.x)*width+6);
          h=Math.max(h,Math.abs(choiceEdge.y-marker.y)*height+6);
        }
      }
    }
    let left=x-w*.5, right=x+w*.5, top=y-h*.5, bottom=y+h*.5;
    // From beside the keeper the row of gifts runs vertically on screen.
    // Divide each pair of tap targets on the axis that separates them best.
    for(const neighbor of reward.slots){
      if(neighbor===slot)continue;
      choiceEdge.copy(neighbor.mark).project(camera);
      const dx=(choiceEdge.x-marker.x)*width*.25, dy=(marker.y-choiceEdge.y)*height*.25;
      if(Math.abs(dx)>=Math.abs(dy)){
        if(dx<0)left=Math.max(left,x+dx);else right=Math.min(right,x+dx);
      }else{
        if(dy<0)top=Math.max(top,y+dy);else bottom=Math.min(bottom,y+dy);
      }
    }
    button.style.left=(left+right)*.5+"px";
    button.style.top=(top+bottom)*.5+"px";
    button.style.width=(right-left)+"px";
    button.style.height=(bottom-top)+"px";
  }
}
type LeapKind = "back" | "forward";
let flight:
  | {
      kind: LeapKind;
      backPoseAtKick?: RunPose["evadePose"];
      elapsed: number;
      arc: LeapArc;
      plantTime: number;
      approachRatio: number;
      foot: number;
      contact: T.Vector3;
      travel: T.Vector2;
    }
  | undefined;
let slamUntil = -Infinity;
// Retain the arc through the post-landing slam window.
let lastLeap: LeapArc | undefined;
const slamCutLead = { slam: .15, backSlam: .12 };
let forwardLanding = -Infinity,
  backLanding = -Infinity,
  backLead = 0;
const jumpInvincibilitySeconds = 0.5;
let nextLeap = 0,
  invincibleUntil = 0,
  slamImpact = false,
  rebound = false;
// A grounded slab has to clear the dirt before a dodge or movement cancel.
function recoveryExitPhase() {
  return gait.special ? cutEnd + (1 - cutEnd) * 0.70 : cutEnd;
}
function canStartAction() {
  return mode === "playing" && !dawn && !bakeStudy() && !poseFrozen() && !reward?.waitingForOpeningLift && !pistol?.recovering;
}
function leap() {
  if (!canStartAction()) return;
  pistol?.cancel();
  if (knockdown) {
    knockdown.requestRoll(clock);
    return;
  }
  if (whirlwind.active || offBalance()) return;
  if (flight) {
    if (swing < 0 && (!bombCast || bombCast.released) && flight.arc.boost()) {
      invincibleUntil = clock + jumpInvincibilitySeconds;
      if (bombCast) clearBombCast();
      if (flight.kind === "back") {
        const yaw = hero.root.rotation.y, speed = flight.travel.length();
        flight.travel.set(-Math.sin(yaw)*speed, -Math.cos(yaw)*speed);
        flight.kind = "forward";
        flight.backPoseAtKick = gait.evadePose;
        if (stagger?.obstacle) stagger = undefined;
      }
      sound.featherBeat(player);
    }
    return;
  }
  const windingUp = swing >= 0 && swing < cutStart && !gait.special;
  if (
    clock < nextLeap ||
    (swing >= 0 && !windingUp && swing < recoveryExitPhase())
  )
    return;
  if (swing >= 0) {
    swing = -1;
    spinTravel = 0;
    if (gait.redirect) side = gait.redirect.guardAt(hero.root.rotation.y);
    else if (!windingUp) side *= -1;
  }
  if (bombCast) clearBombCast();
  if (stagger?.obstacle) stagger = undefined;
  cancelPickup();
  const speed = velocity.length(),
    forward = speed >= sprintSpeed * 0.12;
  const feathered = ownedRewards.has("feather-cloak");
  const baseHeight = forward ? .83 + (normalLeapCeiling - .83) * Math.min(1, speed / sprintSpeed) : .94;
  const arc = new LeapArc(baseHeight * (feathered ? featherJump.heightMultiplier : 1), feathered);
  // Ballistic flight with the same strong downward acceleration for both jumps.
  const duration = arc.duration;
  const distance = (forward ? 1.04 * speed : 3.2) * (feathered ? 1.40 : 1);
  const dir = forward
    ? velocity.clone().normalize()
    : new T.Vector2(
        Math.sin(hero.root.rotation.y),
        Math.cos(hero.root.rotation.y),
      );
  // Run through the last contact. Split the existing range between the board
  // stride and the airborne arc so takeoff speed scales with the approach.
  const plantTime = forward ? 0.14 : 0.1;
  const entrySpeed = forward ? speed : 1.0;
  // The last 60% of ground contact ramps from entry speed to 120% of
  // average flight speed. Integrate that push when budgeting leap distance.
  const airSpeed =
    (distance - 0.7 * entrySpeed * plantTime) / (duration + 0.36 * plantTime);
  const boots = groundDirt.boots.map(foot => foot.getWorldPosition(new T.Vector3()));
  const foot =
    (boots[1].x - boots[0].x) * dir.x + (boots[1].z - boots[0].z) * dir.y > 0
      ? 1
      : 0;
  if (!forward) backLead = 1 - foot; // Direction of travel is behind the fighter.
  const contact = boots[foot];
  const ahead = (contact.x - player.x) * dir.x + (contact.z - player.z) * dir.y;
  const placement = speed * plantTime * 0.44 - ahead;
  contact.x += dir.x * placement;
  contact.z += dir.y * placement;
  flight = {
    kind: forward ? "forward" : "back",
    elapsed: 0,
    plantTime,
    approachRatio: entrySpeed / airSpeed,
    foot,
    contact,
    arc,
    travel: dir.multiplyScalar(airSpeed),
  };
  slamUntil = -Infinity;
  forwardLanding = -Infinity;
  backLanding = -Infinity;
  gait.evadePose = undefined;
  gait.special = undefined;
  rebound = false;
  unwinding = false;
  leavingFollowThrough = false;
  releaseTurnPlant();
  lastLeap = arc;
  invincibleUntil = clock + jumpInvincibilitySeconds;
}
function leapStrike(): RunPose["special"] {
  if (flight) return flight.kind === "back" ? "backSlam" : "slam";
  if (clock <= slamUntil) return "slam";
}
function setStrikeHeading(heading: number) {
  const arc = armArc(gait.special);
  const offset = arc
    ? T.MathUtils.clamp(delta(spinStart, heading), -arc.aim, arc.aim)
    : 0;
  gait.armAim = -offset; // Local blade +X is negative world yaw.
  aimAngle = arc ? spinStart + offset : heading;
}
function withinArmReach(point: T.Vector3) {
  const arc = armArc(gait.special);
  if (!arc) return true;
  return (
    Math.abs(delta(spinStart, angle(point.x - player.x, point.z - player.z))) <=
    arc.reach
  );
}
function startRedirect(heading: number, heldTurn = 0) {
  const facing=hero.root.rotation.y;
  const loadedSide=Math.abs(bladeTurn.bodyRate)>1.4 ? Math.sign(bladeTurn.bodyRate) : side;
  const turn=heldTurn || strikeTurn(facing,heading,loadedSide,velocity.length());
  hero.bladeHeel.updateWorldMatrix(true,false);
  gait.redirect ??= new SwingRedirect(hero.bladeHeel.matrixWorld, bladeTurn.velocity, bladeTurn.bodyRate, gait.spin, -side);
  if(turn) {
    gait.redirect.turnWithBody(facing,turn,!!heldTurn);
    slashSteps.beginPivot(hero.root,groundDirt.boots,turn);
  } else gait.redirect.aim(heading,side);
  setStrikeHeading(heading);
  spinTravel = 0;
}
function redirectStrike(x: number, z: number) {
  if (!gait.slash || unwinding || flight || gait.special || offBalance() || Math.hypot(x,z)<.2) return false;
  const heading = stickHeading(x,z);
  strokeAim.begin(heading);
  if (gait.wheel) {
    gait.wheel.link(heading);
    setStrikeHeading(heading);
    return true;
  }
  // A repeated press at the same target asks for one backhand out of the
  // catch. Another press replaces that intention, even while braking.
  returnOnCatch = !gait.redirect?.awaitingCatch && Math.abs(delta(aimAngle,heading)) < .09;
  if (!returnOnCatch) {
    const continuingTurn=gait.redirect?.bodyTurn && Math.abs(delta(aimAngle,heading))<.55 && gait.redirect.guideTurn(heading);
    if (continuingTurn || (!gait.redirect && swing < spinLock)) setStrikeHeading(heading);
    else startRedirect(heading);
  }
  return true;
}
function strike(x: number, z: number) {
  if (!canStartAction() || whirlwind.active || offBalance()) return false;
  if (pistol?.aiming(clock)) return false;
  if (swing >= 0) return redirectStrike(x,z);
  if (bombCast) {
    if (flight || !bombCast.released) return false;
    clearBombCast();
  }
  // A dodge can cancel the previous swing between physics steps.
  if (wounds.size) finishWounds(0, true);
  cancelPickup();
  spinStart = hero.root.rotation.y;
  gait.redirect = undefined;
  gait.wheel = undefined;
  gait.special = leapStrike();
  gait.slash = undefined;
  slamUntil = -Infinity;
  const directional = Math.hypot(x, z) >= 0.2;
  let heading = hero.root.rotation.y;
  if (directional) {
    heading = stickHeading(x, z);
  } else {
    let best = 3.6 + (hero.bladeTip.position.y - greatsword.tip);
    const target=encounterBoss()?.aimPoint(player,best,withinArmReach);
    if(target) {
      best=player.distanceTo(target);
      heading=angle(target.x-player.x,target.z-player.z);
    }
    for (const e of enemies) {
      const p = e.fig.root.position,
        distance = p.distanceTo(player);
      if (distance < best && withinArmReach(p)) {
        best = distance;
        heading = angle(p.x - player.x, p.z - player.z);
      }
    }
  }
  setStrikeHeading(heading);
  strokeAim.begin(heading);
  returnOnCatch = false;
  dialogue.queueTutorialPrompt(tutorial.attacked(game.dataset.controls === "touch"));
  if (gait.special==="backSlam" && flight && ownedRewards.has("cinder-bombs") && bombs.remaining(clock)===0) {
    const airtime=Math.max(0,flight.plantTime-flight.elapsed)+flight.arc.remaining();
    bombCast={elapsed:0,windup:T.MathUtils.clamp(airtime*.55,.035,.19),heading:aimAngle,released:false};
    gait.special=undefined;
    return true;
  }
  spinTravel = 0;
  entryVelocity.copy(velocity);
  attackTime = 0;
  updateAttackTiming();
  rebound = gait.special === "slam" && !flight;
  slamImpact = false;
  if (gait.special) {
    const backSlam = gait.special === "backSlam";
    const remainingFlight = flight ? Math.max(0, flight.plantTime - flight.elapsed) + flight.arc.remaining() : 0;
    attack = {
      carry: 1,
      brace: 0,
      damage: lastLeap!.slamDamage,
      windup: Math.max(backSlam ? .28 : .22, remainingFlight - slamCutLead[gait.special]),
      cut: backSlam ? .16 : .22,
      follow: 0.50,
    };
    gait.carry = attack.carry;
    gait.brace = 0;
  }
  if (!gait.special) {
    if (!gait.bladeTurn) { bladeTurn.velocity.set(0,0); bladeTurn.bodyRate=0; }
    slashSteps.begin(groundDirt.boots, gait.phase, entryVelocity.length(), side);
    gait.slash = slashSteps;
    if (wheelingEnabled()) {
      // Keep the old orbit only in the dedicated footwork comparison.
      gait.wheel = new WheelingStroke(spinStart, aimAngle, side, fixture?.id!=="footwork");
    }
  }
  swing = 0;
  sound.windup();
  beginBladePass();
  return true;
}
function beginBladePass() {
  nextStrike();
  struck.clear();
  jostledHeads.clear();
  bossHit=false;
  bossHeadsHit.clear();
  groundDirt.beginCut();
  trees.beginCut();
}
// A contact can start at center. Only directional input starts the draw.
function beginAttackHold(){
  if(pistol && canStartAction() && !flight && !pickup && !offBalance() && !whirlwind.active)
    return pistol.press();
  return false;
}
function traceAttack(x:number,y:number,time:number) {
  // Once a spin starts, all further samples in that hold belong to the gloves.
  if (whirlwind.active) {
    if (attackCircle.sample(x,y,time,-whirlwind.direction)) whirlwind.sustain();
    return;
  }
  if(pistol?.holding){
    pistol.sampleHold(clock,x,y);
    if(x*x+y*y>.04)pistol.aim(stickHeading(x,y));
  }
  if(pistol?.aiming(clock))return;
  if (!canStartAction() || !ownedRewards.has("gale-gloves")) return;
  if(whirlwind.remaining(clock)>0 || flight || gait.special || bombCast || offBalance() || pickup){
    attackCircle.reset();
    return;
  }
  const direction=attackCircle.sample(x,y,time);
  if(!direction || !whirlwind.start(clock,-direction,hero.root,berserker?.attackRate(clock)))return;
  pistol?.cancel();
  if (swing < 0) cutLungeVelocity.set(0,0);
  if(wounds.size)finishWounds(0,true);
  swing=-1;
  side=whirlwind.flank;
  spinTravel=0;
  unwinding=leavingFollowThrough=false;
  attack=swingTiming(0,0);
  gait.carry=gait.brace=0;
  gait.whirl=whirlwind;
  beginBladePass();
  sound.swing(false,.82,direction);
  updateChargeRings();
}
function endAttackHold(released:boolean) {
  if(released)pistol?.release(clock);
  else if(pistol && !pistol.recovering)pistol.cancel();
  if(pistol)updatePistolRing();
  attackCircle.reset();
  whirlwind.release();
}
function stopWhirlwind(dizzy:boolean) {
  if(!whirlwind.active)return;
  attackCircle.reset();
  whirlwind.stop(clock);
  hero.setWhirlwindBlade(0);
  gait.whirl=undefined;
  if(!dizzy || stagger?.obstacle || stagger?.heavy)return;
  const yaw=hero.root.rotation.y, sign=whirlwind.direction;
  const dir=new T.Vector2(sign*Math.cos(yaw),-sign*Math.sin(yaw)).addScaledVector(velocity,.33).normalize();
  const steps=new DizzySteps(.55+.065*velocity.length());
  const {foot,support}=catchFoot(dir);
  steps.plant(hero.root,dir,foot);
  stagger={direction:dir,foot,support,strength:.74,duration:.8,age:0,dizzy:steps};
  velocity.multiplyScalar(.28);
}
function releaseBombCast() {
  if(!bombCast || bombCast.released) return;
  hero.supportPalm(bombs.hand.position);
  bombCast.released=bombs.release(bombs.hand.position,bombCast.heading,clock,nextStrike());
}
function clearBombCast() {
  bombCast=undefined;
  gait.bombCast=undefined;
  bombs.endCast();
}
function updateAttackTiming() {
  const speed = entryVelocity.length();
  const alignment = speed
    ? (-Math.sin(aimAngle) * entryVelocity.x -
        Math.cos(aimAngle) * entryVelocity.y) /
      speed
    : 0;
  const next = swingTiming(Math.min(1, speed / sprintSpeed), alignment);
  // Refining aim preserves the amount of windup already animated.
  attackTime *= next.windup / attack.windup;
  attack = next;
  gait.carry = attack.carry;
  gait.brace = attack.brace;
}
function startDawn() {
  dawn=new DawnReturn(hero,dayNight.hour,camera,cameraTarget,(stand,back)=>{
    const site=stand.clone().addScaledVector(back,-openingDistance);
    if(ponds && !ponds.layout.dryClearing(site,back.clone().negate()))return false;
    const lane=new T.Line3(stand.clone().addScaledVector(back,approachDistance),
      stand.clone().addScaledVector(back,-openingLiftDistance));
    const nearest=new T.Vector3();
    return trees.slots.every(tree=>{
      if(!tree.key || tree.top)return true;
      const p=tree.mesh.position;
      lane.closestPointToPoint(p,true,nearest);
      // Leave enough room for the fighter to enter under the canopy.
      const behind=(p.x-stand.x)*back.x+(p.z-stand.z)*back.z;
      return nearest.distanceTo(p)>(behind>0 ? 2.95 : 1.7)*tree.mesh.scale.x;
    });
  });
  if(deathScene?.procession?.departed)deathScene.leaveBlade(scene);
  game.setAttribute("data-returning","");
  // The overnight camera turn can reveal the procession beyond the old frame.
  clearEnemies();
  clearBoss();
  ui("playing");
}
function ageRemains(step:number) {
  for (let i = hitSprays.length - 1; i >= 0; i--) {
    if (!hitSprays[i].update(step)) {
      recycleSpray(hitSprays[i]);
      hitSprays.splice(i, 1);
    }
  }
  for (let i = deaths.length - 1; i >= 0; i--) {
    if (!deaths[i].update(step)) {
      deaths[i].dispose();
      deaths.splice(i, 1);
    }
  }
}
function advanceDawn(shot:DawnReturn,dt:number) {
  const walking=shot.walking, lifting=shot.lifting;
  shot.elapsed+=dt;
  if(!shot.walking) {
    const fade=shot.faded;
    if(hero.root.visible && fade>=.55){
      deathScene!.leaveBlade(scene);
      if(bench)bench.hero.root.visible=bench.fairy.root.visible=false;
    }
    deathScene!.fadeBlood(fade);
    fighterBlood.fadeBlade(fade);
    meadow?.fadeBlood(fade);
  } else {
    // The landscape already changed during the night. Now reset the
    // fighter and wave state without moving the camera or planting again.
    if(!walking) {
      meadow?.fadeBlood(0);
      reset(true);
    }
    shot.poseHero(clock,foot=>plantStep(foot,.28));
    if(!lifting && shot.lifting)sound.reclaimBlade(shot.grip);
    meadow?.grid.press(player,0,0,.6,.78,clock);
  }
  dayNight.setHour(shot.hour);
  syncWorldLighting();
  if(shot.finished){
    shot.dispose();
    dawn=undefined;
    game.removeAttribute("data-returning");
    controls.reset();
    beginReward();
    if(bench)bringPartner();
  }
}
function startRun(scenario: typeof fixture) {
  leaveWaitingRoom();
  const replant = mode !== "ready" || !!savedRun;
  const needsReset = replant || scenario !== fixture;
  fixture = scenario;
  if (soloRun()) forgetRun();
  dismissPartner();
  if (needsReset) reset(false,replant);
  if (coop()) openWaitingRoom();
  else if (standardRun() || pistolStudy()) beginReward();
  else if (fatalBossCut) dialogue.say(fairyWords.victory);
  else if (!bakeStudy() && !poseStudy() && !verticalAimStudy()) announceWave();
  ui("playing",mode!=="ready");
}
function chooseScenario(scenario: typeof fixture) {
  if (mode === "menu" || mode === "paused") {
    pendingFixture = scenario;
    el("replace-message").textContent = "Starting " + (scenario ? "the " + scenario.label + " fixture" : "a new game") +
      " will overwrite your current run on wave " + romans(wave) + ".";
    replaceDialog.returnValue = "cancel";
    replaceDialog.showModal();
  } else {
    startRun(scenario);
  }
}
function requestNewGame() {
  if (devFixtures) scenarioDialog.showModal();
  else chooseScenario(fixture);
}
function launch() {
  if (game.dataset.boot || replaceDialog.open || scenarioDialog.open || settings.open) return;
  if (mode === "dead" && standardRun() && deathScene) startDawn();
  else if (mode === "ready" && (bakeStudy() || poseStudy() || pondStudy() || verticalAimStudy() || pistolStudy() || coop()) && requestedFixture === fixture?.id) startRun(fixture);
  else if (mode === "ready" && soloRun() && savedRun) resumeRun(savedRun);
  else if (mode === "ready" || mode === "dead") requestNewGame();
  else if (mode === "paused" || mode === "menu") ui("playing");
}
function toggle() {
  if (game.dataset.boot || replaceDialog.open || scenarioDialog.open || settings.open) return;
  if (mode === "playing") ui("paused");
  else if (mode === "paused") launch();
}
function refineAim(x: number, z: number) {
  if (swing < 0 || unwinding || whirlwind.active || poseFrozen()) return;
  if (gait.special) {
    if (swing < spinLock) setStrikeHeading(stickHeading(x,z));
  } else if (gait.slash && !offBalance() && !flight) {
    const heading = strokeAim.steer(stickHeading(x,z));
    if (gait.wheel) {
      // The wheel follows the actual drag through the whole pass. StrokeAim
      // retains the one-turn limit for a single held gesture.
      const bearing = strokeAim.bodyHeading;
      gait.wheel.steer(delta(aimAngle, bearing));
      setStrikeHeading(bearing);
      return;
    }
    if(!spinTravel && !strokeAim.turning && swing<slashArc.end) {
      const facing=hero.root.rotation.y, raw=strokeAim.bodyHeading;
      const offset=delta(facing,raw);
      if(Math.abs(offset)>.68 && offset*strokeAim.sweepDirection>0 && strokeAim.takeTurn()){
        returnOnCatch=false;
        startRedirect(raw,offset);
        return;
      }
    }
    if(strokeAim.turning && gait.redirect?.bodyTurn){
      if(gait.redirect.guideTurn(strokeAim.bodyHeading))setStrikeHeading(strokeAim.bodyHeading);
    } else if (gait.redirect ? gait.redirect.steer(heading) : swing < slashDriveStart) {
      if (spinTravel) spinTravel += delta(aimAngle,heading);
      setStrikeHeading(heading);
    }
  }
}
function interruptWindup() {
  if (!gait.special && swing >= 0 && swing < cutStart) unwinding = true;
}
const controls = new Controls(
  () => mode === "playing" && !dawn,
  toggle,
  launch,
  strike,
  refineAim,
  leap,
  traceAttack,
  beginAttackHold,
  endAttackHold,
);
const hands: Pilot = {
  get jumpHeld() { return controls.jumpHeld; },
  movement: out => controls.movement(out),
  sighting() {
    const mouse=mouseStrikePointer!==-1;
    const dir=mouse ? mouseOffset() : controls.blade;
    return dir.lengthSq()>(mouse?64:.04) ? stickHeading(dir.x,dir.y) : undefined;
  },
};
pilot = hands;
action.onclick = launch;
el("main-menu").onclick = () => {
  if (mode === "paused") ui("menu");
  else if (mode === "dead") {
    reset();
    ui("ready");
  }
};
el("new-run").onclick = requestNewGame;
el("cancel-scenario").onclick = () => scenarioDialog.close();
scenarioDialog.onkeydown = e => e.stopPropagation();
replaceDialog.onkeydown = e => e.stopPropagation();
replaceDialog.onclose = () => {
  if (replaceDialog.returnValue === "replace" && (mode === "menu" || mode === "paused")) startRun(pendingFixture);
  pendingFixture = undefined;
};
pause.onclick = toggle;
let lookPointer = -1,
  lookX = 0, mouseStrikePointer = -1;
const cursorAim = new T.Vector2(), cursor = new T.Vector2(), halfCanvas = new T.Vector2();
function mouseOffset(e?: PointerEvent) {
  if(e){
    const rect = canvas.getBoundingClientRect();
    halfCanvas.set(rect.width*.5, rect.height*.5);
    cursor.set(e.clientX-rect.left, e.clientY-rect.top).sub(halfCanvas);
  }
  aimOrigin.copy(player).project(camera);
  return cursorAim.set(cursor.x - aimOrigin.x*halfCanvas.x, cursor.y + aimOrigin.y*halfCanvas.y);
}
canvas.oncontextmenu = e => e.preventDefault();
canvas.onpointerdown = (e) => {
  if (mode !== "playing" || dawn || bakeStudy()) return;
  if (e.pointerType === "mouse" && e.button === 0) {
    const dir = mouseOffset(e);
    attackCircle.reset();
    const holding=beginAttackHold();
    traceAttack(dir.x/40,dir.y/40,e.timeStamp);
    dir.normalize();
    if (strike(dir.x, dir.y) || holding || ownedRewards.has("gale-gloves")) {
      mouseStrikePointer = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
    }
  } else if (!cameraLocked() && (e.pointerType !== "mouse" || e.button === 2) && lookPointer === -1) {
    lookPointer = e.pointerId;
    lookX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  }
};
canvas.onpointermove = (e) => {
  if (mode !== "playing") return;
  if (e.pointerId === mouseStrikePointer && (e.buttons & 1)) {
    for(const sample of e.getCoalescedEvents?.() ?? []){
      const dir=mouseOffset(sample);
      traceAttack(dir.x/40,dir.y/40,sample.timeStamp);
    }
    const dir=mouseOffset(e);
    traceAttack(dir.x/40,dir.y/40,e.timeStamp);
    dir.normalize();
    if (dir.lengthSq() > 0) refineAim(dir.x,dir.y);
  } else if (e.pointerId === lookPointer) {
    if (!cameraLocked()) cameraYaw -= (e.clientX - lookX) * (window.visualViewport?.scale ?? 1) * 0.008;
    lookX = e.clientX;
  }
};
canvas.onpointerup = e => {
  if(e.pointerId===mouseStrikePointer && e.button===0){
    const dir=mouseOffset(e);
    traceAttack(dir.x/40,dir.y/40,e.timeStamp);
    mouseStrikePointer = -1;
    endAttackHold(true);
  }
};
canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
  if (lookPointer === e.pointerId) lookPointer = -1;
  if (mouseStrikePointer === e.pointerId) { mouseStrikePointer = -1; endAttackHold(false); }
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && mode === "playing") ui("paused");
  else syncMediaScene(mode);
});
window.addEventListener("blur", () => {
  if (mode === "playing") ui("paused");
});

let wind = new AirWake([0.56, 0.81, 0.98]);
let galeWind = new AirWake([.42, .68, .90, 1.04], 14, .46, 1);
const chimeraWake=new ChimeraWake();
let bootWind = new AirWake([-.06,1.06], wingedSprintSpeed*.87, .34);
const windLeft=new T.Vector3(),windRight=new T.Vector3();
let sprintWind = new AirWake([-0.21, 1.21], sprintSpeed);
let shoulders = ["arm-left", "arm-right"].map((name) =>
  hero.root.getObjectByName(name)!,
);
function addCorpse(corpse:DeathFX, receiver:BloodReceiver){
  if(ownedRewards.has("sanguine-amethyst"))corpse.blood.recall(receiver);
  corpse.blood.waterContact=ponds?.bleed;
  deaths.push(corpse);
}
function fallContact(p:T.Vector3,v:T.Vector3,strength:number,isBoss:boolean){
  const radius=.33+.62*strength;
  if(ponds?.impact(p,.45+strength,radius,v.x,v.z))sound.splash(p,.45+strength);
  else groundDirt.bodyImpact(p,v,strength);
  meadow?.grid.press(p,v.x,v.z,radius*1.25,.65+strength,clock);
  sound.bodyImpact(p,strength);
  if(isBoss && !reducedMotion.matches)shake=Math.max(shake,.095*strength);
}
function fallMotion(actor:Figure|Chimera):FallMotion{
  const away=actor.root.position.clone().sub(player).setY(0).normalize();
  const drive=new T.Vector3(observedPlayerVelocity.x,0,observedPlayerVelocity.y).clampLength(0,10);
  return {history:poseHistory,drive,away,contact:fallContact};
}
function damageEnemy(e: Enemy, dx: number, dz: number, d: number, blow: Blow, damage:number, ranged?:{strike:number;slamStagger?:boolean}) {
  const carry=ranged ? 1 : attack.carry;
  e.hp = Math.max(0, e.hp - damage);
  if(meadow?.root.visible)meadow.grid.stain(blow.point,blow.travel,clock,e.hp<=0);
  if (!ranged) fighterBlood.hit(blow, e.hp <= 0);
  if (e.hp <= 0) {
    sound.endEnemyWindup(e.fig.root.position);
    if(e.fig.form===0)sound.bullCall(e.fig.root.position,e.fig.voiceHead,"Death");
    if(e.fig.acidMouth)sound.vultureCall(e.fig.root.position,e.fig.acidMouth,"Death");
    if(e.fig.archer)sound.jackalCall(e.fig.root.position,e.fig.voiceHead,"Death");
    e.fig.gaze?.stop();
    wounds.delete(e);
    bench?.wounds.delete(e);
    addCorpse(new DeathFX(e.fig, scene, blow, e.velocity,undefined,killFlash.trigger(ranged?.strike ?? strikeNumber,clock),fallMotion(e.fig)), enemyBloodReceiver);
    enemies.splice(enemies.indexOf(e), 1);
    kills++;
    hud();
    if (deaths.length > 14) {
      const oldest = deaths.findIndex(corpse => !corpse.boss);
      if (oldest >= 0) deaths.splice(oldest, 1)[0].dispose();
    }
  } else {
    shake = Math.max(shake,0.095 + 0.06 * carry);
    sprayHit(blow, false, e.fig.wounds);
    const mass = bestiary[e.fig.form].mass;
    const force =
      0.87 +
      0.48 * carry +
      0.23 * T.MathUtils.clamp(blow.speed / 30, 0, 1);
    const response = force / Math.pow(mass, 0.78);
    // Use the reaction of a vertical jumping strike for a pistol hit.
    // Preserve the bullet's actual travel for wounds and lethal impacts.
    const reaction = ranged?.slamStagger ? new T.Vector3(0,-1,0) : blow.travel;
    const direction = new T.Vector2(reaction.x, reaction.z);
    // A descending blow primarily buckles the knees; its small horizontal
    // component pushes away from the attacker rather than following noise.
    const lateral = Math.min(1, direction.length());
    const outward = new T.Vector2(dx, dz);
    if (d < 0.001)
      outward.set(
        -Math.sin(hero.root.rotation.y),
        -Math.cos(hero.root.rotation.y),
      );
    direction
      .multiplyScalar(lateral)
      .addScaledVector(outward.normalize(), 0.28 + 0.72 * (1 - lateral))
      .normalize();
    staggerEnemy(e,direction,response,lateral,Math.max(0,-reaction.y));
    if(e.fig.form===0)sound.bullCall(e.fig.root.position,e.fig.voiceHead,"Hurt");
    if(e.fig.acidMouth)sound.vultureCall(e.fig.root.position,e.fig.acidMouth,"Hurt");
    if(e.fig.archer){
      sound.jackalCall(e.fig.root.position,e.fig.voiceHead,"Hurt");
      e.voiceIn=Math.max(e.voiceIn,1.5);
    }
  }
}

function staggerEnemy(e:Enemy,direction:T.Vector2,response:number,lateral:number,drop:number) {
  sound.endEnemyWindup(e.fig.root.position);
  const yaw = e.fig.root.rotation.y,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  e.fig.recoil = {
    x: direction.x * c - direction.y * s,
    z: direction.x * s + direction.y * c,
    strength: Math.min(1.6, response),
    phase: 0,
    interruptedSpit: e.acidCast ? e.cycle : undefined,
    drop,
    air: Math.max(
      0,
      e.fig.bones[0].node.position.y - bestiary[e.fig.form].hip,
    ),
  };
  e.stagger = {
    age: 0,
    duration: 0.12 + 0.4 * response,
    distance: 0.74 * response * (0.45 + 0.55 * lateral),
    direction,
  };
  e.cycle = -1;
  e.aimPoint = undefined;
  e.acidCast=undefined;
  if(e.fig.archer) e.fig.archer.move=undefined;
  e.heavy = undefined;
  e.pursuit = 0;
  e.timer = e.stagger.duration + 0.18;
}

let waveStruck=new Set<Enemy | Chimera>();
function advanceSlamWave(dt:number) {
  if(!slamWave.mesh.visible)return;
  const previous=slamWave.front;
  slamWave.advance(dt);
  // Emit at fixed travel intervals so the dust follows the front at any frame rate.
  const spacing=.37;
  for(let i=Math.floor(previous/spacing)+1;i<=Math.floor(slamWave.front/spacing);i++)
    groundDirt.waveCrest(slamWave.center,i*spacing,slamWave.radius);
  for(const e of enemies){
    if(waveStruck.has(e))continue;
    const p=e.fig.root.position, dx=p.x-slamWave.center.x, dz=p.z-slamWave.center.z;
    const distance=Math.hypot(dx,dz);
    if(distance>slamWave.front+.22 || distance<previous-.48)continue;
    const force=(.7+.90*(1-Math.min(1,distance/slamWave.radius)))/bestiary[e.fig.form].mass;
    const direction=distance>.001 ? new T.Vector2(dx/distance,dz/distance) : new T.Vector2(0,1);
    staggerEnemy(e,direction,force,1,.10);
    waveStruck.add(e);
  }
  if(boss && !boss.dead && !waveStruck.has(boss) && boss.catchGroundWave(slamWave.center,previous,slamWave.front))
    waveStruck.add(boss);
  elder?.shockwave(slamWave.center,previous,slamWave.front,strikeNumber);
  if(!slamWave.mesh.visible)waveStruck.clear();
}
let skidApproach = new SkidApproach();
// World-space contact survives changes in heading while the runner pivots.
let turnPlant:
  | {
      elapsed: number;
      duration: number;
      load: number;
      entrySpeed: number;
      entryHeading: number;
      exitSpeed: number;
      distance: number;
      sign: number;
      foot: number;
      anchor: T.Vector3;
    }
  | undefined;
function releaseTurnPlant() {
  turnPlant = undefined;
  skidApproach.reset();
}
function turnLimit(dt: number, freeLimit: number, winged: boolean) {
  if (!turnPlant) {
    const skid = skidApproach.update(clock, velocity, motion, winged);
    if (skid) {
      const forward = velocity.clone().normalize();
      const outside = skid.sign; // a left turn loads the right boot
      const anchor = player.clone();
      anchor.x += forward.x * 0.34 - forward.y * outside * 0.18;
      anchor.z += forward.y * 0.34 + forward.x * outside * 0.18;
      turnPlant = {
        elapsed: 0,
        distance: 0,
        ...skid,
        foot: outside < 0 ? 0 : 1,
        anchor,
      };
      footprints.beginSkid(groundDirt.boots[turnPlant.foot]);
    }
  }
  if (!turnPlant) return freeLimit;
  // Follow a rolling thumb through the first quarter-second of the plant.
  // Keep the loaded boot and incoming bearing as the turn deepens.
  if (turnPlant.elapsed < Math.min(.25,turnPlant.duration*.45) && motion.lengthSq() > 0.12) {
    const angleChange = Math.abs(
      delta(turnPlant.entryHeading, angle(motion.x, motion.y)),
    );
    const skid = turnSkid(turnPlant.entrySpeed, angleChange, winged);
    if (skid) {
      turnPlant.duration = Math.max(turnPlant.duration, skid.duration);
      turnPlant.exitSpeed = Math.min(turnPlant.exitSpeed, skid.exitSpeed);
    }
  }
  const t = turnPlant.elapsed / turnPlant.duration;
  const cap = T.MathUtils.lerp(
    turnPlant.entrySpeed,
    turnPlant.exitSpeed,
    T.MathUtils.smoothstep(t, 0, 0.78),
  );
  turnPlant.elapsed += dt;
  if (t >= 1) turnPlant = undefined;
  return Math.min(cap, freeLimit);
}
let bladeStart = new T.Triangle(),
  bladeFinish = new T.Triangle();
let bladeTurn = new BladeTurn();
const previousBladeHeel = new T.Matrix4();
const currentBladeHeel = new T.Matrix4();
const swordHitbox = new SwordHitbox();
let bladePath = new BladeSweepPath();
let contactInterval = new T.Vector2();
// Give the edge a few contact samples to enter the body before choosing the
// lethal section. The first contact on a broad sweep is often an outer arm.
let wounds = new Map<Enemy, { blow: Blow; damage: number; score: number; age: number }>();
function finishWounds(dt: number, endOfCut: boolean) {
  for (const [e, wound] of wounds) {
    wound.age += dt;
    if (!endOfCut && wound.age < 0.085) continue;
    wounds.delete(e);
    struck.add(e);
    // The partner's blade got there first.
    if (e.hp <= 0) continue;
    const dx = e.fig.root.position.x - player.x,
      dz = e.fig.root.position.z - player.z;
    damageEnemy(e, dx, dz, Math.hypot(dx, dz), wound.blow, wound.damage);
  }
}
function swordBlow(point:T.Vector3, dt:number) {
  const blow=bladeBlow(bladeStart,bladeFinish,point,dt);
  if(gait.special) {
    const yaw=hero.root.rotation.y-(gait.armAim ?? 0);
    blow.plane.setFromNormalAndCoplanarPoint(new T.Vector3(Math.cos(yaw),0,-Math.sin(yaw)),point);
  }
  return blow;
}

function finishBossHit(actor:Chimera, mesh:T.Mesh, blow:Blow, fallen:keyof typeof fallenHeadLines|undefined, strike:number) {
  const lethal=actor.dead || fallen!==undefined;
  if(meadow?.root.visible)meadow.grid.stain(blow.point,blow.travel,clock,lethal);
  shake=Math.max(shake,lethal ? .18 : .08);
  if(actor.dead) {
    tutorial.bossDefeated();
    tutorialToggle.checked = tutorial.enabled;
    kills++;
    const pulse=killFlash.trigger(strike,clock);
    actor.wounds.highlight(pulse);
    fatalBossCut={blow,mesh,age:0,pulse};
    dialogue.clear();
    dialogue.say(fairyWords.victory);
  } else {
    const receiver=fallen!==undefined && ownedRewards.has("sanguine-amethyst") ? bossBloodReceiver : undefined;
    sprayHit(blow, lethal, actor.wounds, receiver);
    if(fallen)dialogue.say(fallenHeadLines[fallen]);
  }
  hud();
}

function strikeElder(actor:CentipedeBoss,hit:SegmentHit,blow:Blow,ranged?:{kind:"bomb"|"pistol";patch:T.Triangle;strike:number}) {
  // Each bomb has its own blast. A piercing shot counts as one slam for
  // every independent body it passes through, even if that body splits.
  const bomb=ranged?.kind==="bomb";
  const damage=bomb ? bombDamage : ranged ? pistolStats.damage : attack.damage;
  const strike=ranged?.strike ?? strikeNumber;
  const outcome=actor.damage(hit,damage,blow,ranged?.patch ?? bladeStart,
    ranged?.patch ?? bladeFinish,bomb ? undefined : strike,bomb ? "blast" : ranged || gait.special ? "slam" : "sword");
  if(!outcome)return;
  const {severed,split,killed}=outcome;
  const dismembered=severed || split || killed;
  if(meadow?.root.visible)meadow.grid.stain(blow.point,blow.travel,clock,dismembered,actor.wounds.pigment);
  if(!ranged) {
    sound.cut(hit.point,Math.min(1,blow.speed/16),dismembered);
    fighterBlood.hit(blow,dismembered,actor.wounds.pigment);
  }
  shake=Math.max(shake,split || killed ? .16 : .069);
  const receiver=killed && ownedRewards.has("sanguine-amethyst") ? bossBloodReceiver : undefined;
  if(actor.dead) {
    kills++;
    actor.wounds.highlight(killFlash.trigger(strike,clock));
    dialogue.clear();
  } else if(split && actor.bodies.length===2)dialogue.say(fairyWords.split);
  sprayHit(blow,dismembered,actor.wounds,receiver);
  hud();
}

function* bombTargets() {
  for(const e of enemies) {
    if(e.hp>0)yield {position:e.fig.root.position,velocity:e.velocity};
  }
  if(boss && !boss.dead)yield {position:boss.root.position};
  if(elder)for(const body of elder.bodies) {
    if(body.hp>0)for(const segment of body.segments)yield {position:segment.pos};
  }
}

function pistolBlow(round:PistolRound<Enemy>,contact:T.Vector3){
  const travel=round.direction.clone().normalize();
  const across=new T.Vector3(-travel.z,0,travel.x).multiplyScalar(.09);
  const patch=new T.Triangle(contact.clone().sub(across),contact.clone().add(across),contact.clone().addScaledVector(travel,.2));
  const plane=new T.Plane().setFromNormalAndCoplanarPoint(across.cross(travel).normalize(),contact);
  const blow:Blow={point:contact,travel,sweep:[patch],plane,speed:32,edgeFraction:.5,edgeSide:1};
  return {blow,patch};
}
function pistolImpact(e:Enemy,round:PistolRound<Enemy>,point:T.Vector3){
  // After the cheap swept test, place the wound on the animated skin.
  const hit=blastContact(e.fig.bones,point,{radius:2,staggerRadius:2,scale:1});
  const {blow,patch}=pistolBlow(round,hit?.point ?? point);
  if(hit && e.hp>pistolStats.damage)e.fig.wounds.slash(hit.mesh,blow,patch,patch,pistolStats.damage);
  damageEnemy(e,blow.travel.x,blow.travel.z,1,blow,pistolStats.damage,{strike:round.strike,slamStagger:true});
}
function pistolBossImpact(round:PistolRound<Enemy>){
  if(boss){
    const hit=round.chimeraContact(boss);
    if(!hit)return;
    const {blow,patch}=pistolBlow(round,hit.point);
    const fallen=boss.wound(hit,pistolStats.damage,blow,patch,patch,true,"slam");
    finishBossHit(boss,hit.mesh,blow,fallen,round.strike);
  }else if(elder){
    for(const hit of round.centipedeContacts(elder)){
      const {blow,patch}=pistolBlow(round,hit.point);
      strikeElder(elder,hit,blow,{kind:"pistol",patch,strike:round.strike});
    }
  }
}
function detonateBomb(center:T.Vector3, strike:number) {
  const {radius,staggerRadius}=bombs.blast;
  if(ponds?.impact(center,1.35,1.05))sound.splash(center,1.4);
  groundDirt.bombBurst(center,radius,staggerRadius);
  sound.burstBomb(center);
  if(health<=0 || reward)return;
  for (const e of [...enemies]) {
    const hit=blastContact(e.fig.bones,center,bombs.blast);
    if(!hit)continue;
    const dx=e.fig.root.position.x-center.x, dz=e.fig.root.position.z-center.z;
    if(!hit.damaging){
      const direction=new T.Vector2(dx,dz);
      if(direction.lengthSq()<1e-6)direction.set(hit.point.x-center.x,hit.point.z-center.z);
      if(direction.lengthSq()<1e-6)direction.set(0,1);
      staggerEnemy(e,direction.normalize(),hit.pressure / bestiary[e.fig.form].mass**.78,1,0);
      continue;
    }
    const {blow,patch}=blastBlow(center,hit.point);
    if(e.hp>bombDamage)e.fig.wounds.slash(hit.mesh,blow,patch,patch,bombDamage);
    damageEnemy(e,dx,dz,Math.hypot(dx,dz),blow,bombDamage,{strike});
  }
  if(elder && !elder.dead) {
    for(const hit of elder.blastContacts(center,radius,staggerRadius)) {
      const {blow,patch}=blastBlow(center,hit.point);
      strikeElder(elder,hit,blow,{kind:"bomb",patch,strike});
    }
  }
  if(boss && !boss.dead){
    const hit=blastContact(boss.bones,center,bombs.blast);
    if(!hit)return;
    if(!hit.damaging){
      const travel=hit.point.clone().sub(center).normalize();
      boss.reactToImpact(hit,travel,.52*hit.pressure,"blast");
      return;
    }
    const {blow,patch}=blastBlow(center,hit.point);
    const fallen=boss.wound({...hit,head:boss.livingHeadAt(hit.mesh)},bombDamage,blow,patch,patch,true,"blast");
    finishBossHit(boss,hit.mesh,blow,fallen,strike);
  }
}

function traceBladeStep(from: T.Matrix4, to: T.Matrix4, dt: number) {
  const galeSpin = whirlwind.active ? whirlwind.direction * whirlwind.weight : 0;
  bladeStart.a.setFromMatrixPosition(from);
  bladeFinish.c.setFromMatrixPosition(to);
  const length = hero.restingBladeLength;
  bladeStart.b.set(0,length,0).applyMatrix4(from);
  bladeStart.c.set(0,length,0).applyMatrix4(to);
  bladeFinish.a.copy(bladeStart.a);
  bladeFinish.b.copy(bladeStart.c);
  if(meadow?.root.visible){
    const severed=meadow.grid.cut(bladeStart.a,bladeStart.b,bladeFinish.c,bladeFinish.b,clock,meadow.chaff);
    if(severed && clock>=nextGrassRustle){
      sound.cutGrass(bladeFinish.b,severed);
      nextGrassRustle=clock+.17;
    }
  }
  ponds?.sweep(bladeStart.b,bladeFinish.b);
  groundDirt.bladeSweep(
    bladeStart.a,
    bladeStart.b,
    bladeFinish.c,
    bladeFinish.b,
    dt,
    galeSpin,
  );
  const radius = gait.special && !slamImpact ? slamRadius(lastLeap!.peak) : 0;
  const slamReach = radius * slamDamageFraction;
  let contact: T.Vector3 | undefined;
  if (
    gait.special &&
    !slamImpact &&
    bladeStart.c.y <= groundY + 0.04
  ) {
    const tip = bladeStart.c,
      heel = bladeFinish.c;
    const t = T.MathUtils.clamp(
      (heel.y - groundY) / Math.max(0.001, heel.y - tip.y),
      0,
      1,
    );
    contact = heel.clone().lerp(tip, t);
    footprints.slam(bladeStart.b,tip,clock,radius);
    if(meadow?.root.visible)meadow.grid.press(contact,0,0,Math.max(1.6,radius),1.24,clock);
    if(radius){
      waveStruck.clear();
      slamWave.start(contact,radius);
    }
    if(ponds?.impact(contact,1.78,.85+.12*slamReach))sound.splash(contact,1.6);
    groundDirt.slam(contact,slamReach);
    sound.slam(contact,radius);
    shake = Math.max(shake, .23 + .018*radius);
    slamImpact = true;
  }
  bladeContacts(from,to,dt,slamReach,contact);
  if (gait.special && slamImpact && slamWave.mesh.visible) {
    // A target already hit by the blade keeps its stronger hit reaction.
    for (const e of struck) waveStruck.add(e);
    for (const e of wounds.keys()) waveStruck.add(e);
    if (boss && bossHit) waveStruck.add(boss);
  }
}

function bladeContacts(from: T.Matrix4, to: T.Matrix4, dt: number, slamReach: number, impact?: T.Vector3) {
  swordHitbox.sweep(from, to, ownedRewards.has("grafted-point"), slamReach, impact);
  // Backsteps still aim through the fighter's limited arm arc. At touchdown
  // the pressure spreads to either side of the point where the blade landed.
  const inReach = impact && slamReach > 0
    ? (p:T.Vector3) => withinArmReach(p) || Math.hypot(p.x-impact.x,p.z-impact.z) <= slamReach
    : withinArmReach;
  const wood = trees.strike(bladeStart, bladeFinish, attack.damage, point => swordBlow(point,dt),
    inReach, (point, felled) => sound.wood(point, felled), swordHitbox);
  if (wood) {
    shake = Math.max(shake, wood === "felled" ? .12 : .045);
  }
  if(elder && !elder.dead) {
    for(const hit of elder.bladeContacts(swordHitbox,strikeNumber,inReach))
      strikeElder(elder,hit,swordBlow(hit.point,dt));
  }
  if(boss && !boss.dead && swordHitbox.bounds.distanceToPoint(boss.root.position)<4*boss.size+.6) {
    boss.jostleHeads(bladeStart,bladeFinish,dt,jostledHeads,inReach,swordHitbox);
    for(const hit of boss.contacts(bladeStart,bladeFinish,bossHit,bossHeadsHit,inReach,swordHitbox)) {
      const blow=swordBlow(hit.point,dt);
      const firstContact = !bossHit;
      const fallen=boss.wound(hit,attack.damage,blow,bladeStart,bladeFinish,firstContact,gait.special ? "slam" : "sword");
      bossHit=true;
      if(hit.head!==undefined) bossHeadsHit.add(hit.head);
      const lethal=boss.dead || fallen!==undefined;
      if (firstContact) sound.cut(hit.point, Math.min(1, blow.speed/16), lethal);
      fighterBlood.hit(blow,lethal);
      if(fallen!==undefined && hit.head!==undefined) jostledHeads.add(hit.head);
      finishBossHit(boss,hit.mesh,blow,fallen,strikeNumber);
      if(boss.dead)break;
    }
  }
  // Keep the follow-through so slicing tests see the blade cross the body.
  if (fatalBossCut) fatalBossCut.blow.sweep.push(bladeStart.clone(),bladeFinish.clone());
  // Grounded swings count once against ordinary enemies even at a sprint.
  const damage = gait.special ? attack.damage : 1;
  for (const e of [...enemies]) {
    if (
      struck.has(e) ||
      swordHitbox.bounds.distanceToPoint(e.fig.root.position) > 3 * e.fig.root.scale.x
    )
      continue;
    e.fig.root.updateWorldMatrix(true, true);
    for (const bone of e.fig.bones) {
      const hit = bladeContact(
        bone.node.children[0] as T.Mesh,
        bladeStart,
        bladeFinish,
        swordHitbox,
      );
      if (!hit || !inReach(hit.point)) continue;
      const blow = swordBlow(hit.point,dt);
      const edgeAxis = new T.Vector3().setFromMatrixColumn(to, 0).normalize();
      blow.edgeSide = Math.sign(blow.travel.dot(edgeAxis));
      if (!wounds.has(e)) sound.cut(hit.point, Math.min(1, blow.speed/16), e.hp<=damage);
      if (e.hp > damage) {
        const dx = e.fig.root.position.x - player.x,
          dz = e.fig.root.position.z - player.z;
        e.fig.wounds.slash(
          bone.node.children[0] as T.Mesh,
          blow,
          bladeStart,
          bladeFinish,
          attack.damage,
        );
        struck.add(e);
        damageEnemy(e, dx, dz, Math.hypot(dx, dz), blow, damage);
        break;
      }
      const score =
        hit.depth *
        (bone.node.name === "spine" || bone.node.name === "hip" ? 1.6 : 1);
      const prior = wounds.get(e);
      if (!prior || score > prior.score) {
        if (prior) blow.sweep = prior.blow.sweep;
        wounds.set(e, { blow, damage, score, age: prior?.age ?? 0 });
      }
    }
    wounds.get(e)?.blow.sweep.push(bladeStart.clone(), bladeFinish.clone());
  }
}
let knockdown: PlayerKnockdown | undefined;
// A fallen fighter whose partner still stands waits on the ground. revival
// runs from 0 to 1 while the partner stays close.
let downed = false, revival = 0;
let struckAt = -Infinity;
// Where a boss fell, while its killer still owes this fighter a visit to the keeper.
let giftOwed: T.Vector3 | undefined;
let wardrobe: Wardrobe | undefined;
let livery: Livery = "midnight";
let stagger:
  | {
      direction: T.Vector2;
      strength: number;
      duration: number;
      age: number;
      foot: number;
      support: T.Vector3;
      heavy?: HeavyStumble;
      obstacle?: ObstacleStumble;
      dizzy?: DizzySteps;
    }
  | undefined;

function offBalance() {
  if (knockdown) return true;
  if (!stagger) return false;
  if (stagger.dizzy) return stagger.age < stagger.duration * .70;
  if (stagger.heavy) return stagger.age < stagger.duration * .86;
  return !!stagger.obstacle?.planted && stagger.age < stagger.duration * .38;
}

function catchFoot(direction: T.Vector2) {
  const localX =
    direction.x * Math.cos(hero.root.rotation.y) -
    direction.y * Math.sin(hero.root.rotation.y);
  const foot =
    Math.abs(localX) > 0.25
      ? Number(localX > 0)
      : Number(Math.sin(gait.phase) > 0);
  const support = hero.root
    .getObjectByName(foot === 1 ? "foot-left" : "foot-right")!
    .getWorldPosition(new T.Vector3());
  return {foot, support};
}

function followObstacle(obstacle: ObstacleStumble, distance: number, speed: number) {
  const step = obstacle.advance(distance);
  move(hero, step.x, step.y);
  velocity.copy(obstacle.heading).multiplyScalar(speed);
}

function followObstacleInFlight(obstacle: ObstacleStumble, airborne: NonNullable<typeof flight>,
  dt: number, speed: number, retained = 1) {
  const flightSpeed = airborne.travel.length()*retained;
  followObstacle(obstacle, dt*speed, speed);
  airborne.travel.copy(obstacle.heading).multiplyScalar(flightSpeed);
}

// Returns the time left after an impact so the first catch starts at the
// actual contact, even when the runner crosses the surface between two ticks.
function moveRunner(x: number, z: number, dt: number, airborne = flight) {
  if (airborne && stagger?.obstacle) {
    followObstacleInFlight(stagger.obstacle, airborne, dt, velocity.length());
    return 0;
  }
  const radius = .24;
  trees.slide(player, radius);
  const body = livingBossBody();
  if (body?.separate(player)) trees.slide(player, radius);
  const treeHit = trees.firstImpact(player, x, z, radius);
  const bodyHit = body?.firstImpact(player, x, z);
  const hit = bodyHit && bodyHit.fraction < (treeHit?.fraction ?? Infinity) ? bodyHit : treeHit;
  if (!hit || dt <= 0) {
    player.x += x;
    player.z += z;
    return dt;
  }
  const {fraction, normal} = hit;
  player.x += x * fraction;
  player.z += z * fraction;
  const remaining = dt * (1 - fraction);
  const incoming = new T.Vector2(x/dt, z/dt);
  const obstacle = !stagger?.heavy && ObstacleStumble.fromImpact(incoming, normal, hit.radius, motion);
  if (!obstacle) {
    // A near-stationary push uses only the tangent, so holding the stick
    // into bark cannot repeatedly trigger a fresh stumble.
    incoming.addScaledVector(normal, -incoming.dot(normal));
    move(hero, incoming.x * remaining, incoming.y * remaining);
    velocity.addScaledVector(normal, -Math.min(0, velocity.dot(normal)));
    return dt;
  }
  if (hit === treeHit) trees.bump(treeHit.slot, normal, -incoming.dot(normal));
  else brushingBoss = boss;
  sound.bump(hit === treeHit, obstacle.strength);
  startObstacleCatch(obstacle, normal, !!airborne);
  if (airborne) {
    followObstacleInFlight(obstacle, airborne, remaining, obstacle.entrySpeed, obstacle.entrySpeed/incoming.length());
    return 0;
  }
  return remaining;
}

function startObstacleCatch(obstacle: ObstacleStumble, normal: T.Vector2, airborne: boolean) {
  interruptWindup();
  pistol?.cancel();
  releaseTurnPlant();
  const {foot, support} = catchFoot(obstacle.heading);
  stagger = {obstacle, foot, support, direction: normal, age: 0,
    strength: obstacle.strength, duration: obstacle.duration};
  velocity.copy(obstacle.heading).multiplyScalar(obstacle.entrySpeed);
  if (!airborne) obstacle.startCatch(hero.root, foot);
}

function advanceObstacleCatch(dt: number, landingSpeed?: number) {
  const hit = stagger, obstacle = hit?.obstacle;
  if (!hit || !obstacle || flight) return;
  if (!obstacle.planted) obstacle.startCatch(hero.root, hit.foot, landingSpeed);
  const from = hit.age / hit.duration;
  hit.age = Math.min(hit.duration, hit.age + dt);
  const to = hit.age / hit.duration;
  const travel = obstacle.distance(to) - obstacle.distance(from);
  followObstacle(obstacle, travel, obstacle.speedAt(to));
  if (to >= 1) stagger = undefined;
  return obstacle.touchdown(from, to);
}

function stageDeath(fall:PlayerKnockdown){
  const drag=DeathDrag.plan(player,fall,camera,enemies,boss,elder,trees);
  deathScene=new DeathScene(hero,scene,ponds?.bleed,drag);
}
// The fighter was already down when their partner fell too.
function giveIn(direction:T.Vector2,launch:NonNullable<StaggerImpact["launch"]>){
  knockdown=new PlayerKnockdown(hero,direction,launch,new T.Vector2(),0,0,side,true);
  stageDeath(knockdown);
}
const reviveReach=haloRadius+.1, reviveSeconds=4, revivedHealth=40;
let wokeAt=-Infinity;
const wakePoint=new T.Vector3();
function updateRevival(dt:number){
  if(!downed || !bench)return;
  const helped=standing(bench) && !bench.knockdown && player.distanceTo(bench.player)<reviveReach;
  // A blow to the rescuer holds the count for a moment. Walking off loses it slowly.
  if(helped){if(clock-bench.struckAt>1)revival=Math.min(1,revival+dt/reviveSeconds);}
  else revival=Math.max(0,revival-dt/12);
  if(revival<1)return;
  downed=false;revival=0;
  wokeAt=clock;wakePoint.copy(player).setY(.35);
  setHealth(revivedHealth);
  if(knockdown)knockdown.held=false;
  invincibleUntil=clock+3.2;
  sound.featherBeat(player);
  if(!seat)dialogue.say(fairyWords.revived);
  hud();
}
function receiveImpact(source:T.Vector3, yaw:number, strength:number, strikeDirection?:T.Vector2, attackWeight?:StaggerImpact) {
  hurt = 1;
  clearBombCast();
  pistol?.cancel();gait.pistol=undefined;
  const fatal = health === 0 && !downed;
  // A fresh launch can catch the fighter on the ground or halfway through rising.
  // Lighter follow-ups deal damage while the current fall continues.
  if (!fatal && !downed && knockdown && !attackWeight?.launch) return;
  if (!fatal && !downed && !attackWeight && stagger?.heavy && offBalance()) return;

  const direction = strikeDirection?.clone() ?? (attackWeight
    ? new T.Vector2(-Math.sin(yaw), -Math.cos(yaw))
    : new T.Vector2(player.x - source.x, player.z - source.z));
  if (direction.lengthSq() < 0.0001)
    direction.set(-Math.sin(yaw), -Math.cos(yaw));
  direction.normalize();

  let heavy: HeavyStumble | undefined;
  if (attackWeight || fatal || downed) {
    stopWhirlwind(false);
    if (gait.redirect) side = gait.redirect.guardAt(hero.root.rotation.y);
    else if (swing >= cutEnd) side *= -1;
    const launch = fatal || downed ? lethalLaunch(strength, attackWeight) : attackWeight?.launch;
    if (launch) {
      const carried = knockdown?.pelvisVelocity();
      const leapSpeed = flight && flight.elapsed >= flight.plantTime
        ? flight.arc.vy
        : 0;
      knockdown = new PlayerKnockdown(hero, direction, launch,
        carried ? new T.Vector2(carried.x, carried.z) : velocity,
        carried?.y ?? leapSpeed, attackWeight?.recovery ?? (downed ? 1.5 : 0), side, fatal, fatal ? carried : undefined);
      knockdown.held = downed;
      if (fatal) stageDeath(knockdown);
    } else if (attackWeight) {
      heavy = new HeavyStumble(attackWeight, hero.bladeTip, hero.bladeHeel, hero.root);
    }
    swing = -1;
    spinTravel = 0;
    unwinding = leavingFollowThrough = false;
    if (rebound && !flight && !knockdown) player.y = 0;
    rebound = false;
    gait.special = undefined;
    slamUntil = -Infinity;
    velocity.set(0, 0);
  } else interruptWindup();
  releaseTurnPlant();
  if (knockdown) {
    stagger = undefined;
    flight = undefined;
    backLanding = forwardLanding = -Infinity;
    gait.launchPose = undefined;
    gait.evadePose = undefined;
    gait.impact = undefined;
    gait.plant = undefined;
    gait.airKick = gait.glide = gait.landingReach = 0;
    gait.air = gait.spin = gait.skid = 0;
    gait.lean = gait.bank = stride = 0;
    motion.set(0, 0);
    return;
  }
  const {foot, support} = catchFoot(direction);
  if (!flight) heavy?.plant(hero.root, direction, foot);
  stagger = {
    heavy,
    direction,
    strength,
    duration: attackWeight?.recovery ?? (0.34 + 0.14 * strength),
    age: 0,
    foot,
    support,
  };
  velocity.multiplyScalar(1 - 0.45 * strength);
}

function poseImpact() {
  if (!stagger) {
    gait.impact = undefined;
    return;
  }
  const { age, duration, strength, foot, support, heavy, obstacle } = stagger;
  const direction = obstacle?.heading ?? stagger.direction;
  const t = age / duration,
    yaw = hero.root.rotation.y,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const dx = support.x - player.x,
    dz = support.z - player.z;
  const footwork = heavy ?? obstacle ?? stagger.dizzy;
  const steps = footwork?.planted ? footwork.feet(t,hero.root) : undefined;
  gait.impact = {
    steps,
    guard: heavy && { blade: heavy.blade, grip: heavy.grip, entry: 1-T.MathUtils.smootherstep(t,0,.24),
      weight: 1-T.MathUtils.smootherstep(t,.70,.97) },
    x: direction.x * c - direction.y * s,
    z: direction.x * s + direction.y * c,
    recoil:
      strength * (heavy ? 1.48 : 1) *
      (0.27 + 0.73 * T.MathUtils.smoothstep(t, 0, 0.16)) *
      (1 - T.MathUtils.smoothstep(t, 0.18, 0.82)),
    catch:
      strength * (heavy ? 1.15 : 1) *
      T.MathUtils.smoothstep(t, 0.08, 0.55) *
      (1 - T.MathUtils.smoothstep(t, 0.6, 1)),
    lift:
      strength * Math.sin(Math.PI * T.MathUtils.clamp((t - 0.06) / 0.52, 0, 1)),
    foot,
    supportX: dx * c - dz * s,
    supportZ: dx * s + dz * c,
    grounded: !flight && player.y < 0.08,
  };
}

function plantStep(foot:number,load:number){
  const point=groundDirt.bootContact(foot);
  if(meadow?.root.visible){
    const contact=meadow.grid.press(point,velocity.x,velocity.y,.32,.99,clock);
    sound.brushGrass(point,contact,load);
  }
  if(ponds?.impact(point,.35+.49*load,.22+.12*load,-velocity.x,-velocity.y))sound.splash(point,.2+.5*load);
  else {
    sound.step(load,foot,point);
    footprints.plant(groundDirt.boots[foot],foot===1,clock,load);
  }
  return point;
}

function updateHero(dt: number) {
  hurt = Math.max(0, hurt - dt * 3);
  const aiming=pistol?.aiming(clock);
  if(aiming && swing>=0){
    // A thumb can cross the stick center and start another stroke just
    // before the hold matures. Release its footwork and sword contact.
    if(wounds.size)finishWounds(0,true);
    swing=-1;
    spinTravel=0;
    unwinding=leavingFollowThrough=false;
  }
  const directedGuard = gait.redirect && swing < 0;
  if (swing < 0 || unwinding || flight || gait.special || knockdown) gait.redirect = undefined;
  if (swing < 0 || flight || gait.special || knockdown || whirlwind.active) gait.wheel = undefined;
  if (knockdown) {
    const wasGrounded = knockdown.landed;
    const rollBefore=knockdown.rollProgress;
    const finished = knockdown.update(dt, clock);
    if (!wasGrounded && knockdown.landed) {
      const direction = knockdown.direction;
      groundDirt.pawContact(knockdown.landingPoint, "land", angle(direction.x, direction.y), 5);
      if(ponds?.impact(knockdown.landingPoint,1.34,.88))sound.splash(knockdown.landingPoint,1.25);
      else sound.landed(knockdown.landingPoint, 1);
      shake = Math.max(shake, .16);
    }
    if(knockdown.rollProgress>0){
      trees.slide(player,.24);
      for(const foot of [0,1]){
        const plant=rollPlants[foot];
        if(rollBefore<plant && knockdown.rollProgress>=plant){
          const point=plantStep(foot,foot ? .62 : .89);
          groundDirt.pawContact(point,"step",hero.root.rotation.y,4);
        }
      }
    }
    if (wounds.size) finishWounds(dt, true);
    groundDirt.update(dt, velocity, motion, gait, false);
    wind.update(dt, false, hero.bladeHeel, hero.bladeTip);
    galeWind.updatePoints(dt, false, bladeFinish.c, bladeFinish.b);
    sprintWind.update(dt, false, shoulders[0], shoulders[1], 0);
    bootWind.updatePoints(dt,false,windLeft,windRight);
    if (finished) knockdown = undefined;
    return;
  }
  let cutting = false;
  if (!whirlwind.active) cutLungeVelocity.set(0,0);
  let catchingFoot: number | undefined;
  const limitSlash = !flight && !gait.special && !whirlwind.active && !pickup &&
    (swing >= 0 || directedGuard || gait.bladeTurn?.limited);
  gait.bladeTurn = limitSlash ? bladeTurn : undefined;
  if (whirlwind.active || swing >= 0 || limitSlash) {
    hero.bladeHeel.updateWorldMatrix(true, false);
    previousBladeHeel.copy(hero.bladeHeel.matrixWorld);
    gait.bladeTurn?.begin(previousBladeHeel, dt, hero.root.rotation.y);
  }
  if(pickup || reward?.waitingForOpeningLift) motion.set(0,0);
  else pilot.movement(motion);
  const mx = motion.x,
    mz = motion.y;
  if(!pilot.world)motion.set(
    mx * Math.cos(cameraYaw) + mz * Math.sin(cameraYaw),
    -mx * Math.sin(cameraYaw) + mz * Math.cos(cameraYaw),
  );
  if(pickup && !flight && !stagger && swing<0)approachPickup(dt);
  if (!gait.redirect && !gait.wheel && !gait.special && !unwinding && swing >= 0 && swing < spinLock)
    updateAttackTiming();
  const freeFacing = swing < 0 || unwinding || swing >= (gait.special ? cutEnd : slashArc.end);
  const speedBefore = velocity.length();
  const winged=ownedRewards.has("feathered-moccasins");
  const topSpeed=(winged?wingedSprintSpeed:sprintSpeed)*(aiming?pistolStats.aimSpeed:1);
  const airborne = flight;
  const regain = stagger?.heavy ? T.MathUtils.smoothstep(stagger.age/stagger.duration,.76,.98) : 1;
  const recovery = stagger
    ? T.MathUtils.smoothstep(stagger.age / stagger.duration, 0.12, 0.88)
    : 1;
  const cap = flight
    ? topSpeed
    : stagger
      ? topSpeed * (stagger.dizzy ? T.MathUtils.smoothstep(recovery,.58,1) : stagger.heavy ? regain : 0.36 + 0.64 * recovery)
      : turnLimit(dt, topSpeed, winged);
  const sliding = turnPlant && turnPlant.elapsed < turnPlant.duration * T.MathUtils.lerp(.18,.78,turnPlant.load) ? turnPlant : undefined;
  let turn = 0;
  gait.glide = gait.airKick = gait.air = gait.landingReach = 0;
  const backAge = clock - backLanding;
  gait.evadePose =
    backAge < 0.31
      ? {
          phase: 1,
          lead: backLead,
          weight: 1 - T.MathUtils.smootherstep(backAge, 0.055, 0.31),
          settle: Math.sin(Math.PI * Math.min(1, backAge / 0.24)),
        }
      : undefined;
  const sinceLanding = clock - forwardLanding;
  gait.launchPose =
    sinceLanding < 0.36
      ? {
          weight: 1 - T.MathUtils.smootherstep(sinceLanding, 0, .16),
          crouch: 0.55 * Math.sin(Math.PI * Math.min(sinceLanding / 0.18, 1)),
          overhead: 1 - T.MathUtils.smootherstep(sinceLanding, 0.09, 0.36),
        }
      : undefined;
  if (flight) {
    const previous = flight.elapsed;
    const arc = flight.arc;
    const hold = pilot.jumpHeld && !gait.special;
    const groundTime = Math.min(dt, Math.max(0, flight.plantTime - previous));
    const oldAir = arc.age;
    const airTime = dt > groundTime ? arc.advance(dt - groundTime, hold) : 0;
    // A last-instant attack can have less than one simulation step left.
    // Use the last airborne palm before applying the landing pose.
    if (bombCast && arc.age>0 && arc.height===0) releaseBombCast();
    flight.elapsed += groundTime + airTime;
    const t = arc.doubled ? .23 + .77 * arc.phase : arc.phase;
    const plant = Math.min(1, flight.elapsed / flight.plantTime);
    const prevPlant = Math.min(1, previous / flight.plantTime);
    // Difference of integrated speeds, so a long frame crossing liftoff
    // samples exactly the same trajectory as several short frames.
    const approach = flight.approachRatio;
    const groundTravel = (u: number) =>
      approach * u + ((1.2 - approach) * Math.max(0, u - 0.4) ** 2) / 1.2;
    const groundStep =
      flight.plantTime * (groundTravel(plant) - groundTravel(prevPlant));
    const airTravel = (age: number) => {
      const brisk = Math.min(age, arc.duration);
      return brisk * (1.2 - .2 * brisk / arc.duration) + .8 * (age - brisk);
    };
    const airStep = airTravel(arc.age) - airTravel(oldAir);
    const residual =
      flight.kind === "forward"
        ? Math.max(0, dt - (flight.elapsed - previous))
        : 0;
    const step = groundStep + airStep + .8 * residual;
    velocity.copy(flight.travel);
    const yaw = airTime > 0 && !stagger ? arc.steerGlide(flight.travel, motion) : 0;
    if (yaw) {
      // Only the gliding portion curves through the old and new headings.
      // A tick can also contain straight ascent before it or carry after landing.
      const glideStep = airTravel(arc.age) - airTravel(arc.age - arc.glideSeconds);
      velocity.lerp(flight.travel, (.5 * glideStep + .8 * residual) / step);
      hero.root.rotation.y += yaw;
      const bank = T.MathUtils.clamp(yaw * flight.travel.length() / (9 * dt), -1, 1);
      turn = flight.kind === "back" ? -bank : bank;
    }
    velocity.multiplyScalar(dt > 0 ? step / dt : 0);
    if (previous < flight.plantTime && flight.elapsed >= flight.plantTime) {
      const contact=groundDirt.pushOff(
        flight.kind === "back" ? backLead : flight.foot,
        flight.travel.x,
        flight.travel.y,
      );
      if(ponds?.impact(contact,.76,.48))sound.splash(contact,.86);
      sound.takeoff(flight.kind === "forward",flight.travel.length(),contact);
    }
    player.y = arc.height;
    gait.air = (flight.kind === "forward" ? 1 : -1) * Math.min(1, arc.height / arc.rise);
    gait.glide = arc.glide;
    gait.landingReach = arc.landingReach;
    gait.airKick = arc.kickAge < .36 ? Math.sin(Math.PI * arc.kickAge / .36) : 0;
    if (flight.kind === "forward") {
      // The impulse changes course on the press. Give the hips, knees and
      // sword a few frames to follow through from the airborne backstep.
      const kickBlend = flight.backPoseAtKick ? T.MathUtils.smootherstep(arc.kickAge, 0, .15) : 1;
      if (flight.backPoseAtKick && kickBlend < 1)
        gait.evadePose = {...flight.backPoseAtKick, weight: flight.backPoseAtKick.weight*(1-kickBlend)};
      gait.launchPose = {
        weight: kickBlend * T.MathUtils.smoothstep(plant, 0, 0.24),
        pushFoot: flight.foot,
        contactWeight: 1 - T.MathUtils.smoothstep(t, 0, 0.14),
        contactX: 0,
        contactZ: 0,
        drive:
          kickBlend * T.MathUtils.smoothstep(plant, 0, 1) *
          (1 - T.MathUtils.smoothstep(t, 0.52, 1)),
        crouch:
          0.7 *
          T.MathUtils.smootherstep(plant, 0, 0.43) *
          (1 - T.MathUtils.smootherstep(plant, 0.5, 1)),
        overhead: kickBlend * T.MathUtils.smootherstep(t, 0, 0.28),
      };
    }
    if (flight.kind === "back") {
      gait.launchPose = {
        weight:
          T.MathUtils.smoothstep(plant, 0, 0.35) *
          (1 - T.MathUtils.smoothstep(t, 0, 0.15)),
        overhead: 0,
        crouch:
          0.75 *
          T.MathUtils.smootherstep(plant, 0, 0.46) *
          (1 - T.MathUtils.smootherstep(plant, 0.52, 1)),
      };
      gait.evadePose = {
        phase: t,
        weight: T.MathUtils.smoothstep(t, 0, 0.14),
        settle: 0,
        lead: backLead,
      };
    }
    if (arc.age > 0 && arc.height === 0) {
      nextLeap = clock + .18;
      if (flight.kind === "back") backLanding = clock;
      if (flight.kind === "forward") forwardLanding = clock;
      if (flight.kind === "forward" && !gait.special) slamUntil = clock + 0.38;
      flight = undefined;
    }
  } else if (stagger?.obstacle || (stagger?.heavy && regain===0)) {
    velocity.set(0,0);
  } else if (sliding) {
    // Boots skid under the runner before they regain lateral grip. Retain
    // the incoming velocity, spending it on friction even on a reversal.
    const grip = 1 - Math.exp(-dt * T.MathUtils.lerp(1.65, .34, sliding.load));
    velocity
      .multiplyScalar(1 - grip)
      .addScaledVector(motion, grip * Math.min(speedBefore, cap))
      .clampLength(0, cap);
  } else {
    turn = steer(velocity, motion, cap, dt, turnPlant?.load,winged);
    // Keep shedding the incoming speed as the planted foot regains steering.
    // A short catch can finish before ordinary steering brakes to its exit speed.
    if (turnPlant) velocity.clampLength(0, cap);
  }
  const oldX = player.x,
    oldZ = player.z;
  const catchTime = moveRunner(velocity.x * dt, velocity.y * dt, dt, airborne);
  if (!pickup && !airborne && !stagger && mx*mx + mz*mz > .01 && (player.x !== oldX || player.z !== oldZ)) tutorial.moved();
  if (stagger?.obstacle) {
    catchingFoot = airborne && !flight
      ? advanceObstacleCatch(0, .8 * airborne.travel.length())
      : advanceObstacleCatch(catchTime);
  } else if (stagger) {
    // Integrate a short external impulse independently of stick velocity so
    // steering cannot erase the knockback or turn the player to face away.
    const heavy=stagger.heavy;
    if (heavy && !heavy.planted && !flight) {
      heavy.plant(hero.root,stagger.direction,stagger.foot);
      velocity.set(0,0);
    }
    const end = Math.min(stagger.duration, stagger.age + (heavy && !heavy.planted ? 0 : dt));
    const steps=heavy ?? stagger.dizzy;
    const travel = steps ? steps.distance(end/stagger.duration)-steps.distance(stagger.age/stagger.duration) :
      0.88 *
      stagger.strength *
      (Math.exp(-8 * stagger.age) - Math.exp(-8 * end));
    catchingFoot=steps?.touchdown(stagger.age/stagger.duration,end/stagger.duration);
    move(hero, stagger.direction.x * travel, stagger.direction.y * travel);
    stagger.age = end;
    if (end >= stagger.duration) stagger = undefined;
  }
  if (airborne && !flight && !stagger?.obstacle)
    velocity.multiplyScalar(airborne.kind === "back" ? 0 : 0.94);
  const speed = velocity.length();
  stride = Math.min(1, speed / sprintSpeed);
  const response = 1 - Math.exp(-dt * 9);
  const acceleration =
    dt > 0 ? T.MathUtils.clamp((speed - speedBefore) / (dt * 7), -1, 1) : 0;
  gait.lean += (stride * 0.42 + acceleration * 0.16 - gait.lean) * response;
  gait.plant = undefined;
  gait.skid = 0;
  let bankTarget = turn * (.18 + .35 * stride);
  if (turnPlant) {
    const t = turnPlant.elapsed / turnPlant.duration;
    const weight =
      turnPlant.load * T.MathUtils.smoothstep(t, 0, 0.16) *
      (1 - T.MathUtils.smoothstep(t, 0.63, 1));
    const slip = 1 - T.MathUtils.smoothstep(t, 0.72, 0.96);
    turnPlant.distance += Math.hypot(player.x-oldX,player.z-oldZ)*slip;
    turnPlant.anchor.x += (player.x - oldX) * slip;
    turnPlant.anchor.z += (player.z - oldZ) * slip;
    gait.skid = weight * slip;
    bankTarget = turnPlant.sign * 0.76 * weight;
    gait.plant = { foot: turnPlant.foot, weight, load: turnPlant.load, entrySpeed: turnPlant.entrySpeed, distance: turnPlant.distance, x: 0, z: 0 };
  }
  gait.bank += (bankTarget - gait.bank) * (1 - Math.exp(-dt * 16));
  const guardStep = (gait.wheel || gait.wheelGuard) && !airborne && !turnPlant && !stagger;
  const bearing = delta(hero.root.rotation.y, angle(velocity.x, velocity.y));
  // When moving out of a standstill, release the outboard foot first.
  // Never restart the stride of a runner who is already mid-step.
  if (gait.wheel && speedBefore === 0 && speed > 0 && Math.abs(Math.sin(bearing)) > .5) {
    gait.phase = Math.sin(bearing) > 0 ? Math.PI : 0;
  }
  const previousGait = gait.phase;
  const cadenceBoost = (1 + .32*T.MathUtils.smoothstep(speed,sprintSpeed,wingedSprintSpeed)) *
    (guardStep ? combatCadence(bearing, stride) : 1);
  const cadence = stepFrequency(stride) * cadenceBoost;
  if (airborne && airborne.arc.age > 0) {
    // The opposite heel catches a forward leap. Hold its contact phase
    // throughout flight so horizontal travel can't cycle the legs in midair.
    if (airborne.kind === "forward") gait.phase = (1 - airborne.foot) * Math.PI;
  } else if (stride > 0) {
    const normalStep = dt * cadence;
    const correction = !unwinding && !stagger && !turnPlant ? gait.slash?.beatCorrection(clock,dt) ?? 0 : 0;
    const phaseStep = normalStep + correction*T.MathUtils.smoothstep(speed,.25,1.5);
    gait.strideScale = Math.max(1, speed/sprintSpeed) / cadenceBoost *
      (phaseStep > 0 ? normalStep/phaseStep : 1);
    gait.phase = (gait.phase + phaseStep * (1 - .88 * (gait.skid ?? 0))) % (Math.PI * 2);
  }
  if (!aiming && !gait.wheel && !gait.redirect && !whirlwind.active && freeFacing && (stagger?.obstacle || !offBalance()) && !armArc(gait.special) && stride > 0.04 && !flight) {
    const travel = angle(velocity.x, velocity.y);
    const lead =
      sliding && motion.lengthSq() > 0.01
        ? T.MathUtils.clamp(
            delta(travel, angle(motion.x, motion.y)),
            -1.35,
            1.35,
          )
        : 0;
    if (guardStep) hero.root.rotation.y = recoverFacing(hero.root.rotation.y, travel, dt);
    else face(hero, travel + lead, dt * (sliding ? 3.8 : stagger?.obstacle ? 7 : 14));
  }
  const attackRate = berserker?.attackRate(clock) ?? 1;
  const attackDt = dt * attackRate;
  function advanceCutStep(stepDistance: number, stepHeading: number) {
    if (!stepDistance || stagger?.obstacle) return;
    const oldX=player.x, oldZ=player.z;
    const left = moveRunner(-Math.sin(stepHeading) * stepDistance, -Math.cos(stepHeading) * stepDistance, dt);
    if (gait.galeEntry && !gait.special && dt>0 && !stagger?.obstacle)
      cutLungeVelocity.set((player.x-oldX)/dt,(player.z-oldZ)/dt).clampLength(0,10);
    if (stagger?.obstacle) catchingFoot = advanceObstacleCatch(left);
  }
  if (whirlwind.active) {
    const pass=whirlwind.pass;
    hero.root.rotation.y+=whirlwind.advance(dt,attackRate);
    if (whirlwind.carryStep && cutLungeVelocity.lengthSq() && !motion.lengthSq() && !stagger?.obstacle) {
      const left = moveRunner(cutLungeVelocity.x * whirlwind.carryStep,cutLungeVelocity.y * whirlwind.carryStep,dt);
      if (stagger?.obstacle) {
        cutLungeVelocity.set(0,0);
        catchingFoot=advanceObstacleCatch(left);
      }
    }
    if(whirlwind.pass!==pass){
      finishWounds(0,true);
      beginBladePass();
      sound.swing(false,.82,whirlwind.direction);
    }
    cutting=whirlwind.weight>.16;
    contactInterval.set(0, 1);
  } else if (unwinding) {
    swing = Math.max(0, swing - (attackDt * cutStart) / 0.14);
    if (gait.wheel) gait.wheel.phase = swing;
    if (swing === 0) {
      swing = -1;
      unwinding = false;
    }
  } else if (
    gait.special && swing >= recoveryExitPhase() &&
    (leavingFollowThrough || motion.lengthSq() > 0.06)
  ) {
    leavingFollowThrough = true;
    const previous = swing;
    // Blend back into the opposite guard while resuming locomotion.
    swing = Math.min(1, swing + (attackDt * (1 - cutEnd)) / .30);
    attackTime += attackDt;
    cutting = swordContactInterval(previous, swing, gait.special, contactInterval);
    if (swing >= 1) {
      swing = -1;
      leavingFollowThrough = false;
      side *= -1;
    }
  } else if (gait.wheel && swing >= 0) {
    const wheel = gait.wheel, pass = wheel.pass;
    let previous = swing;
    const pivotPush = slashSteps.pivotWeight * (2 * slashSteps.pivotFeet.supportLoad - 1);
    wheel.advance(attackDt, attack.carry, attack.brace, pivotPush);
    if (wheel.pass !== pass) {
      finishWounds(0, true);
      beginBladePass();
      side *= -1;
      previous = 0;
      entryVelocity.copy(velocity);
      updateAttackTiming();
      slashSteps.begin(groundDirt.boots, gait.phase, speed, side, true);
    }
    if (wheel.preparingCut && (!verticalAimStudy() || heightAim.ariaPressed === "true")) {
      wheel.aimHeight(verticalAim(player, wheel.aimHeading, hero.restingBladeLength + 1.35, enemies), dt);
    }
    swing = wheel.phase;
    if (Math.abs(wheel.yawRate) > 1.15) slashSteps.beginPivot(hero.root, groundDirt.boots, wheel.yawRate, wheel);
    hero.root.rotation.y = wheel.facing;
    advanceCutStep((cutProgress(swing) - cutProgress(previous)) * slashSteps.passDistance(speed), wheel.stepHeading);
    if (previous < slashDriveStart && swing >= slashDriveStart) sound.swing(false, attack.carry, side);
    cutting = swordContactInterval(previous, swing, undefined, contactInterval, wheel.passing);
    if (swing >= 1 && wheel.turnSettled && slashSteps.pivotWeight < .08) {
      side *= -1;
      swing = -1;
    }
  } else if (swing >= 0) {
    const previous = swing;
    attackTime += attackDt;
    // A faster lift reaches the overhead pose sooner. Hold there until the
    // accelerated downstroke can meet the ground on this leap's descent.
    if(flight && gait.special && attackRate>1 && previous<=cutStart && attackTime>=attack.windup){
      const remaining=Math.max(0,flight.plantTime-flight.elapsed)+flight.arc.remaining();
      const cutTime=Math.max(0,slamCutLead[gait.special]-remaining*attackRate);
      attackTime=Math.min(attackTime,attack.windup+cutTime);
    }
    swing = Math.max(previous, swingPhase(attackTime, attack));
    if (returnOnCatch && gait.slash && swing >= slashArc.start) {
      const edge = previousBladeHeel.elements;
      const cleared = gait.redirect?.canReturn() ??
        (swing >= slashDriveStart && -side * delta(-aimAngle,Math.atan2(edge[4],-edge[6])) >= catchArc);
      if (cleared) {
        returnOnCatch = false;
        startRedirect(aimAngle);
      }
    }
    if (!gait.redirect && !gait.special && previous < spinLock && swing >= spinLock) {
      spinTravel = strikeTurn(spinStart,aimAngle,side,entryVelocity.length());
      if (spinTravel) {
        slashSteps.beginPivot(hero.root,groundDirt.boots,spinTravel);
        // Give a full revolution time to read. Preserve the current pose
        // when extending its windup so a running entry cannot skip frames.
        const windup = Math.max(attack.windup, Math.abs(spinTravel) * 0.31);
        attackTime *= windup / attack.windup;
        attack.windup = windup;
      }
      if (gait.slash && speed > .25) {
        const untilCut = (attack.windup + .5*attack.cut - attackTime)/attackRate;
        if (untilCut > 0) gait.slash.timeFootfall(gait.phase, cadence, clock, untilCut);
      }
    }
    const redirect = gait.redirect;
    if (redirect) {
      const previousPass = redirect.pass;
      hero.root.rotation.y = redirect.advance(dt,hero.root.rotation.y,swing,attackRate,bladeTurn.rightGuard);
      if (redirect.pass !== previousPass && swing >= slashArc.start) {
        finishWounds(0,true);
        beginBladePass();
        if (previous >= slashDriveStart) sound.swing(false,attack.carry,redirect.flank);
      }
    } else if (spinTravel && previous < cutEnd) {
      const begin = (attack.windup * spinLock) / cutStart;
      // Arrive facing the target at mid-cut. The torso brakes as the arms
      // accelerate, so their angular speeds do not peak together.
      const center = attack.windup + .5 * attack.cut;
      hero.root.rotation.y = spinStart + spinTravel * T.MathUtils.smootherstep(attackTime, begin, center);
    } else if (
      !armArc(gait.special) &&
      (swing >= spinLock || gait.special) &&
      !freeFacing
    ) {
      face(hero, aimAngle, attackDt * 14);
    }
    const stepDistance = gait.slash
      ? (cutProgress(swing) - cutProgress(previous)) * gait.slash.passDistance(speed)
      : 0;
    advanceCutStep(stepDistance, redirect ? hero.root.rotation.y : aimAngle);
    // Let the air crest meet the fastest part of the cut. Slams keep their
    // separate downstroke cue from the moment the sword starts descending.
    const swishPhase = gait.special ? cutStart : slashDriveStart;
    if (previous < swishPhase && swing >= swishPhase)
      sound.swing(!!gait.special, attack.carry, side);
    cutting = swordContactInterval(previous, swing, gait.special, contactInterval);
    if (redirect && swing >= slashArc.start) {
      // A late correction can carry the blade past the authored recovery.
      // Its return stroke stays live even after the authored animation ends.
      cutting = redirect.velocity.length() > 1.15;
      if (cutting) contactInterval.set(previous < slashArc.start ? (slashArc.start-previous)/(swing-previous) : 0,1);
    }
    if (swing >= 1 && (!redirect || redirect.done)) {
      swing = -1;
      side = redirect?.flank ?? -side;
    }
  }
  gait.travelAngle =
    stride > 0.01
      ? delta(hero.root.rotation.y, angle(velocity.x, velocity.y))
      : 0;
  if (turnPlant && gait.plant) {
    const dx = turnPlant.anchor.x - player.x,
      dz = turnPlant.anchor.z - player.z;
    const yaw = hero.root.rotation.y;
    gait.plant.x = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    gait.plant.z = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  }
  gait.spin = gait.wheel ? T.MathUtils.clamp(gait.wheel.yawRate / 7, -1, 1) : gait.redirect
    ? T.MathUtils.lerp(gait.redirect.entrySpin,.7*T.MathUtils.clamp(gait.redirect.pivotRate/8,-1,1),
      T.MathUtils.smootherstep(gait.redirect.age,0,.13))
    : spinTravel && swing > spinLock && swing < cutEnd
      ? Math.sign(spinTravel) *
        Math.sin((Math.PI * (swing - spinLock)) / (cutEnd - spinLock))
      : 0;
  gait.slash?.updatePivot(hero.root,dt,!unwinding && !gait.plant && !stagger && swing>=0 &&
    (gait.wheel ? Math.abs(gait.wheel.yawRate) > .3 : gait.redirect ? gait.redirect.bodyTurn : !!spinTravel && swing<cutEnd),
    gait.wheel?.handWeight ?? 0);
  if (rebound && !flight) {
    const t = T.MathUtils.clamp(swing / cutEnd, 0, 1);
    player.y = 0.52 * Math.sin(Math.PI * t);
    gait.air = player.y / 0.7;
  }
  if (swing < 0) {
    gait.wheel = undefined;
    gait.slash = undefined;
    gait.special = undefined;
    rebound = false;
  }
  if (airborne && gait.launchPose?.contactWeight) {
    const dx = airborne.contact.x - player.x,
      dz = airborne.contact.z - player.z;
    const yaw = hero.root.rotation.y;
    gait.launchPose.contactX = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    gait.launchPose.contactZ = T.MathUtils.clamp(
      dx * Math.sin(yaw) + dz * Math.cos(yaw),
      -0.55,
      0.55,
    );
  }
  poseImpact();
  if(bombCast){
    bombCast.elapsed+=attackDt;
    const pose=bombs.throwPose(clock,bombCast.elapsed/bombCast.windup,attackRate);
    if(pose){
      gait.bombCast={draw:pose.draw,reach:pose.reach,aim:-delta(hero.root.rotation.y,bombCast.heading)};
      bombs.hand.visible=pose.holding;
    } else clearBombCast();
  }
  if(aiming && pistol?.holding){
    // Camera follow and strafing can change the screen bearing without
    // a pointer event. Keep the preview on the same bearing as release.
    const bearing=pilot.sighting();
    if(bearing!==undefined)pistol.aim(bearing);
  }
  gait.pistol=pistol?.poseAt(clock);
  if(gait.pistol && aiming)face(hero,gait.pistol.aim,1-Math.exp(-dt*18));
  gait.wheelGuard = wheelingEnabled() && swing < 0 &&
    !flight && !whirlwind.active && !bombCast && !gait.impact && !gait.pickup;
  hero.animate(clock, stride, swing, side, hurt, gait);
  if(gait.pistol)pistol!.afterPose(clock,projectileBlock,origin=>{
    sound.wheellock(origin);
    return nextStrike();
  });
  if(bombCast && !bombCast.released){
    if(bombCast.elapsed>=bombCast.windup && flight && flight.arc.height>0)releaseBombCast();
    else hero.supportPalm(bombs.hand.position);
  }
  if(reward && pickup?.fitting && pickup.elapsed>=0){
    const fit=pickup.fitting;
    fit.update(pickup.elapsed,hero);
    if(pickup.elapsed>=fit.claimAt && !ownedRewards.has(pickup.slot.id))claimPickup();
    if(pickup.elapsed>=fit.doneAt){
      endFitting();pickup=undefined;gait.pickup=undefined;
    }
  } else if(reward && pickup && pickup.elapsed>=.50){
    const {slot,elapsed}=pickup;
    const gem=slot.id==="sanguine-amethyst", point=slot.id==="grafted-point";
    const claimAt=swordFitAt[point ? "grafted-point" : "sanguine-amethyst"];
    if(!point && !ownedRewards.has(slot.id)){
      reward.carry(slot,hero.supportPalm(pickupHand));
      if(gem){
        reward.root.getWorldQuaternion(canvasOrientation).invert();
        hero.bladeHeel.parent!.getWorldQuaternion(gemOrientation).premultiply(canvasOrientation);
        slot.model.children[0].quaternion.copy(amethystOnCloth).slerp(gemOrientation,gait.pickup?.fitGem ?? 0);
      }
    }
    if(!ownedRewards.has(slot.id) && elapsed>=claimAt)claimPickup();
    if(elapsed>=(point ? 2.08 : 1.65)){pickup=undefined;gait.pickup=undefined;}
  }
  // runningFoot puts each heel down as its half-cycle starts. Use the
  // animated phase so skids, jumps and planted combat stances stay quiet.
  const pivotFoot = whirlwind.active && whirlwind.weight>.2 ? whirlwind.feet.landed : undefined;
  if (catchingFoot !== undefined && stagger) plantStep(catchingFoot,.42);
  else if(pivotFoot!==undefined){
    const sole=plantStep(pivotFoot,.68);
    const tangent=new T.Vector2(sole.z-player.z,player.x-sole.x).normalize().multiplyScalar(whirlwind.direction);
    groundDirt.catchStep(pivotFoot,tangent,.46);
  } else if (gait.slash && !stagger && !gait.plant) {
    if (gait.slash.landed !== undefined) plantStep(gait.slash.landed, Math.max(.32, speed/sprintSpeed));
  } else if (!whirlwind.active && !airborne && !stagger && !gait.plant && !rebound && stride>.045 &&
      Math.floor(previousGait/Math.PI) !== Math.floor(gait.phase/Math.PI)) {
    const foot=gait.phase < Math.PI ? 0 : 1;
    plantStep(foot,speed/sprintSpeed);
  }
  if (catchingFoot!==undefined && stagger)
    groundDirt.catchStep(catchingFoot,stagger.obstacle?.heading ?? stagger.direction,
      (stagger.obstacle?.strength ?? 1) * (1-stagger.age/stagger.duration));
  groundDirt.update(dt, velocity, motion, gait, !airborne && !rebound,winged);
  if(ponds && !flight && !airborne && !rebound && speed>2.1 && ponds.wet(player.x,player.z))
    ponds.field.disturb(player.x,player.z,.27,Math.min(.32,dt*speed*.72));
  skidGrassContact=0;
  if(meadow?.root.visible && !flight && player.y<.2){
    const skid=gait.skid ?? 0;
    const effort=Math.min(1,speed/sprintSpeed);
    skidGrassContact=meadow.grid.press(player,velocity.x,velocity.y,.60+.23*effort+.29*skid,.75+.22*effort+.3*skid,clock);
    if(airborne)meadow.grid.press(player,0,0,1.28,1.14,clock);
  }
  if(turnPlant && !airborne && !rebound && !stagger && turnPlant.elapsed<.96*turnPlant.duration){
    if(ponds?.wet(player.x,player.z)){
      footprints.endSkid();
      if(clock>=nextSkidSplash){
        const effort=Math.min(1,speed/sprintSpeed);
        ponds.impact(player,.42+.5*effort,.48,velocity.x,velocity.y);
        sound.splash(player,.25+.36*effort,true);
        nextSkidSplash=clock+.16;
      }
    }else footprints.skid(groundDirt.boots[turnPlant.foot],clock,gait.skid ?? 0);
  } else footprints.endSkid();
  if (airborne && !flight) {
    for(const [i,foot] of groundDirt.boots.entries()) footprints.plant(foot,i===1,clock,1);
    const contact=groundDirt.land(airborne.travel.x, airborne.travel.y);
    if(ponds?.impact(contact,1.24,.73))sound.splash(contact,1.23);
    else sound.landed(contact, Math.min(1, airborne.travel.length()/12));
  }
  const galeSpin = cutting && whirlwind.active ? whirlwind.direction * whirlwind.weight : 0;
  if (cutting) {
    hero.bladeHeel.updateWorldMatrix(true, false);
    currentBladeHeel.copy(hero.bladeHeel.matrixWorld);
    if (whirlwind.active && !ownedRewards.has("grafted-point")) {
      previousBladeHeel.scale(whirlwindBladeScale);
      currentBladeHeel.scale(whirlwindBladeScale);
    }
    bladePath.trace(previousBladeHeel, currentBladeHeel, contactInterval, dt, traceBladeStep);
  }
  if (wounds.size) finishWounds(dt, !cutting || contactInterval.y < 1);
  if (whirlwind.active && whirlwind.finished) stopWhirlwind(true);
  wind.updatePoints(dt, cutting && !galeSpin, bladeFinish.c, bladeFinish.b);
  galeWind.updatePoints(dt, galeSpin !== 0, bladeFinish.c, bladeFinish.b, 1.42 * Math.abs(galeSpin));
  const breeze = T.MathUtils.smoothstep(stride, 0.76, 1);
  const boostedWake=winged && !airborne && !gait.plant
    ? T.MathUtils.smootherstep(speed,sprintSpeed*1.06,wingedSprintSpeed) : 0;
  if(boostedWake){
    const dx=velocity.x/speed,dz=velocity.y/speed;
    const sway=.035*Math.sin(gait.phase);
    windLeft.set(player.x-.23*dz-.16*dx,groundY+.30+sway,player.z+.23*dx-.16*dz);
    windRight.set(player.x+.23*dz-.16*dx,groundY+.30-sway,player.z-.23*dx-.16*dz);
  }
  bootWind.updatePoints(dt,boostedWake>0,windLeft,windRight,boostedWake*1.32);
  sprintWind.update(
    dt,
    breeze > 0,
    shoulders[0],
    shoulders[1],
    (.78+.45*boostedWake)*breeze,
  );
}
function packFighter() {
  return {hero,player,rageSteam,fighterTorso,healing,fighterBlood,groundDirt,slamWave,fairy,playerBeforeStep,observedPlayerVelocity,
    strokeAim,gait,entryVelocity,slashSteps,cloak,whirlwind,attackCircle,cutLungeVelocity,gemFlash,enemyBloodReceiver,
    bossBloodReceiver,bossHeadsHit,jostledHeads,waveStruck,skidApproach,bladeTurn,bladePath,contactInterval,wounds,wind,galeWind,
    bootWind,sprintWind,shoulders,struck,bombs,ownedRewards,motion,velocity,bladeStart,bladeFinish,pilot,
    health,swing,side,cameraYaw,spinStart,spinTravel,returnOnCatch,unwinding,leavingFollowThrough,aimAngle,hurt,stride,
    attackTime,attack,nextSkidSplash,pistol,brushingBoss,bossHit,equippedGloves,equippedArmbands,berserker,bombCast,equippedGem,
    equippedCloak,equippedBoots,reward,pickup,flight,slamUntil,lastLeap,forwardLanding,backLanding,backLead,nextLeap,
    invincibleUntil,slamImpact,rebound,turnPlant,knockdown,stagger,skidGrassContact,downed,revival,
    camera,bossCamera,cameraTarget,sprintView,bossView,keeperReturnTime,pairView,strikeNumber,rewardStage,giftOwed,struckAt,wardrobe,livery};
}
type Fighter = ReturnType<typeof packFighter>;
function loadFighter(f: Fighter) {
  ({hero,player,rageSteam,fighterTorso,healing,fighterBlood,groundDirt,slamWave,fairy,playerBeforeStep,observedPlayerVelocity,
    strokeAim,gait,entryVelocity,slashSteps,cloak,whirlwind,attackCircle,cutLungeVelocity,gemFlash,enemyBloodReceiver,
    bossBloodReceiver,bossHeadsHit,jostledHeads,waveStruck,skidApproach,bladeTurn,bladePath,contactInterval,wounds,wind,galeWind,
    bootWind,sprintWind,shoulders,struck,bombs,ownedRewards,motion,velocity,bladeStart,bladeFinish,pilot,
    health,swing,side,cameraYaw,spinStart,spinTravel,returnOnCatch,unwinding,leavingFollowThrough,aimAngle,hurt,stride,
    attackTime,attack,nextSkidSplash,pistol,brushingBoss,bossHit,equippedGloves,equippedArmbands,berserker,bombCast,equippedGem,
    equippedCloak,equippedBoots,reward,pickup,flight,slamUntil,lastLeap,forwardLanding,backLanding,backLead,nextLeap,
    invincibleUntil,slamImpact,rebound,turnPlant,knockdown,stagger,skidGrassContact,downed,revival,
    camera,bossCamera,cameraTarget,sprintView,bossView,keeperReturnTime,pairView,strikeNumber,rewardStage,giftOwed,struckAt,wardrobe,livery} = f);
}
// The fighter whose state is not loaded right now. Undefined when playing alone.
let bench: Fighter | undefined;
function asFighter<R>(who: Seat, act: () => R): R {
  if (who === seat || !bench) return act();
  const before = seat;
  const swap = (to: Seat) => { const out = packFighter(); loadFighter(bench!); bench = out; seat = to; };
  swap(who);
  try { return act(); } finally { swap(before); }
}
function eachFighter(act: () => void) {
  act();
  if (bench) asFighter(seat ? 0 : 1, act);
}
const otherSeat = (): Seat => seat ? 0 : 1;
const standing = (f: Pick<Fighter, "health" | "downed"> | undefined) => !!f && f.health > 0 && !f.downed;
const anyoneStanding = () => (health > 0 && !downed) || standing(bench);
const sharingGifts = () => !!reward || !!bench?.reward;
type HeroHit = { strength:number; direction?:T.Vector2; weight?:StaggerImpact; staggers?:boolean };
function hurtHero(damage:number,source:T.Object3D,{strength,direction,weight,staggers=true}:HeroHit){
  if(health===0 || clock<invincibleUntil || knockdown?.rolling || gathering)return false;
  healing.finish();
  struckAt=clock;
  const before=health;
  setHealth(Math.max(0, health - damage * incomingDamageScale), source);
  if(ponds && health<before && player.y<.3)ponds.bleed(player,.046,.032);
  if(meadow?.root.visible && health<before){
    const travel=direction ? new T.Vector3(direction.x,0,direction.y) : player.clone().sub(source.position);
    meadow.grid.stain(player.clone().setY(player.y+1),travel.normalize(),clock,health===0);
  }
  if(health>0)berserker?.takeHit(clock,before-health);
  if(!seat){
    sound.hurt(!!weight, !!weight?.launch);
    flash=.8;shake=Math.max(shake,weight ? .21 : .12);
  }
  // While the partner still stands, a fall is not the end of the run.
  if(health===0 && bench){
    if(standing(bench) || seat){
      downed=true;revival=0;
      if(seat && standing(bench))dialogue.say(fairyWords.partnerDown);
    }
  }
  // Resolve any contact the sword already made before it leaves the fighter's hands.
  if (health === 0 && wounds.size) finishWounds(0,true);
  if(staggers || health===0) receiveImpact(source.position,source.rotation.y,strength,direction,weight);
  hud();
  if(health===0 && !anyoneStanding()){
    if(soloRun())forgetRun();
    // The end is told from the local fighter's side, even if their partner fell last.
    if(seat)asFighter(0,()=>{
      downed=false;
      giveIn(new T.Vector2(Math.sin(hero.root.rotation.y),Math.cos(hero.root.rotation.y)),{speed:.15,lift:.2,spin:.1});
    });
    ui("dying");dialogue.clear();el("impact").style.opacity="0";
  }
  return true;
}
// Attack volumes resolve first. A body check can displace the fighter during
// a dodge or stagger, while the ram and jaws retain their own hit reactions.
function resolveMovingBoss(actor: Chimera, dt: number) {
  if (knockdown) {
    knockdown.separateFrom(actor.solid);
    return;
  }
  if (brushingBoss === actor && !actor.solid.touching(player, .10)) brushingBoss = undefined;
  const hit = actor.solid.separate(player);
  if (!hit) return;
  trees.slide(player, .24);
  if (dt <= 0 || brushingBoss === actor || stagger?.heavy || stagger?.obstacle) return;
  const surface = hit.surfaceTravel.multiplyScalar(1 / dt);
  const relative = velocity.clone().sub(surface);
  const obstacle = ObstacleStumble.fromImpact(relative, hit.normal, hit.radius, motion, surface);
  if (!obstacle) return;
  brushingBoss = actor;
  sound.bump(false, obstacle.strength);
  startObstacleCatch(obstacle, hit.normal, !!flight);
  if (flight) {
    flight.travel.copy(velocity);
  }
}

function acidHit(source:T.Object3D, travel:T.Vector3, damage:number, staggers:boolean, struck:0|1) {
  const direction=new T.Vector2(travel.x,travel.z).normalize();
  return asFighter(struck ? otherSeat() : seat,()=>
    hurtHero(damage,source,{strength:1,direction,staggers,weight:staggers ? heavyAttacks.acid : undefined}));
}
const projectileBlock = trees.projectileContact.bind(trees);
function projectileImpact(kind:"fighter"|"tree"|"ground",mesh:T.Mesh,travel:T.Vector3,damage:number,projectile:ProjectileKind,splashDamage:number,
  struck:0|1,partnerSplash:number) {
  const arrow=projectile==="greatarrow";
  if (kind==="fighter") {
    const direction=new T.Vector2(travel.x,travel.z).normalize();
    asFighter(struck ? otherSeat() : seat,()=>{
      if (arrow) {
        const weight=greatarrowImpact(!knockdown && player.y>0);
        hurtHero(damage,mesh,{strength:1.1,direction,weight});
      } else hurtHero(damage,mesh,{strength:.50,direction,staggers:false});
    });
    return;
  }
  if (kind==="ground") {
    groundDirt.projectileImpact(mesh.position,travel,arrow);
    if(ponds?.impact(mesh.position,arrow ? 1.15 : .5,arrow ? .72 : .29))sound.splash(mesh.position,arrow ? 1 : .42);
  }
  if (arrow && kind==="ground") {
    footprints.divot(mesh.position,clock,.58);
    sound.slam(mesh.position);
    if (splashDamage>0) hurtHero(splashDamage,mesh,{strength:.64});
    if (partnerSplash>0) asFighter(otherSeat(),()=>hurtHero(partnerSplash,mesh,{strength:.64}));
  } else if (arrow) sound.arrowHit(mesh.position);
  else sound.stoneImpact(mesh.position,kind==="tree");
}
// A tall bowman entering from the far edge of a phone screen can reach
// melee distance before its hands come into view. Work around the fighter
// toward the clearer side of the screen while preserving a shooting lane.
const laneMotion=new T.Vector2();
function archerLane(px:number,pz:number,distance:number,side:number) {
  const bearing=Math.atan2(pz,px);
  let best=Infinity, turn=0;
  let chosenRadius:number=greatbow.preferredRange;
  for (const radius of [greatbow.preferredRange,6.3,4.5]) {
    for (let i=0;i<16;i++) {
      // Anchor candidates to the camera. Rotating a symmetric set of samples
      // with the approaching archer can make its chosen flank flip each step.
      const a=i*Math.PI/8-cameraYaw;
      const offset=delta(bearing,a);
      rangedScreen.set(player.x+radius*Math.cos(a),2.7,player.z+radius*Math.sin(a)).project(camera);
      const border=Math.max(Math.abs(rangedScreen.x)/.87,Math.abs(rangedScreen.y)/.74);
      const preference=offset*side<0 ? .05 : 0;
      const cost=12*Math.max(0,border-.90)+.10*(greatbow.preferredRange-radius)+.32*Math.abs(offset)+preference;
      if (cost<best) {best=cost;chosenRadius=radius;turn=offset;}
    }
  }
  const radial=T.MathUtils.clamp((chosenRadius-distance)*.9,-1,1);
  const tangent=T.MathUtils.clamp(turn*2,-1,1);
  return laneMotion.set((px*radial-pz*tangent)/distance,(pz*radial+px*tangent)/distance);
}

function finishBossEncounter(position:T.Vector3) {
  lastBossDefeated=elder ? "centipede" : "chimera";
  if(!defeatedBosses.has(lastBossDefeated)){
    defeatedBosses.add(lastBossDefeated);
    spawnBag.length=0;
  }
  // Pick the site now so the camera can settle there before the first tremor.
  if(anyoneStanding())checkpoint("reward");
  eachFighter(()=>{
    // A fallen fighter meets the keeper once their partner has revived them.
    if(downed){giftOwed=position.clone();return;}
    healing.start(health,maxHealth,"boss");
    if(health>0)beginReward(position);
  });
}
function updateElder(actor:CentipedeBoss,dt:number) {
  if(actor.burstPending)sound.updateCentipedeDeath(actor.bodies[0].head.mouth,actor.bodies[0].defeat);
  // Its brood hunts one fighter at a time. Either can be caught by a strike.
  const prey=bossPrey(actor.bodies.some(b=>!!b.attack),actor.bodies[0].front.pos);
  asFighter(prey,()=>{
    const partner=standing(bench) ? bench!.player : undefined;
    const hit=actor.update(dt,player,health>0 && !actor.dead,partner);
    if(hit)asFighter(hit.struck ? otherSeat() : seat,()=>
      hurtHero(hit.damage,hit.source,{strength:1.12,direction:hit.direction,weight:hit.weight}));
  });
  eachFighter(()=>{
    if(health>0 && !knockdown && actor.separate(player))trees.slide(player,.24);
  });
  if(!actor.dead || actor.burstPending)return;
  // Let the spray open up before the camera and fairy move to the reward.
  const waitingForVictory=elderEncounterActive();
  elderBurstAge+=dt;
  if(anyoneStanding() && waitingForVictory && elderBurstAge>=elderVictoryDelay) {
    dialogue.say(fairyWords.elderVictory);
    finishBossEncounter(actor.deathPosition);
  }
  if(elderBurstAge>1.4) {
    actor.dispose();
    elder=undefined;
  }
}
const meleeBefore=Array.from({length:bestiary[1].tailSegments},()=>new T.Vector3());
const meleeAfter=meleeBefore.map(()=>new T.Vector3());

function aimMelee(e:Enemy,dt:number) {
  const form=e.fig.form, species=bestiary[form], beat=strikeBeat(form,e.cycle);
  const bull=form===0;
  const steering=beat.phase>=species.releaseAt;
  // Commit to a line as the feet set. A sidestep during the visible
  // windup can evade the rush, even before a leaper leaves the ground.
  if(beat.beat===0 && !steering && e.cycle>=meleeTiming[form].plant)return;
  if(steering && (!bull || beat.phase>.59))return;
  const remaining=(species.contactAt-beat.phase)*species.attackTime*beat.span;
  const maxLead=bull ? 3.8 : form===3 ? 3 : 2.25;
  const lead=Math.min(remaining+.07,maxLead/Math.max(1,observedPlayerVelocity.length()));
  const p=e.fig.root.position;
  const dx=player.x-p.x+lead*observedPlayerVelocity.x;
  const dz=player.z-p.z+lead*observedPlayerVelocity.y;
  const yaw=angle(dx,dz)+(form===1 ? e.attackSide*.32 : 0);
  const turn=(steering ? .85 : bull ? 4 : 8)*dt;
  e.fig.root.rotation.y+=T.MathUtils.clamp(delta(e.fig.root.rotation.y,yaw),-turn,turn);
  if(steering)return;
  const reach=Math.hypot(dx,dz)-meleeAttacks[form].reach;
  const distance=bull ? Math.max(4.5,reach*1.8) : reach*(form===4 ? 1.1 : 1.28);
  e.attackDistance=T.MathUtils.clamp(distance,.12,species.lunge)*beat.count;
}

function updateEnemies(dt: number) {
  if(boss){
    if (fatalBossCut) {
      fatalBossCut.age += dt;
      if (fatalBossCut.age >= .085 || (!whirlwind.active && (swing < 0 || unwinding || swing >= (gait.special ? cutEnd : slashArc.end)))) {
        finishBossEncounter(boss.root.position);
        addCorpse(boss.createCorpse(scene,fatalBossCut.blow,fatalBossCut.mesh,fatalBossCut.pulse,fallMotion(boss)), bossBloodReceiver);
        fatalBossCut=undefined;
        boss=undefined;
      }
      return;
    }
    asFighter(bossPrey(boss.committed,boss.root.position),()=>fightChimera(boss!,dt));
    poseHistory.sample(boss,dt);
    return;
  }
  const arrowLead=fixture?.id==="jackal" ? fixtureAimLead : greatbow.aimLead;
  for (const e of [...enemies]) asFighter(huntedBy(e), () => updateEnemy(e, dt, arrowLead));
}
let chimeraPrey: Seat = 0, preyHeld = 0;
function bossPrey(committed: boolean, at: T.Vector3): Seat {
  if (!bench) return seat;
  const there = otherSeat(), mine = health > 0 && !downed, theirs = standing(bench);
  if (mine !== theirs) return chimeraPrey = mine ? seat : there;
  if (!committed && clock > preyHeld) {
    const near = player.distanceTo(at) <= bench.player.distanceTo(at) ? seat : there;
    // Change its mind only every few seconds, so one fighter can draw it off.
    if (near !== chimeraPrey) preyHeld = clock + 5;
    chimeraPrey = near;
  }
  return chimeraPrey;
}
function fightChimera(boss: Chimera, dt: number) {
    const posture=whirlwind.active ? "cut" : swing<0 ? "idle" : unwinding || swing>=cutEnd ? "recovery" : swing<cutStart ? "windup" : "cut";
    boss.solid.capturePose();
    const hit=boss.update(dt,player,posture,hero.root.rotation.y,health>0);
    if(hit)hurtHero(hit.damage,boss.root,{strength:1.15,direction:hit.direction,weight:hit.impact});
    if(bench)asFighter(otherSeat(),()=>{
      const caught=boss.catchPartner(player);
      if(caught)hurtHero(caught.damage,boss.root,{strength:1.15,direction:caught.direction,weight:caught.impact});
    });
    eachFighter(()=>{
      if (health > 0 && !boss.dead) resolveMovingBoss(boss, dt);
      else if (knockdown && !knockdown.torsoAtRest && !boss.dead) knockdown.separateFrom(boss.solid);
    });
}
// Go for the nearer fighter, but don't turn back and forth between two at
// a similar distance. An attack in progress is always finished.
function huntedBy(e: Enemy): Seat {
  if (!bench) return e.prey = undefined, seat;
  const p = e.fig.root.position, here = seat, there = otherSeat();
  const mine = health > 0 && !downed, theirs = standing(bench);
  if (e.prey === undefined || (e.prey === here ? !mine && theirs : !theirs && mine)) {
    e.prey = !theirs || (mine && player.distanceToSquared(p) <= bench.player.distanceToSquared(p)) ? here : there;
  } else if (mine && theirs && e.cycle < 0) {
    const current = (e.prey === here ? player : bench.player).distanceTo(p);
    const other = (e.prey === here ? bench.player : player).distanceTo(p);
    if (other < .62 * current - .4) e.prey = e.prey === here ? there : here;
  }
  return e.prey;
}
function updateEnemy(e: Enemy, dt: number, arrowLead: number) {
  const p = e.fig.root.position,
    dx = player.x - p.x,
    dz = player.z - p.z,
    d = Math.max(0.01, Math.hypot(dx, dz));
  if ((verticalAimStudy() && !liveTargets()) || (pistolStudy() && clock<ranksHoldUntil && !e.stagger)) {
    e.fig.throwPhase = e.cycle;
    e.fig.animate(clock + e.phase, 0, e.cycle, e.attackSide, 0);
    poseHistory.sample(e.fig, dt);
    return;
  }
  if (d > 35) {
    sound.endEnemyWindup(p);
    e.fig.dispose();
    enemies.splice(enemies.indexOf(e), 1);
    queued++;
    return;
  }
  const lastX = p.x,
    lastZ = p.z;
  let distance = 0;
  const beak = e.fig.acidMouth;
  const bull = e.fig.form===0;
  let brakePlant=false;
  let acidStart = 0, acidEnd = 0;
  let releaseShot = false;
  let stampContact = false;
  let slapContact = false;
  let meleeSide=0, tailStrike=false;
  const archer=e.fig.archer;
  e.timer -= dt;
  e.voiceIn-=dt;
  // Leave room for each stalking call before the next attack cue.
  const canCall=beak ? d<13 && (e.timer>1 || d>vultureSpit.range+2.5)
    : archer ? d<17 && (e.timer>1 || d>greatbow.range) : d<(bull ? 12 : 17);
  if(e.voiceIn<=0 && e.cycle<0 && !e.stagger && canCall && health>0){
    if(beak)sound.vultureCall(p,beak,"Stalk");
    else if(bull)sound.bullCall(p,e.fig.voiceHead,"Stalk");
    else if(archer)sound.jackalCall(p,e.fig.voiceHead,"Stalk");
    else sound.beast(e.fig.form,false,p);
    e.voiceIn=3.6+chance()*4.8;
  }
  if (e.stagger) {
    const hit = e.stagger,
      prev = hit.age / hit.duration;
    hit.age = Math.min(hit.duration, hit.age + dt);
    const phase = hit.age / hit.duration;
    const slide = hit.distance * ((1 - prev) ** 3 - (1 - phase) ** 3);
    move(e.fig, hit.direction.x * slide, hit.direction.y * slide);
    e.fig.recoil!.phase = phase;
    if (phase >= 1) {
      e.stagger = undefined;
      e.fig.recoil = undefined;
    }
  } else {
    if (e.cycle < 0 && health === 0) {
      // The killer finishes its committed motion. An idle pack stays downrange.
      e.pursuit = 0;
    } else if (e.cycle < 0) {
      const species = bestiary[e.fig.form];
      const monkey = e.fig.form===monkeyForm;
      const choice = beak ? "spit" : archer ? jackalAttack(d,e.lastJackalMelee) : monkey ? monkeyAttack(d) : undefined;
      const ranged = beak ? vultureSpit : archer ? greatbow : monkey ? monkeyThrow : undefined;
      // Approach from off screen before throwing, especially on narrow phone displays.
      if (ranged) {
        rangedScreen.copy(p).y+=archer ? 2.7 : beak ? 1.8 : .9;
        rangedScreen.project(camera);
      }
      const visible = !ranged || (Math.abs(rangedScreen.x)<.87 && Math.abs(rangedScreen.y)<.74 && Math.abs(rangedScreen.z)<1);
      const range = beak ? vultureSpit.range : archer ? greatbow.range : monkey ? monkeyThrow.throwRange
        : meleeAttacks[e.fig.form].range;
      const occupied =
        enemies.filter((other) => other !== e && other.cycle >= 0 && other.prey === e.prey).length >=
        2;
      const close = visible && d < range + 1.4;
      // The smaller hunters give an active sword cut room, then punish its recovery.
      const evading =
        (e.fig.form === 3 || e.fig.form === 4) &&
        (whirlwind.active || (swing >= 0 && swing < cutEnd)) &&
        d < 3.15;
      if (close) face(e.fig, angle(dx, dz), dt * 8);
      if (
        d <= range && (visible || choice==="melee" || choice==="backhand" || choice==="stomp") &&
        !packLead && e.timer <= 0 &&
        !occupied &&
        !evading &&
        Math.abs(delta(e.fig.root.rotation.y, angle(dx, dz))) < 0.5
      ) {
        // Pick once on commitment. A heavy is always separated from the next
        // by at least one ordinary attack, even if the player interrupts it.
        if (e.fig.form===0 || e.fig.form===1) {
          if (e.ordinaryBeforeHeavy===0) {
            e.heavy = e.fig.form===0 ? heavyAttacks.horn : heavyAttacks.jaws;
            if (bull) sound.bullCall(p,e.fig.voiceHead,"Warning");
            e.ordinaryBeforeHeavy = (e.fig.form===0 ? 1 : 2) + Math.floor(chance()*2);
          } else e.ordinaryBeforeHeavy--;
        }
        if (archer && (choice==="bow" || choice==="backhand" || choice==="stomp")) {
          archer.move=choice;
          if (choice!=="bow") {
            e.lastJackalMelee=choice;
            if (choice==="backhand") e.attackDistance=T.MathUtils.clamp(d-2.05,-.60,1.65);
          }
        }
        if (choice==="spit" && beak) {
          e.heavy = heavyAttacks.acid;
          e.acidCast = {nextHit: 0, mouth: beak};
          sound.vultureCall(p,beak,"Attack");
        }
        if (choice==="throw" || choice==="bow" || choice==="spit") {
          e.aimPoint = player.clone();
          if (choice==="throw") e.aimPoint.y += .95;
        }
        e.cycle = 0;
        e.attackSide *= -1;
        e.hit = false;
      } else {
        let vx = dx / d,
          vz = dz / d;
        if (close) {
          // Work around the player while a packmate has the opening. After
          // striking, back out far enough to make another running approach.
          const radial = evading
            ? -1
            : T.MathUtils.clamp((d - (ranged?.preferredRange ?? range*.78))*.95,-1,1);
          const flank =
            e.attackSide *
            (archer ? .32 : e.fig.form === 0 ? 0.3 : e.fig.form === 4 ? 1 : 0.72);
          vx = (dx * radial - dz * flank) / d;
          vz = (dz * radial + dx * flank) / d;
        }
        if (archer && visible && choice==="bow" && !occupied) {
          // Circle to the next firing position and ease onto the lead paw
          // before the draw. The gait is driven by the actual distance moved.
          const travel=T.MathUtils.smoothstep(e.timer,.16,.64);
          const flank=.76*e.attackSide*travel;
          const approach=T.MathUtils.clamp((d-greatbow.preferredRange)*.35,-.38,.38)*travel;
          vx=(dx*approach-dz*flank)/d;
          vz=(dz*approach+dx*flank)/d;
        } else if (archer && !visible && d>greatbow.meleeRange && d<greatbow.range) {
          const lane=archerLane(-dx,-dz,d,e.attackSide);
          vx=lane.x; vz=lane.y;
        }
        if (!evading && (e.fig.form===3 || (e.fig.form===4 && e.attackSide>0))) {
          const ahead=Math.min(.72,4/Math.max(1,observedPlayerVelocity.length()));
          const x=dx+observedPlayerVelocity.x*ahead, z=dz+observedPlayerVelocity.y*ahead;
          const blend=T.MathUtils.smoothstep(d,range*.65,range+2)*T.MathUtils.smoothstep(observedPlayerVelocity.length(),.5,3);
          const length=Math.max(.1,Math.hypot(x,z));
          vx=T.MathUtils.lerp(vx,x/length,blend);
          vz=T.MathUtils.lerp(vz,z/length,blend);
        }
        for (const other of enemies) {
          if (other === e) continue;
          const q = other.fig.root.position,
            ax = p.x - q.x,
            az = p.z - q.z,
            gap = Math.max(0.025, Math.hypot(ax, az));
          const spacing = 0.65 * (species.size + other.fig.root.scale.x);
          if (gap < spacing) {
            vx += (ax / gap) * (spacing - gap) * 2;
            vz += (az / gap) * (spacing - gap) * 2;
          }
        }
        e.pursuit = T.MathUtils.damp(e.pursuit, e.pace, 4, dt);
        const step = (e.pursuit * dt) / Math.max(1, Math.hypot(vx, vz)),
          bx = p.x,
          bz = p.z;
        move(e.fig, vx * step, vz * step);
        if (Math.hypot(bx - p.x, bz - p.z) < step * 0.2)
          move(e.fig, -vz * step, vx * step);
        distance = Math.hypot(p.x - bx, p.z - bz);
        if (!close && distance > 0.0001)
          face(e.fig, angle(p.x - bx, p.z - bz), dt * 8);
      }
    } else if (beak && e.aimPoint) {
      const previous=e.cycle;
      e.cycle=Math.min(1,advanceAttack(previous,dt,vultureSpit.duration,vultureSpit.release,e.heavy));
      acidStart=acidReleased(previous);
      acidEnd=acidReleased(e.cycle);
      if(previous<vultureSpit.release) {
        e.aimPoint.copy(player).y+=.86;
        face(e.fig,angle(dx,dz),dt*8);
      } else if(acidStart<vultureSpit.count) {
        beak.getWorldPosition(shotOrigin);
        trackAcid(e.aimPoint,p,shotOrigin,player,observedPlayerVelocity,dt);
      }
      e.fig.spitYaw=delta(e.fig.root.rotation.y,angle(e.aimPoint.x-p.x,e.aimPoint.z-p.z));
      if(e.cycle>=1) {
        sound.endEnemyWindup(p);
        e.cycle=-1;
        e.aimPoint=undefined;
        e.acidCast=undefined;
        e.heavy=undefined;
        e.timer=(1.25+chance()*.65)*1.3;
      }
    } else if (e.aimPoint) {
      const previous=e.cycle, shot=archer ? greatbow : monkeyThrow;
      e.cycle=Math.min(1,advanceAttack(previous,dt,shot.duration,shot.release));
      if (previous < shot.aimLock) {
        if (archer) {
          archer.releaseTip.getWorldPosition(shotOrigin);
          trackGreatarrow(e.aimPoint,shotOrigin,player,observedPlayerVelocity,e.cycle,arrowLead,flight?.arc);
        } else {
          e.aimPoint.copy(player).y+=.95;
        }
        face(e.fig,angle(e.aimPoint.x-p.x,e.aimPoint.z-p.z),dt*(archer ? 4.5 : 9));
      }
      if (e.cycle < (archer ? greatbow.meleeCancelUntil : .30) && d < shot.meleeRange) {
        e.cycle=-1; e.aimPoint=undefined; e.timer=.08;
        if (archer) archer.move=undefined;
      } else if (previous < shot.release && e.cycle >= shot.release) {
        releaseShot=true;
      } else if (e.cycle >= 1) {
        e.cycle=-1; e.aimPoint=undefined; e.timer=1.3+chance()*.85;
        if (archer) archer.move=undefined;
      }
    } else if (archer && (archer.move==="stomp" || archer.move==="backhand")) {
      const moveType=archer.move, timing=jackalMelee[moveType], previous=e.cycle;
      archer.fist.getWorldPosition(previousFist);
      e.cycle=Math.min(1,advanceAttack(previous,dt,timing.duration,timing.release));
      if (previous<.42) face(e.fig,angle(dx,dz),dt*6);
      const travel=moveType==="stomp" ? .42 : e.attackDistance;
      const step=travel*(travel<0
        ? T.MathUtils.smootherstep(e.cycle,.03,.32)-T.MathUtils.smootherstep(previous,.03,.32)
        : jackalMeleeTravel(moveType,e.cycle)-jackalMeleeTravel(moveType,previous));
      const yaw=e.fig.root.rotation.y;
      move(e.fig,-Math.sin(yaw)*step,-Math.cos(yaw)*step);
      const cry=moveType==="stomp" ? .245 : .38;
      if(previous<cry && e.cycle>=cry)sound.jackalCall(p,e.fig.voiceHead,moveType==="stomp" ? "Stomp" : "Attack");
      stampContact=moveType==="stomp" && previous<timing.contact && e.cycle>=timing.contact;
      slapContact=moveType==="backhand" && e.cycle>=.47 && previous<=.75 && !e.hit;
      if (e.cycle>=1) {archer.move=undefined;e.cycle=-1;e.timer=.78+chance()*.55;}
    } else {
      const last = e.cycle;
      const species = bestiary[e.fig.form];
      const phase=advanceMelee(e.fig.form,last,dt,e.heavy?.windupExtra);
      const {release}=meleeTiming[e.fig.form];
      aimMelee(e,last<release ? dt : (phase-last)*species.attackTime);
      e.cycle=phase;
      if(last<release && e.cycle>=release){
        if(bull)sound.bullCall(p,e.fig.voiceHead,e.heavy ? "Charge" : "Attack");
        else sound.beast(e.fig.form,true,p,!!e.heavy);
        e.voiceIn=3.2+chance()*3;
      }
      if(bull){
        // The bull switches from strides to two posed braking steps.
        const firstPlant=(species.contactAt+1)/2;
        brakePlant=(last<firstPlant && e.cycle>=firstPlant) || e.cycle>=1;
      }
      const beat = strikeBeat(e.fig.form, e.cycle),
        previous = strikeBeat(e.fig.form, last);
      if (beat.beat !== previous.beat) e.hit = false;
      tailStrike=e.fig.form===1 && beat.phase>=.65;
      if(tailStrike && previous.phase<.65)e.hit=false;
      const open=tailStrike ? .65 : meleeAttacks[e.fig.form].open;
      const close=tailStrike ? .91 : species.recoverAt+.025;
      if(!e.hit && beat.phase>=open && previous.phase<close) {
        meleeSide=beat.beat%2 ? -e.attackSide : e.attackSide;
        e.fig.meleePoints(meleeBefore,meleeSide,tailStrike);
      }
      const surge =
        e.attackDistance *
        (attackTravel(e.fig.form, e.cycle) - attackTravel(e.fig.form, last));
      const yaw = e.fig.root.rotation.y;
      if(surge>0)move(e.fig, -Math.sin(yaw) * surge, -Math.cos(yaw) * surge);
      if(ponds && last<species.contactAt && e.cycle>=species.contactAt &&
        ponds.impact(p,.82*species.size,.5*species.size)){
        groundDirt.pawContact(p,"land",yaw,5);
        sound.splash(p,.74*species.size);
      }
      if (e.cycle >= 1) {
        e.cycle = -1;
        e.heavy = undefined;
        e.timer = 1.05 + chance() * 0.95;
      }
    }
  }
  if (dt > 0) e.velocity.set((p.x - lastX) / dt, 0, (p.z - lastZ) / dt);
  if (!distance) e.pursuit = T.MathUtils.damp(e.pursuit, 0, 12, dt);
  const yaw = e.fig.root.rotation.y;
  if (e.cycle >= 0) distance = Math.hypot(p.x - lastX, p.z - lastZ);
  const localX =
    distance > 0
      ? ((p.x - lastX) * Math.cos(yaw) - (p.z - lastZ) * Math.sin(yaw)) /
        distance
      : 0;
  const forward =
    distance > 0
      ? (-(p.x - lastX) * Math.sin(yaw) - (p.z - lastZ) * Math.cos(yaw)) /
        distance
      : 1;
  const lastStep=bull || meadow ? e.fig.stepCount : 0;
  const airborneAttack=e.cycle>=0 && !e.aimPoint && (e.fig.form===2 || e.fig.form===3 || e.fig.form===monkeyForm);
  e.fig.advanceBeastFeet(airborneAttack ? 0 : distance, dt, localX, forward);
  if(meadow?.root.visible && !airborneAttack){
    const size=e.fig.root.scale.x;
    const contact=meadow.grid.press(p,e.velocity.x,e.velocity.z,.38+.44*size,.77+.18*size,clock);
    if(e.fig.stepCount!==lastStep && distance>0 && d<15){
      if(ponds?.impact(p,.39*size,.31*size,-e.velocity.x,-e.velocity.z)){
        groundDirt.pawContact(p,"step",e.fig.root.rotation.y,e.velocity.length());
        sound.splash(p,.26*size);
      }else sound.brushGrass(p,contact,e.velocity.length()/sprintSpeed,true);
    }
  }
  if(bull && !e.stagger && d<17){
    if(brakePlant)sound.bullHoof(p,e.cycle<0 ? .58 : 1);
    else if(e.fig.stepCount!==lastStep && e.cycle<bestiary[0].contactAt)
      sound.bullHoof(p,e.cycle<0 ? .18 : .83);
  }
  e.fig.heavyLoad = !!e.heavy;
  if (archer) {
    archer.aim=e.aimPoint;
    sound.updateBowDraw(p,e.fig.voiceHead,archer.move==="bow" ? e.cycle : -1);
  }
  e.fig.throwPhase = !archer && e.aimPoint ? e.cycle : -1;
  if(beak || bull || archer)e.fig.callGape=T.MathUtils.damp(e.fig.callGape,sound.callGape(p),24,dt);
  e.fig.animate(clock + e.phase, 0, e.cycle, e.attackSide, 0);
  e.fig.gaze?.track(player,dt);
  poseHistory.sample(e.fig,dt);
  if(meleeSide) {
    const attack=meleeAttacks[e.fig.form];
    const count=e.fig.meleePoints(meleeAfter,meleeSide,tailStrike);
    // A swing meant for one fighter can catch both.
    eachFighter(()=>{
      for(let i=0;i<count;i++) {
        const radius=tailStrike ? .28-.015*i : attack.radius;
        if(fighterContact(meleeBefore[i],meleeAfter[i],playerBeforeStep,player,radius)>1)continue;
        e.hit=true;
        hurtHero(e.damage,e.fig.root,{strength:attack.strength,weight:tailStrike ? undefined : e.heavy});
        break;
      }
    });
  }
  if (acidEnd>acidStart && beak && e.aimPoint && e.acidCast) {
    if (!vultureAcid.mesh.parent) scene.add(vultureAcid.mesh);
    beak.getWorldPosition(shotOrigin);
    sound.updateAcidSpray(p,beak,acidStart*vultureSpit.interval);
    for(let i=acidStart;i<acidEnd;i++) vultureAcid.emit(shotOrigin,e.aimPoint,e.acidCast,e.damage,i);
  }
  if (stampContact && archer) {
    archer.stampingFoot.getWorldPosition(meleePoint);
    meleePoint.y=groundY;
    sound.stomp(meleePoint);
    const radius=jackalMelee.stomp.radius;
    if(ponds?.impact(meleePoint,1.4,.94))sound.splash(meleePoint,1.15);
    groundDirt.slam(meleePoint,radius);
    const distance=Math.hypot(meleePoint.x-player.x,meleePoint.z-player.z);
    shake=Math.max(shake,.13*Math.max(0,1-distance/5));
    eachFighter(()=>{
      const direction=new T.Vector2(player.x-meleePoint.x,player.z-meleePoint.z);
      if (direction.length()<radius && player.y<.68)
        hurtHero(e.damage,e.fig.root,{strength:1,direction,weight:stompStagger});
    });
  }
  if (slapContact && archer) {
    archer.fist.getWorldPosition(meleePoint);
    eachFighter(()=>{
      if (fighterContact(previousFist,meleePoint,playerBeforeStep,player,.31)>1) return;
      e.hit=true;
      const dir=new T.Vector2(meleePoint.x-previousFist.x,meleePoint.z-previousFist.z).normalize();
      hurtHero(Math.round(e.damage*.78),e.fig.root,{strength:.85,direction:dir});
    });
  }
  if (releaseShot && e.aimPoint && archer) {
    archer.releaseTip.getWorldPosition(shotOrigin);
    enemyProjectiles.shootArrow(shotOrigin,e.aimPoint,Math.round(e.damage*greatbow.damageMultiplier));
    sound.bowLoose(p);
  } else if (releaseShot && e.aimPoint && e.fig.handStone) {
    e.fig.handStone.getWorldPosition(shotOrigin);
    e.fig.handStone.getWorldQuaternion(rockOrientation);
    enemyProjectiles.throwRock(shotOrigin,e.aimPoint,e.damage,rockOrientation);
    sound.stoneThrow(p);
  }
}
function prepareHeat() {
  const heat = resolve.heat;
  heat.begin();
  if (mode==="dead" || mode==="dying") return;
  rageSteam.heat(heat,clock);
  // The halo snaps back outward and bends the view as a fighter wakes.
  const woke=(clock-wokeAt)/.75;
  if(woke<1)heat.pulseAt(wakePoint,2.7,.06+.94*woke,.42*(1-woke));
  encounterBoss()?.emitHeat(heat);
  for (const e of enemies) {
    if (e.fig.archer?.move==="stomp" && e.fig.roarMouth) {
      heat.add(e.fig.roarMouth,.92,e.cycle/.49,(e.cycle-.49)/.17);
    }
    if (!e.heavy || e.cycle<0 || !e.fig.roarMouth) continue;
    const {releaseAt,contactAt,size}=bestiary[e.fig.form];
    heat.add(e.fig.roarMouth, .84*size,
      e.cycle/releaseAt, (e.cycle-releaseAt)/(contactAt-releaseAt));
  }
}
function advanceWave(dt: number) {
  if (verticalAimStudy()) return;
  if (fatalBossCut || elderEncounterActive() || (pondStudy() && !pondEnemies.checked)) return;
  if (packLead>0) {
    packLead=Math.max(0,packLead-dt);
    if (!packLead) announceWave();
    return;
  }
  if (gathering) return;
  if (sharingGifts()) {
    eachFighter(()=>{
      if(!reward?.finished)return;
      clearReward();
      if(!seat)hud();
    });
    if (sharingGifts()) hurryGifts(dt);
    else {
      giftDeadline=undefined;
      intermission=0;
      if (pistolStudy()) spawnPistolRanks();
      if (standardRun() && wave===1) {
        checkpoint("fight");
        spawnFirstPack();
        announceWave();
      }
    }
    return;
  }
  if (queued > 0) {
    spawnDelay -= dt;
    if (spawnDelay <= 0 && enemies.length < Math.min(9, wave + 3)) {
      if (spawn()) queued--;
      spawnDelay = 0.8;
    }
    return;
  }
  // Nobody is left behind. The next pack comes when both are on their feet.
  if (bench && (downed || bench.downed || giftOwed || bench.giftOwed)) return;
  if (enemies.length || enemyProjectiles.active || vultureAcid.active || (boss && !boss.dead)) return;
  if (dt > 0 && intermission === 0 && !isBossWave(wave)) {
    eachFighter(()=>healing.start(health, waveHealTarget(wave, health, maxHealth), "wave"));
  }
  intermission += dt;
  if (intermission > 2.8 && !healing.active && !bench?.healing.active) {
    const lead=sound.score && !isBossWave(wave) && sound.enabled && sound.volume.music && sound.volume.game
      ? sound.score.waveLead(wave,intermission) : 0;
    if (lead!==undefined) nextWave(false,lead);
  }
}
// Once one fighter has chosen, the other has half a minute before the keeper
// packs up without them.
let giftDeadline: number | undefined;
function hurryGifts(dt: number) {
  if (!bench) return;
  const waiting = (f: Pick<Fighter, "reward" | "pickup">) => !!f.reward?.selectable && !f.pickup;
  const settled = (f: Pick<Fighter, "reward" | "giftOwed" | "downed">) => !f.giftOwed && !f.downed && (!f.reward || !!f.reward.claimedItem);
  const here = { reward, pickup, giftOwed, downed };
  if (!(waiting(here) && settled(bench)) && !(waiting(bench) && settled(here))) { giftDeadline = undefined; return; }
  giftDeadline = (giftDeadline ?? 30) - dt;
  if (giftDeadline > 0) return;
  giftDeadline = undefined;
  eachFighter(() => { if (reward && !pickup) reward.withdraw(); });
}
function clearEnemies() {
  enemyProjectiles.clear();
  vultureAcid.clear();
  for (const { fig } of enemies) {
    sound.endEnemyWindup(fig.root.position);
    scene.remove(fig.root);
    fig.dispose();
  }
  enemies.length = 0;
  // A pack can be dismissed between blade contact and the end of the cut.
  eachFighter(() => {
    wounds.clear();
    struck.clear();
    waveStruck.clear();
  });
}
function plantWorld(clearing?:ReturnSite){
  ground.setSeed(terrainSeed,clearing?.area);
  game.dataset.seed=String(terrainSeed);
  ponds?.dispose();
  ponds=standardRun() || pondStudy() ? new Ponds(terrainSeed,shadows,pondStudy(),clearing) : undefined;
  sound.setPond(ponds ? pondFoley : undefined);
  if(ponds)scene.add(ponds.mesh);
  pondEnemies.checked=true;
  atmosphere.reset(terrainSeed);
  ground.setPonds(ponds?.layout.depth.bind(ponds.layout));
  trees.drySite=ponds?.layout.dryTree.bind(ponds.layout);
  trees.reset(terrainSeed,standardRun());
  eachFighter(()=>{groundDirt.wet=ponds?.wet;});
  if(clearing)meadow?.grid.reseed(terrainSeed,clearing.area);
}
function renewAtNight(shot:DawnReturn){
  // Even with a pinned seed, clear the path and lift site if the sword
  // landed in water or among the trees.
  terrainSeed=nextWorldSeed(seedOverride,terrainSeed);
  plantWorld(shot.clearing());
}
// Everything one fighter carries, wears or has started.
function stripFighter() {
  cloak.visible = !poseStudy() || stanceCloak.ariaPressed === "true";
  observedPlayerVelocity.set(0,0);
  downed=false;revival=0;struckAt=-Infinity;giftOwed=undefined;pairView=0;
  clearReward();ownedRewards.clear();
  berserker=undefined;
  rageSteam.reset();
  gait.rage=0;
  for(const band of equippedArmbands ?? [])band.visible=false;
  clearBombCast();
  bombs.reset(standardRun() ? mainBlast : fixtureBlast);
  pistol?.reset();gait.pistol=undefined;
  updatePistolRing();
  gait.bladeTurn=undefined;gait.redirect=undefined;gait.wheel=undefined;
  attackCircle.reset();whirlwind.reset();gait.whirl=undefined;gait.galeEntry=undefined;
  for(const glove of equippedGloves ?? [])glove.visible=false;
  hero.setSwordPoint(false);
  if(equippedGem)equippedGem.visible=false;
  gemFlash.value=0;
  if(equippedCloak)equippedCloak.visible=false;
  for(const boot of equippedBoots ?? []){boot.parent!.children[0].visible=true;boot.visible=false;}
  jostledHeads.clear();
  bossHit=false;
  bossHeadsHit.clear();
  if(seat)return;
  delete game.dataset.whirlwind;game.style.removeProperty("--whirl-fill");
  delete game.dataset.bombs;
  game.style.removeProperty("--bomb-fill");
  sound.setCloak(false);
  el("cloak-hint").hidden=true;
}
function standFighter(returning:boolean) {
  fighterBlood.reset();
  groundDirt.reset();
  skidGrassContact=0;
  slamWave.reset();
  flight = undefined;
  slamUntil = -Infinity;
  gait.special = undefined;
  gait.air = 0;
  gait.launchPose = undefined;
  forwardLanding = -Infinity;
  backLanding = -Infinity;
  gait.evadePose = undefined;
  lastLeap = undefined;
  gait.airKick = gait.glide = gait.landingReach = 0;
  nextLeap = 0;
  invincibleUntil = 0;
  slamImpact = false;
  rebound = false;
  healing.finish();
  setHealth(maxHealth);
  swing = -1;
  side = 1;
  spinTravel = 0;
  gait.spin = 0;
  gait.slash = undefined;
  gait.strideScale = 1;
  unwinding = false;
  leavingFollowThrough = false;
  hurt = 0;
  knockdown = undefined;
  stagger = undefined;
  gait.impact = undefined;
  stride = 0;
  cameraYaw = ridingStudy() ? .48 : 0;
  velocity.set(0, 0);
  releaseTurnPlant();
  gait.plant = undefined;
  Object.assign(gait, {
    phase: 0,
    lean: 0,
    bank: 0,
    travelAngle: 0,
    carry: 0,
    brace: 0,
  });
  if(returning && dawn){
    cameraYaw=dawn.yaw;
    player.copy(dawn.stand).addScaledVector(dawn.back,approachDistance);
  }
  else if(pondStudy())player.set(8,0,1.7);
  // This oak stands where the seeded shale field meets turf and exposed soil.
  else if(bakeStudy()) player.set(27.1,0,31.1);
  // Keep the opening view clear of the starting oak's canopy.
  else if(fixture?.id==="turkey-vulture" || fixture?.id==="centipede" || poseStudy() || verticalAimStudy() || pistolStudy()) player.set(7.5,0,3);
  else player.set(0, 0, 3);
  if(!returning)fairy.reset(player);
}
function guardFighter(returning:boolean) {
  hero.root.rotation.y = returning ? cameraYaw : 0;
  hero.animate(0, 0, -1, 1, 0);
  wind.reset();
  galeWind.reset();
  sprintWind.reset();bootWind.reset();
  gait.skid = 0;
}
function reset(returning=false,replant=mode!=="ready") {
  if(!returning){
    dawn?.dispose();
    dawn=undefined;
    game.removeAttribute("data-returning");
  }
  const startWave = fixture?.wave ?? 1;
  // The ready screen already shows the world for the upcoming run.
  if(!returning){
    if(replant && !verticalAimStudy())terrainSeed=nextWorldSeed(seedOverride,terrainSeed);
    plantWorld();
  }
  eachFighter(()=>{nextSkidSplash=0;});
  if (poseStudy()) {
    stanceAngle = 0;
    stanceView.textContent = (ridingStudy() ? ridingViews : stanceViews)[0];
    if (ridingStudy()) stanceCloak.ariaPressed = "false";
  }
  stanceFreeze.ariaPressed = "false";
  stanceFreeze.textContent = "Freeze";
  const start = waveHour(startWave);
  const hour = devFixtures && fixture && query.has("hour") ? Number(query.get("hour")) : start;
  fixtureHourOffset = Number.isFinite(hour) ? hour-start : 0;
  dayNight.uniform.value.surfaceBake=1;
  studyBake.checked=true;
  if(bakeStudy() || pondStudy()){
    studyTime.value=String(Math.round(T.MathUtils.euclideanModulo(start+fixtureHourOffset,24)*60)%1440);
    applyStudyTime();
  }
  eachFighter(stripFighter);
  giftDeadline=undefined;
  clearEnemies();
  if (devFixtures && (ridingStudy() || pistolStudy())) {
    ridingOutfit ??= new RidingOutfit(hero);
    ridingToggle.ariaPressed = "true";
  }
  ridingOutfit?.show(ridingStudy() || pistolStudy());
  for (const d of deaths) d.dispose();
  deaths.length = 0;
  fatalBossCut=undefined;
  sprintView=0;
  bossView=0;
  keeperReturnTime=0;
  camera.zoom = gameplayZoom();
  camera.updateProjectionMatrix();
  deathScene?.dispose();
  deathScene = undefined;
  for (const spray of hitSprays) recycleSpray(spray);
  hitSprays.length = 0;
  footprints.reset();
  if(!returning){
    meadow?.dispose();
    meadow=undefined;
    // Keep the ground visible in the dedicated pose and terrain studies.
    if(!bakeStudy() && !poseStudy() && !verticalAimStudy() && !pistolStudy()){
      meadow=new Meadow(ground,terrainSeed,shadows);
      scene.add(meadow.root);
    }
  }
  sound.setMeadow(!!meadow);
  nextGrassRustle=0;
  kills = 0;
  killFlash.reset();
  wave = startWave - 1;
  lastBossDefeated = undefined;
  defeatedBosses.clear();
  spawnBag.length = 0;
  preyHeld = 0;
  flash = 0;
  shake = 0;
  dialogue.clear();
  tutorial.reset();
  eachFighter(()=>standFighter(returning));
  updateGround(player.x,player.z);
  ponds?.field.follow(player.x,player.z);
  trees.update(player);
  eachFighter(()=>guardFighter(returning));
  chimeraWake.reset();
  el("impact").style.opacity = "0";
  camera.position.set(player.x, cameraHeight, player.z + cameraBack);
  cameraTarget.set(player.x, cameraAimHeight, player.z - lookAhead);
  if(bakeStudy()){
    cameraTarget.set(26.4,1.5,29.2);
    camera.position.set(0,(cameraHeight-cameraAimHeight)*1.22,(cameraBack+lookAhead)*1.22).add(cameraTarget);
  }
  camera.lookAt(cameraTarget);
  for (const id of fixture?.startingRewards ?? []) {
    ownedRewards.add(id);
    equipReward(id);
  }
  nextWave(true);
}
let renderScale = 1;
let redraw = true;
// A texture can finish while the paused battlefield is still visible.
enemyImageLoads.onUpgrade = (path,texture) => {
  // A slow connection can deliver the full coat after the loading screen.
  // Upload on arrival instead of waiting for a creature to enter view.
  if (path.startsWith("./chimera-") || path.startsWith("./creatures/")) renderer.initTexture(texture);
  redraw = true;
};
function resize() {
  redraw = true;
  const w = Math.max(1, canvas.clientWidth),
    h = Math.max(1, canvas.clientHeight);
  renderer.setPixelRatio(
    renderScale * Math.min(devicePixelRatio, 1.4, Math.sqrt(1100000 / (w * h))),
  );
  renderer.setSize(w, h, false);
  const aspectChanged = camera.aspect !== w / h;
  camera.aspect = w / h;
  if (bench) bench.camera.aspect = w / h;
  if (!deathScene || aspectChanged) camera.zoom = gameplayZoom();
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();
let rewardStage=new BossRewards(new Set(rewards.map(item=>item.id)),new T.Vector3(),0,
  (scene.getObjectByName("ground") as T.Mesh<T.BufferGeometry,T.Material>).material,
  (cue,p,down)=>sound.machinery(cue,p,down),undefined,lampUniforms);
preparedBoss=createChimera();
reset();
const desired = new T.Vector3();
let last = performance.now();
let sampleSeconds = 0,
  sampleFrames = 0;
const fallenMark=new T.Vector3();
function updateFootworkCamera() {
  // Keep a constant scale and let the player orbit even a frozen pose.
  const wide = stanceAngle === 2;
  const portrait = camera.aspect < .85;
  let zoom = Math.min(1, 1.35 * camera.aspect), back = 4.4, height = 3.1, aim = 1.04;
  if (wide) {
    zoom = gameplayZoom();
    back = cameraBack;
    height = cameraHeight;
    aim = cameraAimHeight;
  } else if (ridingStudy()) {
    const full = stanceAngle === 1;
    // Keep the soles clear of the touch sticks in portrait.
    zoom = Math.min(portrait ? .88 : 1, 2.05 * camera.aspect);
    back = full ? 3.22 : 1.96;
    height = full ? 1.89 : 1.52;
    aim = (full ? .87 : .54) - (portrait ? .095 : 0);
  } else if (stanceAngle === 1) {
    back = 1.8;
    height = 6.7;
  }
  if (camera.zoom !== zoom) {
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
  }
  const sin = Math.sin(cameraYaw), cos = Math.cos(cameraYaw);
  camera.position.set(player.x + back*sin, player.y + height, player.z + back*cos);
  cameraTarget.copy(player);
  cameraTarget.y += aim;
  if (wide) {
    cameraTarget.x -= sin * lookAhead;
    cameraTarget.z -= cos * lookAhead;
  }
  camera.lookAt(cameraTarget);
}
// Favor the local fighter and back away until the partner fits as well. Past
// the farthest useful view, return to the local fighter. The marker at the
// edge of the screen then shows the way.
const pairReach = 18, widestPair = 1.66;
const pairFrame = { x: 0, z: 0, range: 1 };
function framePair(sin: number, cos: number, dt: number) {
  const dx = bench ? bench.player.x-player.x : 0, dz = bench ? bench.player.z-player.z : 0;
  const gap = Math.hypot(dx,dz);
  const together = !!bench && !deathScene && gap < (pairView>.5 ? pairReach+2.5 : pairReach);
  pairView = bench ? T.MathUtils.damp(pairView,together ? 1 : 0,2.1,dt) : 0;
  const lean = .43*pairView;
  pairFrame.x = lean*dx; pairFrame.z = lean*dz;
  // Partner's offset from the new center, across the screen and into it.
  const across = Math.abs((1-lean)*(dx*cos-dz*sin))+1.1, into = Math.abs((1-lean)*(dx*sin+dz*cos))+1.1;
  const tangent = Math.tan(T.MathUtils.degToRad(camera.fov/2))/camera.zoom;
  const fit = Math.max(across/(.80*tangent*camera.aspect), .79*into/(.72*tangent))/keeperBaseRange;
  pairFrame.range = 1+pairView*(T.MathUtils.clamp(fit,1,widestPair)-1);
  return pairFrame;
}
function updateGameplayCamera(dt: number) {
  // Hold the fatal blow's framing until the lift has a place in the world.
  if (fatalBossCut || reward?.waitingForOpeningLift) return;
  const encounter = keeperCameraSubject();
  const speed = velocity.length();
  const effort = knockdown || stagger ? 0 : flight ? sprintView : sprintCameraEffort(speed,ownedRewards.has("feathered-moccasins"));
  sprintView = T.MathUtils.damp(sprintView,effort,effort>sprintView ? 2.6 : 1.8,dt);
  const opponent = cameraOpponent();
  const keeperFraming = encounter ? T.MathUtils.smoothstep(
    Math.hypot(player.x-encounter.opening.x,player.z-encounter.opening.z),5,16) : 0;
  bossView = T.MathUtils.damp(bossView,opponent ? 1 : keeperFraming,4,dt);
  const lens = gameplayZoom();
  if (Math.abs(camera.zoom-lens)>.0001) {
    camera.zoom=lens;
    camera.updateProjectionMatrix();
  }
  if (encounter) {
    keeperReturnTime = 1;
    cameraYaw = bossCamera.followKeeper(camera,cameraTarget,player,encounter,keeperBaseRange+1.5*sprintView,dt);
    return;
  }
  if (opponent) {
    cameraYaw = bossCamera.follow(camera,cameraTarget,player,opponent,sprintView,
      Math.sin(phase*43)*shake,Math.cos(phase*56)*shake,dt);
    return;
  }
  const cos = Math.cos(cameraYaw), sin = Math.sin(cameraYaw);
  const pair = framePair(sin,cos,dt);
  const back = (cameraBack + 1.35*sprintView)*pair.range;
  // Lift the pair above the waiting room's panel.
  if(gathering){pair.x+=1.5*sin;pair.z+=1.5*cos;}
  const lift = flight?.arc.feathered ? .94*Math.max(0,player.y-.95) : 0;
  desired.set(player.x + pair.x + back*sin,(cameraHeight - .35*sprintView)*pair.range + .85*lift,player.z + pair.z + back*cos);
  let followRate = 7, aimRate = 10;
  if (keeperReturnTime > 0) {
    // Ease the eye and its target back together as the fighter approaches the gift.
    keeperReturnTime = Math.max(0, keeperReturnTime - dt);
    followRate = aimRate = 7 * T.MathUtils.smoothstep(1 - keeperReturnTime, 0, .45);
  }
  camera.position.lerp(desired,-Math.expm1(-dt*followRate));
  // Keep the user's orbit and lead the runner in the direction of travel.
  const lead = 1.05*sprintView/Math.max(sprintSpeed,speed);
  // Frame the back of the firing lane above the controls, even on phones.
  const ahead=lookAhead*pair.range+.75*sprintView+(pistolStudy() && ownedRewards.has("wheellock") ? 2.2 : 0);
  desired.set(
    player.x + pair.x - ahead*sin + lead*velocity.x + Math.sin(phase*43)*shake,
    cameraAimHeight + lift + Math.cos(phase*56)*shake,
    player.z + pair.z - ahead*cos + lead*velocity.y,
  );
  cameraTarget.lerp(desired,-Math.expm1(-dt*aimRate));
  camera.lookAt(cameraTarget);
}
// ---- The second fighter
const vigil=new Vigil();
const partnerMarker=new PartnerMarker();
const coopNotice=el("coop-notice");
let partnerName="Companion";
let veteran: Fighter | undefined;
function recruit(): Fighter {
  const local=packFighter();
  hero=new Figure(false,0);
  weather(hero);
  player=hero.root.position;
  fighterTorso=hero.root.getObjectByName("spine")!;
  cloak=hero.root.getObjectByName("cape")!;
  shoulders=["arm-left","arm-right"].map(name=>hero.root.getObjectByName(name)!);
  rageSteam=new RageSteam(hero.root.getObjectByName("head")!);
  fairy=new Fairy(true);
  healing=new FairyHealing(fairy,hero.root);
  for(const {node} of hero.bones)healing.bind(node.children[0] as T.Mesh);
  fighterBlood=new FighterBlood(hero);
  groundDirt=new GroundDirt(hero.root);
  slamWave=new SlamWave();
  bombs=new CinderBombs(hero.root.getObjectByName("thigh-left"),at=>sound.castBombs(at),{player,targets:bombTargets});
  hero.bones[0].node.add(bombs.belt);
  playerBeforeStep=new T.Vector3();observedPlayerVelocity=new T.Vector2();
  strokeAim=new StrokeAim();entryVelocity=new T.Vector2();slashSteps=new SlashSteps();
  gait={phase:0,lean:0,bank:0,travelAngle:0,carry:0,brace:0};
  attack=swingTiming(0,0);
  struck=new Set();motion=new T.Vector2();velocity=new T.Vector2();
  ownedRewards=new Set();attackCircle=new AttackCircle();whirlwind=new Whirlwind();cutLungeVelocity=new T.Vector2();
  gemFlash={value:0};
  bossHeadsHit=new Set();jostledHeads=new Set();waveStruck=new Set();
  skidApproach=new SkidApproach();bladeStart=new T.Triangle();bladeFinish=new T.Triangle();bladeTurn=new BladeTurn();
  bladePath=new BladeSweepPath();contactInterval=new T.Vector2();wounds=new Map();
  wind=new AirWake([0.56,0.81,0.98]);galeWind=new AirWake([.42,.68,.90,1.04],14,.46,1);
  bootWind=new AirWake([-.06,1.06],wingedSprintSpeed*.87,.34);sprintWind=new AirWake([-0.21,1.21],sprintSpeed);
  equippedGloves=equippedArmbands=equippedBoots=undefined;
  equippedGem=undefined;equippedCloak=undefined;pistol=undefined;berserker=undefined;bombCast=undefined;
  reward=undefined;pickup=undefined;brushingBoss=undefined;giftOwed=undefined;
  camera=camera.clone();cameraTarget=cameraTarget.clone();bossCamera=new BossCamera();
  // seat is still 0 here, so name the owner of the blood that flows back.
  enemyBloodReceiver=amethystReceiver("enemy",1);bossBloodReceiver=amethystReceiver("boss",1);
  rewardStage=new BossRewards(new Set(rewards.map(item=>item.id)),new T.Vector3(),0,
    (scene.getObjectByName("ground") as T.Mesh<T.BufferGeometry,T.Material>).material,()=>{});
  haunt(rewardStage,new T.Color(.98,.86,.62));
  wardrobe=new Wardrobe(hero,mesh=>healing.bind(mesh));
  livery="bone";
  wardrobe.wear(livery);
  const recruited=packFighter();
  loadFighter(local);
  return recruited;
}
function partnerScenery(f:Fighter) {
  return [f.hero.root,f.groundDirt.mesh,f.fairy.root,f.healing.sparks,f.slamWave.mesh,f.bombs.root,f.rageSteam.mesh,
    ...(f.pistol ? [f.pistol.effects.root,f.pistol.sight] : [])];
}
function enlistPartner(name:string,control:Pilot) {
  partnerName=name;
  if(!bench){
    bench=veteran ?? recruit();
    veteran=undefined;
    scene.add(...partnerScenery(bench));
    bench.camera.aspect=camera.aspect;
  }
  asFighter(1,()=>{
    stripFighter();
    standFighter(false);
    guardFighter(false);
    groundDirt.wet=ponds?.wet;
    pilot=control;
  });
  bringPartner(false);
}
// Let the partner come walking into the clearing from just out of sight.
function bringPartner(owesGift=true) {
  const right=new T.Vector3(Math.cos(cameraYaw),0,-Math.sin(cameraYaw)), back=new T.Vector3(Math.sin(cameraYaw),0,Math.cos(cameraYaw));
  const entry=new T.Vector3();
  for(const [aside,behind] of [[13,3],[12,8],[-13,3],[-12,8],[7,11],[0,13]]){
    entry.copy(player).addScaledVector(right,aside).addScaledVector(back,behind);
    if(!ponds || ponds.layout.depth(entry.x,entry.z)<-.4)break;
  }
  asFighter(1,()=>{
    player.copy(entry).setY(0);
    trees.slide(player,.4);
    hero.root.visible=fairy.root.visible=true;
    hero.root.rotation.y=angle(bench!.player.x-player.x,bench!.player.z-player.z);
    fairy.reset(player);
    camera.position.copy(bench!.camera.position);
    cameraTarget.copy(bench!.cameraTarget);
    cameraYaw=bench!.cameraYaw;
    if(owesGift)giftOwed=player.clone().add(new T.Vector3(0,0,30));
  });
}
function dismissPartner() {
  if(!bench)return;
  asFighter(1,clearReward);
  scene.remove(...partnerScenery(bench));
  vigil.clear();
  fairyLight.value.amber.y=-1000;
  veteran=bench;
  bench=undefined;
  pairView=0;
  for(const e of enemies)e.prey=undefined;
  partnerMarker.update(undefined,camera,1,1);
  coopNotice.hidden=true;
}
function notice(text:string) {
  coopNotice.hidden=!text;
  if(coopNotice.textContent!==text)coopNotice.textContent=text;
}
function updatePartnerView(dt:number) {
  const other=bench!;
  fairyLight.value.amber.copy(other.fairy.root.position);
  if(!other.hero.root.visible)fairyLight.value.amber.y=-1000;
  const fallen=downed ? {at:player,revival,livery} : other.downed ? {at:other.player,revival:other.revival,livery:other.livery} : undefined;
  vigil.update(dt,!!fallen && !deathScene,fallen?.at ?? player,fallen?.revival ?? 0,fallen?.livery==="bone");
  partnerMarker.update(gathering || deathScene || dawn ? undefined : {name:partnerName,health:other.health,down:other.downed,revival:other.revival,
    livery:other.livery,position:other.player},camera,canvas.clientWidth,canvas.clientHeight);
  if(mode!=="playing" || dawn || gathering)notice("");
  else if(downed)notice(revival>.02 ? "Hold on…" : "You’re down. "+partnerName+" can revive you by standing close.");
  else if(other.downed)notice(player.distanceTo(other.player)<reviveReach ? "Stay close…" : "Stand beside "+partnerName+" to revive them.");
  else if(giftDeadline!==undefined && giftDeadline<25)
    notice(reward?.selectable && !pickup ? partnerName+" has chosen. The keeper leaves in "+Math.ceil(giftDeadline)+"."
      : partnerName+" is still choosing · "+Math.ceil(giftDeadline));
  else notice("");
}
// What the companion can see. Called with the companion's own state loaded.
let giftThought=0;
const incomingShot=new T.Vector2();
function commandCompanion(dt:number) {
  if(!(pilot instanceof Companion))return;
  if(health<=0 || downed || mode!=="playing" || dawn){pilot.stop();return;}
  if(reward){
    if(reward.selectable && !pickup && (giftThought+=dt)>1.6){
      giftThought=0;
      walkToGift(reward,reward.slots[Math.floor(chance()*reward.slots.length)]);
    }
  }else giftThought=0;
  const mate=bench!, foes:Sight["foes"]=[];
  for(const e of enemies){
    const {form,root}=e.fig, species=bestiary[form], p=root.position;
    const beat=e.cycle>=0 && !e.aimPoint ? strikeBeat(form,e.cycle) : undefined;
    foes.push({id:e,x:p.x,z:p.z,radius:.42*root.scale.x,ranged:!!e.fig.acidMouth || !!e.fig.archer || form===monkeyForm,huntsMe:e.prey===seat,
      landsIn:beat && beat.phase<species.recoverAt ? Math.max(0,(species.contactAt-beat.phase)*species.attackTime*beat.span) : undefined});
  }
  if(boss && !boss.dead)foes.push({id:boss,x:boss.root.position.x,z:boss.root.position.z,radius:1.15*boss.size,ranged:false,
    huntsMe:chimeraPrey===seat,landsIn:boss.landsIn});
  if(elder)for(const body of elder.bodies){
    if(!body.hp)continue;
    let near=body.segments[0];
    for(const ring of body.segments)if(ring.pos.distanceToSquared(player)<near.pos.distanceToSquared(player))near=ring;
    const a=body.attack;
    foes.push({id:body,x:near.pos.x,z:near.pos.z,radius:.5*body.scale,ranged:false,huntsMe:chimeraPrey===seat,
      landsIn:a && a.age<a.windup+.2 ? Math.max(0,a.windup-a.age) : undefined});
  }
  const right={x:Math.cos(cameraYaw),z:-Math.sin(cameraYaw)}, apart=player.distanceTo(mate.player);
  const post=gathering || apart>5 ? {x:mate.player.x+2.5*right.x,z:mate.player.z+2.5*right.z} : undefined;
  const orders=pilot.think({
    me:{x:player.x,z:player.z,swinging:swing>=0,airborne:!!flight,helpless:offBalance() || !!pickup,
      canLeap:clock>=nextLeap && !flight && swing<0 && !pickup && !offBalance(),reach:1.75},
    partner:{x:mate.player.x,z:mate.player.z,down:mate.downed,swinging:mate.swing>=0},
    foes,
    incoming:enemyProjectiles.approaching(player,.55,incomingShot) ? {dx:incomingShot.x,dz:incomingShot.y} : undefined,
    post,
  },dt);
  if(orders.leap)leap();
  if(orders.strike!==undefined)strike(0,-1);
}
// ---- Waiting room
const waitingRoom=new WaitingRoom({
  companion(){enlistPartner("Companion",new Companion());showPlaces();},
  begin:beginExpedition,
  leave(){
    leaveWaitingRoom();
    dismissPartner();
    reset();
    ui("ready");
  },
});
function showPlaces() {
  waitingRoom.update([{name:"You",livery,note:livery==="bone" ? "Bone cloak, amber fairy" : "Midnight cloak, blue fairy"},
    bench && {name:partnerName,livery:bench.livery,note:bench.livery==="bone" ? "Bone cloak, amber fairy" : "Midnight cloak, blue fairy"}],!!bench);
}
function openWaitingRoom() {
  gathering=true;
  game.toggleAttribute("data-gathering",true);
  waitingRoom.show(true);
  showPlaces();
}
function leaveWaitingRoom() {
  gathering=false;
  game.toggleAttribute("data-gathering",false);
  waitingRoom.show(false);
}
function beginExpedition() {
  if(!gathering || !bench)return;
  leaveWaitingRoom();
  canvas.focus();
  eachFighter(()=>{setHealth(maxHealth);beginReward();});
}
const beyondReach = new T.Vector3(0,-1000,0);
function moveFighter(step:number) {
  gemFlash.value=Math.max(0,gemFlash.value-step*4);
  playerBeforeStep.copy(player);
  gait.rage=health>0 ? rageSteam.effort(clock) : 0;
  const procession=seat ? undefined : deathScene?.procession;
  if(procession){
    if(!procession.started)for(const e of enemies)sound.endEnemyWindup(e.fig.root.position);
    procession.update(step,clock);
  }
  updateHero(step);
  if(bench)keepTogether();
  if (step>0) {
    const blend=-Math.expm1(-step/.10);
    observedPlayerVelocity.x+=((player.x-playerBeforeStep.x)/step-observedPlayerVelocity.x)*blend;
    observedPlayerVelocity.y+=((player.z-playerBeforeStep.z)/step-observedPlayerVelocity.y)*blend;
  }
}
// The pack, the trees and the camera all live around the fighters. Two people
// can split up, but not walk out of each other's world.
const farthestApart = 30;
function keepTogether() {
  const dx=player.x-bench!.player.x, dz=player.z-bench!.player.z, gap=Math.hypot(dx,dz);
  if(gap<=farthestApart || deathScene || dawn)return;
  player.x-=dx/gap*(gap-farthestApart);
  player.z-=dz/gap*(gap-farthestApart);
}
function simulate(step:number) {
  if(bench)asFighter(1,()=>commandCompanion(step));
  eachFighter(()=>moveFighter(step));
  const procession=deathScene?.procession;
  // Shots pass over a fighter on the ground.
  const lying=!!bench && downed;
  const partner=bench && standing(bench) ? {before:bench.playerBeforeStep,after:bench.player} : undefined;
  const from=lying ? beyondReach : playerBeforeStep, to=lying ? beyondReach : player;
  vultureAcid.advance(step,from,to,projectileBlock,acidHit,partner);
  enemyProjectiles.advance(step,from,to,projectileBlock,projectileImpact,partner);
  eachFighter(()=>{
    advanceSlamWave(step);
    bombs.update(step,detonateBomb,clock);
    pistol?.update(step,clock,enemies,pistolImpact,pistolBossImpact);
  });
  if(procession){
    if(meadow?.root.visible && !procession.departed){
      meadow.grid.press(player,0,0,.58,1,clock);
      for(const e of enemies)meadow.grid.press(e.fig.root.position,0,0,.64*e.fig.root.scale.x,.9,clock);
    }
  }else{
    if(elder)updateElder(elder,step);
    if(sharingGifts()){
      const wait=sound.enabled && sound.volume.music>0 && sound.volume.game>0 && sound.score?.waitingForVictory;
      eachFighter(()=>reward?.update(step,!!pickup,wait));
    }else if(!elder)updateEnemies(step);
  }
  eachFighter(()=>{
    const tier=health>0 ? berserker?.takeTierCue(clock) : undefined;
    if(tier){sound.rage(tier);rageSteam.burst(tier,clock,velocity);}
    rageSteam.update(step,clock);
    updateRevival(step);
    // Rejoin the keeper after a fall, or after catching up with the other fighter.
    if(giftOwed && !downed && !knockdown && health>0 && !elder && (!boss || boss.dead) &&
      bench && player.distanceTo(bench.player)<8)beginReward(coop() && wave===1 ? undefined : giftOwed);
  });
  chimeraWake.update(step,boss,groundDirt);
  if (deathScene && knockdown) deathScene.update(step, knockdown.torsoAtRest);
  trees.tick(step);
}
function renderFrame(now: number) {
  const elapsed = Math.max(0, (now - last) / 1000);
  const practice = mode === "playing" && poseStudy();
  const frozen = practice && poseFrozen();
  const slow=practice && stanceSlow.ariaPressed==="true";
  const dt = Math.min(0.2, elapsed) * (slow ? .25 : 1);
  last = now;
  if (mode === "paused" || mode === "menu") {
    if (!redraw) {
      if (sound.score && mode==="menu") sound.updateMix();
      return;
    }
  } else if (elapsed < 2) {
    sampleSeconds += elapsed;
    sampleFrames++;
    if (sampleSeconds >= 2) {
      const average = sampleSeconds / sampleFrames;
      const next =
        average > 0.032
          ? Math.max(0.58, renderScale - 0.1)
          : average < 0.019
            ? Math.min(1, renderScale + 0.05)
            : renderScale;
      if (next !== renderScale) {
        renderScale = next;
        resize();
      }
      sampleSeconds = 0;
      sampleFrames = 0;
    }
  }
  redraw = false;
  if (mode === "playing" && !dawn && !bakeStudy() && !practice && !pondStudy() && !verticalAimStudy()) {
    const actor=encounterBoss();
    const remaining = actor ? actor.hp/actor.maximum : waveSize ? (queued+enemies.length)/waveSize : 0;
    dayNight.approachHour(waveHour(wave,1-remaining)+fixtureHourOffset,dt);
    syncWorldLighting();
  }
  if (!frozen && (mode === "playing" || mode === "ready" || deathScene)) {
    phase += dt;
    let waveDt = 0;
    if (mode !== "ready" && !bakeStudy()) {
      // Substep long frames so a phone under load still processes the sword's
      // hit window, enemy windups and collision checks at their intended pace.
      const ticks = Math.max(1, Math.ceil(dt * 45));
      const step = dt / ticks;
      for (let tick = 0; tick < ticks; tick++) {
        clock += step;
        if(dawn) {
          advanceDawn(dawn,step);
          trees.tick(step);
          ageRemains(step*2);
          continue;
        }
        simulate(step);
        waveDt += step;
        ageRemains(step);
      }
      flash = Math.max(0, flash - dt * 1.8);
      shake = Math.max(0, shake - dt * 0.55);
      el("impact").style.opacity = deathScene ? "0" : String(flash);
    } else {
      clock += dt;
      hero.animate(clock, 0, -1, 1, 0);
      for (const e of enemies) e.fig.animate(clock + e.phase, 0, -1, 1, 0);
    }
    if (dawn) {
      dawn.frame(camera,cameraTarget,gameplayZoom(0,0),{height:cameraHeight,back:cameraBack,aim:cameraAimHeight,lead:lookAhead});
    } else if (deathScene) {
      deathScene.follow(camera,cameraTarget,dt);
      if (deathScene.showReplay && mode === "dying") ui("dead");
    } else if (!bakeStudy() && !practice) {
      if (bench) asFighter(1,()=>{
        if (pilot instanceof Companion) cameraYaw=bench!.cameraYaw;
        updateGameplayCamera(dt);
      });
      updateGameplayCamera(dt);
    }
    const groundCenter = keeperReturnTime > 0 || deathScene?.procession ? cameraTarget : player;
    updateGround(groundCenter.x, groundCenter.z);
    meadow?.update(deathScene?.procession ? cameraTarget : player,clock,camera);
    // Part a dense stand around the steel. It springs back after the lift.
    if(dawn && !dawn.lifting)meadow?.grid.bedBlade(dawn.grip,dawn.tip,dawn.bladeWeight,clock);
    footprints.update(clock);
    eachFighter(()=>{
      const guiding = reward?.guiding ? reward : undefined;
      // She waits over a fallen fighter and shines brighter as help arrives.
      fairy.glow = T.MathUtils.damp(fairy.glow,downed ? 1+.35*revival : 1,4,dt);
      const watch = downed ? fallenMark.copy(player).setY(1.05) : undefined;
      const touchSeconds = fairy.update(dt, !seat && dawn && !dawn.walking ? dawn.grip : player, velocity, health <= 0,
        guiding?.itemMark, watch ?? guiding?.fairyMark);
      const vitality = healing.update(touchSeconds);
      if (vitality !== undefined) setHealth(vitality);
    });
    if(bench)updatePartnerView(dt);
    if(reward){
      liftOpening.w=reward.soilRise;
      clothClearing.z=reward.canvasCoverage;
      updateRewardChoice();
    }
    if (mode === "playing" && !dawn && !bakeStudy() && !practice) {
      advanceWave(waveDt);
      updateChargeRings();
      dialogue.setTutorialPrompt(gathering || downed || bench?.downed ? undefined : tutorial.prompt(game.dataset.controls === "touch", !!reward?.selectable));
      dialogue.update(dt,fairy.root,camera,canvas.clientWidth,canvas.clientHeight,!tutorial.enabled && !!reward?.fairySpeaking && !pickup);
    }
  }
  if (practice) updateFootworkCamera();
  const skidWeight = mode === "playing" && !frozen && !flight && !knockdown ? gait.skid ?? 0 : 0;
  const pace=velocity.length()/sprintSpeed;
  const arc=mode==="playing" && !frozen && !knockdown ? flight?.arc : undefined;
  sound.glide(arc?.glideSeconds && arc.height>0 ? arc.glide : 0,pace);
  sound.skid(skidWeight && ponds?.wet(player.x,player.z) ? 0 : skidWeight,pace,
    skidWeight>.025 && gait.plant ? groundDirt.bootContact(gait.plant.foot) : undefined,skidGrassContact);
  if (mode!=="paused") sound.score?.follow(musicScene());
  sound.updateMix();
  if(mode === "playing" || mode === "dying") killFlash.update(dt);
  trees.update(deathScene?.procession ? cameraTarget : player);
  atmosphere.update(!frozen && (mode==="playing" || mode==="dying") ? dt : 0,player,canvas.height);
  const others = bench ? [...enemies,{fig:bench.hero}] : enemies;
  shadows.update(renderer, hero, others,encounterBoss(),deaths,reward?.keeper);
  ponds?.draw(renderer,camera,hero,others,clock,mode==="playing" || mode==="dying" ? dt : 0,
    deathScene?.procession ? cameraTarget : player);
  prepareHeat();
  resolve.render(scene, camera, wind, galeWind, sprintWind, bootWind, chimeraWake.air,...enemyProjectiles.arrowWakes,
    ...(bench ? [bench.wind,bench.galeWind,bench.sprintWind,bench.bootWind] : []));
  dawn?.blendNight(renderer,renewAtNight);
  recorder.render(now);
}

async function prepareCombat() {
  // Decode the opening during shader preparation. The mixer stays silent until ui("ready").
  if (playsScore()) {
    sound.score = new FordScore();
    sound.score.follow("title");
  }
  // A boss fixture already owns the staged rig. In a normal run it stays out
  // of the world until wave five takes it, with no AI, audio or HUD activity.
  const actor = boss ?? preparedBoss!;
  await paintLoadingProgress(60);
  const programs = [
    impactPrograms.prepareBattlefield(hero, trees, slamWave.mesh, healing.sparks, bombs.burst.smoke, bombs.burst.shards, bombs.burst.nails, rageSteam.mesh),
    resolve.prepare(vultureAcid.mesh,scene,camera),
    // Sword and arrow wakes composite directly onto the screen.
    renderer.compileAsync(wind.scene,camera),
    atmosphere.ready,
  ];
  // Build one temporary rig per species while the battlefield shaders link.
  // Only shared surfaces survive loading. Poses, wounds and AI stay per spawn.
  const surfaces = creatureSurfaces(actor.bones);
  const previews: Figure[] = [];
  for (let form = 0; form < bestiary.length; form++) {
    const fig = new Figure(true,form);
    previews.push(fig);
    surfaces.push(...creatureSurfaces(fig.bones));
    await paintLoadingProgress(60 + Math.round(12 * (form + 1) / bestiary.length));
  }
  programs.push(impactPrograms.prepareCreatures(surfaces), shadows.prepareCreatures(renderer,surfaces));
  let prepared = 0;
  await Promise.all(programs.map(async task => {
    await task;
    prepared++;
    loadingProgress(72 + Math.round(8 * prepared / programs.length));
  }));
  // The lift adds a spotlight, which also changes the world materials' programs.
  await paintLoadingProgress(85);
  scene.add(rewardStage.root);
  try { await resolve.prepare(scene,scene,camera); }
  finally { rewardStage.close(); }
  await paintLoadingProgress(94);
  finishShaderPreparation();
  resolve.primeMeshes(surfaces,scene,camera,spareSprays.flatMap(spill=>spill.meshes));
  for (const fig of previews) fig.dispose();
  shadows.update(renderer,hero,enemies,actor);
  last=performance.now();
  renderFrame(last);
  ui("ready");
  renderer.setAnimationLoop(renderFrame);
}
export const combatReady = prepareCombat();
