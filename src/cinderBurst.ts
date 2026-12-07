import * as T from "three";
import { dayNight, daylightShader } from "./dayNight";

const smokeLife = 1.7;
const shardLife = 1.3;
const nailLife = 1.55;

// Each instance belongs to a landing slot. Its geometry and spray pattern are
// static; detonating a grenade only updates that slot's origin and birth time.
function instances(base:T.BufferGeometry, slots:number, count:number) {
  const geometry = new T.InstancedBufferGeometry();
  geometry.setIndex(base.index);
  for (const [name, attribute] of Object.entries(base.attributes)) geometry.setAttribute(name,attribute);
  const seeds:number[] = [];
  for (let slot=0; slot<slots; slot++) {
    for (let n=0; n<count; n++) {
      seeds.push(slot,(n+Math.random()*.65)*2.39996,Math.random(),Math.random());
    }
  }
  geometry.setAttribute("seed",new T.InstancedBufferAttribute(new Float32Array(seeds),4));
  geometry.instanceCount = slots*count;
  return geometry;
}

// An irregular flake with a curved green exterior and a chipped, lighter edge.
function potsherd() {
  const shape = new T.BufferGeometry();
  const corners = [[-.8,-.48,-.18],[.96,-.25,-.1],[.56,.37,-.27],[-.42,.62,-.24],[.1,.05,.2]];
  const faces = [[0,1,4],[1,2,4],[2,3,4],[3,0,4],[0,3,2],[0,2,1]];
  const vertices:number[] = [], colors:number[] = [];
  const glaze = new T.Color(0x52583a), edge = new T.Color(0x9b8874);
  for (const [i,face] of faces.entries()) {
    for (const j of face) {
      vertices.push(...corners[j]);
      const c = i<4 ? glaze : edge;
      colors.push(c.r,c.g,c.b);
    }
  }
  shape.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
  shape.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  shape.computeVertexNormals();
  return shape;
}

// The broad head, flat shank and pointed tip stay distinct as the nail turns.
function ironNail() {
  const profile = [
    new T.Vector2(0,-.145), new T.Vector2(.049,-.145), new T.Vector2(.061,-.133),
    new T.Vector2(.054,-.111), new T.Vector2(.025,-.107), new T.Vector2(.021,.096),
    new T.Vector2(0,.186),
  ];
  const shape = new T.LatheGeometry(profile,5).toNonIndexed();
  shape.computeVertexNormals();
  return shape;
}

const eventShader = /* glsl */`
  attribute vec4 seed;
  uniform vec4 impacts[SLOTS];
  uniform float now;
  mat2 turn(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }
`;

export class CinderBurst {
  readonly smoke:T.Mesh;
  readonly shards:T.Mesh;
  readonly nails:T.Mesh;
  private readonly impacts:T.Vector4[];
  private readonly now = {value:0};
  private lastBirth = -Infinity;

