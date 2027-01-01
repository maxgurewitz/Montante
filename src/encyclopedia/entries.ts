import { bossOrder } from "../bestiary";
import { armbandWords, rewardWords } from "../fairyScript";
import { type GiftId, pausedGifts } from "../keeperVisit";
import { bossKinds } from "../rules/schema";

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
const item = (id: GiftId, { name, effect, touchEffect }: typeof rewardWords[keyof typeof rewardWords], about: string, how?: Words): Entry =>
  ({ id, kind: "item", name, about, how: how ?? { desktop: effect, touch: touchEffect } });
const worn = (id: keyof typeof rewardWords, about: string, how?: Words) => item(id, rewardWords[id], about, how);
export const entries: readonly Entry[] = [
  worn("feathered-moccasins", "Stitched from the wings of birds that were too fast to catch. The keeper won’t say how he caught them."),
  worn("feather-cloak", "Black feathers, sewn so close that the wind can’t find a way through. It takes you along instead.",
    { desktop: "You leap higher. Press Space again in midair to climb, and hold it as you fall to glide. Steer with WASD.",
      touch: "You leap higher. Tap Leap again in midair to climb, and hold it as you fall to glide. Steer with the left stick." }),
  worn("sanguine-amethyst", "It fits the hilt as if it had been there before. The stone is cold until something dies near it."),
  worn("gale-gloves", "The whirlwind lasts up to seven and a half seconds. Then the gloves rest for five."),
  worn("wheellock", "The ball goes through everything until it meets a tree, and strikes twice as hard as the sword."),
  worn("cinder-bombs", "Four clay pots on one cord, still warm from the kiln. They seek out the nearest crowd.",
    { desktop: "Stand still and press Space to leap backward. Left-click before you land to scatter the bombs in front of you.",
      touch: "Stand still and tap Leap to go backward. Flick the right stick before you land to scatter the bombs in front of you." }),
  ...import.meta.env.DEV ? [item("berserker-armbands", armbandWords(), "The gold is worn smooth on the inside. Whoever had them last did not take them off to sleep.")] : [],
  worn("grafted-point", "A second smith’s work, sleeved over the first. The two never met, and the steel can’t tell."),
  worn("dog-collar", "It belongs to Mostaza, a black dachshund who has never lost a fight and sees no reason to start. Nothing can hurt him.",
    "He needs no orders. He leaps at whoever comes too close to you, then rests for a few seconds."),

  { id: "aimed-cuts", kind: "move", name: "Aimed cuts",
    about: "Ahead of you, the sword comes down. To either side, it rises. You can still turn the blade while it swings.",
    how: { desktop: "Point at an enemy and left-click.", touch: "Flick the right stick toward an enemy." } },
  { id: "full-turn", kind: "move", name: "Full turn",
    about: "You step around under the sword and come out facing what was behind you.",
    how: { desktop: "Point behind you and left-click.", touch: "Flick the right stick away from where you’re facing." } },
  { id: "chained-strikes", kind: "move", name: "Chained strikes",
    about: "The weight of one stroke carries into the next. The largest beasts take three.",
    how: { desktop: "Left-click again while the sword is still moving.", touch: "Flick the right stick again while the sword is still moving." } },
  { id: "sprint", kind: "move", name: "Sprint",
    about: "You build up speed as you go. Swing straight ahead at a run and the cut carries it all. Turn sharply and you skid.",
    how: { desktop: "Hold W, A, S or D and keep going.", touch: "Hold the left stick out and keep going." } },
  { id: "leap", kind: "move", name: "Leap",
    about: "Nothing can touch you for the first half second. On the run you leap ahead. Standing still, you hop back.",
    how: { desktop: "Press Space just before a blow lands.", touch: "Tap Leap just before a blow lands." } },
  { id: "jumping-slam", kind: "move", name: "Jumping slam",
    about: "The sword comes down with your whole weight behind it, and hits as hard as two ordinary strikes.",
    how: { desktop: "Run at an enemy and press Space. Left-click toward it before you land.",
      touch: "Run at an enemy and tap Leap. Flick the right stick toward it before you land." } },
  { id: "back-slam", kind: "move", name: "Retreating slam",
    about: "It hits as hard as the jumping slam, on the spot where you were standing. Let them come to it.",
    how: { desktop: "Stand still and press Space to hop back. Left-click before you land.",
      touch: "Stand still and tap Leap to hop back. Flick the right stick before you land." } },
  { id: "recovery-roll", kind: "move", name: "Recovery roll",
    about: "The heaviest blows throw you off your feet. Time it well and you roll up at once, and nothing can hurt you until you stand.",
    how: { desktop: "Press Space just as you hit the ground.", touch: "Tap Leap just as you hit the ground." } },

  { id: "minotaur", kind: "enemy", name: "Minotaur",
    about: "Its kind hauled the stone for every keep in this country, and pulled the keeps down when no one paid. It still looks for walls to break. It lowers its horns and charges, too heavy to turn or to stop where it means to." },
  { id: "crocodile", kind: "enemy", name: "Crocodile",
    about: "Every pond here is borrowed from it. It wintered under the ice, woke hungry, and learned to walk upright so as not to wait for supper. It snaps from the side, then whips its tail around after you." },
  { id: "ram", kind: "enemy", name: "Ram",
    about: "The shepherds hung a bell on it so they would hear it coming. It ate the bell, and then it went to see the shepherds. It rushes in and strikes with its brow. When it misses, it stumbles past." },
  { id: "wolf", kind: "enemy", name: "Wolf",
    about: "Wolves kept to the hills until the villages emptied. Now they sleep in the beds and remember every door. It backs away from a swinging sword, waits for it to pass, and springs." },
  { id: "hyena", kind: "enemy", name: "Hyena",
    about: "It has laughed at every burial in this country, and dug up most of them. It circles around to your side, then comes in with three swipes in a row. The last is the slowest and has its weight behind it." },
  { id: "monkey", kind: "enemy", name: "Macaque",
    about: "Pilgrims used to feed these monkeys at the roadside shrines. The pilgrims stopped coming, and a broken shrine turns out to be a fine pile of stones. It throws them from afar, and lunges to swipe at you up close." },
  { id: "jackal", kind: "enemy", name: "Jackal archer",
    about: "Jackals once guarded this country’s dead. When the mourners stopped coming, they dug up the greatbows buried there and went looking for new graves to fill. It shoots from afar, and its arrows burst where they land. Up close it stomps and strikes." },
  { id: "turkey-vulture", kind: "enemy", name: "Turkey vulture",
    about: "It followed every army that crossed this country and never went hungry. Now the armies are gone, and it has lost the patience to wait for a meal to die. It spits a long stream of acid that follows you as you run and can knock you down." },
  { id: "chimera", kind: "enemy", name: "The Hollow Chimera",
    about: "Three beasts were sewn into one hide, and none of them agreed to it. Nothing has ever filled the hollow between them. The lion pounces and claws, the ram charges, and the serpent strikes from the tail. Each head has to be killed on its own." },
  { id: "centipede", kind: "enemy", name: "The Contankerous Centipede",
    about: "It walks on hands, and the fairy knows whose they are. It bites, charges and lashes with its forked tail. Cut away two legs and it splits in two. Kill the eldest and the whole brood dies with it." },
  { id: "cyclops", kind: "enemy", name: "The Mistaken Cyclops",
    about: "Travellers took his trunk for an eye socket and told the story everywhere. He has been trying to correct them ever since. He grabs, hammers the ground, and jumps to land on you. Hurt him badly enough and he goes blind, and charges at whatever he hears." },
  { id: "grizzly", kind: "enemy", name: "The Hungry Bear",
    about: "Someone is still alive inside this bear, and still has good manners. They beg your pardon, and ask to be fed. The eyes are theirs, and they never leave you. It rakes, charges and bites, and shakes whoever it catches." },
];

// A gift that the keeper doesn't offer yet, or a boss that only comes in a QA
// fixture, waits here unseen. It appears by itself once the game has it.
const waiting = new Set<string>([...pausedGifts, ...bossKinds.filter(kind => !bossOrder.includes(kind))]);
export const shown = entries.filter(entry => !waiting.has(entry.id));

// An enemy, or something that only has to be worn, has no controls to show.
export const hasControls = ({ how }: Entry) => typeof how === "object" && how.desktop !== how.touch;
export const howTo = ({ how }: Entry, scheme: Scheme) => typeof how === "object" ? how[scheme] : how ?? "";
export type Scheme = "desktop" | "touch";
