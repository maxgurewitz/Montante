export const hitsBySize = { small: 1, medium: 2, large: 3 } as const;

export const bestiary = [
  {
    species: "bull",
    tailSegments: 5,
    size: 1.48,
    sizeClass: "large",
    damage: 25,
    frequency: 1,
    mass: 2.2,
    releaseAt: 0.38,
    contactAt: 0.7,
    recoverAt: 0.77,
    pace: 2.05,
    stride: 0.95,
    hip: 1.32,
    pitch: -0.38,
    attackTime: 2.12,
    lunge: 8.2,
  },
  {
    species: "crocodile",
    tailSegments: 8,
    size: 1.16,
    sizeClass: "medium",
    damage: 18,
    frequency: 0,
    mass: 1.32,
    releaseAt: 0.34,
    contactAt: 0.5,
    recoverAt: 0.57,
    pace: 2.54,
    stride: 1.08,
    hip: 1.16,
    pitch: -1.14,
    attackTime: 2.14,
    lunge: 3.5,
  },
  {
    species: "goat",
    tailSegments: 2,
    size: 1.0,
    sizeClass: "medium",
    damage: 15,
    frequency: 0,
    mass: 0.96,
    releaseAt: 0.43,
    contactAt: 0.63,
    recoverAt: 0.7,
    pace: 2.43,
    stride: 1.18,
    hip: 1.57,
    pitch: -0.17,
    attackTime: 1.32,
    lunge: 3.1,
  },
  {
    species: "wolf",
    tailSegments: 5,
    size: 0.95,
    sizeClass: "small",
    damage: 12,
    frequency: 0,
    mass: 0.91,
    releaseAt: 0.4,
    contactAt: 0.61,
    recoverAt: 0.68,
    pace: 3.08,
    stride: 1.26,
    hip: 1.39,
    pitch: -0.9,
    attackTime: 1.36,
    lunge: 4,
  },
  {
    species: "hyena",
    tailSegments: 3,
    size: 0.79,
    sizeClass: "small",
    damage: 6,
    frequency: 0,
    mass: 0.59,
    releaseAt: 0.43,
    contactAt: 0.63,
    recoverAt: 0.78,
    pace: 2.66,
    stride: 0.85,
    hip: 1.14,
    pitch: -0.78,
    attackTime: 3.25,
    lunge: 2,
  },
  {
    species: "monkey",
    liveLimit: 3,
    tailSegments: 7,
    size: .60,
    sizeClass: "small",
    damage: 9,
    frequency: 0,
    mass: .46,
    releaseAt: 0.35,
    contactAt: 0.59,
    recoverAt: 0.69,
    pace: 2.95,
    stride: .83,
    hip: 1.03,
    pitch: -.61,
    attackTime: 0.95,
    lunge: 2.55,
  },
  {
    species: "jackal",
    liveLimit: 1,
    tailSegments: 5,
    size: 1.41,
    sizeClass: "large",
    damage: 20,
    frequency: 1,
    mass: 2.05,
    releaseAt: .46,
    contactAt: .65,
    recoverAt: .78,
    pace: 1.95,
    stride: 1.12,
    hip: 1.49,
    pitch: -.12,
    attackTime: 1.65,
    lunge: 1.32,
  },
  {
    species: "turkey-vulture",
    liveLimit: 1,
    tailSegments: 1, size: 1, sizeClass: "medium", damage: 6,
    frequency: 2,
    mass: .91, releaseAt: .36, contactAt: .53, recoverAt: .76,
    pace: 2.25, stride: .78, hip: .94, pitch: -.66, attackTime: 2.35, lunge: 0,
  },
  // The animals as the game has them, something between a beast and a person.
  // Each fights and sounds as the plain one that it is `like`, which no longer
  // comes itself.
  {
    species: "folk-crocodile", like: 1, liveLimit: 1, tailSegments: 8, size: 1.55, sizeClass: "large", damage: 25, frequency: 2,
    mass: 2.6, releaseAt: .34, contactAt: .5, recoverAt: .57, pace: 2.15, stride: .76, hip: .86, pitch: -1.02, attackTime: 2.6, lunge: 4.2,
  },
  {
    species: "folk-goat", like: 2, tailSegments: 2, size: 1.08, sizeClass: "medium", damage: 15, frequency: 4,
    mass: 1.02, releaseAt: .43, contactAt: .63, recoverAt: .7, pace: 2.43, stride: .92, hip: 1.40, pitch: -.17, attackTime: 1.32, lunge: 3.1,
  },
  {
    species: "folk-wolf", like: 3, tailSegments: 5, size: 1.05, sizeClass: "small", damage: 12, frequency: 5,
    mass: .91, releaseAt: .4, contactAt: .61, recoverAt: .68, pace: 3.08, stride: .98, hip: 1.29, pitch: -.62, attackTime: 1.36, lunge: 4,
  },
  {
    species: "folk-hyena", like: 4, tailSegments: 3, size: .80, sizeClass: "small", damage: 6, frequency: 7,
    mass: .59, releaseAt: .43, contactAt: .63, recoverAt: .78, pace: 2.66, stride: .80, hip: .90, pitch: -.62, attackTime: 3.25, lunge: 2,
  },
  {
    species: "folk-monkey", like: 5, liveLimit: 3, tailSegments: 7, size: .70, sizeClass: "small", damage: 9, frequency: 3,
    mass: .46, releaseAt: .35, contactAt: .59, recoverAt: .69, pace: 2.95, stride: .70, hip: .75, pitch: -.22, attackTime: .95, lunge: 2.55,
  },
] as const;

