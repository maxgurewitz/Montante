import * as T from "three";
import { fairyFace } from "./fairyFace";

type Point=[number,number,number];
type Section=[number,number,number,number]; // height, half width, front Z, back Z
type Knot=[number,number,number,number]; // XYZ, radius
type Paint=number | ((angle:number,t:number)=>number);
export type FairyLimbs={side:number;shoulder:T.Group;elbow:T.Group;hip:T.Group;knee:T.Group;foot:T.Group};
const tau=Math.PI*2, {sin,cos,pow,exp,abs}=Math;
const {smoothstep,lerp}=T.MathUtils;
const skin=0xefaf89, rose=0xcc7766, blue=0x3575b4, deep=0x193460, silk=0x97e2fb, gold=0xe7b671;
const tint=new T.Color(),other=new T.Color();
const mix=(a:number,b:number,t:number)=>tint.setHex(a).lerp(other.setHex(b),t).getHex();

function spline(knots:Knot[],t:number):Knot {
  const last=knots.length-1, index=Math.min(last-1,Math.floor(t*last)), u=t*last-index;
  const a=knots[Math.max(0,index-1)],b=knots[index],c=knots[index+1],d=knots[Math.min(last,index+2)];
  const component=(i:number)=>b[i]+.5*u*(c[i]-a[i]+u*(2*a[i]-5*b[i]+4*c[i]-d[i]+u*(3*(b[i]-c[i])+d[i]-a[i])));
  return [component(0),component(1),component(2),component(3)];
}

// Model coordinates are thousandths of a local unit. Each ring shares its seam
// normals. A second joint weight blends continuously over elbows and knees.
class Surface {
  private xyz:number[]=[];
  private rgb:number[]=[];
  private faces:number[]=[];
  private distant:number[]=[];
  private skinning:number[]=[];
  private tex:number[]=[];
  private frames:T.Matrix4[]=[];
  private bend=0;
  bind(bone:T.Group,child?:T.Group) {
    this.frames.push(bone.matrixWorld);
    this.bend=child ? -child.position.y*1000 : 0;
  }
  portrait=false;

  grid(cols:number,rows:number,point:(angle:number,t:number)=>Point,paint:Paint) {
    const start=this.xyz.length/3;
    for(let j=0;j<=rows;j++)for(let i=0;i<cols;i++){
      const a=i*tau/cols, t=j/rows, [x,y,z]=point(a,t);
      this.xyz.push(x*.001,y*.001,z*.001);
      const color=tint.setHex(typeof paint==="number" ? paint : paint(a,t));
      this.rgb.push(color.r,color.g,color.b);
      this.skinning.push(this.frames.length-1,this.bend*.001,this.bend ? smoothstep(-y,this.bend-11,this.bend+11) : 0);
      this.tex.push(x/100+.5,y/100,this.portrait?smoothstep(cos(a),.04,.39):0);
    }
    // Reuse the same vertices and weights at normal gameplay distance.
    // Keep the first and last ring of every surface to avoid broken seams.
    const connect=(indices:number[],u:number,v:number)=>{
      for(let j=0;j<rows;j+=v)for(let i=0;i<cols;i+=u){
        const l=start+j*cols+i,r=l-i+(i+u)%cols,step=cols*Math.min(v,rows-j);
        indices.push(l,r,l+step,r,r+step,l+step);
      }
    };
    connect(this.faces,1,1);
    connect(this.distant,cols>=40?4:2,this.portrait?5:rows>=9?3:2);
  }

  form(rings:Section[],paint:Paint,cols=16,steps=2,sculpt?:(p:Point,a:number,t:number)=>void) {
    this.grid(cols,(rings.length-1)*steps,(a,t)=>{
      const [y,rx,front,back]=spline(rings,t);
      const p:Point=[rx*sin(a),y,lerp(front,back,.5-.5*cos(a))];
      sculpt?.(p,a,t);
      return p;
    },paint);
  }

  oval([x,y,z]:Point,[w,h,d]:Point,paint:Paint,cols=10) {
    this.grid(cols,8,(a,t)=>{
      const v=Math.PI*(t-.5);
      return [x+w*sin(a)*cos(v),y+h*sin(v),z-d*cos(a)*cos(v)];
    },paint);
  }

