import type { Vector3 } from "three";
import { choice, entity, fixed, flag, group, int, list, mat4, maybe, members, names, num, oneOf, optional, part, quat, sign,
  struct, tiny, vec2, vec3, which } from "./columns";
import { across, component, kind, Link, nth, Selection, without, type Entity } from "./ecs";
import { fixtureIds } from "./fixtures";
import { ChimeraImpact } from "../chimeraImpact";
import { LionContact, lionMoves } from "../chimeraSweep";
import { ChimeraLeap, ChimeraTactics } from "../chimeraTactics";
import { FairyRefill } from "../fairyRefill";
import { HeavyStumble } from "../heavyAttack";
import { gestureNames, JackalTail } from "../jackalMotion";
import { giftIds, KeeperVisit } from "../keeperVisit";
import { LeapArc } from "../leapArc";
import { BerserkerArmbands, BladeTurn, SkidApproach } from "../motion";
import { PlayerKnockdown } from "../playerKnockdown";
import { SlashSteps } from "../slashSteps";
import { ObstacleStumble } from "../stumble";
import { StrokeAim, SwingRedirect } from "../swingRedirect";
import { WheelingStroke } from "../wheelingStroke";
import { DizzySteps, GaleGloves, Whirlwind } from "../whirlwind";

// Everything there is to know about a game, and nowhere else. If a rule needs
// to remember something from one tick to the next, it has a column here.
//
// Meshes, skeletons, sounds and textures are not state. All games share one
// copy of each shape, and a skeleton is posed from these columns when a rule
// or the screen needs it.

// ---- Who can be in a game
// Kinds that share a component are numbered next to each other, so its table
// has no unused rows in the middle.
export const arenas = kind(1);
export const trees = kind(24);
export const lifts = kind(2);
export const heads = kind(3);
export const crawlers = kind(8);
export const fighters = kind(2);
export const enemies = kind(12);
export const chimeras = kind(1);
export const centipedes = kind(1);
export const rings = kind(32);
export const shots = kind(12);
export const bombs = kind(8);
export const rounds = kind(2);
export const drops = kind(120);
export const streams = kind(4);

export const arena = nth(arenas, 0);
export const chimera = nth(chimeras, 0);
export const centipede = nth(centipedes, 0);
export type Seat = 0 | 1;
export const fighterAt = (seat: number): Entity => nth(fighters, seat);
export const seatOf = (fighter: Entity) => (fighter - fighters.first) as Seat;
export const partnerOf = (fighter: Entity): Entity => fighterAt(1 - seatOf(fighter));
export const headAt = (i: number): Entity => nth(heads, i);

// What a head, a ring or a crawler belongs to.
export const PartOf = new Link("PartOf", across(heads, rings));

// ---- What any of them can have
export const Position = component("Position", struct({ at: vec3() }), across(fighters, drops));
export const Facing = component("Facing", struct({ yaw: num() }), across(fighters, rings));
export const Velocity = component("Velocity", struct({ of: vec3() }), across(enemies, drops));
// Having health is being alive. The dead lose it at the end of the tick.
export const Health = component("Health", struct({ left: num(), most: num() }), across(heads, enemies));
// Each one rolls its own dice, so a guess about one fight can't change another.
export const Luck = component("Luck", struct({ state: int() }), across(arenas, chimeras));

// ---- The arena
export const Clock = component("Clock", struct({ tick: int() }), arenas);

export const bossKinds = ["chimera", "centipede"] as const;
export type BossKind = typeof bossKinds[number];
export const Run = component("Run", struct({
  seed: int(), players: tiny(1),
  // Where the last fighter's sword came down, and where the next one stands to
  // pick it up. The land leaves that path open.
  landing: optional(group({ x: num(), z: num(), standX: num(), standZ: num(), yaw: num() })),
  stage: choice("waiting", "playing", "falling"),
  // Ticks of play so far. Of two copies of a run, the one that is further
  // along is the one to go on from.
  played: int(),
  // Every stroke, shot and volley in a run has its own number.
  strikes: int(), kills: int(),
}), arenas);

export const Wave = component("Wave", struct({
  number: int(), size: tiny(), queued: tiny(), spawnDelay: num(), packLead: num(), intermission: num(),
  // The keeper is still in the clearing, before the run's first pack.
  opening: flag(),
  // When a fighter who still hasn't chosen a gift loses the chance.
  hurryAt: maybe(),
  ranksHoldUntil: num(),
}), arenas);

