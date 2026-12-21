import * as T from "three";
import { beastBind } from "./creatureSculpt";
import { dayNight, daylightShader } from "./dayNight";
import { jackalForm, monkeyForm, vultureForm } from "./bestiary";

type Point = [number, number, number];
type Piece = { node: T.Group; tip: Point; side: number };
type Sample = { p: T.Vector3; radius: number; tint: number };
const templates = new Map<string, Sample[]>();
// Match the prevailing breeze over the grass and ponds.
const wind = new T.Vector2(.14,-.08).normalize();

// Small overlapping beads describe a continuous bone. Baking these paths
// once in joint space lets a cut carry its own portion of the skeleton.
function anatomy(form: number, kind: string, tip: Point) {
  const key = [form, kind, ...tip].join("/");
  const cached = templates.get(key);
  if (cached) return cached;
  const samples: Sample[] = [];
  const bead = (p: Point, radius: number, tint = 1) =>
    samples.push({ p: new T.Vector3(...p), radius, tint });
  const path = (a: Point, b: Point, r: number, end = r, tint = 1) => {
    const start = new T.Vector3(...a), to = new T.Vector3(...b);
    const steps = Math.max(1, Math.ceil(start.distanceTo(to) / (.85 * Math.min(r, end))));
    for (let i = 0; i < steps; i++)
      samples.push({ p: start.clone().lerp(to, i/steps), radius: T.MathUtils.lerp(r,end,i/steps), tint });
  };
  const { shoulder, chest, neck, pelvis, nose } = beastBind[form];
  const origin: Point = [0,0,0];
  const sides = [-1,1];
  if (kind === "spine") {
    const width = shoulder*.78;
    const back = (t:number) => .18*Math.sin(Math.PI*t)+nose*t*t*t*t;
    const spine = (t:number):Point => [0,neck*t,back(t)];
    for (let i=0; i<11; i++) {
      const t = i/11;
      path(spine(t),spine((i+1)/11),.039,.045,.64);
      bead([0,neck*t,back(t)+.013],.056,.94);
      path([0,neck*t,back(t)],[0,neck*t+.038,back(t)+.093],.033,.019,.70);
    }
    for (const s of sides) {
      // Clavicles and six swept pairs of ribs, open below the sternum.
      path([0,chest-.035,-.09],[s*shoulder,chest,0],.036,.047);
      for (let i=0; i<6; i++) {
        const t = i/5, y = chest*(.36+.57*t);
        const r = width*(.60+.40*Math.sin(.18+2.2*t));
        const depth = Math.min(.25,r*.69), z=back(y/neck);
        let prev: Point = [0,y,z];
        for (let j=1; j<=10; j++) {
          const a = j*(2.25+.83*t)/10;
          const next: Point = [s*r*Math.sin(a), y-.079*Math.sin(a), z-depth*(1-Math.cos(a))];
          path(prev,next,.019+.007*t,.018+.007*t,.85+.14*Math.sin(a));
          prev=next;
        }
      }
    }
  } else if (kind === "hip") {
    path([-pelvis,0,0],[pelvis,0,0],.058);
    for (const s of sides) {
      path([s*pelvis,0,0],[s*pelvis*1.2,.12,.045],.063,.087);
      path([s*pelvis*1.2,.12,.045],[0,.12,0],.075,.044);
    }
  } else if (kind === "head") {
    const r = form===0 ? .268 : form===vultureForm ? .13 : .163;
    const length = form===1 ? .82 : form===monkeyForm ? .19 : form===jackalForm || form===0 ? .47 : .34;
    bead([0,1.13*r,0],r,.88);
    path([0,1.47*r,-.55*r],[0,.41*r,-length],r*.47,r*.28,.85);
    for (const s of sides) {
      bead([s*r*.62,r*1.17,-.80*r],r*.36,.035);
      path([0,r*1.7,-.64*r],[s*r*.98,r*1.45,-.63*r],r*.23,r*.17);
      path([s*r*.97,r*1.45,-.63*r],[s*r*.88,r*.69,-.67*r],r*.12,r*.16);
      path([s*r*.88,r*.69,-.67*r],[s*r*.27,.07,-length],r*.24,.029);
      for (let j=0; j<5; j++) bead([s*r*(.24+j*.11),.05,-length+j*.044],.023,.92);
      if (form===0) {
        const horn:Point[] = [[.17,.42,-.095],[.35,.37,-.11],[.51,.35,-.14],[.64,.46,-.11],
          [.68,.59,-.13],[.64,.71,-.21],[.55,.78,-.31],[.51,.8,-.39]];
        for (const p of horn) p[0]*=s;
        for (let j=1; j<horn.length; j++) path(horn[j-1],horn[j],.138-.016*j,.122-.016*j,.77-.06*j);
      } else if (form===2) {
        path([s*.1,.21,0],[s*.21,.36,.06],.084,.055,.82);
        path([s*.21,.36,.06],[s*.225,.61,.23],.055,.015,.71);
      }
    }
  } else if (kind==="jaw") {
    for (const s of sides) path([s*.088,0,0],[s*.036,tip[1],tip[2]],.023,.018,.76);
  } else if (kind==="neck" || kind==="tail") {
    const r = kind==="neck" ? .046 : .027;
    path(origin,tip,r,r*.8,.77);
    for (const t of [.08,.36,.64,.92]) bead([tip[0]*t,tip[1]*t,tip[2]*t],r*1.24);
  } else if (kind!=="ear") {
    const major = ["arm","thigh","shin","forearm"].includes(kind);
    const r = major ? (kind==="thigh" ? .049 : .035) : .022;
    const curve:Point = [tip[0]*.46+.017,tip[1]*.46,tip[2]*.46-.022];
    path(origin,curve,r*1.12,r*.78);
    path(curve,tip,r*.78,r*.98);
    for (const s of sides) {
      bead([s*r*.74,0,0],r*1.23,.88);
      bead([tip[0]+s*r*.71,tip[1],tip[2]],r*1.19,.94);
      if (kind==="foot" || kind==="hand")
        path(origin,[tip[0]+s*.069,tip[1],tip[2]],.018);
    }
    if (kind==="forearm" || kind==="shin")
      path([.054,0,0],[tip[0]+.043,tip[1],tip[2]],.017);
  }
  templates.set(key,samples);
  return samples;
}

