import type { Object3D } from "three";

export type SoundPoint = { x: number; z: number };
export type Emitter = SoundPoint | Object3D;
export type SoundGroup = "movement" | "combat" | "threat" | "ambient" | "voice";

const groups: readonly SoundGroup[] = ["movement", "combat", "threat", "ambient", "voice"];
// Leave room for other kinds of sounds when one event starts many similar layers.
const limits = { movement: 8, combat: 18, threat: 12, ambient: 8, voice: 3 };
const importance = { movement: 1, combat: 1.25, threat: 1.6, ambient: .8, voice: 2.1 };
const voiceLimit = 24;

interface Bus {
  meter: AnalyserNode;
  gain: GainNode;
  power: number;
  target: number;
}
interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  filter: BiquadFilterNode;
  origin: Emitter;
  group: SoundGroup;
  volume: number;
  panOffset: number;
  level: number;
  lastPan: number;
  lastCutoff: number;
  end: number;
}

function distanceGain(distance: number) {
  // Keep nearby transients present, then fade continuously to silence at the horizon.
  const horizon = Math.max(0, Math.min(1, (36 - distance) / 10));
  return horizon / (1 + (distance / 6.5) ** 2) ** .72;
}

export class SpatialMixer {
  private readonly buses: Record<SoundGroup, Bus>;
  private readonly samples = new Float32Array(1024);
  private readonly voices = new Map<AudioBufferSourceNode, Voice>();
  private nextUpdate = 0;

  constructor(private readonly ctx: BaseAudioContext, output: AudioNode,
    private readonly listener: SoundPoint, private readonly viewYaw: () => number) {
    const makeBus = (): Bus => {
      const meter = ctx.createAnalyser(), gain = ctx.createGain();
      meter.fftSize = this.samples.length;
      meter.connect(gain).connect(output);
      return { meter, gain, power: 0, target: 1 };
    };
    this.buses = { movement: makeBus(), combat: makeBus(), threat: makeBus(), ambient: makeBus(), voice: makeBus() };
  }

  input(group: SoundGroup) { return this.buses[group].meter; }

