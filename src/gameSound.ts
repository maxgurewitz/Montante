import houndURL from "./hound-voice.mp3?url";
import houndClips from "./hound-voice.json";
import houndStepsURL from "./hound-steps.mp3?url";
import houndSteps from "./hound-steps.json";
import { bestiary, crocForm, enemyWindupScale, greatbow, apeFolk } from "./bestiary";
import type { ActKind } from "./rules/schema";
import type { GroundMix } from "./groundSurface";
import clips from "./combat-foley.json";
import bankURL from "./combat-foley.mp3?url";
import creatureClips from "./creature-voices.json";
import creatureURL from "./creature-voices.mp3?url";
import meadowURL from "./meadow-foley.mp3?url";
import meadowClips from "./meadow-foley.json";
import snowURL from "./snow-foley.mp3?url";
import snowClips from "./snow-foley.json";
import windURL from "./field-wind.mp3?url";
import glideURL from "./feather-glide.mp3?url";
import type { ChimeraAttack } from "./rules/chimera";
import type { GrizzlyAttack, MaulStage } from "./rules/grizzly";
import type { PawContact } from "./groundDirt";
import type { CentipedeCue } from "./rules/centipede";
import type { CyclopsVoice } from "./rules/cyclops";
import type { RewardCue, RewardId } from "./bossRewards";
import { fittingCues } from "./rewardFitting";
import { SpatialMixer, type Emitter, type SoundGroup, type SoundPlacement, type SoundPoint as Point } from "./spatialMixer";
import type { Object3D } from "three";
import type { GiantText } from "./cyclopsScript";
import type { FairyText } from "./fairyScript";
import { readPreference } from "./preferences";
import { primeOutput, setAudioSession, takePlaybackContext } from "./audioStart";
import { url as grizzlyBankURL, cues as grizzlyCues } from "virtual:grizzly-speech";
import { url as giantBankURL, cues as giantCues } from "virtual:cyclops-speech";
import { url as fairyBankURL, cues as fairyCues } from "virtual:fairy-speech";
export type VolumeChannel = "game" | "effects" | "music";
type PondFoley = typeof import("./ponds").pondFoley;
type SoundScene = "silent" | "menu" | "game";
type CreatureClip = keyof typeof creatureClips;
type Clip = keyof typeof clips | CreatureClip;
const isCreature = (clip:string):clip is CreatureClip => clip in creatureClips;
const windLevel = .24, windFadeSeconds = 3;
const keeperVolume: Record<RewardCue,number> = {
  winch:.62, latch:.65, bell:.76, door:.65, canvas:.54, canvasPlace:.83, canvasStow:.77,
};
const walks = ["walk0", "walk1", "walk2", "walk3"] as const;
const runs = ["run0", "run1", "run2", "run3"] as const;
const surfaces=["dirt","rock","grass"] as const;
type Surface = typeof surfaces[number];
type GroundClips = Record<Surface, readonly Clip[]>;
const walkClips:GroundClips={dirt:walks,rock:["rockWalk0","rockWalk1","rockWalk2","rockWalk3"],grass:["grassWalk0","grassWalk1","grassWalk2","grassWalk3"]};
const runClips:GroundClips={dirt:runs,rock:["rockRun0","rockRun1","rockRun2","rockRun3"],grass:["grassRun0","grassRun1","grassRun2","grassRun3"]};
const pushes:GroundClips={dirt:["dirtPush"],rock:["rockPush"],grass:["grassPush"]};
const impacts:GroundClips={dirt:["dirtHit"],rock:["rockHit"],grass:["grassHit"]};
const scrapes={dirt:"skid",rock:"skidRock",grass:"skidGrass"} satisfies Record<Surface,Clip>;
const brushes=[meadowClips.brush0,meadowClips.brush1,meadowClips.brush2,meadowClips.brush3];
const shears=[meadowClips.shear0,meadowClips.shear1,meadowClips.shear2];
// How loud a step is in each kind of snow, and how much of the ground under it
// can still be heard. Thin snow crunches over frozen soil, packed snow creaks
// and a deep drift swallows both.
// A step in snow is about a fifth louder than one on soil, to the ear. The
// crunch is bright and long, so it takes less of it than one would think.
export const snowSteps={thin:1,packed:.74,deep:.80,drag:.80,paw:.73,run:1.16};
export function snowVoices(depth:number){
  const step=(a:number,b:number)=>{const t=Math.max(0,Math.min(1,(depth-a)/(b-a)));return t*t*(3-2*t);};
  const lies=step(0,.012), firm=step(.045,.085), deep=step(.10,.15);
  return {thin:lies*Math.sqrt(1-firm),packed:Math.sqrt(firm*(1-deep)),deep:Math.sqrt(deep),ground:1-.92*step(0,.09)};
}
const staveDraws = ["staveDraw0","staveDraw1","staveDraw2"] as const;
const cuts = ["cut0", "cut1", "cut2"] as const;
const howls = ["wolfHowl0", "wolfHowl1", "wolfHowl2"] as const;
const bladePasses = ["bladePass0", "bladePass1", "bladePass2"] as const;
const cinderBlasts = ["cinderBlast0", "cinderBlast1"] as const;
const acidJets = ["acidJet0", "acidJet1"] as const;
const acidSplashes = ["acidSplash0", "acidSplash1", "acidSplash2"] as const;
const centipedeCries = ["centipedeSqueal0","centipedeSqueal1","centipedeSqueal2","centipedeSqueal3"] as const;
const beastNames=bestiary.map(({species})=>species);
const headNames=["lionHead","ramHead","serpentHead"] as const;
type Voice = typeof beastNames[number] | typeof headNames[number];
const vultureLevels = { Stalk: .56, Attack: .69, Hurt: .59, Death: .67 };
// A prowling cry is about as loud as the music from eight paces off, whoever it
// is. The bull's own recordings are shared with the cyclops, so the minotaur's
// go by other names.
const prowlLevels = { crocodile: 1.15, goat: .83, wolf: .75, hyena: .75, monkey: .80 } as const;
type Prowler = keyof typeof prowlLevels;
const prowls = (name:Voice):name is Prowler => name in prowlLevels;
const bullCalls = {
  Stalk: ["Snort", .75], Warning: ["Warning", 1.2], Attack: ["Gore", .95], Charge: ["Rush", .85], Hurt: ["Hurt", .63], Death: ["Death", .82],
} as const;
const jackalLevels = { Stalk: .75, Attack: .75, Stomp: .85, Strain: .70, Hurt: .60, Death: .75 };
// The family, how loud, and how much slower than a bull.
const giantCalls: Record<Exclude<CyclopsVoice, "cry">, readonly ["Stalk" | "Warning" | "Attack" | "Charge" | "Hurt" | "Death", number, number]> = {
  breath: ["Stalk", .6, .55], groan: ["Hurt", .95, .46], warn: ["Stalk", .95, .60], effort: ["Attack", .95, .58], hurt: ["Hurt", .85, .56],
  blinded: ["Death", 1.15, .66], stunned: ["Hurt", .95, .44], death: ["Death", 1.25, .50],
};
type JackalCall = keyof typeof jackalLevels;
type VultureCall = keyof typeof vultureLevels;
type BullCall = keyof typeof bullCalls;
type MouthCall = BullCall | VultureCall | JackalCall | typeof bullCalls[BullCall][0] | "Lunge";
type Family = MouthCall | "Hoof" | "Prowl" | "Snap";
// How many takes there are of a cry.
const takes = new Map<string,number>();
for(const clip of [...Object.keys(clips),...Object.keys(creatureClips)]){const key=clip.replace(/\d+$/,"");takes.set(key,(takes.get(key)??0)+1);}
const releaseFoley:Record<ChimeraAttack,Clip>={bite:"bite",swipe:"claw",sweep:"claw",charge:"charge",fang:"fang"};

