import * as T from "three";
import { daylightShader, dayNight } from "./dayNight";
import { seasonShader, winter } from "./season";
import { groundY } from "./world";

// As winter ends the snow slides off the oaks. What lies on one bough goes all
// at once: a few rough clumps, and a curtain of fine powder that they draw
// after them and that hangs in the air a little longer. Everything after the
// start is worked out by the graphics card, so the slider can hold it still.
const perTree = 420, trees = 9, capacity = perTree * trees;

interface Laden { mesh: T.Mesh; model: { geometry: T.BufferGeometry }; oak?: object; top?: unknown }
// Places along the upper limbs of a kind of oak, and the bough each belongs to.
const limbs = new WeakMap<T.BufferGeometry, Float32Array>();
function limbsOf(geometry: T.BufferGeometry) {
  let found = limbs.get(geometry);
  if (found) return found;
  const center = geometry.getAttribute("center"), kind = geometry.getAttribute("treeSurface"), places: number[] = [];
  for (let i = 0; i < center.count; i++) if (kind.getW(i) >= 0 && center.getY(i) > 2 && Math.hypot(center.getX(i), center.getZ(i)) > .35) places.push(i);
  found = new Float32Array(perTree * 4);
  let state = 90127;
  const rand = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  if (places.length) for (let i = 0; i < perTree; i++) {
    const k = places[Math.floor(rand() * places.length)], x = center.getX(k), y = center.getY(k), z = center.getZ(k);
    const bough = Math.abs(Math.sin(Math.floor(x * .8 + .3) * 41.3 + Math.floor(y * .6) * 17.9 + Math.floor(z * .8 + .3) * 63.1) * 24634.63) % 1;
    // The change climbs from the trunk out to the twigs, as in the oak itself.
    found.set([x, y, z, .16 * Math.hypot(x, y - .8, z) + .12 + .85 * bough], i * 4);
  }
  limbs.set(geometry, found);
  return found;
}

