export function isBossWave(wave: number) {
  return wave % 5 === 0;
}

// ---- How hard each wave is
// A campaign opens gently, and reaches the old difficulty this many waves later.
// Practice fixtures skip the easing.
const easedWaves = 5;
const level = (wave: number, eased: boolean) => eased ? wave - easedWaves : wave;

export function packSize(wave: number) { return 3 + 2 * (wave - 1); }
// How many may be on their feet together. The eased climb runs from two on wave
// one to nine on wave eleven, where the shifted curve would have arrived.
export function aliveAtOnce(wave: number, eased: boolean) {
  return Math.min(9, eased ? Math.round(2 + .7 * (wave - 1)) : wave + 3);
}
// Below one at first, and never more than 1.6.
export function enemyDamageScale(wave: number, eased: boolean) {
  return 1 + Math.min(.6, (level(wave, eased) - 1) * .03);
}
export function enemyPaceBonus(wave: number, eased: boolean) {
  return Math.min(2, level(wave, eased) * .05);
}
// The share of a boss's full health and damage. Its pauses between attacks are
// longer by the same measure. The fourth boss is the first at full strength.
export function bossStrength(wave: number, eased: boolean) {
  return eased ? Math.min(10, 6 + Math.ceil(wave / 5)) / 10 : 1;
}

// Boss victories have their own full refill when the boss dies.
export function waveHealTarget(clearedWave: number, health: number, maxHealth: number) {
  const amount = isBossWave(clearedWave + 1) ? 36 : 12;
  return Math.min(maxHealth, health + amount);
}
