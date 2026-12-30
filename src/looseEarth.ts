import * as T from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { dayNight, daylightShader } from "./dayNight";
import { groundY } from "./world";

// Pebbles that hop on trembling ground, and clods that a blow throws up. They
// tumble, bounce and come to rest, and after a while they sink into the soil.
interface Lump { readonly p: T.Vector3; readonly v: T.Vector3; readonly q: T.Quaternion; readonly axis: T.Vector3; spin: number; size: number; age: number; life: number; snowy: number; tone: number }
const capacity = 260, gravity = 12;

export class LooseEarth {
  readonly mesh: T.InstancedMesh<T.BufferGeometry, T.ShaderMaterial>;
  private lumps: Lump[] = [];
  private readonly look = new T.InstancedBufferAttribute(new Float32Array(2 * capacity), 2).setUsage(T.DynamicDrawUsage);
  private readonly pose = new T.Matrix4();
  private readonly scale = new T.Vector3();
  private readonly turn = new T.Quaternion();

  // `floor` is how high whatever covers the soil lies here.
  constructor(private readonly floor: (x: number, z: number) => number) {
    const round = new T.IcosahedronGeometry(1, 2), p = new T.Vector3();
    round.deleteAttribute("normal");
    round.deleteAttribute("uv");
    const geometry = mergeVertices(round), { position } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i);
      const dent = .84 + .13 * Math.sin(3.1 * p.x + 2.7 * p.y) * Math.cos(2.3 * p.z - 2.9 * p.x) + .06 * Math.sin(4.1 * p.y + 3.3 * p.z) + .03 * Math.sin(6 * p.x - 5 * p.z);
      position.setXYZ(i, p.x * dent, .72 * p.y * dent, .88 * p.z * dent);
    }
    geometry.computeVertexNormals();
    geometry.setAttribute("look", this.look);
    this.mesh = new T.InstancedMesh(geometry, new T.ShaderMaterial({
      uniforms: { daylight: dayNight.uniform },
      vertexShader: `attribute vec2 look;varying vec3 facing,body;varying vec2 earth;varying float low;
        void main(){earth=look;body=position;facing=normalize(mat3(instanceMatrix)*normal);
          vec4 at=instanceMatrix*vec4(position,1.);low=at.y-instanceMatrix[3].y;gl_Position=projectionMatrix*viewMatrix*at;}`,
      fragmentShader: `${daylightShader}varying vec3 facing,body;varying vec2 earth;varying float low;
        void main(){
          vec3 q=body*6.+earth.y*17.;
          float coarse=.5+.5*sin(q.x+1.7*sin(q.y*1.3+q.z))*sin(q.y*1.2+1.9*sin(q.z*1.1-q.x));
          float fine=.5+.5*sin(q.x*3.1+2.*sin(q.z*2.7))*sin(q.y*3.7+2.*sin(q.x*2.9));
          float grain=mix(coarse,fine,.45);
          vec3 skin=mix(vec3(.018,.010,.007),vec3(.075,.044,.028),earth.y*.35+.65*grain);
          skin=mix(skin,vec3(.40,.44,.50),earth.x*smoothstep(-.3,.5,facing.y+.6*(grain-.5)));
          vec3 light=daylight.ambient*(.40+.35*facing.y)*(.55+.45*coarse)+daylight.direct*skyDiffuse(dot(normalize(facing),daylight.direction));
          gl_FragColor=vec4(skin*max(vec3(.012),light),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), capacity);
    this.mesh.name = "Loose earth";
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.reset();
  }
  private add(x: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, snowy: boolean) {
    const { random } = Math, way = new T.Vector3(random() - .5, random() - .5, random() - .5).normalize();
    // The oldest makes room.
    if (this.lumps.length === capacity) this.lumps.shift();
    this.lumps.push({ p: new T.Vector3(x, groundY + this.floor(x, z), z), v: new T.Vector3(vx, vy, vz), q: new T.Quaternion().setFromAxisAngle(way, 6 * random()), axis: way, spin: 9 * (random() - .5) + Math.sign(random() - .5) * 2,
      size, age: 0, life, snowy: Number(snowy), tone: random() });
  }
  pebble(x: number, z: number, force: number, snowy: boolean) {
    const { random } = Math, size = .022 + .050 * random() ** 2;
    this.add(x, z, .5 * (random() - .5), (.8 + 1.5 * random()) * force * (1.15 - 5 * size), .5 * (random() - .5), size, .8 + .7 * random(), snowy);
  }
  clod(x: number, z: number, dx: number, dz: number, force: number, snowy: boolean) {
    const { random } = Math, size = (.045 + .24 * random() ** 2.6) * (.6 + .5 * force), speed = (1 + 4 * random()) * force, aside = 1.4 * (random() - .5);
    this.add(x, z, speed * (dx - aside * dz), (2.4 + 4.2 * random()) * force * (1.15 - 2 * size), speed * (dz + aside * dx), size, 7 + 7 * random(), snowy);
  }
  update(dt: number) {
    let live = 0;
    for (const lump of this.lumps) {
      lump.age += dt;
      if (lump.age >= lump.life) continue;
      const { p, v, q, axis, size } = lump, rest = groundY + this.floor(p.x, p.z) + .42 * size;
      if (v.lengthSq() > 0) {
        v.y -= gravity * dt;
        p.addScaledVector(v, dt);
        if (p.y < rest && v.y < 0) {
          p.y = rest;
          v.set(.45 * v.x, -.26 * v.y, .45 * v.z);
          lump.spin *= .5;
          if (v.y < .35) v.set(0, 0, 0);
        }
        q.premultiply(this.turn.setFromAxisAngle(axis, lump.spin * dt));
      }
      const left = lump.life - lump.age, sunk = Math.min(1, left / .5), grown = Math.min(1, lump.age / .06);
      // No two are the same shape.
      this.scale.set(1.25 - .6 * lump.tone, .75 + .5 * (7.3 * lump.tone % 1), .85 + .4 * (3.1 * lump.tone % 1)).multiplyScalar(size * grown);
      p.y -= (1 - sunk) * size * dt * 3;
      this.mesh.setMatrixAt(live, this.pose.compose(p, q, this.scale.multiplyScalar(.35 + .65 * sunk)));
      this.look.setXY(live, lump.snowy, lump.tone);
      this.lumps[live++] = lump;
    }
    this.lumps.length = this.mesh.count = live;
    this.mesh.visible = live > 0;
    if (live) this.mesh.instanceMatrix.needsUpdate = this.look.needsUpdate = true;
  }
  reset() { this.lumps.length = this.mesh.count = 0; this.mesh.visible = false; }
}
