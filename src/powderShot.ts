import * as T from "three";

const noise=`
      float hash(vec2 a){
        vec3 q=fract(a.xyx*.1031);q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
`;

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
      ${noise}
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

// A short bright streak chases the ball. The pressure wake behind it widens,
// drifts and breaks into wisps, timed to when the ball crossed each point.
// Neither may end in a hard edge: whoever walks away sees the trail from
// outside. A ball that something stopped leaves its trail up to there, and that
// end softens a moment later.
const wakeSeconds=.42;
function wake(age:T.IUniform<number>,span:T.IUniform<number>,tail:T.IUniform<number>,speed:number){
  return new T.Mesh(new T.PlaneGeometry(2,2,96,1),new T.ShaderMaterial({
    uniforms:{age,span,tail,speed:{value:speed}},side:T.DoubleSide,transparent:true,
    blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      uniform float age,span,tail,speed;
      varying float edge,t,tip,along,ends;
      void main(){
        float d=along=uv.x*min(span,age*speed);
        t=max(0.,age-d/speed);
        tip=1.-smoothstep(0.,.017,t);
        ends=smoothstep(0.,min(1.4,.4*span),d)*(1.-smoothstep(span-min(span,tail+2.2*span*t),span,d));
        vec3 drift=t*vec3(.34*sin(1.1*d)+.21*sin(2.7*d+1.),.30+.24*sin(1.7*d+2.),0.);
        vec4 eye=modelViewMatrix*vec4(drift.xy,-d,1.);
        vec2 axis=(modelViewMatrix*vec4(0.,0.,-1.,0.)).xy;
        edge=position.y*(.11+.08*tip+.62*t);
        eye.xy+=edge*normalize(vec2(-axis.y,axis.x)+vec2(.00001));
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying float edge,t,tip,along,ends;
      ${noise}
      void main(){
        float core=1.-smoothstep(0.,.029+.043*tip,abs(edge));
        float air=1.-smoothstep(0.,.11+.62*t,abs(edge));
        // The thin parts of the smoke go first.
        vec2 q=vec2(1.5*along,4.*edge+1.8*t);
        float wisps=.62*noise(q)+.38*noise(2.6*q+7.);
        float thinned=smoothstep(0.,.30,t);
        air*=mix(1.,smoothstep(.22+.36*thinned,.50+.36*thinned,wisps),thinned);
        float alpha=ends*(core*(.61+tip)*(1.-smoothstep(0.,.07,t))
                    +air*.19*(1.-smoothstep(.02,${wakeSeconds},t)));
        vec3 tone=mix(vec3(.63,.82,.94),vec3(1.,.85,.58)+tip,core);
        gl_FragColor=vec4(tone,alpha);
      }`
  }));
}

export class PowderShot {
  readonly root=new T.Group();
  private readonly age={value:0};
  private readonly span={value:0};
  // The last stretch, over which the trail fades out.
  private readonly tail={value:0};
  private readonly trail;
  private born=0;
  constructor(private readonly speed:number,private readonly range:number){
    const smoke=discharge(this.age);
    this.trail=wake(this.age,this.span,this.tail,speed);
    smoke.frustumCulled=this.trail.frustumCulled=false;
    smoke.renderOrder=7;this.trail.renderOrder=8;
    this.root.add(smoke,this.trail);
    this.root.visible=false;
  }
  start(now:number,origin:T.Vector3,direction:T.Vector3,limit:number){
    this.root.position.copy(origin);
    this.root.rotation.set(Math.atan(direction.y),Math.atan2(-direction.x,-direction.z),0,"YXZ");
    this.span.value=limit*direction.length();
    const stopped=limit<this.range-.01;
    this.tail.value=this.span.value*(stopped ? .04 : .45);
    this.born=now;
    this.root.visible=true;
    this.update(now);
  }
  update(now:number){
    this.age.value=now-this.born;
    this.trail.visible=this.age.value<this.span.value/this.speed+wakeSeconds;
    this.root.visible=this.age.value<1.8;
  }
}
