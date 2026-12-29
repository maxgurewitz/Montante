import * as T from "three";
import { cloudShader } from "./cloudLight";
import { daylightShader } from "./dayNight";
import { fairyLight, fairyLightShader } from "./fairyLight";
import { grassPigmentShader } from "./groundSurface";
import { gustShader } from "./meadowRender";
import { canvasPressShader } from "./rewardCanvas";
import type { FigureShadows } from "./shadows";
import { lawnRange, meadowDensity, noise, turfCover } from "./soil";
import { groundY, type createGround } from "./world";

// The short grass, planted the way the tall stands are: tiles of rooted
// clumps that stream with the player, lean in the same gusts and fold under a
// boot. The ground beneath it is shaded to thatch, so the blades stand out.
type Land = Pick<ReturnType<typeof createGround>, "cover" | "samplePatches">;
const span = 4, rows = 22, cells = rows * rows, pitch = span / rows;
const near = 3, reach = Math.ceil(lawnRange.end / span), tallest = .50;
const { clamp, lerp, smoothstep } = T.MathUtils;
const key = (i: number, j: number) => i + "," + j;

// Blades arch out from a shared crown. The vertex shader turns each ribbon
// towards the eye, so a clump is as full from above as it is from the side.
const coreBlades = 4, blades = 7;
function clump() {
  const ribbon: number[] = [], shape: number[] = [], index: number[] = [];
  for (let i = 0; i < blades; i++) {
    const angle = i * 2.39996, height = 1 - .09 * ((i * 3) % 5), arch = .20 + .10 * ((i * 2) % 4), crown = .018 + .034 * Math.sqrt(i / blades);
    const first = ribbon.length / 3;
    // Across, along, and whether the blade belongs to the outer ring.
    for (const [side, along] of [[-1, 0], [1, 0], [-.88, .5], [.88, .5], [0, 1]]) {
      ribbon.push(side, along, i < coreBlades ? 0 : 1);
      shape.push(angle, height, arch, crown);
    }
    index.push(first, first + 1, first + 2, first + 2, first + 1, first + 3, first + 2, first + 3, first + 4);
  }
  return { position: new T.Float32BufferAttribute(ribbon, 3), shape: new T.Float32BufferAttribute(shape, 4), index: new T.Uint16BufferAttribute(index, 1) };
}

class LawnTile {
  readonly roots = new Int16Array(cells);
  readonly plant = new T.InstancedBufferAttribute(new Float32Array(4 * cells), 4);
  readonly track = new T.InstancedBufferAttribute(new Float32Array(4 * cells), 4).setUsage(T.DynamicDrawUsage);
  readonly site = new T.InstancedBufferAttribute(new Float32Array(2 * cells), 2);
  readonly geometry = new T.InstancedBufferGeometry();
  mesh?: T.Mesh;

  constructor(model: ReturnType<typeof clump>, public x: number, public z: number) {
    const g = this.geometry;
    g.setAttribute("position", model.position);
    g.setAttribute("shape", model.shape);
    g.setIndex(model.index);
    g.setAttribute("plant", this.plant);
    g.setAttribute("track", this.track);
    g.setAttribute("site", this.site);
  }