export const BossStory = component("BossStory", struct({
  last: oneOf(...bossKinds), defeated: names(...bossKinds), burstAge: num(), fallenAt: vec3(),
  // Whom the boss is after, and until when it won't change its mind.
  prey: entity(), decidedUntil: num(),
}), arenas);
// The kinds of enemy still to come before the bag is filled again.
export const SpawnBag = component("SpawnBag", struct({ forms: list(group({ form: tiny() }), 48) }), arenas);

// What a quality check has changed about the ordinary game.
export const Study = component("Study", struct({
  fixture: oneOf(...fixtureIds), still: flag(), aimLead: num(.75), aimHeight: flag(true), smallBlast: flag(),
  // Two ways to swing can be compared, and a pose can be held still.
  wheel: flag(true), rearStep: flag(true), frozen: flag(),
  // The keeper is sure to bring this one after a boss.
  gift: oneOf(...giftIds),
}), arenas);

// ---- A fighter: moving
export class RunnerRow extends struct({
  velocity: vec2(), motion: vec2(),
  // Where they stood at the start of the tick, and how fast enemies think they run.
  before: vec3(), observed: vec2(),
  stride: num(), hurt: num(), lives: int(), struckAt: num(-Infinity), wokeAt: num(-Infinity), invincibleUntil: num(),
  // Leaning on the boss already, so it isn't tripped over again.
  brushing: flag(),
}) {}
export const Runner = component("Runner", RunnerRow, fighters);

// What the player's own screen shows. Enemies, bosses and lifts come in where
// the players can or can't see them. The camera goes along with its fighter,
// so on the ground both points are kept as steps from the fighter's feet, and
// a view that is a few ticks old still looks at the right place.
export const Seeing = component("Seeing", struct({
  // Until there is news of the real one, as wide as any screen.
  eye: vec3(0, 12.5, 8.4), look: vec3(0, .5, -1.1), fov: num(46), aspect: num(2.4), yaw: num(),
}), fighters);

// How far a backward leap has folded the body.
const backwardPose = group({ phase: num(), weight: num(), settle: num(), lead: tiny() });
// How the body carries itself. The next pose starts from the last one.
export const Gait = component("Gait", struct({
  phase: num(), lean: num(), bank: num(), travelAngle: num(), carry: num(), brace: num(), strideScale: num(1),
  air: num(), glide: num(), landingReach: num(), airKick: num(), skid: num(), spin: num(), armAim: num(), rage: num(),
  special: oneOf("slam", "backSlam"), wheelGuard: flag(), limited: flag(),
  plant: optional(group({ foot: tiny(), weight: num(), load: num(), entrySpeed: num(), distance: num(), x: num(), z: num() })),
  launchPose: optional(group({ weight: num(), crouch: num(), overhead: num(), pushFoot: which(), contactWeight: maybe(),
    contactX: maybe(), contactZ: maybe(), drive: maybe() })),
  evadePose: optional(backwardPose),
}), fighters);

// The skeleton as it stood at the end of the tick: every joint in its parent's
// frame. The next stroke is measured from this blade, and these boots.
export const heroJoints = 16;
export class StanceRow extends struct({
  joints: fixed(group({ at: vec3(), turn: quat() }), heroJoints), bladeLength: num(1),
  gripTurns: fixed(quat(), 2), gripRolls: fixed(num(), 2),
  swivels: fixed(group({ pole: vec3(), grip: quat(), opening: num(Math.PI) }), 2), armTime: num(NaN), armStep: num(Infinity),
}) {}
export const Stance = component("Stance", StanceRow, fighters);

export const Ground = component("Ground", struct({ skid: part(SkidApproach) }), fighters);
export const TurnPlant = component("TurnPlant", struct({
  elapsed: num(), duration: num(), load: num(), entrySpeed: num(), entryHeading: num(), exitSpeed: num(), distance: num(),
  sign: sign(), foot: tiny(), anchor: vec3(),
}), fighters);

