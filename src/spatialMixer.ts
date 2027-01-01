import { CreatureAir } from "./creatureAir";
import type { Object3D } from "three";

export type SoundPoint = { x: number; z: number };
export type Emitter = SoundPoint | Object3D;
export interface SoundPlacement { follow?: Emitter; creature?: boolean; speech?: boolean; deep?: boolean;
  // Seconds in which it swells and dies away, and how long it waits to begin.
  swell?: number; fade?: number; after?: number }
export type SoundGroup = "movement" | "combat" | "threat" | "ambient" | "voice";

const groups: readonly SoundGroup[] = ["movement", "combat", "threat", "ambient", "voice"];
// Leave room for other kinds of sounds when one event starts many similar layers.
const limits = { movement: 8, combat: 18, threat: 12, ambient: 8, voice: 3 };
const importance = { movement: 1, combat: 1.25, threat: 1.6, ambient: .8, voice: 2.1 };
const voiceLimit = 24;
// Words are never fainter than from here, in metres.
const earshot = 11;

interface Bus {
  meter: AnalyserNode;
  gain: GainNode;
  power: number;
  target: number;
}
interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  ease?: GainNode;
  pan: StereoPannerNode;
  filter: BiquadFilterNode;
  air?: CreatureAir;
  origin: Emitter;
  // Words with a caption. Nothing may cut them off, and they carry further.
  speech: boolean;
  group: SoundGroup;
  volume: number;
  panOffset: number;
  level: number;
  lastPan: number;
  lastCutoff: number;
  end: number;
}

function distanceGain(distance: number, exposure: number, gust: number) {
  // Keep nearby transients present, then fade continuously to silence at the horizon.
  const horizon = Math.max(0, Math.min(1, (36 - distance) / 10));
  return horizon / (1 + (distance / 6.5) ** 2) ** .72 * (1-exposure*(.035+.195*gust));
}

export class SpatialMixer {
  private readonly buses: Record<SoundGroup, Bus>;
  private readonly samples = new Float32Array(1024);
  private readonly voices = new Map<AudioBufferSourceNode, Voice>();
  private nextUpdate = 0;
  private outdoors = true;
  private gust = .4;

  setCreatureAir(enabled: boolean) {
    this.outdoors = enabled;
    this.nextUpdate = 0;
  }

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

  private windExposure(creature: boolean | undefined, dx: number, dz: number, distance: number) {
    if (!creature || !this.outdoors) return 0;
    // Distant calls carry differently along and against the prevailing wind.
    // Its bearing stays in world space when the camera turns.
    return (.2+.8*distance/(distance+10)) * (.87+.13*(.8*dx-.6*dz)/Math.max(1,distance));
  }

