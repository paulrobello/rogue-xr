import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { kitPart } from './puzzle-placement.ts';

/** One opaque draw per sconce. The authored wick and light sockets stay in kit space. */
export function torchSconce(source: THREE.Object3D): THREE.Group {
  const mount = new THREE.Group();
  source.updateWorldMatrix(true, true);
  mount.name = source.name;
  for (const name of ['SocketTorchLight', 'StoneTorchFlame']) {
    const part = kitPart(source, name);
    const copy = part.clone(true);
    const inverse = source.matrixWorld.clone().invert();
    inverse.multiply(part.matrixWorld).decompose(copy.position, copy.quaternion, copy.scale);
    mount.add(copy);
  }

  const pieces: THREE.BufferGeometry[] = [];
  const iron = 0x514440,
    bronze = 0xa65a2f,
    brass = 0xe0a455;
  const add = (geo: THREE.BufferGeometry, tint: number): void => {
    const p = geo.getAttribute('position');
    const normals = geo.getAttribute('normal');
    const rgb = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
    const color = new THREE.Color(tint);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i);
      const heat = Math.max(0, 1 - Math.hypot(x, y - 0.45, z - 0.17) / 0.16);
      const grain = 0.91 + 0.09 * Math.sin(173 * x + 73 * y + 61 * z);
      const upwards = normals.getY(i);
      const glint = Math.max(0, 0.78 * normals.getZ(i) + 0.56 * upwards - 0.28 * normals.getX(i));
      const light = grain * (0.42 + 0.19 * upwards + 0.35 * glint);
      const spec = 0.31 * glint ** 14;
      rgb.setXYZ(
        i,
        color.r * light + spec + 0.46 * heat,
        color.g * light + spec * 0.73 + 0.14 * heat,
        color.b * light + spec * 0.42 + 0.018 * heat,
      );
    }
    geo.setAttribute('color', rgb);
    pieces.push(geo);
  };
  const turned = (profile: [number, number][], tint: number): void => {
    const path = profile.map(([r, y]) => new THREE.Vector2(r, y));
    add(new THREE.LatheGeometry(path, 24).translate(0, 0, 0.17), tint);
  };
  turned(
    [
      [0, 0.249],
      [0.016, 0.255],
      [0.023, 0.28],
      [0.045, 0.285],
      [0.048, 0.305],
      [0.074, 0.333],
      [0.084, 0.367],
      [0.088, 0.399],
      [0.105, 0.425],
      [0.103, 0.436],
      [0.089, 0.436],
      [0.08, 0.399],
      [0, 0.39],
    ],
    bronze,
  );
  for (const [y, r, t] of [
    [0.283, 0.044, 0.005],
    [0.315, 0.061, 0.006],
    [0.391, 0.087, 0.006],
    [0.43, 0.104, 0.007],
  ]) {
    add(new THREE.TorusGeometry(r, t, 4, 22).rotateX(Math.PI / 2).translate(0, y, 0.17), brass);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const arc = new THREE.CatmullRomCurve3(
      [
        [0.04, 0.292],
        [0.078, 0.335],
        [0.092, 0.39],
        [0.104, 0.428],
        [0.097, 0.472],
        [0.077, 0.493],
      ].map(([r, y]) => new THREE.Vector3(r * Math.cos(a), y, 0.17 + r * Math.sin(a))),
    );
    add(new THREE.TubeGeometry(arc, 6, 0.0065, 4), iron);
    add(
      new THREE.SphereGeometry(0.011, 5, 3).translate(
        0.094 * Math.cos(a),
        0.386,
        0.17 + 0.094 * Math.sin(a),
      ),
      brass,
    );
  }
  for (const [r, front, tint] of [
    [0.077, 0.022, iron],
    [0.068, 0.03, brass],
    [0.059, 0.038, bronze],
  ]) {
    add(
      new THREE.CylinderGeometry(r, r, front + 0.042, 20)
        .rotateX(Math.PI / 2)
        .scale(1, 1.72, 1)
        .translate(0, 0.159, (front - 0.042) / 2),
      tint,
    );
  }
  for (const y of [0.067, 0.25])
    add(new THREE.SphereGeometry(0.012, 6, 3).translate(0, y, 0.038), brass);
  const arm = new THREE.CatmullRomCurve3(
    [
      [0, 0.157, 0.01],
      [0, 0.144, 0.098],
      [0, 0.174, 0.156],
      [0, 0.26, 0.17],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
  );
  add(new THREE.TubeGeometry(arm, 8, 0.021, 6), iron);
  add(
    new THREE.TorusGeometry(0.041, 0.008, 5, 14).rotateY(Math.PI / 2).translate(0, 0.203, 0.108),
    brass,
  );
  const body = new THREE.Mesh(
    mergeGeometries(pieces),
    new THREE.MeshBasicMaterial({ vertexColors: true }),
  );
  body.name = 'fluted-bronze-brazier';
  mount.add(body);
  return mount;
}
