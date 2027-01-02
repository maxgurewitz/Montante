import { bestiary, jackalFirstWave, jackalForm, apeFolk } from "../bestiary";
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
  // The pommel is shown here.
  pommel?: true;
  // The strikes at somebody he moves away from, which only this one has so far.
  leaving?: true;
  // A study of horns and teeth. One of each kind stands in an arc, in front of a
  // low sun, and they can hold still.
  horns?: true;
  // A study of the four seasons, with a switch between them.
  seasons?: true;
  // There with the weather of each season, and buttons to start and hold it.
  weather?: true;
  // The far land shows whenever it is quiet. Nobody but ordinary packs comes.
  vista?: true;
  // The far land behind the whole campaign, with all the views that show it.
  farLand?: true;
  // There it is only for the music, of the seasons or of the bosses.
  music?: "seasons" | "bosses";
  stand?: readonly [x: number, z: number];
  // Scenes that play by themselves, to judge tricks that may make the picture better.
  looks?: true;
  // Only reached by its address.
  unlisted?: true;
}
const besideOak = [7.5, 3] as const;
export const fixtures = [
  // No study, but the run for two that the title leads to.
  { id: "co-op", label: "Co-op", wave: 1, campaign: true, unlisted: true },
  { id: "wheellock", label: "Wheellock pistol", wave: 1, offer: "wheellock", repeats: true, stand: besideOak },
  { id: "vista", label: "The far land", wave: 1, vista: true, ponds: true },
  { id: "far-land-game", label: "The far land · full game", wave: 1, campaign: true, farLand: true },
  { id: "seasons", label: "The four seasons", wave: 2, repeats: true, seasons: true, ponds: true },
  { id: "weather", label: "Weather of the seasons", wave: 2, repeats: true, seasons: true, weather: true, ponds: true },
  { id: "season-music", label: "Music of the seasons", wave: 2, repeats: true, seasons: true, music: "seasons", ponds: true },
  { id: "boss-music", label: "Music of the bosses", wave: 5, seasons: true, music: "bosses", picks: true },
  { id: "chimera", label: "Chimera boss", wave: 5 },
  { id: "centipede", label: "The Contankerous Centipede", wave: 5, stand: besideOak },
  { id: "cyclops", label: "The Mistaken Cyclops", wave: 5, gifts: ["sanguine-amethyst"], stand: besideOak },
  { id: "grizzly", label: "The Hungry Bear", wave: 15, stand: besideOak },
  { id: "cinder-bombs", label: "Cinder bombs combat", wave: 3, gifts: ["cinder-bombs"] },
  { id: "gale-gloves", label: "Gale gloves combat", wave: 3, gifts: ["gale-gloves"] },
  { id: "grafted-whirlwind", label: "Gale gloves + Grafted point", wave: 3, gifts: ["gale-gloves", "grafted-point"] },
  // No build has them (see armbands.ts).
  ...import.meta.env.DEV ? [{ id: "berserker-armbands", label: "Berserker armbands combat", wave: 3, gifts: ["berserker-armbands"] }] as const : [],
  { id: "dog-collar", label: "Dog collar combat", wave: 3, offer: "dog-collar", stand: besideOak },
  { id: "monkey", label: "Rock-throwing monkey", wave: 1, drill: apeFolk },
  { id: "jackal", label: "Jackal greatbow", wave: jackalFirstWave, drill: jackalForm, gifts: ["feather-cloak"] },
  { id: "answers", label: "Strikes that fit the moment", wave: 3, picks: true },
  { id: "pommel", label: "Pommel strike", wave: 3, picks: true, pommel: true },
  { id: "leaving", label: "Strikes while moving away", wave: 3, picks: true, leaving: true },
  { id: "horns", label: "Horns and teeth · new surface", wave: 3, picks: true, horns: true, stand: [15, 10] },
  { id: "looks", label: "Nine new looks", wave: 3, looks: true, ponds: true },
  // Where the recordings of the encyclopedia are made.
  { id: "encyclopedia", label: "Encyclopedia recordings", wave: 1, stand: [9, 9], unlisted: true },
] as const satisfies readonly Fixture[];
// Long enough for the camera to go up to the horizon, stay a little and be back.
export const outlookQuiet = 10;
export const outlooksOver = ({ vista, farLand }: Fixture) => !!vista || !!farLand;
export type FixtureId = typeof fixtures[number]["id"];
// Whom a fight can be picked against. Without a name it is a mix of everyone but
// the bosses.
export const bossKinds = ["chimera", "centipede", "cyclops", "grizzly"] as const;
export const foes = [...bestiary.map(({ species }) => species), ...bossKinds] as const;
export type Foe = typeof foes[number];
// Who stands in the study of horns and teeth, and which way one looks at them:
// towards the evening sun.
export const horned = ["wolf", "goat", "crocodile", "bull", "hyena"] as const satisfies readonly Foe[];
export const hornsYaw = 1.12, hornsHour = 17.1;
export const formOf = (foe: Foe) => bestiary.findIndex(({ species }) => species === foe);
export const mostFoes = 9, usualFoes = 3;
export const isBoss = (foe: Foe | undefined): foe is typeof bossKinds[number] => bossKinds.some(kind => kind === foe);
export const fixtureIds = fixtures.map(f => f.id);

const campaign: Fixture = { id: "", label: "Normal game", wave: 1, campaign: true };
export const fixtureOf = (id: FixtureId | undefined): Fixture => fixtures.find(f => f.id === id) ?? campaign;
