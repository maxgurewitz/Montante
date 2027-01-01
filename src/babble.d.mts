export const sampleRate: number;
export type Delivery = "explain" | "invite" | "alert" | "relief" | "hushed" | "gloat" | "mutter" | "snarl" | "bellow" | "groan"
  | "starved" | "ravenous" | "swordsman" | "partner";
export interface Takes { rate: number; pitch: number; onsets: string[]; vowels: string[]; cues: number[][] }
export function scoreLine(text: string, delivery: Delivery): { at: number; seconds: number; hz: number }[];
// The samples of a line, or an error if there is no word in it.
export function voiceFrom(takes: Takes, pcm: Uint8Array): (text: string, delivery: Delivery) => Int16Array<ArrayBuffer>;