export class SnowShed {
  readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  private readonly from = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
  private readonly root = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage);
  private readonly at = new T.Vector3();

  constructor() {
    const geometry = new T.InstancedBufferGeometry(), seed = new Float32Array(capacity);
    let state = 7717;
    for (let i = 0; i < capacity; i++) seed[i] = (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setAttribute("from", this.from);
    geometry.setAttribute("root", this.root);
    geometry.setAttribute("seed", new T.InstancedBufferAttribute(seed, 1));
    geometry.instanceCount = 0;
    this.mesh = new T.Mesh(geometry, new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { daylight: dayNight.uniform, snowCover: winter.cover, seasonTurn: winter.turn },
      vertexShader: seasonShader + /* glsl */`
        attribute vec4 from; // where on the limb, and how long after the change reaches the tree
        attribute vec3 root; // x and z of the tree, and its size
        attribute float seed;
        varying vec2 at;
        varying vec3 look; // one for a clump, how dense, and a number of its own
        void main() {
          float t=(seasonAge(root.xy)-from.w)/seasonHaste, own=fract(seed*83.), other=fract(seed*517.), third=fract(seed*2903.);
          bool clump=seed<.24;
          gl_Position=vec4(2.,2.,2.,1.);
          at=position.xy;
          look=vec3(clump,0.,own*50.);
          if(seasonTurn.w>=0. || t<0. || t>2.6)return;
          vec3 p=from.xyz;
          vec2 loose=vec2(cos(seed*907.),sin(seed*907.));
          vec2 size;
          float turn=0.;
          if(clump) {
            float pull=4.9*(.88+.2*other), land=sqrt(max(.01,p.y-(${groundY.toFixed(3)}))/pull), fell=min(t,land);
            // Most are crumbs. A few are as big as a fist.
            float big=(.018+.085*own*own*own*own+.022*other)*root.z;
            p.y-=pull*fell*fell;
            p.xz+=loose*(.05+.24*third)*fell;
            // It bursts where it lands, and what is left soaks away.
            float after=max(0.,t-land);
            size=big*mix(vec2(1.,.86),vec2(1.7,.55),smoothstep(0.,.07,after))*(1.-smoothstep(.25,1.,after))*smoothstep(0.,.06,t);
            p.y+=size.y*.7;
            turn=own*6.3+(third-.5)*9.*fell;
            look.y=1.;
          }else {
            // Powder soon falls no faster than the air lets it. The later part
            // of each curtain hangs higher.
            float slow=1.1+2.3*other, fell=slow*(t-.24*(1.-exp(-t/.24)));
            float room=p.y-(${groundY.toFixed(3)});
            p.y-=min(fell,room);
            p.xz+=loose*.16*(1.-exp(-2.*t))+vec2(.30,.16)*t*t*.32;
            float spread=1.-exp(-1.9*t);
            size=vec2(.10+.30*spread*(.5+own),.14+(.24+.34*other)*spread)*root.z;
            // Near the ground it billows outwards.
            float low=1.-smoothstep(0.,.5,room-fell);
            size=mix(size,vec2(.42,.17)*root.z,low);
            p.y+=size.y*.6*low;
            look.y=smoothstep(0.,.14,t)*(1.-smoothstep(.55,1.75+.6*third,t))*(.20+.26*third);
          }
          vec4 eye=viewMatrix*vec4(p,1.);
          float c=cos(turn), s=sin(turn);
          vec2 corner=vec2(c*at.x-s*at.y,s*at.x+c*at.y);
          eye.xy+=corner*size;
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader: daylightShader + /* glsl */`
        varying vec2 at;
        varying vec3 look;
        float hash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float cloudy(vec2 p) {
          vec2 i=floor(p), f=fract(p);
          f=f*f*(3.-2.*f);
          return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
        }
        void main() {
          float r=length(at), alpha, lit;
          vec2 own=vec2(look.z,look.z*.37);
          float rough=.6*cloudy(at*2.1+own)+.4*cloudy(at*5.3+own);
          if(look.x>.5) {
            alpha=1.-smoothstep(.60,.76,r+.75*(rough-.5));
            vec2 sun=normalize((viewMatrix*vec4(daylight.direction,0.)).xy+vec2(0.,.001));
            lit=.62+.30*dot(at,sun)+.35*(rough-.5);
          }else {
            // Thin and uneven, drawn out a little on the way down.
            float streaks=.55*cloudy(vec2(at.x*2.2,at.y*1.5)+own)+.45*cloudy(vec2(at.x*5.,at.y*3.6)+own);
            alpha=look.y*exp(-2.4*r*r)*(1.-smoothstep(.7,1.,r))*smoothstep(.22,.78,streaks);
            lit=.78;
          }
          if(alpha<.01)discard;
          vec3 light=daylight.ambient+daylight.direct*lit;
          gl_FragColor=vec4(.94*(1.-exp(-1.18*vec3(.385,.425,.480)*light)),alpha);
        }`,
    }));
    this.mesh.name = "Snow off the oaks";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  // The oaks that stand when winter begins to end.
  load(slots: Iterable<Laden>) {
    let n = 0;
    for (const { mesh, model, oak, top } of slots) {
      if (!oak || top || n >= capacity) continue;
      const places = limbsOf(model.geometry), size = mesh.matrix.getMaxScaleOnAxis(), { x, z } = mesh.position;
      for (let i = 0; i < places.length; i += 4, n++) {
        const { at } = this;
        at.fromArray(places, i).applyMatrix4(mesh.matrix);
        this.from.setXYZW(n, at.x, at.y, at.z, places[i + 3]);
        this.root.setXYZ(n, x, z, size);
      }
    }
    this.mesh.geometry.instanceCount = n;
    this.from.needsUpdate = this.root.needsUpdate = true;
  }
  update() { this.mesh.visible = winter.turn.value.w < 0; }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
