import { killFlash, killGrade } from "./killFlash";
import * as THREE from "three";
import { HeatHaze, pulseRefraction } from "./heatHaze";
import type { AirWake } from "./airWake";
import type { Atmosphere } from "./atmosphere";
import { SolidFront } from "./solidFront";
import { Pace } from "./pace";
import { castOf, reveal, understudy } from "./rehearsal";
import { dayNight } from "./dayNight";
import { finer, tellFiner, trial, trying } from "./finer";
import { GroundLight } from "./groundLight";
import { Steady } from "./steady";
import { ThinShadows } from "./thinShadows";

// Resolve the lit splats in linear color. Neighboring samples contribute across
// a brush-width, with depth rejection to preserve the shape of a moving limb.
export class SplatResolve {
  readonly heat = new HeatHaze();
  readonly pace: Pace;
  // Every body whose hidden layers are left out of the picture.
  bodies: () => Iterable<THREE.Object3D> = () => [];
  private readonly front = new SolidFront();
  // The picture on the screen, and the one that is drawn, which may have fewer pixels.
  private readonly size = new THREE.Vector2();
  private readonly drawn = new THREE.Vector2();
  grain = 1;
  readonly steady = trying ? new Steady() : undefined;
  private readonly thin = trying ? new ThinShadows() : undefined;
  private readonly ground = trying ? new GroundLight() : undefined;
  private readonly target: THREE.WebGLRenderTarget;
  private readonly screen = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly material: THREE.ShaderMaterial;

