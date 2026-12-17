// One shader for all the articulated links, including a detached arm. All
// coordinates live in the rigid part's frame so texture follows the joint.
export const elderPart = {trunk:0, upper:1, forearm:2, hand:3, pincer:4, tailLink:5, barb:6, neck:7, feeler:8, stump:9, tailShield:10, tailShank:11, crown:12, napePlate:13} as const;

export const elderMaterial = /* glsl */`
#ifdef CENTIPEDE_SHELL
uniform sampler2D elderPlate;
uniform vec4 elderLink;

vec3 elderGlow(vec2 p,float count) {
  float rows=count>3. ? 2. : 1.;
  float spacing=count>6. ? .225 : .265;
  float light=0.;
  float halo=0.;
  for(int row=0;row<2;row++){
    if(float(row)>=rows)break;
    float dots=row==0 ? ceil(count/rows) : floor(count/rows);
    float halfSpan=.5*(dots-1.);
    float column=clamp(floor(p.x/spacing+halfSpan+.5),0.,dots-1.)-halfSpan;
    vec2 delta=p-vec2(column*spacing,(float(row)-.5*(rows-1.))*.225);
    float d2=dot(delta,delta);
    light+=exp(-d2*350.);
    halo+=exp(-d2*63.);
  }
  return vec3(2.5,1.05,.21)*light+vec3(.58,.105,.012)*halo;
}

vec4 elderView(float col,float row,vec2 uv) {
  vec2 p=vec2(col,row)+clamp(uv,.009,.991);
  return texture2D(elderPlate,vec2(p.x/3.,1.-p.y*.25));
}

// Opaque patches from the same studies fill the returns of the cutouts.
vec3 elderSample(vec4 plate, vec3 base) {
  return mix(base,plate.rgb,smoothstep(.36,.95,plate.a));
}

// Keep the scuffs and fluting of the study under the lacquer.
float elderGrain(vec3 sampleColor) {
  return clamp(.46+dot(sampleColor,vec3(2.1,3.4,1.2)),.48,1.6);
}
float paintField(vec3 p);
// A cloudy layer of brown pigment under a clear cuticle. The large markings
// bend around the midline, while the finer grain stays in the plate's UVs.
vec3 elderChitin(vec3 p,vec3 study,float seed,float seam,out float gloss,out float thin) {
  float grain=elderGrain(study);
  vec3 q=vec3(p.x,p.y,p.z+.25*p.x*p.x)+vec3(11.7,5.4,8.3)*seed;
  float cloud=paintField(q*vec3(3.8,2.1,2.9));
  float fleck=paintField(q*vec3(14.,17.,28.)+cloud);
  float amber=smoothstep(.1,.95,.47*cloud+.12*fleck+.31*seed+.13*(grain-.7));
  float overlap=smoothstep(.12,.90,seam+.11*(cloud-.5)+.05*(fleck-.5));
  vec3 chestnut=mix(vec3(.041,.015,.016),vec3(.126,.049,.029),amber);
  vec3 dark=vec3(.004,.003,.006);
  vec3 pigment=mix(chestnut,dark,overlap);
  thin=(.17+.42*amber)*(1.-.82*overlap)*(.85+.22*fleck);
  gloss=(.98+.08*grain-.14*fleck)*(1.-.28*overlap);
  return pigment*(.74+.35*grain)*(.9+.18*fleck);
}
vec3 elderSkin(vec3 p,vec3 eye,float finish,vec3 tint,out float gloss,out float thin) {
  p.x*=elderLink.y;
  float kind=elderLink.x;
  gloss=.76;
  thin=0.;
  if(kind==${elderPart.feeler}.)return tint;
  if(kind==${elderPart.stump}.){gloss=.46;return tint;}
  vec3 jet=vec3(.004,.005,.0085);
  vec3 russet=vec3(.258,.043,.017);
  float x=abs(p.x);
  vec2 tile=.5-.49*cos(vec2(p.z*4.3,p.x*4.7-p.y*5.6)+vec2(.78,.4));
  float seed=elderLink.z;
  vec3 dark=elderView(1.,3.,tile).rgb;
  if(kind==${elderPart.crown}. || kind==${elderPart.napePlate}.) {
    vec2 uv=kind==${elderPart.crown}. ? vec2(.5+.98*p.x,.33-1.43*p.z) : vec2(.5+.84*p.x,.97-.92*p.z);
    vec3 grain=elderSample(elderView(0.,1.,uv),dark);
    float edge=max(1.9*abs(uv.x-.5),1.8*abs(uv.y-.5));
    return elderChitin(p,grain,.27,edge,gloss,thin)*vec3(.79,.58,.71);
  }
  if(kind==${elderPart.trunk}.) {
    if(finish==0.){gloss=.26;return vec3(.012,.007,.008)*elderGrain(dark);}
    // Wrap the mottling down the flanks. Move the projection slightly
    // between rings so the same scuff never repeats down the entire spine.
    vec2 uv=vec2(.5+p.x*.626,.48-.79*p.z-.068*x);
    uv.y+=.051*sin(p.x*7.+seed*6.28);
    vec3 cap=elderSample(elderView(0.,1.,uv),dark);
    vec3 flank=elderSample(elderView(1.,1.,vec2(.54-.76*p.z,.99-1.48*p.y)),dark);
    vec3 end=elderSample(elderView(2.,1.,vec2(.5+.64*p.x,1.-1.24*p.y)),dark);
    vec3 pigment=mix(flank,cap,smoothstep(.04,.55,p.y));
    pigment=mix(pigment,end,smoothstep(.36,.54,p.z));
    // Look a little way into the shell. The dark overlap underneath
    // shifts with the viewing angle, while the rolled lip stays put.
    float u=asin(min(1.,x/.749))/1.65;
    float lip=-p.z-.098*u-.182*pow(u,7.)-.062*exp(-130.*u*u);
    float depth=.042*(1.-smoothstep(.29,.59,lip));
    float under=lip+depth*eye.z;
    float seam=max(smoothstep(.24,.55,under),smoothstep(.13,.43,-under));
    vec3 shell=elderChitin(p-depth*eye,pigment,seed,seam,gloss,thin);
    thin+=.56*smoothstep(.554,.61,lip);
    float recess=1.-smoothstep(.26,.46,-lip);
    thin*=recess;
    gloss*=.53+.47*recess;
    return shell*(.46+.54*recess);
  }
  if(kind==${elderPart.hand}. || kind==${elderPart.forearm}.) {
    vec3 skin=elderView(2.,3.,.23+.69*tile).rgb;
    if(kind==${elderPart.hand}.) {
      if(finish>0.)return jet*elderGrain(dark);
      float spread=mix(1.78,1.52,smoothstep(.2,.5,p.z));
      vec2 uv=vec2(.525+spread*p.x, .037+1.53*p.z);
      skin=elderSample(elderView(0.,2.,uv),skin);
      skin*=.67+.33*smoothstep(-.04,.24,p.z);
    }else{
      // The elbow shield tapers into the skin before the tendons diverge.
      float width=mix(.14,.052,smoothstep(.22,.82,p.z));
      vec2 uv=vec2(.525+p.x*.233/width,.091+.801*p.z+.14*(seed-.5));
      if(seed<.5)uv.x=1.-uv.x;
      skin=elderSample(elderView(1.,2.,uv),skin)*(.85+.16*seed);
      skin*=.51+.58*smoothstep(.07,.35,p.z);
      if(finish>0.)return mix(jet,russet,smoothstep(.04,.18,p.z))*elderGrain(dark);
      float joint=1.-smoothstep(.15,.57,p.z+.14*skin.r);
      gloss=.092+.59*joint;
      return mix(skin*vec3(.84,.76,.69),russet*min(1.11,elderGrain(skin)),joint);
    }
    gloss=.092;
    return skin*vec3(.84,.76,.69);
  }
  // Striations follow the long axis of the hard links. Remap the full
  // curl on each mandible from the buried root out to the amber point.
  vec3 rib=elderView(0.,3.,vec2(.5-.49*cos(4.2*p.z),tile.y)).rgb;
  if(kind==${elderPart.pincer}.) {
    float t=clamp(2.15*p.z+1.55*max(0.,-p.x),0.,1.);
    vec2 uv=vec2(.063+.83*sin(t*1.54),.432-.14*cos(t*2.)+.35*t*t-4.1*p.y);
    vec3 horn=elderSample(elderView(2.,2.,uv),rib);
    if(finish<.21)return vec3(.37,.133,.029)*elderGrain(rib);
    return mix(jet,russet*.62,smoothstep(.53,.97,t))*elderGrain(horn);
  }
  if(kind==${elderPart.neck}.) {
    gloss=.09;
    return vec3(.019,.008,.01)*elderGrain(dark);
  }
  if(kind==${elderPart.upper}.) {
    float joint=smoothstep(.03,.39,p.z)*(1.-smoothstep(.83,.98,p.z));
    return mix(vec3(.037,.007,.005),russet,joint)*(.52+.39*elderGrain(rib));
  }
  if(kind==${elderPart.tailShield}.) {
    return elderChitin(p,dark,.62,abs(p.z-.43)*1.86,gloss,thin);
  }
  if(kind==${elderPart.tailLink}.) {
    vec3 root=mix(vec3(.044,.004,.002),russet,smoothstep(.19,.82,p.z));
    return root*elderGrain(rib)*(.42+.58*smoothstep(0.,.062,abs(p.z-.945)));
  }
  vec3 horn=vec3(.35,.123,.042);
  if(kind==${elderPart.tailShank}.) {
    return mix(russet,horn,smoothstep(.0,.75,p.z))*elderGrain(rib)
      *(.42+.58*smoothstep(.01,.076,abs(p.z-.918)));
  }
  if(kind==${elderPart.barb}.) {
    gloss=.94;
    return mix(horn,jet,smoothstep(.60,.78,p.z))*elderGrain(rib);
  }
  float band=smoothstep(.23,.32,p.z)*(1.-smoothstep(.42,.51,p.z));
  return mix(jet,russet,band)*elderGrain(rib);
}
#endif
`;

