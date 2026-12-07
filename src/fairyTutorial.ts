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

  reset() {
    this.wave = 0;
    this.needsMove = false;
    this.needsAttack = false;
  }

  enterWave(wave: number, normalRun: boolean) {
    this.wave = wave;
    this.needsMove = normalRun && wave === 1;
    this.needsAttack = wave === 1;
  }

  moved() { this.needsMove = false; }
  movementPrompt(touch: boolean) {
    if (this.enabled && this.needsMove) return prompts[touch ? "touch" : "desktop"].move;
  }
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
    if (giftReady) return words.gift;
    return this.movementPrompt(touch) ?? (this.needsAttack ? words.attack : undefined);
  }
}
