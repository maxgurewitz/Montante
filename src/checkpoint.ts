import { rewards, type RewardId } from "./bossRewards";
import type { BossKind } from "./bestiary";

// A run is saved between fights, never in the middle of one. "reward" means
// the boss is dead and the keeper still owes the fighter a gift.
export type Checkpoint = {
  version: 1;
  seed: number;
  wave: number;
  stage: "fight" | "reward";
  health: number;
  kills: number;
  owned: RewardId[];
  defeated: BossKind[];
  lastBoss?: BossKind;
};
const key = "montante-run";
const bosses: readonly BossKind[] = ["chimera", "centipede"];

export function readCheckpoint(text: string | null | undefined): Checkpoint | undefined {
  if (!text) return;
  let save: Partial<Checkpoint> | null;
  try { save = JSON.parse(text); } catch { return; }
  if (!save || save.version !== 1 || (save.stage !== "fight" && save.stage !== "reward")) return;
  const whole = (n: unknown, low: number): n is number => Number.isInteger(n) && (n as number) >= low;
  if (!Number.isInteger(save.seed) || !whole(save.wave, 1) || !whole(save.kills, 0)) return;
  if (typeof save.health !== "number" || !(save.health > 0 && save.health <= 100)) return;
  if (!Array.isArray(save.owned) || !Array.isArray(save.defeated)) return;
  const known = new Set<string>(rewards.map(item => item.id));
  return {
    version: 1, seed: save.seed!, wave: save.wave, stage: save.stage, health: save.health, kills: save.kills,
    // A gift can be renamed or retired between visits. Keep the rest of the run.
    owned: [...new Set(save.owned.filter(id => known.has(id)))],
    defeated: [...new Set(save.defeated.filter(kind => bosses.includes(kind)))],
    lastBoss: bosses.includes(save.lastBoss!) ? save.lastBoss : undefined,
  };
}

export function loadRun(): Checkpoint | undefined {
  try { return readCheckpoint(localStorage.getItem(key)); } catch { /* Optional storage. */ }
}
export function saveRun(save: Checkpoint | undefined) {
  try {
    if (save) localStorage.setItem(key, JSON.stringify(save));
    else localStorage.removeItem(key);
  } catch { /* Optional storage. */ }
}
