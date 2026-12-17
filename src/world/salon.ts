import * as THREE from 'three';
import { type Facing, templateById } from '../content/rooms.ts';
import { SALON_NAMES, type SalonTheme } from '../floor/generate.ts';
import { candleMaterial } from './candle-flame.ts';
import { fixtureBox, fixtureGeometry } from './fixture-geometry.ts';
import type { FloorWorld } from './floor-world.ts';
import { FLAME_KIND, type FlameQuad, flameQuadGeometry } from './hearth-coals.ts';
import type { InteriorFurnishingsAsset, InteriorPlacement } from './interior-furnishings.ts';
import { kitPart } from './puzzle-placement.ts';
import { SalonMusicBook } from './salon-music-book.ts';
import { SalonOrgan } from './salon-organ.ts';
import { createFloorContactShadow } from './table-decor.ts';

const DISPLAYS = {
  music: ['GrandOrgan', 'SalonHarp'],
  observatory: ['MeridianGlobe', 'SurveyScope'],
  glasshouse: ['GlassGarden', 'BotanicalBench'],
} as const;
export type SalonRoot = (typeof DISPLAYS)[SalonTheme][number] | 'PlanterGroup';
export interface SalonArt {
  readonly planter?: THREE.Object3D;
  readonly environment?: THREE.Texture | null;
  readonly kit: THREE.Object3D;
  readonly rug: THREE.Texture;
  readonly lancet: THREE.Texture;
}

// The stage looks out along +Z. The parent already carries the floor generator's quarter turn.
const ENTRY_YAW: Record<Facing, number> = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };

function lancet(x: number, bottom: number, width: number): THREE.BufferGeometry {
  const r = width / 2;
  const spring = width * 2;
  const outline = new THREE.Shape();
  outline.moveTo(-r, 0);
  outline.lineTo(r, 0);
  outline.absarc(0, spring, r, 0, Math.PI, false);
  outline.closePath();
  const geo = new THREE.ShapeGeometry(outline);
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, uv.getX(i) / width + 0.5, uv.getY(i) / (spring + r));
  return geo.translate(x, bottom, 0);
}

