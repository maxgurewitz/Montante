// An invented tongue, for the fairy and for everybody else who talks. Each word
// keeps its own pronunciation. The sentence conducts a small bank of
// consonant-vowel takes from Flite's SLT voice (tools/fairy_units). The lines of
// the game are baked with it. What a player says is put together on the spot.
// Plain JavaScript, as the tools that bake use it too.
export const sampleRate = 22050;
// How many takes there are of each.
const onsets = 7, vowels = 5;
const profiles = {
  explain: { hz:216, pace:1.04, smile:.70 }, invite: { hz:230, pace:1.10, smile:1 },
  alert: { hz:239, pace:1.14, smile:.30 }, relief: { hz:209, pace:.98, smile:.55 },
  hushed: { hz:199, pace:.83, smile:.08 },
  // The Mistaken Cyclops says the same words through a far bigger throat. Its
  // length lowers every resonance, and the growl is the rasp of the loose folds.
  gloat: { hz:64, pace:.51, smile:.25, throat:.66, growl:.45 }, mutter: { hz:56, pace:.46, smile:0, throat:.64, growl:.30 },
  snarl: { hz:72, pace:.59, smile:0, throat:.68, growl:.75 }, bellow: { hz:92, pace:.50, smile:0, throat:.72, growl:1 },
  groan: { hz:60, pace:.40, smile:0, throat:.65, growl:.60 },
  // The grizzly. A huge gullet: pulses far apart that gutter, low resonances,
  // and words that drag. It has a babble of its own.
  starved: { hz:76, pace:.62, smile:0, gullet:.72, fry:.40, tongue:"bear" },
  ravenous: { hz:92, pace:.80, smile:0, gullet:.76, fry:.52, tongue:"bear" },
  // The two fighters, in the fairy's own tongue. A man's chest: lower
  // resonances, and no more than one pulse of the small voice for each of his.
  swordsman: { hz:112, pace:.97, smile:.25, gullet:.83, chest:true },
  partner: { hz:134, pace:1.02, smile:.40, gullet:.88, chest:true },
};

function hash(text) {
  let value = 2166136261;
  for (const character of text) value = Math.imul(value ^ character.codePointAt(0), 16777619);
  return value >>> 0;
}

