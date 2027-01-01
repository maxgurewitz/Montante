import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import { MeshoptEncoder } from "meshoptimizer/encoder";

// The models are packed in groups, each in a file of its own. So when one animal
// changes, nobody has to download the others again.
export const groupOf = name => /^part\/(enemy\d+)\//.exec(name)?.[1] ?? /^(cyclops|grizzly|chimera|centipede)\b/.exec(name)?.[1]
  ?? (/^(part\/hero|outfit|cape)\b/.test(name) ? "fighter" : "world");

// Writes the packs that src/baked.ts reads. `freeze` comes from there.
export async function modelPacker(freeze) {
  await MeshoptEncoder.ready;
  const groups = new Map();
  return {
    add(name, model) {
      const group = groupOf(name);
      if (!groups.has(group)) groups.set(group, packer(freeze));
      groups.get(group).add(name, model);
    },
    finish: () => new Map([...groups].sort(([a], [b]) => a < b ? -1 : 1).map(([group, pack]) => [group, pack.finish()])),
  };
}
function packer(freeze) {
  const models = {}, columns = [], chunks = [], known = new Map();
  let from = 0;
  const keep = column => {
    const { kind, rows, stride, count } = rowsOf(column), { size, low, places, turns } = column;
    const digest = createHash("sha256").update(JSON.stringify([kind, size, low, places, turns])).update(rows).digest("hex");
    if (known.has(digest)) return known.get(digest);
    const packed = count ? MeshoptEncoder.encodeVertexBufferLevel(rows, count, stride, 3) : new Uint8Array();
    chunks.push(packed);
    columns.push({ kind, size, count, from, bytes: packed.length, stride, low, places, turns });
    from += packed.length;
    known.set(digest, columns.length - 1);
    return columns.length - 1;
  };
  return {
    add(name, model) {
      const kept = freeze(model, keep);
      if (name in models && JSON.stringify(models[name]) !== JSON.stringify(kept)) throw Error(`There are two models called "${name}".`);
      models[name] = kept;
    },
    finish() {
      const list = Buffer.from(JSON.stringify({ models, columns })), length = Buffer.alloc(4);
      length.writeUInt32LE(list.length);
      return Buffer.concat([length, list, ...chunks]);
    },
  };
}

// Every pack twice, as not every browser can undo brotli, which is smaller. All
// of it goes into one file, which only ever lies in the cache of a build.
const { BROTLI_PARAM_QUALITY: quality, BROTLI_PARAM_LGWIN: reach, BROTLI_PARAM_SIZE_HINT: hint } = constants;
const press = { gzip: raw => promisify(gzip)(raw, { level: 9 }),
  brotli: raw => promisify(brotliCompress)(raw, { params: { [quality]: 11, [reach]: 24, [hint]: raw.length } }) };
export const formats = Object.keys(press);
export async function compress(packs) {
  const jobs = [...packs].flatMap(([group, raw]) => formats.map(async format => [`${group}-${format}`, await press[format](raw)]));
  return new Map(await Promise.all(jobs));
}
export function bundle(packs) {
  const list = Buffer.from(JSON.stringify([...packs].map(([group, { length }]) => [group, length]))), length = Buffer.alloc(4);
  length.writeUInt32LE(list.length);
  return Buffer.concat([length, list, ...packs.values()]);
}
export function unbundle(file) {
  let from = 4 + file.readUInt32LE(0);
  return new Map(JSON.parse(file.subarray(4, from)).map(([group, length]) => [group, file.subarray(from, from += length)]));
}

// The codec wants rows of whole words, and numbers of 16 bits or less.
function rowsOf({ values, size, low, places }) {
  const kind = values.constructor.name, count = values.length / size;
  let numbers = values;
  if (kind === "Float32Array") {
    numbers = new Uint16Array(values.length);
    for (let i = 0; i < values.length; i++) {
      const c = i % size, n = values[i] * 2 ** places[c] - low[c];
      if (n < 0 || n > 65535 || n !== Math.round(n)) throw Error(`A number of ${values[i]} does not fit.`);
      numbers[i] = n;
    }
  }
  const wide = numbers.BYTES_PER_ELEMENT, stride = Math.ceil(size * wide / 4) * 4, rows = new numbers.constructor(count * stride / wide);
  for (let i = 0; i < count; i++) for (let c = 0; c < size; c++) rows[i * stride / wide + c] = numbers[i * size + c];
  return { kind, stride, count, rows: new Uint8Array(rows.buffer) };
}
