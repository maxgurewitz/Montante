import { rewardWords } from "../fairyScript";

export type EntryKind = "item" | "move" | "enemy";
export const kindNames: Record<EntryKind, string> = { item: "Items", move: "Moves", enemy: "Enemies" };

// Where the words are the same on every device, one line is enough.
type Words = string | { desktop: string; touch: string };
export interface Entry {
  id: string;
  kind: EntryKind;
  name: string;
  about: string;
  // How to use it, or how to live through it. The recording shows the same
  // thing: tools/encyclopedia/scenes.ts plays the entry with the same id.
  how: Words;
}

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
    about: "It keeps its distance and follows you with its greatbow until the arrow leaves the string. Where the arrow lands, the ground bursts. Up close it stomps and strikes with the back of its hand.",
    how: { desktop: "Run sideways while it draws its bow. Press Space as the arrow leaves the string, and nothing can touch you for half a second. Then close in before the next shot.",
      touch: "Run sideways while it draws its bow. Tap Leap as the arrow leaves the string, and nothing can touch you for half a second. Then close in before the next shot." } },
];

export const howTo = ({ how }: Entry, scheme: Scheme) => typeof how === "string" ? how : how[scheme];
export type Scheme = "desktop" | "touch";
