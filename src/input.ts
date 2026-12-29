import { Vector2 } from "three";

/** A short release takes the gift. A stationary hold asks the fairy about it. */
export function bindRewardChoices(container: HTMLElement,
  activate: (button: HTMLButtonElement, action: "inspect" | "equip") => void) {
  const holdMs = 500;
  let press: {button: HTMLButtonElement; id: number; x: number; y: number; started: number; timer: number} | undefined;
  function reset() {
    if (press) window.clearTimeout(press.timer);
    press = undefined;
  }
  function finish(x: number, y: number, action: "inspect" | "equip") {
    if (!press) return;
    const {button} = press;
    reset();
    if (document.elementFromPoint(x, y) === button) activate(button, action);
  }
  container.onpointerdown = e => {
    const button = e.target;
    if (e.button !== 0 || press || !(button instanceof HTMLButtonElement) || button.hidden) return;
    button.setPointerCapture(e.pointerId);
    const timer = window.setTimeout(() => finish(e.clientX, e.clientY, "inspect"), holdMs);
    press = {button, id:e.pointerId, x:e.clientX, y:e.clientY, started:e.timeStamp, timer};
  };
  const movedAway = (e: PointerEvent) => !!press && Math.hypot(e.clientX-press.x, e.clientY-press.y) > 10;
  container.onpointermove = e => {
    if (press?.id === e.pointerId && (movedAway(e) || document.elementFromPoint(e.clientX, e.clientY) !== press.button)) reset();
  };
  container.onpointerup = e => {
    if (press?.id !== e.pointerId) return;
    if (movedAway(e)) reset();
    else finish(e.clientX, e.clientY, e.timeStamp-press.started >= holdMs ? "inspect" : "equip");
  };
  container.onpointercancel = container.onlostpointercapture = e => {
    if (press?.id === e.pointerId) reset();
  };
  container.oncontextmenu = e => e.preventDefault();
  // Pointer activation is handled on release. Keep native keyboard and assistive clicks.
  container.onclick = e => {
    if (e.detail === 0 && !("pointerType" in e && e.pointerType) && e.target instanceof HTMLButtonElement)
      activate(e.target, "equip");
  };
  return reset;
}

// Some browsers say nothing when a finger slides off the glass. Tell it from a
// thumb at rest by how it last moved: it was about to cross the edge, and then
// went silent.
const slipSeconds = .12;
class Slip {
  private readonly path: { x: number; y: number; at: number }[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private readonly gone: () => void) {}
  follow({ clientX: x, clientY: y, timeStamp: at }: PointerEvent) {
    const { path } = this;
    path.push({ x, y, at });
    while (path[0].at < at - 80) path.shift();
    clearTimeout(this.timer);
    if (this.leaving) this.timer = setTimeout(this.gone, slipSeconds * 1000);
  }
  get leaving() {
    const { path } = this, from = path[0], to = path.at(-1);
    if (!from || !to || to.at <= from.at) return false;
    const outward = (place: number, moved: number, size: number) => {
      const speed = moved / (to.at - from.at), next = place + 40 * speed;
      return Math.abs(speed) > .15 && (next <= 0 || next >= size);
    };
    return outward(to.x, to.x - from.x, window.innerWidth) || outward(to.y, to.y - from.y, window.innerHeight);
  }
  end() {
    clearTimeout(this.timer);
    this.path.length = 0;
  }
}

