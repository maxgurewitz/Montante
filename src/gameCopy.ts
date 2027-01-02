import { edition } from "./edition";
import { slotBytes } from "./rules/ecs";

export { edition };

// The bytes of a whole game as text, for the browser's storage.
// It says by which rules it was made, as another edition can't read its bytes.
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
