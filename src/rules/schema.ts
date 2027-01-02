import { moments } from "../grizzlyScript";
import { entity, fixed, flag, group, int, list, mat4, maybe, maybeName, members, name, names, num, optional, quat, sign, tiny, vec2,
  vec3, which } from "./columns";
import { across, component, kind, Link, nth, Selection, without, type Entity } from "./ecs";
import { bossKinds, fixtureIds, foes, usualFoes } from "./fixtures";
import { hangingHead, serpentSpine } from "../chimeraDynamics";
import { chimeraImpact } from "../chimeraImpact";
import { lionContact, lionMoves } from "../chimeraSweep";
import { cyclopsPosture } from "../cyclopsPosture";
import { chimeraLeap, chimeraTactics } from "../chimeraTactics";
import { fairyRefill } from "../fairyRefill";
import { heavyStumble } from "../heavyAttack";
import { gestureNames, jackalTail } from "../jackalMotion";
import { giftIds, keeperVisit } from "../keeperVisit";
import { leapArc } from "../leapArc";
import { berserkerArmbands, bladeTurn, skidApproach } from "../motion";
import { playerKnockdown } from "../playerKnockdown";
import { stance } from "../swordsmanPose";
import { ramNeck } from "../chimeraRam";
import { slashSteps } from "../slashSteps";
import { obstacleStumble } from "../stumble";
import { strokeAim, swingRedirect } from "../swingRedirect";
import { wheelingStroke } from "../wheelingStroke";
import { whirlwindEntry } from "../whirlwindEntry";
import { weatherNames } from "../forecast";
import { dizzySteps, galeGloves, whirlwind } from "../whirlwind";

// Everything there is to know about a game, and nowhere else. If a rule needs
// to remember something from one tick to the next, it has a column here.
//
// A component is only data. What an entity is doing is which components it has,
// and what happens next is up to the systems. docs/data-layout.md explains how
// the columns lie in memory.
//
// Meshes, skeletons, sounds and textures are not state. A skeleton is posed
// from these columns each tick, and the screen copies the pose.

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
export const cyclopes = kind(1);
export const grizzlies = kind(1);
export const chimeras = kind(1);
export const centipedes = kind(1);
export const rings = kind(32);
export const shots = kind(12);
export const bombs = kind(8);
export const rounds = kind(2);
export const drops = kind(120);
export const streams = kind(4);

export const arena = nth(arenas, 0);
export const cyclops = nth(cyclopes, 0);
export const chimera = nth(chimeras, 0);
export const centipede = nth(centipedes, 0);
export const grizzly = nth(grizzlies, 0);
export type Seat = 0 | 1;
export const fighterAt = (seat: number): Entity => nth(fighters, seat);
export const seatOf = (fighter: Entity) => (fighter - fighters.first) as Seat;
export const partnerOf = (fighter: Entity): Entity => fighterAt(1 - seatOf(fighter));
export const headAt = (i: number): Entity => nth(heads, i);

// What a head, a ring or a crawler belongs to.
export const PartOf = new Link("PartOf", across(heads, rings));

// ---- What any of them can have
export const Position = component("Position", vec3(), across(fighters, drops));
export const Facing = component("Facing", group({ yaw: num() }), across(fighters, rings));
export const Velocity = component("Velocity", vec3(), across(enemies, drops));
// Having health is being alive. The dead lose it at the end of the tick.
export const Health = component("Health", group({ left: num(), most: num() }), across(heads, enemies));
// Each one rolls its own dice, so a guess about one fight can't change another.
export const Luck = component("Luck", group({ state: int() }), across(arenas, chimeras));

// ---- The arena
export const Clock = component("Clock", group({ tick: int() }), arenas);

export { bossKinds };
export type BossKind = typeof bossKinds[number];
export const Run = component("Run", group({
  seed: int(), players: tiny(1),
  // Where the last fighter's sword came down, and where the next one stands to
  // pick it up. The land leaves that path open.
  landing: optional({ x: num(), z: num(), standX: num(), standZ: num(), yaw: num() }),
  stage: name("waiting", "playing", "falling"),
  // Both are ready, and have been for this many seconds.
  closing: num(),
  // When the last one fell.
  lostAt: num(),
  // Ticks of play so far. Of two copies of a run, the one that is further
  // along is the one to go on from.
  played: int(),
  // Every stroke, shot and volley in a run has its own number.
  strikes: int(), kills: int(),
}), arenas);

export const Wave = component("Wave", group({
  number: int(), size: tiny(), queued: tiny(), spawnDelay: num(), packLead: num(), intermission: num(),
  // The keeper is still in the clearing, before the run's first pack.
  opening: flag(),
  ranksHoldUntil: num(),
  // The weather that came last, and how many ticks of play the run had seen when
  // it began. It may go on into the next wave. It is only to be seen and heard.
  weather: maybeName(...weatherNames), weatherFrom: int(),
}), arenas);

