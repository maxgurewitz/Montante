// A room for tests: it puts two players' inputs in order, as the real one does
// (server/src/room.rs, which has tests of its own). Lines here are slow or
// lossy, but nobody hangs up unless a test says so.
export function openRoom(wire) {
  const twelve = 12, late = 15;
  return class Room {
    tick = 0;
    decided = [];
    seats = [0, 1].map(() => ({ epoch: 0, playing: false, started: 0, newest: 0, confirmed: 0, trip: 30, early: new Map(), counted: new Set(), late: [], word: [], reports: new Map() }));
    // What only the room can say.
    say(seat, act) { this.seats[seat].word.push(act); }
    // Tells a browser to start, and returns the number that marks its packets.
    start(seat, confirmed = this.tick) {
      const s = this.seats[seat];
      Object.assign(s, { epoch: s.epoch + 1, playing: false, started: this.tick, newest: this.tick, confirmed, trip: 30, late: [] });
      s.early.clear();
      return s.epoch;
    }
    hear(seat, bytes) {
      const { epoch, confirmed, heard, inputs } = wire.readUp(bytes), s = this.seats[seat], { tick } = this;
      if (epoch !== s.epoch || heard > tick) return;
      if (!s.playing) { s.playing = true; s.word.push({ k: "back" }); }
      s.confirmed = Math.max(s.confirmed, confirmed);
      s.trip = (s.trip * 7 + tick - heard) / 8;
      for (const { tick: at, input } of inputs) {
        s.newest = Math.max(s.newest, at);
        if (at >= tick) { if (!s.early.has(at)) s.early.set(at, input); continue; }
        if (s.counted.has(at)) continue;
        s.counted.add(at);
        s.late.push(...input.acts.filter(act => act.k === "take" || tick - at < late));
      }
    }
    step() {
      const { tick } = this;
      this.decided.push(this.seats.map(s => {
        const input = s.early.get(tick), more = [...s.word, ...s.late];
        s.early.delete(tick);
        if (input) s.counted.add(tick);
        s.word = []; s.late = [];
        return { ...(input ? { how: "input", input } : { how: s.playing ? "again" : "stopped" }), ...(more.length && { more }) };
      }));
      this.tick++;
    }
    // What this seat gets to hear after each tick.
    packet(seat) {
      const s = this.seats[seat], ticks = [], newest = this.tick - 1;
      for (let at = s.confirmed; at <= newest; at++) {
        if (at < newest - 1 && (this.tick - at <= s.trip + 2 || ticks.length >= twelve - 2)) continue;
        ticks.push({ tick: at, seats: this.decided[at].map((d, whose) => whose === seat && d.how === "input" && at >= s.started ? { how: "sent", ...(d.more && { more: d.more }) } : d) });
      }
      return wire.writeDown({ newest, early: s.newest - newest, ticks });
    }
    // The ticks after which the two browsers disagree.
    report(seat, tick, hash) { this.seats[seat].reports.set(tick, hash); }
    get strays() { return [...this.seats[0].reports].filter(([tick, hash]) => (this.seats[1].reports.get(tick) ?? hash) !== hash).map(([tick]) => tick); }
  };
}
