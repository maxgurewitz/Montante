// What the Mistaken Cyclops says, and how. The captions and the build-time
// voice baker consume these same lines, as they do the fairy's.
export type GiantText = string & { readonly __giantText: unique symbol };
type Delivery = "gloat" | "mutter" | "snarl" | "bellow" | "groan";
export const cyclopsScript = new Map<GiantText, Delivery>();

function lines(delivery: Delivery, ...texts: string[]): readonly GiantText[] {
  for (const text of texts) cyclopsScript.set(text as GiantText, delivery);
  return texts as unknown as GiantText[];
}

export const giantWords = {
  wakes: lines("gloat", "What is this? A crumb with a sword?", "You woke me for THAT? So small!", "Ha! Something tiny wants to die."),
  // While he walks after them.
  hunts: [
    ...lines("gloat", "Puny. Puny little thing!", "I have had fleas bigger than you.", "Look at your little arms!", "So weak. So soft. So squishable.",
      "Is that a sword, or a splinter?", "Your mother should have made you bigger."),
    ...lines("snarl", "I will pull you apart, like a fly.", "I will crush you flat!", "Hold still, pest!", "You buzz. You bite. I hate you!", "I will tear off your legs first.",
      "Annoying little gnat!"),
    ...lines("mutter", "Where is it? So small I lose it in the grass.", "Pathetic. It is not even a mouthful."),
  ],
  grab: lines("snarl", "Come here, bug!", "Mine!", "Into my hand, little one!"),
  fists: lines("bellow", "SMASH!", "Be paste!", "Crushed! Crushed!"),
  jump: lines("bellow", "Under my feet!", "I will squash you!", "Flat! Flat!"),
  sweep: lines("snarl", "Shoo!", "Away, gnat!"),
  stampede: lines("bellow", "Get out of my way!", "I will trample you!"),
  holds: lines("gloat", "Look how it wriggles!", "Shall I pull off its arms?", "Ha! It weighs nothing!", "Such a pathetic little face."),
  throws: lines("bellow", "Fly, little bug!", "Away with you!", "Too bony!"),
  hits: lines("gloat", "Ha ha! Did that hurt?", "So easy to break.", "Weak! Weak!", "Stay down, worm."),
  misses: lines("snarl", "Stop hopping, flea!", "Stand still and be crushed!", "Slippery little pest!"),
  pried: lines("groan", "Ow! It has a sting!", "My hand! You little wasp!"),
  hurt: lines("snarl", "You scratch me? ME?", "That tickles, worm!", "I will tear you in half for that!"),
  blinded: lines("bellow", "My eye! MY EYE!"),
  blind: lines("snarl", "I can hear your tiny heart, bug.", "I will find you. I will rip you to bits!", "Squeak for me, little mouse!", "I don’t need an eye to crush you!"),
  stunned: lines("groan", "Stupid tree…", "My head…"),
  wins: lines("gloat", "Ha ha ha! Squashed, like a bug.", "Is that all? Pathetic.", "Back to sleep. Nothing here but a stain."),
  dies: lines("groan", "But… you are so small…"),
} as const;
export type GiantOccasion = keyof typeof giantWords;
