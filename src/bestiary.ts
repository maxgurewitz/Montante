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
    lunge: 4.8,
  },
  {
    species: "crocodile",
    tailSegments: 8,
    size: 1.16,
    sizeClass: "medium",
    damage: 18,
    frequency: 3,
    mass: 1.32,
    releaseAt: 0.46,
    contactAt: 0.68,
    recoverAt: 0.77,
    pace: 2.54,
    stride: 1.08,
    hip: 1.16,
    pitch: -1.14,
    attackTime: 1.58,
    lunge: 2.8,
  },
  {
    species: "goat",
    tailSegments: 2,
    size: 1.0,
    sizeClass: "medium",
    damage: 15,
    frequency: 4,
    mass: 0.96,
    releaseAt: 0.49,
    contactAt: 0.69,
    recoverAt: 0.79,
    pace: 2.43,
    stride: 1.18,
    hip: 1.57,
    pitch: -0.17,
    attackTime: 1.68,
    lunge: 3.3,
  },
  {
    species: "wolf",
    tailSegments: 5,
    size: 0.95,
    sizeClass: "small",
    damage: 12,
    frequency: 5,
    mass: 0.91,
    releaseAt: 0.39,
    contactAt: 0.72,
    recoverAt: 0.81,
    pace: 3.08,
    stride: 1.26,
    hip: 1.39,
    pitch: -0.9,
    attackTime: 1.57,
    lunge: 4.1,
  },
  {
    species: "hyena",
    tailSegments: 3,
    size: 0.79,
    sizeClass: "small",
    damage: 6,
    frequency: 7,
    mass: 0.59,
    releaseAt: 0.49,
    contactAt: 0.66,
    recoverAt: 0.77,
    pace: 2.66,
    stride: 0.85,
    hip: 1.14,
    pitch: -0.78,
    attackTime: 3.9,
    lunge: 3.5,
  },
  {
    species: "monkey",
    tailSegments: 7,
    size: .60,
    sizeClass: "small",
    damage: 9,
    frequency: 3,
    mass: .46,
    releaseAt: .43,
    contactAt: .69,
    recoverAt: .80,
    pace: 2.95,
    stride: .83,
    hip: 1.03,
    pitch: -.61,
    attackTime: 1.11,
    lunge: 1.9,
  },
  {
    species: "jackal",
    tailSegments: 5,
    size: 1.41,
    sizeClass: "large",
    damage: 24,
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
    tailSegments: 1, size: 1, sizeClass: "medium", damage: 8,
    frequency: 0, // Only the QA encounter supplies this form.
    mass: .91, releaseAt: .36, contactAt: .53, recoverAt: .76,
    pace: 2.25, stride: .78, hip: .94, pitch: -.66, attackTime: 2.35, lunge: 0,
  },
] as const;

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

export const monkeyForm = bestiary.findIndex(entry => entry.species === "monkey");

export const monkeyThrow = {
  meleeRange: 2.9, throwRange: 9.5, preferredRange: 6.5,
  duration: 1.32, aimLock: .53, release: .69,
} as const;
export function monkeyAttack(distance: number) {
  if (distance <= monkeyThrow.meleeRange) return "melee";
  if (distance <= monkeyThrow.throwRange) return "throw";
}

export const jackalForm = bestiary.findIndex(entry => entry.species === "jackal");
export const jackalFirstWave = 6;

export function waveSpawnBag(firstBossDefeated: boolean) {
  const bag: number[] = [];
  for (const [form, species] of bestiary.entries()) {
    if (species.sizeClass === "large" && !firstBossDefeated) continue;
    for (let i = 0; i < species.frequency; i++) bag.push(form);
  }
  return bag;
}

export const greatbow = {range:14, preferredRange:8.5, meleeRange:3.55,
  duration:3.35, meleeCancelUntil:.59, release:.77, damageMultiplier:1.65,
  aimLead:.75, // 0 targets the current position, 1 leads steady movement fully.
  blastRadius:1.15,
} as const;
export const jackalMelee = {
  stomp: {duration:1.95, contact:.66, radius:1.95},
  backhand: {duration:1.60, contact:.55},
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
export function strikeBeat(form: number, cycle: number) {
  const t = Math.min(1, Math.max(0, cycle));
  if (form !== 4) return { beat: 0, phase: t, count: 1 };
  // First swipe announces the combo, the return is fast, the last has weight.
  const beat = t < 0.36 ? 0 : t < 0.62 ? 1 : 2;
  const start = [0, 0.36, 0.62][beat],
    end = [0.36, 0.62, 1][beat];
  return { beat, phase: (t - start) / (end - start), count: 3 };
}
export function attackTravel(form: number, cycle: number) {
  const { beat, phase, count } = strikeBeat(form, cycle);
  const species = bestiary[form];
  const end =
    form === 0 || form === 3 || form === 2
      ? species.recoverAt
      : species.contactAt + 0.05;
  const leap = form === 2 || form === 3;
  let drive: number;
  if (leap) {
    // Integrate a short grounded push, constant airborne velocity, then
    // braking over the landing foot. Position and speed agree at liftoff.
    const push = 0.065,
      brake = 0.09,
      flight = end - species.releaseAt;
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
