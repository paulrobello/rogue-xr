import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import {
  BRASS_CACHE_VERSION,
  ENCOUNTER_CONTENT_VERSION,
  RETURN_PASSAGES_VERSION,
} from '../../src/combat/encounter-choice.ts';
import { templateById } from '../../src/content/rooms.ts';
import { commissionPlan } from '../../src/rules/commissions.ts';
import { floorSeedFor } from '../../src/rules/run.ts';
import { type FloorView, mountFloorView } from '../../src/world/floor-view.ts';
import { dressHeroRooms, fetchHeroRooms } from '../../src/world/hero-rooms.ts';
import type { InteriorFurnishingsAsset } from '../../src/world/interior-furnishings.ts';
import { roomStyleFor, roomStyleKitFromScene } from '../../src/world/room-styles.ts';
import { stoneRoomKitFromScene } from '../../src/world/stone-rooms.ts';
import { HERO_ROOMS, parseStudyManifest, type StudyAsset } from '../../src/world/study-room.ts';
import { nodeGeometryLoader } from './gltf-node.ts';

/** One `findPuzzleMount` call that returned a mount, with the dress step that made it. */
export interface RecordedMount {
  step: string;
  key: string | undefined;
  room: number;
  center: THREE.Vector3;
  wallSurface: THREE.Vector3;
  yaw: number;
  halfWidth: number;
  depth: number;
  fullHeight: number | undefined;
  /** Placed without a wall probe: measure from the wall a ray finds behind `wallSurface` at its height. */
  anchorToWall?: boolean;
}

/** `refuse` holds placement keys the test's `findPuzzleMount` wrapper answers with null. */
export const recorded: { step: string; mounts: RecordedMount[]; refuse: Set<string> } = {
  step: '',
  mounts: [],
  refuse: new Set(),
};

/** The dark-circuit switchboard's own wall plan when `findPuzzleMount` finds no bay. */
export const SWITCHBOARD_FALLBACK = 'dark-circuit-fallback';

export function recordMount(
  args: readonly unknown[],
  mount: { room: number; center: THREE.Vector3; wallSurface: THREE.Vector3; yaw: number },
): void {
  recorded.mounts.push({
    step: recorded.step,
    key: args[3] as string | undefined,
    room: mount.room,
    center: mount.center.clone(),
    wallSurface: mount.wallSurface.clone(),
    yaw: mount.yaw,
    halfWidth: (args[4] as number | undefined) ?? 0.66,
    depth: (args[5] as number | undefined) ?? 1.4,
    fullHeight: args[6] as number | undefined,
  });
}

const read = async (path: string): Promise<THREE.Group> => {
  const bytes = Uint8Array.from(await readFile(path));
  return (await nodeGeometryLoader().parseAsync(bytes.buffer, '')).scene;
};

export interface AuditAssets {
  rooms: { id: string; asset: StudyAsset }[];
  closedHall: StudyAsset;
  finishes: ReturnType<typeof roomStyleKitFromScene>;
  stone: ReturnType<typeof stoneRoomKitFromScene>;
  instruments: THREE.Group;
  interiors: InteriorFurnishingsAsset;
  stairs: Map<1 | 2, THREE.Object3D>;
  alchemy: THREE.Group;
  archive: THREE.Group;
  commission: THREE.Group;
  calibration: THREE.Group;
  brassKey: THREE.Group;
  panels: THREE.Group;
  manifests: Awaited<ReturnType<typeof fetchHeroRooms>>;
}

const studyAsset = (manifest: ReturnType<typeof parseStudyManifest>, scene: THREE.Group) =>
  ({
    manifest,
    textures: [],
    instantiate: () => scene.clone(true),
    dispose() {},
  }) as StudyAsset;

