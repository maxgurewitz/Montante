import { bestiary } from "../bestiary";
import type { GiftId } from "./schema";

// A shortcut to one part of the game, for checking it by hand. Everything
// that isn't named here plays exactly as in an ordinary run.
export interface Fixture {
  id: string;
  label: string;
  wave: number;
  gifts?: readonly GiftId[];
  // The whole campaign, opened by the keeper's gift. The others play on open
  // ground, without ponds unless they ask for them.
  campaign?: true;
  ponds?: true;
  // The same encounter comes back at the same hour.
  repeats?: true;
  // Who comes, and how many of them, is picked beside the picture. The same
  // fight then comes back each time it is won, without a gift from the keeper.
  picks?: true;
  // The strikes at somebody he moves away from, which only this one has so far.
  leaving?: true;
  // A study of the four seasons, with a switch between them.
  seasons?: true;
  // There with the weather of each season, and buttons to start and hold it.
  weather?: true;
  // The far land shows whenever it is quiet. Nobody but ordinary packs comes.
  vista?: true;
  // There it is only for the music, of the seasons or of the bosses.
  music?: "seasons" | "bosses";
  stand?: readonly [x: number, z: number];
  // Only reached by its address.
  unlisted?: true;
}
const besideOak = [7.5, 3] as const;
export const fixtures = [
  // No study, but the run for two that the title leads to.
  { id: "co-op", label: "Co-op", wave: 1, campaign: true, unlisted: true },
  { id: "vista", label: "The far land", wave: 1, vista: true, ponds: true },
  { id: "seasons", label: "The four seasons", wave: 2, repeats: true, seasons: true, ponds: true },
  { id: "weather", label: "Weather of the seasons", wave: 2, repeats: true, seasons: true, weather: true, ponds: true },
  { id: "season-music", label: "Music of the seasons", wave: 2, repeats: true, seasons: true, music: "seasons", ponds: true },
  { id: "boss-music", label: "Music of the bosses", wave: 5, seasons: true, music: "bosses", picks: true },
  { id: "chimera", label: "Chimera boss", wave: 5 },
  { id: "centipede", label: "The Contankerous Centipede", wave: 5, stand: besideOak },
  { id: "cyclops", label: "The Mistaken Cyclops", wave: 5, gifts: ["sanguine-amethyst"], stand: besideOak },
  { id: "grizzly", label: "The Hungry Bear", wave: 15, stand: besideOak },
  // No build has them (see armbands.ts).
  ...import.meta.env.DEV ? [{ id: "berserker-armbands", label: "Berserker armbands combat", wave: 3, gifts: ["berserker-armbands"] }] as const : [],
  { id: "answers", label: "Strikes that fit the moment", wave: 3, picks: true },
  { id: "leaving", label: "Strikes while moving away", wave: 3, picks: true, leaving: true },
  // Where the recordings of the encyclopedia are made.
  { id: "encyclopedia", label: "Encyclopedia recordings", wave: 1, stand: [9, 9], unlisted: true },
] as const satisfies readonly Fixture[];
export type FixtureId = typeof fixtures[number]["id"];
// Whom a fight can be picked against. Without a name it is a mix of everyone but
// the bosses.
export const bossKinds = ["chimera", "centipede", "cyclops", "grizzly"] as const;
export const foes = [...bestiary.map(({ species }) => species), ...bossKinds] as const;
export type Foe = typeof foes[number];
export const formOf = (foe: Foe) => bestiary.findIndex(({ species }) => species === foe);
export const mostFoes = 9, usualFoes = 3;
export const isBoss = (foe: Foe | undefined): foe is typeof bossKinds[number] => bossKinds.some(kind => kind === foe);
export const fixtureIds = fixtures.map(f => f.id);

const campaign: Fixture = { id: "", label: "Normal game", wave: 1, campaign: true };
export const fixtureOf = (id: FixtureId | undefined): Fixture => fixtures.find(f => f.id === id) ?? campaign;
