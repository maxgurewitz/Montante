import * as T from "three";

// One draw call for all things of a sort that are in sight. Each cell of the
// land keeps its own numbers, and what is in the picture is copied from there
// into a single buffer, only when that has changed.
export class Batch {
  private data: Float32Array;
  private buffer: T.InstancedInterleavedBuffer;
  readonly geometry = new T.InstancedBufferGeometry();
  count = 0;
  // `names` are the vertex attributes, four numbers each.
  constructor(model: T.BufferGeometry, private readonly names: readonly string[], room = 64) {
    for (const [name, attribute] of Object.entries(model.attributes)) this.geometry.setAttribute(name, attribute);
    this.geometry.setIndex(model.index);
    this.geometry.instanceCount = 0;
    [this.data, this.buffer] = this.grow(room);
  }
  get stride() { return 4 * this.names.length; }
  private grow(room: number): [Float32Array, T.InstancedInterleavedBuffer] {
    const data = new Float32Array(room * this.stride), buffer = new T.InstancedInterleavedBuffer(data, this.stride).setUsage(T.DynamicDrawUsage) as T.InstancedInterleavedBuffer;
    this.names.forEach((name, i) => this.geometry.setAttribute(name, new T.InterleavedBufferAttribute(buffer, 4, 4 * i)));
    return [data, buffer];
  }
  fill(parts: Iterable<Float32Array>) {
    const list = [...parts], size = list.reduce((sum, { length }) => sum + length, 0);
    if (size > this.data.length) {
      // Three frees the buffer of an attribute only along with its geometry.
      this.geometry.dispose();
      [this.data, this.buffer] = this.grow(Math.ceil(1.4 * size / this.stride));
    }
    let at = 0;
    for (const part of list) { this.data.set(part, at); at += part.length; }
    this.send(size / this.stride);
  }
  // For whoever writes the numbers of each picture themselves.
  get numbers() { return this.data; }
  send(count: number) {
    this.geometry.instanceCount = this.count = count;
    this.buffer.clearUpdateRanges();
    if (!count) return;
    this.buffer.addUpdateRange(0, count * this.stride);
    this.buffer.needsUpdate = true;
  }
  dispose() { this.geometry.dispose(); }
}
