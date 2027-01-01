import { rate } from "./words";

// The player's microphone, as sound that the ear understands: one channel, 16,000
// samples a second, a tenth of a second at a time.

// Runs on the browser's own thread for sound. Each sample that leaves is the
// mean of those that came during it.
const tap = `registerProcessor("tap", class extends AudioWorkletProcessor {
  out = new Float32Array(${rate / 10}); n = 0; sum = 0; weight = 0; step = sampleRate / ${rate};
  process([input]) {
    if (!input.length) return true;
    for (let i = 0; i < input[0].length; i++) {
      let v = 0;
      for (const channel of input) v += channel[i];
      v /= input.length;
      const part = Math.min(1, this.step - this.weight);
      this.sum += v * part; this.weight += part;
      if (this.weight < this.step - 1e-9) continue;
      this.out[this.n++] = this.sum / this.step;
      this.weight = 1 - part; this.sum = v * this.weight;
      if (this.n < this.out.length) continue;
      this.port.postMessage(this.out, [this.out.buffer]);
      this.out = new Float32Array(${rate / 10}); this.n = 0;
    }
    return true;
  }
});`;

// An iPhone makes everything else quieter while it cancels echoes.
export type Echo = "cancelled" | "left in";

export class Microphone {
  // How loud it was just now, from 0 to 1.
  level = 0;
  // While somebody babbles out of this device's own speaker, it hears silence.
  deaf = false;
  private constructor(private stream: MediaStream, private context: AudioContext) {}

  // To be called from a tap, as the browser may ask the player first.
  static async open(echo: Echo, hear: (samples: Float32Array<ArrayBuffer>) => void, ended: () => void) {
    const clean = echo === "cancelled", context = new AudioContext();
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: clean, noiseSuppression: clean, autoGainControl: true } });
      const mic = new Microphone(stream, context);
      for (const track of stream.getTracks()) track.addEventListener("ended", ended);
      const url = URL.createObjectURL(new Blob([tap], { type: "text/javascript" }));
      await context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      const node = new AudioWorkletNode(context, "tap"), quiet = context.createGain();
      quiet.gain.value = 0;
      node.port.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) => {
        if (mic.deaf) data.fill(0);
        mic.level = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
        hear(data);
      };
      // Without a way out, a browser would not run it.
      context.createMediaStreamSource(stream).connect(node).connect(quiet).connect(context.destination);
      if (context.state !== "running") await context.resume();
      return mic;
    } catch (error) {
      for (const track of stream?.getTracks() ?? []) track.stop();
      void context.close();
      throw error;
    }
  }

  get settings() { return this.stream.getAudioTracks()[0]?.getSettings(); }

  close() {
    for (const track of this.stream.getTracks()) track.stop();
    void this.context.close();
  }
}
