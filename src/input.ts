import { Vector2 } from "three";

export class Controls {
  readonly move = new Vector2();
  readonly blade = new Vector2();
  readonly keys = new Set<string>();
  private readonly resetPads: Array<() => void> = [];

  constructor(
    active: () => boolean,
    pause: () => void,
    start: () => void,
    strike: (x: number, z: number) => void,
    refineAim: (x: number, z: number) => void,
    cancel: () => void,
  ) {
    const stick = (id: string, value: Vector2, sword: boolean) => {
      const pad = document.getElementById(id)!;
      const knob = pad.querySelector("i")!;
      let pointer: number | null = null;
      let engaged = false;
      const reset = () => {
        pointer = null;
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
        if (sword && value.length() > 0.38 && !engaged) {
          strike(value.x, value.y);
          engaged = true;
        } else if (sword && engaged && value.length() > 0.38) {
          refineAim(value.x, value.y);
        }
        if (engaged && value.length() < 0.25) {
          engaged = false;
          cancel();
        }
      };
      pad.onpointerdown = (event) => {
        if (!active() || pointer !== null) return;
        event.preventDefault();
        pointer = event.pointerId;
        pad.setPointerCapture(pointer);
        drag(event);
      };
      pad.onpointermove = (event) => {
        if (event.pointerId === pointer) drag(event);
      };
      pad.onlostpointercapture =
        pad.onpointercancel =
        pad.onpointerup =
          (event) => {
            if (event.pointerId === pointer) reset();
          };
    };
    stick("move", this.move, false);
    stick("blade", this.blade, true);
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
          document.activeElement?.tagName !== "BUTTON"
        )
          start();
        return;
      }
      if (event.code === "ShiftLeft" || event.code === "ShiftRight") {
        if (!event.repeat) cancel();
        return;
      }
      if (
        !["KeyW", "KeyA", "KeyS", "KeyD", "Space", ...aim.keys()].includes(
          event.code,
        )
      )
        return;
      event.preventDefault();
      this.keys.add(event.code);
      if (event.repeat) return;
      const dir = aim.get(event.code);
      if (dir) strike(...dir);
      if (event.code === "Space") strike(0, 0);
    });
    window.addEventListener("keyup", (event) => this.keys.delete(event.code));
  }
  reset() {
    this.keys.clear();
    for (const reset of this.resetPads) reset();
  }
}
