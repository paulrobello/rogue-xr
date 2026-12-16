import * as THREE from 'three';
import { Stream } from '../core/rng.ts';
import type { FloorWorld } from './floor-world.ts';

const PUFFS = 8;
const BURST_SECONDS = 1.85;
// The aperture lies between the third and fourth blades, behind their forward lips.
const OUTLET = new THREE.Matrix4().makeTranslation(0, 2.103, 0.122);

interface RoomVent {
  readonly poses: THREE.Matrix4[];
  readonly grates: THREE.Matrix4[];
  readonly interval: number;
  readonly phase: number;
}

/** A single shared draw alternates pressure bleeds between wall louvers and deck grates. */
export class WallVentSteam {
  private readonly plume: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly vents = new Map<number, RoomVent>();
  private reducedMotion: boolean;
  private elapsed = 0;
  private activeRoom = -1;
  private activeBurst = -1;

  constructor(
    private readonly world: FloorWorld,
    reducedMotion = false,
  ) {
    this.reducedMotion = reducedMotion;
    const geometry = new THREE.BufferGeometry();
    const positions: number[] = [];
    const ids: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < PUFFS; i++) {
      const base = i * 4;
      positions.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0);
      ids.push(i, i, i, i);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('puff', new THREE.Float32BufferAttribute(ids, 1));
    geometry.setIndex(indices);
    const material = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, floorJet: { value: false } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute float puff;
        uniform float time;
        uniform bool floorJet;
        varying vec2 vCoord;
        varying float vAge;
        varying float vPuff;
        void main() {
          vAge = (time - puff * 0.095) / 1.17;
          vPuff = puff;
          float age = clamp(vAge, 0.0, 1.0);
          vec3 center = vec3(
            sin(puff * 2.4) * (0.055 + 0.055 * age) + 0.08 * age * age,
            0.22 * age * age + 0.007 * sin(puff),
            0.38 * age
          );
          if (floorJet) {
            center.x *= 1.8;
            center.y = 0.62 * age - 0.12 * age * age;
            center.z = 0.17 * sin(5.3 * puff) + 0.07 * age;
          }
          vec4 eye = modelViewMatrix * vec4(center, 1.0);
          vec2 radius = vec2(0.042 + 0.10 * age, 0.025 + 0.095 * age);
          if (floorJet) radius *= vec2(1.35, 1.9);
          eye.xy += position.xy * radius;
          vCoord = position.xy;
          gl_Position = projectionMatrix * eye;
        }
      `,
      fragmentShader: `
        varying vec2 vCoord;
        varying float vAge;
        varying float vPuff;
        void main() {
          if (vAge <= 0.0 || vAge >= 1.0) discard;
          vec2 p = vCoord + 0.115 * vec2(
            sin(4.1 * vCoord.y + 1.55 * vPuff + 2.1 * vAge),
            sin(3.7 * vCoord.x + 2.71 * vPuff - 1.7 * vAge));
          float edge = 1.0 - smoothstep(0.16, 1.0, dot(p,p));
          float alpha = 0.24 * edge * sin(vAge * 3.14159) * (1.0 - 0.48 * vAge);
          gl_FragColor = vec4(vec3(0.73, 0.78, 0.78), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.plume = new THREE.Mesh(geometry, material);
    this.plume.name = 'wall-louver-steam';
    this.plume.matrixAutoUpdate = false;
    this.plume.frustumCulled = false;
    this.plume.raycast = () => undefined;
    this.plume.visible = false;
    world.roomGroups.forEach((room, index) => {
      const poses: THREE.Matrix4[] = [];
      const grates: THREE.Matrix4[] = [];
      room.updateWorldMatrix(true, true);
      const inverse = room.matrixWorld.clone().invert();
      room.traverse((node) => {
        const wall: THREE.Matrix4[] | undefined = node.userData.serviceVentPoses;
        const deck: THREE.Matrix4[] | undefined = node.userData.floorVentPoses;
        if (!wall && !deck) return;
        const transform = new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld);
        for (const local of wall ?? [])
          poses.push(transform.clone().multiply(local).multiply(OUTLET));
        for (const local of deck ?? []) grates.push(transform.clone().multiply(local));
      });
      if (!poses.length && !grates.length) return;
      const rng = Stream.fromKey(`${world.plan.seed}:louver-steam:${index}`);
      this.vents.set(index, {
        poses: rng.shuffle(poses),
        grates: rng.shuffle(grates),
        interval: grates.length ? rng.int(4, 6) : rng.int(8, 13),
        phase: rng.int(0, 5),
      });
    });
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced) this.plume.visible = false;
  }

  update(dt: number): void {
    if (this.reducedMotion) return;
    this.elapsed += dt;
    const room = this.world.current;
    const vent = this.vents.get(room);
    if (!vent) {
      this.plume.visible = false;
      return;
    }
    const clock = this.elapsed + vent.phase;
    const burst = Math.floor(clock / vent.interval);
    const time = clock % vent.interval;
    this.plume.visible = time < BURST_SECONDS;
    if (!this.plume.visible) return;
    if (room !== this.activeRoom || burst !== this.activeBurst) {
      this.activeRoom = room;
      this.activeBurst = burst;
      const alternating = vent.grates.length > 0 && vent.poses.length > 0;
      const floorJet = alternating ? burst % 2 === 0 : vent.grates.length > 0;
      const sources = floorJet ? vent.grates : vent.poses;
      const index = alternating ? Math.floor(burst / 2) : burst;
      this.plume.material.uniforms.floorJet.value = floorJet;
      this.plume.name = floorJet ? 'floor-grate-steam' : 'wall-louver-steam';
      this.plume.matrix.copy(sources[index % sources.length]);
      this.plume.matrixWorldNeedsUpdate = true;
      this.world.roomGroups[room].add(this.plume);
    }
    this.plume.material.uniforms.time.value = time;
  }

  dispose(): void {
    this.plume.removeFromParent();
    this.plume.geometry.dispose();
    this.plume.material.dispose();
  }
}
