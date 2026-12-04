import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import type { BorrowedLightState } from '../rules/borrowed-light.ts';

const KEY_TRAVEL = 0.48;
const KEY_TURN = 0.24;
const DIAL_TURN = 0.18;
const QUARTER_TURN = Math.PI / 2;
const KEYHOLE = new THREE.Vector3(-0.178, 0.78, 0.121);
const DIAL = new THREE.Vector3(0.149, 0.792, 0.117);

type KeyFlight = {
  readonly from: THREE.Vector3;
  readonly arrive: () => void;
  age: number;
};

export class OpticalRelay {
  readonly object = new THREE.Group();
  readonly socket: THREE.Mesh;
  readonly dial: THREE.Mesh;
  private readonly key = new THREE.Group();
  private readonly lockCore = new THREE.Group();
  private readonly knob = new THREE.Group();
  private readonly lens: THREE.Mesh;
  private readonly status?: CanvasLabel;
  private readonly resources: { dispose(): void }[] = [];
  private flight?: KeyFlight;
  private dialFrom = 0;
  private dialTarget = 0;
  private dialAge = DIAL_TURN;
  private alignment?: number;

  constructor(brass: THREE.Material, glass: THREE.Material) {
    this.object.name = 'borrowed-light-optical-relay';
    const bronze = new THREE.MeshStandardMaterial({
      color: 0x654323,
      metalness: 0.52,
      roughness: 0.43,
    });
    const enamel = new THREE.MeshStandardMaterial({
      color: 0x153330,
      metalness: 0.18,
      roughness: 0.43,
    });
    const ivory = new THREE.MeshBasicMaterial({ color: 0xffe2a0 });
    const inset = new THREE.MeshBasicMaterial({ color: 0x110e0a });
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    this.resources.push(bronze, enamel, ivory, inset, hidden);

    this.box('borrowed-light-relay-base', [0.68, 0.085, 0.33], [0, 0.0425, 0], bronze);
    this.box('relay-base-rim', [0.6, 0.028, 0.267], [0, 0.091, 0], brass);
    this.box('borrowed-light-relay-post', [0.18, 0.57, 0.19], [0, 0.353, 0], bronze);
    for (const y of [0.139, 0.567]) {
      this.box('relay-post-collar', [0.226, 0.047, 0.232], [0, y, 0], brass);
    }
    const cabinet = new THREE.Shape();
    cabinet.moveTo(-0.34, 0.64);
    cabinet.lineTo(0.34, 0.64);
    cabinet.lineTo(0.34, 0.91);
    cabinet.lineTo(0.269, 1.004);
    cabinet.lineTo(-0.269, 1.004);
    cabinet.lineTo(-0.34, 0.91);
    cabinet.closePath();
    this.mesh(
      'borrowed-light-relay-panel',
      this.extrude(cabinet, 0.158, 0.014),
      bronze,
    ).position.z = -0.081;
    this.box('relay-enamel-face', [0.624, 0.267, 0.023], [0, 0.793, 0.081], enamel);
    for (const x of [-0.294, 0.294]) {
      for (const y of [0.675, 0.91]) {
        this.disc('relay-face-screw', 0.012, 0.012, brass).position.set(x, y, 0.099);
      }
    }

    this.lockCore.name = 'relay-lock-core';
    this.lockCore.position.copy(KEYHOLE);
    this.object.add(this.lockCore);
    this.disc('relay-lock-bezel', 0.085, 0.033, bronze).position.copy(KEYHOLE).z -= 0.024;
    this.disc('relay-lock-recess', 0.06, 0.017, inset).position.copy(KEYHOLE).z -= 0.013;
    const lock = new THREE.Shape();
    lock.absarc(0, 0, 0.066, 0, Math.PI * 2, false);
    const keyhole = new THREE.Path();
    keyhole.absarc(0, 0.009, 0.019, -Math.PI / 3, (4 * Math.PI) / 3, false);
    keyhole.lineTo(-0.014, -0.035);
    keyhole.lineTo(0.014, -0.035);
    keyhole.closePath();
    lock.holes.push(keyhole);
    this.mesh('relay-keyhole', this.extrude(lock, 0.009, 0.004), brass, this.lockCore);

    this.key.name = 'borrowed-light-relay-seated-key';
    this.mesh(
      'relay-key-bow',
      new THREE.TorusGeometry(0.039, 0.008, 8, 24),
      brass,
      this.key,
    ).position.set(0, 0.046, 0.079);
    this.box('relay-key-neck', [0.018, 0.027, 0.017], [0, 0.011, 0.079], brass, this.key);
    this.disc('relay-key-shaft', 0.011, 0.145, brass, this.key).position.z = 0.012;
    this.box('relay-key-ward', [0.021, 0.031, 0.025], [0, -0.014, -0.045], brass, this.key);
    this.object.add(this.key);
    this.key.visible = false;

    this.disc('relay-dial-bezel', 0.124, 0.029, brass).position.copy(DIAL).z -= 0.019;
    this.disc('relay-dial-face', 0.114, 0.017, inset).position.copy(DIAL).z -= 0.004;
    this.knob.name = 'relay-dial-knob';
    this.knob.position.copy(DIAL);
    this.object.add(this.knob);
    const wheel = new THREE.Shape();
    for (let i = 0; i < 64; i++) {
      const a = (i * Math.PI * 2) / 64;
      const radius = i % 4 < 2 ? 0.071 : 0.064;
      if (i === 0) wheel.moveTo(radius, 0);
      else wheel.lineTo(radius * Math.cos(a), radius * Math.sin(a));
    }
    wheel.closePath();
    this.mesh('relay-knurled-knob', this.extrude(wheel, 0.029, 0.003), brass, this.knob);
    this.disc('relay-knob-inset', 0.045, 0.012, enamel, this.knob).position.z = 0.032;
    const pointer = new THREE.Shape();
    pointer.moveTo(-0.009, 0.022);
    pointer.lineTo(0.009, 0.022);
    pointer.lineTo(0, 0.064);
    pointer.closePath();
    this.mesh('relay-dial-pointer', new THREE.ShapeGeometry(pointer), ivory, this.knob).position.z =
      0.04;

    this.box('relay-lens-stand', [0.095, 0.11, 0.081], [0, 1.046, 0.007], bronze);
    this.disc('relay-lens-holder', 0.081, 0.078, bronze).position.set(0, 1.108, 0.007);
    this.mesh('relay-lens-rim', new THREE.TorusGeometry(0.066, 0.012, 8, 24), brass).position.set(
      0,
      1.108,
      0.052,
    );
    this.lens = this.mesh('relay-fitted-lens', new THREE.SphereGeometry(0.06, 20, 10), glass);
    this.lens.scale.z = 0.37;
    this.lens.position.set(0, 1.108, 0.046);
    this.lens.visible = false;

    this.socket = this.box(
      'borrowed-light-relay-install',
      [0.178, 0.17, 0.085],
      KEYHOLE.toArray(),
      hidden,
    );
    this.dial = this.disc('borrowed-light-relay-align', 0.124, 0.08, hidden);
    this.dial.position.copy(DIAL);
    if (typeof document !== 'undefined' && document.createElement('canvas').getContext('2d')) {
      const markings = new CanvasLabel(384, 384, 0.226);
      markings.mesh.name = 'relay-dial-markings';
      markings.mesh.position.copy(DIAL).z += 0.024;
      markings.draw((ctx, w) => {
        ctx.translate(w / 2, w / 2);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = 'bold 55px Georgia';
        ctx.fillStyle = ctx.strokeStyle = '#ffe2a0';
        ctx.lineWidth = 3;
        for (let i = 0; i < 4; i++) {
          const a = i * QUARTER_TURN;
          const x = Math.sin(a);
          const y = -Math.cos(a);
          ctx.beginPath();
          ctx.moveTo(118 * x, 118 * y);
          ctx.lineTo(129 * x, 129 * y);
          ctx.stroke();
          ctx.fillText(String(i + 1), 156 * x, 156 * y);
        }
      });
      this.object.add(markings.mesh);
      this.resources.push(markings);
      this.status = new CanvasLabel(768, 170, 0.56, false);
      this.status.mesh.name = 'borrowed-light-relay-status';
      this.status.mesh.position.set(0, 0.976, 0.114);
      this.object.add(this.status.mesh);
      this.resources.push(this.status);
    }
  }

