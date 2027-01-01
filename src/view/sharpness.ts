// How many of its pixels the picture keeps, in the hope of an even frame rate.
//
// Only the time between frames is known here, as not every browser tells how
// long the graphics card took. That time alone can't say why frames are late:
// it may be the pixels, the processor, or a phone that saves its battery and
// never shows more than 30 a second. So nothing is taken for granted. Whatever
// is changed has to show in the frames, or else it is taken back. And a blurred
// picture has to be clearly faster: a few percent are seen by nobody.
const span = 2;                         // seconds that are judged together
const slow = .032, fast = .019;         // seconds a frame
const lowest = .58, down = .1, up = .05, leap = .1;
const alike = 1.05;                     // this much slower is not slower
const worth = 1.15;                     // a blurred picture has to be this much faster
const firstWait = 10, longestWait = 60; // seconds between trials
const firstTrust = 180, longestTrust = 720;
const tight = 1.15;

export class Sharpness {
  scale = 1;
  private sampled = 0;
  private samples = 0;
  // A sharper picture on probation: what it was before.
  // And how much slower it may be.
  private trial?: { scale: number, average: number, bar: number };
  // Going down: where that began.
  private descent?: { scale: number, average: number };
  // Late frames that fewer pixels are known not to help, and for how long that
  // is believed.
  private stuck?: number;
  private believed = 0;
  private trust = firstTrust;
  private slack = tight;
  private rested = 0;
  private wait = firstWait;
  // A step up failed although there had seemed to be time to spare.
  private wary = false;

  // Takes the seconds since the last frame. True when the scale has changed.
  frame(elapsed: number) {
    // Nobody was looking, or something was loaded.
    if (elapsed >= span) return false;
    this.sampled += elapsed;
    this.samples++;
    if (this.sampled < span) return false;
    const average = this.sampled / this.samples, before = this.scale;
    this.rested += this.sampled;
    this.believed += this.sampled;
    this.sampled = this.samples = 0;
    this.judge(average);
    return this.scale !== before;
  }

  private judge(average: number) {
    const { trial } = this;
    if (trial) {
      this.trial = undefined;
      if (average > fast && average > trial.average * trial.bar) {
        this.scale = trial.scale;
        this.rested = 0;
        this.wait = Math.min(longestWait, this.wait * 2);
        this.wary = trial.average < fast;
        return;
      }
      this.wait = firstWait;
      this.wary = false;
      // Just as late with more pixels: they are not to blame.
      if (average > slow && !this.stuck) { this.stuck = trial.bar > alike ? average : trial.average; this.believed = 0; }
    }
    if (this.stuck) {
      // Later still, so it may be the pixels this time. Whenever that is wrong
      // the frames are just uneven, and it takes more to raise the suspicion.
      const later = average > this.stuck * this.slack;
      if (later) this.slack = Math.min(1.6, this.slack + .15);
      if (later || average < fast || this.believed > this.trust) this.stuck = undefined;
    }

    const late = average > slow && !this.stuck;
    if (late && this.scale > lowest) {
      this.descent ??= { scale: this.scale, average };
      this.scale = Math.max(lowest, this.scale - down);
      this.rested = 0;
      return;
    }
    const { descent } = this;
    if (descent) {
      this.descent = undefined;
      // One step may help without showing, since a screen only shows a frame
      // at its next beat. So the whole way down is judged at once.
      if (average * worth > descent.average) {
        this.trust = Math.min(longestTrust, this.trust * 2);
        return this.sharpen(descent.scale, average, worth);
      }
      // It helped, or the moment has passed: there is no telling which.
      this.trust = Math.max(firstTrust, this.trust / 2);
      this.slack = Math.max(tight, this.slack - .05);
    }
    if (average < fast && !this.wary) this.sharpen(this.scale + up, average);
    else if (this.rested >= this.wait) this.sharpen(this.scale + leap, average);
  }
  private sharpen(scale: number, average: number, bar = alike) {
    if (this.scale >= 1) return;
    this.trial = { scale: this.scale, average, bar };
    this.scale = Math.min(1, scale);
    this.rested = 0;
  }
}
