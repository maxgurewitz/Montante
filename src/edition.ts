// The rules that this page has. Every edition of the game has a number of its own.
declare const __EDITION__: number | undefined;
export const edition = typeof __EDITION__ === "number" ? __EDITION__ : 0;