let cached: Promise<AuditAssets> | undefined;
/** Loads every model once; floors clone from these. */
export function loadAuditAssets(): Promise<AuditAssets> {
  cached ??= (async () => {
    const manifestOf = async (dir: string, id: string) =>
      parseStudyManifest(
        JSON.parse(await readFile(`public/assets/rooms/${dir}/${id}.manifest.json`, 'utf8')),
      );
    const manifests = await fetchHeroRooms(HERO_ROOMS, (id) => manifestOf(id, id));
    const rooms = await Promise.all(
      manifests.manifests.map(async (m) => ({
        id: m.template.id,
        asset: studyAsset(
          m,
          await read(`public/assets/rooms/${m.template.id}/${m.template.id}.glb`),
        ),
      })),
    );
    const closed = await manifestOf('hall-closed', 'hall');
    const closedHall = studyAsset(closed, await read('public/assets/rooms/hall-closed/hall.glb'));
    const prop = (name: string) => read(`public/assets/props/${name}/${name}.glb`);
    const [finishes, stone, instruments, furnishing, stairwell, alchemy, specimens, archive] =
      await Promise.all([
        prop('architectural-finishes'),
        prop('stone-dungeon-kit'),
        prop('puzzle-instruments'),
        prop('interior-furnishings'),
        prop('stairwell'),
        prop('alchemy-kit'),
        prop('conservatory-specimens'),
        prop('archive-kit'),
      ]);
    const [commission, calibration, brassKey, panels] = await Promise.all([
      prop('commission-kit'),
      prop('calibration-kit'),
      prop('brass-key-kit'),
      prop('panel-kit'),
    ]);
    const roots = {} as Record<string, THREE.Object3D>;
    for (const name of [
      'DoorSingle',
      'DoorDouble',
      'DoorArched',
      'Curtain',
      'DiningChair',
      'DiningTable',
      'Bookcase',
      'Candelabrum',
      'WallClock',
      'ClockworkArmor',
      'FramedPainting',
    ]) {
      const root = furnishing.getObjectByName(name);
      if (!root) throw Error(`interior-furnishings: ${name} missing`);
      roots[name] = root;
    }
    const combined = new THREE.Group();
    combined.add(alchemy.clone(true), specimens);
    const up = stairwell.getObjectByName('StairUp');
    const down = stairwell.getObjectByName('StairDown');
    if (!up || !down) throw Error('stair landings missing');
    return {
      rooms,
      closedHall,
      finishes: roomStyleKitFromScene(finishes),
      stone: stoneRoomKitFromScene(stone),
      instruments,
      interiors: { scene: furnishing, roots } as unknown as InteriorFurnishingsAsset,
      stairs: new Map<1 | 2, THREE.Object3D>([
        [1, up],
        [2, down],
      ]),
      alchemy: combined,
      archive,
      commission,
      calibration,
      brassKey,
      panels,
      manifests,
    };
  })();
  return cached;
}

