import { url } from "virtual:body-shade";
import { bodyShade, castOnBodies, type ShadeBake, unpackGround, unpackShade, wearCast, wearGround, wearShade } from "../bodyShade";
import { dayNight } from "../dayNight";
import { finer, trying } from "../finer";
import { Figure } from "../figures";
import { gather } from "../modelPack";
import type { FieldView } from "./fieldView";
import type { Show } from "./show";
import type { Stage } from "./stage";

async function download(): Promise<ShadeBake> {
  try {
    const [bytes] = await gather([[url]], "gzip", () => {});
    return unpackShade(bytes);
  } catch (error) {
    // Whoever stands in the way of the sun still darkens them without it.
    console.warn(error);
    return {};
  }
}
// Everybody's shade on themselves, and the shadows of the others on them (see
// src/bodyShade.ts). A surface needs other shaders for it, and another one for
// each wound, so `load` comes before those are prepared.
export class BodyShades {
  private readonly coming = download();
  private shade?: ShadeBake;
  private asked?: Promise<void>;
  private ground?: Record<string, Uint8Array>;
  async load({ shadows, renderer }: Stage) {
    castOnBodies({ ...shadows.refine(renderer), sun: dayNight.uniform.value.direction });
    this.shade = await this.coming;
  }
  readonly wear = (body: Figure | NonNullable<FieldView["boss"]>) => {
    if (body instanceof Figure) { if (this.shade) wearShade(body, this.shade); } else wearCast(body);
  };
  // Whoever is there by now.
  update({ views, field }: Show) {
    bodyShade.value.diffusion = dayNight.uniform.value.diffusion;
    for (const { figure } of views) this.wear(figure);
    for (const { fig } of field.figures) this.wear(fig);
    if (field.boss) this.wear(field.boss);
    if (trying && finer.bounce) {
      this.asked ??= import("virtual:body-ground").then(({ url }) => gather([[url]], "gzip", () => {})).then(([bytes]) => { this.ground = unpackGround(bytes); }, console.warn);
      if (this.ground) for (const fig of [...views.map(({ figure }) => figure), ...field.figures.map(({ fig }) => fig)]) wearGround(fig, this.ground);
    }
  }
}