// Which of the plain animals each one takes after.
export const kin = bestiary.map((entry, form) => "like" in entry ? entry.like : form);
export const crocForm = bestiary.findIndex(entry => entry.species === "folk-crocodile");
// Every animal has a number of its own, from which its kind follows and what is
// odd about it. The later kinds leave the oddities of the first as they were.
export const oddity = (variant: number) => variant % bestiary.length + crocForm * Math.floor(variant / bestiary.length);
export const isFolk = (form: number) => form >= crocForm;
// What comes in place of a plain animal, and everything else as it is.
export const heirOf = (form: number) => { const heir = bestiary.findIndex(entry => "like" in entry && entry.like === form); return heir < 0 ? form : heir; };
// Everyone that a game can meet.
export const cast = bestiary.map((_, form) => form).filter(form => heirOf(form) === form);

// Scale time spent preparing an attack, independently of travel and recovery.
// The pose timeline and its contact markers stay in their original units.
export const enemyWindupScale = 2/3;

// Extra seconds spent loading the first push with both feet planted, before scaling.
export const meleeAttacks = [
  { reach:1.8, radius:.49, strength:1, open:.445, range:7.4, windup:.45 },
  { reach:1.65, radius:.43, strength:.84, open:.39, range:4.1, windup:.38 },
  // The ram strikes with its brow alone, once the neck begins to whip. The rush
  // is quick, so a narrow blow leaves time to step aside.
  { reach:1.64, radius:.18, strength:.92, open:.60, range:4.2, windup:.38 },
  { reach:1.42, radius:.36, strength:.83, open:.52, range:6.2, windup:.34 },
  { reach:1.35, radius:.32, strength:.62, open:.45, range:4.2, windup:.32 },
  { reach:.87, radius:.24, strength:.55, open:.35, range:2.9, windup:.29 },
] as const;

