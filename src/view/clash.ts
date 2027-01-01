import * as T from "three";
import { groundY } from "../world";
import { snowTop } from "../season";

// Where a sword meets a blow: a short flare, and sparks that fly the way the limb
// goes and fall. One at a time is enough.
const count = 64, life = .7;
export class Clash {
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private age = life;
  constructor() {
    const geometry = new T.BufferGeometry(), seeds: number[] = [], corners: number[] = [], index: number[] = [];
    for (let i = 0; i <= count; i++) {
      // Evenly round and up, but each at its own speed.
      const round = i * 2.39996, up = ((i * .618034) % 1), pace = .35 + .65 * ((i * .7548777) % 1);
      for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { seeds.push(round, up, i ? pace : 0); corners.push(x, y); }
      index.push(...[0, 1, 2, 0, 2, 3].map(k => 4 * i + k));
    }
    geometry.setAttribute("position", new T.Float32BufferAttribute(seeds, 3));
    geometry.setAttribute("corner", new T.Float32BufferAttribute(corners, 2));
    geometry.setIndex(index);
    this.mesh = new T.Mesh(geometry, new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      uniforms: { at: { value: new T.Vector3() }, way: { value: new T.Vector2() }, age: { value: 0 } },
      vertexShader: `uniform vec3 at;uniform vec2 way;uniform float age;attribute vec2 corner;
        varying vec2 place;varying float heat,flare;
        vec3 fly(vec3 v,float t){float s=(1.-exp(-5.*t))/5.;return at+v*s-vec3(0.,4.6*t*t,0.);}
        void main(){
          place=corner;flare=step(position.z,.001);
          if(flare>.5){
            vec4 p=viewMatrix*vec4(at,1.);
            float grow=.50+2.2*age;
            p.xy+=vec2(corner.x,corner.y*2.-1.)*grow;p.z+=.5;
            heat=max(0.,1.-age/.17);
            gl_Position=projectionMatrix*p;return;
          }
          vec3 v=vec3(cos(position.x)*.85+way.x*.7,.15+1.1*position.y,sin(position.x)*.85+way.y*.7)*10.*position.z;
          float lasts=.26+.42*fract(position.x*3.7);
          heat=clamp(1.-age/lasts,0.,1.);
          vec4 a=viewMatrix*vec4(fly(v,age),1.),b=viewMatrix*vec4(fly(v,max(0.,age-.030)),1.);
          vec2 d=a.xy-b.xy;d=length(d)>1e-4?normalize(d):vec2(0.,1.);
          vec4 p=mix(b,a,corner.y);
          p.xy+=vec2(-d.y,d.x)*corner.x*.017*step(.001,heat);
          p.z+=.15;
          gl_Position=projectionMatrix*p;
        }`,
      fragmentShader: `varying vec2 place;varying float heat,flare;
        void main(){
          if(heat<=0.)discard;
          float a;
          if(flare>.5){vec2 q=vec2(place.x,place.y*2.-1.);float r=length(q);
            float star=exp(-22.*min(abs(q.x),abs(q.y)))*(1.-smoothstep(.05,.7,r));
            a=(exp(-9.*r*r)+.8*star)*heat;
          }else a=(1.-abs(place.x))*(.25+.75*place.y)*min(1.,2.*heat);
          gl_FragColor=vec4(mix(vec3(1.,.30,.04),vec3(1.,.88,.58),flare>.5?heat*heat:.55*heat*heat)*(flare>.5?2.2:2.)*a,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.name = "Clash of a blade";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }
  burst(at: T.Vector3, way: T.Vector2) {
    const { uniforms } = this.mesh.material;
    uniforms.at.value.copy(at);
    uniforms.way.value.copy(way);
    this.age = 0;
  }
  update(dt: number) {
    this.mesh.material.uniforms.age.value = this.age;
    this.mesh.visible = this.age < life;
    this.age += dt;
  }
}

// Says when to strike: a ring closes round somebody's feet while their blow comes,
// and lights up for as long as a cut would meet it.
export class StrikeRing {
  readonly mesh: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  constructor() {
    this.mesh = new T.Mesh(new T.PlaneGeometry(6, 6), new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { wait: { value: 0 }, now: { value: 0 } },
      vertexShader: `varying vec2 ground;void main(){ground=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 ground;uniform float wait,now;
        float ring(float r,float w){float d=(length(ground)-r)/w;return exp(-d*d);}
        void main(){
          float still=ring(1.05,.055),closing=ring(1.05+1.7*wait,.045)*(1.-now);
          float a=mix(.35*still+.75*closing*(1.-.6*wait),still+.16*(1.-smoothstep(.2,1.05,length(ground))),now);
          if(a<.01)discard;
          gl_FragColor=vec4(mix(vec3(.80,.74,.62),vec3(1.,.72,.20),now),a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.name = "When to strike";
    this.mesh.visible = false;
  }
  // `wait` runs from 1 down to 0, where the time begins.
  show(at?: T.Vector3, wait = 0) {
    this.mesh.visible = !!at;
    if (!at) return;
    this.mesh.position.set(at.x, groundY + .06 + snowTop(at.x, at.z), at.z);
    this.mesh.material.uniforms.wait.value = Math.min(1, wait);
    this.mesh.material.uniforms.now.value = Number(wait <= 0);
  }
}
