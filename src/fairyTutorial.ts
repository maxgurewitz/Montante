import { fairyWords, prompts } from "./fairyScript";
import { readPreference } from "./preferences";

type PreferenceStore = Pick<Storage, "getItem" | "setItem">;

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
      const saved = JSON.parse(readPreference(this.storage, "tutorial") ?? "null");
      this.enabled = saved?.enabled !== false;
      this.beatFirstBoss = saved?.beatFirstBoss === true;
    } catch { /* The tutorial also works for the session without browser storage. */ }
  }

  private save() {
    try {
      this.storage?.setItem("montante-tutorial", JSON.stringify({enabled:this.enabled, beatFirstBoss:this.beatFirstBoss}));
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
      case 1: return fairyWords.packLesson;
      case 2: return fairyWords.moveLesson;
      case 3: return prompts[touch ? "touch" : "desktop"].leap;
    }
  }

  prompt(touch: boolean, giftReady: boolean) {
    if (!this.enabled) return;
    const words = prompts[touch ? "touch" : "desktop"];
    const action = giftReady ? words.gift : this.needsAttack ? words.attack : undefined;
    if (this.needsMove) return giftReady ? words.moveGift : this.needsAttack ? words.moveAttack : words.move;
    return action;
  }
}
