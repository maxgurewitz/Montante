import * as T from "three";
import { hasControls, howTo, type Scheme, shown } from "../encyclopedia/entries";
import { rustle } from "./foley";
import { Press, Sheet } from "./paper";
import { type Box, carveBlocks, type Forme, setType } from "./type";

// One real book, lit by a candle: the menus over the fight, the settings and
// the encyclopedia are its pages. The browser still lays them out and hears
// every click and key; its own words only turn invisible. The book stands so
// that the printed words lie right beneath them.
const unit = 100, far = 15, turnTime = .8, riseTime = 620, fadeTime = 180;
// As they lie in the book. The menu over the fight has no name of its own.
const order = ["", "replace-run", "scenario-dialog", "settings"];
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const ease = (t: number) => t * t * (3 - 2 * t), clamp = (t: number) => Math.min(1, Math.max(0, t));

// How high the paper lies, by how far it is from the fold.
const swell = (from: number, wide: number, deep: number) => -deep * Math.exp(-from / (.55 * deep + .09)) + .05 * Math.sin(Math.PI * clamp(from / wide)) - .05;

function tooled() {
  // Leather: small cells with furrows in between.
  const n = 256, cells = 26, data = new Uint8Array(n * n * 4), spots = Array.from({ length: cells * cells }, (_, i) => {
    const r = (k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
    return [r(1), r(2), r(3)];
  });
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n * cells, v = y / n * cells;
    let one = 9, two = 9, tone = 0;
    for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
      const cx = Math.floor(u) + i, cy = Math.floor(v) + j, s = spots[(cy + cells) % cells * cells + (cx + cells) % cells];
      const d = Math.hypot(cx + s[0] - u, cy + s[1] - v);
      if (d < one) { two = one; one = d; tone = s[2]; } else if (d < two) two = d;
    }
    const h = 255 * clamp((two - one) * 2.2) * (.75 + .25 * tone);
    data.set([h, h, h, 255], (y * n + x) * 4);
  }
  const texture = new T.DataTexture(data, n, n);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function leaves() {
  // The edges of some hundred leaves, no two alike.
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!;
  canvas.width = 64;
  canvas.height = 256;
  for (let y = 0; y < 256; y += 2) {
    const light = 46 + 34 * Math.abs(Math.sin(y * 12.9898) * 43758.5453 % 1);
    ctx.fillStyle = `hsl(38 ${34 + y % 7}% ${light}%)`;
    ctx.fillRect(0, y, 64, 2);
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

function candlelitRoom(renderer: T.WebGLRenderer) {
  // What the brass and the gilding have to shine with.
  const room = new T.Scene(), add = (color: number, strength: number, x: number, y: number, z: number, size: number) => {
    const light = new T.Mesh(new T.SphereGeometry(size, 12, 8), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(strength) }));
    light.position.set(x, y, z);
    room.add(light);
  };
  room.background = new T.Color(.05, .034, .025);
  add(0xffb765, 26, -6, 6, 5, 1.1);
  add(0x8a5a38, 3, 7, 3, 4, 2.5);
  add(0x52617e, 2, 2, -7, 5, 3);
  const maker = new T.PMREMGenerator(renderer), made = maker.fromScene(room, .03).texture;
  maker.dispose();
  return made;
}

