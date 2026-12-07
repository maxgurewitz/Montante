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
  explain: { hz:212, pace:1, lift:0 }, invite: { hz:225, pace:1.08, lift:1.1 },
  alert: { hz:239, pace:1.12, lift:2.2 }, relief: { hz:203, pace:.95, lift:-.6 },
};

function hash(text) {
  let value = 2166136261;
  for (const character of text) value = Math.imul(value ^ character.codePointAt(0), 16777619);
  return value >>> 0;
}

function pronunciation(word) {
  const spelling = word.toLowerCase().replace(/['’]/g, "");
  const groups = spelling.match(/[aeiouy]+/g) ?? [spelling];
  if (groups.length > 1 && /[^l]e$/.test(spelling)) groups.pop();
  return groups.map((letters, i) => {
    const seed = hash(spelling + ":" + i + letters);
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
      const syllables = pronunciation(word);
      for (const [i, syllable] of syllables.entries()) {
        const within = (i+.5)/syllables.length;
        const progress = (index+within)/words.length;
        const final = index === words.length-1 && i === syllables.length-1;
        const accent = syllable.stressed ? 1 : 0;
        const seconds = (.093 + .034*accent + (syllable.seed % 31)/1000 + (final ? .057 : 0))/profile.pace;
        const pitch = register + 2.4*Math.sin(Math.PI*progress) - 2.0*progress + accent*1.3
          + (final ? (question ? .8 : exclaim ? .9 : -.8) : 0);
        notes.push({ ...syllable, at:time, seconds, hz:profile.hz*2**(pitch/12),
          bend: final ? (question ? 4 : clause ? 1.4 : exclaim ? -4.7 : -3.2) : profile.lift-.7,
          level: (accent ? 1 : .81)*(final && exclaim ? 1.13 : 1) });
        time += seconds - (i+1 < syllables.length ? .013 : 0);
      }
      time += .018 + hash(word.toLowerCase())%19/1000;
    }
    time += clause ? .095 : .16;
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

  // Re-space whole vocal pulses instead of speeding up the sample. This lets
  // a question rise while the vowel resonances keep the same speaker's timbre.
  for (let pulse=unvoiced ? attack : 0; pulse<count+join;) {
    const u = Math.min(1,pulse/count);
    const inflection = note.bend*u + 1.6*Math.sin(Math.PI*u) - 1.4*Math.exp(-pulse/(sampleRate*.018));
    const period = sampleRate/(note.hz*2**(inflection/12));
    const position = pulse<attack ? start+(vowel-start)*pulse/attack
      : vowel+(end-vowel-sourcePeriod)*Math.min(1,(pulse-attack)/(count-attack));
    const center = vowel + Math.round((position-vowel)/sourcePeriod)*sourcePeriod;
    for (let i=Math.max(0,Math.ceil(pulse-period)); i<Math.min(count,pulse+period); i++) {
      const delta = i-pulse;
      const window = .5+.5*Math.cos(Math.PI*delta/period);
      tone[i] += window*sampleAt(Math.max(start, Math.min(end-2,center+delta*sourceStep)));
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
  if (!notes.length) throw new Error("No speakable words in fairy line: "+text);
  const last = notes.at(-1);
  const out = new Float32Array(Math.ceil((last.at+last.seconds+.032)*sampleRate));
  for (const note of notes) renderSyllable(out,note);
  let peak=0;
  for (const v of out) peak=Math.max(peak,Math.abs(v));
  return Int16Array.from(out, v=>Math.round(24500*v/peak));
}
