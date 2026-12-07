// Offline source/filter voice synthesis. Each word keeps its invented pronunciation;
// the sentence controls stress, timing, rests and the pitch contour.
export const sampleRate = 22050;
const tau = 2 * Math.PI;
const vowels = [[690,1450,2870], [500,2150,3180], [340,2450,3320], [535,1060,2830], [375,930,2660]];
const profiles = {
  explain: { hz:345, pace:1, lift:0 }, invite: { hz:364, pace:1.08, lift:1.1 },
  alert: { hz:386, pace:1.12, lift:2.2 }, relief: { hz:333, pace:.95, lift:-.6 },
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
    return { seed, vowel: seed % vowels.length, glide: (seed >>> 12) % vowels.length,
      onset: (seed >>> 7) % 5, stressed: i === hash(spelling) % groups.length };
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
          + (final ? (question ? 2 : exclaim ? .9 : -.8) : 0);
        notes.push({ ...syllable, at:time, seconds, hz:profile.hz*2**(pitch/12),
          bend: final ? (question ? 5.5 : clause ? 1.4 : exclaim ? -4.7 : -3.2) : profile.lift-.7,
          level: (accent ? 1 : .81)*(final && exclaim ? 1.13 : 1) });
        time += seconds - (i+1 < syllables.length ? .013 : 0);
      }
      time += .018 + hash(word.toLowerCase())%19/1000;
    }
    time += clause ? .095 : .16;
  }
  return notes;
}

function renderSyllable(out, note) {
  const count = Math.round(note.seconds*sampleRate), start = Math.round(note.at*sampleRate);
  const from = vowels[note.vowel], to = vowels[note.glide];
  const widths = [100,165,235], levels = [1,.70,.30];
  const radius = widths.map(w => Math.exp(-Math.PI*w/sampleRate));
  const feedback = radius.map(r => -r*r), coeff = [0,0,0], input = [0,0,0];
  const y1 = [0,0,0], y2 = [0,0,0];
  const onset = [.012,.032,.045,.027,.018][note.onset];
  let seed = note.seed, phase = 0, lastNoise = 0, softNoise = 0;
  for (let i=0;i<count;i++) {
    const t = i/sampleRate, u = i/count;
    // Open out of the consonant, then lightly glide between the last two vowels.
    if (i%24 === 0) {
      const glide = .46*Math.max(0,(u-.38)/.62);
      for (let f=0;f<3;f++) {
        const formant = (from[f]+(to[f]-from[f])*glide)*(1-.19*Math.exp(-t/.024));
        const w = tau*formant/sampleRate;
        coeff[f] = 2*radius[f]*Math.cos(w);
        input[f] = (1-radius[f])*Math.sin(w)*levels[f];
      }
    }
    seed = (Math.imul(1664525,seed)+1013904223) >>> 0;
    const noise = seed/2147483648-1, hiss = noise-lastNoise;
    lastNoise = noise;
    softNoise += .22*(noise-softNoise);
    const pitch = note.hz*2**((note.bend*u + 1.6*Math.sin(Math.PI*u) - 1.4*Math.exp(-t/.018))/12);
    phase = (phase + pitch*(1+.006*Math.sin(34*t)+.003*softNoise)/sampleRate)%1;
    // A smooth opening and shorter closing glottal pulse excite three vocal-tract resonances.
    const throat = phase<.55 ? Math.sin(Math.PI*phase/.55) : phase<.76 ? -2.62*Math.sin(Math.PI*(phase-.55)/.21) : 0;
    const voiced = Math.min(1,Math.max(0,(t-onset*.42)/.018));
    const excitation = voiced*(throat + .09*noise);
    let mouth = 0;
    for (let f=0;f<3;f++) {
      const y = input[f]*excitation + coeff[f]*y1[f] + feedback[f]*y2[f];
      y2[f]=y1[f]; y1[f]=y; mouth+=y;
    }
    const consonant = Math.exp(-t/onset)*(note.onset===2 ? .19*hiss : note.onset===3 ? .22*softNoise :
      note.onset===1 ? .12*Math.sin(tau*phase) : .06*hiss);
    const envelope = Math.min(1,t/.008)*Math.min(1,(count-i)/(.027*sampleRate));
    out[start+i] += note.level*envelope*(mouth + consonant + .055*voiced*Math.sin(tau*phase));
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
