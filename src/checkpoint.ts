import { rewards, type RewardId } from "./bossRewards";
import type { BossKind } from "./bestiary";

// What a run comes down to between two fights, in words that every edition of
// the game understands. "reward" means the boss is dead and the keeper still
// owes the fighter a gift.
export type Checkpoint = {
  version: 1;
  seed: number;
  wave: number;
  stage: "fight" | "reward";
  health: number;
  kills: number;
  // Ticks of play so far. Older saves don't say.
  played?: number;
  owned: RewardId[];
  defeated: BossKind[];
  lastBoss?: BossKind;
  // The other half of a shared run.
  partner?: { health: number; owned: RewardId[] };
};
const bosses: readonly BossKind[] = ["chimera", "centipede", "cyclops", "grizzly"];

export function readCheckpoint(text: string | null | undefined): Checkpoint | undefined {
  if (!text) return;
  let save: Partial<Checkpoint> | null;
  try { save = JSON.parse(text); } catch { return; }
  if (!save || save.version !== 1 || (save.stage !== "fight" && save.stage !== "reward")) return;
  const whole = (n: unknown, low: number): n is number => Number.isInteger(n) && (n as number) >= low;
  if (!Number.isInteger(save.seed) || !whole(save.wave, 1) || !whole(save.kills, 0) || !whole(save.played ?? 0, 0)) return;
  const alive = (health: unknown) => typeof health === "number" && health > 0 && health <= 100;
  if (!alive(save.health) || !Array.isArray(save.owned) || !Array.isArray(save.defeated)) return;
  const known = new Set<string>(rewards.map(item => item.id));
  // A gift can be renamed or retired between visits. Keep the rest of the run.
  const kept = (owned: RewardId[]) => [...new Set(owned.filter(id => known.has(id)))];
  const { partner } = save;
  if (partner !== undefined && !(partner && alive(partner.health) && Array.isArray(partner.owned))) return;
  return {
    version: 1, seed: save.seed!, wave: save.wave, stage: save.stage, health: save.health!, kills: save.kills, played: save.played ?? 0,
    owned: kept(save.owned),
    defeated: [...new Set(save.defeated.filter(kind => bosses.includes(kind)))],
    lastBoss: bosses.includes(save.lastBoss!) ? save.lastBoss : undefined,
    ...(partner && { partner: { health: partner.health, owned: kept(partner.owned) } }),
  };
}
