// Captions and the build-time voice baker consume these same lines.
// She lives in this world and knows no other. Whatever happens to a browser, a
// line or a server, she says what it looks like from where she is: she loses
// contact with somebody, and never a connection. Only a lesson about the
// controls may name a key or a stick.
export type FairyText = string & { readonly __fairyText: unique symbol };
type Delivery = "explain" | "invite" | "alert" | "relief" | "hushed";
export const fairyScript = new Map<FairyText, Delivery>();

function line(text: string, delivery: Delivery = "explain"): FairyText {
  const caption = text as FairyText;
  fairyScript.set(caption, delivery);
  return caption;
}

export const fairyWords = {
  invitation: line("Go on, choose a gift!", "invite"),
  boss: line("Look out! The Motley Chimera!", "alert"),
  centipede: line("Hush… I know those hands.", "hushed"),
  grizzly: line("It’s starving. Don’t listen to it!", "alert"),
  grizzlyVictory: line("There. It won’t be hungry again.", "relief"),
  split: line("Another head!", "alert"),
  elderVictory: line("The last of them has fallen!", "relief"),
  cyclops: line("Someone is sitting in the grass. Someone enormous.", "hushed"),
  blinded: line("He can’t see you! Walk softly.", "alert"),
  giantVictory: line("Poor thing. They’ll say he had one eye.", "hushed"),
  firstPack: line("Listen. Something’s coming.", "alert"),
  moreEnemies: line("I hear more of them coming!", "alert"),
  noGifts: line("You’ve claimed every gift he carries.", "relief"),
  victory: line("The Chimera is slain!", "relief"),
  packLesson: line("Hear them? The packs come one after another. Each time a whole pack falls, I’ll come heal you."),
  revived: line("Up you get! Stay close to each other.", "relief"),
  partnerLeft: line("They’ve left us. They can find us again when the next pack comes."),
  moveLesson: line("More are coming! Keep moving as you swing. Circle past their claws!"),
};

// For somebody who leaves the other one behind. She pushes them back,
// and says something else each time.
export const demands = [
  line("Not so far! Stay close to your companion!", "alert"),
  line("Oh no, you don’t! Back to your companion!", "alert"),
  line("Turn around! You two stay together!", "alert"),
];

// How things stand with the partner in a shared run. She says one of these as
// soon as it is true, and comes back to it for as long as it stays true.
export const reminders = {
  partnerDown: line("They’re down! Stand beside them, and I’ll wake them.", "alert"),
  wakingThem: line("Stay close. They’re waking.", "hushed"),
  down: line("Hold on! If they reach you, I can wake you.", "alert"),
  wakingYou: line("Hold on… you’re waking.", "hushed"),
  offline: line("I’ve lost contact with your companion! I’m calling out to them.", "alert"),
  // Their line dropped, or they stepped out. She can't tell which.
  partnerAway: line("They’ve gone quiet. Let’s hold out until they’re back.", "alert"),
  standstill: line("We can’t go on without them. Let’s wait until they’re back."),
  nextWave: line("The fight has already begun. You’ll join it when the next pack comes."),
  partnerChoosing: line("They’re still choosing a gift."),
};

const fallenHead = (name: string) => line(`The ${name} head has fallen limp!`, "relief");
export const fallenHeadLines = { Lion: fallenHead("lion"), Ram: fallenHead("ram"), Serpent: fallenHead("serpent") };

function controls(words: { move: string; gift: string; attack: string; leap: string }) {
  return {
    move: line(words.move), gift: line(words.gift,"invite"), attack: line(words.attack), leap: line(words.leap),
  };
}

export const prompts = {
  touch: controls({
    move: "Push the left stick to move.",
    gift: "Tap a gift on the cloth to take it.",
    attack: "Flick the right stick toward an enemy to swing your sword.",
    leap: "Tap Leap, then flick the right stick before you land. Bring your sword down on them!",
  }),
  desktop: controls({
    move: "Use WASD to move.",
    gift: "Click a gift on the cloth to take it.",
    attack: "Aim with your mouse and left-click to swing your sword.",
    leap: "Press Space, then left-click before you land. Bring your sword down on them!",
  }),
};

// Keep item names and effects shared with the reward UI. Each control variant gets its own take.
function reward(name: string, effect: string, touchEffect = effect) {
  const description = line(name + "! " + effect);
  return { name, effect, touchEffect, description,
    touchDescription: touchEffect === effect ? description : line(name + "! " + touchEffect) };
}

const mostaza = line("Mostaza your faithful hound. Ever at your side. He will come to your defense.");
export const rewardWords = {
  "feathered-moccasins": reward("Feathered moccasins", "You’ll sprint faster and take tighter turns."),
  "feather-cloak": reward("Feather cloak", "You can leap higher. Press Leap again in midair to climb. Hold it as you fall to glide and steer."),
  "sanguine-amethyst": reward("Sanguine amethyst", "Blood from your kills will flow back to heal you."),
  "gale-gloves": reward("Gale gloves", "Hold attack and circle the fighter once with your mouse to spin your sword. Keep holding to keep spinning.", "Circle the attack stick once to spin your sword. Keep holding it to keep spinning."),
  "wheellock": reward("Wheellock pistol", "Hold the left mouse button and keep your aim steady until the ring fills. Then aim freely and release to fire.", "Hold the attack stick steady in a direction until the ring fills. Then steer to aim and let go to fire."),
  "cinder-bombs": reward("Cinder bombs", "Strike during a backward leap to scatter bombs in front of you."),
  "grafted-point": reward("Grafted point", "It lengthens your sword so you can strike from farther away."),
  // She introduces the dog, and not the leather.
  "dog-collar": { name: "Dog collar", effect: mostaza, touchEffect: mostaza, description: mostaza, touchDescription: mostaza },
};
// Only said where there are armbands at all (see armbands.ts).
export const armbandWords = () => reward("Berserker armbands", "These quicken your swings. As your wounds mount, bursts of rage make you faster still. Stay unhurt a while and the rage fades.");