// Each control owns one contact. Capture keeps drags on the pad, but a
// release can still be delivered elsewhere when the browser interrupts it.
function bindPad(pad: HTMLElement, active: () => boolean, actions: {
  press: (event: PointerEvent) => void;
  move?: (event: PointerEvent) => void;
  release?: (event: PointerEvent) => void;
  reset: (released: boolean) => void;
}) {
  let owner: PointerEvent | undefined;
  // A press that came while the pad still had an owner, and a finger that was
  // taken to have left the glass.
  let second: PointerEvent | undefined, slipped: number | undefined;
  const slip = new Slip(() => {
    const id = owner?.pointerId;
    reset(true);
    slipped = id;
  });
  const reset = (released = false) => {
    const id = owner?.pointerId;
    owner = slipped = undefined;
    slip.end();
    actions.reset(released);
    if (id !== undefined && pad.hasPointerCapture(id)) pad.releasePointerCapture(id);
  };
  const begin = (event: PointerEvent) => {
    owner = event;
    slipped = undefined;
    try { pad.setPointerCapture(event.pointerId); }
    catch { /* A quick tap may already be up. Window listeners still handle it. */ }
    if (event.pointerType === "touch") slip.follow(event);
    actions.press(event);
  };
  window.addEventListener("pointerdown", event => {
    second = undefined;
    // Reused IDs and the first finger of a new gesture supersede stale holds.
    if (owner && (owner.pointerId === event.pointerId ||
        (event.isPrimary && event.pointerType === "touch" && owner.pointerType === "touch"))) reset();
  }, true);
  pad.onpointerdown = event => {
    if (!active() || event.pointerType === "mouse") return;
    event.preventDefault();
    if (owner) {
      if (pad.hasPointerCapture(owner.pointerId)) { second = event; return; }
      reset();
    }
    begin(event);
  };
  window.addEventListener("pointermove", event => {
    // It was still there after all.
    if (!owner && slipped === event.pointerId && event.buttons && active()) { begin(event); return; }
    if (owner?.pointerId !== event.pointerId) return;
    if (!event.buttons) { reset(); return; }
    if (event.pointerType === "touch") slip.follow(event);
    actions.move?.(event);
  }, true);
  window.addEventListener("pointerup", event => {
    if (slipped === event.pointerId) slipped = undefined;
    if (owner?.pointerId !== event.pointerId) return;
    try { actions.release?.(event); }
    finally { reset(true); }
  }, true);
  const cancel = (event: PointerEvent) => {
    if (slipped === event.pointerId) slipped = undefined;
    // The system takes over a finger that crosses the edge. To the player that
    // is letting go, not calling the attack off.
    if (owner?.pointerId === event.pointerId) reset(slip.leaving);
  };
  window.addEventListener("pointercancel", cancel, true);
  window.addEventListener("lostpointercapture", cancel, true);

  // If the entire pointer end sequence goes missing, the touch list still
  // identifies which pads have fingers down. Touch targets stay at the start
  // element even when dragged across the screen. Touch and pointer IDs differ.
  const reconcile = (event: TouchEvent) => {
    if (owner?.pointerType !== "touch") return;
    const here = Array.from(event.touches).filter(touch => pad.contains(touch.target as Node));
    if (event.type === "touchstart" && second) {
      // Every finger on this pad has only just come down, so its owner is long gone.
      const fresh = second, changed = Array.from(event.changedTouches, touch => touch.identifier);
      second = undefined;
      if (here.length && here.every(touch => changed.includes(touch.identifier))) { reset(); begin(fresh); }
      return;
    }
    if (here.length) return;
    if (event.type === "touchend") {
      // Give a normal pointerup its final flick sample before falling back.
      const ending = owner;
      requestAnimationFrame(() => { if (owner === ending) reset(true); });
    } else reset(slip.leaving);
  };
  for (const name of ["touchstart", "touchmove", "touchend", "touchcancel"] as const)
    window.addEventListener(name, reconcile, {capture:true, passive:true});
  return reset;
}

export class Controls {
  readonly move = new Vector2();
  readonly blade = new Vector2();
  private leapHeld = false;
  get jumpHeld() { return this.leapHeld || this.keys.has("Space"); }
  readonly keys = new Set<string>();
  private readonly resetPads: Array<() => void> = [];

