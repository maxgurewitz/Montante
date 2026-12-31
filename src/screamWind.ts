import * as T from "three";
import { dayNight, daylightShader } from "./dayNight";
import { snowLies, snowTop } from "./season";
import { groundY } from "./world";

// The air in front of the Hungry Bear's mouth, seen by what it carries. While
// it draws breath, dust and snow stream over the ground to it and the grass
// leans that way, inside the wedge that the scream will fill and nowhere else. The scream lays the grass down the other way.
export interface Breath {
  readonly at: T.Vector3; readonly yaw: number; readonly half: number; readonly reach: number;
  readonly drawn: number; readonly settled: number; readonly front?: number;
}
export interface Weather {
  wet(x: number, z: number): boolean;
  sheltered(x: number, z: number): boolean;
  // Something light flies from here, this fast.
  waft(x: number, z: number, vx: number, vz: number, force: number): void;
  // `dx` and `dz` are the way the wind blows.
  bend(x: number, z: number, dx: number, dz: number, weight: number): void;
}
// The mouth is this far in front of where it stands.
const mouth = 2.2, step = .8;
// The breath catches for this long once it has stopped turning.
const caught = .22, gustEvery = .42;
const columns = 28, rows = 20, lingers = .7;

// Loose dust and snow run in streams close over the ground, and part round trunks.
function stream() {
  const geometry = new T.PlaneGeometry(1, 1, columns, rows), { count } = geometry.attributes.position;
  // How far out, how far across from -1 to 1, and where a trunk ends it.
  geometry.setAttribute("way", new T.BufferAttribute(new Float32Array(3 * count), 3));
  geometry.setAttribute("cover", new T.BufferAttribute(new Float32Array(2 * count), 2));
  return new T.Mesh(geometry, new T.ShaderMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide,
    uniforms: { daylight: dayNight.uniform, flown: { value: 0 }, reach: { value: 1 }, front: { value: 0 }, force: { value: 0 }, screams: { value: 0 } },
    vertexShader: `attribute vec3 way;attribute vec2 cover;varying vec3 along;varying vec2 lies;
      void main(){along=way;lies=cover;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        // It flies knee-high, so grass does not hide it.
        vec4 tips=projectionMatrix*modelViewMatrix*vec4(position+vec3(0.,.75,0.),1.);
        gl_Position.z=tips.z/tips.w*gl_Position.w;}`,
    fragmentShader: `${daylightShader}
      varying vec3 along;varying vec2 lies;uniform float flown,reach,front,force,screams;
      float hash(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.13);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
      // Billows, torn into streaks by the wind.
      float streams(vec2 at){
        at.x+=.10*(noise(at*vec2(4.,.55)+7.)-.5);
        return .50*noise(at*vec2(4.5,.50))+.30*noise(at*vec2(11.,1.1)+17.)+.20*noise(at*vec2(27.,3.1)+5.);
      }
      void main(){
        float r=along.x,across=along.y;
        // The streams waver.
        float lane=across+(noise(vec2(3.*across,.6*(r-flown)))-.5)*.16;
        vec2 at=vec2(lane+3.,r-flown);
        float n=streams(at),beside=streams(at+vec2(.07,.25));
        float inside=1.-smoothstep(.80,1.02,abs(lane));
        float ends=smoothstep(1.4,2.8,r)*(1.-smoothstep(reach-1.1,reach,r))*(1.-smoothstep(along.z-.4,along.z+.2,r));
        float torn=.65*noise(vec2(3.7*across+.3*flown,1.))+.35*noise(vec2(13.*across,.4*flown));
        // Torn air at both edges carries the most, and so does the front of the scream.
        float edge=smoothstep(.62,.90,abs(lane)),wall=screams*exp(-pow(max(0.,front-r)/1.5,2.));
        ends*=mix(1.,1.-smoothstep(front-1.5*torn-.5,front-1.1*torn+.3,r),screams);
        float dust=smoothstep(.36-.14*edge-.25*wall,.78-.10*wall,n);
        float amount=inside*ends*force*(1.-.75*lies.x);
        if(amount<.01)discard;
        vec3 light=daylight.ambient+daylight.direct*(.35+.65*daylight.direction.y);
        vec3 lit=mix(vec3(.44,.30,.185),vec3(.86,.89,.95),lies.y)*light;
        vec3 dark=mix(vec3(.030,.018,.011),vec3(.20,.23,.32),lies.y)*light;
        // A stream shades the ground beside it.
        float shade=smoothstep(.40,.78,beside)*(1.-dust);
        float alpha=amount*max(dust*(.58+.27*wall),.42*shade);
        if(alpha<.01)discard;
        gl_FragColor=vec4(mix(dark,lit,dust/max(.001,dust+shade)),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
}

export class ScreamWind {
  readonly mesh = stream();
  private readonly spot = new T.Vector3(Infinity, 0, 0);
  private heading = 0;
  // Since the breath ended.
  private over = Infinity;
  private due = 0;
  // How far a gust has come towards the mouth, and the scream away from it.
  private gust = Infinity;
  private blown = 0;
  private sinceGust = Infinity;

  constructor() {
    this.mesh.name = "Scream wind";
    this.mesh.frustumCulled = this.mesh.visible = false;
  }
  reset() { this.quiet(); this.over = Infinity; this.mesh.visible = false; this.mesh.material.uniforms.force.value = 0; }
  private quiet() { this.due = this.blown = 0; this.gust = 0; this.sinceGust = Infinity; }
  blow(breath: Breath | undefined, dt: number, weather: Weather) {
    const { uniforms } = this.mesh.material, { force } = uniforms;
    if (!breath) {
      this.quiet();
      this.over += dt;
      force.value *= Math.exp(-5 * dt);
      uniforms.flown.value += dt * uniforms.screams.value * 9;
      this.mesh.visible = this.over < lingers;
      return;
    }
    const { front, settled, drawn } = breath, screams = front !== undefined, holds = settled > 0 && settled < caught;
    if (this.over || !this.mesh.visible) force.value = 0;
    this.over = 0;
    this.mesh.visible = true;
    this.spread(breath, weather);
    uniforms.reach.value = breath.reach;
    uniforms.screams.value = Number(screams);
    uniforms.front.value = front ?? 0;
    // The air stands still for a moment when it has stopped turning.
    uniforms.flown.value += dt * (screams ? 17 : holds ? 0 : -(4 + 7 * drawn));
    force.value = screams ? 1 : T.MathUtils.damp(force.value, holds ? .30 : settled > 0 ? 1 : .35 + .45 * drawn, holds ? 16 : 7, dt);
    if (breath.front === undefined) this.draw(breath, dt, weather);
    else this.scream(breath, breath.front, dt, weather);
  }

  // Over the snow and up to the first trunk. It only moves while the bear turns.
  private spread({ at, yaw, half, reach }: Breath, { sheltered, wet }: Weather) {
    if (this.spot.distanceToSquared(at) < .0025 && Math.abs(yaw - this.heading) < .012) return;
    this.spot.copy(at);
    this.heading = yaw;
    const { position, way, cover } = this.mesh.geometry.attributes, wide = 1.06;
    for (let i = 0; i <= columns; i++) {
      const across = wide * (2 * i / columns - 1), angle = yaw + across * half, dx = -Math.sin(angle), dz = -Math.cos(angle);
      let clear = Infinity;
      for (let j = 0; j <= rows; j++) {
        const r = 1.2 + (reach - 1.2) * j / rows, x = at.x + r * dx, z = at.z + r * dz, k = j * (columns + 1) + i;
        if (clear === Infinity && sheltered(x, z)) clear = r - .8;
        position.setXYZ(k, x, groundY + .10 + snowTop(x, z), z);
        way.setXYZ(k, r, across, clear === Infinity ? 99 : clear);
        cover.setXY(k, Number(wet(x, z)), Number(snowTop(x, z) > 0));
      }
    }
    position.needsUpdate = way.needsUpdate = cover.needsUpdate = true;
  }
  private draw(breath: Breath, dt: number, weather: Weather) {
    const { drawn, settled, reach } = breath;
    if (settled > 0 && settled < caught) return;
    const pull = settled > 0 ? 1 : .35 + .5 * drawn;
    for (this.due += dt * 170 * pull; this.due >= 1; this.due--) {
      // Most of it along the two edges, where somebody has to get across.
      const r = mouth + (reach - mouth) * Math.sqrt(Math.random()), side = Math.random() < .5 ? -1 : 1;
      this.carry(breath, r, side * (Math.random() < .55 ? .86 + .12 * Math.random() : Math.random()), -(5 + 7 * pull) * (.7 + .5 * Math.random()), .5 + .5 * pull, weather);
    }
    // One gust after another runs through the grass to its mouth.
    this.sinceGust += dt;
    if (this.sinceGust >= gustEvery) { this.sinceGust = 0; this.gust = reach; }
    for (const until = Math.max(mouth, this.gust - 32 * dt); this.gust > until; this.gust -= step) this.lay(breath, this.gust, -1, .45 + .30 * pull, weather);
  }
  private scream(breath: Breath, front: number, dt: number, weather: Weather) {
    for (; this.blown + step <= front; this.blown += step) {
      const r = this.blown + step;
      if (r < mouth) continue;
      this.lay(breath, r, 1, 1.1, weather);
      // A wall of dust goes with the front.
      for (let i = Math.ceil(5 + 1.5 * r); i > 0; i--) this.carry(breath, r - step * Math.random(), 2 * Math.random() - 1, 13 * (.6 + .6 * Math.random()), 1.25, weather);
    }
    for (this.due += dt * 150; this.due >= 1; this.due--)
      this.carry(breath, mouth + (front - mouth) * Math.sqrt(Math.random()), 2 * Math.random() - 1, 11 * (.6 + .6 * Math.random()), .8, weather);
  }

  // `across` goes from one edge at -1 to the other at 1.
  private carry({ at, yaw, half }: Breath, r: number, across: number, speed: number, force: number, { sheltered, waft }: Weather) {
    const angle = yaw + across * half, dx = -Math.sin(angle), dz = -Math.cos(angle), x = at.x + r * dx, z = at.z + r * dz;
    if (r > mouth && !sheltered(x, z)) waft(x, z, speed * dx, speed * dz, force);
  }
  private lay({ at, yaw, half }: Breath, r: number, way: number, weight: number, { sheltered, bend }: Weather) {
    // The circles that bend the grass stay inside the edges.
    const width = Math.max(0, half - .45 / r), count = Math.max(1, Math.ceil(2 * width * r / .9));
    for (let i = 0; i <= count; i++) {
      const angle = yaw + (2 * i / count - 1) * width, dx = -Math.sin(angle), dz = -Math.cos(angle), x = at.x + r * dx, z = at.z + r * dz;
      if (!sheltered(x, z)) bend(x, z, way * dx, way * dz, weight);
    }
  }
}