  constructor(slots:number) {
    this.impacts = Array.from({length:slots},()=>new T.Vector4());
    const uniforms = {impacts:{value:this.impacts},now:this.now,daylight:dayNight.uniform};
    const defines = {SLOTS:slots};
    this.smoke = new T.Mesh(instances(new T.PlaneGeometry(2,2),slots,13),new T.ShaderMaterial({
      uniforms,defines,transparent:true,depthWrite:false,
      vertexShader:eventShader+`
        varying vec2 uvSmoke; varying float age, opacity, variation;
        void main() {
          vec4 hit=impacts[int(seed.x)];
          age=now-hit.w;
          float life=${smokeLife}*(.74+.26*seed.w);
          if(age<0. || age>=life){gl_Position=vec4(2.,2.,2.,1.);return;}
          float angle=seed.y+hit.w*2.7, spread=1.-exp(-4.8*age);
          vec3 p=hit.xyz;
          p.xz+=vec2(cos(angle),sin(angle))*spread*(.16+.82*seed.z);
          p.xz+=vec2(.21,-.11)*age*age;
          p.y+=.13+spread*(.12+.36*seed.w)+age*(.35+.65*(1.-seed.z));
          float size=(.20+.30*spread+.22*age)*(.78+.52*seed.w);
          vec4 eye=modelViewMatrix*vec4(p,1.);
          eye.xy+=size*turn(angle+.5*age)*(position.xy*vec2(1.07,.95));
          gl_Position=projectionMatrix*eye;
          uvSmoke=position.xy;
          variation=seed.w*53.+seed.y;
          opacity=(.32+.63*smoothstep(0.,.10,age))*(1.-smoothstep(life*.36,life,age));
        }`,
      fragmentShader:`
        varying vec2 uvSmoke; varying float age, opacity, variation;
        float hash(vec2 p) {
          vec3 q=fract(p.xyx*.1031); q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float noise(vec2 p) {
          vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
                     mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
        }
        void main() {
          vec2 p=uvSmoke*2.3+variation+vec2(.19,-.41)*age;
          float billow=.62*noise(p)+.27*noise(p*2.15+.35*age)+.11*noise(p*4.6);
          float density=1.-length(uvSmoke)+.91*(billow-.53);
          float alpha=smoothstep(.045,.54,density)*opacity;
          if(alpha<.008)discard;
          float fold=smoothstep(.30,.85,billow)*(1.-.66*smoothstep(.15,.86,density));
          vec3 soot=mix(vec3(.004,.004,.005),vec3(.066,.064,.066),fold);
          gl_FragColor=vec4(soot,alpha);
        }`
    }));
    this.shards = new T.Mesh(instances(potsherd(),slots,21),new T.ShaderMaterial({
      uniforms,defines,vertexColors:true,
      vertexShader:eventShader+daylightShader+`
        varying vec3 tone;
        void main() {
          vec4 hit=impacts[int(seed.x)];
          float age=now-hit.w;
          if(age<0. || age>=${shardLife}){gl_Position=vec4(2.,2.,2.,1.);return;}
          float angle=seed.y+hit.w*2.7, flight=.42+.44*seed.w;
          float airborne=min(age,flight), landed=max(0.,age-flight), hop=min(landed,flight*.24);
          float distance=(2.6+2.4*seed.z)*(airborne-.35*airborne*airborne+.13*(1.-exp(-5.*landed)));
          vec3 p=hit.xyz;
          p.xz+=vec2(cos(angle),sin(angle))*distance;
          p.y+=.045+8.6*(airborne*(flight-airborne)+hop*(flight*.24-hop));
          float size=(.058+.066*seed.z)*(1.-smoothstep(.96,${shardLife},age));
          vec3 shape=vec3(1.+.3*seed.w,.37+.72*seed.z,.7+.3*seed.w);
          vec3 flake=position*shape*size, n=normalize(normal/shape);
          mat2 roll=turn(seed.y+(12.+7.*seed.w)*(airborne+hop));
          mat2 yaw=turn(angle+7.*(airborne+hop));
          flake.yz=roll*flake.yz; flake.xz=yaw*flake.xz;
          n.yz=roll*n.yz; n.xz=yaw*n.xz;
          tone=color*(.77+.23*seed.w)*(daylight.ambient*.76+daylight.direct*skyDiffuse(dot(n,daylight.direction)));
          vec3 eye=normalize(cameraPosition-p);
          tone+=daylight.direct*.13*pow(max(0.,dot(reflect(-daylight.direction,n),eye)),16.);
          tone+=vec3(.68,.27,.075)*exp(-9.*age)*(.24+.76*abs(n.y));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p+flake,1.);
        }`,
      fragmentShader:`varying vec3 tone; void main(){gl_FragColor=vec4(tone,1.);}`
    }));
    this.nails = new T.Mesh(instances(ironNail(),slots,13),new T.ShaderMaterial({
      uniforms,defines,
      vertexShader:eventShader+daylightShader+`
        varying vec3 tone;
        void main() {
          vec4 hit=impacts[int(seed.x)];
          float age=now-hit.w;
          if(age<0. || age>=${nailLife}){gl_Position=vec4(2.,2.,2.,1.);return;}
          float angle=seed.y+hit.w*3.1;
          vec2 radial=vec2(cos(angle),sin(angle));
          float flight=.40+.32*seed.w, airborne=min(age,flight);
          float landed=max(0.,age-flight), bounce=flight*.23, hop=min(landed,bounce);
          float travel=(4.3+2.1*seed.z)*(airborne-.28*airborne*airborne+.42*hop);
          float tilt=.22+.52*seed.w+(seed.z-.5)*16.*airborne;
          float restTilt=3.14159*floor(tilt/3.14159+.5);
          tilt=mix(tilt,restTilt,smoothstep(0.,bounce,landed));
          vec3 axis=vec3(radial.x*cos(tilt),sin(tilt),radial.y*cos(tilt));
          vec3 side=vec3(-radial.y,0.,radial.x);
          mat3 frame=mat3(side,axis,cross(side,axis));
          vec3 p=hit.xyz;
          p.xz+=radial*travel;
          p.y+=.052+7.9*(airborne*(flight-airborne)+hop*(bounce-hop))+.13*abs(sin(tilt));
          float size=(.90+.30*seed.w)*(1.-smoothstep(1.16,${nailLife},age));
          vec3 n=frame*normal;
          vec3 eye=normalize(cameraPosition-p);
          float glint=pow(max(0.,dot(n,normalize(eye+daylight.direction))),18.);
          vec3 iron=mix(vec3(.15,.16,.17),vec3(.32,.34,.35),step(position.y,-.11));
          tone=iron*(daylight.ambient+daylight.direct*skyDiffuse(dot(n,daylight.direction)));
          tone+=daylight.direct*.70*glint+vec3(.62,.31,.12)*exp(-14.*age);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p+frame*position*size,1.);
        }`,
      fragmentShader:`varying vec3 tone; void main(){gl_FragColor=vec4(tone,1.);}`
    }));
    this.smoke.name = "Cinder smoke";
    this.shards.name = "Cinder shrapnel";
    this.nails.name = "Cinder nails";
    this.smoke.renderOrder = 1;
    this.smoke.frustumCulled = this.shards.frustumCulled = this.nails.frustumCulled = false;
    this.reset();
  }

  reset() {
    for (const hit of this.impacts) hit.w = -1e6;
    this.lastBirth = -Infinity;
    this.smoke.visible = this.shards.visible = this.nails.visible = false;
  }

  burst(slot:number, point:T.Vector3, time:number) {
    this.impacts[slot].set(point.x,point.y,point.z,time);
    this.lastBirth = Math.max(this.lastBirth,time);
  }

  update(time:number) {
    this.now.value = time;
    this.smoke.visible = time-this.lastBirth < smokeLife;
    this.shards.visible = time-this.lastBirth < shardLife;
    this.nails.visible = time-this.lastBirth < nailLife;
  }
}
