import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { MeshoptEncoder } from "meshoptimizer/encoder";

// Writes the file that src/baked.ts reads. `freeze` comes from there.
export async function modelPacker(freeze) {
  await MeshoptEncoder.ready;
  const models = {}, columns = [], chunks = [], known = new Map();
  let from = 0;
  const keep = column => {
    const { kind, rows, stride, count } = rowsOf(column), { size, low, places } = column;
    const digest = createHash("sha256").update(JSON.stringify([kind, size, low, places])).update(rows).digest("hex");
    if (known.has(digest)) return known.get(digest);
    const packed = count ? MeshoptEncoder.encodeVertexBufferLevel(rows, count, stride, 3) : new Uint8Array();
    chunks.push(packed);
    columns.push({ kind, size, count, from, bytes: packed.length, stride, low, places });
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
      return gzipSync(Buffer.concat([length, list, ...chunks]), { level: 9 });
    },
  };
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
