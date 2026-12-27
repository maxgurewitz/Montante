import { type Motion } from "./wire";

// The other player's motion arrives in uneven gusts. Play it back a tenth of
// a second late and steer the playback speed so it neither runs dry nor lags.
export class PartnerFeed {
  private readonly heard: Motion[] = [];
  private played = 0;
  readonly delay = 100;
  get latest(): Motion | undefined { return this.heard[this.heard.length - 1]; }
  clear() { this.heard.length = 0; }
  push(m: Motion) {
    const last = this.latest;
    // Their clock restarts when they reload the page.
    if (last && m[0] < last[0] - 1000) this.clear();
    else if (last && m[0] <= last[0]) return;
    if (!this.heard.length) this.played = m[0] - this.delay;
    this.heard.push(m);
    if (this.heard.length > 40) this.heard.shift();
  }
  // Returns the two reports around the playback point and the blend between them.
  play(dt: number): { from: Motion; to: Motion; t: number; stalled: boolean } | undefined {
    const last = this.latest;
    if (!last) return;
    const behind = last[0] - this.delay - this.played;
    if (Math.abs(behind) > 600) this.played = last[0] - this.delay;
    else this.played += dt * 1000 * (1 + Math.max(-.2, Math.min(.35, behind / 400)));
    while (this.heard.length > 2 && this.heard[1][0] <= this.played) this.heard.shift();
    const from = this.heard[0], to = this.heard[1] ?? from;
    const span = to[0] - from[0], t = span > 0 ? Math.max(0, Math.min(1, (this.played - from[0]) / span)) : 1;
    return { from, to, t, stalled: this.played > last[0] + 150 };
  }
}