function backdrop(
  theme: SalonTheme,
  edge: number,
  trim: THREE.BufferGeometry[],
  walnut: THREE.BufferGeometry[],
): void {
  const column = (x: number, z: number) => {
    walnut.push(fixtureBox(0.145, 3.66, 0.15, x, 1.83, z, 0.019));
    for (const y of [0.13, 0.27, 3.12, 3.52])
      trim.push(fixtureBox(0.19, 0.056, 0.2, x, y, z, 0.008));
  };
  if (theme === 'observatory') {
    const y = 1.9;
    walnut.push(
      new THREE.CylinderGeometry(1.205, 1.205, 0.07, 64)
        .rotateX(Math.PI / 2)
        .translate(0, y, 0.015),
    );
    for (const radius of [1.21, 1.02, 0.63])
      trim.push(new THREE.TorusGeometry(radius, 0.017, 6, 64).translate(0, y, 0.059));
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 24;
      trim.push(
        fixtureBox(i % 4 === 0 ? 0.045 : 0.018, i % 4 === 0 ? 0.137 : 0.062, 0.02, 0, 1.12, 0.064)
          .rotateZ(a)
          .translate(0, y, 0),
      );
    }
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const arm = fixtureBox(0.068, 0.068, 0.96, 0, 0, 1.8, 0.012);
      trim.push(arm.rotateY(a).translate(0, 3.72, edge - 0.23));
      walnut.push(
        new THREE.CylinderGeometry(0.048, 0.048, 0.27, 10).translate(
          2.22 * Math.sin(a),
          3.855,
          edge - 0.23 + 2.22 * Math.cos(a),
        ),
      );
    }
    for (const radius of [1.37, 1.47, 2.22])
      trim.push(
        new THREE.TorusGeometry(radius, 0.029, 6, 64)
          .rotateX(Math.PI / 2)
          .translate(0, 3.72, edge - 0.23),
      );
  } else if (theme === 'music') {
    for (const sign of [-1, 1]) {
      column(sign * 1.27, 0);
      for (let tier = 0; tier < 3; tier++) {
        const arc = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(0, 3.62, 0.08),
          new THREE.Vector3(0.75 * sign, 2.91 + 0.1 * tier, 0.12),
          new THREE.Vector3(1.27 * sign, 3.52, 0.08),
        );
        trim.push(new THREE.TubeGeometry(arc, 18, 0.02, 6));
      }
    }
    // An echo rank opposite the harp. Keep the lower rail above the dado.
    const bank = edge - 0.23;
    walnut.push(fixtureBox(0.075, 2.18, 2.56, edge - 0.226, 2.18, bank - 0.92, 0.022));
    for (const sign of [-1, 1]) {
      const side = bank - 0.92 + sign * 1.21;
      trim.push(fixtureBox(0.085, 2.13, 0.057, edge - 0.289, 2.18, side, 0.01));
      for (const y of [1.3, 3.1]) {
        trim.push(
          fixtureBox(0.06, 0.127, 0.127, 0, 0, 0, 0.012)
            .rotateX(Math.PI / 4)
            .translate(edge - 0.324, y, side),
        );
      }
    }
    for (let i = -6; i <= 6; i++) {
      const h = 1.91 - 0.163 * Math.abs(i);
      const z = bank - 0.92 + i * 0.177;
      trim.push(
        new THREE.CylinderGeometry(0.068, 0.07, h, 12).translate(edge - 0.324, 1.23 + h / 2, z),
      );
      for (const y of [1.28, 1.2 + h])
        trim.push(
          new THREE.CylinderGeometry(0.081, 0.081, 0.045, 12).translate(edge - 0.324, y, z),
        );
      walnut.push(fixtureBox(0.014, 0.046, 0.085, edge - 0.391, 1.46, z));
    }
    for (const height of [1.13, 3.27])
      trim.push(fixtureBox(0.2, 0.06, 2.7, edge - 0.29, height, bank - 0.92, 0.01));
    for (let i = -9; i <= 9; i++)
      walnut.push(new THREE.CylinderGeometry(0.091, 0.091, 3.47, 12).translate(i * 0.127, 1.78, 0));
  } else {
    for (const z of [0, edge - 0.23, edge * 2 - 0.46]) {
      for (const side of [-1, 1]) column(side * (edge - 0.32), z);
      const arch = new THREE.CubicBezierCurve3(
        new THREE.Vector3(-edge + 0.32, 2.67, z),
        new THREE.Vector3(-edge + 0.32, 4.04, z),
        new THREE.Vector3(edge - 0.32, 4.04, z),
        new THREE.Vector3(edge - 0.32, 2.67, z),
      );
      walnut.push(new THREE.TubeGeometry(arch, 40, 0.062, 8));
      for (const offset of [-0.06, 0.06])
        trim.push(new THREE.TubeGeometry(arch, 40, 0.015, 6).translate(0, -0.02, offset));
    }
  }
}