function skeleton(form: number, pieces: Piece[], floor: number) {
  const geometry = new T.InstancedBufferGeometry();
  geometry.setAttribute("position",new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  geometry.setIndex([0,1,2,0,2,3]);
  const centers: number[] = [], grains: number[] = [];
  const point = new T.Vector3();
  let left=Infinity, right=-Infinity;
  for (const { node, tip, side } of pieces) {
    const material = (node.children[0] as T.Mesh<T.BufferGeometry,T.ShaderMaterial>).material;
    const plane: T.Vector4 | undefined = side ? material.uniforms.cutPlane.value : undefined;
    const scale = node.matrixWorld.getMaxScaleOnAxis();
    for (const { p, radius, tint } of anatomy(form,node.name.split("-")[0],tip)) {
      if (plane && plane.x*p.x+plane.y*p.y+plane.z*p.z+plane.w<0) continue;
      point.copy(p).applyMatrix4(node.matrixWorld);
      const r = scale*radius;
      // A settled paw may have rolled just under the floor.
      point.y = Math.max(floor+r*.6,point.y);
      centers.push(point.x,point.y,point.z);
      grains.push(r,tint,Math.random());
      const downwind = point.x*wind.x+point.z*wind.y;
      left=Math.min(left,downwind);
      right=Math.max(right,downwind);
    }
  }
  // A few broad, very low opacity footprints keep the bones grounded on
  // the blood film after the costlier articulated shadow has retired.
  const count=grains.length;
  for (let i=0; i<count; i+=12) {
    centers.push(centers[i],centers[i+1],centers[i+2]);
    grains.push(-grains[i],0,grains[i+2]);
  }
  // Sparse powder follows the same departing grains. Draw it last so a
  // translucent wisp cannot obscure a solid fragment still at rest.
  for (let i=0; i<count; i+=42) {
    centers.push(centers[i],centers[i+1],centers[i+2]);
    grains.push(grains[i],-1,grains[i+2]);
  }
  geometry.instanceCount=grains.length/3;
  geometry.setAttribute("rest",new T.InstancedBufferAttribute(new Float32Array(centers),3));
  geometry.setAttribute("grain",new T.InstancedBufferAttribute(new Float32Array(grains),3));
  const bounds = new T.Box3().setFromBufferAttribute(geometry.getAttribute("rest") as T.InstancedBufferAttribute);
  // Cover the maximum gust displacement without updating bounds per frame.
  bounds.min.add(new T.Vector3(-1,0,-6));
  bounds.max.add(new T.Vector3(8,4,2));
  geometry.boundingSphere=bounds.getBoundingSphere(new T.Sphere());
  const material = new T.ShaderMaterial({
    uniforms: {
      daylight: dayNight.uniform, age: {value:0}, floorY:{value:floor},
      wind: {value:wind}, span: {value:new T.Vector2(left,Math.max(.2,right-left))},
    },
    transparent:true,
    vertexShader: /* glsl */`
      ${daylightShader}
      attribute vec3 rest,grain;
      uniform float age,floorY;
      uniform vec2 span,wind;
      varying vec2 uvBone;
      varying vec4 grainInfo;
      varying vec3 centerView;
      void main() {
        // The gust reaches the windward side first.
        vec2 crosswind=vec2(-wind.y,wind.x);
        float seed=grain.z, jitter=fract(37.12*seed), ripple=fract(9.7*seed);
        float across=(dot(rest.xz,wind)-span.x)/span.y;
        float t=max(0.,age-7.65-1.45*across-.45*seed);
        float flight=t/(1.3+.98*jitter);
        if(flight>=1. || (grain.y<0. && t==0.) || (grain.x<0. && t>=.45)) {
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        uvBone=position.xy;
        if(grain.x<0.) {
          float height=max(0.,rest.y-floorY)*.27;
          vec2 ground=rest.xz-.45*height*daylight.direction.xz;
          ground+=vec2(uvBone.x,-uvBone.y)*(.066-grain.x*1.5+height*.3);
          float shadow=.19*smoothstep(4.9,6.2,age)*(1.-smoothstep(0.,.45,t));
          grainInfo=vec4(-1.,0.,shadow,0.);
          centerView=(viewMatrix*vec4(ground.x,floorY,ground.y,1.)).xyz;
          gl_Position=projectionMatrix*vec4(centerView,1.);
          return;
        }
        float lift=smoothstep(0.,.42,t);
        vec3 p=rest;
        p.y-=max(0.,rest.y-floorY-grain.x)*.62*smoothstep(5.35,7.2,age);
        p.xz+=wind*(t*lift*(.95+1.18*seed)+.29*t*t);
        p.xz+=crosswind*(.20*sin(4.*t+rest.x*4.)+.78*(ripple-.5)*t)*lift;
        p.y+=lift*(.1+.28*ripple+.15*sin(5.*t+rest.z*3.))+t*(.24+.48*jitter);
        bool puff=grain.y<0.;
        float radius=puff ? (.09+.26*t)*lift : mix(grain.x,.007+.012*seed,lift);
        radius*=smoothstep(4.92,5.98,age)*(1.-.7*smoothstep(.52,1.,flight));
        float opacity=(1.-smoothstep(.22,1.,flight))*(puff ? .15*lift : 1.);
        grainInfo=vec4(radius,grain.y,opacity,lift);
        centerView=(viewMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*vec4(centerView+vec3(uvBone*radius,0.),1.);
      }
    `,
    fragmentShader: /* glsl */`
      ${daylightShader}
      varying vec2 uvBone;
      varying vec4 grainInfo;
      varying vec3 centerView;
      uniform mat4 projectionMatrix;
      void main() {
        float rr=dot(uvBone,uvBone);
        if(rr>1. || grainInfo.z<.003) discard;
        float z=sqrt(1.-rr);
        if(grainInfo.x<0.) {
          gl_FragDepth=gl_FragCoord.z;
          gl_FragColor=vec4(.035,.013,.01,z*z*z*z*grainInfo.z);
          return;
        }
        if(grainInfo.y<0.) {
          gl_FragDepth=gl_FragCoord.z;
          float wisps=.8+.2*sin(uvBone.x*13.+3.*sin(uvBone.y*7.));
          gl_FragColor=vec4(.83,.75,.62,wisps*z*z*z*z*grainInfo.z);
          return;
        }
        vec3 n=transpose(mat3(viewMatrix))*vec3(uvBone,z);
        vec3 pos=cameraPosition+transpose(mat3(viewMatrix))*centerView+n*grainInfo.x;
        vec3 m=sin(pos*15.+sin(pos.zxy*24.));
        float stain=dot(m,vec3(.2,.23,.19))+.08*sin(dot(pos,vec3(92.,126.,-71.)));
        float grit=fract(52.982*fract(dot(floor(pos*135.),vec3(.067,.0058,.037))));
        vec3 ivory=mix(vec3(.17,.048,.022),vec3(.53,.418,.27),smoothstep(-.36,.2,stain+.27*grit));
        float key=skyDiffuse(dot(n,daylight.direction));
        vec3 shade=ivory*grainInfo.y*(.07+.57*daylight.ambient+.43*key*daylight.direct)*(.38+.43*z+.28*grit);
        float opacity=grainInfo.z*smoothstep(.0,.45,z);
        vec4 clip=projectionMatrix*vec4(centerView+vec3(uvBone,z)*grainInfo.x,1.);
        gl_FragDepth=.5+.5*clip.z/clip.w;
        gl_FragColor=vec4(mix(shade,vec3(.69,.55,.37),.59*grainInfo.w),opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new T.Mesh(geometry,material);
  mesh.name="Bone dust";
  mesh.renderOrder=2;
  return mesh;
}

export class CorpseDecay {
  private bones?: ReturnType<typeof skeleton>;
  private progress=0;
  constructor(private form:number) {}

  private bind = (object:T.Object3D) => {
    if (!(object instanceof T.Mesh) || !object.material.uniforms?.decay) return;
    // LOD surfaces can share materials with living enemies. Scope the
    // uniform to one draw, preserving their existing fur callbacks.
    const before=object.onBeforeRender, after=object.onAfterRender;
    object.onBeforeRender=(...args)=>{
      before.call(object,...args);
      object.material.uniforms.decay.value=this.progress;
      object.material.uniformsNeedUpdate=true;
    };
    object.onAfterRender=(...args)=>{
      after.call(object,...args);
      object.material.uniforms.decay.value=0;
      object.material.uniformsNeedUpdate=true;
    };
  };

  update(age:number, remains:T.Group, pieces:Piece[], organs:{mesh:T.Mesh}[], floor:number) {
    if (!this.bones) {
      remains.updateWorldMatrix(true,true);
      remains.traverse(this.bind);
      for (const organ of organs) this.bind(organ.mesh);
      this.bones=skeleton(this.form,pieces,floor);
      remains.add(this.bones);
    }
    const previous=this.progress;
    this.progress=Math.min(1,(age-4)/2.7);
    this.bones.material.uniforms.age.value=age;
    this.bones.visible=age>=4.9;
    if (previous<1 && this.progress===1) {
      for (const piece of pieces) piece.node.visible=false;
      for (const organ of organs) organ.mesh.visible=false;
    }
  }

  dispose() {
    this.bones?.geometry.dispose();
    this.bones?.material.dispose();
    this.bones?.removeFromParent();
  }
}
