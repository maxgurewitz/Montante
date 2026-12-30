import * as T from "three";
import previews from "./enemy-atlas-previews.json";

type AtlasPath = keyof typeof previews;
export type AtlasUniform = T.IUniform<T.Texture>;
const urls = import.meta.glob<string>(
  ["./creatures/*.webp", "./chimera-*.webp", "./grizzly-*.webp", "./beast-*.webp", "./guard-hair.webp", "./keeper-materials.webp", "./tailor-materials.webp"],
  { eager: true, import: "default", query: "?url" },
);
export const enemyImageLoads: { onUpgrade?: (path:AtlasPath, texture:T.Texture)=>void } = {};
const loader = new T.TextureLoader(new T.LoadingManager());
const atlases = new Map<AtlasPath, AtlasUniform>();

export function enemyAtlas(path: AtlasPath): AtlasUniform {
  const cached = atlases.get(path);
  if (cached) return cached;

  const { width, height, palette, indices } = previews[path];
  const colors = Uint8Array.from(atob(palette), ch => ch.charCodeAt(0));
  const packed = atob(indices);
  const pixels = new Uint8Array(4 * width * height);
  for (let i = 0; i < packed.length; i++) {
    const offset = 4 * packed.charCodeAt(i);
    pixels.set(colors.subarray(offset, offset + 4), 4 * i);
  }
  const preview = new T.DataTexture(pixels, width, height);
  const colorSpace = path === "./guard-hair.webp" ? T.NoColorSpace : T.SRGBColorSpace;
  preview.colorSpace = colorSpace;
  preview.magFilter = T.LinearFilter;
  preview.minFilter = T.LinearMipmapLinearFilter;
  preview.generateMipmaps = true;
  preview.needsUpdate = true;

  // Every instance, wound and severed piece keeps this same sampler binding.
  const uniform: AtlasUniform = { value: preview };
  atlases.set(path, uniform);
  let attempt = 0;
  let retryDelay = 750;
  function request() {
    const url = urls[path];
    const retryUrl = attempt ? url + (url.includes("?") ? "&" : "?") + "retry=" + attempt : url;
    attempt++;
    loader.load(retryUrl, full => {
      full.colorSpace = colorSpace;
      if (path.startsWith("./creatures/") || path.startsWith("./chimera-") || path.startsWith("./grizzly-")) full.anisotropy = 4;
      uniform.value = full;
      preview.dispose();
      enemyImageLoads.onUpgrade?.(path,full);
    }, undefined, () => {
      if (navigator.onLine === false) {
        window.addEventListener("online", request, { once: true });
      } else {
        setTimeout(request, retryDelay);
        retryDelay = Math.min(60_000, retryDelay * 4);
      }
    });
  }
  // Unit tests have no page and never show a creature.
  if (typeof document !== "undefined") request();
  return uniform;
}