function dressStage(
  group: THREE.Group,
  art: SalonArt,
  edge: number,
  theme: SalonTheme,
): () => void {
  const trim: THREE.BufferGeometry[] = [];
  const walnut: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const width = 1.08;
  const bottom = 0.69;
  const spring = bottom + width * 2;
  const wall = new THREE.Group();
  wall.position.z = -edge + 0.23;
  group.add(wall);
  for (const sign of [-1, 1]) {
    const x = sign * 1.88;
    glass.push(lancet(x, bottom, width));
    for (const [radius, thickness, z, batch] of [
      [width / 2 + 0.05, 0.069, 0.012, walnut],
      [width / 2, 0.017, 0.073, trim],
      [width / 2 + 0.109, 0.012, 0.048, trim],
    ] as const) {
      batch.push(
        new THREE.TorusGeometry(radius, thickness, 7, 32, Math.PI).translate(x, spring, z),
      );
      for (const side of [-1, 1])
        batch.push(
          new THREE.CylinderGeometry(thickness, thickness, spring - bottom, 8).translate(
            x + side * radius,
            (spring + bottom) / 2,
            z,
          ),
        );
    }
    walnut.push(fixtureBox(1.42, 0.11, 0.28, x, bottom - 0.045, 0.04, 0.02));
    trim.push(fixtureBox(1.46, 0.025, 0.3, x, bottom + 0.012, 0.04, 0.007));
    for (const y of [bottom + 0.1, spring]) {
      for (const side of [-1, 1])
        trim.push(fixtureBox(0.175, 0.06, 0.17, x + side * 0.59, y, 0.018, 0.012));
    }
    trim.push(
      fixtureBox(0.123, 0.123, 0.09, 0, 0, 0.058, 0.012)
        .rotateZ(Math.PI / 4)
        .translate(x, spring + 0.59, 0),
    );
  }
  backdrop(theme, edge, trim, walnut);
  const gilding = new THREE.MeshStandardMaterial({
    color: 0xe2ab59,
    metalness: 0.52,
    roughness: 0.38,
    emissive: 0x281506,
    envMap: art.environment ?? null,
    envMapIntensity: 0.62,
  });
  const wood = new THREE.MeshStandardMaterial({
    color: { music: 0x5c1922, observatory: 0x221f30, glasshouse: 0x34432a }[theme],
    roughness: 0.69,
    envMap: art.environment ?? null,
    envMapIntensity: 0.28,
    emissive: { music: 0x3e0d15, observatory: 0x171629, glasshouse: 0x132b20 }[theme],
  });
  const pane = new THREE.MeshBasicMaterial({ map: art.lancet, toneMapped: false });
  const cloth = new THREE.MeshBasicMaterial({ map: art.rug, color: 0xcaa988 });
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(edge * 1.04, edge * 0.78).rotateX(-Math.PI / 2),
    cloth,
  );
  rug.position.set(0, 0.006, 0.32);
  rug.name = 'salon-carpet';
  group.add(rug);
  const frames = new THREE.Mesh(fixtureGeometry(walnut), wood);
  frames.name = 'salon-walnut';
  const moldings = new THREE.Mesh(fixtureGeometry(trim), gilding);
  moldings.name = 'salon-gilding';
  const panes = new THREE.Mesh(fixtureGeometry(glass), pane);
  panes.name = 'salon-stained-glass';
  wall.add(frames, moldings, panes);
  return () => {
    for (const mesh of [rug, frames, moldings, panes]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  };
}