  grow(x: number, z: number, seed: number, land: Land) {
    this.x = x; this.z = z;
    let state = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ seed ^ 0x51ac3;
    const rand = () => ((state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296);
    const field = new T.Vector4(), stand = new T.Vector3();
    // Tall stands change slowly. A sample every metre is enough to leave
    // them room, and a tile of bare soil needs nothing more.
    const stride = span + 1, tall = new Float32Array(stride * stride);
    for (let j = 0; j < stride; j++) for (let i = 0; i < stride; i++) {
      const px = x * span + i, pz = z * span + j;
      land.cover.sample(px, pz, field);
      land.samplePatches(px, pz, field, stand);
      tall[j * stride + i] = meadowDensity(seed, field, stand, px, pz);
    }
    let count = 0;
    this.roots.fill(-1);
    for (let i = 0; i < cells; i++) {
      const u = (i % rows + .05 + .9 * rand()) * pitch, v = (Math.floor(i / rows) + .05 + .9 * rand()) * pitch;
      const chance = rand(), growth = rand(), phase = rand() * Math.PI * 2, px = x * span + u, pz = z * span + v;
      land.cover.sample(px, pz, field);
      land.samplePatches(px, pz, field, stand);
      const cover = turfCover(field, stand);
      if (cover <= .02) continue;
      const a = Math.min(span - 1, Math.floor(u)), b = Math.min(span - 1, Math.floor(v)), c = b * stride + a;
      const shade = lerp(lerp(tall[c], tall[c + 1], u - a), lerp(tall[c + stride], tall[c + stride + 1], u - a), v - b);
      // Tussocks half a metre across, on ground that is lush or worn. A patch
      // thins out and shrinks at its edge instead of ending in a wall.
      const tussock = noise(px * 1.9, pz * 1.9, seed + 811), lush = smoothstep(stand.x, .3, .72);
      if (chance >= cover * (.38 + .62 * lush) * (1 - .8 * shade)) continue;
      const height = tallest * (.42 + .58 * lush) * (.5 + .5 * cover) * (.56 + .44 * tussock) * (.72 + .28 * growth);
      this.roots[i] = count;
      this.plant.setXYZW(count, px, pz, height, phase);
      this.track.setXYZW(count, 0, 0, 0, 0);
      this.site.setXY(count, stand.x, clamp(stand.y + .16 * (tussock - .5), 0, 1));
      count++;
    }
    this.geometry.instanceCount = count;
    this.plant.needsUpdate = this.track.needsUpdate = this.site.needsUpdate = true;
  }
}

export class LawnGrid {
  readonly tiles = new Map<string, LawnTile>();
  private readonly spare: LawnTile[] = [];
  private readonly model = clump();
  private readonly box = new T.Box3();
  constructor(private readonly seed: number, private readonly land: Land) {}

  private bounds(i: number, j: number, pad: number) {
    this.box.min.set(i * span - pad, groundY, j * span - pad);
    this.box.max.set((i + 1) * span + pad, groundY + .4, (j + 1) * span + pad);
    return this.box;
  }
  private distance(i: number, j: number, x: number, z: number) {
    return Math.hypot(Math.max(0, Math.abs((i + .5) * span - x) - span / 2), Math.max(0, Math.abs((j + .5) * span - z) - span / 2));
  }

  // Tiles close by stay behind the camera too, so their tracks survive a turn.
  stream(x: number, z: number, view?: T.Frustum) {
    const cx = Math.floor(x / span), cz = Math.floor(z / span);
    const wanted = (i: number, j: number) => Math.max(Math.abs(i - cx), Math.abs(j - cz)) <= near ||
      (!!view && this.distance(i, j, x, z) < lawnRange.end && view.intersectsBox(this.bounds(i, j, 3)));
    for (const [name, tile] of this.tiles) if (!wanted(tile.x, tile.z)) {
      this.tiles.delete(name);
      tile.geometry.instanceCount = 0;
      if (tile.mesh) tile.mesh.visible = false;
      this.spare.push(tile);
    }
    for (let j = cz - reach; j <= cz + reach; j++) for (let i = cx - reach; i <= cx + reach; i++) {
      if (this.tiles.has(key(i, j)) || !wanted(i, j)) continue;
      const tile = this.spare.pop() ?? new LawnTile(this.model, i, j);
      tile.grow(i, j, this.seed, this.land);
      this.tiles.set(key(i, j), tile);
    }
  }

  draw(root: T.Group, material: T.Material, x: number, z: number, view: T.Frustum) {
    for (const tile of this.tiles.values()) {
      const { geometry } = tile, d = this.distance(tile.x, tile.z, x, z);
      const seen = geometry.instanceCount > 0 && d < lawnRange.end && view.intersectsBox(this.bounds(tile.x, tile.z, .4));
      if (tile.mesh) tile.mesh.visible = seen;
      if (!seen) continue;
      if (!tile.mesh) {
        tile.mesh = new T.Mesh(geometry, material);
        tile.mesh.frustumCulled = false;
        root.add(tile.mesh);
      }
      geometry.setDrawRange(0, 9 * (d < lawnRange.outer ? blades : coreBlades));
    }
  }

