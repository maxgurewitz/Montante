import { bestiary, heirOf, jackalFirstWave, jackalForm, monkeyForm } from "../bestiary";
import { flows, masterCuts } from "../wheelingStroke";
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
  // The enemies have a temper of their own. Without a choice it is wolves and hyenas.
  wits?: true;
  // Kills that run on into the next move, and cuts into an attack. Each can be
  // set up and looked at by itself.
  flows?: true;
  // A study of horns and teeth. One of each kind stands in an arc, in front of a
  // low sun, and they can hold still.
  horns?: true;
  // A study of the four seasons, with a switch between them.
  seasons?: true;
  // There with the weather of each season, and buttons to start and hold it.
  weather?: true;
  // A study of the shadows on bodies, with a Minotaur beside the fighter.
  shades?: true;
  // There it is only for the music, of the seasons or of the bosses.
  music?: "seasons" | "bosses";
  stand?: readonly [x: number, z: number];
  // Only reached by its address.
  unlisted?: true;
}
const besideOak = [7.5, 3] as const;
export const fixtures = [
  { id: "co-op", label: "Co-op · two fighters", wave: 1, campaign: true },
  { id: "wheellock", label: "Wheellock pistol", wave: 1, offer: "wheellock", repeats: true, stand: besideOak },
  { id: "seasons", label: "The four seasons", wave: 2, repeats: true, seasons: true, ponds: true },
  { id: "weather", label: "Weather of the seasons", wave: 2, repeats: true, seasons: true, weather: true, ponds: true },
  { id: "body-shadows", label: "Shadows on bodies", wave: 2, repeats: true, seasons: true, shades: true, stand: besideOak },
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
  { id: "monkey", label: "Rock-throwing monkey", wave: 1, drill: heirOf(monkeyForm) },
  { id: "jackal", label: "Jackal greatbow", wave: jackalFirstWave, drill: jackalForm, gifts: ["feather-cloak"] },
  { id: "answers", label: "Strikes that fit the moment", wave: 3, picks: true },
  { id: "flow", label: "Kills that flow · master cuts", wave: 3, picks: true, flows: true },
  { id: "tempers", label: "Enemy personalities", wave: 3, picks: true, wits: true },
  { id: "horns", label: "Horns and teeth · new surface", wave: 3, picks: true, horns: true, stand: [15, 10] },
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
// Who stands in the study of horns and teeth, and which way one looks at them:
// towards the evening sun.
export const horned = ["wolf", "goat", "crocodile", "bull", "hyena"] as const satisfies readonly Foe[];
export const hornsYaw = 1.12, hornsHour = 17.1;
export const formOf = (foe: Foe) => heirOf(bestiary.findIndex(({ species }) => species === foe));
export const mostFoes = 9, usualFoes = 3;
export const isBoss = (foe: Foe | undefined): foe is typeof bossKinds[number] => bossKinds.some(kind => kind === foe);
// What can be set up by itself: every way out of a kill, several kills in a row,
// and the cuts into an attack.
export const drillMoves = [...flows, "chain", ...masterCuts] as const;
export type DrillMove = typeof drillMoves[number];
export const fixtureIds = fixtures.map(f => f.id);

const campaign: Fixture = { id: "", label: "Normal game", wave: 1, campaign: true };
export const fixtureOf = (id: FixtureId | undefined): Fixture => fixtures.find(f => f.id === id) ?? campaign;