export const BossStory = component("BossStory", group({
  last: maybeName(...bossKinds), defeated: names(...bossKinds), burstAge: num(), fallenAt: vec3(),
  // Whom the boss is after, and until when it won't change its mind.
  prey: entity(), decidedUntil: num(),
}), arenas);
// The kinds of enemy still to come before the bag is filled again.
export const SpawnBag = component("SpawnBag", group({ forms: list({ form: tiny() }, 48) }), arenas);

// How long a boss still stays open after its attack.
export const Exposed = component("Exposed", group({ left: num(), striking: flag() }), across(crawlers, chimeras));

// What a quality check has changed about the ordinary game.
export const Study = component("Study", group({
  fixture: maybeName(...fixtureIds), aimLead: num(.75), smallBlast: flag(),
  // Ways to swing that a check can compare. The game has all of them on.
  wheel: flag(true), rearStep: flag(true),
  // Strikes answer where the enemy is and which way the fighter is going.
  answers: flag(true),
  // And two of the answers go in a straight line, a stab and an overhead cut.
  straight: flag(true),
  // Some of the keeper's gifts have a strike of their own.
  relics: flag(),
  // Whom to fight and how many of them, where that can be picked.
  foe: maybeName(...foes), foeCount: tiny(usualFoes),
  // In the study of horns they stand and are looked at.
  still: flag(true),
  // That is set up and shown, over and over. It can wait for the player.
  drill: flag(), drillAuto: flag(true), shown: name("pommel", "drink", "brace", "slide"),
  // Nobody comes, for as long as this is set.
  alone: flag(),
  // How long it stays quiet between two packs, in seconds.
  quiet: num(2.8),
  // The keeper is sure to bring this one after a boss.
  gift: maybeName(...giftIds),
}), arenas);

// One strike, set up so that it has to happen (src/rules/drill.ts).
export const Drill = component("Drill", group({
  stage: name("set", "ready", "run", "on", "after"), age: num(),
  // Which guard it begins from, and who stands there.
  side: sign(), foe: entity(), strike: int(),
  x: num(), z: num(), yaw: num(),
  // The other end of a run.
  from: vec2(),
}), arenas);

// ---- A fighter: moving
export const Runner = component("Runner", group({
  velocity: vec2(), motion: vec2(),
  // Where they stood at the start of the tick, and how fast enemies think they run.
  before: vec3(), observed: vec2(),
  // The way they have been going lately, which a pack goes by.
  course: num(),
  stride: num(), hurt: num(), lives: int(), struckAt: num(-Infinity), wokeAt: num(-Infinity), invincibleUntil: num(),
  // Leaning on the boss already, so it isn't tripped over again.
  brushing: flag(),
}), fighters);

// What the player's own screen shows. Enemies, bosses and lifts come in where
// the players can or can't see them. The camera goes along with its fighter,
// so on the ground both points are kept as steps from the fighter's feet, and
// a view that is a few ticks old still looks at the right place.
export const Seeing = component("Seeing", group({
  // Until there is news of the real one, as wide as any screen.
  eye: vec3(0, 12.5, 8.4), look: vec3(0, .5, -1.1), fov: num(46), aspect: num(2.4), yaw: num(),
}), fighters);

// How far a backward leap has folded the body.
const backwardPose = { phase: num(), weight: num(), settle: num(), lead: tiny() };
// How the body carries itself. The next pose starts from the last one.
export const Gait = component("Gait", group({
  phase: num(), lean: num(), bank: num(), travelAngle: num(), carry: num(), brace: num(), strideScale: num(1),
  air: num(), glide: num(), landingReach: num(), airKick: num(), skid: num(), spin: num(), armAim: num(), rage: num(),
  // How far the left hand has come to the pistol on the belt.
  grasp: num(),
  // When a blow last knocked that hand away, which way it went, seen from the
  // fighter, and how far out the pistol was.
  knockedAt: num(-Infinity), knockWay: num(1), knockOut: num(),
  // When the hand last slipped because the aim was unsteady, and how far off it is.
  slippedAt: num(-Infinity), slip: num(),
  // How far that arm has come on its half circle from the front, round and behind
  // him, to the pistol.
  sweep: num(),
  // Bent back by two small hands on the forehead.
  pushed: num(),
  special: maybeName("slam", "backSlam"), wheelGuard: flag(), limited: flag(),
  plant: optional({ foot: tiny(), weight: num(), load: num(), entrySpeed: num(), distance: num(), x: num(), z: num() }),
  launchPose: optional({ weight: num(), crouch: num(), overhead: num(), pushFoot: which(), contactWeight: maybe(),
    contactX: maybe(), contactZ: maybe(), drive: maybe() }),
  evadePose: optional(backwardPose),
}), fighters);

