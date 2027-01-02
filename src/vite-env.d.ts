/// <reference types="vite/client" />

// Leads from the page to the files of public/. See vite.config.ts.
declare const __PUBLIC__: string;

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
  // Each pack has a name (see tools/model_pack.mjs), and is one file, or the
  // parts of one in order.
  export const packs: Partial<Record<"gzip" | "brotli", Readonly<Record<string, { readonly parts: readonly string[]; readonly size: number }>>>>;
}
declare module "virtual:hero-face" {
  const encoded: string;
  export default encoded;
}
declare module "virtual:body-shade" {
  export const url: string;
}
declare module "virtual:body-ground" {
  export const url: string;
}
// What speech is heard with. See src/hearing and tools/hearing.mjs.
declare module "virtual:hearing" {
  export const files: import("./hearing/words").HearingFiles;
}
