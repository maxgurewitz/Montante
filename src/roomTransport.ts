import type { Bytes } from "./wire";

// The two ways to reach a room. WebTransport runs over UDP, so a lost packet
// holds up nothing else. WebSocket runs over TCP, which any host and nearly any
// network lets through, but there one lost packet makes all others wait.
// The page and the server have to be set to the same one.
const transports = ["webtransport", "websocket"] as const;
type Transport = typeof transports[number];
const isTransport = (name: string): name is Transport => transports.includes(name as Transport);
// What this page was built for, along with the server's address.
export const builtFor = (import.meta.env.VITE_ROOMS_TRANSPORT || "webtransport") as Transport;
// Not every browser speaks QUIC to a page yet.
export const speaks = (transport: Transport) => transport === "websocket" || "WebTransport" in globalThis;

// Where a room server lives. One on this computer signs its own certificate,
// and says at /rooms.json which one to trust. Of any other, whoever shares the
// link has to say it: `cert` is the certificate's fingerprint.
export interface Host { readonly url: string; readonly local: boolean; readonly transport: Transport; readonly cert?: string }

// The server that a link names, as "address:port". The link may also say how to
// reach it, and give a fingerprint. Those only make sense for WebTransport.
export function hostNamed(server: string, cert?: string | null, transport?: string | null): Host | undefined {
  transport ??= cert ? "webtransport" : builtFor;
  if (!isTransport(transport)) return;
  if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/.test(server)) return { url: new URL(server).origin, local: true, transport };
  if (!/^([a-z0-9-]+(\.[a-z0-9-]+)*|\[[0-9a-f:]+\]):\d{1,5}$/i.test(server) || !URL.canParse("https://" + server)) return;
  // A fingerprint that lost its end on the way here would only fail later.
  if (cert && !/^[\w-]{43}$/.test(cert)) return;
  return { url: new URL("https://" + server).origin, local: false, transport, ...(cert && { cert }) };
}

// A line that is up. It has one reliable channel, and packets that may get lost.
export interface Way {
  // For checks: what this page called the line.
  readonly qa?: string;
  say(bytes: Bytes): void;
  // False if it couldn't leave at once and was dropped.
  packet(bytes: Bytes): boolean;
  close(): void;
}
interface Ears {
  // A piece of the reliable channel. Messages may be cut anywhere.
  piece(bytes: Uint8Array): void;
  packet(bytes: Uint8Array): void;
  over(): void;
}
// Calls a server. `began` gets something to hang up with, long before anyone answers.
export const dial = (host: Host, ears: Ears, began: (hangUp: { close(): void }) => void): Promise<Way> =>
  (host.transport === "websocket" ? bySocket : byQuic)(host, ears, began);

// ---- WebTransport
// Browsers are still changing over from one way to write packets to the other.
type Packets = Omit<WebTransportDatagramDuplexStream, "writable"> & { writable?: WritableStream<Uint8Array>; createWritable?(): WritableStream<Uint8Array> };
async function byQuic(host: Host, ears: Ears, began: (hangUp: { close(): void }) => void): Promise<Way> {
  const { url, options } = await address(host);
  const transport = new WebTransport(url, { congestionControl: "low-latency", ...options });
  began(transport);
  transport.closed.then(ears.over, ears.over);
  await transport.ready;
  const { readable, writable } = await transport.createBidirectionalStream(), datagrams = transport.datagrams as unknown as Packets;
  const channel = writable.getWriter(), packets = (datagrams.createWritable?.() ?? datagrams.writable!).getWriter();
  // A slow frame may let a few packets pile up. One that waited longer than
  // this to leave is of no use to anyone.
  datagrams.incomingHighWaterMark = 64;
  datagrams.outgoingMaxAge = 100;
  void listen(datagrams.readable.getReader(), ears.packet);
  void listen(readable.getReader(), ears.piece).then(ears.over);
  return {
    qa: (transport as { qa?: string }).qa,
    say(bytes) { channel.write(bytes).catch(() => { /* The line is gone, and says so itself. */ }); },
    packet(bytes) { packets.write(bytes).catch(() => { /* Another follows in a moment. */ }); return true; },
    close: () => transport.close(),
  };
}
async function listen(from: ReadableStreamDefaultReader<Uint8Array>, take: (bytes: Uint8Array) => void) {
  for (;;) {
    const { value, done } = await from.read().catch(() => ({ value: undefined, done: true }));
    if (done) return;
    take(value!);
  }
}
async function address({ url, local, cert }: Host): Promise<{ url: string; options?: WebTransportOptions }> {
  if (!local) return { url: new URL("/play", url).href, options: trusting(cert) };
  const { port, hash } = await (await fetch(url + "/rooms.json", { cache: "no-store" })).json() as { port: number; hash?: string };
  const { hostname } = new URL(url), name = hostname === "localhost" ? "127.0.0.1" : hostname;
  return { url: `https://${name}:${port}/play`, options: trusting(hash) };
}
// Fingerprints are written so that they fit in a link as they are.
const trusting = (hash?: string): WebTransportOptions | undefined => hash ? { serverCertificateHashes: [{ algorithm: "sha-256",
  value: Uint8Array.from(atob(hash.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0)) }] } : undefined;

// ---- WebSocket
// It has a single channel, so the first byte says which of the two the rest is.
const packetMark = 0, pieceMark = 1;
// The server takes no longer pieces than this.
const longest = 16 * 1024;
// If this much is still waiting to leave, a packet would only join a queue. The
// next one says all that still matters.
const mostWaiting = 1024;
function bySocket({ url }: Host, ears: Ears, began: (hangUp: { close(): void }) => void): Promise<Way> {
  const socket = new WebSocket(new URL("/play", url).href.replace(/^http/, "ws"));
  socket.binaryType = "arraybuffer";
  began(socket);
  const send = (mark: number, bytes: Uint8Array) => {
    if (socket.readyState !== WebSocket.OPEN) return false;
    const whole = new Uint8Array(bytes.length + 1);
    whole[0] = mark;
    whole.set(bytes, 1);
    socket.send(whole);
    return true;
  };
  socket.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
    const bytes = new Uint8Array(data);
    (bytes[0] === packetMark ? ears.packet : ears.piece)(bytes.subarray(1));
  };
  socket.addEventListener("close", ears.over);
  return new Promise((ready, failed) => {
    socket.onerror = () => failed(Error("No answer"));
    socket.onopen = () => ready({
      qa: (socket as { qa?: string }).qa,
      say(bytes) { for (let at = 0; at < bytes.length; at += longest) send(pieceMark, bytes.subarray(at, at + longest)); },
      packet(bytes) { return socket.bufferedAmount <= mostWaiting && send(packetMark, bytes); },
      close: () => socket.close(),
    });
  });
}
