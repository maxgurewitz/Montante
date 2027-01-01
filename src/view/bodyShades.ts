import { url } from "virtual:body-shade";
import { bodyShade, castOnBodies, type ShadeBake, unpackShade, wearShade } from "../bodyShade";
import { dayNight } from "../dayNight";
import type { Figure } from "../figures";
import { gather } from "../modelPack";
import type { Show } from "./show";
import type { Stage } from "./stage";

async function download(): Promise<ShadeBake> {
  try {
    return unpackShade(await gather([url], () => {}));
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
  async load({ shadows, renderer }: Stage) {
    castOnBodies({ ...shadows.refine(renderer), sun: dayNight.uniform.value.direction });
    this.shade = await this.coming;
  }
  readonly wear = (fig: Figure) => { if (this.shade) wearShade(fig, this.shade); };
  // Whoever is there by now.
  update({ views, field }: Show) {
    bodyShade.value.diffusion = dayNight.uniform.value.diffusion;
    for (const { figure } of views) this.wear(figure);
    for (const { fig } of field.figures) this.wear(fig);
  }
}
