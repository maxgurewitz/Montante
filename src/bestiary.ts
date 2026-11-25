export const bestiary = [
  {
    species: "bull",
    releaseAt: 0.28,
    contactAt: 0.69,
    recoverAt: 0.76,
    pace: 2.05,
    stride: 0.95,
    hip: 1.32,
    pitch: -0.52,
    attackTime: 1.65,
    lunge: 4.8,
  },
  {
    species: "crocodile",
    releaseAt: 0.32,
    contactAt: 0.58,
    recoverAt: 0.73,
    pace: 2.54,
    stride: 1.08,
    hip: 1.16,
    pitch: -0.98,
    attackTime: 0.98,
    lunge: 2.8,
  },
  {
    species: "goat",
    releaseAt: 0.42,
    contactAt: 0.58,
    recoverAt: 0.68,
    pace: 2.43,
    stride: 1.18,
    hip: 1.57,
    pitch: -0.4,
    attackTime: 1.08,
    lunge: 3.3,
  },
  {
    species: "wolf",
    releaseAt: 0.25,
    contactAt: 0.68,
    recoverAt: 0.77,
    pace: 3.08,
    stride: 1.26,
    hip: 1.39,
    pitch: -0.73,
    attackTime: 1.02,
    lunge: 4.1,
  },
  {
    species: "hyena",
    releaseAt: 0.27,
    contactAt: 0.41,
    recoverAt: 0.54,
    pace: 2.66,
    stride: 0.85,
    hip: 1.14,
    pitch: -0.63,
    attackTime: 1.8,
    lunge: 3.5,
  },
] as const;

// The hyena takes three alternating steps through its combination. Movement,
// poses and contact windows read the same local beat.
export function strikeBeat(form: number, cycle: number) {
  const count = form === 4 ? 3 : 1;
  const beat = Math.min(count - 1, Math.floor(Math.max(0, cycle) * count));
  return { beat, phase: Math.min(1, Math.max(0, cycle) * count - beat), count };
}
export function attackTravel(form: number, cycle: number) {
  const { beat, phase, count } = strikeBeat(form, cycle);
  const species = bestiary[form];
  const end =
    form === 0 || form === 3 || form === 2
      ? species.recoverAt
      : species.contactAt + 0.05;
  const t = Math.max(
    0,
    Math.min(1, (phase - species.releaseAt) / (end - species.releaseAt)),
  );
  // Leaps carry horizontal speed through the apex. Ground rushes accelerate into contact.
  const drive = form === 2 || form === 3 ? t : t * t * (3 - 2 * t);
  return (beat + drive) / count;
}
