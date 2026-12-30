import * as T from "three";
import { quakeSpeed as shockSpeed } from "./rules/grizzly";
import { dayNight, daylightShader } from "./dayNight";
import { snowLies, snowTop } from "./season";
import { groundY } from "./world";

// Ground that gives way under something huge before the blow falls. Fractures
// run out from the spot to a ragged rim, which is as far as the shock will
// reach. The slabs between them tip a little and catch the daylight.

// ---- Where it breaks
// Each slab is whatever lies nearest to one of these. The rim runs halfway
// between the last ring that breaks and the first that holds.
const rings = [[.05, 2], [.21, 5], [.40, 7], [.60, 12], [.78, 14], [.915, 25], [1.085, 27], [1.27, 31]] as const, holds = 6;
const size = 256, spread = 1.12, widest = .12;
// Red is the distance to the nearest fracture, green and blue which way the
// slab tips, and alpha how wide that fracture gapes. A few split deep, and the
// rest stay hairlines.
const jag = (t: number) => 2 * Math.abs(2 * (4 * t - Math.floor(4 * t)) - 1) - 1;
function fractures() {
  let state = 77;
  const rand = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  const slabs = rings.flatMap(([radius, count], ring) => Array.from({ length: count }, (_, i) => {
    const loose = ring >= holds - 1 ? .018 : .085, angle = 2 * Math.PI * (i + .5 * (ring % 2) + (ring >= holds - 1 ? .5 : .95) * (rand() - .5)) / count, r = radius + loose * (2 * rand() - 1);
    return { x: r * Math.cos(angle), y: r * Math.sin(angle), breaks: ring < holds, tipX: rand(), tipY: rand() };
  }));
  const data = new Uint8Array(4 * size * size), away = new Float64Array(slabs.length);
  for (let j = 0, at = 0; j < size; j++) for (let i = 0; i < size; i++, at += 4) {
    const u = spread * (2 * (i + .5) / size - 1), v = spread * (2 * (j + .5) / size - 1);
    // No fracture in earth is straight.
    const x = u + .030 * jag(.83 * v + .31 * u) + .007 * jag(3.1 * v - 1.7 * u), y = v + .030 * jag(.91 * u - .27 * v + .1) + .007 * jag(2.9 * u + 1.9 * v);
    let own = 0;
    for (let k = 0; k < slabs.length; k++) {
      away[k] = (x - slabs[k].x) ** 2 + (y - slabs[k].y) ** 2;
      if (away[k] < away[own]) own = k;
    }
    const slab = slabs[own];
    let edge = widest, gapes = 0;
    for (let k = 0; k < slabs.length; k++) {
      const other = slabs[k], further = away[k] - away[own];
      // Too far off to share a fracture with it here.
      if (k === own || further > 2 * widest || !(slab.breaks || other.breaks)) continue;
      const d = further / (2 * Math.hypot(other.x - slab.x, other.y - slab.y));
      if (d >= edge) continue;
      edge = d;
      // Both sides of it agree on how wide it is. The rim is always plain to see.
      const luck = (slab.tipX + other.tipX) * 7.31 % 1;
      gapes = slab.breaks !== other.breaks ? .62 + .25 * luck : luck < .3 ? .75 + .25 * luck : .12 + .4 * luck;
    }
    data[at] = Math.round(255 * Math.max(0, edge) / widest);
    data[at + 1] = Math.round(255 * (slab.breaks ? slab.tipX : .5));
    data[at + 2] = Math.round(255 * (slab.breaks ? slab.tipY : .5));
    data[at + 3] = Math.round(255 * gapes);
  }
  const texture = new T.DataTexture(data, size, size);
  texture.magFilter = texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// ---- How it looks
// While it only shakes, a few hairlines run through the ground, and they close
// again if the blow never comes. The blow is what breaks it.
const cells = 40, healSeconds = 6, closeSeconds = 1.4;
// The shaking has spread as far as it will by this part of the warning.
const reachBy = .5, circle = .75;

export interface GivingWay { readonly at: T.Vector3; readonly radius: number; readonly share: number }
// What the rest of the world does about it. `dx` and `dz` lead away from the middle.
export interface Tremor {
  // Something small is thrown up here.
  jolt(x: number, z: number, force: number): void;
  // It shakes whatever grows here.
  quiver(x: number, z: number, force: number): void;
  // The ground breaks here, and whatever grows on it falls over.
  fell(x: number, z: number, dx: number, dz: number): void;
}

export class BrokenGround {
  readonly mesh: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  private readonly spot = new T.Vector3(Infinity, 0, 0);
  private front = 0;
  // How far the ground has broken, as a share of its radius. It breaks as fast
  // as the shock runs.
  private broke = 0;
  private struck = false;
  private radius = 1;
  private clock = 0;
  // Since it stopped getting worse.
  private rested = 0;
  private due = 0;
  // How many circles of grass have fallen.
  private felled = 0;

  constructor(private readonly wet: (x: number, z: number) => boolean) {
    const geometry = new T.PlaneGeometry(2 * spread, 2 * spread, cells, cells).rotateX(-Math.PI / 2);
    geometry.setAttribute("cover", new T.BufferAttribute(new Float32Array(2 * geometry.attributes.position.count), 2));
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      uniforms: { fractures: { value: fractures() }, daylight: dayNight.uniform, turn: { value: new T.Vector2(1, 0) }, front: { value: 0 }, broke: { value: 0 }, shake: { value: 0 }, clock: { value: 0 }, fade: { value: 0 }, radius: { value: 1 } },
      vertexShader: `attribute vec2 cover;varying vec2 ground,lies;
        void main(){ground=position.xz;lies=cover;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
          // Turf breaks with the soil it grows in, so this also lies on short grass.
          vec4 turf=projectionMatrix*modelViewMatrix*vec4(position+vec3(0.,.13,0.),1.);
          gl_Position.z=turf.z/turf.w*gl_Position.w;}`,
      fragmentShader: `${daylightShader}
        varying vec2 ground,lies;uniform sampler2D fractures;uniform vec2 turn;uniform float front,broke,shake,clock,fade,radius;
        float hash(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13);}
        float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
        // Crumbs dance on shaking ground. Lit, over its own shadow: x and y.
        vec2 crumbs(vec2 at,float cell,float seed){
          vec2 id=floor(at/cell);
          float own=hash(id+seed),beat=clock*(5.+4.*own)+9.*own,hop=fract(beat),up=4.*hop*(1.-hop);
          vec2 spot=(id+.25+.5*vec2(hash(id+floor(beat)+seed),hash(id-floor(beat)+3.*seed)))*cell;
          float size=cell*(.09+.09*own);
          return vec2(1.-smoothstep(.6*size,size,length(at-spot+vec2(.3,1.)*.45*cell*up)),(1.-smoothstep(.5*size,1.3*size,length(at-spot)))*(1.-.5*up))*step(own,.62);
        }
        void main(){
          float r=length(ground);
          vec2 across=vec2(-turn.y,turn.x),p=vec2(dot(ground,turn),dot(ground,across));
          vec4 broken=texture2D(fractures,p/${(2 * spread).toFixed(3)}+.5);
          // Its tips are ahead of the rest.
          float open=1.-smoothstep(front-.16,front,r-.05*broken.g);
          if(open<=0.||fade<=0.)discard;
          float d=broken.r*${widest.toFixed(3)}*radius;
          vec2 rise=vec2(dFdx(d),dFdy(d)),px=dFdx(ground),py=dFdy(ground);
          float det=px.x*py.y-px.y*py.x;
          vec2 slope=abs(det)<1e-12 ? vec2(0.) : vec2(py.y*rise.x-px.y*rise.y,px.x*rise.y-py.x*rise.x)/det;
          vec2 inward=slope/max(.001,length(slope)),sun=daylight.direction.xz/max(.1,length(daylight.direction.xz));
          // The rim and a few long cracks show before the rest.
          float gape=1.-smoothstep(broke-.10,broke,r-.05*broken.g),early=smoothstep(.45,.62,broken.a);
          float width=open*(.020+(.020+.154*gape)*broken.a)*mix(1.2,.9,r),soft=.012+fwidth(d);
          float crack=1.-smoothstep(width-.5*soft,width+soft,d);
          // The edge of a slab stands proud. One side of it is lit, the other shaded.
          float lip=exp(-max(0.,d-width)/(.035+.05*gape))*(1.-crack);
          vec2 tip=broken.gb*2.-1.;
          tip=turn*tip.x+across*tip.y;
          // Loose slabs rattle, and the light plays on them.
          float rattle=shake*(1.-gape)*sin(clock*(47.+22.*broken.g)+40.*broken.b)*(.5+.5*sin(clock*9.+30.*broken.g));
          crack*=mix(.9*early,1.,gape);
          float light=mix(.5*early,.8,gape)*lip*dot(-inward,sun)*step(d,${(widest * .98).toFixed(4)}*radius)+.42*gape*dot(tip,sun)+.24*rattle;
          float strength=open*fade*(1.-lies.x);
          vec3 soil=vec3(.15,.092,.055),earth=mix(soil,vec3(.62,.66,.72),lies.y);
          vec3 lit=earth*(daylight.ambient+daylight.direct*(.55+.45*daylight.direction.y));
          vec3 depth=mix(vec3(.010,.006,.004),vec3(.030,.034,.046),lies.y)*(daylight.ambient+.3*daylight.direct);
          float shade=light>0. ? min(.55,.55*light) : min(.62,-.75*light);
          vec3 color=light>0. ? lit*1.35 : depth;
          float alpha=mix(shade,.93,crack)*strength;
          color=mix(color,depth,crack);
          // They gather in drifts, and thin out raggedly where the shaking ends.
          vec2 at=ground*radius;
          float drifts=.6*noise(at*.75)+.4*noise(at*1.9+7.);
          vec2 hops=(crumbs(at,.41,1.)+crumbs(at+.13,.23,5.)+crumbs(at+.31,.15,9.))*min(1.,1.6*shake)*(1.-.6*gape)*strength*smoothstep(.22,.62,drifts+.12)*(1.-smoothstep(.80,.99,r+.26*(drifts-.5)));
          hops=min(hops,1.);
          color=mix(color,depth,.55*hops.y);alpha=max(alpha,.55*hops.y);
          color=mix(color,mix(vec3(.36,.25,.16),vec3(.78,.82,.88),lies.y)*(daylight.ambient+daylight.direct*(.55+.45*daylight.direction.y)),hops.x);alpha=max(alpha,.95*hops.x);
          if(alpha<.008)discard;
          gl_FragColor=vec4(color,alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.name = "Broken ground";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  // `giving` is there while it gets worse. After that the ground settles.
  show(giving: GivingWay | undefined, dt: number, tremor: Tremor) {
    const { uniforms } = this.mesh.material;
    if (giving) {
      if (!this.mesh.visible || this.rested || giving.at.distanceToSquared(this.spot) > .01) this.begin(giving);
      const { share } = giving;
      this.front = 1.14 * (1 - (1 - Math.min(1, share / reachBy)) ** 2);
      this.tremble(giving, dt, tremor);
    } else if (this.mesh.visible) {
      this.rested += dt;
      if (this.struck) this.shatter(dt, tremor);
      if (this.rested >= (this.struck ? healSeconds : closeSeconds)) this.reset();
    }
    this.clock += dt;
    // It shakes harder and harder until the blow.
    const shake = giving ? .25 + .75 * giving.share : this.struck ? Math.max(0, 1 - 2 * this.rested) : Math.max(0, .5 - 2 * this.rested), jar = .035 * shake;
    this.mesh.position.x = this.spot.x + jar * Math.sin(83 * this.clock);
    this.mesh.position.z = this.spot.z + jar * Math.sin(97 * this.clock + 1);
    uniforms.shake.value = shake;
    uniforms.clock.value = this.clock;
    uniforms.front.value = this.front;
    uniforms.broke.value = this.broke;
    const heals = this.struck ? healSeconds : closeSeconds;
    uniforms.fade.value = 1 - T.MathUtils.smoothstep(this.rested, .3 * heals, heals);
  }
  // The blow has fallen on it.
  burst() { if (this.mesh.visible) { this.front = 1.14; this.struck = true; this.broke = 2.4 / this.radius; } }
  reset() {
    this.mesh.visible = false;
    this.front = this.broke = this.rested = this.due = this.felled = 0;
    this.struck = false;
    this.spot.x = Infinity;
  }

  private begin({ at, radius }: GivingWay) {
    this.reset();
    this.spot.copy(at);
    this.radius = radius;
    const { mesh, wet } = this, { position, cover } = mesh.geometry.attributes, turn = 2.4 * at.x + 1.7 * at.z;
    mesh.material.uniforms.turn.value.set(Math.cos(turn), Math.sin(turn));
    mesh.material.uniforms.radius.value = radius;
    mesh.position.set(at.x, groundY + .05, at.z);
    mesh.scale.set(radius, 1, radius);
    // It lies on the snow, and there is nothing to break in open water.
    for (let i = 0; i < position.count; i++) {
      const x = at.x + radius * position.getX(i), z = at.z + radius * position.getZ(i);
      position.setY(i, snowTop(x, z));
      cover.setXY(i, Number(wet(x, z)), Number(snowLies(x, z)));
    }
    position.needsUpdate = cover.needsUpdate = true;
    mesh.visible = true;
  }
  // Grit hops off the ground, most of it where the ground stops giving.
  private tremble({ at, radius, share }: GivingWay, dt: number, { jolt, quiver }: Tremor) {
    const front = Math.min(1, this.front);
    for (this.due += dt * (40 + 90 * share); this.due >= 1; this.due--) {
      const angle = 2 * Math.PI * Math.random(), r = radius * front * (Math.random() < .6 ? .93 + .07 * Math.random() : Math.sqrt(Math.random())), x = Math.cos(angle), z = Math.sin(angle);
      jolt(at.x + r * x, at.z + r * z, .4 + .6 * share);
      if (Math.random() < .5) quiver(at.x + r * x, at.z + r * z, .25 + .3 * share);
    }
  }
  // The shock runs out from under its hands, and the ground breaks with it.
  private shatter(dt: number, { jolt, fell }: Tremor) {
    const { spot: at, radius } = this;
    this.broke = Math.min(1.14, this.broke + shockSpeed / radius * dt);
    for (; (this.felled + 1) * circle <= radius * Math.min(1, this.broke); this.felled++) {
      const r = (this.felled + .5) * circle, count = Math.ceil(2 * Math.PI * r / 1.1);
      for (let i = 0; i < count; i++) {
        const angle = 2 * Math.PI * (i + .5 * (this.felled % 2)) / count, x = Math.cos(angle), z = Math.sin(angle);
        fell(at.x + r * x, at.z + r * z, x, z);
        if (i % 2) jolt(at.x + r * x, at.z + r * z, 1.6);
      }
    }
  }
}
