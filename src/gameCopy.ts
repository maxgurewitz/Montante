import { slotBytes } from "./rules/ecs";

// The bytes of a whole game as text, for the browser's storage.
//
// The rules that a copy was made by. Another edition can't read its bytes.
declare const __EDITION__: number | undefined;
export const edition = typeof __EDITION__ === "number" ? __EDITION__ : 0;

export interface GameCopy { edition: number; state: string }
export const writeCopy = (bytes: Uint8Array): GameCopy => ({ edition, state: toText(bytes) });
// Undefined if this page can't go on from it.
export function readCopy(copy: GameCopy | undefined): Uint8Array<ArrayBuffer> | undefined {
  if (copy?.edition !== edition) return;
  try {
    const bytes = fromText(copy.state);
    return bytes.length === slotBytes() ? bytes : undefined;
  } catch { /* It isn't even text of the right kind. */ }
}

// The newest browsers do this by themselves, many times faster.
type Native = { toBase64?(): string };
function toText(bytes: Uint8Array) {
  const native = (bytes as Native).toBase64?.();
  if (native !== undefined) return native;
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
const fromText = (text: string) => Uint8Array.from(atob(text), c => c.charCodeAt(0));
