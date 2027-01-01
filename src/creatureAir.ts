// A close microphone gives the throat more bass than a listener out in the
// field would hear. Keep the direct call and add one soft ground reflection.
// Both paths feed the same distance gain, pan and mix bus.
export class CreatureAir {
  private lastDistance = -1;
  private enabled?: boolean;
  private readonly shelf: BiquadFilterNode;
  private readonly ground: DelayNode;
  private readonly absorption: BiquadFilterNode;
  private readonly reflection: GainNode;

  constructor(ctx: BaseAudioContext, source: AudioNode, output: AudioNode, private readonly bassLoss = 1) {
    this.shelf = ctx.createBiquadFilter();
    this.shelf.type = "lowshelf";
    this.shelf.frequency.value = 285;
    this.ground = ctx.createDelay(.02);
    this.absorption = ctx.createBiquadFilter();
    this.absorption.type = "lowpass";
    this.absorption.frequency.value = 1750;
    this.absorption.Q.value = .55;
    this.reflection = ctx.createGain();
    source.connect(this.shelf).connect(output);
    this.shelf.connect(this.ground).connect(this.absorption).connect(this.reflection).connect(output);
  }

  place(distance: number, enabled: boolean, now: number, initial: boolean) {
    if (!initial && enabled === this.enabled && Math.abs(distance-this.lastDistance)<.08) return;
    this.lastDistance = distance;
    this.enabled = enabled;
    const range = distance / (distance + 8);
    const set = (param: AudioParam, value: number) => {
      if (initial) param.value = value;
      else param.setTargetAtTime(value, now, .055);
    };
    set(this.shelf.gain, enabled ? this.bassLoss * (-3.4 - 2.8 * range) : 0);
    // Excess path length for a call about 2 m above ground and ears at 1.6 m.
    const extra = Math.hypot(distance, 3.6) - Math.hypot(distance, .4);
    set(this.ground.delayTime, extra / 343);
    set(this.reflection.gain, enabled ? .29 - .14 * range : 0);
  }

  disconnect() {
    this.shelf.disconnect();
    this.ground.disconnect();
    this.absorption.disconnect();
    this.reflection.disconnect();
  }
}
