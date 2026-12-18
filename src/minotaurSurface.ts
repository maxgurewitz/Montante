// The bull study supplies the pelt, horns and muscle planes. Register the
// exposed skin against the forehead, hands and sinews of the elder study.
export const minotaurMaterial = /* glsl */`
#ifdef MINOTAUR
uniform sampler2D humanPlate;
uniform vec3 hideOffset;
vec3 humanPatch(vec2 uv){
  return texture2D(humanPlate,vec2(uv.x/3.,1.-uv.y*.25)).rgb;
}
vec2 bullFold(vec2 uv) {
  return 1.-abs(mod(uv,2.)-1.);
}
vec3 minotaurFace(vec3 p, float noise) {
  float x=abs(p.x);
  // Map the human brow and creases to the shorter face, erasing the
  // photographed eye and cheek openings under the physical orbits.
  vec2 uv=vec2(.5-1.36*p.x,.48+1.14*(.298-p.y));
  vec2 d=(vec2(abs(uv.x-.5),uv.y)-vec2(.177,.48))/vec2(.088,.046);
  uv.y=mix(uv.y,.555+.22*(uv.y-.48),1.-smoothstep(.95,1.45,length(d)));
  vec3 face=humanPatch(clamp(uv,.052,.94))*vec3(.67,.55,.48);
  vec2 grainUV=bullFold(vec2(p.x+.4*p.z,p.y+.18*p.x)*3.4);
  vec3 hide=humanPatch(vec2(2.14,3.12)+.73*grainUV)*vec3(.47,.33,.32);
  float temple=smoothstep(.15,.235,x+.021*(noise-.5));
  float cheek=smoothstep(.52,.609,uv.y)*temple;
  float bridle=smoothstep(.15,.24,p.y)*(1.-smoothstep(.22,.31,p.y));
  face=mix(face,hide,.63*bridle);
  vec2 lipUV=vec2(.502-.564*p.x,.66-.84*(p.y-.155));
  vec3 lip=studyView(0.,lipUV).rgb;
  face=mix(face,lip,.75*(1.-smoothstep(.19,.31,p.y))*(1.-smoothstep(.13,.21,x)));
  face=mix(face,hide,max(cheek,.52*temple));
  float mustache=1.-smoothstep(.09,.14,p.y);
  face=mix(face,hide*.57,mustache);
  // Irregular receding hairline and heavy sideburns. Project the coat
  // from the rear so the muzzle and eyes never repeat on the temples.
  float line=max(x+.080*max(0.,.24-p.y),.23+1.1*(p.y-.533)+.033*sin(16.*x));
  float hair=max(smoothstep(.181,.27,line+.080*(noise-.5)),smoothstep(-.337,-.18,p.z));
  vec2 furUV=bullFold(vec2(p.x+.61*p.z,-p.y+.65*p.z+.29*abs(p.x))*2.71+.61);
  vec3 fur=studyView(2.,vec2(.291,.256)+furUV*vec2(.426,.59)).rgb;
  return mix(face*(.68+1.9*hide),fur*.65,hair);
}
vec3 minotaurHide(vec3 pigment,vec3 p,vec3 coord,vec3 tint,float finish,float noise) {
  if(plateRow<.5){
    if(finish<.4) {
      // The horn's grooves and its mottled ivory follow the swept arc.
      vec2 uv=bullFold(vec2(3.8*abs(p.x)-p.y,4.3*p.y+2.1*p.z));
      vec3 grain=studyView(0.,vec2(.086,.293)+uv*vec2(.119,.096)).rgb;
      float arc=atan(p.y-.548,abs(p.x)-.491);
      float scoring=cos(arc*42.+1.4*noise+.65*sin(p.z*54.));
      return tint*(.32+3.94*grain)*(.86+.14*scoring);
    }
    return minotaurFace(p,noise);
  }
  vec2 uv=bullFold((p.xy+vec2(.46,-.24)*p.z)*2.4);
  vec3 veins=humanPatch(vec2(1.24,2.37)+uv*vec2(.47,.42))*vec3(.45,.36,.34);
  float exposed;
  if(plateRow<1.5){
    float sternum=1.-smoothstep(.205,.51,abs(p.x)+.12*(noise-.5));
    vec3 curls=studyView(2.,.26+.45*uv).rgb;
    pigment=mix(curls,pigment,smoothstep(.09,.28,coord.y)*(.39+.61*sternum));
    exposed=sternum*(1.-smoothstep(-.31,-.07,p.z))*smoothstep(.06,.25,coord.y);
  }else{
    exposed=smoothstep(.124,.37,coord.y+.082*(noise-.5));
    // Avoid projecting fingers onto the spaces between the curled digits.
    float hand=smoothstep(.68,.81,coord.y);
    vec3 knuckle=humanPatch(vec2(.321,2.033)+uv*vec2(.355,.413));
    vec2 locksUV=bullFold(vec2(p.x+.87*p.z,-p.y+.72*p.z)*2.78+.58);
    vec3 locks=texture2D(creaturePlate,vec2((2.26+.46*locksUV.x)/3.,1.-(1.13+.57*locksUV.y)*.25)).rgb;
    vec3 muscle=studyView(0.,vec2(.29,.21)+uv*vec2(.38,.32)).rgb;
    float sleeve=smoothstep(.11,.35,coord.y+.135*(noise-.5)-.07*cos(16.*p.x-5.*p.z));
    pigment=mix(locks*.69,muscle*vec3(.77,.86,.93),sleeve);
    pigment=mix(pigment,veins,.29*sleeve);
    pigment=mix(pigment,vec3(.34,.31,.302)*(.045+.77*knuckle),hand);
  }
  return mix(pigment,pigment*(.64+2.1*veins)+.23*veins,exposed);
}
#endif
`;
