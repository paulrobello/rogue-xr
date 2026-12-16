import * as THREE from 'three';
import { CanvasLabel } from '../combat-view/canvas-label.ts';
import { rankClueRooms } from '../floor/clue-routes.ts';
import type { FloorPlan } from '../floor/generate.ts';
import type { FloorWorld } from './floor-world.ts';
import type { InteriorPlacement } from './interior-furnishings.ts';
import { findPuzzleMount, wallSeat } from './puzzle-placement.ts';

/** A service note must be readable without unlocking the passage or solving another puzzle. */
export function serviceNoteRooms(plan: FloorPlan, entry = 0): number[] {
  const reachable = new Set([entry]);
  for (const room of reachable) {
    for (const edge of plan.connections) {
      if (edge.puzzleGate) continue;
      const [a, b] = edge;
      if (a.room === room) reachable.add(b.room);
      if (b.room === room) reachable.add(a.room);
    }
  }
  const rooms = [...reachable].filter(
    (room) =>
      room !== plan.hiddenPassage?.source.room &&
      room !== plan.guardianRoom &&
      !plan.rooms[room].decorOnly,
  );
  if (!plan.spreadClues || !plan.hiddenPassage) return rooms;
  const otherClues = [
    plan.dispatchRoom?.replyRoom,
    plan.speakingPipes?.receiverRoom,
    plan.reliquary?.clueRoom,
  ];
  return rankClueRooms(
    plan,
    plan.hiddenPassage.source.room,
    rooms,
    otherClues.filter((r): r is number => r !== undefined),
  );
}

function noteMount(world: FloorWorld, props: readonly InteriorPlacement[]) {
  const rooms = serviceNoteRooms(world.plan, world.stairEntry?.room);
  for (const room of rooms) {
    const parent = world.roomGroups[room];
    parent.updateWorldMatrix(true, true);
    const inverse = parent.matrixWorld.clone().invert();
    // Shallow wall fixtures, including the loose gears, can sit behind the
    // walking collider probe. Reserve their whole footprint, even after pickup.
    const fixtures = parent.children
      .filter((child) => child.position.y > 0 && child instanceof THREE.Group)
      .map((child) =>
        new THREE.Box3().setFromObject(child).applyMatrix4(inverse).expandByScalar(0.22),
      );
    const mount = findPuzzleMount(world, [room], props, undefined, 0.49, 0.88, undefined, fixtures);
    if (mount) return mount;
  }
  return wallSeat(world, rooms[0], 'S');
}

export function mountServiceNote(
  world: FloorWorld,
  props: readonly InteriorPlacement[],
  count: number,
) {
  if (typeof document === 'undefined' || !document.createElement('canvas').getContext('2d'))
    return null;
  const mount = noteMount(world, props);
  const label = new CanvasLabel(960, 476, 0.51, false);
  const note = new THREE.Group();
  note.name = 'service-knock-note-card';
  const paper = new THREE.Mesh(
    new THREE.BoxGeometry(0.52, 0.264, 0.006),
    new THREE.MeshStandardMaterial({ color: 0xc9a66b, roughness: 0.9 }),
  );
  paper.name = 'service-knock-note-paper';

  const pinMaterial = new THREE.MeshStandardMaterial({
    color: 0xb18b45,
    metalness: 0.62,
    roughness: 0.38,
  });
  const pinGeometry = new THREE.CylinderGeometry(0.009, 0.008, 0.012, 10);
  for (const x of [-0.231, 0.231]) {
    const pin = new THREE.Mesh(pinGeometry, pinMaterial);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(x, 0.11, 0.011);
    paper.add(pin);
  }
  const lines = [
    'Service door',
    `Knock ${count} times on the brass circle.`,
    'Leave at most 1 second between knocks.',
    'Wait 3 seconds in silence, then pull.',
  ];
  label.mesh.name = 'service-knock-note';
  label.mesh.userData.labelText = lines.join('\n');
  // The center sits ahead of raised seams that can cross the top line of the note.
  note.position.copy(world.plan.spreadClues ? mount.center : mount.wallSurface);
  note.rotation.y = mount.yaw;
  note.translateZ(0.016);
  paper.position.z = 0.002;
  label.mesh.position.z = 0.006;
  note.rotation.z = -0.048;
  note.add(paper, label.mesh);
  label.draw((ctx, w, h) => {
    ctx.fillStyle = '#392217';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#eddaaf';
    ctx.fillRect(12, 12, w - 24, h - 24);
    ctx.strokeStyle = '#82512a';
    ctx.lineWidth = 3;
    ctx.strokeRect(29, 29, w - 58, h - 58);
    ctx.fillStyle = '#6c2319';
    ctx.textAlign = 'center';
    ctx.font = 'bold 62px Georgia, serif';
    ctx.fillText(lines[0], w / 2, 113);
    ctx.fillRect(340, 141, 280, 4);
    ctx.fillStyle = '#392217';
    ctx.font = 'bold 49px Georgia, serif';
    ctx.fillText(lines[1], w / 2, 226, w - 92);
    ctx.font = '44px Georgia, serif';
    ctx.fillText(lines[2], w / 2, 308, w - 92);
    ctx.fillText(lines[3], w / 2, 381, w - 92);
  });
  world.roomGroups[mount.room].add(note);
  return {
    room: mount.room,
    object: note,
    dispose() {
      note.removeFromParent();
      label.dispose();
      paper.geometry.dispose();
      paper.material.dispose();
      pinGeometry.dispose();
      pinMaterial.dispose();
    },
  };
}