export const Leaping = component("Leaping", struct({
  kind: choice("forward", "back"), elapsed: num(), arc: part(LeapArc), plantTime: num(), approachRatio: num(), foot: tiny(),
  contact: vec3(), travel: vec2(),
  backPoseAtKick: optional(backwardPose),
}), fighters);
// What the last leap still allows after it has landed.
export const LeapMemory = component("LeapMemory", struct({
  arc: part(LeapArc), slamUntil: num(-Infinity), forwardLanding: num(-Infinity), backLanding: num(-Infinity),
  backLead: tiny(), next: num(),
}), fighters);

// ---- A fighter: the sword
// What the blade has touched during this pass. Each thing is hit once.
export const Sword = component("Sword", struct({
  side: sign(), aim: num(), stroke: part(StrokeAim), turn: part(BladeTurn), strike: int(),
  struck: members(enemies.size), jostled: members(heads.size), headsHit: members(heads.size), bossHit: flag(), trees: members(trees.size),
  carry: num(), brace: num(), damage: num(), windup: num(1), cut: num(), follow: num(), time: num(),
  spinStart: num(), spinTravel: num(), entry: vec2(), lunge: vec2(), slamImpact: flag(), live: flag(),
  // The gesture that began this stroke may still steer it.
  owned: flag(),
}), fighters);
export const Swinging = component("Swinging", struct({
  phase: num(), returnOnCatch: flag(), unwinding: flag(), leaving: flag(), rebound: flag(),
}), fighters);
export const Footwork = component("Footwork", struct({ steps: part(SlashSteps), active: flag() }), fighters);
export const Redirecting = component("Redirecting", SwingRedirect, fighters);
export const Wheeling = component("Wheeling", WheelingStroke, fighters);

// A slam's ring runs out along the ground.
export const SlamWave = component("SlamWave", struct({
  center: vec3(), radius: num(), front: num(), age: num(), struck: members(enemies.size), bossStruck: flag(), strike: int(),
}), fighters);

// ---- A fighter: trouble
export const Staggered = component("Staggered", struct({
  direction: vec2(), strength: num(), duration: num(), age: num(), foot: tiny(), support: vec3(),
}), fighters);
// How the feet catch the fall. At most one of these.
export const HeavySteps = component("HeavySteps", HeavyStumble, fighters);
export const TripSteps = component("TripSteps", ObstacleStumble, fighters);
export const DizzyWalk = component("DizzyWalk", DizzySteps, fighters);
export const Knocked = component("Knocked", PlayerKnockdown, fighters);
// On the ground until a partner has stood by for long enough.
export const Downed = component("Downed", struct({ revival: num() }), fighters);
export const Fallen = component("Fallen", struct({ at: num() }), fighters);
// The player's line dropped. After a minute the fighter is gone until the next wave.
export const Away = component("Away", struct({ since: num() }), fighters);
export const Gone = component("Gone", struct({ since: num(), returning: flag() }), fighters);

// ---- A fighter: gifts
export { giftIds, type GiftId } from "../keeperVisit";
export const Belongings = component("Belongings", struct({ gifts: names(...giftIds) }), fighters);
export const Gloves = component("Gloves", GaleGloves, fighters);
export const Whirling = component("Whirling", Whirlwind, fighters);
export const Rage = component("Rage", BerserkerArmbands, fighters);
export const BombBelt = component("BombBelt", struct({ readyAt: num(-Infinity), thrownAt: num(-Infinity) }), fighters);
export const BombCast = component("BombCast", struct({ elapsed: num(), windup: num(), heading: num(), released: flag() }), fighters);
// The pistol in the hand, from the press that starts it to the belt again.
export const Drawing = component("Drawing", struct({
  drawAt: num(Infinity), anchor: num(), slack: num(), sampledAt: num(), yaw: num(), released: flag(),
  fired: optional(group({ at: num(), yawOffset: num() })),
}), fighters);
// The keeper's fairy refills a fighter's health between waves.
export const Refill = component("Refill", FairyRefill, fighters);
// The amethyst draws blood back from each kill. It arrives a little at a time.
export const DrawnBlood = component("DrawnBlood", struct({ kills: list(group({ at: num() }), 16), drunk: num() }), fighters);
// Walking to a gift, then putting it on.
export const GiftWalk = component("GiftWalk", struct({
  gift: choice(...giftIds), stand: vec3(), mark: vec3(), elapsed: num(-1), claimed: flag(),
}), fighters);
export const OwedGift = component("OwedGift", struct({ at: vec3() }), fighters);