  // Fold the clumps under a foot away from it, and along with its movement.
  press(at: T.Vector3, vx: number, vz: number, radius: number, weight: number, now: number) {
    const speed = Math.hypot(vx, vz), drift = Math.min(.7, .19 * speed) / Math.max(.01, speed);
    for (let b = Math.floor((at.z - radius) / span); b <= Math.floor((at.z + radius) / span); b++)
      for (let a = Math.floor((at.x - radius) / span); a <= Math.floor((at.x + radius) / span); a++) {
        const tile = this.tiles.get(key(a, b));
        if (!tile?.geometry.instanceCount) continue;
        const u = at.x - a * span, v = at.z - b * span, { roots, plant, track } = tile;
        const low = (d: number) => Math.max(0, Math.floor((d - radius) / pitch)), high = (d: number) => Math.min(rows - 1, Math.floor((d + radius) / pitch));
        for (let j = low(v); j <= high(v); j++) for (let i = low(u); i <= high(u); i++) {
          const k = roots[j * rows + i];
          if (k < 0) continue;
          const dx = plant.getX(k) - at.x, dz = plant.getY(k) - at.z, d2 = dx * dx + dz * dz;
          if (d2 >= radius * radius) continue;
          const amount = Math.min(.97, weight * (1 - smoothstep(d2 / (radius * radius), .1, 1)));
          // A lighter touch must not pull flattened blades upright.
          const was = Math.hypot(track.getX(k), track.getY(k)), flat = was * (1 - smoothstep(now - track.getZ(k), .4, 2.1 + 5.8 * was));
          if (amount <= flat) continue;
          const away = 1 / Math.max(.005, Math.sqrt(d2)), x = dx * away + vx * drift, z = dz * away + vz * drift;
          const scale = amount / Math.max(.001, Math.hypot(x, z));
          track.setXYZ(k, x * scale, z * scale, now);
          track.needsUpdate = true;
        }
      }
  }
  dispose() { for (const tile of [...this.tiles.values(), ...this.spare]) tile.geometry.dispose(); }
}

function lawnMaterial(shadows: FigureShadows, hatch: T.Vector4, canvasClearing: T.Vector3) {
  return new T.ShaderMaterial({
    defines: { OUTER_END: lawnRange.outer.toFixed(1), FADE: lawnRange.fade.toFixed(1), FIELD_END: lawnRange.end.toFixed(1) },
    fog: true, side: T.DoubleSide,
    uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), ...shadows.receiverUniforms,
      liftOpening: { value: hatch }, canvasClearing: { value: canvasClearing }, fairy: fairyLight, time: { value: 0 }, focus: { value: new T.Vector2() } },
    vertexShader: daylightShader + cloudShader + fairyLightShader + grassPigmentShader + gustShader + canvasPressShader + /* glsl */`
    #include <fog_pars_vertex>
    uniform float time, shadowSpan;
    uniform vec2 focus, shadowOrigin, shadowSlope;
    uniform sampler2D figureMask;
    struct Fairy { vec3 position,amber; vec4 halo,bend; };
    uniform Fairy fairy;
    attribute vec4 shape; // angle, relative height, arch, distance from the crown
    attribute vec4 plant; // world x,z, height, phase
    attribute vec4 track; // horizontal bend, contact time
    attribute vec2 site;  // vigour and family, as in the ground
    varying vec3 light;
    void main() {
      vec2 root=plant.xy;
      float h=position.y, phase=plant.w, range=distance(root,focus);
      float coverage=1.-smoothstep(FADE,FIELD_END,range+1.5*sin(phase));
      if(position.z>0.) coverage*=1.-smoothstep(OUTER_END-5.,OUTER_END,range);
      // Two blades of one clump never match, nor do two clumps.
      float own=fract(sin(phase*37.+shape.x*11.)*43.7);
      float size=plant.z*shape.y*(.78+.36*own);
      vec2 outward=vec2(cos(shape.x+phase),sin(shape.x+phase));
      float age=max(0.,time-track.z);
      vec2 pressed=track.xy*(1.-smoothstep(.4,2.1+5.8*length(track.xy),age));
      float fold=length(pressed);
      // The gusts that cross the tall stands comb the lawn as well, but
      // stiff short blades give way only a little.
      vec2 gust=gustAt(root,time);
      float flutter=.05*sin(phase+shape.x+5.3*time);
      vec2 breeze=vec2(.17+.30*gust.y,-.10+.07*cos(gust.x))+outward*flutter;
      // Flattened blades keep some of their own direction, or a footprint would
      // comb whole clumps into a star around it.
      vec2 curve=(outward*shape.z*(.8+.7*own)+breeze)*h*(1.-fold)+pressed*(.52+.40*own)+outward*.46*fold;
      float upright=sqrt(max(.03,1.-min(.97,dot(curve,curve))));
      vec3 p=vec3(root.x,0.,root.y)+vec3(outward.x,0.,outward.y)*shape.w+size*h*vec3(curve.x,upright,curve.y);
      vec3 eye=normalize(cameraPosition-p);
      vec3 tangent=normalize(vec3(curve.x*(2.-fold),upright,curve.y*(2.-fold))+vec3(0.,.001,0.));
      vec3 across=cross(eye,tangent);
      across*=inversesqrt(max(.08,dot(across,across)));
      p+=across*position.x*(.0125+.006*own)*(.62+.45*site.x)*coverage;
      p.y+=modelMatrix[3].y;
      if(liftOpening.w>0. && distance(root,liftOpening.xy)<liftOpening.z){
        p.y+=liftOpening.w;
      }else if(canvasClearing.z>0.){
        p=mix(p,vec3(root.x,modelMatrix[3].y-.04,root.y),canvasPress(root,.12+size));
      }
      vec2 shadowUV=(p.xz+p.y*shadowSlope-shadowOrigin)/shadowSpan+.5;
      float opacity=weather.enabled ? weather.shadow.z : .94-.32*daylight.diffusion;
      float sun=cloudSun(p)*(1.-texture2D(figureMask,shadowUV).r*opacity);
      // Older outer blades bleach first, above all where the turf is worn.
      vec2 leaf=vec2(site.x-(1.-smoothstep(.26,.80,site.x))*.3*own,site.y);
      vec3 tone=grassPigment(leaf,clamp(.25+.6*own+.3*h,0.,1.))*mix(.34,mix(1.9,.95,fold),h*h);
      float back=pow(max(0.,dot(-eye,daylight.direction)),3.);
      float diffuse=.46+.26*abs(dot(tangent,daylight.direction))+.10*gust.y+(.12+.3*back)*h;
      // Crowns sit in their neighbours' shade. A trodden patch lies open.
      float open=mix(mix(.22,1.,h),.62+.2*h,fold);
      vec3 irradiance=open*(daylight.ambient+daylight.direct*sun*diffuse
        +fairyIrradiance(fairy.position-p,vec3(0.,1.,0.))+amberIrradiance(fairy.amber-p,vec3(0.,1.,0.))
        +haloIrradiance(fairy.halo,fairy.bend,p.xz-fairy.halo.xy,p.y));
      light=tone*irradiance;
      vec4 mvPosition=viewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
    }`,
    fragmentShader: /* glsl */`
    #include <fog_pars_fragment>
    varying vec3 light;
    void main() {
      gl_FragColor=vec4(light,1.);
      #include <fog_fragment>
    }`,
  });
}

