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

export class Controls {
  readonly move = new Vector2();
  readonly blade = new Vector2();
  private leapPointer: number | null = null;
  get jumpHeld() { return this.leapPointer !== null || this.keys.has("Space"); }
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
    releaseAttackCircle: () => void,
  ) {
    const stick = (id: string, value: Vector2, sword: boolean) => {
      const pad = document.getElementById(id)!;
      const knob = pad.querySelector("i")!;
      let pointer: number | null = null;
      let engaged = false;
      let ownsWindup = false;
      let crossed = false;
      const reset = () => {
        if(sword)releaseAttackCircle();
        pointer = null;
        ownsWindup = false;
        crossed = false;
        engaged = false;
        value.set(0, 0);
        knob.style.transform = "";
      };
      this.resetPads.push(reset);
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
      pad.onpointerdown = (event) => {
        if (!active() || pointer !== null || event.pointerType === "mouse") return;
        event.preventDefault();
        pointer = event.pointerId;
        pad.setPointerCapture(pointer);
        drag(event);
      };
      pad.onpointermove = (event) => {
        if (event.pointerId !== pointer) return;
        if (sword) {
          for (const sample of event.getCoalescedEvents?.() ?? []) drag(sample);
        }
        drag(event);
      };
      pad.onpointerup = (event) => {
        if (event.pointerId !== pointer) return;
        // A fast flick can reach the rim on the release sample alone.
        if (sword && (!crossed || engaged)) drag(event);
        reset();
      };
      pad.onpointercancel = (event) => {
        if (event.pointerId === pointer) reset();
      };
      pad.onlostpointercapture = (event) => {
        if (event.target === pad && event.pointerId === pointer) reset();
      };
    };
    stick("move", this.move, false);
    stick("blade", this.blade, true);
    const button = document.getElementById("leap")!;
    button.onpointerdown = (event) => {
      if (active() && event.pointerType !== "mouse" && this.leapPointer === null) {
        event.preventDefault();
        this.leapPointer = event.pointerId;
        button.setPointerCapture(event.pointerId);
        leap();
      }
    };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = event => {
      if (event.pointerId === this.leapPointer) this.leapPointer = null;
    };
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
    this.leapPointer = null;
    for (const reset of this.resetPads) reset();
  }
}