// The large crocodile has a fight of its own. Near by it snaps to one side, and
// its tail comes round after. Every few attacks it rears up and falls on its
// prey, or, from farther off, may coil its long back and spring.
export const crocStrikes = {
  lash: { reach: 2.7, radius: .56, strength: 1, lunge: 2.1 },
  slam: { reach: 3.0, radius: .66, strength: 1.2, lunge: 3.6, shock: 2.1 },
  coil: { reach: 3.1, radius: .56, strength: 1.15, lunge: 6.4 },
} as const;
export type CrocHeavy = "slam" | "coil";
export const crocCoilsFrom = 4;
// For a bite it stands where it is and whips its head round, so it has to come near.
export const crocBitesFrom = 4.4;
// It bites past its prey on the side that its jaws and its tail both come across.
export const crocAside = .08;
const crocAttack = { ...crocStrikes.lash, open: .39, range: 7.6, windup: .42 };
// The wolf rakes with its claws from here, and pounces from as far as the old one.
export const wolfClawsFrom = 3.1;
// The heavier it is, the slower it comes about: at most this much of a turn in a second.
export const turnRate = (form: number) => isFolk(form) ? (6.6 / Math.sqrt(bestiary[form].mass) - .9) * (form === crocForm ? .56 : 1) : Infinity;
// The long body of the crocodile is no quicker when it takes aim, so whoever runs round it gets away.
export const crocAims = 2.3;
// They all fight like the animals they take after, except for this one.
export const fightsAs = (form: number) => form === crocForm ? form : kin[form];
export const attackOf = (form: number) => form === crocForm ? crocAttack : meleeAttacks[form];

export const vultureForm = bestiary.findIndex(entry => entry.species === "turkey-vulture");
export const vultureSpit = {
  range: 8.5, preferredRange: 5.6, duration: bestiary[vultureForm].attackTime,
  release: bestiary[vultureForm].releaseAt, count: 22, interval: .038, damageInterval: .29,
  sweepSpeed: 4.25, turnRate: 1.2, leadSpeed: 2.25,
} as const;

export function acidReleased(phase: number) {
  const elapsed = (phase - vultureSpit.release) * vultureSpit.duration;
  return Math.max(0, Math.min(vultureSpit.count, 1 + Math.floor(elapsed / vultureSpit.interval)));
}

export const ramForm = bestiary.findIndex(entry => entry.species === "goat");
export const monkeyForm = bestiary.findIndex(entry => entry.species === "monkey");

export const monkeyThrow = {
  meleeRange: meleeAttacks[monkeyForm].range, throwRange: 9.5, preferredRange: 6.5,
  duration: 1.32, aimLock: .53, release: .69,
} as const;
export function monkeyAttack(distance: number) {
  if (distance <= monkeyThrow.meleeRange) return "melee";
  if (distance <= monkeyThrow.throwRange) return "throw";
}

export const jackalForm = bestiary.findIndex(entry => entry.species === "jackal");
export const jackalFirstWave = 6;

export type BossKind = "chimera" | "centipede" | "cyclops" | "grizzly";

// They take turns, for as long as a run lasts.
export const bossOrder: readonly BossKind[] = ["chimera", "centipede", "cyclops", "grizzly"];
export const nextBoss = (last?: BossKind) => bossOrder[last ? (bossOrder.indexOf(last) + 1) % bossOrder.length : 0];

type Fallen = Pick<ReadonlySet<BossKind>, "has" | "size">;

export function waveSpawnBag(defeatedBosses: Fallen) {
  const bag: number[] = [];
  for (const [form, species] of bestiary.entries()) {
    if (species.sizeClass === "large" && !defeatedBosses.size) continue;
    if (form === vultureForm && !defeatedBosses.has("centipede")) continue;
    for (let i = 0; i < species.frequency; i++) bag.push(form);
  }
  return bag;
}

// Choose a weighted slot without consuming it until off-screen placement succeeds.
export function waveSpawnSlot(bag: number[], defeatedBosses: Fallen, liveForms: readonly number[], dice: () => number) {
  const counts = new Map<number, number>();
  for (const form of liveForms) counts.set(form, (counts.get(form) ?? 0) + 1);
  const eligibleSlots = () => bag.flatMap((form, slot) => {
    const species = bestiary[form];
    return "liveLimit" in species && (counts.get(form) ?? 0) >= species.liveLimit ? [] : [slot];
  });

  let slots = eligibleSlots();
  // Start a fresh bag if every remaining species is capped. Melee is always available.
  if (!slots.length) {
    bag.length = 0;
    bag.push(...waveSpawnBag(defeatedBosses));
    slots = eligibleSlots();
  }
  return slots[Math.floor(dice() * slots.length)];
}