  play(group: SoundGroup, buffer: AudioBuffer, offset: number, duration: number,
    at: SoundPoint, volume: number, rate: number, panOffset = 0, placement?: SoundPlacement) {
    const dx = at.x - this.listener.x, dz = at.z - this.listener.z;
    const distance = Math.hypot(dx, dz);
    const speech = !!placement?.speech;
    const level = volume * distanceGain(speech ? Math.min(earshot,distance) : distance,this.windExposure(placement?.creature,dx,dz,distance),this.gust);
    if (level < .006 || !this.makeRoom(group, level, speech)) return;
    const ctx = this.ctx;
    const source = ctx.createBufferSource(), gain = ctx.createGain();
    const pan = ctx.createStereoPanner(), filter = ctx.createBiquadFilter();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    filter.type = "lowpass";
    filter.Q.value = Math.SQRT1_2;
    const air = placement?.creature ? new CreatureAir(ctx,source,filter,placement.deep ? .5 : 1) : undefined;
    if (!air) source.connect(filter);
    const from = ctx.currentTime + (placement?.after ?? 0), until = from + duration/rate, { swell = 0, fade = 0 } = placement ?? {};
    let ease: GainNode | undefined;
    if (swell || fade) {
      ease = ctx.createGain();
      ease.gain.setValueAtTime(swell ? 0 : 1, from);
      if (swell) ease.gain.linearRampToValueAtTime(1, from + swell);
      if (fade) { ease.gain.setValueAtTime(1, Math.max(from + swell, until - fade)); ease.gain.linearRampToValueAtTime(0, until); }
      filter.connect(gain).connect(ease).connect(pan).connect(this.input(group));
    } else filter.connect(gain).connect(pan).connect(this.input(group));
    // Impacts often pass a scratch vector that is overwritten by the next collision.
    const origin = placement?.follow ?? (at === this.listener ? at : { x: at.x, z: at.z });
    const voice = { source, gain, ease, pan, filter, air, group, origin, speech, volume, panOffset, level,
      lastPan: 0, lastCutoff: 0, end: until };
    const yaw = this.viewYaw();
    this.place(voice, dx, dz, distance, Math.cos(yaw), Math.sin(yaw), true);
    this.voices.set(source, voice);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect(); air?.disconnect(); filter.disconnect(); gain.disconnect(); ease?.disconnect(); pan.disconnect();
    };
    source.start(placement?.after ? from : 0, offset, duration);
    return source;
  }

  private makeRoom(group: SoundGroup, level: number, speech: boolean) {
    const now = this.ctx.currentTime;
    let count = 0, weakest: Voice | undefined, weakestInGroup: Voice | undefined;
    let lowest = Infinity, lowestInGroup = Infinity;
    for (const voice of this.voices.values()) {
      if (voice.group === group) count++;
      if (voice.speech) continue;
      const tail = Math.min(1, Math.max(0, (voice.end - now) / .16));
      const score = voice.level * importance[voice.group] * (.40 + .60*tail);
      if (score < lowest) { lowest = score; weakest = voice; }
      if (voice.group === group && score < lowestInGroup) { lowestInGroup = score; weakestInGroup = voice; }
    }
    if (count >= limits[group]) { weakest = weakestInGroup; lowest = lowestInGroup; }
    else if (this.voices.size < voiceLimit) return true;
    // A small margin keeps similar voices from repeatedly cutting into each other's attacks.
    if (!speech && (!weakest || level * importance[group] <= lowest * 1.10)) return false;
    if (weakest) this.stop(weakest.source);
    return true;
  }

  private place(v: Voice, dx: number, dz: number, distance: number, cos: number, sin: number, initial: boolean) {
    const now = this.ctx.currentTime;
    v.air?.place(distance,this.outdoors,now,initial);
    const exposure = this.windExposure(!!v.air,dx,dz,distance);
    const level = v.volume * distanceGain(v.speech ? Math.min(earshot,distance) : distance,exposure,this.gust);
    const pan = Math.max(-.9, Math.min(.9, .85*(dx*cos - dz*sin)/Math.max(2.5, distance) + v.panOffset));
    const airLoss = exposure ? 1.55+exposure*(.80+1.9*this.gust) : 1;
    const cutoff = Math.min(this.ctx.sampleRate*.46, 18000/((1 + (distance/10)**1.5)*airLoss));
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

  update(wind?: AnalyserNode) {
    const now = this.ctx.currentTime;
    if (now < this.nextUpdate) return;
    const elapsed = Math.min(.2,now-this.nextUpdate+1/30);
    this.nextUpdate = now + 1/30;
    if (wind && this.outdoors) {
      // Read the wind recording before volume and ducking. A creature's roar
      // therefore cannot cause its own gust and the whole field shares one front.
      wind.getFloatTimeDomainData(this.samples);
      let energy = 0;
      for (const sample of this.samples) energy += sample*sample;
      const gust = Math.min(1,Math.max(0,(Math.sqrt(energy/this.samples.length)-.085)/.155));
      this.gust += (gust-this.gust)*(-Math.expm1(-elapsed/(gust>this.gust ? .24 : .60)));
    }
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

  // At once, or so slowly that it dies away under whatever comes next.
  stop(source: AudioBufferSourceNode, seconds = .045) {
    const voice = this.voices.get(source);
    if (!voice) return;
    this.voices.delete(source);
    const now = this.ctx.currentTime;
    voice.gain.gain.setTargetAtTime(0, now, seconds / 5);
    source.stop(now + seconds);
  }

  stopAll() {
    for (const source of this.voices.keys()) this.stop(source);
    for (const group of groups) this.balance(this.buses[group], 0, 1, this.ctx.currentTime);
  }
}