// The skeleton as it stood at the end of the tick: every joint in its parent's
// frame. The next stroke is measured from this blade, and these boots.
export const Stance = component("Stance", group(stance), fighters);

export const Ground = component("Ground", group({ skid: group(skidApproach) }), fighters);
export const TurnPlant = component("TurnPlant", group({
  elapsed: num(), duration: num(), load: num(), entrySpeed: num(), entryHeading: num(), exitSpeed: num(), distance: num(),
  sign: sign(), foot: tiny(), anchor: vec3(),
}), fighters);

export const Leaping = component("Leaping", group({
  kind: name("forward", "back"), elapsed: num(), arc: group(leapArc), plantTime: num(), approachRatio: num(), foot: tiny(),
  contact: vec3(), travel: vec2(),
  backPoseAtKick: optional(backwardPose),
}), fighters);
// What the last leap still allows after it has landed.
export const LeapMemory = component("LeapMemory", group({
  arc: group(leapArc), slamUntil: num(-Infinity), forwardLanding: num(-Infinity), backLanding: num(-Infinity),
  backLead: tiny(), next: num(),
}), fighters);

// ---- A fighter: the sword
// What the blade has touched during this pass. Each thing is hit once.
export const Sword = component("Sword", group({
  side: sign(), aim: num(), stroke: group(strokeAim), turn: group(bladeTurn), strike: int(),
  struck: members(enemies.size), jostled: members(heads.size), headsHit: members(heads.size), bossHit: flag(), trees: members(trees.size),
  // The pommel has met its one enemy, who may be gone by now.
  spent: flag(),
  carry: num(), brace: num(), damage: num(), windup: num(1), cut: num(), follow: num(), time: num(),
  spinStart: num(), spinTravel: num(), entry: vec2(), lunge: vec2(), slamImpact: flag(), live: flag(),
  // The gesture that began this stroke may still steer it.
  owned: flag(),
}), fighters);
export const Swinging = component("Swinging", group({
  phase: num(), returnOnCatch: flag(), unwinding: flag(), leaving: flag(), rebound: flag(),
}), fighters);
export const Footwork = component("Footwork", group({ steps: group(slashSteps), active: flag() }), fighters);
export const Redirecting = component("Redirecting", group(swingRedirect), fighters);
export const Wheeling = component("Wheeling", group(wheelingStroke), fighters);

// A slide past somebody: who that is, which way he goes, on which side his sword
// was, how fast he is, and whether he has gone by.
export const Sliding = component("Sliding", group({ past: entity(), yaw: num(), side: sign(), speed: num(), gone: flag() }), fighters);

// Sinking to one knee with the pommel against his back foot: who is running at him, for
// how long he has been at it, whether they have met the blade, and when he heaves anyway.
export const Bracing = component("Bracing", group({ foe: entity(), age: num(), met: flag(), until: num() }), fighters);

// What follows from a strike that killed somebody, or from one into an attack.
export const Flow = component("Flow", group({
  // The last kill, how many there were in quick succession, and whether it has
  // still to be answered.
  felledAt: num(-Infinity), chain: tiny(), owed: flag(),
  // Whom he goes for, and how long he has been done with everything but that.
  next: entity(), waits: num(),
  // One press is good for one more cut than it asks for. Whether that is still to
  // come, and whether this is it.
  spare: flag(), given: flag(),
  // Who is swinging at him while he cuts, in which pass, whether that was told,
  // and how far he has gone down into it, from 0 to 1.
  into: entity(), pass: int(), marked: entity(), deep: num(),
  // The body as it was, to ease out of a move that is cut short.
  entry: group(whirlwindEntry), easedAt: num(-Infinity),
}), fighters);

// A slam's ring runs out along the ground.
export const SlamWave = component("SlamWave", group({
  center: vec3(), radius: num(), front: num(), age: num(), struck: members(enemies.size), bossStruck: flag(), strike: int(),
}), fighters);

// ---- A fighter: trouble
export const Staggered = component("Staggered", group({
  direction: vec2(), strength: num(), duration: num(), age: num(), foot: tiny(), support: vec3(),
}), fighters);
// On the way out of their partner's world. Their own fairy flies round in front
// of them, and pushes them back with both hands on the forehead. `ending` is
// how long ago she had them far enough.
export const Shoved = component("Shoved", group({ age: num(), ending: num(), facing: num(), entry: vec2() }), fighters);
// How the feet catch the fall. At most one of these.
export const HeavySteps = component("HeavySteps", group(heavyStumble), fighters);
export const TripSteps = component("TripSteps", group(obstacleStumble), fighters);
export const DizzyWalk = component("DizzyWalk", group(dizzySteps), fighters);
export const Knocked = component("Knocked", group(playerKnockdown), fighters);
// On the ground until a partner has stood by for long enough.
export const Downed = component("Downed", group({ revival: num() }), fighters);
export const Fallen = component("Fallen", group({ at: num() }), fighters);
// The player's line dropped. After a minute the fighter is gone until the next wave.
export const Away = component("Away", group({ since: num() }), fighters);
export const Gone = component("Gone", group({ since: num(), returning: flag() }), fighters);
// Before a run for two: on the way to their place in the clearing, and ready to
// set off (see gathering.ts).
export const Entering = component("Entering", group({ since: num() }), fighters);
export const Ready = component("Ready", group({}), fighters);

