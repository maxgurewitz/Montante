import { bestiary, jackalFirstWave, jackalForm, monkeyForm } from "../bestiary";
import type { GiftId } from "./schema";

// A shortcut to one part of the game, for checking it by hand. Everything
// that isn't named here plays exactly as in an ordinary run.
export interface Fixture {
  id: string;
  label: string;
  wave: number;
  gifts?: readonly GiftId[];
  // The keeper opens it with this gift alone on the cloth.
  offer?: GiftId;
  // The whole campaign, opened by the keeper's gift. The others play on open
  // ground, without ponds unless they ask for them.
  campaign?: true;
  ponds?: true;
  // The first wave is one of these alone.
  drill?: number;
  // The same encounter comes back at the same hour.
  repeats?: true;
  // Who comes, and how many of them, is picked beside the picture. The same
  // fight then comes back each time it is won, without a gift from the keeper.
  picks?: true;
  // The pistol is handled in the way that is being tried out.
  handling?: true;
  // A study of the hair of the enemies. They come in a row and can hold still.
  hair?: true;
  // A study of the four seasons, with a switch between them.
  seasons?: true;
  // A study of the new oaks, through the same seasons.
  oaks?: true;
  // There it is only for the music, of the seasons or of the bosses.
  music?: "seasons" | "bosses";
  // The fighter's new face is looked at from near by.
  face?: true;
  stand?: readonly [x: number, z: number];
  // Only reached by its address.
  unlisted?: true;
}
const besideOak = [7.5, 3] as const;
export const fixtures = [
  { id: "co-op", label: "Co-op · two fighters", wave: 1, campaign: true },
  { id: "wheellock", label: "Wheellock pistol", wave: 1, offer: "wheellock", repeats: true, stand: besideOak },
  { id: "pistol-handling", label: "Pistol handling · new moves", wave: 3, gifts: ["wheellock"], picks: true, handling: true },
  { id: "face", label: "New face for the fighter", wave: 1, repeats: true, face: true, stand: besideOak },
  { id: "seasons", label: "The four seasons", wave: 2, repeats: true, seasons: true, ponds: true },
  { id: "oaks", label: "New oaks", wave: 2, repeats: true, seasons: true, oaks: true, ponds: true },
  { id: "season-music", label: "Music of the seasons", wave: 2, repeats: true, seasons: true, music: "seasons", ponds: true },
  { id: "boss-music", label: "Music of the bosses", wave: 5, seasons: true, music: "bosses", picks: true },
  { id: "chimera", label: "Chimera boss", wave: 5 },
  { id: "centipede", label: "The Contankerous Centipede", wave: 5, stand: besideOak },
  { id: "cyclops", label: "The Mistaken Cyclops", wave: 5, gifts: ["sanguine-amethyst"], stand: besideOak },
  { id: "grizzly", label: "The Hungry Bear", wave: 15, stand: besideOak },
  { id: "cinder-bombs", label: "Cinder bombs combat", wave: 3, gifts: ["cinder-bombs"] },
  { id: "gale-gloves", label: "Gale gloves combat", wave: 3, gifts: ["gale-gloves"] },
  { id: "grafted-whirlwind", label: "Gale gloves + Grafted point", wave: 3, gifts: ["gale-gloves", "grafted-point"] },
  { id: "berserker-armbands", label: "Berserker armbands combat", wave: 3, gifts: ["berserker-armbands"] },
  { id: "dog-collar", label: "Dog collar combat", wave: 3, offer: "dog-collar", stand: besideOak },
  { id: "monkey", label: "Rock-throwing monkey", wave: 1, drill: monkeyForm },
  { id: "jackal", label: "Jackal greatbow", wave: jackalFirstWave, drill: jackalForm, gifts: ["feather-cloak"] },
  { id: "answers", label: "Strikes that fit the moment", wave: 3, picks: true },
  { id: "hair", label: "New looks for the enemies", wave: 3, picks: true, hair: true },
  // Where the recordings of the encyclopedia are made.
  { id: "encyclopedia", label: "Encyclopedia recordings", wave: 1, stand: [9, 9], unlisted: true },
] as const satisfies readonly Fixture[];
export type FixtureId = typeof fixtures[number]["id"];
// Whom a fight can be picked against. Without a name it is a mix of everyone but
// the bosses.
export const bossKinds = ["chimera", "centipede", "cyclops", "grizzly"] as const;
type Species = Exclude<typeof bestiary[number]["species"], `folk-${string}`>;
export const foes = [...bestiary.map(({ species }) => species).filter((name): name is Species => !name.startsWith("folk-")), ...bossKinds] as const;
export type Foe = typeof foes[number];
// Those with a coat, in the order in which they stand for the study of the hair.
export const furred = ["monkey", "hyena", "wolf", "bull", "goat", "jackal"] as const satisfies readonly Foe[];
// Those that were drawn anew as something nearly human, in the same study.
export const redrawn = ["monkey", "hyena", "crocodile", "wolf", "goat"] as const satisfies readonly Foe[];
export const formOf = (foe: Foe, folk: boolean) => {
  const anew = folk ? bestiary.findIndex(({ species }) => species === `folk-${foe}`) : -1;
  return anew < 0 ? bestiary.findIndex(({ species }) => species === foe) : anew;
};
export const mostFoes = 9, usualFoes = 3;
export const isBoss = (foe: Foe | undefined): foe is typeof bossKinds[number] => bossKinds.some(kind => kind === foe);
export const fixtureIds = fixtures.map(f => f.id);

const campaign: Fixture = { id: "", label: "Normal game", wave: 1, campaign: true };
export const fixtureOf = (id: FixtureId | undefined): Fixture => fixtures.find(f => f.id === id) ?? campaign;