function pronunciation(word, tongue="") {
  const spelling = word.toLowerCase().replace(/['’]/g, "");
  const groups = spelling.match(/[aeiouy]+/g) ?? [spelling];
  if (groups.length > 1 && /[^l]e$/.test(spelling)) groups.pop();
  return groups.map((letters, i) => {
    const seed = hash(tongue + spelling + ":" + i + letters);
    return { seed, vowel: seed % vowels, onset: (seed >>> 7) % onsets,
      stressed: i === hash(spelling) % groups.length };
  });
}

export function scoreLine(text, delivery) {
  const profile = profiles[delivery], notes = [];
  let time = .012;
  const phrases = text.match(/[^,.!?;:—…]+[,.!?;:—…]*/gu) ?? [];
  for (const phrase of phrases) {
    const words = phrase.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
    const ending = phrase.trim().at(-1);
    const question = ending === "?", exclaim = ending === "!";
    const clause = /[,;:—]/.test(ending);
    const register = (hash(phrase) % 401 - 200) / 125;
    for (const [index, word] of words.entries()) {
      const syllables = pronunciation(word, profile.tongue);
      for (const [i, syllable] of syllables.entries()) {
        const within = (i+.5)/syllables.length;
        const progress = (index+within)/words.length;
        const final = index === words.length-1 && i === syllables.length-1;
        // Skim through a pickup, then give the accented vowel room to open.
        const pickup = !final && (!syllable.stressed || word.length<=3);
        const rebound = final && exclaim && (delivery==="invite" || delivery==="explain");
        const smile = Math.min(1, profile.smile + (rebound ? .25 : 0));
        const seconds = ((pickup ? .075 : .139) + (syllable.seed % 24)/1000
          + (final ? .047 : 0) + (rebound ? .046 : 0))/profile.pace;
        const pitch = register + 1.9*Math.sin(Math.PI*progress) - 1.15*progress
          + (pickup ? -1.5 : 1.1) + (final && question ? .8 : 0);
        let bend = pickup ? 1.1+smile : -.7;
        if (final) {
          if (question) bend=4;
          else if (clause || rebound || delivery==="invite") bend=1.2+smile;
          else bend=exclaim ? -4.3 : -3;
        }
        const hushed=delivery==="hushed";
        notes.push({ ...syllable, at:time, seconds, hz:profile.hz*2**((hushed ? pitch*.56-2*progress : pitch)/12),
          bend, smile, rebound, gullet:profile.gullet ?? 1, fry:profile.fry ?? 0, throat:profile.throat, growl:profile.growl, ...profile.chest && { chest:true }, crest: (pickup ? 1.1 : 2.1) + 1.55*smile,
          level: (pickup ? .79 : 1)*(final && exclaim ? 1.10 : 1)*(hushed ? 1-.33*progress : 1) });
        time += seconds - (i+1 < syllables.length ? .013 : 0);
      }
      time += .012 + hash(word.toLowerCase())%16/1000;
    }
    time += ending==="…" && (delivery==="hushed" || profile.tongue) ? .35 : clause ? .095 : .16;
  }
  return notes;
}

// A chest the size of a hut: breath grinding along with the voice, folds that
// can't take the strain, and a short dark echo inside him.
function enlarge(out, growl) {
  let peak = 0, seed = 7719, level = 0, breath = 0, low = 0, smooth = 0;
  for (const v of out) peak = Math.max(peak,Math.abs(v));
  for (let i=0; i<out.length; i++) {
    const v = out[i]/peak;
    seed = Math.imul(seed,1664525)+1013904223|0;
    level += (Math.abs(v)-level)*.004;
    breath += (seed/2147483648-breath)*.16;
    low += (v-low)*.045;
    const driven = Math.tanh((1.7+1.5*growl)*(v+.6*low)+(.6+1.6*growl)*level*breath);
    smooth += (driven-smooth)*.72;
    out[i] = smooth;
  }
  for (const [ms,gain] of [[19,.30],[31,.26],[53,.22],[83,.16]]) {
    const delay = Math.round(ms*sampleRate/1000);
    let dull = 0;
    for (let i=out.length-1; i>=delay; i--) {
      dull += (out[i-delay]-dull)*.22;
      out[i] += gain*dull;
    }
  }
  for (let i=0; i<sampleRate*.05; i++) out[out.length-1-i] *= i/(sampleRate*.05);
}

// A voice that says anything, from the takes: what tools/bake_fairy_units.py wrote.
export function voiceFrom(bank, pcm) {
  if (bank.onsets.length !== onsets || bank.vowels.length !== vowels) throw new Error("These are other takes.");
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength), samples = new Float32Array(pcm.byteLength / 2);
  for (let i=0; i<samples.length; i++) samples[i] = view.getInt16(2*i, true)/32768;
  const sourcePeriod = bank.rate / bank.pitch;

  function sampleAt(position) {
    const index = Math.floor(position);
    return samples[index] + (position-index)*(samples[index+1]-samples[index]);
  }

  function renderSyllable(out, note) {
    const [start, vowel, end] = bank.cues[note.onset*bank.vowels.length + note.vowel];
    const count = Math.round(note.seconds*sampleRate), at = Math.round(note.at*sampleRate);
    const sourceStep = bank.rate/sampleRate;
    const attack = Math.min((vowel-start)/sourceStep, .34*count);
    const join = Math.round(.005*sampleRate);
    const tone = new Float32Array(count);
    const onset = bank.onsets[note.onset];
    const unvoiced = onset === "sh" || onset === "k";
    const { throat, growl } = note;
    let pulses = 0;

    // Pitch comes from pulse spacing. A small lift in the vowel resonances
    // separately suggests a smile, leaving the consonant at its native colour.
    for (let pulse=unvoiced ? attack : 0; pulse<count+join;) {
      const u = Math.min(1,pulse/count);
      const crest = note.crest*Math.sin(Math.PI*u)*(1.25-.50*u);
      // A happy exclamation briefly softens and dips, then springs up on the same vowel.
      const dipPhase = (u-.63)/.135;
      const catchInVoice = note.rebound ? Math.exp(-dipPhase*dipPhase) : 0;
      const inflection = note.bend*u + crest - (1.6+note.smile)*Math.exp(-pulse/(sampleRate*.022))
        - 4*catchInVoice;
      const wobble = growl ? growl*(.9*Math.sin(pulses*2.4)+.6*Math.sin(pulses*.73+note.seed)) : 0;
      const period = sampleRate/(note.hz*2**((inflection+wobble)/12));
      const vowelWeight = Math.max(0,Math.min(1,(pulse-attack)/(.022*sampleRate)));
      const grainStep = sourceStep*(1+.078*note.smile*vowelWeight)*(throat ?? note.gullet);
      // One pulse of the small voice, however far apart the big one's pulses are.
      const reach = throat || note.chest ? Math.min(period,1.15*sourcePeriod/grainStep) : note.fry ? Math.min(period,sampleRate/105) : period;
      // Every other pulse of a rough voice comes weak.
      const force = pulses%2 ? 1-note.fry-.55*(growl ?? 0) : 1;
      pulses++;
      const position = pulse<attack ? start+(vowel-start)*pulse/attack
        : vowel+(end-vowel-sourcePeriod)*Math.min(1,(pulse-attack)/(count-attack));
      const center = vowel + Math.round((position-vowel)/sourcePeriod)*sourcePeriod;
      for (let i=Math.max(0,Math.ceil(pulse-reach)); i<Math.min(count,pulse+reach); i++) {
        const delta = i-pulse;
        const window = .5+.5*Math.cos(Math.PI*delta/reach);
        tone[i] += force*window*(1-.43*catchInVoice)*sampleAt(Math.max(start, Math.min(end-2,center+delta*grainStep)));
      }
      pulse += period;
    }
    for (let i=0; i<count; i++) {
      let sample = tone[i];
      if (unvoiced && i<attack+join) {
        // Shorten the middle of a hiss or stop. Keep its attack and release at native speed.
        const cross = Math.max(0,Math.min(1,(i/attack-.30)/.40));
        const consonant = (1-cross)*sampleAt(start+i*sourceStep) + cross*sampleAt(vowel+(i-attack)*sourceStep);
        const mix = Math.max(0,(i-attack)/join);
        sample = consonant*(1-mix)+sample*mix;
      }
      const envelope = Math.min(1,i/(.004*sampleRate),(count-1-i)/(.013*sampleRate));
      out[at+i] += note.level*envelope*sample;
    }
  }

  function renderLine(text, delivery) {
    const notes = scoreLine(text, delivery);
    if (!notes.length) throw new Error("No speakable words in line: "+text);
    const last = notes.at(-1);
    const giant = profiles[delivery].throat !== undefined, tail = giant ? .34 : .032;
    const out = new Float32Array(Math.ceil((last.at+last.seconds+tail)*sampleRate));
    for (const note of notes) renderSyllable(out,note);
    if (giant) enlarge(out,profiles[delivery].growl);
    let peak=0;
    for (const v of out) peak=Math.max(peak,Math.abs(v));
    const gain=delivery==="hushed" ? 18600 : 24500;
    return Int16Array.from(out, v=>Math.round(gain*v/peak));
  }

  return renderLine;
}
