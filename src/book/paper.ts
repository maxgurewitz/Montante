import * as T from "three";
import type { Box, Forme } from "./type";

// What the press does to the paper. It is worked out once for each page that is
// printed: where the type bit into the sheet, how the ink was squeezed to its
// edges and missed the hollows of the paper, and what shows through from behind.
const noise = /* glsl */`
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float grain(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
`;
const bakeFragment = /* glsl */`
precision highp float;
layout(location=0) out vec4 outInk;
layout(location=1) out vec4 outRelief;
in vec2 at;
uniform sampler2D forme;
uniform vec2 size;
uniform float density, gutter, seed;
${noise}
float cloud(vec2 p){ return .5*grain(p)+.25*grain(p*2.03+7.)+.15*grain(p*4.1+3.)+.1*grain(p*8.3+9.); }
// The page blurred over about so many CSS pixels.
vec3 soft(vec2 p,float wide){
  float level=max(0.,log2(wide*density));
  vec2 step_=exp2(level)*.5/(size*density), uv=vec2(p.x,size.y-p.y)/size;
  return .25*(textureLod(forme,uv+step_*vec2(1,1),level).rgb+textureLod(forme,uv+step_*vec2(-1,1),level).rgb
    +textureLod(forme,uv+step_*vec2(1,-1),level).rgb+textureLod(forme,uv-step_,level).rgb);
}
float both(vec3 c){ return min(1.,c.r+c.g); }
// Long thin hairs of linen in all directions.
float fibres(vec2 p){
  float f=0.;
  for(int i=0;i<3;i++){ float a=float(i)*1.9+.4; vec2 d=vec2(cos(a),sin(a)); vec2 q=vec2(dot(p,d),dot(p,vec2(-d.y,d.x)));
    q.y+=2.*grain(q*.07+float(i)*31.); f=max(f,smoothstep(.72,1.,grain(vec2(q.x*.09,q.y*1.1)+float(i)*57.))); }
  return f;
}
float mould(vec2 p){ return .5+.5*cos(p.y*2.2+.8*grain(p*.02)); }
// The pull was never the same all over the sheet.
float pull(vec2 p){ return .72+.5*cloud(p*.009+seed)*1.1-.12+.14*(grain(p*.045+seed*3.)-.5); }
float height(vec2 p){
  float press=pull(p);
  vec3 near=soft(p,1.1), wide=soft(p,3.2), far=soft(p,9.);
  float type=both(near)*.62+both(wide)*.5;
  float h=.34*grain(p*1.15)+.22*grain(p*.47+3.)+.16*fibres(p)+.05*mould(p)+1.5*cloud(p*.028);
  // Where the type pressed, it also flattened the grain.
  h=mix(h,h*.6,both(near));
  return h-press*type*1.25-.35*both(far)-1.3*soft(p,1.3).b;
}
void main(){
  vec2 p=vec2(at.x,1.-at.y)*size;
  float press=pull(p), g=grain(p*1.15), hair=fibres(p), fine=grain(p*2.6+11.);
  // ---- The sheet
  float side=p.x<gutter?0.:1.;
  vec2 edge=min(p-vec2(side*gutter,0.),vec2(mix(gutter,size.x,side),size.y)-p);
  float outer=min(side<.5?p.x:size.x-p.x,edge.y);
  float age=exp(-outer/(34.+50.*cloud(p*.012+5.)))*.75+.22*smoothstep(.45,.8,cloud(p*.006+2.+seed));
  float foxed=smoothstep(.83,.9,grain(p*.055+seed*7.))*smoothstep(.5,.75,grain(p*.3))*.3;
  vec3 paper=vec3(.79,.68,.49)*(.93+.1*cloud(p*.05)+.05*(g-.5)+.05*hair-.022*mould(p));
  paper*=mix(vec3(1),vec3(.76,.6,.4),clamp(age+foxed,0.,1.));
  // The other page, seen through the sheet.
  float ghost=both(soft(vec2(gutter>1.?2.*gutter-p.x:size.x-p.x,p.y),2.6));
  paper*=1.-.085*ghost*(.6+.8*cloud(p*.03));
  // ---- The ink, which follows the hairs as it dries
  vec2 q=p+.55*(vec2(grain(p*1.3+20.),grain(p*1.3+40.))-.5);
  vec3 wet=soft(q,.45);
  float sum=both(wet), inner=both(soft(p,2.2)), mass=both(soft(p,5.));
  float body=smoothstep(.13,.5,sum+.26*(fine-.5)+.16*(press-.85));
  float rim=body*(1.-smoothstep(.45,.95,inner));
  float missed=smoothstep(.66,.86,g*.62+fine*.38+.42*(.86-press)+.05*mass)*.72;
  float cover=body*clamp(.84+.3*rim+.3*(press-.85)-missed,0.,1.)*mix(.9,1.,smoothstep(.55,.9,sum));
  // Oil that crept out of it.
  paper*=1.-vec3(.05,.085,.12)*smoothstep(0.,.8,both(soft(p,4.)));
  float ruddy=wet.g/max(.001,wet.r+wet.g);
  vec3 dye=mix(vec3(.022,.017,.015),vec3(.36,.035,.018),ruddy);
  vec3 colour=mix(paper,mix(dye,paper*dye*2.2,.25),cover);
  // ---- The relief, as a normal
  float d=.55; vec2 slope=vec2(height(p+vec2(d,0))-height(p-vec2(d,0)),height(p-vec2(0,d))-height(p+vec2(0,d)))/(2.*d);
  vec3 n=normalize(vec3(-slope*.95,1.));
  outInk=vec4(sqrt(colour),cover);
  outRelief=vec4(n.xy*.5+.5,mix(.93,.42,cover*(.55+.45*rim)),1.);
}`;
const bakeVertex = /* glsl */`in vec3 position; out vec2 at; void main(){ at=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;

export class Press {
  private readonly forme: T.CanvasTexture;
  private readonly uniforms;
  private readonly scene = new T.Scene();
  private readonly camera = new T.Camera();
  constructor(private readonly renderer: T.WebGLRenderer, canvas: HTMLCanvasElement) {
    this.forme = new T.CanvasTexture(canvas);
    this.forme.minFilter = T.LinearMipmapLinearFilter;
    this.uniforms = { forme: { value: this.forme }, size: { value: new T.Vector2() }, density: { value: 1 }, gutter: { value: 0 }, seed: { value: 0 } };
    const all = new T.BufferGeometry().setAttribute("position", new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const bake = new T.Mesh(all, new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: bakeVertex, fragmentShader: bakeFragment, uniforms: this.uniforms, depthTest: false, depthWrite: false }));
    bake.frustumCulled = false;
    this.scene.add(bake);
  }
  pull(sheet: Sheet, { w, h, scale, spread, film }: Forme, seed: number) {
    const { uniforms, renderer, forme } = this, { image } = forme;
    // The picture can have another size than before, which needs a new texture.
    forme.dispose();
    forme.needsUpdate = true;
    uniforms.size.value.set(w, h);
    uniforms.density.value = scale;
    uniforms.gutter.value = spread ? w / 2 : 0;
    uniforms.seed.value = seed;
    sheet.cut(image.width, image.height, w, h, spread ? .5 : 0, film, renderer.capabilities.getMaxAnisotropy());
    renderer.setRenderTarget(sheet.print!);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
  }
}

const clear = new T.DataTexture(new Uint8Array(4), 1, 1);
clear.needsUpdate = true;
const still = (image: TexImageSource) => {
  const texture = new T.Texture(image as HTMLImageElement);
  texture.minFilter = T.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
};

// A printed sheet: two pages, or one, and the picture that moves on them.
export class Sheet {
  print?: T.WebGLRenderTarget;
  private film?: T.Texture;
  private hands?: T.Texture;
  private filmed?: TexImageSource;
  private moment = -1;
  private readonly uniforms = {
    printed: { value: clear as T.Texture }, relief: { value: clear as T.Texture }, sheetSize: { value: new T.Vector2(1, 1) }, fold: { value: 0 },
    film: { value: clear as T.Texture }, hands: { value: clear as T.Texture }, filmAt: { value: new T.Vector4(2, 2, 3, 3) }, filmed: { value: 0 },
    hot: { value: new T.Vector4(2, 2, 3, 3) }, heat: { value: 0 },
  };
  readonly recto = this.paper(T.FrontSide);
  readonly verso = this.paper(T.BackSide);

  cut(width: number, height: number, w: number, h: number, fold: number, film: Box | undefined, anisotropy: number) {
    const { uniforms } = this;
    if (this.print?.width !== width || this.print.height !== height) {
      this.print?.dispose();
      this.print = new T.WebGLRenderTarget(width, height, { count: 2, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });
      const [printed, relief] = this.print.textures;
      printed.anisotropy = relief.anisotropy = Math.min(8, anisotropy);
      uniforms.printed.value = printed;
      uniforms.relief.value = relief;
    }
    uniforms.sheetSize.value.set(w, h);
    uniforms.fold.value = fold;
    this.place(uniforms.filmAt.value, film, -1.5);
  }
  private place(to: T.Vector4, box: Box | undefined, more = 0) {
    const { x: w, y: h } = this.uniforms.sheetSize.value;
    if (box) to.set((box.x - more) / w, 1 - (box.y + box.h + more) / h, (box.x + box.w + more) / w, 1 - (box.y - more) / h);
    else to.set(2, 2, 3, 3);
  }
  // What is pointed at is inked in red.
  point(box: Box | undefined, heat: number) {
    if (box) this.place(this.uniforms.hot.value, box);
    this.uniforms.heat.value = heat;
  }

  // Takes the newest picture of the film. A sheet that turns away keeps its last.
  show(source: HTMLImageElement | HTMLVideoElement | undefined, hands: HTMLCanvasElement | undefined) {
    const { uniforms } = this;
    if (source !== this.filmed) {
      this.film?.dispose();
      this.film = source && still(source);
      // Without this it would get the size that the page gives the video: none.
      if (source instanceof HTMLVideoElement) Object.assign(this.film!, { isVideoTexture: true, update() {} });
      this.filmed = source;
      uniforms.film.value = this.film ?? clear;
      uniforms.filmed.value = source ? 1 : 0;
    }
    if (source instanceof HTMLVideoElement && source.currentTime !== this.moment) {
      this.moment = source.currentTime;
      this.film!.needsUpdate = true;
    }
    if (!hands || this.hands && (this.hands.userData.w !== hands.width || this.hands.userData.h !== hands.height)) {
      this.hands?.dispose();
      this.hands = undefined;
    }
    if (hands) {
      this.hands ??= Object.assign(still(hands), { premultiplyAlpha: true, userData: { w: hands.width, h: hands.height } });
      this.hands.needsUpdate = true;
    }
    uniforms.hands.value = this.hands ?? clear;
  }

  private paper(side: T.Side) {
    const material = new T.MeshStandardMaterial({ side, normalMap: clear, metalness: 0 });
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
          uniform sampler2D printed, relief, film, hands; uniform vec4 filmAt, hot; uniform vec2 sheetSize; uniform float filmed, heat, fold; ${noise}`)
        .replace("#include <map_fragment>", /* glsl */`
          vec2 sheetAt=vNormalMapUv;
          vec4 inked=texture2D(printed,sheetAt), pressedIn=texture2D(relief,sheetAt);
          vec3 sheet=inked.rgb*inked.rgb;
          float gloss=pressedIn.b;
          vec2 near=smoothstep(vec2(0.),vec2(4.)/sheetSize,sheetAt-hot.xy)*smoothstep(vec2(0.),vec2(4.)/sheetSize,hot.zw-sheetAt);
          sheet=mix(sheet,vec3(.42,.035,.018),inked.a*heat*near.x*near.y);
          vec2 inFilm=(sheetAt-filmAt.xy)/(filmAt.zw-filmAt.xy);
          if(filmed>.5&&inFilm.x>0.&&inFilm.y>0.&&inFilm.x<1.&&inFilm.y<1.){
            // A mezzotint: a plate roughened all over, and polished where it is light.
            vec2 css=sheetAt*sheetSize;
            vec3 seen=texture2D(film,inFilm).rgb, luma=vec3(.3,.56,.14);
            float light=dot(seen,luma), around=0.;
            for(int i=0;i<8;i++){ float a=float(i)*.785; around+=dot(texture2D(film,inFilm+vec2(.022,.039)*(i%2==0?1.:.5)*vec2(cos(a),sin(a))).rgb,luma)*.125; }
            // The engraver makes more of what stands out from its surroundings.
            float cut=clamp(light+.9*(light-around),0.,1.);
            float tone=1.-smoothstep(.03,.6,pow(cut,.95));
            float rocked=.6*grain(css*1.9)+.4*grain(css*.9+30.);
            tone=clamp(tone+(rocked-.5)*1.1*tone*(1.-tone),0.,1.);
            // And somebody has gone over the print with thin watercolours.
            vec3 wash=mix(vec3(1.),clamp(seen/max(light,.08),.35,1.9),.5*smoothstep(.03,.2,light));
            sheet*=wash*mix(vec3(1.),vec3(.05,.036,.028),tone*.98);
            gloss=mix(gloss,.55,tone);
            vec4 hand=texture2D(hands,inFilm);
            sheet=sheet*(1.-hand.a)+pow(hand.rgb/max(hand.a,.001),vec3(2.2))*hand.a*vec3(.8,.72,.56);
          }
          // Little light finds its way down into the fold.
          float away=abs(sheetAt.x-fold)*sheetSize.x;
          sheet*=1.-.62*exp(-away/9.)-.16*exp(-away/40.);
          diffuseColor.rgb=sheet;`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=gloss;")
        .replace("#include <normal_fragment_maps>", `vec3 dent=vec3(pressedIn.xy*2.-1.,0.); dent.z=sqrt(max(.05,1.-dot(dent.xy,dent.xy))); normal=normalize(tbn*dent);`);
    };
    return material;
  }
  dispose() {
    for (const it of [this.print, this.film, this.hands, this.recto, this.verso]) it?.dispose();
  }
}
