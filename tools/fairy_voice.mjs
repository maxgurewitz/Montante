import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { voiceFrom } from "../src/babble.mjs";

// The talk of src/babble.mjs, for the lines that are baked with the game.
export { sampleRate, scoreLine } from "../src/babble.mjs";
const metadata = readFileSync(new URL("./fairy_units/slt.json", import.meta.url));
const pcm = readFileSync(new URL("./fairy_units/slt.pcm", import.meta.url));
export const voiceSourceDigest = createHash("sha256").update(metadata).update(pcm).digest("hex");
export const renderLine = voiceFrom(JSON.parse(metadata), pcm);