export const greatbow = {range:14, preferredRange:8.5, meleeRange:3.55,
  duration:3.35, meleeCancelUntil:.59, aimLock:.68, release:.77, damageMultiplier:1.65*.75,
  aimLead:.75, // 0 targets the current position, 1 leads steady movement fully.
  blastRadius:1.15,
} as const;
export const jackalMelee = {
  stomp: {duration:1.95, release:.505, contact:.66, radius:1.95},
  backhand: {duration:1.60, release:.35, contact:.55},
} as const;
export type JackalMelee = keyof typeof jackalMelee;
export type JackalMove = JackalMelee | "bow";

export function jackalAttack(distance:number, last?:JackalMelee):JackalMove | undefined {
  if (distance > greatbow.range) return;
  if (distance > greatbow.meleeRange) return "bow";
  if (distance > 2.45 || last === "stomp") return "backhand";
  return "stomp";
}

// The hyena takes three alternating steps through its combination. Movement,
// poses and contact windows read the same local beat.
const hyenaBeats = [0, .36, .62, 1];
export function strikeBeat(form: number, cycle: number) {
  const t = Math.min(1, Math.max(0, cycle));
  if (kin[form] !== 4) return { beat: 0, phase: t, count: 1, span: 1 };
  // First swipe announces the combo, the return is fast, the last has weight.
  const beat = t < hyenaBeats[1] ? 0 : t < hyenaBeats[2] ? 1 : 2;
  const start = hyenaBeats[beat], end = hyenaBeats[beat+1];
  return { beat, phase: (t - start) / (end - start), count: 3, span: end - start };
}

const leapPush=.065, leapBrake=.09, driveSpeed=2/3;
function timingFor(form:number) {
  const {releaseAt,contactAt,recoverAt}=bestiary[form];
  const leap=form===3 || form===monkeyForm, early=leap || form===ramForm;
  const start=early ? releaseAt-leapPush : releaseAt;
  const end=early ? recoverAt+leapBrake : form===0 ? 1 : contactAt+.05;
  const beats=form===4 ? hyenaBeats : [0,1];
  const windows=beats.slice(0,-1).map((at,i)=>{
    const span=beats[i+1]-at;
    return {from:at+span*start,to:at+span*end};
  });
  const push=windows[0].from;
  const release=beats[1]*releaseAt;
  return {leap,end,windows,plant:push*.78,push,release,
    unplant:early ? release : release+beats[1]*(contactAt-releaseAt)*.38};
}
export const meleeTiming=meleeAttacks.map((_,form)=>timingFor(form));
const crocTiming=timingFor(crocForm);
export const timingOf=(form:number)=>form===crocForm ? crocTiming : meleeTiming[form];

// Only spend the part of this tick inside [from,to] at the adjusted rate.
function stretch(previous:number,next:number,from:number,to:number,rate:number) {
  if(previous>=to || next<=from)return next;
  const start=Math.max(previous,from);
  return next-Math.min(next-start,(to-start)/rate)*(1-rate);
}

export function advanceMelee(form:number,previous:number,dt:number,heavyExtra=0) {
  const {attackTime}=bestiary[form];
  const {plant,push,windows}=timingOf(form);
  const {windup}=attackOf(form);
  let next=previous+dt/attackTime;
  // The horn and jaw heavies already have a long, voiced warning. Reserve
  // the last part of that time for the plant so the roar still ends on cue.
  if(previous<push){
    const load=(attackTime+Math.max(0,heavyExtra-windup)/push)*enemyWindupScale;
    const hold=windup*enemyWindupScale/(push-plant);
    next=stretch(previous,next,0,plant,attackTime/load);
    next=stretch(previous,next,plant,push,attackTime/(load+hold));
  }
  // The hyena warns once, then chains three slower advancing swipes.
  for(const {from,to} of windows)next=stretch(previous,next,from,to,driveSpeed);
  return next;
}