  play(group: SoundGroup, buffer: AudioBuffer, offset: number, duration: number,
    at: SoundPoint, volume: number, rate: number, panOffset = 0, follow?: Emitter) {
    const dx = at.x - this.listener.x, dz = at.z - this.listener.z;
    const distance = Math.hypot(dx, dz), level = volume * distanceGain(distance);
    if (level < .006 || !this.makeRoom(group, level)) return;
    const ctx = this.ctx;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    const pan = ctx.createStereoPanner(), filter = ctx.createBiquadFilter();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    filter.type = "lowpass";
    filter.Q.value = Math.SQRT1_2;
    source.connect(filter).connect(gain).connect(pan).connect(this.input(group));
    // Impacts often pass a scratch vector that is overwritten by the next collision.
    const origin = follow ?? (at === this.listener ? at : { x: at.x, z: at.z });
    const voice = { source, gain, pan, filter, group, origin, volume, panOffset, level,
      lastPan: 0, lastCutoff: 0, end: ctx.currentTime + duration/rate };
    const yaw = this.viewYaw();
    this.place(voice, dx, dz, distance, Math.cos(yaw), Math.sin(yaw), true);
    this.voices.set(source, voice);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect(); filter.disconnect(); gain.disconnect(); pan.disconnect();
    };
    source.start(0, offset, duration);
    return source;
  }

  private makeRoom(group: SoundGroup, level: number) {
    const now = this.ctx.currentTime;
    let count = 0, weakest: Voice | undefined, weakestInGroup: Voice | undefined;
    let lowest = Infinity, lowestInGroup = Infinity;
    for (const voice of this.voices.values()) {
      const tail = Math.min(1, Math.max(0, (voice.end - now) / .16));
      const score = voice.level * importance[voice.group] * (.40 + .60*tail);
      if (score < lowest) { lowest = score; weakest = voice; }
      if (voice.group === group) {
        count++;
        if (score < lowestInGroup) { lowestInGroup = score; weakestInGroup = voice; }
      }
    }
    if (count >= limits[group]) { weakest = weakestInGroup; lowest = lowestInGroup; }
    else if (this.voices.size < voiceLimit) return true;
    // A small margin keeps similar voices from repeatedly cutting into each other's attacks.
    if (!weakest || level * importance[group] <= lowest * 1.10) return false;
    this.stop(weakest.source);
    return true;
  }

  private place(v: Voice, dx: number, dz: number, distance: number, cos: number, sin: number, initial: boolean) {
    const now = this.ctx.currentTime;
    const level = v.volume * distanceGain(distance);
    const pan = Math.max(-.9, Math.min(.9, .85*(dx*cos - dz*sin)/Math.max(2.5, distance) + v.panOffset));
    const cutoff = Math.min(this.ctx.sampleRate*.46, 18000/(1 + (distance/10)**1.5));
    if (!initial && Math.abs(level - v.level) < .0005 && Math.abs(pan - v.lastPan) < .002
      && Math.abs(cutoff - v.lastCutoff) < 8) return;
    v.level = level;
    v.lastPan = pan;
    v.lastCutoff = cutoff;
    if (initial) {
      v.gain.gain.value = level;
      v.pan.pan.value = pan;
      v.filter.frequency.value = cutoff;
    } else {
      v.gain.gain.setTargetAtTime(level, now, .035);
      v.pan.pan.setTargetAtTime(pan, now, .035);
      v.filter.frequency.setTargetAtTime(cutoff, now, .045);
    }
  }

  update() {
    const now = this.ctx.currentTime;
    if (now < this.nextUpdate) return;
    this.nextUpdate = now + 1/30;
    const yaw = this.viewYaw(), cos = Math.cos(yaw), sin = Math.sin(yaw);
    for (const voice of this.voices.values()) {
      const at = voice.origin;
      const x = "matrixWorld" in at ? at.matrixWorld.elements[12] : at.x;
      const z = "matrixWorld" in at ? at.matrixWorld.elements[14] : at.z;
      const dx = x - this.listener.x, dz = z - this.listener.z;
      this.place(voice, dx, dz, Math.hypot(dx, dz), cos, sin, false);
    }

    // Meter what actually reached the listener, after distance, filtering and pan.
    // A silent tail consumes no headroom; distant calls barely affect nearby sounds.
    for (const group of groups) {
      const bus = this.buses[group];
      bus.meter.getFloatTimeDomainData(this.samples);
      let energy = 0;
      for (const value of this.samples) energy += value*value;
      bus.power = Math.max(0, energy/this.samples.length - .008);
    }
    const { combat, threat, voice, movement, ambient } = this.buses;
    const foreground = combat.power + threat.power + voice.power;
    this.balance(combat, 3*combat.power + 2*voice.power, .80, now);
    this.balance(threat, 4*threat.power + combat.power + voice.power, .82, now);
    this.balance(voice, 2*voice.power, .90, now);
    this.balance(movement, 4*movement.power + 7*foreground, .63, now);
    this.balance(ambient, 6*ambient.power + 12*foreground, .48, now);
  }

  private balance(bus: Bus, pressure: number, floor: number, now: number) {
    const target = Math.max(floor, 1/Math.sqrt(1 + pressure));
    if (Math.abs(target - bus.target) < .003) return;
    bus.gain.gain.setTargetAtTime(target, now, target < bus.target ? .025 : .16);
    bus.target = target;
  }

  stop(source: AudioBufferSourceNode) {
    const voice = this.voices.get(source);
    if (!voice) return;
    this.voices.delete(source);
    const now = this.ctx.currentTime;
    voice.gain.gain.setTargetAtTime(0, now, .009);
    source.stop(now + .045);
  }

  stopAll() {
    for (const source of this.voices.keys()) this.stop(source);
    for (const group of groups) this.balance(this.buses[group], 0, 1, this.ctx.currentTime);
  }
}