  // The broad axis of a lock follows the scalp, with a fine edge in profile.
  sweep(knots:Knot[],paint:Paint,flat=1,out:Point=[0,0,-1],cols=6,steps=3) {
    const guide=new T.Vector3(...out),across=new T.Vector3(),normal=new T.Vector3(),axis=new T.Vector3();
    let row=-1,center:Knot;
    this.grid(cols,(knots.length-1)*steps,(a,t)=>{
      if(t!==row) {
        row=t;center=spline(knots,t);
        const l=spline(knots,Math.max(0,t-.001)),r=spline(knots,Math.min(1,t+.001));
        axis.set(r[0]-l[0],r[1]-l[1],r[2]-l[2]).normalize();
        across.crossVectors(axis,guide);
        if(across.lengthSq()<1e-6)across.set(1,0,0);
        across.normalize();
        normal.crossVectors(across,axis);
      }
      const [x,y,z,r]=center, u=r*sin(a), v=r*flat*cos(a);
      return [x+across.x*u+normal.x*v,y+across.y*u+normal.y*v,z+across.z*u+normal.z*v];
    },paint);
  }

  finish(){
    const frames=this.frames;
    const geo=new T.BufferGeometry();
    geo.setAttribute("position",new T.Float32BufferAttribute(this.xyz,3));
    geo.setAttribute("color",new T.Float32BufferAttribute(this.rgb,3));
    geo.setAttribute("binding",new T.Float32BufferAttribute(this.skinning,3));
    geo.setAttribute("portrait",new T.Float32BufferAttribute(this.tex,3));
    const detailCount=this.faces.length, distantCount=this.distant.length;
    geo.setIndex(this.faces);
    geo.computeVertexNormals();
    geo.setIndex(this.faces.concat(this.distant));
    geo.setDrawRange(0,detailCount);
    const material=new T.ShaderMaterial({
      vertexColors:true,side:T.DoubleSide,
      uniforms:{joints:{value:frames},face:{value:fairyFace()},blink:{value:0}},
      vertexShader:`
        uniform mat4 joints[${frames.length}];
        attribute vec3 binding,portrait;
        varying vec3 albedo,chart,vNormal,eye;
        void main(){
          int joint=int(binding.x);
          mat4 bone=joints[joint];
          vec4 p=bone*vec4(position,1.);
          vec3 n=mat3(bone)*normal;
          if(binding.z>0.){
            mat4 next=joints[joint+1];
            p=mix(p,next*vec4(position+vec3(0.,binding.y,0.),1.),binding.z);
            n=mix(n,mat3(next)*normal,binding.z);
          }
          albedo=color;
          chart=portrait;
          eye=-(modelViewMatrix*p).xyz;
          vNormal=normalMatrix*n;
          gl_Position=projectionMatrix*vec4(-eye,1.);
        }`,
      fragmentShader:`
        uniform sampler2D face;
        uniform float blink;
        varying vec3 albedo,chart,vNormal,eye;
        void main(){
          vec3 n=normalize(vNormal)*(gl_FrontFacing?1.:-1.);
          vec3 v=normalize(eye);
          vec2 uv=vec2(.5*chart.x,chart.y);
          // Lower the upper lid over the iris rather than fading out the pupils.
          vec3 openEye=texture2D(face,uv).rgb;
          vec3 shutEye=texture2D(face,uv+vec2(.5,0.)).rgb;
          float u=(abs(chart.x-.5)-.163)/.105;
          float edge=mix(.576-.068*u*u,.468+.038*u*u,blink);
          float lid=smoothstep(edge-.005,edge+.005,chart.y);
          float closing=smoothstep(0.,.15,blink);
          vec3 skin=mix(openEye,shutEye,closing*max(lid,smoothstep(.86,1.,blink)));
          float lashes=(1.-smoothstep(.003,.014,abs(chart.y-edge)))*(1.-smoothstep(.78,1.,abs(u)));
          skin=mix(skin,vec3(.035,.014,.02),closing*(1.-smoothstep(.78,1.,blink))*lashes);
          vec3 pigment=mix(albedo,skin,chart.z);
          // The companion has her own cool edge light even in moonless scenes.
          vec3 light=normalize(vec3(.47,.78,.62));
          float diffuse=max(0.,dot(light,n)*.78+.22);
          float rim=pow(1.-clamp(dot(n,v),0.,1.),3.);
          float glint=pow(max(0.,dot(n,normalize(v+light))),32.);
          vec3 lit=pigment*(vec3(.48,.52,.64)+vec3(.79,.76,.71)*diffuse)
                  + vec3(.10,.26,.49)*rim+vec3(.052,.054,.062)*glint;
          gl_FragColor=vec4(lit,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mesh=new T.Mesh(geo,material);
    mesh.name="Fairy";
    mesh.frustumCulled=false;
    const viewPosition=new T.Vector3();
    mesh.onBeforeRender=(_renderer,_scene,camera)=>{
      viewPosition.setFromMatrixPosition(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const close=-viewPosition.z<camera.projectionMatrix.elements[5]*1.4;
      if(close)geo.setDrawRange(0,detailCount);
      else geo.setDrawRange(detailCount,distantCount);
    };
    return mesh;
  }
}

function sculptHead(m:Surface) {
  const bell=(x:number,y:number,rx:number,ry:number)=>exp(-((x/rx)**2+(y/ry)**2));
  m.portrait=true;
  m.form([[3,.2,-23,-22],[5,10,-28,-14],[11,19,-31,-4],[20,27,-33,12],
    [34,34,-34,27],[45,37,-34,35],[56,37.5,-34.5,40],[69,36,-33,39],
    [81,31,-27,35],[91,22,-17,28],[97,.1,4,5]],skin,80,6,(p,a)=>{
    const x=abs(p[0]),y=p[1],f=smoothstep(cos(a),0,.55);
    // A continuous profile from brow to nose tip, cheek planes, lips and chin.
    const eye=bell(x-15.7,y-50,10,5.5);
    p[2]-=f*(3*bell(x-19,y-40,12,10)+2*bell(x-17,y-60,11,5)
      -3.1*bell(x-16,y-51,13,9)+3*eye+4*bell(x,y-46,4.7,14)
      +7.7*bell(x,y-36,5.5,5)+2.9*bell(x-4.4,y-33,3,2.7)
      +2.3*bell(x,y-24,10,2.5)+2.4*bell(x,y-20,8,2.6)+1.8*bell(x,y-12,9,5));
  });
  m.portrait=false;
  for(const s of [-1,1]){
    const ear:Knot[]=[[33*s,40,1,4],[39*s,46,2,8],[47*s,53,4,6.4],[54*s,60,6,3],[59*s,68,8,.05]];
    m.sweep(ear,(a,t)=>mix(skin,rose,.18+.60*pow(Math.max(0,cos(a)),5)*sin(Math.PI*t)),.43,[0,0,-1],12);
    m.sweep([[37*s,44,-.5,1],[39*s,53,.3,1.7],[49*s,59,3,1.3],[58*s,67,7,.1]],skin);
    m.oval([39*s,39,0],[2.2,2.2,2.2],gold);
    m.sweep([[39*s,38,0,.1],[39*s,33,0,2.1],[39*s,31,0,1.25],[39*s,30,0,.05]],silk);
  }
}


function pixieCut(m:Surface){
  const chestnut=0x63382e, low=0x341e27, high=0xb7663a;
  // Smooth undercut down to the nape. Locks turn outward beyond the hairline.
  const cap=(a:number,t:number,extra=0):Point=>{
    const edge=1.85-.59*cos(a)-.19*cos(a)**2+.08*sin(3*a);
    const arc=edge*t, r=sin(arc);
    return [42*sin(a)*r-5*(1-t),55+51*cos(arc),5-(43+extra)*cos(a)*r];
  };
  m.grid(48,14,(a,t)=>cap(a,t),(a,t)=>mix(chestnut,low,t*(.7+.24*cos(17*a))));
  function lock(knots:Knot[],out:Point,accent=0){
    const body=mix(chestnut,high,accent);
    m.sweep(knots,(a,t)=>mix(low,body,.16+.8*Math.max(0,cos(a))*sin(.4+t*2.6)),.38,out,10);
  }
  for(let i=0;i<19;i++){
    const b=.86+(tau-1.72)*i/18, side=b<Math.PI?1:-1;
    const path:Knot[]=[];
    for(const [t,w] of [[.035,.28],[.39,6.3],[.68,9.6],[.94,8.1],[1.14,.12]]){
      const a=b+side*(.81-t)*.52+.12*sin(3*t+i*.8), [x,y,z]=cap(a,t,1);
      path.push([x+(t>1?4:1)*sin(a),y+(t>1?6*sin(i*5):0),z+(t>1?4:0),w]);
    }
    lock(path,[sin(b),.21,-cos(b)],.09+.15*cos(3*b)**2);
  }
  // Asymmetric fringe swept from one temple across the forehead.
  const fringe:Knot[][]=[
    [[-24,83,-23,3],[-7,95,-22,10],[16,91,-25,10],[32,77,-23,8],[44,65,-12,.16]],
    [[-24,82,-25,4],[-5,85,-32,10],[16,77,-35,11],[29,68,-28,6],[43,59,-17,.1]],
    [[-24,83,-22,4],[-11,76,-36,7],[7,68,-38,6],[19,64,-34,3],[26,61,-29,.05]],
    [[-23,83,-26,2],[-21,74,-33,5],[-14,69,-36,4],[-7,62,-37,.1]],
    [[-19,85,-22,6],[-31,80,-25,9],[-38,66,-19,6],[-44,59,-15,.05]],
    [[-24,77,-22,4],[-32,68,-25,7],[-36,53,-19,4],[-34,39,-12,.07]],
    [[27,78,-23,4],[35,69,-21,7],[38,55,-14,5],[35,42,-10,.04]],
  ];
  for(const [i,knots] of fringe.entries()){
    lock(knots,[0,.18,-1],.16+(i%3)*.1);
    const thread:Knot[]=knots.map(([x,y,z,w])=>[x,y+.25*w,z-w*.38-.32,w*.043]);
    m.sweep(thread,mix(high,chestnut,i%2*.42),.55);
  }
  for(const s of [-1,1]){
    lock([[34*s,76,-17,2],[41*s,63,-10,5.5],[42*s,55,-6,3],[43*s,49,-9,.1]],[s,0,-.7],.29);
    lock([[31*s,48,22,5],[36*s,36,16,7],[38*s,26,16,5],[45*s,20,17,.01]],[s,0,.52],.2);
    m.sweep([[s*32,69,-27,.25],[s*36,58,-21,.77],[s*34,48,-19,.56],[s*32,42,-18,.04]],0x5c3224);
  }
  // A spray of little gilt leaves around a pale blue stone.
  for(const [x,y,z] of [[-24,88,-27],[-40,85,-22],[-43,71,-21]]){
    m.sweep([[-34,74,-30,1],[(x-34)/2,(y+74)/2,(z-30)/2-2,2.7],[x,y,z,.08]],gold,.52);
  }
  m.oval([-34,75,-30],[4.2,4.8,3.7],0xffcf85);
  m.oval([-34,75,-32],[3.2,3.6,2.8],silk);
}

function gown(m:Surface){
  const notch=(a:number)=>14*pow(Math.max(0,cos(a)),3);
  m.form([[111,38,-20,20],[114,29,-18,17],[118,16,-13,13],
    [123,13,-11,12],[136,12,-12,12],[150,14,-15,13]],
    (a,t)=>mix(0xd48869,skin,.5+.45*sin(t*Math.PI)),40,3,
    (p,a,t)=>{p[1]-=notch(a)*pow(1-t,4);});
  m.form([[24,29,-22,21],[30,29,-23,23],[53,33,-27,23],[78,43,-34,27],
    [91,46,-33,27],[103,47,-26,25],[111,38,-20,20]],
    (a,t)=>mix(deep,blue,.12+.72*t+.09*cos(6*a)),40,3,
    (p,a,t)=>{p[1]-=pow(t,4)*notch(a);});
  m.grid(40,3,(a,t)=>[sin(a)*(38.2+4*t),111-3*t-notch(a)*(1-.22*t),-cos(a)*(20.3+3*t)],gold);
  for(const s of [-1,1]){
    m.sweep([[s*13,28,-21.7,1],[s*18,59,-25.4,1.3],[s*25,86,-28,1.5],[s*42,107,-13,.3]],0x65accc);
    m.sweep([[0,93,-29,1],[s*19,100,-23.5,3.5],[s*36,107,-14,4.5],[s*45,112,2,2]],silk,.55);
    m.sweep([[0,94,-30,1.3],[s*19,102,-24.2,1.2],[s*36,109,-14,.95],[s*45,113,2,.2]],gold);
    m.sweep([[s*14,29,-21,1.4],[s*9,34,-24,3.7],[0,42,-25,.1]],silk,.44);
  }
  m.oval([0,94,-29],[4.8,6.7,2.7],gold);
  m.oval([0,94,-31],[3.6,5.1,2.4],0x6ef3ff);
  m.form([[20,33,-26,30],[25,33,-26,30],[31,31,-25,26],[33,30,-24,25]],(a,t)=>t<.25||t>.78 ? gold:deep,32,3);
  m.oval([0,27,-26],[5.4,6.7,2.6],gold);
  m.oval([0,27,-28],[3.8,5,2],0x56cde7);
}

function skirt(m:Surface){
  // Vary the length and depth of each fluted petal. The brighter overskirt
  // opens along the long folds of a darker, slightly trailing underskirt.
  for(const top of [false,true]){
    m.grid(80,24,(a,t)=>{
      const fold=cos(a*8+t*.7),petal=pow(.5+.5*fold,.54);
      const drop=top ? 60+34*petal : 117+12*petal;
      const r=pow(t,1.35)*(1+.078*fold)*(top?1.04:.97);
      const w=(top?32:31)+(top?47:58)*r;
      const d=(top?26:25)+(top?39:47)*r;
      return [sin(a)*w,1-t*drop+12*t*t*cos(a),-cos(a)*d+t*9];
    },(a,t)=>{
      const ridge=.5+.5*cos(a*8+t*.7);
      if(t>.99)return top ? 0xe8bc79 : silk;
      if(t>.942)return top ? 0x386997 : 0x4083ae;
      if(t>.90&&!top)return 0xb2e4eb;
      return top ? mix(0x214079,0x60b9ec,(.08+.92*ridge)*(.38+.62*t)) :
        mix(0x142247,0x327cc4,(.18+.82*ridge)*(.30+.7*t));
    });
  }
}

function arm(m:Surface,{side:s,shoulder,elbow}:FairyLimbs){
  m.bind(shoulder,elbow);
  m.form([[-26,12,-13,13],[-22,15,-15,15],[-12,18,-18,18],[1,17,-16,16],[9,12,-11,12],[12,1,-1,1]],
    (a,t)=>t<.12?gold:mix(blue,silk,t*.36+.13*cos(7*a)),20);
  m.form([[-121,5,-6,2],[-112,5.4,-7,3],[-87,8.6,-9,7],[-74,9.2,-8,9],[-60,8.2,-7,9],
    [-45,9.7,-10,9],[-27,11.3,-12,11],[-12,12,-11,12]],(a,t)=>mix(skin,rose,.32*Math.exp(-((t-.57)**2)*120)),12);
  m.bind(elbow);
  m.form([[-71,5.7,-8.4,-1],[-67,8,-8,0],[-60,6.9,-8,2],[-54,5.3,-7,3]],skin,10);
  m.form([[-55,5.9,-8,4],[-52,6.8,-8.7,5],[-50,6.2,-8,4]],gold,12);
  for(let i=0;i<4;i++){
    const x=s*(i-1.5)*3.6,y=[-80,-81,-80,-77][i];
    m.sweep([[x,-67,-4.4,2.2],[x*1.06,-73,-5.4,1.83],[x*1.1,y+1,-8,1.35],[x*1.1,y,-9,.1]],skin,1,[0,0,-1],6,2);
  }
  m.sweep([[-s*4,-60,-4,2.8],[-s*9,-65,-7,2.3],[-s*11,-70,-10,1.4],[-s*11,-71,-10,.1]],skin);
}

function leg(m:Surface,{hip,knee,foot}:FairyLimbs){
  m.bind(hip,knee);
  m.form([[-193,7,-4,10],[-176,7.4,-4,11],[-147,12,-5,20],[-132,13,-6,21],
    [-115,11,-9,13],[-101,12,-14,11],[-82,13.7,-15,13],[-45,17.7,-19,17],[0,18,-19,18]],
    (a,t)=>mix(skin,rose,.37*exp(-((t-.62)**2)*110)),14);
  m.bind(knee);
  m.form([[-88,8,-5,11],[-85,8.6,-5.5,12],[-82,7.7,-5,11]],gold,14);
  m.bind(foot);
  m.sweep([[0,2,3,7.6],[0,-8,1,9.6],[0,-11,-14,8.2],[0,-13,-27,6],[0,-14,-32,.2]],skin,.94,[0,1,0],12);
  m.sweep([[0,-1,6,8.1],[0,-9,1,11.4],[0,-14,-13,9.4],[0,-13,-25,10.1],[0,-14,-35,5.3],[0,-14,-39,.1]],blue,.87,[0,1,0],14);
  for(const s of [-1,1])m.sweep([[s*7,1,2,1.4],[s*4,-3,-9,1.5],[-s*6,-8,-19,1.2]],silk);
  m.oval([0,-5,-25],[3.4,2.6,4.7],gold);
}

export function fairyModel(torso:T.Group,head:T.Group,waist:T.Group,limbs:FairyLimbs[]){
  const m=new Surface();
  m.bind(torso);
  gown(m);
  m.bind(head);
  sculptHead(m);
  pixieCut(m);
  m.bind(waist);
  skirt(m);
  for(const side of limbs){
    arm(m,side);
    leg(m,side);
  }
  return m.finish();
}