/** Mounts a floor and dresses it in `main.ts` order, tagging each step's mounts. */
export function dressAuditFloor(
  runSeed: string,
  floorNumber: 1 | 2 | 3,
  a: AuditAssets,
  control?: (view: FloorView) => void,
  version = ENCOUNTER_CONTENT_VERSION,
): { view: FloorView; steps: Map<string, Set<THREE.Object3D>>; surface: Set<THREE.Object3D> } {
  const seed = floorSeedFor(runSeed, floorNumber);
  const view = mountFloorView(new THREE.Scene(), new THREE.Group(), seed, {
    floorNumber,
    runSeed,
    contentVersion: version,
    templates: a.manifests.templates,
  });
  const plan = view.world.plan;
  const meshes = () => {
    const out = new Set<THREE.Object3D>();
    view.world.group.traverse((n) => {
      if (n instanceof THREE.Mesh) out.add(n);
    });
    return out;
  };
  const steps = new Map<string, Set<THREE.Object3D>>();
  // A station mounted in one step can receive its art in a later one (the counterweight's assay
  // case arrives with the calibration kit), so a mesh belongs to the step that mounted its station.
  const stationStep = new Map<THREE.Object3D, string>();
  const stationOf = (n: THREE.Object3D): THREE.Object3D | undefined => {
    for (let p: THREE.Object3D | null = n; p?.parent; p = p.parent)
      if (view.world.roomGroups.includes(p.parent as THREE.Group)) return p;
    return undefined;
  };
  let before = new Set<THREE.Object3D>();
  const step = (name: string, run: () => void) => {
    recorded.step = name;
    before = meshes();
    const stations = new Set(view.world.roomGroups.flatMap((g) => g.children));
    run();
    for (const g of view.world.roomGroups)
      for (const child of g.children) if (!stations.has(child)) stationStep.set(child, name);
    for (const n of meshes()) {
      if (before.has(n)) continue;
      const station = stationOf(n);
      const owner = (station && stationStep.get(station)) ?? name;
      const added = steps.get(owner) ?? new Set<THREE.Object3D>();
      steps.set(owner, added);
      added.add(n);
    }
  };
  const needsStyles = plan.rooms.some((_, i) => roomStyleFor(plan, i, floorNumber));
  const chime =
    (floorNumber !== 3 && view.world.stairEntry) ||
    plan.prismAnnex ||
    plan.pendulumGallery ||
    plan.borrowedLight ||
    plan.drumGallery ||
    plan.floatElevator ||
    plan.shadowStencil ||
    plan.springTension
      ? a.instruments
      : undefined;
  const stair = a.stairs.get(floorNumber as 1 | 2);
  if (floorNumber !== 3 && view.world.stairEntry && stair) view.dressStairs(stair);
  dressHeroRooms(
    view,
    a.rooms.map((r) => r.asset),
    null,
    needsStyles ? a.finishes : undefined,
    floorNumber === 1 ? a.closedHall : undefined,
    a.stone,
  );
  const furnish =
    Boolean(view.pressure) || floorNumber === 2 || plan.rooms.some((room) => room.decorOnly);
  if (furnish) view.setFurnishings(a.interiors, [], false);
  const surface = meshes();
  if (chime) step('chimes', () => view.dressChimes(chime));
  if (floorNumber > 1 && version >= RETURN_PASSAGES_VERSION)
    step('conservatory', () =>
      view.dressConservatory(
        a.alchemy,
        a.archive,
        [0, 1, 2].map(() => {
          const texture = new THREE.Texture();
          texture.image = { width: 800, height: 1000 };
          return texture;
        }),
        runSeed,
        false,
      ),
    );
  if (version >= RETURN_PASSAGES_VERSION && floorNumber !== 3) {
    const kind = commissionPlan(floorNumber === 1 ? seed : runSeed);
    if (floorNumber === 1 || kind === 'recovery')
      step('commission', () => view.dressCommission(a.commission, kind, false));
  }
  if (chime && version >= RETURN_PASSAGES_VERSION && floorNumber !== 3)
    step('calibration', () =>
      view.dressCalibration(
        a.calibration,
        chime,
        floorNumber === 1 ? seed : runSeed,
        () => ({ object: new THREE.Group(), width: 0.3, height: 0.4, dispose() {} }),
        false,
      ),
    );
  // The game mounts the stand on floor 2 whenever the floor below holds a brass cache.
  if (version >= BRASS_CACHE_VERSION && (plan.brassCache || floorNumber === 2))
    step('brass-key', () => view.dressBrassKey(a.brassKey));
  if (plan.hiddenPassage) step('panels', () => view.dressPanels(a.panels, false));
  if (chime && plan.dispatchRoom) step('dispatch', () => view.dressDispatch(chime, runSeed, false));
  if (plan.speakingPipes)
    step('speaking-pipes', () => view.dressSpeakingPipes(chime, runSeed, false));
  if (plan.valvehouse) step('valvehouse', () => view.dressValvehouse(runSeed, false));
  if (plan.reliquary) step('reliquary', () => view.dressReliquary(runSeed, false));
  if (chime && plan.prismAnnex) step('prism', () => view.dressPrism(chime, runSeed, false));
  if (plan.pendulumGallery)
    step('pendulum', () =>
      view.dressPendulumGallery(
        chime,
        runSeed,
        false,
        () => 'ignored',
        () => {},
      ),
    );
  if (plan.borrowedLight)
    step('borrowed-light', () => view.dressBorrowedLight(chime, runSeed, false, null));
  if (plan.floatElevator)
    step('float-elevator', () => view.dressFloatElevator(chime, runSeed, false, null));
  if (plan.shadowStencil)
    step('shadow-stencil', () => view.dressShadowStencil(chime, runSeed, false, null));
  if (plan.springTension)
    step('spring-tension', () => view.dressSpringTension(chime, runSeed, false, null));
  if (plan.darkCircuit)
    step('dark-circuit', () => {
      const mounts = recorded.mounts.length;
      view.dressDarkCircuit(runSeed, false, null);
      const board = view.darkCircuit?.object.getObjectByName('dark-circuit-board');
      if (recorded.mounts.length > mounts || !view.darkCircuit || !board) return;
      // dark-circuit.ts seats the board 75 mm in front of the wall plane it chose.
      const wallSurface = board.position
        .clone()
        .add(
          new THREE.Vector3(0, 0, -0.075).applyAxisAngle(
            new THREE.Vector3(0, 1, 0),
            board.rotation.y,
          ),
        );
      recorded.mounts.push({
        step: 'dark-circuit',
        key: SWITCHBOARD_FALLBACK,
        room: view.darkCircuit.room,
        center: wallSurface.clone(),
        wallSurface,
        yaw: board.rotation.y,
        halfWidth: 0.79,
        depth: 1.05,
        fullHeight: 2.08,
        anchorToWall: true,
      });
    });
  if (plan.drumGallery)
    step('drum-gallery', () =>
      view.dressDrumGallery(
        chime,
        runSeed,
        false,
        null,
        () => {},
        () => {},
      ),
    );
  step('stone-furnishings', () => view.dressStoneFurnishings(a.stone));
  step('themed-furnishings', () => view.dressThemedFurnishings(a.stone));
  if (plan.crownKeyRoom !== undefined) step('crown-key', () => view.dressCrownKey());
  if (control) step('control', () => control(view));
  return { view, steps, surface };
}