// Each animal works through its own repertoire. Also avoid another member
// of the pack answering with the same take when there is a choice.
export class VoiceDeck {
  private decks=new WeakMap<object,Map<Family,{remaining:number[];last:number}>>();
  private lastHeard=new Map<string,number>();
  pick(actor:object,voice:Voice,family:Family):Clip {
    let families=this.decks.get(actor);
    if(!families)this.decks.set(actor,families=new Map());
    let deck=families.get(family);
    if(!deck)families.set(family,deck={remaining:[],last:-1});
    const key=voice+family;
    if(!deck.remaining.length)for(let i=0;i<takes.get(key)!;i++)deck.remaining.push(i);
    const own=deck.remaining.filter(i=>i!==deck.last), eligible=own.filter(i=>i!==this.lastHeard.get(key));
    const pool=eligible.length?eligible:own.length?own:deck.remaining;
    const chosen=pool[Math.floor(Math.random()*pool.length)];
    deck.remaining.splice(deck.remaining.indexOf(chosen),1);
    deck.last=chosen;this.lastHeard.set(key,chosen);
    return (key+chosen) as Clip;
  }
}
export type HoundNoise=keyof typeof houndClips;
// The takes are all about as loud. A bark is not a snore, though.
// The low ones come often and from few takes, so their pitch wanders more.
// How loud all of the dog is: its voice, its bite and its feet.
const houndVolume=.5;
// No kind stands far out from the rest, as they all come from one throat. What
// is urgent cuts in. The rest waits for the dog to finish.
const houndLevels:Record<HoundNoise,{gain:number;urgent?:boolean;sway?:number}>={
  bark:{gain:1.55,urgent:true},yap:{gain:1.37,urgent:true},boof:{gain:1.25,urgent:true,sway:.08},growl:{gain:1.44,urgent:true},
  whine:{gain:1.40},talk:{gain:1.44,sway:.08},yawn:{gain:1.40},grumble:{gain:1.25,sway:.08},snore:{gain:.66},claw:{gain:.47},
};
// For how long one noise runs into the next.
const houndBlend=.14;
export class GameSound {
  private context?: AudioContext;
  private master?: GainNode;
  private effects?: GainNode;
  private music?: GainNode;
  score?: import("./ford").FordScore;
  readonly volume: Record<VolumeChannel, number> = {game: 100, effects: 100, music: 60};
  private bank?: AudioBuffer;
  private creatureBank?: AudioBuffer;
  private loadingCreatures?: Promise<void>;
  private pondFoley?:PondFoley;
  private pondBank?:AudioBuffer;
  private loadingPond?:Promise<void>;
  private lastPondClip={walk:-1,run:-1,impact:-1,slide:-1};
  private inMeadow=false;
  private meadowBank?:AudioBuffer;
  private loadingMeadow?:Promise<void>;
  private lastBrush=0;
  private lastShear=0;
  private loading?: Promise<void>;
  private fairyBank?: AudioBuffer;
  private loadingFairy?: Promise<void>;
  private grizzlyBank?: AudioBuffer;
  private loadingGrizzly?: Promise<void>;
  private grizzlyRequest = 0;
  private grizzlyVoice?: AudioBufferSourceNode;
  private fieldWind?: AudioBuffer;
  private loadingWind?: Promise<void>;
  private windLoop?: {source:AudioBufferSourceNode;gain:GainNode;meter:AnalyserNode;started:number};
  private windOffset=0;
  private hasCloak=false;
  private glideBank?:AudioBuffer;
  private loadingGlide?:Promise<void>;
  private glideLoop?:{source:AudioBufferSourceNode;gain:GainNode};
  private playbackReady?: Promise<void>;
  private fairyRequest = 0;
  private giantBank?: AudioBuffer;
  private loadingGiant?: Promise<void>;
  private giantVoice?: AudioBufferSourceNode;
  private scene: SoundScene = "silent";
  // The rain, the wind and the thunder, once there is weather.
  sky?: { hush(): void };
  private get active() { return this.scene === "game"; }
  private muted = false;
  creatureAirEnabled = true;
  private slide?: {surface:Surface|"stalks"|"snow"|"ice";source:AudioBufferSourceNode;gain:GainNode}[];
  private readonly mix:GroundMix={dirt:1,rock:0,grass:0,damp:0};
  private readonly drawing = new Map<Point, {
    strained: boolean; stave?: AudioBufferSourceNode;
  }>();
  private readonly mouthVoices = new Map<Point,{source:AudioBufferSourceNode;meter:AnalyserNode}>();
  private readonly callSamples = new Float32Array(1024);
  private readonly sprays = new Map<Point, AudioBufferSourceNode>();
  private nextJet = 0;
  private lastSplash = -1;
  private lastDraw = -1;
  private lastFoot = -1;
  private lastSnow = -1;
  private snowDepth?:(x:number,z:number)=>number;
  private onIce?:(x:number,z:number)=>boolean;
  // How high a stone stands here, and whether snow lies on it.
  onStone?:(x:number,z:number)=>{high:number;snowy:boolean};
  private snowBank?:AudioBuffer;
  private loadingSnow?:Promise<void>;
  private lastPaw = -1;
  private lastPounce = -1;
  private lastCut = -1;
  private lastSqueal = -1;
  private lastHowl = -1;
  private centipedeWarning = 0;
  private elderCry?: AudioBufferSourceNode;
  private lastSwing = -1;
  private nextCinderBlast = 0;
  private mixer?: SpatialMixer;
  private readonly calls=new VoiceDeck();
  private readonly registers=new WeakMap<object,number>();
  private fairyVoice?: AudioBufferSourceNode;

  constructor(private readonly listener: Point, private readonly viewYaw: () => number,
    private readonly sampleSurface:(x:number,z:number,out:GroundMix)=>GroundMix) {
    try { this.muted = readPreference(localStorage, "muted") === "1"; } catch { /* Optional storage. */ }
    try { this.creatureAirEnabled = readPreference(localStorage,"creature-air") !== "0"; } catch { /* Optional storage. */ }
    for (const channel of ["game", "effects", "music"] as const) {
      try {
        const value = readPreference(localStorage, "volume-" + channel);
        if (value !== null && Number.isFinite(Number(value))) this.volume[channel] = Math.min(100, Math.max(0, Number(value)));
      } catch { /* Optional storage. */ }
    }
    this.prepare();
  }

  setCreatureAir(enabled: boolean) {
    this.creatureAirEnabled = enabled;
    this.mixer?.setCreatureAir(enabled);
    try { localStorage.setItem("montante-creature-air",enabled ? "1" : "0"); } catch { /* Optional storage. */ }
  }

  setVolume(channel: VolumeChannel, value: number) {
    if (!Number.isFinite(value)) return;
    const percent = Math.round(Math.min(100, Math.max(0, value)));
    this.volume[channel] = percent;
    const bus = channel === "game" ? this.master : channel === "music" ? this.music : this.effects;
    if (bus && this.context) bus.gain.setTargetAtTime(channel==="game" && this.muted?0:percent/100, this.context.currentTime, .012);
    try { localStorage.setItem("montante-volume-"+channel, String(percent)); } catch { /* Optional storage. */ }
  }