// Shut in the fist of the Cyclops. Three strokes open it.
export const Held = component("Held", group({ strokes: tiny(), readyAt: num() }), fighters);

// ---- A fighter: gifts
export { giftIds, type GiftId } from "../keeperVisit";
export const Belongings = component("Belongings", group({ gifts: names(...giftIds) }), fighters);
export const Gloves = component("Gloves", group(galeGloves), fighters);
export const Whirling = component("Whirling", group(whirlwind), fighters);
export const Rage = component("Rage", group(berserkerArmbands), fighters);
export const BombBelt = component("BombBelt", group({ readyAt: num(-Infinity), thrownAt: num(-Infinity) }), fighters);
export const BombCast = component("BombCast", group({ elapsed: num(), windup: num(), heading: num(), released: flag() }), fighters);
// The hound that answers to the collar. Nobody can hurt it, so it has no health
// and is no entity of its own.
export const Hound = component("Hound", group({
  at: vec3(), velocity: vec2(), yaw: num(), turn: num(), state: name("heel", "hunt", "leap", "come", "leave", "pet"),
  // How far a leap has come, or how long it has been on its way or waiting, at whom, and whether the jaws have shut.
  age: num(), waited: num(), prey: entity(), bitten: flag(), readyAt: num(-Infinity),
  // How long its fighter has stood about with nothing to do.
  idle: num(),
}), fighters);
// The pistol in the hand, from the press that starts it to the belt again.
export const Drawing = component("Drawing", group({
  drawAt: num(Infinity), anchor: num(), slack: num(), sampledAt: num(), yaw: num(), released: flag(),
  fired: optional({ at: num(), yawOffset: num(), hurriedAt: num(Infinity) }),
  // What the player asked for while the hand was busy: a swing, and a new draw
  // for as long as the thumb stays down.
  swing: optional({ heading: maybe() }),
  // A press with nobody near. A click still becomes a swing once it is let go.
  held: optional({ heading: maybe(), at: num() }),
  again: flag(), thumb: vec2(),
}), fighters);
// The keeper's fairy refills a fighter's health between waves.
export const Refill = component("Refill", group(fairyRefill), fighters);
// The amethyst draws blood back from each kill. It arrives a little at a time.
export const DrawnBlood = component("DrawnBlood", group({ kills: list({ at: num() }, 16), drunk: num() }), fighters);
// Walking to a gift, then putting it on.
export const GiftWalk = component("GiftWalk", group({
  gift: name(...giftIds), stand: vec3(), mark: vec3(), elapsed: num(-1), claimed: flag(),
}), fighters);
// Still catching up with a partner who was here first. Their keeper waits for them.
export const OwedGift = component("OwedGift", group({}), fighters);

// Plays the second fighter with the same controls as a person.
export const Companion = component("Companion", group({
  heading: num(), x: num(), z: num(), flank: sign(), flankFor: num(), rest: num(), judged: entity(), dodges: flag(),
  evading: num(), dawdle: num(),
  // With gifts in hand. The leap button is held, a crowd has been close for
  // this long, and this much longer to turn their back leap toward a group.
  hold: flag(), crowded: num(), bracing: num(),
  // A leap that is meant to come down on somebody, and the wait for the next.
  plunging: flag(), plungeIn: num(),
  // Where the pistol points, how far off their eye is, and the wait to draw again.
  aim: num(), waver: num(), drawIn: num(),
}), fighters);

// ---- An enemy
export const Enemy = component("Enemy", group({
  form: tiny(), variant: int(), damage: num(), pace: num(), pursuit: num(),
  // How long until it may attack again, and how many ordinary attacks it still
  // makes before a heavy one.
  timer: num(), ordinaryBeforeHeavy: tiny(),
  // The wolf means to come close enough for its claws, and not to pounce.
  closes: flag(), attackSide: sign(), prey: entity(), lastMove: maybeName("backhand", "stomp"),
  // Whether its prey could see it, the last time that it was about to strike: 1 if
  // so, 2 if it was outside the picture, and 0 if it is not about to.
  sight: tiny(),
}), enemies);

