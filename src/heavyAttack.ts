import { MathUtils, Vector3 } from "three";
import { enemyWindupScale } from "./bestiary";
import { stumbleSteps } from "./stumble";
import { type Columns, num, vec3 } from "./rules/columns";
import { HeroRig } from "./swordsmanPose";

export interface StaggerImpact {
  knockback: number;
  recovery: number;
  launch?: { speed: number; lift: number; spin: number };
}

export interface HeavyAttack extends StaggerImpact {
  windupExtra: number;
}

const greatarrowStagger:StaggerImpact = {knockback:2.8,recovery:1.38};
const greatarrowFall:StaggerImpact = {
  ...greatarrowStagger,
  // Override the upward carry from a leap and let the ragdoll land naturally.
  launch: {speed:4.7, lift:-3.8, spin:2.6},
};
export function greatarrowImpact(airborne:boolean) {
  return airborne ? greatarrowFall : greatarrowStagger;
}

export const stompStagger:StaggerImpact = {knockback:2.7,recovery:1.35};

export const bossStagger: StaggerImpact = { knockback: 2.4, recovery: 1.25 };

export const heavyAttacks = {
  horn:   { windupExtra: .72, knockback: 2.65, recovery: 1.32 },
  jaws:   { windupExtra: .54, knockback: 2.15, recovery: 1.16 },
  slam:   { windupExtra: .80, knockback: 3.00, recovery: 1.45, launch: { speed: 5.6, lift: 4.6, spin: 2.9 } },
  coil:   { windupExtra: .74, knockback: 2.90, recovery: 1.40, launch: { speed: 6.9, lift: 3.9, spin: 3.2 } },
  acid:   { windupExtra: .70, knockback: 2.40, recovery: 1.25, launch: { speed: 5.3, lift: 4.2, spin: 3.0 } },
  pounce: { windupExtra: .56, knockback: 2.85, recovery: 1.38, launch: { speed: 6.3, lift: 4.65, spin: 3.1 } },
  charge: { windupExtra: .68, knockback: 3.20, recovery: 1.52, launch: { speed: 8.0, lift: 5.3, spin: 3.6 } },
} satisfies Record<string, HeavyAttack>;

export function lethalLaunch(strength: number, attack?: StaggerImpact): NonNullable<StaggerImpact["launch"]> {
  if (attack?.launch) return attack.launch;
  if (attack) return { speed: 1.6 + .85 * attack.knockback, lift: 2.5 + .25 * attack.knockback, spin: 2.8 };
  return { speed: .9 + 1.15 * strength, lift: .63 + .55 * strength, spin: 2.1 + .35 * strength };
}

export function heavyHeat(windup: number, released: number) {
  return MathUtils.smoothstep(windup, 0, .58) * (1 - MathUtils.smoothstep(released, .05, .56));
}

// Ranged attacks and jackal melee use a single load phase. A tick can
// cross release, so only compress the time up to that point.
export function advanceAttack(phase: number, dt: number, duration: number, release: number, heavy?: HeavyAttack) {
  if (phase >= release) return phase + dt / duration;
  const loadRate = release / ((duration * release + (heavy?.windupExtra ?? 0)) * enemyWindupScale);
  const loading = Math.min(dt, (release - phase) / loadRate);
  return phase + loading * loadRate + (dt - loading) / duration;
}

const up = new Vector3(0, 1, 0);

export const heavyContacts = [.135, .30, .49, .70, .88], heavyStepHeight = .22;
export const heavyStumble = { ...stumbleSteps, blade: vec3(), grip: vec3(), knockback: num(), recovery: num() };
export type HeavyStumble = Columns<typeof heavyStumble>;

// Remember how the sword was held when the blow came.
export function beginHeavySteps(steps: HeavyStumble, e: number, attack: StaggerImpact, rig: HeroRig) {
  steps.knockback[e] = attack.knockback;
  steps.recovery[e] = attack.recovery;
  steps.blade.at(e).subVectors(rig.bladeTip.getWorldPosition(new Vector3()), rig.bladeHeel.getWorldPosition(new Vector3()))
    .normalize().applyAxisAngle(up, -rig.root.rotation.y);
  rig.spine.worldToLocal(rig.weapon.getWorldPosition(steps.grip.at(e)));
}

export function heavyDistance(steps: HeavyStumble, e: number, t: number) {
  const u = MathUtils.clamp(t / .86, 0, 1);
  return steps.knockback[e] * (1 - (1 - u) ** 1.48);
}
