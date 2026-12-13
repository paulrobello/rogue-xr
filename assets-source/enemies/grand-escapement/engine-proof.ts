import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { type ActorClip, loadEnemyAsset } from '/src/enemies/enemy-asset.ts';
import { PALETTE } from '/src/palette.ts';
import { loadPbrSet } from '/src/world/materials.ts';

/** Show the shipped skin, shared metals, glow and frozen tint at the seated viewing distance.
 * Sample the authored pose at the exact event time, without gameplay overlays or hit flashes. */
export async function mountAutomatonProof(id: string, width: number, height: number) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  document.body.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.void);
  const camera = new THREE.PerspectiveCamera(50, width / height, 0.05, 50);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 8),
    new THREE.MeshStandardMaterial({ color: PALETTE.walnut, roughness: 0.8 }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const candle = new THREE.PointLight(PALETTE.candle, 6, 0, 1.6);
  candle.position.set(-1.0, 1.8, 1.4);
  const key = new THREE.DirectionalLight('#ffe2b8', 1.8);
  key.position.set(1.4, 2.6, 2.0);
  const rim = new THREE.DirectionalLight('#ffb070', 1.2);
  rim.position.set(-0.6, 2.0, -2.4);
  scene.add(candle, key, rim, new THREE.HemisphereLight('#ffe8c8', '#2a2018', 0.35));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  pmrem.dispose();

  const materials = await loadPbrSet('/assets/materials', {
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
  });
  const asset = await loadEnemyAsset(id, { materials });
  const actor = asset.spawn();
  const unbound = Object.entries(asset.manifest.materialSlots)
    .filter(([, slot]) => slot.set && !materials.materials.has(slot.set))
    .map(([name]) => name);
  actor.object.rotation.y = -Math.PI;
  scene.add(actor.object);
  const top = asset.manifest.bounds.max[1];
  const pose = (clip: ActorClip, time: number) => {
    actor.reset();
    if (clip === 'frozen') actor.freeze();
    actor.mixer.stopAllAction();
    const action = actor.action(clip);
    action.reset().setEffectiveWeight(1);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    action.time = time;
    actor.mixer.update(0);
    camera.fov = 73;
    camera.updateProjectionMatrix();
    camera.position.set(0.45, 1.2, 2.6);
    camera.lookAt(0, clip === 'death' ? 0.3 : top * 0.5, 0);
    renderer.render(scene, camera);
    return {
      clip,
      time,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      unbound,
    };
  };
  pose('idle', 0.5);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  return { pose };
}