  async decode(url:string) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Sound bank unavailable");
    const decoder = this.context ?? new OfflineAudioContext(1, 1, 32000);
    return decoder.decodeAudioData(await response.arrayBuffer());
  }

  setMeadow(enabled:boolean){
    this.inMeadow=enabled;
    if(enabled)this.prepare();
  }

  setPond(foley?:PondFoley){
    this.pondFoley=foley;
    if(foley)this.prepare();
  }

  // Given while the land can have snow on it.
  setSnow(depth?:(x:number,z:number)=>number, onIce?:(x:number,z:number)=>boolean){
    this.snowDepth=depth;
    this.onIce=depth && onIce;
    if(depth)this.prepare();
  }

  setCloak(equipped:boolean){
    this.hasCloak=equipped;
    if(equipped)this.prepare();
    else this.stopGlide();
  }

  private prepare() {
    if (this.muted) return;
    if(this.hasCloak && !this.glideBank && !this.loadingGlide){
      this.loadingGlide=this.decode(glideURL).then(bank=>{this.glideBank=bank;})
        .catch(()=>{}).finally(()=>{this.loadingGlide=undefined;});
    }
    if(this.pondFoley && !this.pondBank && !this.loadingPond){
      this.loadingPond=this.decode(this.pondFoley.url).then(bank=>{this.pondBank=bank;})
        .catch(()=>{}).finally(()=>{this.loadingPond=undefined;});
    }
    if(this.hasHound && !this.houndBank && !this.loadingHound){
      this.loadingHound=Promise.all([this.decode(houndURL),this.decode(houndStepsURL)]).then(([voice,steps])=>{this.houndBank=voice;this.stepBank=steps;})
        .catch(()=>{}).finally(()=>{this.loadingHound=undefined;});
    }
    if(this.snowDepth && !this.snowBank && !this.loadingSnow){
      this.loadingSnow=this.decode(snowURL).then(bank=>{this.snowBank=bank;})
        .catch(()=>{}).finally(()=>{this.loadingSnow=undefined;});
    }
    if(this.inMeadow && !this.meadowBank && !this.loadingMeadow){
      this.loadingMeadow=this.decode(meadowURL).then(bank=>{this.meadowBank=bank;})
        .catch(()=>{}).finally(()=>{this.loadingMeadow=undefined;});
    }
    if (!this.bank && !this.loading) {
      this.loading = this.decode(bankURL).then(bank => { this.bank = bank; })
        .catch(() => {}).finally(() => { this.loading = undefined; });
    }
    if (!this.creatureBank && !this.loadingCreatures) {
      this.loadingCreatures = this.decode(creatureURL).then(bank => { this.creatureBank = bank; })
        .catch(() => {}).finally(() => { this.loadingCreatures = undefined; });
    }
    if (!this.fairyBank && !this.loadingFairy) {
      this.loadingFairy = this.decode(fairyBankURL).then(bank => { this.fairyBank = bank; })
        .catch(() => {}).finally(() => { this.loadingFairy = undefined; });
    }
    if (!this.fieldWind && !this.loadingWind) {
      this.loadingWind=this.decode(windURL).then(buffer=>{this.fieldWind=buffer;this.updateMix();})
        .catch(()=>{}).finally(()=>{this.loadingWind=undefined;});
    }
  }

  get enabled() { return !this.muted; }
  onPlaybackChange?: () => void;
  get awaitingPlayback() {
    return this.enabled && this.scene === "menu" && !!this.context && this.context.state !== "running";
  }

  toggle() {
    this.muted = !this.muted;
    try { localStorage.setItem("montante-muted", this.muted ? "1" : "0"); } catch { /* Optional storage. */ }
    if(this.master && this.context)this.master.gain.setTargetAtTime(this.muted?0:this.volume.game/100,this.context.currentTime,.012);
    if (this.muted) {
      this.stopAll();
      setAudioSession("auto");
    } else this.unlock();
  }

  recordingAudio() {
    this.unlock(true);
    const master=this.master;
    if (!master || !this.context) return;
    const destination=this.context.createMediaStreamDestination();
    master.connect(destination);
    return {stream:destination.stream, disconnect:()=>master.disconnect(destination)};
  }

  // Also retried on user gestures when the title screen opens under autoplay restrictions.
  unlock(recording=false) {
    if ((this.muted && !recording) || this.scene === "silent") return;
    if (!this.muted) setAudioSession("playback");
    try {
      if (!this.context) {
        const ctx = takePlaybackContext();
        const master = ctx.createGain(), limiter = ctx.createDynamicsCompressor();
        const effects = ctx.createGain(), trim = ctx.createGain();
        effects.gain.value = this.volume.effects / 100;
        master.gain.value = this.muted ? 0 : this.volume.game / 100;
        trim.gain.value = .78;
        // Let the spatial buses balance normal play; catch only the loudest summed peaks here.
        limiter.threshold.value = -6;
        limiter.knee.value = 4;
        limiter.ratio.value = 12;
        limiter.attack.value = .002;
        limiter.release.value = .11;
        effects.connect(trim).connect(limiter).connect(master).connect(ctx.destination);
        this.music = ctx.createGain();
        this.music.gain.value = this.volume.music / 100;
        this.music.connect(trim);
        this.mixer = new SpatialMixer(ctx, effects, this.listener, this.viewYaw);
        this.mixer.setCreatureAir(this.creatureAirEnabled);
        this.effects = effects;
        this.context = ctx;
        this.master = master;
        ctx.onstatechange = () => {
          this.updateMix();
          this.onPlaybackChange?.();
        };
        primeOutput(ctx, effects);
      } else if (this.context.state === "suspended" && this.effects) {
        // The initial autoplay attempt may have happened outside a gesture.
        primeOutput(this.context, this.effects);
      }
      const ctx = this.context;
      if (ctx.state !== "running") this.playbackReady = ctx.resume().then(()=>this.updateMix()).catch(() => {});
      else this.updateMix();
      this.prepare();
    } catch { /* Browsers without audio can still run the game. */ }
  }

  setScene(scene: SoundScene) {
    if (scene === this.scene) return;
    const leavingGame = this.active;
    this.scene = scene;
    if (scene === "silent") {
      this.stopAll();
      setAudioSession("auto");
    } else {
      if (leavingGame) this.stopEffects();
      this.unlock();
    }
    this.onPlaybackChange?.();
  }

  // The partner has come. It may have to be heard from another tab, where all
  // else is silent, so it goes around the scene and the space.
  arrival() {
    const {context:ctx,master}=this;
    if(this.muted || ctx?.state!=="running" || !master)return;
    // Two small bells, a fourth apart, each with the partials of struck bronze.
    for(const [k,pitch] of [659.3,880].entries())for(const [ratio,level,ring] of [[1,.16,1.9],[2.76,.045,.8],[5.4,.016,.35]] as const){
      const at=ctx.currentTime+.02+.19*k, tone=ctx.createOscillator(), gain=ctx.createGain();
      tone.frequency.value=pitch*ratio;
      gain.gain.setValueAtTime(0,at);
      gain.gain.linearRampToValueAtTime(level,at+.006);
      gain.gain.exponentialRampToValueAtTime(level*.001,at+ring);
      tone.connect(gain).connect(master);
      tone.onended=()=>{tone.disconnect();gain.disconnect();};
      tone.start(at);
      tone.stop(at+ring+.02);
    }
  }

  private stopAll() {
    this.score?.pause();
    if(this.windLoop && this.context && this.fieldWind){
      const {source,gain,started}=this.windLoop, now=this.context.currentTime;
      this.windOffset=(this.windOffset+now-started)%this.fieldWind.duration;
      const level=gain.gain.value;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(level,now);
      gain.gain.setTargetAtTime(0,now,.035);
      source.stop(now+.18);
      this.windLoop=undefined;
    }
    this.stopEffects();
  }

  private stopEffects() {
    this.sky?.hush();
    this.stopGlide();
    this.stopSlide();
    this.stopFairyVoice();
    this.mixer?.stopAll();
    this.elderCry=undefined;
    this.drawing.clear();
    this.mouthVoices.clear();
    this.sprays.clear();
  }

  // Where a sound of the land goes, while anything can be heard.
  get ambience() {
    const { context, mixer } = this;
    return this.scene === "game" && !this.muted && context?.state === "running" && mixer ? { context, out: mixer.input("ambient") } : undefined;
  }

  updateMix() {
    const ctx=this.context, mixer=this.mixer;
    if(this.scene === "silent" || this.muted || ctx?.state!=="running" || !mixer)return;
    if(this.music) this.score?.update(this.music);
    if(this.fieldWind && !this.windLoop){
      const source=ctx.createBufferSource(), gain=ctx.createGain();
      source.buffer=this.fieldWind;
      source.loop=true;
      const now=ctx.currentTime;
      gain.gain.value=0;
      gain.gain.setValueAtTime(0,now);
      // Ease in gently at both ends, on the audio clock even if rendering stalls.
      for(let i=1;i<=12;i++){
        const t=i/12;
        gain.gain.linearRampToValueAtTime(windLevel*t*t*(3-2*t),now+t*windFadeSeconds);
      }
      const meter=ctx.createAnalyser();
      meter.fftSize=1024;
      source.connect(meter).connect(gain).connect(mixer.input("ambient"));
      source.onended=()=>{source.disconnect();meter.disconnect();gain.disconnect();};
      this.windLoop={source,gain,meter,started:now};
      source.start(now,this.windOffset);
    }
    mixer.update(this.windLoop?.meter);
  }

  private lockSnap?: AudioBuffer;
  // The cock comes down on the wheel: a short ring of steel, then the sear.
  lockClick(at:Point){
    const {context}=this;
    if(!this.active || this.muted || context?.state!=="running")return;
    if(!this.lockSnap){
      const rate=32000, buffer=context.createBuffer(1,Math.ceil(.16*rate),rate), pcm=buffer.getChannelData(0);
      for(const [start,level,pitch] of [[0,.55,2350],[.052,1,1720]])for(let i=Math.round(start*rate);i<pcm.length;i++){
        const t=i/rate-start;
        pcm[i]+=level*(.55*(2*Math.random()-1)*Math.exp(-900*t)+.30*Math.sin(2*Math.PI*pitch*t)*Math.exp(-95*t)
          +.16*Math.sin(2*Math.PI*2.76*pitch*t)*Math.exp(-150*t)+.22*Math.sin(2*Math.PI*310*t)*Math.exp(-120*t));
      }
      this.lockSnap=buffer;
    }
    this.mixer?.play("combat",this.lockSnap,0,this.lockSnap.duration,at,.42,.97+Math.random()*.06);
  }
  private clips=new Map<string,AudioBuffer>();
  private playMade(name:string,seconds:number,at:Point,volume:number,sample:(t:number,noise:number)=>number){
    const {context}=this;
    if(!this.active || this.muted || context?.state!=="running")return;
    let clip=this.clips.get(name);
    if(!clip){
      const rate=32000, pcm=(clip=context.createBuffer(1,Math.ceil(seconds*rate),rate)).getChannelData(0);
      let low=0;
      for(let i=0;i<pcm.length;i++){
        const noise=2*Math.random()-1;
        low+=.22*(noise-low);
        pcm[i]=Math.tanh(sample(i/rate,noise-low)+low*Math.exp(-60*i/rate))*Math.min(1,20*(1-i/pcm.length));
      }
      this.clips.set(name,clip);
    }
    this.mixer?.play("combat",clip,0,clip.duration,at,volume,.96+Math.random()*.08);
  }
  // The stock knocks against the plate and rattles on its hook.
  pistolKnock(at:Point){
    this.playMade("pistolKnock",.5,at,.62,(t,noise)=>[[0,1],[.13,.4],[.24,.22]].reduce((sum,[start,level])=>{
      const s=t-start;
      return s<0 ? sum : sum+level*(.5*noise*Math.exp(-160*s)+.55*Math.sin(2*Math.PI*205*s)*Math.exp(-34*s)+.22*Math.sin(2*Math.PI*1130*s)*Math.exp(-42*s));
    },0));
  }
  // A glove slides off the walnut.
  pistolScrape(at:Point){
    this.playMade("pistolScrape",.2,at,.34,(t,noise)=>.7*noise*Math.sin(Math.PI*Math.min(1,t/.2))*(.65+.35*Math.sin(2*Math.PI*46*t)));
  }
  private pistolReport?: AudioBuffer;
  private waveAir?: AudioBuffer;
  private wingAir?: AudioBuffer;
  // Render once at equip time. A dry snap, pressure pulse and turbulent
  // blast arrive together, followed by much darker, scattered returns.
  prepareWheellock(){
    if(!this.context || this.pistolReport)return;
    const rate=32000, buffer=this.context.createBuffer(1,Math.ceil(1.36*rate),rate);
    const pcm=buffer.getChannelData(0);
    let low=0, mid=0, rumble=0;
    for(let i=0;i<pcm.length;i++){
      const n=2*Math.random()-1, t=i/rate;
      low+=.034*(n-low);
      mid+=.29*(n-mid);
      rumble+=.021*(low-rumble);
      const snap=(n-mid)*1.6*Math.exp(-120*t);
      const crack=(mid-low)*2.8*Math.exp(-30*t);
      const pressure=Math.sin(2*Math.PI*(51*t+2.75*(1-Math.exp(-41*t))))*.73*Math.exp(-20*t);
      const blast=(low*3.4+rumble*4.1)*Math.exp(-8*t);
      pcm[i]=.91*Math.tanh(snap+crack+pressure+blast);
    }
    for(const [seconds,gain] of [[.046,.27],[.115,.19],[.182,.13],[.273,.078],[.41,.048]]){
      const delay=Math.round(seconds*rate);
      let echo=0;
      for(let i=pcm.length-1;i>=delay;i--){
        echo+=.26*(pcm[i-delay]-echo);
        pcm[i]+=echo*gain;
      }
    }
    this.pistolReport=buffer;
  }
  wheellock(at:Point){
    if(!this.active || this.muted || this.context?.state!=="running")return;
    this.prepareWheellock();
    const report=this.pistolReport!;
    this.mixer?.play("combat",report,0,report.duration,at,1.16,.97+Math.random()*.055);
  }
  private pressureSound(ctx:AudioContext) {
    const rate=16000, buffer=ctx.createBuffer(1,Math.ceil(rate*.85),rate);
    const data=buffer.getChannelData(0);
    let low=0, mid=0, seed=71;
    for(let i=0;i<data.length;i++){
      const t=i/rate;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const noise=seed/2147483648-1;
      low+=(noise-low)*(1-Math.exp(-(2*Math.PI*(200+900*Math.exp(-6*t)))/rate));
      mid+=(noise-mid)*(1-Math.exp(-(2*Math.PI*(600+2300*Math.exp(-7*t)))/rate));
      const envelope=(1-Math.exp(-38*t))*Math.exp(-4.5*t)*(1-t/.85);
      data[i]=envelope*(2.3*low+.75*(mid-low)+.38*Math.sin(2*Math.PI*(39*t+3.2*(1-Math.exp(-12*t)))));
    }
    return buffer;
  }
  private play(group: SoundGroup, clip: Clip | "shockwaveWind", at: Point, volume: number,
    rate = 1, panOffset = 0, placement?: SoundPlacement & {elapsed?: number}) {
    const ctx = this.context;
    if (!this.active || this.muted || !this.bank || !this.mixer || ctx?.state !== "running") return;
    const wind = clip === "shockwaveWind", creature = isCreature(clip);
    const buffer = wind ? (this.waveAir ??= this.pressureSound(ctx)) : creature ? this.creatureBank : this.bank;
    if (!buffer) return;
    const [offset, duration] = wind ? [0,buffer.duration] : creature ? creatureClips[clip] : clips[clip];
    // Keep the pitch of long intakes steady. Release cues fade them out.
    const fixed = clip==="centipedeDeath" || clip==="centipedeChildDeath" ||
      clip==="lionEntrance" || clip.startsWith("lionPounce") ||
      clip.startsWith("rageYell") || clip.startsWith("bullWarning") || clip.startsWith("jackalStrain");
    const pitch = fixed ? 1 : rate*(.965 + Math.random()*.07);
    const skip = (placement?.elapsed ?? 0)*pitch;
    if (skip >= duration) return;
    // The crocodile's growl is nearly all bass, and is lost without it.
    const deep = clip.startsWith("crocodile");
    return this.mixer.play(group, buffer, offset+skip, duration-skip, at, volume, pitch, panOffset, deep ? { ...placement, deep } : placement);
  }

  private contact(group:SoundGroup, table:GroundClips, at:Point, volume:number, rate:number, index=0, pan=0) {
    if(!this.active || this.muted || !this.bank)return;
    const ice=this.iceUnder(at), stone=this.onStone?.(at.x,at.z);
    let depth=this.snowDepth?.(at.x,at.z) ?? 0;
    // A stone that stands out of the soil or the drift is hard, under the thin
    // snow that lies on it.
    if(stone && stone.high>.03 && stone.high>depth){
      Object.assign(this.mix,{dirt:0,rock:1,grass:0});
      depth=stone.snowy ? .03 : 0;
    }
    const ground=depth ? snowVoices(depth).ground : 1;
    if(ground>.1)for(const surface of surfaces){
      const fraction=this.mix[surface];
      if(fraction>.035)this.play(group, table[surface][index],at,volume*ground*Math.sqrt(fraction),rate,pan);
    }
    // A drift on the ice muffles it.
    if(ice){
      const blow=table===impacts;
      this.snowClip(group,blow ? "iceHit" : "iceStep",at,volume*(blow ? .95 : 1.15)*(1-.8*Math.min(1,depth/.05)),rate,pan);
    }
    // What falls into snow presses more of it than a boot does.
    if(depth)this.crunch(group,at,depth,volume*(table===impacts ? 1.25 : 1),rate*(table===impacts ? .84 : 1),pan,table===impacts ? 0 : table===runClips ? snowSteps.run : 1);
  }

  // Nothing of the soil is heard through ice.
  private iceUnder(at:Point){
    this.sampleSurface(at.x,at.z,this.mix);
    if(!this.onIce?.(at.x,at.z))return false;
    Object.assign(this.mix,{dirt:0,rock:0,grass:0});
    return true;
  }
  // Far off in the ice, now and then, while someone is near it.
  private nextGroan=0;
  hearIce(at:Point|undefined,now:number){
    if(!at){this.nextGroan=Math.max(this.nextGroan,now+3);return;}
    if(now<this.nextGroan)return;
    this.nextGroan=now+11+17*Math.random();
    this.snowClip("ambient","iceGroan",at,.30+.16*Math.random(),.9+.2*Math.random());
  }
  // Water sets into ice here, or the ice breaks up.
  iceTurns(at:Point,freezes:boolean){this.snowClip("ambient","iceCrackle",at,.62,freezes ? 1.08 : .80);}

  private crunch(group:SoundGroup, at:Point, depth:number, volume:number, rate:number, pan:number, step=0){
    const voices=snowVoices(depth);
    for(const kind of ["thin","packed","deep"] as const)
      if(voices[kind]>.12)this.snowClip(group,kind,at,volume*voices[kind]*(step ? step*snowSteps[kind] : 1),rate,pan);
  }
  private snowClip(group:SoundGroup, kind:keyof typeof snowClips, at:Point, volume:number, rate:number, pan=0){
    if(!this.active || this.muted || !this.snowBank || this.context?.state!=="running")return;
    const takes=snowClips[kind], [start,duration]=takes[this.lastSnow=(this.lastSnow+1+Math.floor(Math.random()*(takes.length-1)))%takes.length];
    this.mixer?.play(group,this.snowBank,start,duration,at,volume,rate*(.95+.1*Math.random()),pan);
  }
  // A sheet of snow flies off the blade.
  sweepSnow(at:Point,force:number){this.snowClip("combat","drag",at,.26+.46*force,1.18);}

  // A few small birds burst out of the grass.
  wings(at:Point,many:number){
    const ctx=this.context;
    if(!this.active || this.muted || !this.mixer || ctx?.state!=="running")return;
    const buffer=this.wingAir ??= this.wingSound(ctx);
    for(let bird=0;bird<Math.min(4,many);bird++)
      this.mixer.play("ambient",buffer,0,buffer.duration,at,.20+.05*Math.random(),.86+.34*Math.random(),.24*(Math.random()-.5),{after:.06*bird+.05*Math.random()});
  }
  private wingSound(ctx:AudioContext) {
    const rate=22050, buffer=ctx.createBuffer(1,Math.ceil(rate*1.1),rate), data=buffer.getChannelData(0);
    let low=0, high=0, beat=0;
    for(let i=0;i<data.length;i++){
      const t=i/rate, noise=2*Math.random()-1;
      // Every beat pushes the air, a little slower as the bird gets away.
      beat+=(25-7*t)/rate;
      const push=Math.max(0,Math.sin(2*Math.PI*beat))**1.7;
      low+=(noise-low)*.24; high+=(low-high)*.045;
      data[i]=(1-Math.exp(-60*t))*Math.exp(-3.1*t)*(1-t/1.1)*(.10+push)*2.4*(low-high);
    }
    return buffer;
  }

  splash(at:Point,force:number,slide=false){
    if(!this.active || this.muted || !this.mixer || this.context?.state!=="running"
      || !this.pondFoley || !this.pondBank)return;
    const cue=slide ? "slide" : force>=1 ? "impact" : force>=.46 ? "run" : "walk";
    const clips=this.pondFoley.cues[cue], last=this.lastPondClip[cue];
    const pick=Math.floor(Math.random()*(clips.length-(last<0?0:1)));
    const index=this.lastPondClip[cue]=last>=0 && pick>=last ? pick+1 : pick;
    const [offset,duration]=clips[index];
    const rate=(cue==="impact" ? .99-.18*(force-1) : cue==="run" ? 1.02 : .97)+.08*(Math.random()-.5);
    const volume=Math.min(.83,.13+.41*force)*(slide ? .75 : 1);
    this.mixer.play("movement",this.pondBank,offset,duration,at,volume,rate);
  }

  step(speed: number, foot: number, at:Point) {
    // Choose a different recorded contact each time, including at a steady run.
    this.lastFoot = (this.lastFoot + 1 + Math.floor(Math.random()*3)) % 4;
    const samples = speed < .48 ? walkClips : runClips;
    const effort=Math.min(1,speed), over=Math.max(0,Math.min(.4,speed-1));
    this.contact("movement", samples,at,.14 + .19*effort + .12*over,
      .90 + .18*effort + .10*over,this.lastFoot,foot ? .09 : -.09);
    // The other boot is dragged through after it.
    const deep=this.snowDepth ? snowVoices(this.snowDepth(at.x,at.z)).deep : 0;
    if(deep>.12)this.snowClip("movement","drag",at,deep*snowSteps.drag*(samples===runClips ? snowSteps.run : 1)*(.10+.13*effort),.78+.20*effort,foot ? -.09 : .09);
  }

  private stopSlide() {
    if(!this.slide || !this.context)return;
    const now=this.context.currentTime;
    for(const {source,gain} of this.slide){
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0,now,.010);
      source.stop(now+.045);
    }
    this.slide=undefined;
  }
  skid(weight:number, speed:number, at?:Point, stalks=0){
    const ctx=this.context, bank=this.bank, movement=this.mixer?.input("movement");
    if(!at || weight<=.025 || !ctx || ctx.state!=="running" || !this.active || this.muted || !bank || !movement){
      this.stopSlide();return;
    }
    const ice=this.iceUnder(at), depth=this.snowDepth?.(at.x,at.z) ?? 0, voices=depth ? snowVoices(depth) : undefined;
    const missing=(surface:string)=>!this.slide?.some(s=>s.surface===surface);
    if(!this.slide || (stalks>0 && this.meadowBank && missing("stalks")) || (depth && this.snowBank && missing("snow")) || (ice && this.snowBank && missing("ice"))){
      const loop=(surface:Surface|"stalks"|"snow"|"ice",buffer:AudioBuffer,[start,duration]:number[])=>{
        const source=ctx.createBufferSource(),gain=ctx.createGain();
        source.buffer=buffer;source.loop=true;source.loopStart=start;source.loopEnd=start+duration;
        gain.gain.value=0;source.connect(gain).connect(movement);
        source.onended=()=>{source.disconnect();gain.disconnect();};
        source.start(0,start+Math.random()*duration*.65);
        return {surface,source,gain};
      };
      this.slide ??= surfaces.map(s=>loop(s,bank,clips[scrapes[s]]));
      if(stalks>0 && this.meadowBank && missing("stalks"))this.slide.push(loop("stalks",this.meadowBank,meadowClips.slide));
      if(depth && this.snowBank && missing("snow"))this.slide.push(loop("snow",this.snowBank,snowClips.slide[0]));
      if(ice && this.snowBank && missing("ice"))this.slide.push(loop("ice",this.snowBank,snowClips.iceSlide[0]));
    }
    const pace=Math.min(1.4,speed), volume=weight*(.17+.38*pace);
    for(const {surface,source,gain} of this.slide){
      const level=surface==="stalks" ? .91*Math.sqrt(stalks) : surface==="snow" ? (depth ? 1 : 0) : surface==="ice" ? (ice && !depth ? 1 : 0) : Math.sqrt(this.mix[surface])*(voices?.ground ?? 1);
      gain.gain.setTargetAtTime(volume*level,ctx.currentTime,.035);
      source.playbackRate.setTargetAtTime(.69+.38*pace,ctx.currentTime,.045);
    }
  }
  machinery(cue: RewardCue, at: Point, descending = false) {
    const pitch = descending && cue !== "canvasStow" ? .82 : 1;
    this.play("ambient", cue, at, keeperVolume[cue], pitch);
  }
  reclaimBlade(at:Point) {
    this.play("movement","fitSteelSlide",at,.77,.89);
  }
  fitItem(id: RewardId, before: number, now: number, at: Point) {
    for (const [time, cue] of fittingCues[id]) {
      if (before < time && time <= now) this.play("movement",cue,at,.74);
    }
  }
  fairyLine(text:FairyText, fairy:Object3D) {
    this.stopFairyVoice();
    const [offset,duration] = fairyCues[text];
    if (!this.active || this.muted) return duration;
    const request = this.fairyRequest;
    const speak = () => {
      if (request !== this.fairyRequest || !this.fairyBank || !this.active || this.muted || this.context?.state !== "running") return;
      const m=fairy.matrixWorld.elements;
      this.fairyVoice=this.mixer?.play("voice",this.fairyBank,offset,duration,{x:m[12],z:m[14]},.54,1,0,{follow:fairy});
    };
    if (this.fairyBank && this.context?.state === "running") speak();
    else void Promise.all([this.loadingFairy,this.playbackReady]).then(speak);
    return duration;
  }
  stopFairyVoice(){
    this.fairyRequest++;
    if(this.fairyVoice)this.mixer?.stop(this.fairyVoice);
    this.fairyVoice=undefined;
  }
  // Its voice is only fetched once there is a grizzly.
  prepareGrizzly() {
    if (this.grizzlyBank || this.loadingGrizzly || !this.context) return;
    this.loadingGrizzly = this.decode(grizzlyBankURL).then(bank => { this.grizzlyBank = bank; })
      .catch(() => {}).finally(() => { this.loadingGrizzly = undefined; });
  }
  // If the words have to wait for the recording, `late` says when they begin.
  grizzlyLine(text: string, from: Point, mouth?: () => Object3D | undefined, late?: (duration: number) => void) {
    this.stopGrizzlyVoice();
    const [offset, duration] = grizzlyCues[text], at = { x: from.x, z: from.z };
    if (!this.active || this.muted) return duration;
    this.prepareGrizzly();
    const request = this.grizzlyRequest;
    const speak = () => {
      if (request !== this.grizzlyRequest || !this.grizzlyBank || !this.active || this.muted || this.context?.state !== "running") return false;
      this.grizzlyVoice = this.mixer?.play("threat", this.grizzlyBank, offset, duration, at, 1.25, 1, 0, { follow: mouth?.(), creature: true, speech: true });
      return true;
    };
    if (this.grizzlyBank && this.context?.state === "running") speak();
    else void Promise.all([this.loadingGrizzly, this.playbackReady]).then(() => { if (speak()) late?.(duration); });
    return duration;
  }
  stopGrizzlyVoice() {
    this.grizzlyRequest++;
    if (this.grizzlyVoice) this.mixer?.stop(this.grizzlyVoice);
    this.grizzlyVoice = undefined;
  }
  // What the Mistaken Cyclops says: how long it takes, and how his mouth moves.
  giantLine(text:GiantText, head:Object3D): readonly [duration:number, mouth:string] {
    this.stopGiantVoice();
    const [offset,duration,mouth] = giantCues[text];
    if (this.active && !this.muted && this.giantBank && this.context?.state === "running") {
      const m=head.matrixWorld.elements;
      this.giantVoice=this.mixer?.play("voice",this.giantBank,offset,duration,{x:m[12],z:m[14]},1.05,1,0,{follow:head});
    }
    return [duration,mouth];
  }
  stopGiantVoice(){
    if(this.giantVoice)this.mixer?.stop(this.giantVoice);
    this.giantVoice=undefined;
  }
  // His lines are only fetched once he is about to need them.
  expectGiant() {
    if (this.giantBank || this.loadingGiant || !this.context) return;
    this.loadingGiant = this.decode(giantBankURL).then(bank => { this.giantBank = bank; })
      .catch(() => {}).finally(() => { this.loadingGiant = undefined; });
  }
  // A partner's blade and voice are heard from where they stand.
  windup(at: Point = this.listener) { this.play("combat", "windup", at, .19); }
  brushGrass(at:Point,contact:number,pace:number,enemy=false){
    if(contact<.025 || !this.active || this.muted || !this.meadowBank || this.context?.state!=="running")return;
    this.lastBrush=(this.lastBrush+1+Math.floor(Math.random()*(brushes.length-1)))%brushes.length;
    const [start,duration]=brushes[this.lastBrush];
    const speed=Math.min(1.3,pace);
    const level=Math.sqrt(contact)*(.24+.18*speed)*(enemy ? .53 : 1);
    this.mixer?.play(enemy ? "ambient":"movement",this.meadowBank,start,duration,at,level,.84+.23*speed+Math.random()*.1);
  }
  cutGrass(at:Point,count:number) {
    if(!count || !this.active || this.muted || !this.meadowBank || this.context?.state!=="running")return;
    this.lastShear=(this.lastShear+1+Math.floor(Math.random()*(shears.length-1)))%shears.length;
    const [start,duration]=shears[this.lastShear];
    this.mixer?.play("combat",this.meadowBank,start,duration,at,.27+.33*Math.min(1,count/8),.93+.14*Math.random());
  }
  swing(slam: boolean, carry: number, side: number, at: Point = this.listener) {
    if (slam) {
      this.play("combat", "downstroke", at, .87, .96);
      return;
    }
    this.lastSwing = (this.lastSwing + 1 + Math.floor(Math.random()*2)) % bladePasses.length;
    this.play("combat", bladePasses[this.lastSwing], at, .69+.16*carry, .94+.18*carry, .15*side);
  }
  // A move that cuts nobody, and the slow ones among them.
  flourish(slow: boolean, side: number, at: Point = this.listener) {
    this.play("combat", bladePasses[0], at, slow ? .26 : .40, slow ? .66 : .82, .15*side);
  }
  takeoff(forward: boolean, speed: number, at:Point) {
    const effort = Math.min(1, speed / 14);
    const rate=forward ? .94+.10*effort : 1.04;
    this.contact("movement", pushes,at,forward ? .60+.16*effort : .53,rate);
    this.play("movement", forward ? "springForward" : "springBack",at,forward ? .45 : .36,rate);
  }
  castBombs(at:Point) {
    this.play("combat", "cinderThrow", at, .26);
  }
  burstBomb(at:Point) {
    this.play("combat", cinderBlasts[this.nextCinderBlast], at, 1.20);
    this.nextCinderBlast = (this.nextCinderBlast + 1) % cinderBlasts.length;
  }
  featherBeat(at: Point) {
    this.play("movement", "springForward",at,.36,.86);
    this.play("combat", "swing",at,.34,1.15);
  }
  private stopGlide(){
    if(!this.glideLoop || !this.context)return;
    const {source,gain}=this.glideLoop,now=this.context.currentTime;
    gain.gain.setTargetAtTime(0,now,.039);
    source.stop(now+.2);
    this.glideLoop=undefined;
  }
  glide(spread:number,speed:number){
    const ctx=this.context;
    if(!spread || !this.hasCloak || !this.active || this.muted || ctx?.state!=="running" || !this.glideBank || !this.mixer){
      this.stopGlide();
      return;
    }
    const now=ctx.currentTime, pace=Math.min(1.4,speed);
    if(!this.glideLoop){
      const source=ctx.createBufferSource(), gain=ctx.createGain();
      source.buffer=this.glideBank;
      // Let the cloak catch air once, then loop only the feather rustle.
      source.loop=true;
      source.loopStart=.5;
      source.loopEnd=this.glideBank.duration;
      gain.gain.value=0;
      source.connect(gain).connect(this.mixer.input("movement"));
      source.onended=()=>{source.disconnect();gain.disconnect();};
      source.start(now);
      this.glideLoop={source,gain};
    }
    const {source,gain}=this.glideLoop;
    gain.gain.setTargetAtTime(spread*(.23+.115*pace),now,.03);
    source.playbackRate.setTargetAtTime(.89+.12*pace,now,.085);
  }
  landed(at: Point, force: number) {
    const rate=1.04-.15*force;
    this.contact("movement", impacts,at,.43+.29*force,rate);
    this.play("movement", "land",at,.19+.14*force,rate);
  }
  bodyImpact(at:Point, strength:number){
    // The dull body hit carries farther than the short, surface-specific scuff.
    const rate=1.04-.29*strength;
    this.play("combat","bodyBump",at,.24+.51*strength,rate);
    this.contact("movement",impacts,at,.16+.33*strength,rate*.87);
    if(strength>.46)this.play("combat","land",at,.43*strength,.7*rate);
  }
  // Iron into bone: a dull knock, without any ring to it.
  pommel(at:Point){
    this.play("combat","bodyBump",at,.86,.86);
    this.play("combat","barkBump",at,.30,.92);
  }
  slam(at: Point, radius = 0) {
    const power=Math.min(1,radius/7);
    this.play("combat", "groundSlam",at,.96,1-.18*power);
    if(radius) this.play("combat", "shockwaveWind",at,.70+.40*power,1.18-.32*power);
    this.contact("combat", impacts,at,.82,.80);
  }

  cut(at: Point, force: number, lethal: boolean) {
    this.lastCut = (this.lastCut + 1 + Math.floor(Math.random()*2)) % 3;
    this.play("combat", cuts[this.lastCut], at, .49 + .26*force + (lethal ? .12 : 0), lethal ? .80 : .99-.12*force);
  }
  updateBowDraw(at:Point, head:Object3D, phase:number) {
    const start=.13, effort=.39, drawSeconds=greatbow.duration*enemyWindupScale;
    if (phase<start || phase>=greatbow.release) {
      this.endBowDraw(at);
      return;
    }
    if (!this.active || this.muted || !this.bank || this.context?.state!=="running") return;
    let draw=this.drawing.get(at);
    if (!draw) {
      this.lastDraw=(this.lastDraw+1+Math.floor(Math.random()*(staveDraws.length-1)))%staveDraws.length;
      draw={strained:false};
      draw.stave=this.play("threat",staveDraws[this.lastDraw],at,.68,1,0,{follow:at,elapsed:(phase-start)*drawSeconds});
      this.drawing.set(at,draw);
    }
    if (!draw.strained && phase>=effort) {
      draw.strained=true;
      this.mouthCall(at,head,"jackal","Strain",jackalLevels.Strain,(phase-effort)*drawSeconds);
    }
  }
  endBowDraw(at:Point) {
    const draw=this.drawing.get(at);
    if (!draw) return;
    if(draw.stave)this.mixer?.stop(draw.stave);
    if(draw.strained)this.stopMouthCall(at);
    this.drawing.delete(at);
  }
  bullHoof(at:Point, force:number) {
    if(!this.active || this.muted || !this.bank)return;
    this.play("movement",this.calls.pick(at,"bull","Hoof"),at,.29+.31*force,.99-.15*force);
    this.contact("movement",impacts,at,.13+.19*force,.79-.11*force);
  }
  bullCall(actor:Point, head:Object3D, call:BullCall) {
    const [family,level]=bullCalls[call];
    this.mouthCall(actor,head,"bull",family,level);
  }
  vultureCall(actor:Point, mouth:Object3D, call:VultureCall) {
    this.mouthCall(actor,mouth,"turkey-vulture",call,vultureLevels[call]);
  }
  jackalCall(actor:Point, head:Object3D, call:Exclude<JackalCall,"Strain">) {
    this.mouthCall(actor,head,"jackal",call,jackalLevels[call]);
  }
  // Before and as the crocodile throws its whole weight at someone. It
  // growls with the lion's throat, far lower, and its own cry goes on top.
  crocRoar(actor:Point, head:Object3D, call:"Warning"|"Attack") {
    const warns = call === "Warning";
    this.mouthCall(actor,head,"crocodile",warns ? "Warning" : "Lunge",warns ? 1.25 : 1.3);
    if (!warns) this.vocal(actor,"crocodile","Snap",actor,head,.65,.78);
  }
  // What the wolf and the hyena have to say between their attacks. The hyena
  // laughs in its own voice, and the wolf howls as one did in Alaska.
  temper(actor:Point, head:Object3D, act:ActKind) {
    const say=(species:Voice,call:"Stalk"|"Attack",level:number,rate:number,after=0)=>{
      if (this.context && this.active && !this.muted) this.play("threat",this.calls.pick(actor,species,call),actor,level,rate,0,{follow:head,creature:true,after});
    };
    if (act==="howl") this.howl(actor,head);
    else if (act==="glare") say("wolf","Attack",.62,.74,.08);
    else if (act==="feint") say("wolf","Stalk",.60,1.05);
    // Two breaths of it, the second higher.
    else if (act==="cackle") { say("hyena","Stalk",.72,1.16,.12); say("hyena","Stalk",.60,1.30,.62); }
    else if (act==="shy") say("hyena","Attack",.46,1.32);
    else if (act==="bolt") say("hyena","Attack",.60,1.44);
    else if (act==="cringe") say("hyena","Stalk",.40,1.42,.15);
    // The macaque jeers, and screams when it has had enough.
    else if (act==="taunt") { say("monkey","Stalk",.62,1.22,.15); this.scream(actor,head,.85,1.06,1.12); }
    else if (act==="clap") { say("monkey","Stalk",.60,1.34,.05); say("monkey","Stalk",.52,1.46,.55); }
    else if (act==="tantrum") this.scream(actor,head,1,1.05,.05);
    else if (act==="scamper") this.scream(actor,head,.72,1.16);
    // The ram mutters before it goes, and groans when it has met a tree.
    else if (act==="paw") { say("goat","Stalk",.64,.78); say("goat","Stalk",.52,.84,.5); this.bullHoof(actor,.3); }
    else if (act==="charge") say("goat","Attack",.82,.86);
    else if (act==="daze") say("goat","Stalk",.56,.66,.25);
    else if (act==="stumble") say("goat","Stalk",.46,.72);
    else if (act==="duel") say("goat","Attack",.58,.94);
    else if (act==="bellow") this.bullCall(actor,head,"Charge");
    else if (act==="shove") this.bullCall(actor,head,"Attack");
  }
  // A blow cuts these off, like any other cry.
  private howl(actor:Point, head:Object3D) {
    this.lastHowl=(this.lastHowl+1+Math.floor(Math.random()*2))%howls.length;
    this.stopMouthCall(actor);
    this.mouthed(actor,this.play("threat",howls[this.lastHowl],actor,1.25,1,0,{follow:head,creature:true,after:.34}));
  }
  private scream(actor:Point, head:Emitter, level:number, rate=1, after=0) {
    this.stopMouthCall(actor);
    this.mouthed(actor,this.play("threat",this.calls.pick(actor,"monkey","Attack"),actor,level,rate*this.register(actor),0,{follow:head,creature:true,after}));
  }
  private mouthCall(actor:Point, mouth:Object3D, species:Voice, call:MouthCall, level:number, elapsed=0, rate=1) {
    this.stopMouthCall(actor);
    if (!this.context || !this.active || this.muted) return;
    // A dying creature loses its animated head. Leave its last cry at the fall.
    const dying = call === "Death";
    const source = this.vocal(actor,species,call,actor,dying ? actor : mouth,level,rate,elapsed);
    if (!dying) this.mouthed(actor,source);
  }
  private mouthed(actor:Point, source?:AudioBufferSourceNode) {
    if (!source || !this.context) return;
    // Meter just this creature's dry voice, before attenuation or effects.
    const meter=this.context.createAnalyser();
    meter.fftSize=this.callSamples.length;
    source.connect(meter);
    this.mouthVoices.set(actor,{source,meter});
    source.addEventListener("ended",()=>{
      if(this.mouthVoices.get(actor)?.source===source)this.mouthVoices.delete(actor);
    },{once:true});
  }
  callGape(actor:Point) {
    const voice=this.mouthVoices.get(actor);
    if (!voice) return 0;
    voice.meter.getFloatTimeDomainData(this.callSamples);
    let energy=0;
    for(const sample of this.callSamples)energy+=sample*sample;
    return Math.min(1,3.1*Math.sqrt(energy/this.callSamples.length));
  }
  private stopMouthCall(actor:Point) {
    const voice=this.mouthVoices.get(actor);
    if(voice)this.mixer?.stop(voice.source);
    this.mouthVoices.delete(actor);
  }
  updateAcidSpray(actor:Point, mouth:Object3D, elapsed:number) {
    // One moving source per vulture. If playback resumes mid-stream, skip
    // the initial cough and join the jet at the current emission time.
    if(this.sprays.has(actor))return;
    if(elapsed===0)this.stopMouthCall(actor);
    const m=mouth.matrixWorld.elements;
    const source=this.play("threat",acidJets[this.nextJet],{x:m[12],z:m[14]},.68,1,0,{follow:mouth,elapsed});
    if(source){
      this.sprays.set(actor,source);
      this.nextJet=(this.nextJet+1)%acidJets.length;
    }
  }
  acidSplash(at:Point, first:boolean) {
    this.lastSplash=(this.lastSplash+1+Math.floor(Math.random()*2))%acidSplashes.length;
    this.play("combat",acidSplashes[this.lastSplash],at,first ? .69 : .41);
  }
  endEnemyWindup(at:Point) {
    this.endBowDraw(at);
    this.stopMouthCall(at);
    const spray=this.sprays.get(at);
    if(spray)this.mixer?.stop(spray);
    this.sprays.delete(at);
  }
  bowLoose(at:Point) {this.play("threat", "bowLoose",at,.92);}
  arrowHit(at:Point) {this.play("combat", "greatarrowHit",at,.8);}
  private readonly clacks:AudioBuffer[]=[];
  private lastClack=0;
  private makeClack(ctx:AudioContext,variant:number) {
    // A dry, hollow shell knock followed by lighter nails in quick
    // succession. Bake each short variation once, in a single voice.
    const hz=24000, buffer=ctx.createBuffer(1,hz*.082,hz);
    const data=buffer.getChannelData(0);
    let seed=321+variant*991;
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    let offset=0;
    for(let j=0;j<3;j++){
      const pitch=(.80+.41*random())*(1+.18*j);
      const level=[1,.39,.21][j]*(.84+.16*random());
      let prior=0;
      for(let n=0;n<hz*.044;n++){
        const t=n/hz, a=2*Math.PI*pitch*t;
        const noise=2*random()-1;
        const click=(noise-.72*prior)*.39*Math.exp(-560*t);
        const shell=.32*Math.sin(a*1160)+.18*Math.sin(a*2467)+.16*Math.sin(a*4217);
        const knock=.27*Math.sin(a*547)*Math.exp(-194*t);
        data[offset+n]+=level*Math.min(1,4600*t)*
          (click+knock+(shell+.15*noise)*Math.exp(-314*t))*(1-t/.044);
        prior=noise;
      }
      offset+=Math.floor(hz*(.004+.014*random()));
    }
    return buffer;
  }
  centipedeStep(at:Point,pace:number,size:number) {
    const ctx=this.context;
    if(!this.active || this.muted || ctx?.state!=="running" || !this.mixer)return;
    this.lastClack=(this.lastClack+1+Math.floor(Math.random()*6))%7;
    const buffer=this.clacks[this.lastClack]??=this.makeClack(ctx,this.lastClack);
    const force=Math.min(1,pace/10), pitch=.90+.44*(1.14-size)+.13*Math.random();
    this.mixer.play("movement",buffer,0,buffer.duration,at,(.29+.23*force)*(.81+.19*size),pitch);
  }
  private jawClack?:AudioBuffer;
  private makeJawClack(ctx:AudioContext) {
    // Two hard shell edges meet, followed by a short, damped throat knock.
    const hz=24000, buffer=ctx.createBuffer(1,hz*.16,hz);
    const data=buffer.getChannelData(0);
    let prior=0,low=0;
    for(let i=0;i<data.length;i++) {
      const t=i/hz, noise=Math.random()*2-1;
      low+=.22*(noise-low);
      const tick=Math.exp(-460*t)+(t>.012 ? .65*Math.exp(-330*(t-.012)) : 0);
      const edge=(noise-.74*prior)*tick;
      const shell=Math.sin(2*Math.PI*1430*t)+.64*Math.sin(2*Math.PI*2870*t);
      const knock=Math.sin(2*Math.PI*(418*t+1.6*(1-Math.exp(-95*t))));
      data[i]=Math.tanh(.85*edge+.47*shell*Math.exp(-158*t)+
        (.65*knock+1.5*low)*Math.exp(-55*t))*Math.min(1,t*4500);
      prior=noise;
    }
    return buffer;
  }
  updateCentipedeDeath(mouth:Point,elapsed:number) {
    // Rejoin the same cry after pause or unmute, without replaying its attack.
    this.elderCry??=this.play("threat","centipedeDeath",mouth,1.04,1,0,{creature:true,follow:mouth,elapsed});
  }
  centipede(cue:CentipedeCue,at:Point) {
    if(cue==="clack") {
      const ctx=this.context;
      if(!this.active || this.muted || ctx?.state!=="running" || !this.mixer)return;
      const buffer=this.jawClack??=this.makeJawClack(ctx);
      this.mixer.play("threat",buffer,0,buffer.duration,at,1.04,.87+.17*Math.random(),0,{creature:true});
    } else if(cue==="squeal") {
      const count=centipedeCries.length;
      this.lastSqueal=(this.lastSqueal+1+Math.floor(Math.random()*(count-1)))%count;
      this.play("threat",centipedeCries[this.lastSqueal],at,.61,1,0,{creature:true});
    } else if(cue==="childDeath") {
      this.play("threat","centipedeChildDeath",at,.78,1,0,{creature:true});
    } else if(cue==="childBurst") {
      this.play("combat","centipedeBurst",at,.72,1.29);
    } else if(cue==="burst") {
      this.elderCry=undefined;
      this.play("combat","centipedeBurst",at,1.17);
    } else if(cue==="hiss") {
      const call=this.centipedeWarning++%3;
      this.vocal(at,"serpentHead","Warning",at,at,call===2 ? .7 : .36,.81);
      if(call!==2)this.play("threat",call ? "centipedeWarning1" : "centipedeWarning0",at,.65,1,0,{creature:true});
      this.play("threat","armor",at,.24,1.54);
    } else if(cue==="charge") {
      this.play("threat","charge",at,.93,1.28);
      this.vocal(at,"serpentHead","Attack",at,at,.74,.86);
    } else if(cue==="pincers") {
      this.play("combat","bite",at,.84,.78);
      this.play("combat","claw",at,.49,1.27);
    } else if(cue==="lash") {
      this.play("threat","fang",at,.75,1.09);
      this.play("combat","claw",at,.68,.73);
    } else if(cue==="sting") this.play("threat","fang",at,.86,.82);
    else if(cue==="dig") this.contact("combat",impacts,at,1.13,.71);
    else if(cue==="split")this.play("combat","woodBreak",at,.36,1.51);
  }
  private trumpet?:AudioBuffer;
  private makeTrumpet(ctx:AudioContext) {
    // Air forced down a long trunk: a buzzing reed that cracks upwards, with
    // a groan under it, and more breath than voice at the end.
    const hz=24000, length=1.55, buffer=ctx.createBuffer(1,hz*length,hz);
    const data=buffer.getChannelData(0);
    let phase=0,seed=7719,low=0,b1=0,b2=0,c1=0,c2=0;
    for(let i=0;i<data.length;i++){
      const t=i/hz, u=t/length;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const noise=seed/2147483648-1;
      low+=(noise-low)*.012;
      const rise=1-Math.exp(-7*Math.max(0,t-.16)), fall=Math.max(0,u-.68)/.32;
      const pitch=(168+246*rise-150*fall*fall)*(1+.022*Math.sin(2*Math.PI*23*t)+.9*low);
      phase+=pitch/hz;
      const saw=2*(phase%1)-1, reed=Math.tanh(3.2*saw+.7*noise)*(.72+.28*Math.sin(Math.PI*pitch*t/4));
      // Two resonances: the skull, and the open end of the trunk.
      const f1=2*Math.sin(Math.PI*(520+170*rise)/hz), f2=2*Math.sin(Math.PI*(1480+420*rise-500*fall)/hz);
      b1+=f1*(reed-b2-.34*b1);b2+=f1*b1;
      c1+=f2*(reed-c2-.30*c1);c2+=f2*c1;
      const envelope=Math.min(1,t*16)*(1-fall)**1.3*(.55+.45*rise);
      data[i]=.42*envelope*Math.tanh(.72*b1+.50*c1+.11*noise*(.3+u)+.35*Math.sin(2*Math.PI*62*t));
    }
    return buffer;
  }
  // He borrows the bull's chest, an octave down, and has a trunk of his own.
  cyclops(cue:CyclopsVoice,at:Point) {
    if(cue==="cry") {
      const ctx=this.context;
      if(!this.active || this.muted || ctx?.state!=="running" || !this.mixer)return;
      const buffer=this.trumpet??=this.makeTrumpet(ctx);
      this.mixer.play("threat",buffer,0,buffer.duration,at,1.25,.92+.08*Math.random(),0,{creature:true});
      return;
    }
    const [family,level,rate]=giantCalls[cue];
    this.vocal(at,"bull",family,at,at,level,rate);
  }
  cyclopsWhoosh(kind:"hand"|"fists"|"trunk",at:Point) {this.play("combat","swing",at,kind==="fists" ? .95 : .8,kind==="fists" ? .48 : kind==="trunk" ? .70 : .57);}
  cyclopsStep(at:Point,weight:number) {
    this.play("movement","groundSlam",at,.34*weight,1.12);
    this.contact("movement",impacts,at,.42*weight,.66);
  }
  private houndBank?:AudioBuffer;
  private stepBank?:AudioBuffer;
  private lastStep=0;
  private loadingHound?:Promise<void>;
  private hasHound=false;
  private readonly houndTake=new Map<HoundNoise,number>();
  // Where each dog’s voice comes from as it runs, by who has the dog.
  readonly houndMouths=new Map<number,Emitter>();
  private readonly houndVoices=new Map<number,{source:AudioBufferSourceNode;until:number}>();
  // Once there is a dog, or one is on offer.
  expectHound(){
    if(this.hasHound)return;
    this.hasHound=true;
    this.prepare();
  }
  // `who` has the dog, as each dog has a voice of its own.
  hound(noise:HoundNoise,at:Point,level=1,rate=1,who=0) {
    this.expectHound();
    if(!this.active || this.muted || !this.houndBank || this.context?.state!=="running")return;
    const {gain,urgent,sway=.04}=houndLevels[noise], nail=noise==="claw", now=this.context.currentTime;
    const before=nail ? undefined : this.houndVoices.get(who), left=before ? before.until-now : 0, runsOn=left>.02;
    // What it had to say is stale by then.
    if(!urgent && left>.8)return;
    // Never the same take twice running.
    const takes=houndClips[noise], last=this.houndTake.get(noise);
    const take=last===undefined ? Math.floor(Math.random()*takes.length) : (last+1+Math.floor(Math.random()*(takes.length-1)))%takes.length;
    this.houndTake.set(noise,take);
    const [start,duration]=takes[take], pitch=rate*(1-sway+2*sway*Math.random()), volume=houndVolume*gain*level;
    if(nail){this.mixer?.play("movement",this.houndBank,start,duration,at,volume,pitch);return;}
    // It swells out of the last noise while that dies away.
    if(urgent && runsOn && before?.source)this.mixer?.stop(before.source,houndBlend);
    const lasts=duration/pitch, after=urgent ? 0 : Math.max(0,left-houndBlend), swell=urgent ? .012 : runsOn ? houndBlend : .05;
    const source=this.mixer?.play("combat",this.houndBank,start,duration,at,volume,pitch,0,{creature:true,follow:this.houndMouths.get(who),swell,fade:Math.min(.18,.35*lasts),after});
    if(source)this.houndVoices.set(who,{source,until:now+after+lasts});
  }
  // A small foot comes down, or two at once. The front feet carry more of a dog.
  paw(at:Point,front:boolean,pace:number,wet=false) {
    if(!this.active || this.muted || !this.stepBank || this.context?.state!=="running")return;
    // This also finds out what the ground is made of here.
    const ice=this.iceUnder(at), under=surfaces.reduce((most,surface)=>this.mix[surface]>this.mix[most] ? surface : most);
    const ground=wet ? "water" : ice ? "ice" : snowVoices(this.snowDepth?.(at.x,at.z) ?? 0).ground<.6 ? "snow" : under;
    // Never the same step twice running.
    const takes=houndSteps[ground], take=this.lastStep=(this.lastStep+1+Math.floor(Math.random()*(takes.length-1)))%takes.length;
    const [start,duration]=takes[take], weight=(front ? 1 : .86)*(.55+.45*Math.min(1,pace/7))*(.92+.16*Math.random());
    this.mixer?.play("movement",this.stepBank,start,duration,at,1.16*houndVolume*weight*(ground==="snow" ? snowSteps.paw : 1),.97+.06*Math.random());
  }
  // Its jaws clap shut on somebody, and it growls through its teeth.
  houndBite(at:Point,who=0) {
    const follow=this.houndMouths.get(who);
    this.play("combat","bite",at,.9*houndVolume,1.32,0,{follow});
    this.lastCut=(this.lastCut+1+Math.floor(Math.random()*2))%3;
    this.play("combat",cuts[this.lastCut],at,1.32*houndVolume,1.45,0,{follow});
    this.hound("claw",at,1.5,.78);
    this.hound("growl",at,1,1.12,who);
  }
  stomp(at:Point) {this.play("combat", "groundSlam",at,.58,1.24);this.contact("combat", impacts,at,.72,.86);}
  stoneThrow(at: Point) {
    this.beast(apeFolk,true,at);
    this.play("combat", "swing",at,.31,1.7);
  }
  stoneImpact(at: Point, wood: boolean) {
    if (wood) this.play("combat", "barkBump",at,.43,1.47);
    else this.contact("combat", impacts,at,.44,1.48);
  }
  wood(at: Point, felled: boolean) { this.play("combat", felled ? "woodBreak" : "woodCut", at, felled ? .94 : .78); }
  hurt(heavy: boolean, launched: boolean, at: Point = this.listener) {
    this.play("threat", heavy ? "heavyArmor" : "armor", at, launched ? 1 : heavy ? .86 : .67, launched ? .79 : 1);
  }
  rage(tier: 1 | 2 | 3, at: Point = this.listener) {
    const cry = (["rageYell1","rageYell2","rageYell3"] as const)[tier-1];
    this.play("voice", cry, at, .80 + .065*tier);
  }
  bump(wood: boolean, force: number, at: Point = this.listener) {
    this.play("combat", wood ? "barkBump" : "bodyBump", at, .23+.53*force, 1.08-.24*force);
  }
  private vocal(actor:object,name:Voice,family:Family,at:Point,follow:Emitter,level:number,rate=1,elapsed=0){
    return this.play(family==="Stalk" || family==="Prowl" || family==="Snort" ? "ambient" : "threat", this.calls.pick(actor,name,family),at,level,rate*this.register(actor),0,{follow,creature:true,elapsed});
  }
  // Each animal is a little higher or lower than the next.
  private register(actor:object){
    let register=this.registers.get(actor);
    if(register===undefined){register=.93+Math.random()*.14;this.registers.set(actor,register);}
    return register;
  }
  beast(form:number, attacking:boolean, at:Point, heavy=false) {
    if(!this.context || !this.active || this.muted)return;
    // It cannot howl and bite at once.
    if(attacking)this.stopMouthCall(at);
    if(attacking && form===apeFolk){this.scream(at,at,heavy?1:.85,heavy?.88:1);return;}
    const name=beastNames[form];
    if(!attacking && prowls(name))this.vocal(at,name,"Prowl",at,at,prowlLevels[name]);
    else if(form===crocForm)this.vocal(at,name,"Snap",at,at,.95);
    else this.vocal(at,name,attacking?"Attack":"Stalk",at,at,attacking?(heavy?.82:.65):.43,heavy?.85:1);
  }
  chimeraRoar(at:Point,head:Object3D) {
    this.play("threat","lionEntrance",at,1.6,1,0,{follow:head,creature:true});
  }
  chimeraPaw(at:Point,kind:PawContact,pace:number,wet:boolean) {
    const pad=this.lastPaw=(this.lastPaw+1+Math.floor(Math.random()*3))%4;
    const effort=Math.min(1,pace/6);
    const load=kind==="land" ? .92 : kind==="push" ? .58 : .43+.21*effort;
    this.play("movement",`lionPad${pad}` as Clip,at,load*(wet?.72:1),kind==="land"?.76:.90+.10*effort);
    if(wet)return; // Pond splash already provides the surface sound.
    if(kind==="step")this.contact("movement",runClips,at,.54*load,.73+.08*effort,pad);
    else this.contact("movement",kind==="land" ? impacts : pushes,at,.56*load,.74);
  }
  // The animal around the voice: the lion's throat, far lower.
  grizzly(attack:GrizzlyAttack,stage:"windup"|"release",at:Point,actor:Object3D){
    const wind=stage==="windup";
    if(attack==="voice" && wind)return;
    if(attack==="keen" && !wind){this.grizzlyScream(at,actor);return;}
    this.vocal(actor,"lionHead",wind?"Warning":"Attack",at,actor,wind?.72:1,attack==="charge"||attack==="slam"?.62:.70);
    if(!wind)this.play("combat",attack==="bite"?"bite":attack==="charge"?"charge":"claw",at,.72,.78,0,{follow:actor});
  }
  grizzlyScream(at:Point,actor:Object3D){
    this.play("threat","lionEntrance",at,1.5,1,0,{follow:actor,creature:true});
    this.vocal(actor,"lionHead","Attack",at,actor,.8,.55);
  }
  grizzlyMaul(stage:MaulStage,at:Point){
    if(stage==="slam"){this.play("combat","groundSlam",at,1,.82);this.contact("combat",impacts,at,1.1,.7);return;}
    if(stage==="escaped"){this.vocal(at,"lionHead","Attack",at,at,.9,.72);return;}
    this.play("combat",stage==="caught"?"bite":"claw",at,stage==="caught"?.95:.5,stage==="caught"?.7:.62);
    if(stage==="whip")this.play("threat","armor",at,.5,.9);
  }
  bossBreath(head:number,at:Point,actor:Object3D){
    this.vocal(actor,headNames[head],"Stalk",at,actor,.47);
  }
  boss(attack:ChimeraAttack,stage:"windup"|"release",at:Point,actor:Object3D){
    const name=attack==="charge"?"ramHead":attack==="fang"?"serpentHead":"lionHead";
    const wind=stage==="windup";
    const level=wind && (attack==="swipe" || attack==="sweep")?.66:.92;
    // The pounce recording spans the whole crouch and the first part of
    // the leap. Let it finish over the jaw snap without another vocal.
    if(attack==="bite"){
      if(wind){
        this.lastPounce=(this.lastPounce+1+Math.floor(Math.random()*2))%3;
        this.play("threat",`lionPounce${this.lastPounce}` as Clip,at,1.14,1,0,{follow:actor,creature:true});
      }
    }else this.vocal(actor,name,wind?"Warning":"Attack",at,actor,level,attack==="sweep"?.93:1);
    if(!wind)this.play("combat", releaseFoley[attack],at,.64,attack==="sweep"?.83:1,0,{follow:actor});
  }
}
