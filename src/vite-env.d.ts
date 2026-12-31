/// <reference types="vite/client" />

declare module "virtual:grizzly-speech" {
  export const url: string;
  export const cues: Readonly<Record<string, readonly [offset: number, duration: number]>>;
}

declare module "virtual:fairy-speech" {
  export const url: string;
  export const cues: Readonly<Record<string, readonly [offset: number, duration: number, mouth: string]>>;
}

declare module "virtual:cyclops-speech" {
  export const url: string;
  // How far his mouth opens is a digit for every fifteenth of a second.
  export const cues: Readonly<Record<string, readonly [offset: number, duration: number, mouth: string]>>;
}

// The finished models, if a build has made them. See baked.ts.
declare module "virtual:models" {
  export const packs: Partial<Record<"game" | "looks", { url: string; size: number }>>;
}