  // The flash of a kill spreads from this fighter.
  constructor(private readonly renderer: THREE.WebGLRenderer, public fighter: THREE.Object3D,
    private readonly atmosphere: Atmosphere) {
    this.pace = new Pace(renderer.getContext() as WebGL2RenderingContext);
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: renderer.extensions.has("EXT_color_buffer_float")
        ? THREE.HalfFloatType
        : THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.heat.uniforms,
        ...atmosphere.composite,
        killPulse: killFlash.uniform,
        killFrame: killFlash.frame,
        colorMap: { value: this.target.texture },
        depthMap: { value: this.target.depthTexture },
        dimensions: { value: this.size },
        clipRange: { value: new THREE.Vector2() },
        openView: { value: 0 },
        toWorld: { value: new THREE.Matrix4() },
        sunSlope: { value: dayNight.shadowSlope },
        midst: { value: new THREE.Vector2() },
        ...trying ? { steadied: { value: 0 }, coarser: { value: 1 }, thin: { value: null as THREE.Texture | null }, thinLeft: { value: new THREE.Vector3(1, 1, 1) } } : undefined,
      },
      vertexShader: `
        varying vec2 uvScreen;
        void main() {
          uvScreen = position.xy * 0.5 + 0.5;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D colorMap, depthMap;
        uniform sampler2D shaftMap, veilMap;
        uniform bool veilOn;
        uniform vec3 shaftColor;
        uniform bool shaftsOn;
        // Bilateral upsampling keeps bright air behind a silhouette from
        // bleeding over it. Green stores linear eye depth in units of 64m.
        float scattering(vec2 uv,float depth) {
          vec2 size=vec2(textureSize(shaftMap,0));
          vec2 sum=vec2(0.);
          for(int i=0;i<4;i++){
            vec2 offset=(vec2(i%2,i/2)-.5)/size;
            vec2 s=texture2D(shaftMap,uv+offset).rg;
            float delta=abs(s.g*64.-depth);
            sum+=vec2(s.r,1.)/(1.+8.*delta*delta);
          }
          return sum.x/max(.2,sum.y);
        }
        uniform vec2 dimensions, clipRange;
        uniform float openView;
        uniform mat4 toWorld;
        uniform vec2 sunSlope, midst;
        float speck(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
        float soft(vec2 p){
          vec2 i=floor(p), f=p-i; f*=f*(3.-2.*f);
          return mix(mix(speck(i),speck(i+vec2(1,0)),f.x),mix(speck(i+vec2(0,1)),speck(i+1.),f.x),f.y);
        }
        // The light of the far land lies over the near one as well: a few pools,
        // and dark between them. One of them always holds the fighter.
        vec3 pooled(vec2 uv){
          vec4 at=toWorld*vec4(vec3(uv,texture2D(depthMap,uv).r)*2.-1.,1.);
          vec3 p=at.xyz/at.w;
          vec2 q=p.xz+sunSlope*min(p.y,6.), own=q-midst;
          float n=.72*soft(q*vec2(.085,.13)+3.7)+.28*soft(q*.34);
          float on=max(smoothstep(.50,.68,n),exp(-dot(own,own)*.10));
          return mix(vec3(.36,.41,.42),vec3(1.30,1.24,1.04),on);
        }
        varying vec2 uvScreen;
        float eyeDepth(vec2 uv) {
          float n = clipRange.x, f = clipRange.y;
          return (n*f) / max(.00001, f - texture2D(depthMap, uv).r * (f-n));
        }
        // The same for fog, whose own light is in rgb and what it lets through in
        // alpha. Each of its pixels was worked out at the depth in its middle.
        vec4 veil(vec2 uv,float depth) {
          vec2 size=vec2(textureSize(veilMap,0)), base=floor(uv*size-.5), f=uv*size-.5-base;
          vec4 sum=vec4(0.);
          float all=0.;
          for(int i=0;i<4;i++){
            vec2 corner=vec2(i%2,i/2), at=(base+corner+.5)/size, w=mix(1.-f,f,corner);
            float delta=abs(eyeDepth(at)-depth), weight=(w.x*w.y+.01)/(1.+14.*delta*delta);
            sum+=texture2D(veilMap,at)*weight;
            all+=weight;
          }
          return sum/max(1e-5,all);
        }
        ${trial("uniform float steadied,coarser;uniform sampler2D thin;uniform vec3 thinLeft;")}
        ${pulseRefraction}
        ${killGrade}
        void main() {
          vec2 pixel = 1.0 / dimensions;
          vec2 uv = refractPulses(uvScreen, pixel);
          float centerZ = eyeDepth(uv);
          vec3 center = texture2D(colorMap, uv).rgb;
          float coverage = 1.0, occlusion = 0.0;
          vec3 color = center;
          // Perspective-scaled sampling keeps contact shadows in the folds of
          // the armor and underneath overhangs at either camera distance.
          float radius = clamp(dimensions.y * .065 / max(centerZ,.2), 1.6, 9.${trial("*coarser")});
          float softness = max(centerZ * .011, .025);
          for (int i=0; i<8; i++) {
            float a = float(i)*2.399963;
            vec2 axis = vec2(cos(a), sin(a));
            float u = (float(i)+.5)/8.;
            vec2 closeUV = uv + axis*pixel*(.6+1.35*u);
            float closeZ = eyeDepth(closeUV);
            float weight = exp(-1.6*u) * exp(-abs(closeZ-centerZ)/softness) * .43;
            color += texture2D(colorMap, closeUV).rgb * weight;
            coverage += weight;

            float dz = centerZ - eyeDepth(uv + axis*pixel*radius*(.55+.8*u));
            occlusion += smoothstep(.016,.15,dz) * (1.-smoothstep(.16,.65,dz));
          }
          color /= coverage;
          // Many pictures in one need no smoothing. Bring out what they have found.
          ${trial("if(steadied>0.)color=max(vec3(0.),center+steadied*(center-color));")}
          color *= 1.-occlusion*.060;
          ${trial(`if(steadied==0. && thinLeft.r<1.){
            // A few together, as each took steps of its own length.
            float shade=0.;
            for(int i=0;i<4;i++)shade+=.25*texture2D(thin,uv+(vec2(i%2,i/2)*1.5-.75)/dimensions).r;
            color*=mix(vec3(1.),thinLeft,shade);
          }`)}
          // The far land is a picture on the sky already. It stays sharp and clear.
          float beyond = openView>0. ? step(.97*clipRange.y, centerZ) : 0.;
          if(openView>0. && beyond<1.){
            vec2 edge=(uvScreen-vec2(.5,.36))*vec2(1.2,1.6);
            color *= mix(vec3(1.),pooled(uv)*(1.-.45*smoothstep(.12,.80,dot(edge,edge))),openView);
          }
          color = mix(color, center, beyond);
          if(veilOn){vec4 over=veil(uv,centerZ);color=color*over.a+over.rgb;}
          if(shaftsOn)color+=(1.-beyond)*shaftColor*scattering(uv,centerZ);
          gl_FragColor = vec4(gradeScene(color),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false,
      depthWrite: false,
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    const triangle = new THREE.Mesh(geometry, this.material);
    triangle.frustumCulled = false;
    this.screen.add(triangle);
  }

  // How far the camera looks out over the far land.
  set openView(much: number) { this.material.uniforms.openView.value = much; }

  prepareFront(bodies: readonly THREE.Object3D[], camera: THREE.Camera) { return this.front.prepare(this.renderer, camera, bodies); }
  rehearseFront(camera: THREE.Camera) { this.front.rehearse(this.renderer, camera); }

  // Have the shaders of all these objects built, a few objects at a time. The
  // promise is kept once the card has linked them.
  async prepare(objects: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera) {
    const linked: Promise<unknown>[] = [], alike = new Set<string>();
    const cast = (castOf(objects).cast as THREE.Mesh[]).filter(object => {
      const { material, geometry, receiveShadow } = object, { instanceColor = null, isInstancedMesh } = object as Partial<THREE.InstancedMesh>;
      const look = [[material].flat().map(m => m?.uuid), receiveShadow, isInstancedMesh, !!instanceColor, Object.keys(geometry.attributes)].join();
      return !alike.has(look) && alike.add(look);
    });
    const few = 6;
    for (let i = 0; i < cast.length; i += few) {
      // Three wants one object, and looks at everything below it.
      const part = new THREE.Object3D(), some = cast.slice(i, i + few);
      part.traverse = look => some.forEach(look);
      // The offscreen color space participates in Three's program cache key.
      this.onTarget(() => { linked.push(this.renderer.compileAsync(part, camera, scene)); });
      await this.pace.breathe();
    }
    await Promise.all(linked);
  }

  // Draw everything in the scene once, shown or not, into the picture's own
  // kind of target. It is still a single pixel before the first frame.
  async rehearse(scene: THREE.Scene, camera: THREE.PerspectiveCamera, progress?: (done: number) => void) {
    const hide = reveal(scene), { cast, only, all } = castOf(scene);
    try {
      for await (const few of this.pace.share(cast, progress)) {
        only(few);
        this.onTarget(() => this.renderer.render(scene, camera));
      }
    } finally { all(); hide(); }
    this.atmosphere.rehearse(this.renderer, camera, this.target.depthTexture!);
    await this.pace.drawn();
  }
  // The same for what is not in the scene yet, under the scene's lights.
  rehearseCast(cast: readonly THREE.Object3D[], scene: THREE.Scene, camera: THREE.Camera) {
    const staging = understudy(scene).add(...cast), hide = reveal(staging);
    try { this.onTarget(() => this.renderer.render(staging, camera)); }
    finally {
      hide();
      staging.remove(...cast);
    }
  }
  // Wakes go straight onto the screen.
  rehearseWake(wake: Pick<AirWake, "scene">, camera: THREE.Camera) {
    const { renderer } = this, hide = reveal(wake.scene), clear = renderer.autoClear;
    renderer.autoClear = false;
    try { renderer.render(wake.scene, camera); }
    finally {
      renderer.autoClear = clear;
      hide();
    }
  }
  private onTarget(draw: () => void) {
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target);
    try { draw(); } finally { this.renderer.setRenderTarget(previous); }
  }

  render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    ...wakes: Pick<AirWake, "visible" | "scene" | "material">[]
  ) {
    const { size, drawn, steady } = this, many = trying && finer.steady, { uniforms } = this.material;
    this.renderer.getDrawingBufferSize(size);
    drawn.copy(size);
    if (many) { drawn.multiplyScalar(this.grain).round(); steady!.aside(camera, drawn); tellFiner({ tick: steady!.tick }); }
    this.target.setSize(drawn.x, drawn.y);
    killFlash.project(this.fighter, camera, drawn);
    this.material.uniforms.clipRange.value.set(camera.near, camera.far);
    this.material.uniforms.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    this.material.uniforms.midst.value.set(this.fighter.position.x, this.fighter.position.z);
    this.front.draw(this.renderer, camera, drawn, this.bodies());
    this.renderer.setRenderTarget(this.target);
    try { this.renderer.render(scene, camera); } finally { this.front.forget(); }
    this.atmosphere.render(this.renderer,camera,this.target.depthTexture!,drawn);
    let picture: THREE.Texture = this.target.texture;
    if (trying) {
      if (finer.bounce) this.ground!.gather(this.renderer, camera, picture, this.target.depthTexture!, this.fighter.position); else this.ground!.stop();
      this.thin!.draw(this.renderer, camera, this.target, finer.shadows);
      uniforms.thin.value = this.thin!.target.texture;
      uniforms.thinLeft.value.copy(this.thin!.left);
      if (many) {
        picture = steady!.add(this.renderer, camera, this.target, size, this.thin!);
        steady!.back(camera);
        killFlash.project(this.fighter, camera, size);
      } else { steady!.reset(); tellFiner({ tick: 0 }); }
      uniforms.steadied.value = many ? .55 : 0;
      uniforms.coarser.value = size.y / drawn.y;
    }
    uniforms.colorMap.value = picture;
    this.heat.project(camera, this.size);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.screen, this.camera);
    for (const wind of wakes) {
      if (!wind.visible) continue;
      const uniforms = wind.material.uniforms;
      uniforms.sceneColor.value = picture;
      uniforms.sceneDepth.value = this.target.depthTexture;
      uniforms.dimensions.value.copy(this.size);
      const clear = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.render(wind.scene, camera);
      this.renderer.autoClear = clear;
    }
  }
}
