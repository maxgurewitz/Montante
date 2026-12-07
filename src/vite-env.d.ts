/// <reference types="vite/client" />

declare module "virtual:fairy-speech" {
  export const url: string;
  export const cues: Readonly<Record<string, readonly [offset: number, duration: number]>>;
}
