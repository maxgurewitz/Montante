/// <reference types="vite/client" />

declare module "virtual:grizzly-speech" {
  export const url: string;
  export const cues: Readonly<Record<string, readonly [offset: number, duration: number]>>;
}

declare module "virtual:fairy-speech" {
  export const url: string;
  export const cues: Readonly<Record<string, readonly [offset: number, duration: number]>>;
}