// Plays the second fighter with the same controls as a person.
export const Companion = component("Companion", struct({
  heading: num(), x: num(), z: num(), flank: sign(), flankFor: num(), rest: num(), judged: entity(), dodges: flag(),
  evading: num(), dawdle: num(),
}), fighters);

// ---- An enemy
export const attackChoices = ["melee", "spit", "bow", "backhand", "stomp", "throw"] as const;
export type AttackChoice = typeof attackChoices[number];
export const Enemy = component("Enemy", struct({
  form: tiny(), variant: int(), damage: num(), timer: num(), pace: num(), pursuit: num(),
  ordinaryBeforeHeavy: tiny(), attackSide: sign(), prey: entity(), lastMove: oneOf("backhand", "stomp"),
}), enemies);
export const Attacking = component("Attacking", struct({
  choice: choice(...attackChoices), cycle: num(), distance: num(), hit: flag(), heavy: oneOf("horn", "jaws", "acid"),
  // Where the stone, the arrow or the spray is meant to go.
  aim: vec3(), stream: entity(),
}), enemies);
// Thrown back by a blow. x and z are its direction as the body feels it.
export class ReelingRow extends struct({
  age: num(), duration: num(), distance: num(), direction: vec2(), x: num(), z: num(), strength: num(), drop: num(), air: num(),
  // A spray that was cut off: how far it had come, and where the neck pointed.
  interruptedSpit: maybe(), spitYaw: num(),
}) {
  get phase() { return this.age / this.duration; }
}
export const Reeling = component("Reeling", ReelingRow, enemies);
// A cut runs on for a few contact samples before the deepest one tells.
export const Wounded = component("Wounded", struct({
  by: entity(), age: num(), damage: num(), score: num(), skin: tiny(),
  point: vec3(), normal: vec3(), constant: num(), travel: vec3(), speed: num(), edgeFraction: num(), edgeSide: num(),
}), enemies);

// Paws stay where they were planted, and a tail lags the hips. Without a time
// for the last pose, the next one starts from rest.
export class BeastStride extends struct({
  step: num(), weight: num(), side: num(), forward: num(1), paws: fixed(optional(vec3()), 4), posedAt: num(NaN),
  tail: fixed(group({ yaw: num(), pitch: num(), yawSpeed: num(), pitchSpeed: num() }), 8),
}) {}
export const Beast = component("Beast", BeastStride, enemies);

// The jackal archer carries a bow, and remembers a pose it had to give up.
export class ArcherBow extends struct({
  stepYaw: maybe(), pivotStride: num(), tail: part(JackalTail), carriedGrip: vec3(), carryVelocity: vec3(),
  // The last pose, in case this is where it is interrupted: how far the move
  // had come, both hands, the bow, and the part of the body they follow.
  lastMove: oneOf("bow", "backhand", "stomp"), phase: num(), hand: vec3(), drawHand: vec3(), turn: quat(), frame: mat4(),
  interrupted: optional(group({ at: num(), gesture: fixed(num(), gestureNames.length), grip: vec3(), draw: vec3(), rotation: quat(),
    head: flag(), from: mat4() })),
}) {}
export const Archer = component("Archer", ArcherBow, enemies, 3);

// ---- The Chimera
export const Lion = 0, Ram = 1, Serpent = 2;
const chain = (links: number) => ({ points: fixed(vec3(), links + 1), velocities: fixed(vec3(), links + 1),
  lastGoals: fixed(vec3(), links + 1), ready: flag() });

