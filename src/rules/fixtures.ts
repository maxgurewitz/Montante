import { jackalFirstWave, jackalForm, monkeyForm, vultureForm } from "../bestiary";
import type { GiftId } from "./schema";

// A shortcut to one part of the game, for checking it by hand. Everything
// that isn't named here plays exactly as in an ordinary run.
export interface Fixture {
  id: string;
  label: string;
  wave: number;
  gifts?: readonly GiftId[];
  // The whole campaign, opened by the keeper's gift.
  campaign?: true;
  // Open ground, without ponds or the opening oak.
  bare?: true;
  // Nobody comes. The fighter, or the land, is what there is to look at.
  quiet?: true;
  // A switch keeps the enemies away. Nothing announces the waves.
  optionalEnemies?: true;
  // The first wave is one of these alone.
  drill?: number;
  // The same encounter comes back at the same hour.
  repeats?: true;
  stand?: readonly [x: number, z: number];
  // The land it is played on, unless the address names another.
  seed?: number;
}
const besideOak = [7.5, 3] as const;
export const fixtures = [
  { id: "co-op", label: "Co-op · two fighters", wave: 1, campaign: true },
  { id: "wheellock", label: "Wheellock pistol", wave: 1, bare: true, repeats: true, stand: besideOak },
  { id: "riding-boots", label: "Tan breeches & riding boots", wave: 2, bare: true, quiet: true, stand: besideOak },
  { id: "vertical-aim", label: "Contextual vertical aiming", wave: 2, bare: true, stand: besideOak },
  { id: "water", label: "Water · shallow ponds", wave: 2, repeats: true, optionalEnemies: true, stand: [8, 1.7] },
  { id: "footwork", label: "Footwork", wave: 2, bare: true, quiet: true, stand: besideOak },
  // Lush and worn turf, bare soil and a tall stand, all in the first picture.
  { id: "short-grass", label: "Short grass", wave: 2, bare: true, repeats: true, optionalEnemies: true, stand: [10, 3], seed: 180 },
  // This oak stands where the seeded shale field meets turf and exposed soil.
  { id: "lighting-study", label: "Terrain lighting bake", wave: 1, bare: true, quiet: true, stand: [27.1, 31.1] },
  { id: "chimera", label: "Chimera boss", wave: 5, bare: true },
  { id: "centipede", label: "The Contankerous Centipede", wave: 5, bare: true, stand: besideOak },
  { id: "boss-reward", label: "Post-boss reward", wave: 5, bare: true },
  { id: "cinder-bombs", label: "Cinder bombs combat", wave: 3, bare: true, gifts: ["cinder-bombs"] },
  { id: "gale-gloves", label: "Gale gloves combat", wave: 3, bare: true, gifts: ["gale-gloves"] },
  { id: "grafted-whirlwind", label: "Gale gloves + Grafted point", wave: 3, bare: true, gifts: ["gale-gloves", "grafted-point"] },
  { id: "berserker-armbands", label: "Berserker armbands combat", wave: 3, bare: true, gifts: ["berserker-armbands"] },
  { id: "minotaur", label: "Minotaur heavy attack", wave: 1, bare: true, drill: 0 },
  { id: "monkey", label: "Rock-throwing monkey", wave: 1, bare: true, drill: monkeyForm },
  { id: "turkey-vulture", label: "Turkey vulture · acid stream", wave: 2, bare: true, drill: vultureForm, stand: besideOak },
  { id: "jackal", label: "Jackal greatbow", wave: jackalFirstWave, bare: true, drill: jackalForm, gifts: ["feather-cloak"] },
] as const satisfies readonly Fixture[];
export type FixtureId = typeof fixtures[number]["id"];
export const fixtureIds = fixtures.map(f => f.id);

const campaign: Fixture = { id: "", label: "Normal game", wave: 1, campaign: true };
export const fixtureOf = (id: FixtureId | undefined): Fixture => fixtures.find(f => f.id === id) ?? campaign;
