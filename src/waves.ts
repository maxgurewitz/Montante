export function isBossWave(wave: number) {
  return wave % 5 === 0;
}

// Boss victories have their own full refill when the boss dies.
export function waveHealTarget(clearedWave: number, health: number, maxHealth: number) {
  const amount = isBossWave(clearedWave + 1) ? 36 : 12;
  return Math.min(maxHealth, health + amount);
}