// Each head has its own Health and is PartOf the Chimera, which dies with the
// last of them. They also share one body: when `left` runs out, all three fall.
export class ChimeraMind extends struct({
  left: num(), since: num(), strength: num(1),
  state: choice("stalk", "wind", "rush", "rest", "disengage", "sidestep"), timer: num(),
  attackHead: tiny(), move: choice(...lionMoves), hit: flag(), partnerHit: flag(), lead: sign(),
  chargeYaw: num(), chargePace: num(1), serpentSide: sign(), serpentAim: vec3(0, 0, -2.4),
  lionAim: vec3(), lionStartYaw: num(), lionTravel: num(.55), clawStep: num(.6), swipeReach: num(1.5), sweepReach: num(1.24),
  counterUntil: num(-Infinity), bracedClaw: flag(),
  gazeYaw: num(NaN), gazePitch: num(), snakeBeat: num(),
  approachSpeed: num(), turnRate: num(), movingSpeed: num(), gaits: num(), lope: num(), sink: num(), standingHeight: num(.155),
  stagger: num(), landingStagger: num(), staggerSpeed: vec3(),
}) {}
export const Mind = component("ChimeraMind", ChimeraMind, chimeras);
export const ChimeraEntrance = component("ChimeraEntrance", struct({ still: num(), look: num(), walkSeconds: maybe() }), chimeras);
export const Tactics = component("ChimeraTactics", ChimeraTactics, chimeras);
export const Bounding = component("ChimeraLeap", ChimeraLeap, chimeras);
export class ChimeraLeg extends struct({
  landed: flag(), planted: vec3(), from: vec3(), to: vec3(), previousCycle: num(), stepping: flag(), initialized: flag(),
  brace: optional(group({ start: vec3(), end: vec3(), lift: num(), begin: num(), finish: num(), landed: flag() })),
  pivotStep: optional(group({ from: vec3(), to: vec3(), start: num() })),
}) {}
export const Legs = component("ChimeraLegs", struct({ of: fixed(part(ChimeraLeg), 4) }), chimeras);
export class NeckSprings extends struct({
  neckAngles: vec3(), neckSpeed: vec3(), pollAngles: vec3(), pollSpeed: vec3(), lastMount: vec3(), mountSpeed: vec3(), initialized: flag(),
}) {}
export const RamNeck = component("RamNeck", NeckSprings, chimeras);
// The serpent's body is a chain, and a blow runs along it both ways.
export class SerpentChain extends struct({
  ...chain(12),
  ripples: list(group({ age: num(), duration: num(), joints: list(group({ index: tiny(), delay: num(), impulse: vec3() }), 12) }), 6),
}) {}
export const Spine = component("SerpentSpine", SerpentChain, chimeras);
export const ChimeraBlow = component("ChimeraBlow", ChimeraImpact, chimeras);
// Room for every joint that can flinch. The tail has ripples instead.
export const Flinching = component("ChimeraFlinches", struct({
  of: list(group({ joint: tiny(), axis: vec3(), direction: vec3(), strength: num(), age: num(), rotation: quat(), offset: vec3(),
    residualRotation: quat(), residualOffset: vec3() }), 23),
}), chimeras);
// The jaws or the claw at the last tick, to sweep from.
export const Claw = component("ChimeraClaw", LionContact, chimeras);
// The skeleton as it stood at the end of the tick. Position and Facing hold
// its root. A link of the tail stretches between two points of its chain, and
// a paw that carries weight is splayed.
export const chimeraJoints = 39;
export const ChimeraPose = component("ChimeraPose", struct({
  joints: fixed(group({ at: vec3(), turn: quat(), stretch: num(1) }), chimeraJoints), pawLoads: fixed(vec2(), 4),
  lastMass: fixed(vec3(), 2), massVelocity: fixed(vec3(), 2), lastCenter: vec3(), velocity: vec3(),
}), chimeras);
// The lion's or the ram's neck was cut, and its head hangs from the shoulder.
export class HangingNeck extends struct({
  ...chain(2), lengths: fixed(num(), 2), mount: vec3(), skullSocket: vec3(), socketHeight: num(), age: num(),
  grounded: flag(), supportedTime: num(), resting: flag(), restAnchor: vec3(), restParent: quat(), jawPitch: num(), jawSpeed: num(),
}) {}
export const Hanging = component("HangingHead", HangingNeck, heads);
// The last cut, while the blade is still travelling through. The remains will
// come apart along it.
export const Dying = component("ChimeraDying", struct({
  by: entity(), age: num(), strike: int(), skin: tiny(),
  point: vec3(), normal: vec3(), constant: num(), travel: vec3(), speed: num(), edgeFraction: num(), edgeSide: num(),
}), chimeras);

