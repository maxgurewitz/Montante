// Each recording starts just before its downbeat. Its period excludes the
// extra room decay, which can keep playing over the next phrase.
import concertPeriods from "./ford/periods.json";
import concertLinks from "./ford/links.json";
import yearPeriods from "./ford/year/periods.json";
import yearLinks from "./ford/year/links.json";
import bossPeriods from "./ford/bosses/periods.json";
import bossLinks from "./ford/bosses/links.json";
import type { BossKind } from "./bestiary";
import type { SeasonName } from "./season";
import { isBossWave } from "./waves";

// Every season has its own four waves and the three interludes between them.
// The bosses, the keeper, the title and the farewell are the same all year.
const year = {
  spring:{acts:["thaw","skocna","wedding","flood"], interludes:["eaves","blossom","freshet"]},
  summer:{acts:["dawn","pursuit","waltz","storm"], interludes:["rill","hush","omen"]},
  autumn:{acts:["dumka","chase","furiant","leaves"], interludes:["dusk","clearing","embers"]},
  winter:{acts:["ice","sleigh","mazurka","blizzard"], interludes:["rime","lantern","whiteout"]},
} as const satisfies Record<SeasonName,{acts:readonly string[],interludes:readonly string[]}>;
type SeasonCue = typeof year[SeasonName]["acts" | "interludes"][number];
// Every boss has a battle of its own.
export const bossMusic = {chimera:"battle",centipede:"oberek",cyclops:"polonaise",grizzly:"goral"} as const satisfies Record<BossKind,string>;
type Battle = typeof bossMusic[BossKind];
const periods={...concertPeriods,...yearPeriods,...bossPeriods}, links={...concertLinks,...yearLinks,...bossLinks};

type Cue = keyof typeof shared | SeasonCue | Battle;
type Bank = Cue | `${Cue}-links`;
function linkBank(cue:Cue):Bank {return `${cue}-links`;}
// Keep the earlier concert cues in the score archive, out of the game bundle.
const urls = import.meta.glob<string>(["./ford/*.mp3","./ford/year/*.mp3","./ford/bosses/*.mp3","!./ford/{wave,hunt,healing,reprise}*.mp3"],
  {eager:true, import:"default", query:"?url"});

// What to play if the same scene lasts longer than the written music.
const shared = {
  // Load the overture one phrase ahead, with the keeper ready throughout.
  title:"cello", cello:"strings", strings:"horns", horns:"oboe", oboe:"title",
  merchant:"merchant", approach:"approach", victory:"merchant",
  fall:"drag", drag:"return", return:"title",
} as const;
const continuation = {...shared} as Record<Cue,Cue>;

// Decode likely transitions before they are needed, without keeping an
// entire orchestral recording uncompressed alongside the battlefield.
const upcoming:Partial<Record<Cue,Cue[]>> = {
  title:["merchant"], cello:["merchant"], strings:["merchant"], horns:["merchant"], oboe:["merchant"],
  approach:["fall","drag"],
};
for(const battle of Object.values(bossMusic)) {
  continuation[battle]=battle;
  upcoming[battle]=["fall","drag","victory"];
}
for(const {acts,interludes} of Object.values(year)) {
  for(const [i,act] of acts.entries()) {
    // Keep the character of each act for the duration of a long fight.
    continuation[act]=act;
    upcoming[act]=[interludes[i] ?? "approach","fall","drag"];
    if(interludes[i])continuation[interludes[i]]=acts[i+1];
  }
}

async function decode(cue:Bank) {
  const response = await fetch(urls[`./ford/${cue}.mp3`] ?? urls[`./ford/year/${cue}.mp3`] ?? urls[`./ford/bosses/${cue}.mp3`]);
  if (!response.ok) throw new Error(`Could not load The Ford – ${cue}`);
  const data = await response.arrayBuffer();
  return new OfflineAudioContext(2,1,32000).decodeAudioData(data);
}

// Keep the soloists audible over the field wind without raising the brass.
const levels:Partial<Record<Cue,number>>={drag:1.35, return:1.42};

// Audio time is relative to the first downbeat's lead-in. Pausing freezes
// this timeline, including any cadence and pickup that straddle the pause.
type Clip = {
  buffer:AudioBuffer; start:number; offset:number; end:number;
  level:number; attack:number; release:number;
  source?:AudioBufferSourceNode; gain?:GainNode;
};
type Phrase = {cue:Cue; clip:Clip};
const splice=.065, tail=1.45;
// Coming out of a fight, let the low strings play one extra bar during
// the refill. The walk still ends on the downbeat after the drum roll.
const bossLead=links.approach[3][0]-links.approach[2][0];
const endings:Partial<Record<string,number[][]>>=links;

const interludes=new Set<Cue>(Object.values(year).flatMap(season=>[...season.interludes]));