// How much of the warning before a blow has gone by, by the clock. The cycle
// runs unevenly through it, and slowest at the end.
export function windupShare(form: number, cycle: number, heavyExtra = 0) {
  const { plant, push } = timingOf(form), { windup } = attackOf(form), load = bestiary[form].attackTime + Math.max(0, heavyExtra - windup) / push;
  const at = (a: number) => a * load + Math.max(0, a - plant) * windup / (push - plant);
  return Math.min(1, Math.max(0, at(Math.min(cycle, push)) / at(push)));
}
// The large crocodile creeps up on its prey before it bites, a step or two, and
// then has as much less to leap. This is how much of that is behind it.
export const crocCreep = .6;
export const creepTravel = (share: number) => { const t = Math.min(1, Math.max(0, (share - .06) / .66)); return crocCreep * (t - Math.sin(4 * Math.PI * t) * .7 / (4 * Math.PI)); };

// The ram's rush: a quick push, an even run and an abrupt stop as it hits.
export function buttDrive(cycle: number) {
  const { contactAt } = bestiary[ramForm], { push } = meleeTiming[ramForm];
  const t = Math.min(1, Math.max(0, (cycle - push) / (contactAt - push))), ramp = .34, brake = .16;
  const start = Math.min(t, ramp), stop = Math.max(0, t - 1 + brake);
  return (start * start / (2 * ramp) + Math.max(0, t - ramp) - stop * stop / (2 * brake)) / (1 - (ramp + brake) / 2);
}

export function attackTravel(form: number, cycle: number) {
  const { beat, phase, count } = strikeBeat(form, cycle);
  const species = bestiary[form];
  const {leap,end}=timingOf(form);
  let drive: number;
  if (form === ramForm) drive = buttDrive(phase);
  else if (leap) {
    // Integrate a short grounded push, constant airborne velocity, then
    // braking over the landing foot. Position and speed agree at liftoff.
    const push = leapPush,
      brake = leapBrake,
      flight = species.recoverAt - species.releaseAt;
    const time = phase - species.releaseAt;
    const ramp = Math.min(push, Math.max(0, time + push));
    const coast = Math.min(flight, Math.max(0, time));
    const settle = Math.min(brake, Math.max(0, time - flight));
    drive =
      ((ramp * ramp) / (2 * push) +
        coast +
        settle -
        (settle * settle) / (2 * brake)) /
      (push * 0.5 + flight + brake * 0.5);
  } else if (form === 0) {
    // Continue travelling through contact and decelerate over two hoof plants.
    const ramp = species.contactAt - species.releaseAt;
    const brake = 1 - species.contactAt;
    const push = Math.min(ramp, Math.max(0, phase - species.releaseAt));
    const coast = Math.max(0, phase - species.contactAt);
    drive =
      ((push * push) / ramp + 2 * coast - (coast * coast) / brake) /
      (ramp + brake);
  } else {
    const t = Math.max(
      0,
      Math.min(1, (phase - species.releaseAt) / (end - species.releaseAt)),
    );
    drive = t * t * (3 - 2 * t);
  }
  return (beat + drive) / count;
}

// ---- Faces that can be read from above
// Made to scale, the faces of these four were only a few dots wide. With these
// sizes the heads of the ram and the wolf are as long as the jackal's. Everyone
// else has the head they were made with.
const headSizes: Partial<Record<typeof bestiary[number]["species"], number>> = {
  "folk-goat": 1.55, "folk-wolf": 1.45, "folk-monkey": 1.3, "folk-hyena": 1.18,
};
export const headSizeOf = (form: number) => headSizes[bestiary[form].species] ?? 1;
// How far above level each of them looks, in radians. The small ones look up at
// the fighter anyway. The jackal shows its face as it is, and so does the
// crocodile, whose long snout is seen from above.
const gazes: Partial<Record<typeof bestiary[number]["species"], number>> = {
  "folk-goat": .42, "folk-wolf": .60, "folk-monkey": .50, "folk-hyena": .65, bull: .30, "turkey-vulture": .25,
};
export const gazeOf = (form: number) => gazes[bestiary[form].species] ?? 0;
