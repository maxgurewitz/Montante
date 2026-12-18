import * as T from "three";
import { dayNight, daylightShader } from "./dayNight";

const smokeLife = 1.7;
const shardLife = 1.3;
const needleLife = .30;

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

const eventShader = /* glsl */`
  attribute vec4 seed;
  uniform vec4 impacts[SLOTS];
  uniform float now, blastScale;
  mat2 turn(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }
`;

export class CinderBurst {
  readonly smoke:T.Mesh;
  readonly shards:T.Mesh;
  readonly nails:T.Mesh;
  private readonly impacts:T.Vector4[];
  private readonly now = {value:0};
  private lastBirth = -Infinity;

  constructor(slots:number, blastScale:T.IUniform<number>) {
    this.impacts = Array.from({length:slots},()=>new T.Vector4());
    const uniforms = {impacts:{value:this.impacts},now:this.now,daylight:dayNight.uniform,blastScale};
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
          vec3 offset;
          offset.xz=vec2(cos(angle),sin(angle))*spread*(.16+.82*seed.z);
          offset.xz+=vec2(.21,-.11)*age*age;
          offset.y=.13+spread*(.12+.36*seed.w)+age*(.35+.65*(1.-seed.z));
          float size=blastScale*(.20+.30*spread+.22*age)*(.78+.52*seed.w);
          vec4 eye=modelViewMatrix*vec4(hit.xyz+blastScale*offset,1.);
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
          vec3 offset;
          offset.xz=vec2(cos(angle),sin(angle))*distance;
          offset.y=.045+8.6*(airborne*(flight-airborne)+hop*(flight*.24-hop));
          vec3 p=hit.xyz+blastScale*offset;
          float size=blastScale*(.058+.066*seed.z)*(1.-smoothstep(.96,${shardLife},age));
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
    // A screen-facing strip keeps a subpixel steel needle and its trailing blur
    // readable from the gameplay camera, with one instanced draw for the whole volley.
    this.nails = new T.Mesh(instances(new T.PlaneGeometry(2,2),slots,19),new T.ShaderMaterial({
      uniforms,defines,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      vertexShader:eventShader+daylightShader+`
        varying vec2 needleUV;
        varying float body, trail, opacity;
        varying vec3 steel;
        void main() {
          vec4 hit=impacts[int(seed.x)];
          float t=(now-hit.w)/(${needleLife}*(.65+.35*seed.w));
          if(t<0. || t>=1.){gl_Position=vec4(2.,2.,2.,1.);return;}
          float angle=seed.y+hit.w*3.1;
          vec3 axis=normalize(vec3(cos(angle),.04+.34*seed.w,sin(angle)));
          float reach=2.30+1.05*seed.z, travel=reach*t*(1.4-.4*t);
          body=min(travel,.18+.08*seed.z);
          trail=min(travel-body,.30+.13*seed.w)*(1.-.48*t);
          float back=(1.-uv.y)*(body+trail);
          vec3 point=hit.xyz+blastScale*(vec3(0.,.18,0.)+axis*(travel-back));
          vec4 eye=modelViewMatrix*vec4(point,1.);
          vec3 dir=mat3(modelViewMatrix)*axis;
          vec2 tangent=dir.xy-dir.z*eye.xy/eye.z;
          eye.xy+=position.x*.040*blastScale*vec2(-tangent.y,tangent.x)/max(length(tangent),.001);
          gl_Position=projectionMatrix*eye;
          needleUV=vec2(position.x*.040,back);
          opacity=1.-smoothstep(.37,1.,t);
          steel=vec3(.27,.31,.35)*daylight.ambient+vec3(.30,.33,.36)*daylight.direct
            +vec3(.58,.44,.29)*exp(-5.*t);
        }`,
      fragmentShader:`
        varying vec2 needleUV;
        varying float body, trail, opacity;
        varying vec3 steel;
        void main(){
          // Back measures from the outward-facing point toward the fading tail.
          float back=needleUV.y, tail=clamp((back-body)/max(.001,trail),0.,1.);
          float radius=mix(.010,.014,smoothstep(.24,1.,back/max(.001,body)))
            *smoothstep(0.,.072,back)*(1.-tail);
          float pixel=max(.001,fwidth(needleUV.x));
          float edge=abs(needleUV.x);
          float coverage=clamp((radius+.5*pixel-edge)/pixel,0.,min(1.,2.*radius/pixel));
          float opacityTail=1.-smoothstep(body-.012,body+trail,back);
          float alpha=opacity*coverage*opacityTail;
          if(alpha<.012)discard;
          vec3 highlight=steel*(1.+.62*(1.-smoothstep(0.,.010,edge)));
          gl_FragColor=vec4(highlight,alpha);
        }`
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
    this.nails.visible = time-this.lastBirth < needleLife;
  }
}