// The season is that of the wave that is being fought or about to come.
export function fieldMusic(wave:number,intermission:number,season:SeasonName="summer"):Cue {
  const coming=intermission>0 ? wave+1 : wave;
  if(isBossWave(coming))return "approach";
  // Request the answer early. Its recorded timing determines when it plays.
  const index=(coming-1)%5;
  if(intermission>0 && intermission<1.55 && index>0)return year[season].interludes[index-1];
  return year[season].acts[index];
}

export class FordScore {
  private scene?:Cue;
  // The first wave after the keeper’s visit or a fallen boss.
  private opening:Cue="dawn";
  // The boss that is walking in, or the next one to do so.
  private battle:Battle="battle";
  private request?:Cue;
  private requestedAt=0;
  private phrase?:Phrase;
  private queuedLoop?:Phrase;
  private readonly clips=new Set<Clip>();
  private output?:GainNode;
  private origin=0;
  private pausedAt=0;
  private readonly buffers=new Map<Bank,AudioBuffer>();
  private readonly loading=new Set<Bank>();
  private readonly retry=new Map<Bank,number>();
  private wanted=new Set<Bank>();

  constructor(private readonly load=decode) {}

  private get time() {
    return this.output ? this.output.context.currentTime-this.origin : this.pausedAt;
  }

  // A scheduled pickup can still be several beats away on the audio clock.
  get waitingForVictory() {
    return this.scene==="victory" && this.output?.context.state==="running" &&
      (this.phrase?.cue!=="victory" || this.phrase.clip.start>this.time);
  }

  // Undefined keeps the field clear. A positive delay lets the next pack
  // start walking in, but holds attacks until the first note of the new wave.
  waveLead(cleared:number,elapsed:number,season:SeasonName="summer"):number|undefined {
    if(!this.phrase || this.output?.context.state!=="running")return 0;
    const boss=isBossWave(cleared+1);
    const cue=fieldMusic(cleared+1,0,season);
    const scheduled=this.phrase.cue===cue && !this.request;
    if(boss) {
      if(scheduled && this.phrase.clip.start+bossLead>this.time && elapsed<5.5)return;
      return 0;
    }
    const downbeat=scheduled ? this.phrase.clip.start+.18-this.time : 0;
    // Allow a broad final measure to finish over the full three-bar interlude.
    const latest=scheduled ? 9 : 8;
    const wait=Math.max(0,Math.min(latest-elapsed,Math.max(6-elapsed,downbeat)));
    if(wait<=1.4)return wait;
  }

  private prepare(key:Bank) {
    if(this.buffers.has(key) || this.loading.has(key) || (this.retry.get(key) ?? 0)>performance.now())return;
    this.loading.add(key);
    this.load(key).then(buffer=>{
      if(this.wanted.has(key))this.buffers.set(key,buffer);
      this.retry.delete(key);
    }).catch(error=>{
      this.retry.set(key,performance.now()+5000);
      console.warn(error);
    }).finally(()=>this.loading.delete(key));
  }

  private prime(cue:Cue) {
    const next=cue==="merchant" || cue==="victory" ? [this.opening] : upcoming[cue] ?? [];
    const foe=cue==="approach" ? [this.battle] : [];
    const wanted=new Set<Bank>([cue,continuation[cue],...next,...foe]);
    for(const name of [this.phrase?.cue,cue])if(name && endings[name])wanted.add(linkBank(name));
    this.wanted=wanted;
    for(const key of this.buffers.keys())if(!wanted.has(key))this.buffers.delete(key);
    for(const key of wanted)this.prepare(key);
  }

  follow(scene:Cue,restart=false,opening=this.opening,battle=this.battle) {
    const turned=opening!==this.opening || battle!==this.battle;
    this.opening=opening;
    this.battle=battle;
    if(!restart && this.scene===scene) {
      if(turned)this.prime(this.request ?? this.phrase?.cue ?? scene);
      return;
    }
    const previous=this.scene;
    this.scene=scene;
    // The written silence after the impact belongs to the cello's pickup.
    // An early grab mustn't skip it, or a late grab replay the cello.
    if(previous==="fall" && scene==="drag")return;
    if(scene==="fall" || restart || (!this.output && previous!==scene)) {
      this.clear(scene==="fall" ? .29 : .18);
    } else if(this.queuedLoop && this.queuedLoop.clip.start>this.time) {
      this.stop(this.queuedLoop.clip,0);
      this.clips.delete(this.queuedLoop.clip);
      this.queuedLoop=undefined;
    }
    this.request=scene;
    this.requestedAt=this.time;
    this.prime(scene);
  }

  private stop(clip:Clip,fade:number) {
    const {source,gain}=clip;
    if(!source || !gain)return;
    const now=source.context.currentTime;
    // Never extend a scheduled stop into the next recording in a bank.
    const until=Math.min(now+fade,Math.max(now,this.origin+clip.end));
    const level=gain.gain.value;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(clip.start>this.time ? 0 : level,now);
    gain.gain.linearRampToValueAtTime(0,until);
    source.stop(until);
    clip.source=clip.gain=undefined;
  }