  private mesh<G extends THREE.BufferGeometry>(
    name: string,
    geometry: G,
    material: THREE.Material,
    parent = this.object,
  ): THREE.Mesh<G, THREE.Material> {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    parent.add(mesh);
    this.resources.push(geometry);
    return mesh;
  }

  private box(
    name: string,
    size: [number, number, number],
    position: [number, number, number],
    material: THREE.Material,
    parent = this.object,
  ): THREE.Mesh {
    const mesh = this.mesh(name, new THREE.BoxGeometry(...size), material, parent);
    mesh.position.set(...position);
    return mesh;
  }

  private disc(
    name: string,
    radius: number,
    depth: number,
    material: THREE.Material,
    parent = this.object,
  ): THREE.Mesh {
    return this.mesh(
      name,
      new THREE.CylinderGeometry(radius, radius, depth, 24).rotateX(Math.PI / 2),
      material,
      parent,
    );
  }

  private extrude(shape: THREE.Shape, depth: number, bevel: number): THREE.ExtrudeGeometry {
    return new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
      curveSegments: 10,
    });
  }

  pickupKey(): THREE.Group {
    const model = this.key.clone(true);
    model.name = 'borrowed-light-key-model';
    model.visible = true;
    return model;
  }

  get inserting(): boolean {
    return this.flight !== undefined;
  }

  insertKey(from: THREE.Vector3, arrive: () => void): void {
    this.flight = { from: this.object.worldToLocal(from.clone()), arrive, age: 0 };
    this.key.position.copy(this.flight.from);
    this.key.rotation.set(-0.48, 0.64, 0);
    this.key.visible = true;
  }

  sync(state: BorrowedLightState, notch: number, ready: boolean, immediate: boolean): void {
    const installed = state.relayInstalled === true;
    this.lens.visible = installed;
    if (!this.flight || immediate) {
      this.flight = undefined;
      this.key.visible = installed;
      this.key.position.copy(KEYHOLE);
      this.key.rotation.set(0, 0, installed ? -QUARTER_TURN : 0);
      this.lockCore.rotation.z = this.key.rotation.z;
    }
    const alignment = state.alignment ?? 0;
    if (immediate || this.alignment === undefined) {
      this.dialTarget = this.knob.rotation.z = -alignment * QUARTER_TURN;
      this.dialAge = DIAL_TURN;
    } else if (this.alignment !== alignment) {
      const step = (alignment - this.alignment + 4) % 4;
      this.dialFrom = this.knob.rotation.z;
      this.dialTarget -= (step === 3 ? -1 : step) * QUARTER_TURN;
      this.dialAge = 0;
    }
    this.alignment = alignment;
    const message = installed
      ? ready
        ? 'Aligned'
        : `Key notch ${notch} · dial ${alignment + 1}`
      : state.relayFound && state.keyFound
        ? 'Select the keyhole'
        : state.keyFound
          ? 'Find the relay lens'
          : state.relayFound
            ? 'Find the alignment key'
            : 'Recover the lens and key';
    this.status?.draw((ctx, w, h) => {
      ctx.fillStyle = '#193431';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#b98948';
      ctx.lineWidth = 7;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = '#ffe2a0';
      ctx.textAlign = 'center';
      ctx.font = 'bold 65px Georgia';
      ctx.fillText('Optical Relay', w / 2, 79, w - 38);
      ctx.font = '46px system-ui';
      ctx.fillText(message, w / 2, 144, w - 38);
    });
  }

  update(dt: number): void {
    if (this.dialAge < DIAL_TURN) {
      this.dialAge = Math.min(this.dialAge + dt, DIAL_TURN);
      const fraction = THREE.MathUtils.smoothstep(this.dialAge, 0, DIAL_TURN);
      this.knob.rotation.z = THREE.MathUtils.lerp(this.dialFrom, this.dialTarget, fraction);
    }
    const flight = this.flight;
    if (!flight) return;
    flight.age += dt;
    const travel = THREE.MathUtils.smoothstep(flight.age, 0, KEY_TRAVEL);
    const turn = THREE.MathUtils.smoothstep(flight.age - KEY_TRAVEL, 0, KEY_TURN);
    this.key.position.lerpVectors(flight.from, KEYHOLE, travel);
    this.key.position.y += Math.sin(Math.PI * travel) * 0.18;
    this.key.rotation.set(-0.48 * (1 - travel), 0.64 * (1 - travel), -QUARTER_TURN * turn);
    this.lockCore.rotation.z = this.key.rotation.z;
    if (flight.age >= KEY_TRAVEL + KEY_TURN) {
      this.flight = undefined;
      flight.arrive();
    }
  }

  dispose(): void {
    this.flight = undefined;
    for (const resource of this.resources) resource.dispose();
  }
}
