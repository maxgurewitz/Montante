// Each recording starts just before its downbeat. Its period excludes the
// extra room decay, which can keep playing over the next phrase.
import periods from "./ford/periods.json";

type Cue = keyof typeof periods;
const urls = import.meta.glob<string>("./ford/*.mp3", {eager:true, import:"default", query:"?url"});

// What to play if the same scene lasts longer than the written music.
const continuation:Record<Cue,Cue> = {
  title:"title", merchant:"merchant", wave:"hunt", hunt:"wave", healing:"healing",
  approach:"approach", battle:"battle", victory:"merchant", reprise:"hunt",
  fall:"drag", drag:"return", return:"title",
};

// Decode likely transitions before they are needed, without keeping an
// entire orchestral recording uncompressed alongside the battlefield.
const upcoming:Partial<Record<Cue,Cue[]>> = {
  title:["merchant"], merchant:["wave","reprise"], wave:["healing","fall","drag"],
  hunt:["healing","fall","drag"], reprise:["healing","fall","drag"],
  healing:["wave","hunt","approach"], approach:["battle","fall","drag"],
  battle:["fall","drag","victory"], victory:["reprise"],
};

async function decode(cue:Cue) {
  const response = await fetch(urls[`./ford/${cue}.mp3`]);
  if (!response.ok) throw new Error(`Could not load The Ford – ${cue}`);
  const data = await response.arrayBuffer();
  return new OfflineAudioContext(2,1,32000).decodeAudioData(data);
}

// Keep the soloists audible over the field wind without raising the brass.
const levels:Partial<Record<Cue,number>>={title:1.42, healing:1.35, drag:1.35, return:1.42};
type Voice = {cue:Cue; start:number; source:AudioBufferSourceNode; gain:GainNode; fading:boolean};
type Cursor = {cue:Cue; offset:number; due?:number};

export class FordScore {
  private scene?:Cue;
  private pending?:Cursor;
  private readonly voices = new Set<Voice>();
  private readonly buffers = new Map<Cue,AudioBuffer>();
  private readonly loading = new Set<Cue>();
  private readonly retry = new Map<Cue,number>();
  private wanted = new Set<Cue>();

  constructor(private readonly load = decode) {}

  private prepare(cue:Cue) {
    if (this.buffers.has(cue) || this.loading.has(cue) || (this.retry.get(cue) ?? 0)>performance.now()) return;
    this.loading.add(cue);
    this.load(cue).then(buffer=>{
      if (this.wanted.has(cue)) this.buffers.set(cue,buffer);
      this.retry.delete(cue);
    }).catch(error=>{
      this.retry.set(cue,performance.now()+5000);
      console.warn(error);
    }).finally(()=>this.loading.delete(cue));
  }

  private prime(cue:Cue) {
    this.wanted = new Set([cue,continuation[cue],...(upcoming[cue] ?? [])]);
    for(const key of this.buffers.keys()) if(!this.wanted.has(key)) this.buffers.delete(key);
    for(const key of this.wanted) this.prepare(key);
  }

  follow(scene:Cue, restart=false) {
    if (!restart && this.scene===scene) return;
    this.scene=scene;
    // The cello can already have entered by the time a distant enemy
    // reaches the player's foot. Don't play the same entrance twice.
    if (scene==="drag" && this.current()?.cue==="drag") return;
    this.fade(scene==="fall" ? .13 : scene==="battle" ? .42 : .85);
    this.pending={cue:scene,offset:0};
    this.prime(scene);
  }

  private current() {
    let playing:Voice|undefined;
    for (const voice of this.voices) if (!voice.fading && voice.start<=voice.source.context.currentTime) playing=voice;
    return playing;
  }

  private fade(duration:number) {
    for (const voice of this.voices) {
      if (voice.fading && duration>.06) continue;
      voice.fading=true;
      const {source,gain,start}=voice;
      const now=source.context.currentTime;
      const level=gain.gain.value;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(start>now ? 0 : level,now);
      gain.gain.linearRampToValueAtTime(0,now+duration);
      source.stop(now+duration);
    }
  }

  pause() {
    const voice=this.current();
    if (voice) {
      this.pending={cue:voice.cue,offset:voice.source.context.currentTime-voice.start};
      // The next phrase may already be queued and have evicted this one.
      this.buffers.set(voice.cue,voice.source.buffer!);
      this.prime(voice.cue);
    }
    this.fade(.06);
  }

  update(output:GainNode) {
    const ctx=output.context, now=ctx.currentTime;
    if (!this.pending) return;
    const {cue,offset,due}=this.pending;
    // Queue ahead on the audio clock. Frame time and rendering stalls
    // must not push successive downbeats further apart.
    if (due!==undefined && due>now+1) return;
    const buffer=this.buffers.get(cue);
    if (!buffer) { this.prepare(cue); return; }
    const when=Math.max(now,due ?? now);
    const source=ctx.createBufferSource(), gain=ctx.createGain();
    source.buffer=buffer;
    source.connect(gain).connect(output);
    const voice={cue,start:when-offset,source,gain,fading:false};
    gain.gain.value=levels[cue] ?? 1;
    if (due===undefined) {
      gain.gain.setValueAtTime(0,when);
      gain.gain.linearRampToValueAtTime(levels[cue] ?? 1,when+(offset ? .08 : cue==="fall" ? .06 : .34));
    }
    source.onended=()=>{
      this.voices.delete(voice);
      source.disconnect();
      gain.disconnect();
    };
    source.start(when,offset);
    this.voices.add(voice);
    this.pending={cue:continuation[cue], offset:0, due:voice.start+periods[cue]};
    if (due!==undefined) this.prime(cue);
  }
}