// What an enemy is like between its attacks. See temper.ts.
export const actKinds = ["howl", "glare", "feint", "cackle", "shy", "bolt", "sniff", "cringe",
  // The macaque, the ram, the Minotaur and the crocodile, in ways.ts.
  "taunt", "clap", "fake", "tantrum", "scamper", "paw", "charge", "skid", "daze", "stumble", "duel", "shove", "bellow", "lurk"] as const;
export type ActKind = typeof actKinds[number];
export const Temper = component("Temper", group({
  // How far its head is turned to its prey, how low it stalks and how it cowers.
  look: num(), stalk: num(), fear: num(),
  // The way that it goes round its prey, its place in the ring, and whether it
  // has been called in to strike.
  round: sign(), place: num(), called: flag(),
  // How long until it may show off, shy away, lose its nerve or howl again, and
  // how long a howl still drives it on.
  actIn: num(), shyIn: num(), nerveIn: num(), howlIn: num(), roused: num(),
  // What it is about to do.
  pending: maybeName(...actKinds), pendingIn: num(),
  // How long its prey has stood about.
  still: num(),
  // It has just hit somebody, has just feinted, has run from a death and means
  // to go back there, or knows that it is the last.
  gloats: flag(), feinted: flag(), fled: flag(), stands: flag(),
  // Where it means to go: to the dead, or to lie in wait. For a ram it is where its
  // run begins, seen from its prey.
  grave: group({ x: num(), z: num() }),
  // How often in a row a macaque has missed, how much longer it raves, and behind
  // whom it hides.
  misses: tiny(), raves: num(), cover: entity(),
  // How much a ram resents you, how badly the Minotaur is wounded, and how much
  // of either shows.
  grudge: tiny(), rage: tiny(), heat: num(),
  // The line of a charge, whom it deals with, how long until it does so again,
  // and whether a crocodile springs up from hiding.
  aim: num(), rival: entity(), wayIn: num(), springs: flag(),
}), enemies);
export const Acting = component("Acting", group({ act: name(...actKinds), age: num(), length: num(1), way: sign(), walked: num(),
  // Who has been run over already.
  met: members(enemies.size) }), enemies);

// An enemy that attacks has this, and one of the six below it.
export const Attacking = component("Attacking", group({
  // How far it has come, from 0 to 1, and where it was at the last tick.
  cycle: num(), before: num(),
  // How far away its prey was when it began, and whether it has hit already.
  distance: num(), hit: flag(),
  // The horns, the claws, the bill or the bow as the last pose left them, in
  // the body's own frame. The next stroke is swept from here.
  tips: fixed(vec3(), 8),
}), enemies);
export const heavyMeleeKinds = ["horn", "slam", "coil"] as const;
export const Melee = component("Melee", group({ heavy: maybeName(...heavyMeleeKinds), claws: flag() }), enemies);
// Where the spray, the arrow or the stone is meant to go.
export const Spit = component("Spit", group({ aim: vec3(), stream: entity() }), enemies);
export const Bow = component("Bow", group({ aim: vec3() }), enemies);
export const Throw = component("Throw", group({ aim: vec3() }), enemies);
export const Stomp = component("Stomp", group({}), enemies);
export const Backhand = component("Backhand", group({}), enemies);
export const attacks = { melee: Melee, spit: Spit, bow: Bow, throw: Throw, stomp: Stomp, backhand: Backhand };
export type AttackKind = keyof typeof attacks;

// A cut that is on its way through: how it lies, how fast the edge went and
// which piece of skin it opened.
const cutFields = {
  by: entity(), age: num(), skin: tiny(), point: vec3(), normal: vec3(), constant: num(), travel: vec3(), speed: num(),
  edgeFraction: num(), edgeSide: num(),
};
// Thrown back by a blow. x and z are its direction as the body feels it.
export const Reeling = component("Reeling", group({
  age: num(), duration: num(), distance: num(), direction: vec2(), x: num(), z: num(), strength: num(), drop: num(), air: num(),
  // A spray that was cut off: how far it had come, and where the neck pointed.
  interruptedSpit: maybe(), spitYaw: num(),
}), enemies);
// A cut runs on for a few contact samples before the deepest one tells.
export const Wounded = component("Wounded", group({ ...cutFields, damage: num(), score: num() }), enemies);

// Paws stay where they were planted, and a tail lags the hips. Without a time
// for the last pose, the next one starts from rest.
export const beastStride = {
  step: num(), weight: num(), speed: num(), lope: num(), side: num(), forward: num(1), paws: fixed(optional({ at: vec3(), yaw: num() }), 4), hands: fixed(optional({ at: vec3() }), 2), posedAt: num(NaN),
  tail: fixed(group({ yaw: num(), pitch: num(), yawSpeed: num(), pitchSpeed: num() }), 8),
  // The springs that a heavy body hangs on. See bodyWeight.ts.
  body: fixed(group({ at: num(), speed: num() }), 39),
};
export const Beast = component("Beast", group(beastStride), enemies);

