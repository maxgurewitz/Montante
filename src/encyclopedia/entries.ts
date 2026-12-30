import { rewardWords } from "../fairyScript";

export type EntryKind = "item" | "move" | "enemy";
export const kindNames: Record<EntryKind, string> = { item: "Items", move: "Moves", enemy: "Enemies" };

// Where the words are the same on every device, one line is enough.
type Words = string | { desktop: string; touch: string };
export interface Entry {
  id: string;
  kind: EntryKind;
  name: string;
  // For an enemy, a little of its story and then how it attacks, in no more than
  // enemyWords words.
  about: string;
  // How to use an item or a move. The recording shows the same thing:
  // tools/encyclopedia/scenes.ts plays the entry with the same id. An enemy has
  // none, as the recording shows how to face it.
  how?: Words;
}

export const enemyWords = 50;
const gloves = rewardWords["gale-gloves"];
export const entries: readonly Entry[] = [
  { id: "gale-gloves", kind: "item", name: gloves.name,
    about: "A whirlwind that cuts everything around you for as long as you keep it turning, up to seven and a half seconds. Then the gloves rest for five.",
    how: { desktop: gloves.effect, touch: gloves.touchEffect } },
  { id: "jumping-slam", kind: "move", name: "Jumping slam",
    about: "The sword comes down with your whole weight behind it, and hits as hard as two ordinary strikes.",
    how: { desktop: "Run at an enemy and press Space. Left-click toward it before you land.",
      touch: "Run at an enemy and tap Leap. Flick the right stick toward it before you land." } },
  { id: "jackal", kind: "enemy", name: "Jackal archer",
    about: "Jackals once guarded this country’s dead. When the mourners stopped coming, they dug up the greatbows buried there and went looking for new graves to fill. It shoots from afar, and its arrows burst where they land. Up close it stomps and backhands." },
];

export const howTo = ({ how }: Entry, scheme: Scheme) => typeof how === "object" ? how[scheme] : how ?? "";
export type Scheme = "desktop" | "touch";