  constructor(
    active: () => boolean,
    pause: () => void,
    start: () => void,
    strike: (x: number, z: number) => boolean,
    refineAim: (x: number, z: number) => void,
    leap: () => void,
    traceAttack: (x:number,y:number,time:number)=>void,
    beginAttackHold: () => void,
    endAttackHold: (released: boolean) => void,
  ) {
    const stick = (id: string, value: Vector2, sword: boolean) => {
      const pad = document.getElementById(id)!;
      const knob = pad.querySelector("i")!;
      let engaged = false;
      let ownsWindup = false;
      let crossed = false;
      const reset = (released: boolean) => {
        if(sword)endAttackHold(released);
        ownsWindup = false;
        crossed = false;
        engaged = false;
        value.set(0, 0);
        knob.style.transform = "";
      };
      const drag = (event: PointerEvent) => {
        const rect = pad.getBoundingClientRect();
        const travel = pad.offsetWidth * .37;
        const r = rect.width * .37;
        value
          .set(
            (event.clientX - rect.left - rect.width / 2) / r,
            (event.clientY - rect.top - rect.height / 2) / r,
          )
          .clampLength(0, 1);
        // Pointer coordinates use the displayed rect, but the knob moves in
        // local CSS pixels even when the page has been counter-scaled.
        knob.style.transform =
          "translate(" + value.x * travel + "px," + value.y * travel + "px)";
        if (sword)traceAttack(value.x,value.y,event.timeStamp);
        if (sword && value.length() > 0.38 && !engaged) {
          crossed = true;
          ownsWindup = strike(value.x, value.y);
          engaged = true;
        } else if (sword && ownsWindup && engaged && value.length() > 0.38) {
          refineAim(value.x, value.y);
        }
        if (engaged && value.length() < 0.25) {
          engaged = false;
          ownsWindup = false;
        }
      };
      this.resetPads.push(bindPad(pad, active, {
        press(event) {
          if (sword) beginAttackHold();
          drag(event);
        },
        move(event) {
          if (sword) {
            for (const sample of event.getCoalescedEvents?.() ?? []) drag(sample);
          }
          drag(event);
        },
        release(event) {
          // A fast flick can reach the rim on the release sample alone.
          if (sword && (!crossed || engaged)) drag(event);
        },
        reset,
      }));
    };
    stick("move", this.move, false);
    stick("blade", this.blade, true);
    const button = document.getElementById("leap")!;
    this.resetPads.push(bindPad(button, active, {
      press: () => { this.leapHeld = true; leap(); },
      reset: () => { this.leapHeld = false; },
    }));
    window.addEventListener("pagehide", () => this.reset());
    button.onclick = (event) => {
      if (event.detail === 0 && active()) leap();
    };
    const aim = new Map<string, [number, number]>([
      ["ArrowLeft", [-1, 0]],
      ["ArrowRight", [1, 0]],
      ["ArrowUp", [0, -1]],
      ["ArrowDown", [0, 1]],
    ]);
    window.addEventListener("keydown", (event) => {
      if (event.code === "Escape") {
        if (!event.repeat) pause();
        return;
      }
      if (!active()) {
        if (
          event.code === "Enter" &&
          !event.repeat &&
          !document.activeElement?.matches("button, select, option")
        )
          start();
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        if (!event.repeat) { this.keys.add("Space"); leap(); }
        return;
      }
      if (
        !["KeyW", "KeyA", "KeyS", "KeyD", ...aim.keys()].includes(
          event.code,
        )
      )
        return;
      event.preventDefault();
      this.keys.add(event.code);
      if (event.repeat) return;
      const dir = aim.get(event.code);
      if (dir) strike(...dir);
    });
    window.addEventListener("keyup", (event) => this.keys.delete(event.code));
  }
  movement(out:Vector2){
    out.copy(this.move);
    out.x+=Number(this.keys.has("KeyD"))-Number(this.keys.has("KeyA"));
    out.y+=Number(this.keys.has("KeyS"))-Number(this.keys.has("KeyW"));
    return out.clampLength(0,1);
  }
  reset() {
    this.keys.clear();
    for (const reset of this.resetPads) reset();
  }
}