export function furnishSalon(
  world: FloorWorld,
  room: number,
  art: SalonArt,
  furnishings: InteriorFurnishingsAsset,
  placements: InteriorPlacement[],
  releases: (() => void)[],
  flameMaterials: THREE.ShaderMaterial[],
  reducedMotion: boolean,
): SalonOrgan | null {
  const placed = world.plan.rooms[room];
  const salon = placed.salon;
  if (!salon) return null;
  const { theme, entrance } = salon;
  const edge = templateById(placed.templateId).footprint.max[0];
  const stage = new THREE.Group();
  stage.name = SALON_NAMES[theme];
  stage.rotation.y = ENTRY_YAW[entrance];
  world.roomGroups[room].add(stage);
  stage.updateWorldMatrix(true, false);
  releases.push(dressStage(stage, art, edge, theme), () => stage.removeFromParent());

  const wicks: FlameQuad[] = [];
  const contact = createFloorContactShadow(0.36, 0.64);
  const tint = contact.geometry.getAttribute('decalTint');
  for (let i = 0; i < tint.count; i++) tint.setW(i, 0.41);
  const feet: THREE.BufferGeometry[] = [];
  const [feature, companion] = DISPLAYS[theme];
  function place(
    root: SalonRoot | 'DiningChair' | 'Candelabrum',
    x: number,
    z: number,
    yaw: number,
    scale = 1,
    assembly?: THREE.Group,
  ): THREE.Object3D {
    const object =
      assembly ??
      (root === 'DiningChair' || root === 'Candelabrum'
        ? furnishings.roots[root]
        : kitPart(art.kit, root)
      ).clone(true);
    object.name = `interior-${root}-${room}-${stage.children.length}`;
    object.position.set(x, 0, z);
    object.rotation.y = yaw;
    object.scale.multiplyScalar(scale);
    stage.add(object);
    const bounds = new THREE.Box3().setFromObject(object);
    object.position.y -= bounds.min.y;
    bounds.translate(new THREE.Vector3(0, -bounds.min.y, 0));
    releases.push(
      world.addFixtureCollider(room, { min: bounds.min.toArray(), max: bounds.max.toArray() }),
    );
    const [rx, rz] =
      root === feature ? [1.44, 0.93] : root === companion ? [0.95, 0.63] : [0.55, 0.55];
    feet.push(contact.geometry.clone().scale(rx, 1, rz).rotateY(yaw).translate(x, 0.009, z));
    if (root === 'Candelabrum') {
      object.traverse((node) => {
        if (!node.name.startsWith('Candelabrum_FlameSocket_')) return;
        const point = stage.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
        wicks.push({
          x: point.x,
          y: point.y - 0.006,
          z: point.z,
          seed: wicks.length * 2.39996,
          width: 0.096 * scale,
          height: 0.135 * scale,
          kind: FLAME_KIND.billboard,
        });
      });
    }
    const position = object.position.clone().applyQuaternion(stage.quaternion);
    placements.push({ room, theme, root, object, position, yaw: yaw + stage.rotation.y });
    return object;
  }
  const featureObject = place(feature, 0, theme === 'observatory' ? -edge * 0.47 : -edge + 1.16, 0);
  const side = theme === 'music' ? -1 : 1;
  place(companion, side * (edge - 1.15), -edge * 0.29, -side * Math.PI * 0.28);
  for (const sign of [-1, 1]) place('Candelabrum', sign * 2.24, -edge + 1.12, 0, 1.29);
  if (theme === 'music') {
    for (const sign of [-1, 1])
      place('DiningChair', sign * (edge - 0.98), edge * 0.35, Math.PI + sign * 0.81);
  } else if (theme === 'glasshouse') {
    if (art.planter) {
      const stand = new THREE.Group();
      for (const [x, z, size] of [
        [-0.16, -0.54, 2.24],
        [0.26, 0.16, 1.67],
        [-0.2, 0.63, 1.14],
      ]) {
        const pot = art.planter.clone(true);
        pot.scale.setScalar(size);
        pot.rotation.y = z * 2;
        pot.position.set(x, -0.008 * size, z);
        stand.add(pot);
      }
      place('PlanterGroup', -edge + 1.23, -edge * 0.28, 0, 1, stand);
    }
  } else {
    for (const z of [-0.45, 1.15])
      place('DiningChair', -edge + 0.87, z, Math.PI * 0.5 + Math.sign(z) * 0.26);
  }
  contact.geometry.dispose();
  contact.geometry = fixtureGeometry(feet);
  contact.name = 'salon-contact-shadows';
  contact.raycast = () => undefined;
  stage.add(contact);
  releases.push(() => {
    contact.geometry.dispose();
    contact.material.dispose();
  });
  const fire = new THREE.Mesh(flameQuadGeometry(wicks), candleMaterial(0, reducedMotion, true));
  fire.name = 'salon-candle-flames';
  fire.raycast = () => undefined;
  fire.geometry.computeBoundingSphere();
  if (fire.geometry.boundingSphere) fire.geometry.boundingSphere.radius += 0.2;
  flameMaterials.push(fire.material);
  stage.add(fire);
  releases.push(() => fire.geometry.dispose());
  if (theme !== 'music') return null;
  // Share the trim and candle finishes to leave two material slots for the score and key numbers.
  const trim = stage.getObjectByName('salon-gilding') as THREE.Mesh;
  const candle = stage.getObjectByName('Candelabrum_ClockIvory') as THREE.Mesh;
  stage.traverse((part) => {
    if (
      part instanceof THREE.Mesh &&
      (part.material.name === 'DiningPolishedBrass' || part.material.name === 'AntiqueBrass')
    )
      part.material = trim.material;
  });
  const book = new SalonMusicBook(
    stage,
    world.plan.seed,
    (stage.getObjectByName('salon-walnut') as THREE.Mesh).material,
    trim.material,
    candle.material,
  );
  book.object.updateWorldMatrix(true, true);
  const base = new THREE.Box3().setFromObject(book.object);
  releases.push(
    world.addFixtureCollider(room, { min: base.min.toArray(), max: base.max.toArray() }),
  );
  const organ = new SalonOrgan(
    room,
    featureObject,
    world.plan.seed,
    book,
    candle.material,
    trim.material,
  );
  releases.push(() => organ.dispose());
  return organ;
}
