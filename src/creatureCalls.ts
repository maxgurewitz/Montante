// The howl of the wolf, for which there is no recording. A howl is nearly a
// pure note: a few harmonics of one pitch that breaks upwards, stays, wavers
// and falls off, with some breath in it.
const rate = 24000, seconds = 2.2;
export const howlTakes = 3;
// Where the pitch goes, as shares of the length and hertz.
const songs = [
  [[0, 215], [.10, 300], [.20, 455], [.50, 470], [.72, 430], [.90, 330], [1, 250]],
  [[0, 235], [.08, 330], [.17, 505], [.36, 480], [.44, 425], [.70, 440], [.92, 320], [1, 235]],
  [[0, 190], [.14, 270], [.26, 400], [.60, 425], [.78, 400], [1, 215]],
] as const;
const ease = (t: number) => t * t * (3 - 2 * t);
export function howlSamples(take: number) {
  const data = new Float32Array(Math.ceil(rate * seconds)), song = songs[take];
  let phase = 0, seed = 97 + take, breath = 0, low = 0, k = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate, u = t / seconds;
    while (k < song.length - 2 && u > song[k + 1][0]) k++;
    const [a, from] = song[k], [b, to] = song[k + 1], glide = from + (to - from) * ease((u - a) / (b - a));
    // It wavers more the longer it is held.
    const waver = 1 + (.004 + .012 * u) * Math.sin(2 * Math.PI * 5.3 * t + 1.1 * Math.sin(3 * t)), pitch = glide * waver;
    phase += 2 * Math.PI * pitch / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    low += (noise - low) * .22; breath += (low - breath) * .10;
    // The mouth opens on the way up and closes round the end.
    const open = ease(Math.min(1, u / .22)) * (1 - .75 * ease(Math.max(0, (u - .70) / .30)));
    const swell = ease(Math.min(1, u / .09)) * (1 - ease(Math.max(0, (u - .74) / .26))), rough = 1 + .18 * (1 - open) * Math.sin(phase / 2);
    const voice = Math.sin(phase) + (.30 + .30 * open) * Math.sin(2 * phase + .4) + (.08 + .24 * open) * Math.sin(3 * phase + 1.1) + .10 * open * Math.sin(4 * phase + 2) + .05 * open * Math.sin(5 * phase);
    data[i] = .42 * swell * (rough * voice * (.93 + .07 * Math.sin(2 * Math.PI * 5.3 * t)) + 1.1 * (low - breath) * (.35 + .65 * open));
  }
  // A clearing with trees round it answers a little.
  for (const [after, share] of [[.083, .22], [.147, .17], [.231, .12]]) { const d = Math.round(after * rate); for (let i = data.length - 1; i >= d; i--) data[i] += share * data[i - d]; }
  let peak = 0;
  for (const x of data) peak = Math.max(peak, Math.abs(x));
  const fade = .05 * rate;
  for (let i = 0; i < data.length; i++) data[i] *= .8 / peak * Math.min(1, (data.length - i) / fade);
  return data;
}
export function howlSound(ctx: BaseAudioContext, take: number) {
  const samples = howlSamples(take), buffer = ctx.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  return buffer;
}