type Side = 0 | 1 | 2;
interface Tris {
  v: number[];
  side: Side[];
  name: string[];
}

function trisOf(meshesIn: Iterable<THREE.Object3D>, stopAt: THREE.Object3D): Tris {
  const out: Tris = { v: [], side: [], name: [] };
  const a = new THREE.Vector3();
  for (const node of meshesIn) {
    if (!(node instanceof THREE.Mesh)) continue;
    const material = Array.isArray(node.material) ? node.material[0] : node.material;
    if (material?.transparent) continue;
    let visible = true;
    for (let n: THREE.Object3D | null = node; n && n !== stopAt; n = n.parent)
      if (!n.visible) visible = false;
    if (!visible) continue;
    const pos = node.geometry.getAttribute('position');
    const index = node.geometry.getIndex();
    const count = index ? index.count : pos.count;
    const side = (material?.side ?? 0) as Side;
    const instances = node instanceof THREE.InstancedMesh ? node.count : 1;
    const instance = new THREE.Matrix4();
    for (let k = 0; k < instances; k++) {
      const matrix = node.matrixWorld.clone();
      if (node instanceof THREE.InstancedMesh) {
        node.getMatrixAt(k, instance);
        matrix.multiply(instance);
      }
      const world: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        a.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        world.push(a.x, a.y, a.z);
      }
      for (let i = 0; i < count; i++) {
        const vi = index ? index.getX(i) : i;
        out.v.push(world[vi * 3], world[vi * 3 + 1], world[vi * 3 + 2]);
        if (i % 3 === 2) {
          out.side.push(side);
          out.name.push(node.name);
        }
      }
    }
  }
  return out;
}