// The jackal archer carries a bow, and remembers a pose it had to give up.
export const archerBow = {
  stepYaw: maybe(), pivotStride: num(), tail: group(jackalTail), carriedGrip: vec3(), carryVelocity: vec3(),
  // The last pose, in case this is where it is interrupted: how far the move
  // had come, both hands, the bow, and the part of the body they follow.
  lastMove: maybeName("bow", "backhand", "stomp"), phase: num(), hand: vec3(), drawHand: vec3(), turn: quat(), frame: mat4(),
  interrupted: optional({ at: num(), gesture: fixed(num(), gestureNames.length), grip: vec3(), draw: vec3(), rotation: quat(),
    head: flag(), from: mat4() }),
};
export const Archer = component("Archer", group(archerBow), enemies);

// ---- The Chimera
export const Lion = 0, Ram = 1, Serpent = 2;

// Each head has its own Health and is PartOf the Chimera, which dies with the
// last of them. They also share one body: when `left` runs out, all three fall.
export const Mind = component("ChimeraMind", group({
  // `strength` is the share of its full health and damage that it came with.
  left: num(), since: num(), strength: num(1),
  state: name("stalk", "wind", "rush", "rest", "disengage", "sidestep"), timer: num(),
  attackHead: tiny(), move: name(...lionMoves), hit: flag(), partnerHit: flag(), lead: sign(),
  chargeYaw: num(), chargePace: num(1), serpentSide: sign(), serpentAim: vec3(0, 0, -2.4),
  lionAim: vec3(), lionStartYaw: num(), lionTravel: num(.55), clawStep: num(.6), swipeReach: num(1.5), sweepReach: num(1.24),
  counterUntil: num(-Infinity), bracedClaw: flag(),
  gazeYaw: num(NaN), gazePitch: num(), snakeBeat: num(),
  approachSpeed: num(), turnRate: num(), movingSpeed: num(), gaits: num(), lope: num(), sink: num(), standingHeight: num(.155),
  stagger: num(), landingStagger: num(), staggerSpeed: vec3(),
}), chimeras);
export const ChimeraEntrance = component("ChimeraEntrance", group({ still: num(), look: num(), walkSeconds: maybe() }), chimeras);
export const Tactics = component("ChimeraTactics", group(chimeraTactics), chimeras);
export const Bounding = component("ChimeraLeap", group(chimeraLeap), chimeras);
export const Legs = component("ChimeraLegs", fixed(group({
  landed: flag(), planted: vec3(), from: vec3(), to: vec3(), previousCycle: num(), stepping: flag(), initialized: flag(),
  brace: optional({ start: vec3(), end: vec3(), lift: num(), begin: num(), finish: num(), landed: flag() }),
  pivotStep: optional({ from: vec3(), to: vec3(), start: num() }),
}), 4), chimeras);
export const RamNeck = component("RamNeck", group(ramNeck), chimeras);
// The serpent's body is a chain, and a blow runs along it both ways.
export const Spine = component("SerpentSpine", group(serpentSpine), chimeras);
export const ChimeraBlow = component("ChimeraBlow", group(chimeraImpact), chimeras);
// Room for every joint that can flinch. The tail has ripples instead.
export const Flinching = component("ChimeraFlinches", list({
  joint: tiny(), axis: vec3(), direction: vec3(), strength: num(), age: num(), rotation: quat(), offset: vec3(),
  residualRotation: quat(), residualOffset: vec3(),
}, 23), chimeras);
// The jaws or the claw at the last tick, to sweep from.
export const Claw = component("ChimeraClaw", group(lionContact), chimeras);
// The skeleton as it stood at the end of the tick. Position and Facing hold
// its root. A link of the tail stretches between two points of its chain, and
// a paw that carries weight is splayed.
export const chimeraJoints = 39;
export const ChimeraPose = component("ChimeraPose", group({
  joints: fixed(group({ at: vec3(), turn: quat(), stretch: num(1) }), chimeraJoints), pawLoads: fixed(vec2(), 4),
  lastMass: fixed(vec3(), 2), massVelocity: fixed(vec3(), 2), lastCenter: vec3(), velocity: vec3(),
}), chimeras);
// The lion's or the ram's neck was cut, and its head hangs from the shoulder.
export const Hanging = component("HangingHead", group(hangingHead), heads);
// The last cut, while the blade is still travelling through. The remains will
// come apart along it.
export const Dying = component("ChimeraDying", group({ ...cutFields, strike: int() }), chimeras);