const across = 56, down = 6;
// A leaf that hangs at the fold. Its two faces share their points.
class Leaf {
  readonly points = new T.BufferAttribute(new Float32Array((across + 1) * (down + 1) * 3), 3);
  readonly front = new T.BufferGeometry();
  readonly back = new T.BufferGeometry();
  private readonly uvs = [this.front, this.back].map(face => {
    const uv = new T.BufferAttribute(new Float32Array((across + 1) * (down + 1) * 2), 2);
    face.setAttribute("position", this.points).setAttribute("uv", uv);
    return uv;
  });
  private wide = 1;
  private tall = 1;
  private deep = .3;
  constructor() {
    const index: number[] = [];
    for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
      const a = j * (across + 1) + i, b = a + across + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const normals = new T.BufferAttribute(new Float32Array(this.points.count * 3), 3);
    for (const face of [this.front, this.back]) face.setIndex(index).setAttribute("normal", normals);
  }
  size(wide: number, tall: number, deep: number, fold: number) {
    Object.assign(this, { wide, tall, deep });
    for (let j = 0, n = 0; j <= down; j++) for (let i = 0; i <= across; i++, n++) {
      const s = this.along(i);
      this.uvs[0].setXY(n, fold + s * (1 - fold), 1 - j / down);
      this.uvs[1].setXY(n, fold - s * fold, 1 - j / down);
    }
    for (const uv of this.uvs) uv.needsUpdate = true;
  }
  // More points near the fold, where it bends most.
  private along(i: number) { return (i / across) ** 1.5; }
  // From 0, where it lies on the right, to 1, where it lies on the left.
  lay(turned: number) {
    const { points, wide, tall, deep } = this, lift = Math.sin(Math.PI * turned);
    // Until it has settled it stays clear of the page below, whose words would show through.
    const above = turned > 0 && turned < 1 ? .025 : 0;
    for (let j = 0, n = 0; j <= down; j++) {
      let x = 0, z = 0, last = 0;
      for (let i = 0; i <= across; i++, n++) {
        const s = this.along(i), step = (s - last) * wide;
        last = s;
        // The hand leads the outer edge, and its lower corner first.
        const angle = Math.PI * ease(clamp(turned + lift * (.5 * (s - .6) + .07 * (j / down - .5))));
        x += Math.cos(angle) * step;
        z += Math.sin(angle) * step;
        const flat = Math.abs(Math.cos(Math.PI * turned)) ** 2;
        points.setXYZ(n, x, tall * (.5 - j / down), z + flat * swell(s * wide, wide, deep) + above);
      }
    }
    points.needsUpdate = true;
    this.front.computeVertexNormals();
    this.front.computeBoundingSphere();
  }
  dispose() { this.front.dispose(); this.back.dispose(); }
}

// The leaves under a page. Lower ones stick out further.
class Stack {
  readonly geometry = new T.BufferGeometry();
  private readonly outline = 24 + 8 + 24;
  private readonly points = new T.BufferAttribute(new Float32Array((this.outline + 1) * 2 * 3), 3);
  constructor() {
    const index: number[] = [], uv = new Float32Array((this.outline + 1) * 4);
    for (let i = 0; i <= this.outline; i++) {
      uv.set([i / 8, 1, i / 8, 0], i * 4);
      if (i < this.outline) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3);
    }
    this.geometry.setIndex(index).setAttribute("position", this.points).setAttribute("uv", new T.BufferAttribute(uv, 2));
  }
  lay(side: 1 | -1, wide: number, tall: number, deep: number, thick: number) {
    for (let i = 0; i <= this.outline; i++) {
      const top = i < 24, edge = i >= 24 && i <= 32, s = top ? i / 24 : edge ? 1 : (this.outline - i) / 24;
      const y = top ? .5 : edge ? .5 - (i - 24) / 8 : -.5, out = thick;
      const x = s * wide, z = swell(x, wide, deep) - .004;
      const dx = out * s ** 6, dy = top || i === 24 ? out * .8 : i >= 32 ? -out * .8 : 0;
      this.points.setXYZ(2 * i, side * x, y * tall, z);
      this.points.setXYZ(2 * i + 1, side * (x + dx), y * tall + dy, -deep - .06);
    }
    this.points.needsUpdate = true;
    this.geometry.computeVertexNormals();
    this.geometry.computeBoundingSphere();
  }
}

// Silk in two colours, wound around the ends of the sewing.
function wound() {
  const data = new Uint8Array([84, 16, 13, 255, 104, 20, 16, 255, 158, 124, 78, 255, 178, 146, 98, 255]), texture = new T.DataTexture(data, 4, 1);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = T.RepeatWrapping;
  texture.repeat.set(24, 1);
  texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
// A round back in leather, `long` from end to end, that closes at both of them.
function round(wide: number, high: number, long: number) {
  const made = new T.PlaneGeometry(1, 1, 20, 40), at = made.getAttribute("position"), uv = made.getAttribute("uv");
  for (let i = 0; i < at.count; i++) {
    // Most of the points are at the ends, where it bends.
    const t = at.getY(i) * 2, a = at.getX(i) * Math.PI, y = Math.sign(t) * (1 - (1 - Math.abs(t)) ** 3) * long / 2, end = Math.min(1, (long / 2 - Math.abs(y)) / .07), full = Math.sqrt(1 - (1 - end) ** 2);
    at.setXYZ(i, Math.sin(a) * wide / 2 * (.8 + .2 * full), y, Math.cos(a) * high * full);
    // The grain is as coarse as on the boards.
    uv.setXY(i, a / Math.PI * wide * 1.15, y);
  }
  made.computeVertexNormals();
  return made;
}

const slab = (w: number, h: number, r: number) => {
  const s = new T.Shape(), x = w / 2, y = h / 2;
  return s.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r).lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y)
    .lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y);
};

