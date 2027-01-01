import * as T from "three";
import { instanced, leafPaint, leafShader, oneLeaf } from "../crown";
import { groundY } from "../world";
import { whirlShader } from "./dust";

// Leaves that a strong wind carries across the land. They bowl along the
// ground, are caught up and come down again, several together in one gust.
const many = 460;
export class FlyingLeaves {
  readonly mesh;
  private readonly uniforms = { focus: { value: new T.Vector2() }, travel: { value: 0 }, amount: { value: 0 } };
  constructor(whirl: { value: T.Vector4 }) {
    const geometry = instanced(oneLeaf()), seeds = new Float32Array(4 * many);
    let state = 77101;
    for (let i = 0; i < seeds.length; i++) seeds[i] = (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
    geometry.setAttribute("from", new T.InstancedBufferAttribute(seeds, 4));
    this.mesh = new T.Mesh(geometry, leafPaint(leafShader + whirlShader + /* glsl */`
      attribute vec3 leaf;
      attribute vec4 from;
      uniform vec2 focus;
      uniform float travel, amount;
      void main(){
        gl_Position=vec4(2.,2.,2.,1.);
        shade=vec3(0.); blade=leaf.xy;
        #ifdef USE_FOG
        vFogDepth=1.;
        #endif
        float here=clamp((amount*${many}.-float(gl_InstanceID))/12.,0.,1.);
        if(here<=0.)return;
        const float room=30.;
        const vec2 along=vec2(.88,-.47);
        float own=from.w, other=hash(own*91.7), third=hash(own*37.3);
        // Most fly in loose troops: the seeds of a troop lie close together.
        float troop=floor(own*13.), lead=hash(troop*3.1);
        vec2 start=mix(from.xy,fract(vec2(lead,hash(troop*5.7))+.20*(from.xy-.5)),step(.25,other));
        float way=travel*(.62+.25*lead+.26*third), beat=way*(.34+.20*third)+own*40.;
        // It hops: long low glides, and now and then a gust lifts it high.
        float hop=abs(sin(beat)), lift=pow(hop,.75)*(.16+2.0*pow(.5+.5*sin(.11*way+troop*2.1),3.)*(.35+.65*from.z));
        vec2 p=start*room+along*way+vec2(.47,.88)*(.9*sin(.23*way+troop)+.35*sin(.9*beat+own*9.));
        vec2 q=mod(p-focus+.5*room,room)-.5*room;
        float edge=1.-smoothstep(.82,1.,max(abs(q.x),abs(q.y))/(.5*room));
        vec3 world=vec3(q.x+focus.x,${(groundY + .05).toFixed(3)}+lift,q.y+focus.y);
        // Some are drawn into a whirl, while there is one.
        bool caught=whirl.z>.05 && other>.90;
        if(caught){
          float high;
          world=whirling(vec4(own,third,hash(own*53.),hash(own*71.)),high);
          edge=smoothstep(.05,.3,whirl.z)*(1.-smoothstep(.8,1.,high))*smoothstep(0.,.06,high);
        }
        float size=.155*(.72+.6*third)*edge*here, yaw=own*50.+1.1*sin(.5*beat)+.6*beat*(other-.5);
        float rock=beat*(1.7+1.6*other), pitch=.9*sin(beat*1.3+own*9.);
        vec3 a=normalize(vec3(cos(rock),sin(rock),0.)), b=normalize(vec3(0.,sin(pitch),cos(pitch)));
        float c=cos(yaw), s=sin(yaw);
        mat3 spin=mat3(c,0.,-s, 0.,1.,0., s,0.,c);
        a=spin*a; b=spin*b;
        vec3 face=normalize(cross(b,a)+vec3(0.,1e-3,0.));
        world+=(a*position.x+b*position.y+face*(position.z+.05))*size;
        if(dot(face,cameraPosition-world)<0.)face=-face;
        yearAt(world.xz,0.);
        vec3 pigment=leafPigment(vec3(third,own,.35+.6*other),lead,yearLook,false);
        pigment=mix(pigment,witheredLeaf*(.9+.6*third),.4*step(.6,hash(own*11.)));
        shade=leafLight(pigment,world,face,vec3(0.,1.,0.),.85,.9,0.,.5);
        vec4 mvPosition=viewMatrix*vec4(world,1.);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`, { ...this.uniforms, whirl }));
    this.mesh.name = "Leaves on the wind";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  update(dt: number, amount: number, gale: number, at: { x: number; z: number }) {
    const { mesh, uniforms } = this;
    mesh.visible = amount > .004;
    mesh.geometry.instanceCount = Math.ceil(amount * many);
    uniforms.amount.value = amount;
    uniforms.focus.value.set(at.x, at.z);
    uniforms.travel.value = mesh.visible ? uniforms.travel.value + dt * (1.2 + 9 * Math.max(0, gale)) : 0;
  }
}
