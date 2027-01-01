// How many pictures a second there are, in the fight, in the raised view and in
// between. The usual one counts, and next to it the slow ones, as one in twenty
// is at least that slow.
const places = ["Fight", "Raised", "Between"] as const, kept = 240;

export class Speed {
  private readonly spans = places.map(() => [] as number[]);
  private last = 0;
  private place = -1;
  private told_ = 0;
  // True a few times a second, when the words should be written again.
  due = false;
  // The milliseconds since the last picture, or none if that was elsewhere.
  frame(lifted: number, now = performance.now()) {
    const place = lifted === 0 ? 0 : lifted === 1 ? 1 : 2, ms = now - this.last, same = place === this.place;
    this.last = now;
    this.place = place;
    this.due = now - this.told_ > 400;
    if (this.due) this.told_ = now;
    // A page that was hidden or paused has not been slow.
    if (!same || ms <= 0 || ms > 500) return 0;
    const list = this.spans[place];
    list.push(ms);
    if (list.length > kept) list.shift();
    return ms;
  }
  get told() {
    return places.map((name, i) => {
      const list = [...this.spans[i]].sort((a, b) => a - b);
      if (list.length < 20) return `${name} –`;
      const at = (share: number) => Math.round(1000 / list[Math.floor(share * (list.length - 1))]);
      return `${name} ${at(.5)} (slow ones ${at(.95)})`;
    }).join(" · ");
  }
}
