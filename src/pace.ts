// Lets the page breathe while the game loads. The graphics card builds the
// shaders and draws in its own time. Instead of holding the page still until it
// is done, leave a fence behind the work and look in on it now and then:
//
//   for await (const few of pace.share(meshes, progress)) draw(few)
//
// Nothing here may ask the card a question that it can only answer once it is
// idle, such as reading a pixel. That would stop the page again.
const wait = (ms = 0) => new Promise<void>(done => setTimeout(done, ms));

export class Pace {
  private since = performance.now();
  // Once somebody plays, each piece of work first waits for its turn here, and
  // all of them stay small.
  turn?: () => Promise<void>;
  constructor(private readonly gl: WebGL2RenderingContext) {}

  // Between two pieces of work. The page gets a turn if it has waited a while.
  async breathe() {
    if (this.turn) await this.turn();
    else if (performance.now() - this.since > 16) await this.rest();
  }
  private async rest(ms = 0) {
    await wait(ms);
    this.since = performance.now();
  }
  // Until the card has done everything it was given so far.
  async drawn() {
    const { gl } = this, fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    do await this.rest(4);
    while (fence && !gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED);
    gl.deleteSync(fence);
  }
  // A list in parts, each drawn before the next one comes. The parts grow on a
  // fast card and shrink on a slow one, so that the bar keeps moving.
  async *share<T>(list: readonly T[], progress?: (done: number) => void) {
    let few = 4;
    for (let i = 0; i < list.length;) {
      if (this.turn) {
        few = 1;
        await this.turn();
      }
      const start = performance.now(), part = list.slice(i, i + few);
      yield part;
      await this.drawn();
      i += part.length;
      progress?.(i / list.length);
      const took = performance.now() - start;
      few = took > 250 ? Math.max(1, few >> 1) : took < 80 ? Math.min(64, few * 2) : few;
    }
  }
}
