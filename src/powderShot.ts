import * as T from "three";

// One reusable muzzle burst. Quads are expanded in eye space, with the
// furthest smoke expanding later as powder gases roll out of the barrel.
function discharge(age:T.IUniform<number>){
  const geometry=new T.PlaneGeometry(2,2);
  const material=new T.ShaderMaterial({
    uniforms:{age}, transparent:true,depthWrite:false,
    vertexShader:`
      uniform float age;
      varying vec2 p;
      varying float fade,seed,flash;
      void main(){
        float i=float(gl_InstanceID);
        seed=fract(i*.618034);
        flash=step(16.,i);
        float t=max(0.,age-.06*seed);
        float surge=1.-exp(-8.*t);
        float a=i*2.4;
        float end=1.15+.58*fract(i*.357);
        float radius=(.072+.35*surge+.23*t)*(.76+.46*fract(i*.431));
        vec3 offset=vec3(.33*sin(a)*surge+.32*t*t,
          (.06+.31*cos(a))*surge+(.18+.43*seed)*t,-(.12+1.38*seed)*surge);
        fade=(1.-smoothstep(.24,end,t))*.88;
        if(flash>.5){
          offset=vec3(0.,0.,-.1-.15*(i-16.));
          radius=(.34+.16*sin(i*4.))*(1.+age*5.);
          fade=1.-smoothstep(.018,.115,age);
        }
        p=position.xy;
        vec4 eye=modelViewMatrix*vec4(offset,1.);
        eye.xy+=radius*p;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform float age;
      varying vec2 p;
      varying float fade,seed,flash;
      float hash(vec2 a){
        vec3 q=fract(a.xyx*.1031);q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        if(fade<.004)discard;
        vec2 q=p*2.3+seed*64.+vec2(.24,-.63)*age;
        float n=noise(q)*.55+noise(2.3*q+age)*.29+noise(5.7*q)*.16;
        float density=1.-length(p)+.92*(n-.48);
        float alpha=smoothstep(.0,.55,density)*fade*(1.-smoothstep(.72,1.,length(p)));
        vec3 soot=mix(vec3(.002,.002,.003),vec3(.069,.064,.058),
          smoothstep(.24,.88,n)*(1.-smoothstep(.19,.90,density)));
        vec3 flame=mix(vec3(1.,.18,.012),vec3(2.6,2.2,1.5),smoothstep(.34,.80,density));
        gl_FragColor=vec4(mix(soot,flame,flash),alpha);
      }`
  });
  return new T.InstancedMesh(geometry,material,19);
}

// A narrow tracer with three unfurling ribbons of disturbed air. Their
// ages are local to the passing shot, so the wake never leads the ball.
function wake(age:T.IUniform<number>,span:T.IUniform<number>,speed:number){
  return new T.InstancedMesh(new T.PlaneGeometry(2,2,128,1),new T.ShaderMaterial({
    uniforms:{age,span,speed:{value:speed}},side:T.DoubleSide,transparent:true,
    blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      uniform float age,span,speed;
      varying float edge,alpha,core,tip;
      void main(){
        float i=float(gl_InstanceID);
        core=1.-step(.5,i);
        float d=uv.x*min(span,age*speed);
        float t=max(0.,age-d/speed);
        float a=5.2*d+2.094*i-7.*t;
        float radius=(.05+.25*(1.-exp(-9.*t)))*smoothstep(.0,1.,d)*(1.-core);
        vec3 world=vec3(radius*cos(a),radius*sin(a),-d);
        vec4 eye=modelViewMatrix*vec4(world,1.);
        vec2 axis=(modelViewMatrix*vec4(0.,0.,-1.,0.)).xy;
        edge=position.y;
        tip=1.-smoothstep(.0,.017,t);
        float width=mix(.022+.038*t,.028+.05*tip,core);
        eye.xy+=edge*width*normalize(vec2(-axis.y,axis.x)+vec2(.00001));
        gl_Position=projectionMatrix*eye;
        alpha=mix(.43*(1.-smoothstep(.038,.43,t))*(.67+.33*sin(a*.61+i)),
          (.61+tip)*(1.-smoothstep(0.,.26,t)),core);
      }`,
    fragmentShader:`
      varying float edge,alpha,core,tip;
      void main(){
        vec3 tone=mix(vec3(.63,.82,.94),vec3(1.,.85,.58)+tip,core);
        gl_FragColor=vec4(tone,alpha*(1.-smoothstep(.04,1.,abs(edge))));
      }`
  }),4);
}

export class PowderShot {
  readonly root=new T.Group();
  private readonly age={value:0};
  private readonly span={value:0};
  private readonly trail;
  private born=0;
  constructor(speed:number){
    const smoke=discharge(this.age);
    this.trail=wake(this.age,this.span,speed);
    smoke.frustumCulled=this.trail.frustumCulled=false;
    smoke.renderOrder=7;this.trail.renderOrder=8;
    this.root.add(smoke,this.trail);
    this.root.visible=false;
  }
  start(now:number,origin:T.Vector3,direction:T.Vector3,limit:number){
    this.root.position.copy(origin);
    this.root.rotation.set(Math.atan(direction.y),Math.atan2(-direction.x,-direction.z),0,"YXZ");
    this.span.value=limit*direction.length();
    this.born=now;
    this.root.visible=true;
    this.update(now);
  }
  update(now:number){
    this.age.value=now-this.born;
    this.trail.visible=this.age.value<.68;
    this.root.visible=this.age.value<1.8;
  }
}
