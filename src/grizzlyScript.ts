// What the one inside the grizzly says. It wants to be allowed to eat you. It
// asks, apologises and says thank you, is ashamed of it, and cannot stop. It
// should be pitiful and frightening in the same line: no threats, no gloating
// and no jokes. The captions and the build-time voice baker share these lines,
// as they do the fairy's, but the voice is its own.
export type Moment = keyof typeof grizzlyWords;
export type Appetite = "starved" | "ravenous";

export const grizzlyWords = {
  // From the reeds, before it shows itself.
  arrive: [
    "Excuse me? I’m sorry to bother you…",
    "Hello? Please don’t be frightened. I only want to ask…",
    "Forgive me. Might I ask you for something?",
    "Oh, thank goodness. Somebody I can ask.",
  ],
  // While it follows. It never demands. It asks.
  stalk: [
    "Please may I eat you?",
    "Would you let me? Only if you don’t mind.",
    "I’m sorry to ask again. May I eat you now?",
    "Could you lie down for me? Please?",
    "I’d be so grateful. I’d be grateful the whole time.",
    "May I start with your hands? I’d be careful.",
    "I don’t want to take you. I want you to say yes.",
    "It’s a terrible thing to ask. I know. Please?",
    "You could close your eyes. I’d tell you when.",
    "I’ve asked everyone so nicely. They all screamed.",
    "Please. I’m so hungry I’ve forgotten my name.",
    "Would it be all right if I ate all of you?",
    "I wouldn’t waste any. I promise. Not any of you.",
    "I’d stop if you asked me to. I’d try to stop.",
    "I’m so ashamed. Please let me eat you.",
    "Is it my teeth? I’m sorry about my teeth.",
    "I’ll cry, if that’s all right. I always cry.",
    "You’re being so patient with me. May I?",
  ],
  // They keep their distance.
  far: [
    "Did I upset you? I’m sorry. Please come back.",
    "Where are you going? I hadn’t finished asking.",
    "You don’t have to stop running. But would you?",
    "I’ll wait. I’m very good. Please don’t make me wait.",
    "Was it something I said? I can ask more nicely.",
    "Please don’t leave me alone with it. With the hunger.",
  ],
  // Thrown to the far side of its prey.
  lure: [
    "Over here, please. If it’s no trouble.",
    "Would you come closer? I’m too weak to beg loudly.",
    "I’m behind you. I’m sorry. I should have said.",
    "Please turn around. I’d like to ask you properly.",
    "Could you help me? I only need a little of you…",
  ],
  miss: [
    "Sorry! I’m sorry! Please, may I try again?",
    "Please don’t move! Please! I asked you nicely!",
    "Oh, please! I was so close!",
    "Forgive me! Hold still for me? Please?",
    "Why won’t you let me? I said please!",
  ],
  // With somebody between its teeth.
  caught: [
    "Thank you! Oh, thank you! Thank you!",
    "I’m sorry! I’m sorry! You’re so kind!",
    "Is this all right? Please say it’s all right!",
    "Nearly done! I promise! You’re being so good!",
    "Please don’t cry! You’ll make me cry!",
  ],
  escaped: [
    "No, please! You were letting me!",
    "Come back! Please! I’d said thank you!",
    "I’m sorry! Did I hurt you? Please get back in!",
  ],
  // As it gets weaker.
  hurt: [
    "You can hurt me. That’s fair. Then may I eat?",
    "Please stop. I’m only asking. I’m only asking…",
    "I don’t mind the sword. Just let me have a little.",
  ],
  // The scream itself.
  keen: [
    "Please! Please! Please!",
    "Let me eat you! I’m begging you!",
    "I asked so nicely!",
    "Say yes! Please say yes!",
  ],
  death: [
    "Thank you for listening. Nobody ever listens…",
    "I’m sorry I asked. I was only so hungry…",
  ],
} as const satisfies Record<string, readonly string[]>;
export const moments = Object.keys(grizzlyWords) as Moment[];

const loud: readonly Moment[] = ["caught", "escaped", "keen", "miss"];
export const grizzlyScript = new Map<string, Appetite>(moments.flatMap(moment =>
  grizzlyWords[moment].map(text => [text, loud.includes(moment) ? "ravenous" : "starved"] as const)));