// It takes the place of the sparse tufts. Hidden, it gives them back.
export class Lawn {
  readonly root = new T.Group();
  readonly grid: LawnGrid;
  private readonly material: T.ShaderMaterial;
  private readonly view = new T.Frustum();
  private readonly projection = new T.Matrix4();

  constructor(private readonly ground: ReturnType<typeof createGround>, seed: number, shadows: FigureShadows) {
    this.material = lawnMaterial(shadows, ground.hatch, ground.canvasClearing);
    this.grid = new LawnGrid(seed, ground);
    this.root.name = "Short grass";
    this.root.position.y = groundY;
    this.show(true);
  }
  show(on: boolean) {
    this.root.visible = on;
    this.ground.turf.mesh.visible = !on;
    this.ground.undergrowth.z = Number(on);
  }
  update(player: T.Vector3, time: number, camera: T.PerspectiveCamera) {
    if (!this.root.visible) return;
    camera.updateMatrixWorld();
    this.view.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.grid.stream(player.x, player.z, this.view);
    this.grid.draw(this.root, this.material, player.x, player.z, this.view);
    this.ground.undergrowth.setX(player.x).setY(player.z);
    this.material.uniforms.focus.value.set(player.x, player.z);
    this.material.uniforms.time.value = time;
  }
  dispose() {
    this.show(false);
    this.root.removeFromParent();
    this.grid.dispose();
    this.material.dispose();
  }
}
