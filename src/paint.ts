import * as T from "three";

// Fills a texture on the graphics card, whole or only some rectangles of it.
// For what costs too much to be worked out for every pixel of every frame.
export class Painter {
  private readonly scene = new T.Scene();
  private readonly camera = new T.Camera();
  private readonly color = new T.Color();
  readonly material: T.ShaderMaterial;
  constructor(readonly target: T.WebGLRenderTarget, fragmentShader: string, uniforms: Record<string, T.IUniform> = {}) {
    this.scene.name = "Paint";
    this.material = new T.ShaderMaterial({ uniforms, fragmentShader, depthTest: false, depthWrite: false, blending: T.NoBlending,
      vertexShader: "void main() { gl_Position=vec4(position.xy,0.,1.); }" });
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }
  paint(renderer: T.WebGLRenderer, parts: readonly (readonly [x: number, y: number, width: number, height: number])[] = [[0, 0, this.target.width, this.target.height]]) {
    if (!parts.length) return;
    const { target } = this, previous = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    target.scissorTest = true;
    for (const [x, y, width, height] of parts) {
      target.scissor.set(x, y, width, height);
      renderer.setRenderTarget(target);
      renderer.render(this.scene, this.camera);
    }
    target.scissorTest = false;
    renderer.setRenderTarget(previous);
    renderer.autoClear = auto;
  }
  dispose() {
    this.target.dispose();
    this.material.dispose();
    (this.scene.children[0] as T.Mesh).geometry.dispose();
  }
}
// A tile that repeats and is filtered, painted once.
export function tilePainter(size: number, fragmentShader: string) {
  return new Painter(new T.WebGLRenderTarget(size, size, { depthBuffer: false, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping,
    magFilter: T.LinearFilter, minFilter: T.LinearMipmapLinearFilter, generateMipmaps: true }), fragmentShader);
}
