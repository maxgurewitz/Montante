const preferenceKey = "ashen-vigil-tutorial";
type PreferenceStore = Pick<Storage, "getItem" | "setItem">;

const prompts = {
  touch: {
    move: "Push the left stick to move.",
    gift: "Tap a gift on the cloth to take it.",
    attack: "Flick the right stick toward an enemy to swing your sword.",
    leap: "Tap Leap, then flick the right stick before you land. Bring your sword down on them!",
  },
  desktop: {
    move: "Use WASD to move.",
    gift: "Click a gift on the cloth to take it.",
    attack: "Aim with your mouse and left-click to swing your sword.",
    leap: "Press Space, then left-click before you land. Bring your sword down on them!",
  },
};

export class FairyTutorial {
  enabled = true;
  private beatFirstBoss = false;
  private readonly storage?: PreferenceStore;
  private needsMove = false;
  private needsAttack = false;
  private wave = 0;

  constructor(storage?: PreferenceStore) {
    try {
      this.storage = storage ?? window.localStorage;
      const saved = JSON.parse(this.storage.getItem(preferenceKey) ?? "null");
      this.enabled = saved?.enabled !== false;
      this.beatFirstBoss = saved?.beatFirstBoss === true;
    } catch { /* The tutorial also works for the session without browser storage. */ }
  }

  private save() {
    try {
      this.storage?.setItem(preferenceKey, JSON.stringify({enabled:this.enabled, beatFirstBoss:this.beatFirstBoss}));
    } catch { /* Browser storage may be unavailable. */ }
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    this.save();
  }

  bossDefeated() {
    if (this.beatFirstBoss) return;
    this.beatFirstBoss = true;
    this.setEnabled(false);
  }

  reset(opening: boolean) {
    this.wave = 0;
    this.needsMove = opening;
    this.needsAttack = false;
  }

  enterWave(wave: number) {
    this.wave = wave;
    this.needsAttack = wave === 1;
  }

  moved() { this.needsMove = false; }
  attacked(touch: boolean) {
    if (!this.needsAttack) return;
    this.needsAttack = false;
    if (this.enabled) return prompts[touch ? "touch" : "desktop"].attack;
  }

  waveLesson(touch: boolean) {
    if (!this.enabled) return;
    switch (this.wave) {
      case 1: return "Hear them? The packs come one after another. Each time a whole pack falls, I’ll come heal you.";
      case 2: return "More are coming! Keep moving as you swing. Circle past their claws!";
      case 3: return prompts[touch ? "touch" : "desktop"].leap;
    }
  }

  prompt(touch: boolean, giftReady: boolean) {
    if (!this.enabled) return;
    const words = prompts[touch ? "touch" : "desktop"];
    const action = giftReady ? words.gift : this.needsAttack ? words.attack : undefined;
    if (this.needsMove) return action ? words.move + " " + action : words.move;
    return action;
  }
}