// ---- The centipede
// One body to begin with. A split hands its hind rings to a new crawler, so a
// crawler's rings are always a run of numbers, from its head to its tail. The
// first crawler is the original. Each is where its first ring is.
export const Pack = component("CentipedePack", group({
  time: num(), nextAttack: num(), hunter: entity(), huntRemaining: num(), chargeDelay: num(3), chargeUsed: flag(),
  // The living crawlers in the order they stand around their prey.
  formation: members(crawlers.size), regroup: flag(),
  nextClack: num(), deathAt: vec3(), strength: num(1),
}), centipedes);
export const CentipedeEntrance = component("CentipedeEntrance", group({
  walk: num(), stare: num(), turn: num(), clicks: tiny(), walkSeconds: maybe(),
}), centipedes);
export const Crawler = component("Crawler", group({
  scale: num(1), speed: num(), lastSwing: int(-1), legLosses: tiny(), cooldown: num(.62), pincerRest: num(),
  biteRecovery: num(), chargeRest: num(), escape: num(), sector: num(), flinch: num(), defeat: num(), soloDeath: flag(),
  impulse: vec3(), stingTarget: vec3(), headAge: num(2), tailAge: num(2), tailYaw: num(), grip: num(),
  // A head has its crawler's number. A tail stays with the rings it grew on.
  tail: tiny(),
  // How far its neighbours pushed it after its hands had been placed.
  shift: vec3(),
  // Where the last pose left its face, its mouth, the fork of the tail and both
  // hooks. The others keep clear of them, and the next bite or lash is swept
  // from there.
  skull: vec3(), mouth: vec3(), fork: vec3(), tips: fixed(vec3(), 2),
}), crawlers);
export const centipedeAttacks = ["charge", "pincers", "sting", "lash"] as const;
export const Lunging = component("Lunging", group({
  kind: name(...centipedeAttacks), windup: num(), age: num(), target: vec3(), spent: flag(), lashSide: sign(0),
}), crawlers);
export const Ring = component("Ring", group({
  prior: vec3(), direction: vec3(), dragDistance: num(), pace: num(), phase: num(), recoil: num(),
  // The middle of its shell. Someone who leaps above it is clear of it.
  height: num(),
  // The arm on the right, then the one on the left.
  arms: fixed(group({ present: flag(true), planted: flag(), initialized: flag(), palm: vec3(), start: vec3() }), 2),
}), rings);

// ---- The Mistaken Cyclops
export const cyclopsMoves = ["grab", "fists", "jump", "sweep", "stampede", "rush"] as const;
export const cyclopsStates = ["crouch", "rise", "roam", "attack", "hold", "throw", "recoil", "clutch", "stunned", "reel", "dying"] as const;
export const Cyclops = component("Cyclops", group({
  // `strength` is the share of his full health and damage that he came with.
  left: num(), strength: num(1), time: num(),
  state: name(...cyclopsStates), age: num(), move: name(...cyclopsMoves),
  // What he did last, and how many times running.
  last: maybeName(...cyclopsMoves), streak: tiny(), rest: num(),
  // How long he walks before he leaps into a run. Zero once he has arrived.
  leapsAt: num(),
  // The hand he reaches with, or the side that his trunk swings from.
  arm: which(), aim: vec3(), from: vec3(), launchYaw: num(), pace: num(),
  // How long into a rush he threw himself at them. Zero while he still runs.
  lungeAt: num(),
  // Each fighter is struck once by one attack.
  struck: members(fighters.size),
  // Half of his blood costs him his eye. After that he only knows what he hears.
  blind: flag(), heard: vec3(), heardAt: num(-Infinity), wince: num(),
  lastSwing: int(-1), step: which(), fallenAt: vec3(),
  // The last blows, as long as his body still gives under them.
  jolts: list({ joint: tiny(), point: vec3(), direction: vec3(), force: num(), age: num() }, 6),
  // Which way a heavy blow drives him, and whether one met him in mid-air.
  driven: vec3(), spoiled: flag(),
  feet: fixed(group({ at: vec3(), yaw: num(), from: vec3(), fromYaw: num(), to: vec3(), toYaw: num(), t: num(1), span: num(.4) }), 2),
  ...cyclopsPosture,
}), cyclopes);
// The ring that runs out through the ground from his fists and his feet.
export const Tremor = component("CyclopsTremor", group({
  center: vec3(), radius: num(), age: num(), front: num(), strike: int(), struck: members(fighters.size),
}), cyclopes);

