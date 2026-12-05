import * as THREE from 'three';
import { DEFAULT_VIGNETTE } from './locomotion.ts';

/** Below this strength the pass is skipped entirely. */
const VISIBLE_AT = 0.004;

// The quad covers the pass's viewport exactly in clip space: WebXR renders each eye to its own
// viewport, so the ring is centred on each eye's axis and the two eyes fuse into one vignette
// around the whole view. A head-locked world quad sits IPD/2 off axis in every eye, which reads
// as a dark circle around each eye instead of one fused ring.
const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// r = 1 is the edge of the view (elliptical on wide views). The clear aperture closes from about
// the full view toward 0.55 as the strength rises, and the shade deepens with it. The centre of the
// view never darkens.
const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform float strength;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float inner = mix(1.05, 0.55, strength);
  float shade = smoothstep(inner, inner + 0.5, r) * (0.3 + 0.7 * strength);
  if (shade < 0.003) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, shade);
}`;

/**
 * The comfort vignette: a clip-space quad in its own scene, drawn in XR after the boards and
 * before the red hit flash, so the two stack. `update` takes `Locomotion.vignetteStrength` (0 to
 * the vignette cap) and darkens a radial edge band that closes in as the strength rises.
 */
export class ComfortVignette {
  readonly scene = new THREE.Scene();
  readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly uniforms = { strength: { value: 0 } };
  /** Debug: when set, shown instead of the locomotion strength, for pixel checks at a fixed pose. */
  hold: number | null = null;

  constructor() {
    this.scene.name = 'comfort-vignette';
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: this.uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.quad.name = 'comfort-vignette';
    this.quad.frustumCulled = false;
    this.quad.renderOrder = 9_000;
    this.quad.visible = false;
    this.scene.add(this.quad);
  }

  /** The shown strength as 0 to 1 of the cap, 0 when idle. */
  get strength(): number {
    return this.uniforms.strength.value;
  }

  /** True while the pass is worth rendering. */
  get active(): boolean {
    return this.quad.visible;
  }

  /** Sets the strength (`raw` is `Locomotion.vignetteStrength`, up to `DEFAULT_VIGNETTE.maxStrength`). */
  update(raw: number): void {
    const k = Math.min(1, Math.max(0, (this.hold ?? raw) / DEFAULT_VIGNETTE.maxStrength));
    this.uniforms.strength.value = k;
    this.quad.visible = k > VISIBLE_AT;
  }

  dispose(): void {
    this.quad.geometry.dispose();
    this.quad.material.dispose();
  }
}