  private clear(fade:number) {
    for(const clip of this.clips)this.stop(clip,fade);
    this.clips.clear();
    this.phrase=this.queuedLoop=undefined;
  }

  pause() {
    this.pausedAt=this.time;
    for(const clip of this.clips)this.stop(clip,.06);
    this.output=undefined;
  }

  private play(clip:Clip) {
    const output=this.output!, ctx=output.context;
    const source=ctx.createBufferSource(), gain=ctx.createGain();
    const elapsed=Math.max(0,this.time-clip.start), when=this.origin+clip.start+elapsed;
    source.buffer=clip.buffer;
    source.connect(gain).connect(output);
    clip.source=source;
    clip.gain=gain;
    const attack=elapsed ? Math.min(.075,clip.end-clip.start-elapsed) : clip.attack;
    gain.gain.setValueAtTime(attack ? 0 : clip.level,when);
    if(attack)gain.gain.linearRampToValueAtTime(clip.level,when+attack);
    source.onended=()=>{source.disconnect();gain.disconnect();};
    source.start(when,clip.offset+elapsed);
    this.end(clip);
  }

  private end(clip:Clip) {
    const {source,gain}=clip;
    if(!source || !gain || !clip.release)return;
    const end=this.origin+clip.end;
    const from=Math.max(source.context.currentTime,end-clip.release);
    gain.gain.cancelScheduledValues(from);
    gain.gain.setValueAtTime(clip.level,from);
    gain.gain.linearRampToValueAtTime(0,end);
    source.stop(end);
  }

  private start(cue:Cue,at:number,attack=0):Phrase {
    const buffer=this.buffers.get(cue)!;
    const clip={buffer,start:at,end:at+periods[cue]+2.5,offset:0,level:levels[cue] ?? 1,attack,release:0};
    this.clips.add(clip);
    this.play(clip);
    return {cue,clip};
  }

  private connect(from:Phrase,to:Cue,now:number) {
    const {cue,clip}=from, end=clip.start+periods[cue];
    const options=endings[cue];
    const bank=this.buffers.get(linkBank(cue));
    const exit=options?.find(([cut])=>clip.start+cut>=now+.07);
    let pickup=end;
    if(exit && bank){
      const [cut,offset,duration]=exit;
      const start=clip.start+cut;
      pickup=start+duration;
      // Both recordings contain the same playing notes for the first
      // 180 ms. Splice there, before the next bar's attacks diverge.
      clip.end=start+splice;
      clip.release=splice;
      this.end(clip);
      const bridge={buffer:bank,start,offset,end:pickup+tail,level:clip.level,attack:splice,release:.025};
      this.clips.add(bridge);
      this.play(bridge);
    } else if(exit) {
      // If the alternate ending is missing, still hand off at a bar line
      // instead of keeping the last scene playing for the entire movement.
      if(now-this.requestedAt<.9 && !this.retry.has(linkBank(cue)))return;
      pickup=clip.start+exit[0];
      clip.end=pickup+.1;
      clip.release=Math.min(.5,clip.end-now);
      this.end(clip);
    } else if(!options && end-now>1 && !interludes.has(cue)) {
      // Leaving the death coda manually. Give the soloist a long release.
      pickup=now+1;
      clip.end=pickup+.25;
      clip.release=1.25;
      this.end(clip);
    }
    this.phrase=this.start(to,Math.max(pickup,now));
    this.request=undefined;
    this.prime(to);
  }

  update(output:GainNode) {
    const resume=!this.output;
    if(resume){
      this.origin=output.context.currentTime-this.pausedAt;
      this.output=output;
    }
    const now=this.time;
    for(const clip of this.clips) {
      if(clip.end<=now)this.clips.delete(clip);
      else if(resume)this.play(clip);
    }
    if(this.queuedLoop) {
      if(this.queuedLoop.clip.start>now)return;
      this.phrase=this.queuedLoop;
      this.queuedLoop=undefined;
      this.prime(this.request ?? this.phrase.cue);
    }
    const current=this.phrase;
    if(this.request) {
      const to=this.request;
      if(!this.buffers.has(to)){this.prepare(to);return;}
      if(!current) {
        this.phrase=this.start(to,now,to==="fall" ? .04 : .22);
        this.request=undefined;
        return;
      }
      if(current.clip.start>now)return;
      if(current.cue!==to){this.connect(current,to,now);return;}
      this.request=undefined;
    }
    if(!current)return;
    const due=current.clip.start+periods[current.cue];
    if(due>now+1)return;
    const next=continuation[current.cue];
    if(!this.buffers.has(next)){this.prepare(next);return;}
    this.queuedLoop=this.start(next,Math.max(now,due));
    this.prime(next);
  }
}