export class Folio {
  private readonly canvas = document.createElement("canvas");
  private readonly galley = document.createElement("canvas");
  private readonly renderer: T.WebGLRenderer;
  private readonly press: Press;
  private readonly scene = new T.Scene();
  private readonly camera = new T.PerspectiveCamera(30, 1, 1, 60);
  private readonly book = new T.Group();
  private readonly candle = new T.SpotLight(0xfff0dd, 1, 0, 1.05, .9, .4);
  private sheets = [new Sheet(), new Sheet()];
  private readonly left = new Leaf();
  private readonly right = new Leaf();
  private readonly leaf = new Leaf();
  private readonly pages: { left: T.Mesh; right: T.Mesh; front: T.Mesh; back: T.Mesh };
  private readonly stacks = [new Stack(), new Stack()] as const;
  private readonly plainBack = new T.MeshStandardMaterial({ color: 0xcdb98f, roughness: .93, side: T.BackSide });
  private readonly leather: T.MeshStandardMaterial;
  private readonly brass = new T.MeshStandardMaterial({ color: 0xb98a3f, metalness: 1, roughness: .46 });
  private readonly gilt = new T.MeshStandardMaterial({ color: 0xe0ac4f, metalness: 1, roughness: .38 });
  private readonly silk = new T.MeshStandardMaterial({ color: 0x7c1512, roughness: .55, side: T.DoubleSide });
  private readonly sewing = new T.MeshStandardMaterial({ map: wound(), roughness: .6 });
  private readonly gloom = new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { half_: { value: new T.Vector2() } },
    vertexShader: "varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "varying vec2 p; uniform vec2 half_; void main(){ float d=length(max(abs(p-vec2(.12,-.2))-half_,0.)); gl_FragColor=vec4(0.,0.,0.,.72*pow(max(0.,1.-d/1.3),2.2)); }",
  });
  private readonly binding = new T.Group();
  private forme?: Forme;
  private blocks?: Awaited<ReturnType<typeof carveBlocks>>;
  private bound = "";
  private measured = "";
  private said = "";
  private place = 0;
  private turning?: { from: number; to: number; since: number };
  private risen = 0;
  // Since when the recording can be seen. A page that moves has none.
  private filmed = 0;
  private frame = 0;
  private drawn = 0;
  private due = false;
  private broken = false;
  private readonly watch = new MutationObserver(() => this.stir());
  private readonly known = new Set<HTMLElement>();
  private readonly sizes = new ResizeObserver(() => {
    const { page, forme } = this, now = page?.getBoundingClientRect();
    if (now && forme && Math.abs(now.width - forme.w) < 1 && Math.abs(Math.max(now.height, page!.scrollHeight) - forme.h) < 1) return;
    this.said = "";
    this.stir();
  });
  // The page that lies open.
  private page?: HTMLElement;
  private pulled = 0;
  private landed = 0;
  private readonly dials: T.Mesh[] = [];
  private heat = 0;
  private hot?: HTMLElement;
  private poster = new Image();
  private readonly aim = new T.Vector2();
  private readonly lean = new T.Vector2();

  // `open` says which page is to be seen, if any.
  constructor(private readonly open: () => HTMLElement | undefined) {
    const { canvas, scene, book, candle } = this;
    canvas.className = "folio";
    // The game's own canvas has rules that would show it and put it on top.
    canvas.style.display = "none";
    canvas.setAttribute("aria-hidden", "true");
    this.renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    // Whatever comes near the flame would otherwise turn a flat yellow.
    this.renderer.toneMapping = T.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.press = new Press(this.renderer, this.galley);
    const grain = tooled();
    grain.repeat.set(1.1, 1.1);
    this.leather = new T.MeshStandardMaterial({ color: 0x5a2513, roughness: .56, bumpMap: grain, bumpScale: 2.2, roughnessMap: null });
    scene.environment = candlelitRoom(this.renderer);
    for (const metal of [this.brass, this.gilt]) metal.envMapIntensity = 1.5;
    this.leather.envMapIntensity = .8;
    const sheet = this.sheets[0], mesh = (geometry: T.BufferGeometry, material: T.Material) => {
      const made = new T.Mesh(geometry, material);
      made.receiveShadow = true;
      book.add(made);
      return made;
    };
    this.pages = { left: mesh(this.left.back, sheet.verso), right: mesh(this.right.front, sheet.recto), front: mesh(this.leaf.front, sheet.recto), back: mesh(this.leaf.back, sheet.verso) };
    const edges = new T.MeshStandardMaterial({ map: leaves(), roughness: .9, side: T.DoubleSide });
    for (const stack of this.stacks) mesh(stack.geometry, edges).castShadow = true;
    for (const side of [this.pages.front, this.pages.back]) { side.castShadow = true; side.frustumCulled = false; side.visible = false; }
    book.add(this.binding);
    candle.castShadow = true;
    candle.shadow.mapSize.set(1024, 1024);
    candle.shadow.bias = -.0012;
    candle.shadow.normalBias = .03;
    candle.shadow.radius = 5;
    scene.add(book, candle, candle.target, new T.HemisphereLight(0xf3e3c8, 0x8a6a50, .8));

    addEventListener("resize", () => { this.said = ""; this.stir(); });
    addEventListener("pointermove", e => this.aim.set(2 * e.clientX / innerWidth - 1, 1 - 2 * e.clientY / innerHeight));
    // Without it there are still the flat pages.
    canvas.addEventListener("webglcontextlost", () => { this.shut(); this.broken = true; });
  }

  // From now on this is a page of the book.
  private meet(page: HTMLElement) {
    if (this.known.has(page)) return;
    this.known.add(page);
    this.watch.observe(page, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["open", "hidden", "aria-pressed", "aria-current", "data-missing"] });
    this.sizes.observe(page);
    const point = (e: Event) => {
      const button = (e.target as Element).closest?.<HTMLElement>("button,.setting-toggle");
      if (button && (e.type === "focusin" ? button.matches(":focus-visible") : (e as PointerEvent).pointerType !== "touch")) this.hot = button;
    };
    for (const kind of ["pointerover", "focusin"]) page.addEventListener(kind, point);
    for (const kind of ["pointerout", "focusout"]) page.addEventListener(kind, () => { this.hot = undefined; });
    // Neither a tick nor a slider changes anything that the observer sees.
    for (const kind of ["input", "change"]) page.addEventListener(kind, () => { this.drawn = 0; this.stir(); });
  }

  async ready() {
    const type = ["20px Fell", "italic 20px Fell", "20px 'Garamond of the book'"].map(font => document.fonts.load(font));
    [this.blocks] = await Promise.all([carveBlocks(), ...type]);
    this.stir();
  }

  // Something on the page may have changed. Once a frame is enough.
  stir() {
    if (!this.blocks || this.broken) return;
    const page = this.open();
    if (!page) { this.shut(); return; }
    if (this.due) return;
    this.due = true;
    const print = () => {
      this.due = false;
      const page = this.open();
      if (page) this.print(page); else this.shut();
    };
    // While a slider moves, its number is printed a few times a second.
    const early = page === this.page && page.querySelector("input[type='range']") ? 90 - performance.now() + this.pulled : 0;
    if (early > 0) setTimeout(print, early); else queueMicrotask(print);
  }
  private leave() {
    const { page } = this;
    if (!page) return;
    for (const name of ["data-folio", "data-press", "data-turning"]) page.removeAttribute(name);
    const pages = page.querySelector<HTMLElement>(".pages");
    if (pages) pages.style.minHeight = this.measured = "";
    this.page = this.hot = undefined;
  }
  private shut() {
    if (!this.page) return;
    if (this.frame) void rustle("shut");
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.risen = 0;
    this.said = "";
    this.turning = undefined;
    this.canvas.style.display = "none";
    this.leave();
  }

  // A book doesn't grow with what is on a page. Every one is as tall as the
  // longest needs: each entry is laid out once, before anybody sees it.
  private allowRoom(dialog: HTMLElement) {
    const { watch } = this, key = [innerWidth, innerHeight].join();
    if (key === this.measured) return;
    this.measured = key;
    const find = <E extends HTMLElement>(what: string) => dialog.querySelector<E>(what)!;
    const pages = find(".pages"), name = find("h3"), how = find(".how"), about = find(".how + p"), schemes = find(".schemes");
    const sections = [...dialog.querySelectorAll<HTMLElement>("nav section")], kinds = [...new Set(shown.map(({ kind }) => kind))];
    const texts = [name, how, about], were = texts.map(({ textContent }) => textContent), hid = [schemes, ...sections].map(({ hidden }) => hidden);
    let tallest = 0;
    pages.style.minHeight = "";
    for (const entry of shown) {
      sections.forEach((section, i) => { section.hidden = kinds[i] !== entry.kind; });
      name.textContent = entry.name;
      about.textContent = entry.about;
      schemes.hidden = !hasControls(entry);
      for (const scheme of ["desktop", "touch"] satisfies Scheme[]) {
        how.textContent = howTo(entry, scheme);
        tallest = Math.max(tallest, pages.getBoundingClientRect().height);
      }
    }
    texts.forEach((text, i) => { text.textContent = were[i]; });
    [schemes, ...sections].forEach((part, i) => { part.hidden = hid[i]; });
    pages.style.minHeight = Math.ceil(tallest) + "px";
    watch.takeRecords();
  }

  private print(dialog: HTMLElement) {
    const { renderer, sheets, forme: was } = this, tabs = [...dialog.querySelectorAll("nav section button")], read = tabs.length > 0;
    // The encyclopedia comes last.
    const place = read ? order.length + Math.max(0, tabs.findIndex(tab => tab.getAttribute("aria-current") === "true")) : Math.max(0, order.indexOf(dialog.id));
    const said = read ? [place, dialog.querySelector(".how")!.textContent, dialog.querySelector(".screen")!.hasAttribute("data-missing"),
      dialog.querySelector(".schemes [aria-pressed='true']")?.textContent].join("|")
      : [place, dialog.innerText, ...[...dialog.querySelectorAll("input")].map(({ checked }) => checked), dialog.querySelector("[aria-current='true']")?.textContent].join("|");
    const other = dialog !== this.page;
    if (said === this.said && !other) return;
    this.meet(dialog);
    if (other) {
      this.leave();
      this.page = dialog;
      dialog.prepend(this.canvas);
    }
    dialog.setAttribute("data-folio", "");
    this.canvas.style.display = "block";
    dialog.removeAttribute("data-press");
    if (read) this.allowRoom(dialog);
    // A page of another size is in another book.
    const size = dialog.getBoundingClientRect(), tall = Math.max(size.height, dialog.scrollHeight);
    const fits = !!was && Math.abs(size.width - was.w) < 2 && Math.abs(tall / was.h - 1) < .12;
    const opens = !this.frame || other && !fits, turns = !opens && (other || !!this.said) && place !== this.place && !calm.matches;
    if (turns) sheets.reverse();
    const sharp = Math.min(2.4, Math.max(1.5, devicePixelRatio * 1.2));
    this.pulled = performance.now();
    const forme = this.forme = setType(dialog, this.galley, this.blocks!, sharp, Math.min(2800, renderer.capabilities.maxTextureSize));
    dialog.setAttribute("data-press", "");
    this.press.pull(sheets[0], forme, place * 1.37 + 1);
    const how = clamp(place / 32);
    this.fit(forme, how);
    const [now, before] = sheets, { left, right, front, back } = this.pages;
    // The paper slaps down as the leaf arrives, on the side where it does.
    if (opens) void rustle("open", .42);
    else if (place !== this.place) {
      const on = place > this.place ? 1 : -1;
      void rustle("turn", .8 * turnTime, .45 * on, -.35 * on);
    }
    if (turns) {
      const on = place > this.place, [earlier, later] = on ? [before, now] : [now, before];
      left.material = earlier.verso;
      right.material = later.recto;
      front.material = earlier.recto;
      back.material = forme.spread ? later.verso : this.plainBack;
      dialog.setAttribute("data-turning", "");
      this.turning = { from: on ? 0 : 1, to: on ? 1 : 0, since: performance.now() };
    } else if (place !== this.place || !this.turning) this.settle();
    if (place !== this.place || opens) {
      this.poster = new Image();
      const { poster } = dialog.querySelector("video") ?? {};
      if (poster) this.poster.src = poster;
    }
    this.place = place;
    this.said = said;
    this.watch.takeRecords();
    if (opens) {
      this.settle();
      this.risen = performance.now();
      cancelAnimationFrame(this.frame);
      this.draw();
    }
  }
  private settle() {
    const { left, right, front, back } = this.pages, [now] = this.sheets;
    this.turning = undefined;
    this.page?.removeAttribute("data-turning");
    left.material = now.verso;
    right.material = now.recto;
    front.visible = back.visible = false;
  }

  // The book is as large as the page that the browser laid out.
  private fit({ w, h, spread }: Forme, how: number) {
    const { renderer, camera, stacks, candle } = this, width = innerWidth, height = innerHeight, key = [w, h, spread, width, height, devicePixelRatio].join();
    const W = w / unit, H = h / unit, half = spread ? W / 2 : W, deep = spread ? .3 : .16;
    for (const [i, stack] of stacks.entries()) stack.lay(i ? 1 : -1, half, H, deep, .05 + .05 * (i ? 1 - how : how));
    if (key === this.bound) return;
    this.bound = key;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio, Math.sqrt(4.5e6 / (width * height))));
    renderer.setSize(width, height, false);
    camera.fov = 2 * Math.atan(height / unit / 2 / far) * 180 / Math.PI;
    camera.aspect = width / height;
    camera.position.set(0, 0, far);
    camera.updateProjectionMatrix();
    for (const leaf of [this.left, this.right, this.leaf]) leaf.size(half, H, deep, spread ? .5 : 0);
    this.left.lay(1);
    this.right.lay(0);
    this.pages.left.visible = spread;
    (this.book.children.find(it => (it as T.Mesh).geometry === stacks[0].geometry) as T.Mesh).visible = spread;
    this.bind(W, H, spread, deep);
    candle.position.set(-half * .95 - .6, H * .5 + 1.6, 3.5);
    candle.target.position.set(spread ? half * .12 : 0, -H * .08, 0);
    candle.angle = Math.min(1.3, Math.atan((Math.hypot(W, H) * .5 + 1) / 3.2));
    const reach = candle.position.length();
    Object.assign(candle.shadow.camera, { near: 1, far: reach + W + 3 });
    candle.shadow.camera.updateProjectionMatrix();
  }
  // Two boards on a round spine, in leather, with gilt lines, brass at the corners and a ribbon.
  private bind(W: number, H: number, spread: boolean, deep: number) {
    const { binding, leather, gilt, brass, silk } = this, margin = .27, w = W + 2 * margin, h = H + 2 * margin, z = -deep - .06;
    for (const old of binding.children as T.Mesh[]) old.geometry.dispose();
    binding.clear();
    const add = (geometry: T.BufferGeometry, material: T.Material, height: number, casts = true) => {
      const mesh = new T.Mesh(geometry, material);
      mesh.position.z = height;
      mesh.castShadow = casts;
      mesh.receiveShadow = true;
      binding.add(mesh);
      return mesh;
    };
    const bevel = { bevelEnabled: true, bevelSegments: 3, curveSegments: 8 };
    // Between a board and the spine the leather lies deeper, so that it can bend.
    const spine = spread ? .56 : .2, joint = .085, board = spread ? (w - spine) / 2 - joint : w - margin, middle = spread ? (w - board) / 2 : margin / 2;
    for (const side of spread ? [-1, 1] : [1]) {
      const hard = add(new T.ExtrudeGeometry(slab(board - .06, h - .06, .05), { depth: .08, bevelSize: .03, bevelThickness: .03, ...bevel }), leather, z - .12);
      const line = slab(board - .1, h - .1, .04);
      line.holes.push(slab(board - .135, h - .135, .04));
      hard.position.x = add(new T.ShapeGeometry(line), gilt, z - .005, false).position.x = side * middle;
    }
    if (spread) {
      const hinge = new T.ShapeGeometry(slab(spine + 4 * joint, h - .05, .01));
      add(hinge, leather, z - .12, false);
      add(round(spine, .13, h + .14), leather, z - .12);
      // Two gilt fillets around it at either end, and the silk that the leaves are sewn to.
      for (const up of [-1, 1]) {
        for (const from of [.055, .1]) {
          const fillet = add(new T.TorusGeometry(1, .035, 4, 28, Math.PI), gilt, z - .117, false);
          fillet.rotation.x = Math.PI / 2;
          fillet.scale.set(spine / 2 + .002, .132, .13);
          fillet.position.y = up * (h / 2 - from);
        }
        const path = new T.CatmullRomCurve3(Array.from({ length: 13 }, (_, i) => {
          const x = (i / 6 - 1) * .3;
          return new T.Vector3(x, up * (H / 2 + .028), swell(Math.abs(x), W / 2, deep) + .005);
        }));
        add(new T.TubeGeometry(path, 40, .029, 8), this.sewing, 0);
      }
    } else {
      // One page alone: the other half is folded back, and the spine runs down its side.
      const back = add(round(spine, .2, h), leather, z - .07);
      back.position.x = -W / 2 - .03;
      for (let i = -2; i <= 2; i++) {
        const cord = add(new T.TorusGeometry(spine / 2 + .004, .022, 6, 20, Math.PI), leather, z - .06);
        cord.rotation.x = Math.PI / 2;
        cord.scale.y = 2;
        cord.position.set(-W / 2 - .03, i * h / 5.4, z - .07);
      }
    }
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      if (!spread && sx < 0) continue;
      const a = .62, s = new T.Shape().moveTo(0, 0).lineTo(-a, 0).quadraticCurveTo(-a * .93, -.1, -a * .78, -.17).quadraticCurveTo(-a * .42, -a * .42, -.17, -a * .78).quadraticCurveTo(-.1, -a * .93, 0, -a).lineTo(0, 0);
      const corner = new T.ExtrudeGeometry(s, { depth: .02, bevelSize: .014, bevelThickness: .016, ...bevel });
      // Mirrored ones are turned inside out.
      corner.rotateZ(sx > 0 ? sy > 0 ? 0 : -Math.PI / 2 : sy > 0 ? Math.PI / 2 : Math.PI);
      const plate = add(corner, brass, z - .01);
      plate.position.x = sx * (w / 2 - .015);
      plate.position.y = sy * (h / 2 - .015);
      const stud = add(new T.SphereGeometry(.034, 14, 8, 0, 2 * Math.PI, 0, Math.PI / 2).rotateX(Math.PI / 2), brass, z + .02);
      stud.position.x = sx * (w / 2 - .11);
      stud.position.y = sy * (h / 2 - .11);
    }
    // The ribbon comes out at the foot, over the edge of the board.
    const ribbon = new T.PlaneGeometry(.15, 1, 4, 26), at = ribbon.getAttribute("position"), foot = -H / 2, x = spread ? .5 : .42;
    for (let i = 0; i < at.count; i++) {
      const t = .5 - at.getY(i), side = at.getX(i) / .075, notch = t > .97 ? .07 * (1 - Math.abs(side)) : 0;
      const run = t * (margin + .62), over = Math.max(0, run - margin - .02);
      at.setXYZ(i, x + at.getX(i) + .09 * Math.sin(t * 3.4) * t + .012 * side * Math.sin(t * 9), foot + .03 - run + notch, z + .03 + .05 * Math.sin(Math.min(1, run / margin) * Math.PI) - 1.3 * over * over + .02 * side * Math.sin(t * 7));
    }
    ribbon.computeVertexNormals();
    add(ribbon, silk, 0);
    const shade = add(new T.PlaneGeometry(w + 3.4, h + 3.4), this.gloom, z - .5, false);
    shade.receiveShadow = false;
    this.gloom.uniforms.half_.value.set(w / 2 - .1, h / 2 - .1);
  }

  // The pointers of the sliders, which lie on the paper.
  private point(grown: number) {
    const { dials } = this, { w, h, spread, dials: set } = this.forme!;
    while (dials.length < set.length) {
      const s = new T.Shape([[0, -.1], [.075, .005], [.03, .005], [.03, .1], [-.03, .1], [-.03, .005], [-.075, .005]].map(([x, y]) => new T.Vector2(x, y)));
      const dial = new T.Mesh(new T.ExtrudeGeometry(s, { depth: .035, bevelEnabled: true, bevelSize: .012, bevelThickness: .014, bevelSegments: 3 }), this.brass);
      dial.castShadow = dial.receiveShadow = true;
      this.book.add(dial);
      dials.push(dial);
    }
    for (const [i, dial] of dials.entries()) {
      const it = set[i];
      dial.visible = !!it && grown > 0;
      if (!it) continue;
      const { box, input } = it, min = Number(input.min), part = (input.valueAsNumber - min) / (Number(input.max) - min || 1);
      const x = (box.x + 7 + part * (box.w - 14) - (spread ? w / 2 : 0)) / unit, half = spread ? w / 2 / unit : w / unit;
      dial.position.set(x, (h / 2 - box.y - 7) / unit, swell(Math.abs(x), half, spread ? .3 : .16) + .03);
      dial.scale.setScalar(Math.max(.01, grown));
    }
  }

  private readonly draw = () => {
    this.frame = requestAnimationFrame(this.draw);
    const { page: dialog, book, candle, renderer, camera, scene, pages, leaf, sheets: [sheet, other], aim, lean } = this, now = performance.now(), still = calm.matches;
    if (!dialog) return;
    // A flame can do with half the pictures. What moves gets them all.
    if (!this.turning && now - this.risen > riseTime + 80 && now - this.filmed > fadeTime + 40 && now - this.landed > fadeTime + 40 && lean.distanceTo(aim) < .02 && now - this.drawn < 28) return;
    this.drawn = now;
    const { w, h, spread } = this.forme!, frame = dialog.getBoundingClientRect();
    // ---- The picture on the page
    const video = dialog.querySelector("video"), hands = dialog.querySelector<HTMLCanvasElement>(".screen canvas");
    const missing = !video || dialog.querySelector(".screen")!.hasAttribute("data-missing"), { poster } = this;
    const film = missing ? undefined : video.readyState >= 2 ? video : poster.complete && poster.naturalWidth ? poster : undefined;
    if (this.turning) this.landed = now;
    if (video && !film || this.turning || now - this.risen < riseTime) this.filmed = now;
    sheet.show(film, film === video && hands?.width ? hands : undefined, clamp((now - this.filmed) / fadeTime));
    other.show(undefined, undefined, 0);
    // ---- Where the book is
    const middle = frame.top + h / 2 - dialog.scrollTop, fold = frame.left + (spread ? w / 2 : 0);
    const up = still ? 1 : 1 - (1 - clamp((now - this.risen) / riseTime)) ** 3, low = 1 - up;
    lean.lerp(still || dialog.querySelector(":focus-visible") ? new T.Vector2() : aim, .06);
    book.position.set((fold - innerWidth / 2) / unit, (innerHeight / 2 - middle) / unit - 3.2 * low, -2.5 * low);
    book.rotation.set(-.022 * lean.y - .75 * low, .022 * lean.x, 0);
    this.binding.position.x = spread ? 0 : w / unit / 2;
    // ---- The leaf that turns
    const { turning } = this;
    if (turning) {
      const t = (now - turning.since) / 1000 / turnTime;
      if (t >= 1) this.settle();
      else {
        leaf.lay(turning.from + (turning.to - turning.from) * ease(Math.max(0, t)));
        pages.front.visible = pages.back.visible = true;
      }
    }
    this.point(clamp((now - this.landed) / fadeTime));
    // ---- The word under the pointer
    const { hot } = this, r = hot?.isConnected ? hot.getBoundingClientRect() : undefined;
    this.heat += ((r?.width ? 1 : 0) - this.heat) * .3;
    const box: Box | undefined = r?.width ? { x: r.left - frame.left, y: r.top - frame.top + dialog.scrollTop, w: r.width, h: r.height } : undefined;
    sheet.point(box, this.heat);
    // ---- The flame, which the hand moves a little
    const half = w / unit / (spread ? 2 : 1), t = now / 1000, flicker = still ? 0 : .5 * Math.sin(t * 7.3) * Math.sin(t * 2.1) + .3 * Math.sin(t * 13.7 + 1.3 * Math.sin(t * 3.1)) + .2 * Math.sin(t * 1.3);
    candle.position.set(-half * .95 - .6 + lean.x * 1.5 + .05 * flicker, h / unit * .5 + 1.6 + lean.y * .8, 3.5 + .05 * flicker);
    candle.intensity = (8.3 + .33 * flicker) * candle.position.length() ** .4;
    renderer.render(scene, camera);
  };
}
