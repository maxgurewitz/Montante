// The room runs the same main.ts as the browser. Import this first: it stands
// in for the page around the game. Nothing here is ever seen or heard.
const ignore = () => {};

// Answers any property or call with itself, so drawing code can run to no effect.
export const idle: any = new Proxy(function () {}, {
  get: (_, key) => key === Symbol.toPrimitive ? () => 0 : key === "then" ? undefined : key === Symbol.iterator ? [][Symbol.iterator] : idle,
  set: () => true,
  apply: () => idle,
  construct: () => idle,
});

class Style { setProperty() {} removeProperty() {} getPropertyValue() { return ""; } }
class Element extends EventTarget {
  dataset: Record<string, string> = {};
  style = new Style();
  classList = { add: ignore, remove: ignore, toggle: ignore, contains: () => false };
  hidden = false; checked = false; disabled = false; open = false;
  textContent = ""; value = "0"; valueAsNumber = 0; width = 1; height = 1;
  clientWidth = 1280; clientHeight = 720;
  children: Element[] = [];
  constructor(readonly tagName = "DIV") { super(); }
  get firstElementChild() { return this.children[0] ??= new Element(); }
  get parentElement() { return page; }
  append(...nodes: Element[]) { this.children.push(...nodes); }
  appendChild(node: Element) { this.children.push(node); return node; }
  replaceChildren() { this.children.length = 0; }
  prepend() {} remove() {} focus() {} blur() {} click() {} showModal() {} close() {}
  setAttribute() {} removeAttribute() {} toggleAttribute() {} getAttribute() { return null; } hasAttribute() { return false; }
  matches() { return false; } closest() { return null; } contains() { return false; }
  animate() { return idle; } getAnimations() { return []; }
  querySelector() { return new Element(); } querySelectorAll() { return []; }
  getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, width: 1280, height: 720, right: 1280, bottom: 720 }; }
  setPointerCapture() {} releasePointerCapture() {}
  getContext(kind: string) {
    if (kind !== "2d") return null;
    const blank = (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(4 * w * h) });
    return new Proxy({}, {
      get: (_, key) => key === "getImageData" ? blank : key === "createImageData" ? (w: number, h: number) => blank(0, 0, w, h)
        : key === "measureText" ? () => ({ width: 10 }) : idle,
      set: () => true,
    });
  }
}
const page = new Element("BODY");
const elements = new Map<string, Element>();
const target = new EventTarget();
const document = Object.assign(new EventTarget(), {
  body: page, documentElement: new Element("HTML"), head: new Element("HEAD"), hidden: false, activeElement: null, visibilityState: "visible",
  getElementById(id: string) { let e = elements.get(id); if (!e) elements.set(id, e = new Element()); return e; },
  createElement: (tag: string) => new Element(tag.toUpperCase()),
  createElementNS: (_: string, tag: string) => new Element(tag.toUpperCase()),
  querySelector: () => new Element(), querySelectorAll: () => [], elementFromPoint: () => null, getAnimations: () => [],
});
const storage = { getItem: () => null, setItem: ignore, removeItem: ignore };
Object.assign(globalThis, {
  idle,
  window: globalThis, document, localStorage: storage, sessionStorage: storage, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  location: { search: "?fixture=co-op", href: "http://room.invalid/", pathname: "/", hash: "" },
  matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  requestAnimationFrame: (act: (t: number) => void) => setTimeout(() => act(performance.now()), 0),
  cancelAnimationFrame: clearTimeout,
  addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target),
  ResizeObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} },
  HTMLElement: Element, HTMLInputElement: Element, HTMLButtonElement: Element, HTMLCanvasElement: Element,
  Image: class extends Element { set src(_: string) {} },
  getComputedStyle: () => new Style(), Path2D: class {}, OffscreenCanvas: Element,
});
// Pictures, sound and light maps never load here.
globalThis.fetch = Object.assign(() => new Promise<Response>(ignore), { preconnect: ignore }) as unknown as typeof fetch;