export const elderLighting = /* glsl */`
  // A faded splat edge can write depth before its neighbors fill it in,
  // revealing dots of scalp along the prow. Keep the shell's transmission
  // in the lighting, with solid coverage inside the helmet silhouette.
  if(elderLink.x==${elderPart.crown}. || elderLink.x==${elderPart.napePlate}.){
    if(rr>=1.)discard;
    opacity=1.;
  }
  if(metal>=0.){
    float gloss,thin;
    vec3 eye=normalize(transpose(mat3(modelViewMatrix))*vec3(-cameraSlope,1.));
    vec3 pigment=elderSkin(surface,eye,metal,baseColor,gloss,thin);
    float detail=1.-smoothstep(.005,.045,length(fwidth(surface)));
    float wear=paintField(surface*vec3(142.,119.,101.));
    vec3 n=normalWorld;
    if(elderLink.x==${elderPart.trunk}. && metal>0.){
      // A continuous arch carries a reflection across the discrete splats.
      // Keep sharper facets on the turned-under lip, spurs and central ridge.
      vec3 arch=normalize(vec3(.82*surface.x,surface.y-.042,.082+.39*surface.z));
      vec3 rolled=normalize(transpose(mat3(viewMatrix))*mat3(modelViewMatrix)*arch);
      float roll=smoothstep(.1,.39,surface.y)*smoothstep(-.68,-.49,surface.z);
      n=normalize(mix(n,rolled,roll*(.76+.14*smoothstep(.01,.13,abs(surface.x)))));
    }
    if(thin>0.) {
      // Fine unevenness breaks up the reflection while the broad sky
      // highlight continues over the underlying pigment.
      wear=mix(.5,wear,detail);
      vec3 relief=vec3(wear-.5,.5-coarse,coarse-wear);
      n=normalize(n+.039*transpose(mat3(viewMatrix))*mat3(modelViewMatrix)*relief);
    }
    vec3 ray=reflect(-viewDirection,n);
    float shine=max(0.,dot(ray,key));
    float edge=pow(1.-clamp(dot(n,viewDirection),0.,1.),4.);
    lit=pigment*(1.24*fillLight+.63*daylight.direct*sunlight+emberColor*(.18+.62*fireDiffuse));
    lit*=.76+.24*wear+.22*coarse;
    if(elderLink.w>0. && metal>0. && surface.y>.28){
      vec2 under=surface.xz-.045*eye.xz+vec2(0.,.16);
      lit+=elderGlow(under,elderLink.w)*(.53+.57*thin+.23*wear);
    }
    if(thin>0.) {
      // Backlight scatters through the thinner rim. The shadow of the
      // plate beneath it remains visible through the warm inner layer.
      float back=pow(max(0.,dot(-viewDirection,key)),3.);
      float through=clamp(.46-.54*dot(n,key),0.,1.);
      lit+=vec3(.151,.043,.012)*thin*(daylight.direct*(.055+.65*through+.51*back)+fillLight*.26);
      lit+=daylight.ambient*vec3(.014,.025,.056)*smoothstep(-.24,.78,ray.y)*gloss;
      float sheen=smoothstep(.46,.97,ray.y);
      lit+=vec3(.025,.055,.126)*daylight.ambient*sheen*gloss;
    }
    vec3 reflection=skyReflection(ray,.18)*(.054+.25*edge)
      +daylight.direct*.61*pow(shine,42.)+emberColor*.31*pow(max(0.,dot(ray,emberLight.xyz)),29.);
    lit+=gloss*(.74+.35*wear)*reflection;
  }
`;
