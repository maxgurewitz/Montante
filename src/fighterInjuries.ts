import * as T from "three";
import type { Figure } from "./figures";

const regions=["head","arm","forearm","spine","cape"];
export class FighterInjuries {
  private readonly state={value:new T.Vector2(0,1)};
  private readonly materials:T.ShaderMaterial[]=[];
  private readonly source=new T.Vector3();
  constructor(private fighter:Figure) {
    // The Feather cloak shows no wounds. The riding cape does.
    for(const {node} of fighter.bones) if(node.name!=="cape") this.cover(node);
  }
  // Wounds show on whatever this bone wears now.
  cover(node:T.Object3D) {
    const [name,side]=node.name.split("-");
    const region=regions.indexOf(name);
    if(region<0) return;
    const mesh=node.children[0] as T.Mesh;
    const original=mesh.material as T.ShaderMaterial;
    const mat=original.clone();
    mat.defines.FIGHTER_INJURY=1;
    mat.uniforms={...original.uniforms,injuryState:this.state,
      injuryPart:{value:new T.Vector2(region,side==="left"?-1:1)}};
    mesh.traverse(part=>{if(part instanceof T.Mesh)part.material=mat});
    this.materials.push(mat);
  }

  setHealth(health:number, attacker?:T.Object3D) {
    const state=this.state.value;
    if(state.x===0 && health<100 && attacker) {
      attacker.getWorldPosition(this.source);
      this.fighter.root.worldToLocal(this.source);
      state.y=this.source.x<0?-1:1;
    }
    state.x=T.MathUtils.clamp(1-health/100,0,1);
  }
  dispose() {for(const mat of this.materials) mat.dispose();}
}

// Each chart is fixed to its bone, including the cloak before cloth deformation.
// The incoming hit establishes the primary side until vitality returns to full.
export const fighterInjuryShader=/* glsl */`
#ifdef FIGHTER_INJURY
uniform vec2 injuryState,injuryPart;

float contusion(vec2 p,vec2 center,vec2 radius,float grain) {
  vec2 d=(p-center)/radius;
  return 1.-smoothstep(.20,1.18,length(d)+.23*(grain-.5));
}

float nick(vec2 p,vec2 a,vec2 b,float width,float grain) {
  vec2 axis=b-a;
  float t=clamp(dot(p-a,axis)/dot(axis,axis),0.,1.);
  vec2 center=a+t*axis;
  center+=normalize(vec2(-axis.y,axis.x))*.0016*sin(t*8.);
  float radius=width*(.18+.82*sin(t*3.14159))*(.76+.49*grain);
  float aa=clamp(length(fwidth(p))*.40,.0004,.004);
  return 1.-smoothstep(radius*.35,radius+aa,length(p-center));
}

void shadeFighterInjury(vec3 p,vec3 normal,vec3 viewDir,vec3 key,inout vec3 lit,inout float accent) {
  float damage=injuryState.x;
  if(damage<=.001) return;
  float first=smoothstep(0.,.22,damage),mid=smoothstep(.18,.65,damage),late=smoothstep(.55,.97,damage);
  float grain=paintField(p*87.);
  float bruise=0.,cut=0.,smear=0.;
  if(injuryPart.x<.5){
    vec2 f=vec2(p.x*injuryState.y,p.y);
    float front=1.-smoothstep(-.033,.016,p.z);
    bruise=first*contusion(f,vec2(.047,.103),vec2(.037,.026),grain)
      +mid*contusion(f,vec2(.048,.129),vec2(.032,.016),grain)
      +late*contusion(f,vec2(-.045,.113),vec2(.038,.023),grain);
    cut=mid*nick(f,vec2(.080,.115),vec2(.025,.078),.0047,grain)
      +late*nick(f,vec2(-.067,.149),vec2(-.018,.139),.0035,grain);
    smear=mid*.68*nick(f,vec2(.057,.097),vec2(.047,.061-.054*damage),.007,grain)
      +late*contusion(f,vec2(-.019,.045),vec2(.022,.011),grain);
    bruise*=front;cut*=front;smear*=front;
  }else if(injuryPart.x<2.5){
    float side=injuryPart.y;
    bool upper=injuryPart.x<1.5;
    vec2 arm=vec2(atan(side*p.x,-p.z)*.082,p.y);
    float lead=side==injuryState.y?first:mid;
    float level=upper?-.155:-.105;
    bruise=lead*contusion(arm,vec2(.081,level),vec2(.105,.090),grain);
    cut=lead*nick(arm,vec2(.030,level-.049),vec2(.166,level+.035),.009,grain)
      +late*nick(arm,vec2(.078,level-.069),vec2(.185,level+.002),.006,grain);
    smear=mid*contusion(arm,vec2(.130,level-.046),vec2(.058,.087),grain)*(.42+.58*grain);
    if(upper) smear+=lead*.88*contusion(p.xz,vec2(side*.027,.022),vec2(.063,.082),grain)*smoothstep(-.037,.025,p.y);
    float skin=smoothstep(.014,.09,baseColor.r-baseColor.b)*(1.-smoothstep(.05,.3,materialFinish.x));
    smear+=cut*(1.-skin)*.65;
    bruise*=skin;cut*=skin;
  }else{
    bool cloth=injuryPart.x>3.5;
    vec2 panel=vec2(p.x*injuryState.y,p.y-(cloth?0.:.49));
    vec2 stain=panel-vec2(.085,-.035);
    stain.x-=.13*stain.y;
    smear=mid*contusion(stain,vec2(0.,-.032),vec2(.066,.13),grain)*(.36+.57*grain)
      +late*nick(panel,vec2(.105,.030),vec2(.047,-.32),.027,grain)
      +late*.68*contusion(panel,vec2(-.108,-.056),vec2(.060,.104),grain);
  }
  // Bruising preserves pores and skin lighting; fresh cuts have a recessed
  // dark center and a narrow, wet lip that catches the battlefield light.
  vec3 bruised=lit*mix(vec3(.81,.47,.45),vec3(.47,.32,.48),mid);
  lit=mix(lit,bruised,clamp(bruise*(.78+.2*grain),0.,1.));
  float light=.62+.38*max(0.,dot(normal,key));
  accent=max(accent,clamp(max(cut,smear),0.,1.));
  vec3 dried=vec3(.098,.014,.014)*light+lit*.12;
  lit=mix(lit,dried,clamp(smear,0.,.94));
  float glint=pow(max(0.,dot(reflect(-viewDir,normal),key)),24.);
  vec3 lip=vec3(.18,.023,.021)*light+vec3(.28,.22,.19)*glint;
  lit=mix(lit,mix(lip,vec3(.047,.004,.007)*light,smoothstep(.70,1.,cut)),clamp(cut,0.,1.));
}
#endif
`;