// ---- The centipede
// One body to begin with. A split hands its hind rings to a new crawler, so a
// crawler's rings are always a run of numbers, from its head to its tail. The
// first crawler is the original. Each is where its first ring is.
export class PackMind extends struct({
  time: num(), nextAttack: num(), hunter: entity(), huntRemaining: num(), chargeDelay: num(3), chargeUsed: flag(),
  // The living crawlers in the order they stand around their prey.
  formation: members(crawlers.size), regroup: flag(),
  nextClack: num(), deathAt: vec3(), strength: num(1),
}) {}
export const Pack = component("CentipedePack", PackMind, centipedes);
export const CentipedeEntrance = component("CentipedeEntrance", struct({
  walk: num(), stare: num(), turn: num(), clicks: tiny(), walkSeconds: maybe(),
}), centipedes);
export class CrawlerRow extends struct({
  scale: num(1), speed: num(), lastSwing: int(-1), legLosses: tiny(), cooldown: num(.62), pincerRest: num(),
  biteRecovery: num(), chargeRest: num(), escape: num(), sector: num(), flinch: num(), defeat: num(), soloDeath: flag(),
  impulse: vec3(), stingTarget: vec3(), headAge: num(2), tailAge: num(2), tailYaw: num(), grip: num(),
  // A head has its crawler's number. A tail stays with the rings it grew on.
  tail: tiny(),
  // How far its neighbours pushed it after its hands had been placed.
  shift: vec3(),
}) {}
export const Crawler = component("Crawler", CrawlerRow, crawlers);
export const centipedeAttacks = ["charge", "pincers", "sting", "lash"] as const;
export const Lunging = component("Lunging", struct({
  kind: choice(...centipedeAttacks), windup: num(), age: num(), target: vec3(), spent: flag(), lashSide: sign(0),
}), crawlers);
export class RingRow extends struct({
  prior: vec3(), direction: vec3(), dragDistance: num(), pace: num(), phase: num(), recoil: num(),
  // The arm on the left, then the one on the right.
  arms: fixed(group({ present: flag(true), planted: flag(), initialized: flag(), palm: vec3(), start: vec3() }), 2),
}) {}
export const Ring = component("Ring", RingRow, rings);

// ---- Things in the air
export const Shot = component("Shot", struct({
  kind: choice("rock", "greatarrow"), damage: num(), turn: quat(), distance: num(),
}), shots);
// An arrow that has come down. It hurts nobody, and nothing waits for it.
export const Stuck = component("Stuck", struct({ left: num(), inSoil: flag() }), shots);
// One breath of acid. Its drops fly on after the beak has shut, or the bird
// has died, and together they can hurt only so often.
export const AcidStream = component("AcidStream", struct({ damage: num(), nextHit: num(-Infinity), hits: tiny() }), streams);
export const Drop = component("AcidDrop", struct({ stream: entity(), index: tiny(), life: num() }), drops);
export const Bomb = component("Bomb", struct({
  by: entity(), slot: tiny(), from: vec3(), target: vec3(), thrownAt: num(), duration: num(), strike: int(),
}), bombs);
export const Round = component("PistolRound", struct({
  by: entity(), direction: vec3(), limit: num(), strike: int(), start: num(), distance: num(), muzzle: num(),
  struck: members(enemies.size), hitChimera: flag(),
}), rounds);

// ---- The keeper's lifts
// Each seat has its own, and only its fighter may take what it brings.
export const Lift = component("Lift", KeeperVisit, lifts);

// ---- Trees that a blade has touched
// The rest of the wood follows from the seed.
export const Scarred = component("Scarred", struct({
  column: int(), row: int(), damage: num(),
  marks: list(group({ point: vec3(), normal: vec3(), size: num() }), 3),
  felled: optional(group({ ring: tiny(), travel: vec3(), speed: num(), at: num() })),
}), trees);

// ---- Questions the rules ask
export const living = {
  enemies: new Selection(Enemy, Health),
  fighters: new Selection(Runner, Health),
  // Those a blow can reach and an enemy will hunt.
  standing: new Selection(Runner, Health, without(Downed, Away, Gone, Fallen)),
  crawlers: new Selection(Crawler, Health),
  heads: new Selection(Health, without(Runner, Enemy, Crawler)),
};
export const flying = {
  shots: new Selection(Shot), drops: new Selection(Drop), bombs: new Selection(Bomb), rounds: new Selection(Round),
  streams: new Selection(AcidStream),
};
export const stuckArrows = new Selection(Stuck);
export const scarred = new Selection(Scarred);
export const openLifts = new Selection(Lift);

export const place = (e: Entity): Vector3 => Position.of(e).at;
