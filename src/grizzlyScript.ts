// What the one inside the grizzly says. It is starving, and very polite about
// it. The captions and the build-time voice baker share these lines, as they
// do the fairy's, but the voice is its own.
export type Moment = keyof typeof grizzlyWords;
export type Appetite = "starved" | "ravenous";

export const grizzlyWords = {
  // From the reeds, before it shows itself.
  arrive: [
    "Hello? I smelled you. I’m so hungry…",
    "Is somebody there? Somebody warm?",
    "Please don’t go. I haven’t eaten since the snow…",
    "Oh, thank goodness. I am so very hungry.",
  ],
  // While it follows.
  stalk: [
    "Please let me eat you.",
    "I’m so hungry. You can’t know how hungry.",
    "Just one bite. A small one. Please.",
    "You wouldn’t miss an arm. You have two.",
    "It hurts, being this empty.",
    "I’ll be quick. I promise I’ll be quick.",
    "I ate the bark. I ate the snow. It isn’t enough.",
    "You smell like supper.",
    "I’m begging you. Hold still and let me eat.",
    "My belly is talking. It only says your name.",
    "I would say thank you. After every bite.",
    "Don’t make me chase you. I’m so tired and so hungry.",
    "Please. I’d let you eat me.",
    "I can hear your heart. It sounds delicious.",
    "Nobody ever says yes. Won’t you say yes?",
    "I’ve been hungry longer than you’ve been alive.",
  ],
  // It has lost them.
  search: [
    "Where did you go? I’m still hungry.",
    "Don’t hide. Please. I’m starving.",
    "Say something. Anything. I’ll find you.",
    "I can wait. No. No, I can’t wait.",
    "Little supper? Are you there?",
    "Breathe a little louder. For me?",
  ],
  // Thrown to the far side of its prey.
  lure: [
    "Over here! Please, bring me something to eat!",
    "Come closer. I’m too weak to bite.",
    "This way. I only want to hold you. In my mouth.",
    "Turn around. Look how thin I am!",
    "I’m over here. I’m so hungry I can’t stand…",
  ],
  miss: [
    "No! No, I was so close!",
    "Dirt. It’s always dirt.",
    "Please, that was my only bite!",
    "Why won’t you let me eat?",
    "I nearly tasted you!",
  ],
  // With somebody between its teeth.
  caught: [
    "Thank you! Oh, thank you!",
    "You’re so warm! I’m sorry! You’re so warm!",
    "Finally! Finally! Don’t wriggle!",
    "Mine! Please! Let me swallow!",
    "I’m sorry. I’m sorry. I’m so hungry!",
  ],
  escaped: [
    "No! Come back! I hadn’t finished!",
    "I could still taste you!",
    "Please! Get back in my mouth!",
  ],
  // As it gets weaker.
  hurt: [
    "It hurts less than the hunger.",
    "Stop! You’re letting all my strength out! I need to eat!",
    "I’m bleeding. I’m bleeding, and I’m still hungry.",
  ],
  // The scream itself.
  keen: [
    "Feed me!",
    "I’m so hungry!",
    "Let me eat you! Please!",
    "Hungry! Hungry! Hungry!",
  ],
  death: [
    "Oh… I’m not hungry any more.",
    "It’s quiet. My belly is finally quiet…",
  ],
} as const satisfies Record<string, readonly string[]>;
export const moments = Object.keys(grizzlyWords) as Moment[];

const loud: readonly Moment[] = ["caught", "escaped", "keen", "miss"];
export const grizzlyScript = new Map<string, Appetite>(moments.flatMap(moment =>
  grizzlyWords[moment].map(text => [text, loud.includes(moment) ? "ravenous" : "starved"] as const)));
