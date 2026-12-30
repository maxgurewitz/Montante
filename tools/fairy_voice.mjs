import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Each word keeps its invented pronunciation. The sentence conducts a small
// bank of consonant-vowel takes from Flite's SLT voice.
export const sampleRate = 22050;
const metadata = readFileSync(new URL("./fairy_units/slt.json", import.meta.url));
const pcm = readFileSync(new URL("./fairy_units/slt.pcm", import.meta.url));
export const voiceSourceDigest = createHash("sha256").update(metadata).update(pcm).digest("hex");
const bank = JSON.parse(metadata);
const samples = new Float32Array(pcm.length / 2);
for (let i=0; i<samples.length; i++) samples[i] = pcm.readInt16LE(2*i)/32768;
const sourcePeriod = bank.rate / bank.pitch;
const profiles = {
  explain: { hz:216, pace:1.04, smile:.70 }, invite: { hz:230, pace:1.10, smile:1 },
  alert: { hz:239, pace:1.14, smile:.30 }, relief: { hz:209, pace:.98, smile:.55 },
  hushed: { hz:199, pace:.83, smile:.08 },
  // The grizzly. A huge throat: pulses far apart that gutter, low resonances,
  // and words that drag. It has a babble of its own.
  starved: { hz:76, pace:.62, smile:0, throat:.72, fry:.40, tongue:"bear" },
  ravenous: { hz:92, pace:.80, smile:0, throat:.76, fry:.52, tongue:"bear" },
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
    return { seed, vowel: seed % bank.vowels.length, onset: (seed >>> 7) % bank.onsets.length,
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
          bend, smile, rebound, crest: (pickup ? 1.1 : 2.1) + 1.55*smile,
          throat:profile.throat ?? 1, fry:profile.fry ?? 0,
          level: (pickup ? .79 : 1)*(final && exclaim ? 1.10 : 1)*(hushed ? 1-.33*progress : 1) });
        time += seconds - (i+1 < syllables.length ? .013 : 0);
      }
      time += .012 + hash(word.toLowerCase())%16/1000;
    }
    time += ending==="…" && (delivery==="hushed" || profile.tongue) ? .35 : clause ? .095 : .16;
  }
  return notes;
}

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

  // Pitch comes from pulse spacing. A small lift in the vowel resonances
  // separately suggests a smile, leaving the consonant at its native colour.
  let beat=0;
  for (let pulse=unvoiced ? attack : 0; pulse<count+join;) {
    // Every other pulse of a rough voice comes weak.
    const strength = beat++%2 ? 1-note.fry : 1;
    const u = Math.min(1,pulse/count);
    const crest = note.crest*Math.sin(Math.PI*u)*(1.25-.50*u);
    // A happy exclamation briefly softens and dips, then springs up on the same vowel.
    const dipPhase = (u-.63)/.135;
    const catchInVoice = note.rebound ? Math.exp(-dipPhase*dipPhase) : 0;
    const inflection = note.bend*u + crest - (1.6+note.smile)*Math.exp(-pulse/(sampleRate*.022))
      - 4*catchInVoice;
    const period = sampleRate/(note.hz*2**(inflection/12));
    const vowelWeight = Math.max(0,Math.min(1,(pulse-attack)/(.022*sampleRate)));
    const grainStep = sourceStep*note.throat*(1+.078*note.smile*vowelWeight);
    const position = pulse<attack ? start+(vowel-start)*pulse/attack
      : vowel+(end-vowel-sourcePeriod)*Math.min(1,(pulse-attack)/(count-attack));
    const center = vowel + Math.round((position-vowel)/sourcePeriod)*sourcePeriod;
    const reach = note.fry ? Math.min(period,sampleRate/105) : period;
    for (let i=Math.max(0,Math.ceil(pulse-reach)); i<Math.min(count,pulse+reach); i++) {
      const delta = i-pulse;
      const window = .5+.5*Math.cos(Math.PI*delta/reach);
      tone[i] += strength*window*(1-.43*catchInVoice)*sampleAt(Math.max(start, Math.min(end-2,center+delta*grainStep)));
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

export function renderLine(text, delivery) {
  const notes = scoreLine(text, delivery);
  if (!notes.length) throw new Error("No speakable words in line: "+text);
  const last = notes.at(-1);
  const out = new Float32Array(Math.ceil((last.at+last.seconds+.032)*sampleRate));
  for (const note of notes) renderSyllable(out,note);
  let peak=0;
  for (const v of out) peak=Math.max(peak,Math.abs(v));
  const gain=delivery==="hushed" ? 18600 : 24500;
  return Int16Array.from(out, v=>Math.round(gain*v/peak));
}
