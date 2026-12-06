import { Vector2 } from "three";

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
  ) {
    const stick = (id: string, value: Vector2, sword: boolean) => {
      const pad = document.getElementById(id)!;
      const knob = pad.querySelector("i")!;
      let pointer: number | null = null;
      let engaged = false;
      let ownsWindup = false;
      let crossed = false;
      const reset = () => {
        if(sword)traceAttack(0,0,0);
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
        const r = rect.width * 0.37;
        value
          .set(
            (event.clientX - rect.left - rect.width / 2) / r,
            (event.clientY - rect.top - rect.height / 2) / r,
          )
          .clampLength(0, 1);
        knob.style.transform =
          "translate(" + value.x * r + "px," + value.y * r + "px)";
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