// ---- The Hungry Bear
export const grizzlyAttacks = ["rake", "bite", "charge", "slam", "voice", "keen"] as const;
export const GrizzlyMind = component("GrizzlyMind", group({
  // `strength` is the share of its full health and damage that it came with.
  left: num(), since: num(), strength: num(1), stage: tiny(),
  // Where the one it hunts is.
  mark: vec3(),
  state: name("stalk", "wind", "strike", "rest", "reel", "maul"), timer: num(), attack: name(...grizzlyAttacks),
  // The spot that an attack is meant for, which stays put near the end of the
  // tell. `again` is the other paw following the first.
  aim: vec3(), from: vec3(), aimYaw: num(), lead: sign(), side: sign(), again: flag(), hit: flag(), partnerHit: flag(),
  mauledAt: num(-Infinity),
  // When it last did each of the things it does.
  usedAt: fixed(num(-Infinity), grizzlyAttacks.length),
  // When it next has something to say, and how much it has said of each kind.
  speaksAt: num(), said: fixed(tiny(), moments.length),
  pace: num(), turnRate: num(), reeling: num(), drift: vec3(), warned: flag(),
}), grizzlies);
export const GrizzlyEntrance = component("GrizzlyEntrance", group({ time: num(), screamed: flag(), walkSeconds: maybe() }), grizzlies);
// Whoever it has between its teeth.
export const Mauling = component("Mauling", group({ who: entity(), presses: tiny(), hurt: num(), whips: tiny() }), grizzlies);
// How it holds itself. The skeleton follows from this, the legs, and where it
// stands. `reach` is the share of a leg that swings freely towards `paw`, and
// `swipe` turns its palm to face the way it swings.
export const grizzlyDials = ["rise", "crouch", "surge", "sway", "pitch", "roll", "chestPitch", "chestYaw", "neckPitch", "neckYaw",
  "headPitch", "headYaw", "headRoll", "jaw", "swipe", "squat", "arch"] as const;
export const GrizzlyPose = component("GrizzlyPose", group({
  dial: fixed(num(), grizzlyDials.length), drive: fixed(num(), grizzlyDials.length), reach: fixed(num(), 4), paw: fixed(vec3(), 4),
  // The last blow, and how it shook the body.
  kickAge: num(9), kick: vec3(), kicked: tiny(),
}), grizzlies);
export const GrizzlyLegs = component("GrizzlyLegs", fixed(group({
  planted: vec3(), from: vec3(), yaw: num(), fromYaw: num(), since: num(), u: num(), lift: num(), tip: num(), raised: tiny(),
}), 4), grizzlies);
// How far it is in its stride, how much of that is a gallop, how much it moves at
// all, how fast it goes and turns, and how far its shoulders turn ahead of its hips.
export const GrizzlyGait = component("GrizzlyGait", group({
  phase: num(), run: num(), go: num(), speed: num(), turn: num(), bend: num(), yaw: num(), stand: num(.6), busy: tiny(),
}), grizzlies);
export const GrizzlyDying = component("GrizzlyDying", group({ ...cutFields, strike: int() }), grizzlies);

// ---- Things in the air
export const Shot = component("Shot", group({
  kind: name("rock", "greatarrow"), damage: num(), turn: quat(), distance: num(),
  // Who threw it.
  by: entity(),
}), shots);
// An arrow that has come down. It hurts nobody, and nothing waits for it.
export const Stuck = component("Stuck", group({ left: num(), inSoil: flag() }), shots);
// One breath of acid. Its drops fly on after the beak has shut, or the bird
// has died, and together they can hurt only so often.
export const AcidStream = component("AcidStream", group({ damage: num(), nextHit: num(-Infinity), hits: tiny() }), streams);
export const Drop = component("AcidDrop", group({ stream: entity(), index: tiny(), life: num() }), drops);
export const Bomb = component("Bomb", group({
  by: entity(), slot: tiny(), from: vec3(), target: vec3(), thrownAt: num(), duration: num(), strike: int(),
}), bombs);
export const Round = component("PistolRound", group({
  by: entity(), direction: vec3(), limit: num(), strike: int(), start: num(), distance: num(), muzzle: num(),
  struck: members(enemies.size), hitChimera: flag(),
}), rounds);

// ---- The keeper's lifts
// Each seat has its own, and only its fighter may take what it brings.
export const Lift = component("Lift", group(keeperVisit), lifts);

// ---- Trees that a blade has touched
// The rest of the wood follows from the seed.
export const Scarred = component("Scarred", group({
  column: int(), row: int(), damage: num(),
  marks: list({ point: vec3(), normal: vec3(), size: num() }, 3),
  felled: optional({ ring: tiny(), travel: vec3(), speed: num(), at: num() }),
}), trees);

// ---- Questions the rules ask
export const living = {
  enemies: new Selection(Enemy, Health),
  fighters: new Selection(Runner, Health),
  // Those a blow can reach and an enemy will hunt.
  standing: new Selection(Runner, Health, without(Downed, Away, Gone, Fallen)),
  // On their feet, more or less, and on the ground or on the way there.
  upright: new Selection(Runner, without(Knocked, Gone)),
  thrown: new Selection(Runner, Knocked, without(Gone)),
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