/** Distance along (ox,oy,oz)+t*(dx,dy,dz) to the nearest triangle in `tris` facing the ray. */
function firstHit(
  tris: Tris,
  ids: readonly number[],
  o: readonly [number, number, number],
  d: readonly [number, number, number],
  hit?: { tri: number },
): number | undefined {
  let best: number | undefined;
  const v = tris.v;
  for (const t of ids) {
    const i = t * 9;
    const e1x = v[i + 3] - v[i],
      e1y = v[i + 4] - v[i + 1],
      e1z = v[i + 5] - v[i + 2];
    const e2x = v[i + 6] - v[i],
      e2y = v[i + 7] - v[i + 1],
      e2z = v[i + 8] - v[i + 2];
    const px = d[1] * e2z - d[2] * e2y,
      py = d[2] * e2x - d[0] * e2z,
      pz = d[0] * e2y - d[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    // A face whose normal (e1 x e2) opposes the ray has a positive determinant.
    const side = tris.side[t];
    if (side === 0 && det < 0) continue;
    if (side === 1 && det > 0) continue;
    const inv = 1 / det;
    const tx = o[0] - v[i],
      ty = o[1] - v[i + 1],
      tz = o[2] - v[i + 2];
    const u = (tx * px + ty * py + tz * pz) * inv;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y,
      qy = tz * e1x - tx * e1z,
      qz = tx * e1y - ty * e1x;
    const w = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
    if (w < 0 || u + w > 1) continue;
    const dist = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (dist > 0 && (best === undefined || dist < best)) {
      best = dist;
      if (hit) hit.tri = t;
    }
  }
  return best;
}

export interface ReliefRow {
  fixture: string;
  step: string;
  kit: string;
  seed: string;
  floor: number;
  room: number;
  /** Station-local z of the fixture's rearmost visible front surface above the wall plane. */
  gap: number;
  /** Largest wall relief behind a fixture-covered sample. */
  relief: number;
  /** Smallest fixture-front minus room-front depth over fixture-covered samples. */
  clearance: number;
  yMin: number;
  yMax: number;
  samples: number;
  /** Samples where room trim is in front of the fixture's first surface. */
  buried: number;
  /** Height range of the buried samples. */
  buriedY: [number, number] | null;
  /** Fixture mesh names that were the first surface at buried samples. */
  buriedBy: string[];
  /** Room mesh names whose trim stood in front of the fixture at buried samples. */
  trimBy: string[];
  /** Fixture triangles inside the measurement box; zero means nothing was placed at this mount. */
  fixtureTris: number;
}

/** Wall relief steps larger than this are doorways and alcoves, which mounts avoid. */
const RELIEF_CUTOFF = 0.2;
const STEP = 0.04;
const BURIED_EPS = 0.003;

export function measureFloor(
  runSeed: string,
  floorNumber: 1 | 2 | 3,
  a: AuditAssets,
  control?: (view: FloorView) => void,
  version = ENCOUNTER_CONTENT_VERSION,
): ReliefRow[] {
  recorded.mounts = [];
  const { view, steps, surface } = dressAuditFloor(runSeed, floorNumber, a, control, version);
  const world = view.world;
  world.group.updateMatrixWorld(true);
  const plan = world.plan;
  const roomTris = new Map<number, Tris>();
  const surfaceTris = (room: number) => {
    let t = roomTris.get(room);
    if (!t) {
      const own = [...surface].filter((n) => {
        for (let p: THREE.Object3D | null = n; p; p = p.parent)
          if (p === world.roomGroups[room]) return true;
        return false;
      });
      t = trisOf(own, world.roomGroups[room]);
      roomTris.set(room, t);
    }
    return t;
  };
  const rows: ReliefRow[] = [];
  for (const m of recorded.mounts) {
    const group = world.roomGroups[m.room];
    const added = [...(steps.get(m.step) ?? [])].filter((n) => {
      for (let p: THREE.Object3D | null = n; p; p = p.parent) if (p === group) return true;
      return false;
    });
    const fixture = trisOf(added, group);
    const room = surfaceTris(m.room);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), m.yaw);
    const inwardLocal = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const origin = group.localToWorld(m.wallSurface.clone());
    const n = inwardLocal.clone().transformDirection(group.matrixWorld);
    if (m.anchorToWall) {
      const from = origin.clone().addScaledVector(n, 0.5);
      const all = Array.from({ length: room.side.length }, (_, i) => i);
      const wall = firstHit(room, all, [from.x, from.y, from.z], [-n.x, -n.y, -n.z]);
      if (wall === undefined) throw Error(`no wall behind ${m.key} in room ${m.room}`);
      origin.copy(from).addScaledVector(n, -wall);
    }
    const lateral = new THREE.Vector3(0, 1, 0).cross(n).normalize();
    const reach = Math.max(m.depth, 0.6) + 0.3;
    const box = new THREE.Box3();
    for (const s of [-1, 1])
      for (const z of [-0.3, reach])
        for (const y of [0, 2.6])
          box.expandByPoint(
            origin
              .clone()
              .addScaledVector(lateral, s * (m.halfWidth + 0.05))
              .addScaledVector(n, z)
              .setY(y),
          );
    const near = (t: Tris): number[] => {
      const ids: number[] = [];
      for (let i = 0; i < t.side.length; i++) {
        const lo = [Infinity, Infinity, Infinity],
          hi = [-Infinity, -Infinity, -Infinity];
        for (let k = 0; k < 3; k++)
          for (let c = 0; c < 3; c++) {
            const val = t.v[i * 9 + k * 3 + c];
            if (val < lo[c]) lo[c] = val;
            if (val > hi[c]) hi[c] = val;
          }
        if (
          hi[0] >= box.min.x &&
          lo[0] <= box.max.x &&
          hi[1] >= box.min.y &&
          lo[1] <= box.max.y &&
          hi[2] >= box.min.z &&
          lo[2] <= box.max.z
        )
          ids.push(i);
      }
      return ids;
    };
    const fixtureIds = near(fixture);
    const roomIds = near(room);
    const dir: [number, number, number] = [-n.x, -n.y, -n.z];
    let gap = Infinity,
      relief = -Infinity,
      clearance = Infinity,
      yMin = Infinity,
      yMax = -Infinity,
      samples = 0,
      buried = 0,
      buriedMin = Infinity,
      buriedMax = -Infinity;
    const culprits = new Set<string>();
    const trim = new Set<string>();
    if (fixtureIds.length) {
      for (let x = -m.halfWidth; x <= m.halfWidth + 1e-9; x += STEP) {
        for (let y = 0.05; y <= 2.5; y += STEP) {
          const start = origin
            .clone()
            .addScaledVector(lateral, x)
            .addScaledVector(n, reach)
            .setY(y);
          const o: [number, number, number] = [start.x, start.y, start.z];
          const hit = { tri: -1 };
          const f = firstHit(fixture, fixtureIds, o, dir, hit);
          if (f === undefined) continue;
          const zf = reach - f;
          const roomHit = { tri: -1 };
          const r = firstHit(room, roomIds, o, dir, roomHit);
          const zr = r === undefined ? -Infinity : reach - r;
          if (r === undefined || zr >= RELIEF_CUTOFF) {
            // No room surface behind the fixture, or one far in front of the wall plane (a hearth or
            // coffer the ray starts inside): not a relief sample. A hall wall can stand 50-75 mm
            // behind the mount's plane, so a surface behind it still measures clearance.
            continue;
          }
          samples++;
          gap = Math.min(gap, zf);
          relief = Math.max(relief, zr);
          clearance = Math.min(clearance, zf - zr);
          if (zf - zr < -BURIED_EPS) {
            buried++;
            culprits.add(fixture.name[hit.tri]);
            trim.add(room.name[roomHit.tri]);
            buriedMin = Math.min(buriedMin, y);
            buriedMax = Math.max(buriedMax, y);
          }
          yMin = Math.min(yMin, y);
          yMax = Math.max(yMax, y);
        }
      }
    }
    const room0 = plan.rooms[m.room];
    const style = roomStyleFor(plan, m.room, floorNumber) ?? view.stoneRooms.get(m.room) ?? 'baked';
    rows.push({
      fixture: `${m.step}:${m.key ?? '-'}`,
      step: m.step,
      kit: `${templateById(room0.templateId).id}/${style}`,
      seed: runSeed,
      floor: floorNumber,
      room: m.room,
      gap: samples ? gap : Number.NaN,
      relief: samples ? relief : Number.NaN,
      clearance: samples ? clearance : Number.NaN,
      yMin: samples ? yMin : Number.NaN,
      yMax: samples ? yMax : Number.NaN,
      samples,
      buried,
      buriedY: buried ? [buriedMin, buriedMax] : null,
      buriedBy: [...culprits],
      trimBy: [...trim],
      fixtureTris: fixtureIds.length,
    });
  }
  view.dispose();
  return rows;
}

/** Fixture rows that differ only by an instance number share one family. */
export function fixtureFamily(fixture: string): string {
  return fixture
    .replace(/(themed-(shelf|light))-\d+/, '$1')
    .replace(/(wizard-portrait|caretaker|specimen|calibration-gear|return-spring)-\d+/, '$1');
}
