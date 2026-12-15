import {
  createStandardHand,
  createXrSession,
  type FoveationLevel,
  type StandardHand,
  type XrSessionOptions,
} from '@par/xr-workspace';
import * as THREE from 'three';
import type { ActionBus } from '../core/actions.ts';
import { registerDiag } from '../diag/diag.ts';
import { WORKSPACE_COLORS } from '../palette.ts';
import { createHandCalibration } from './hand-calibration.ts';
import { createHandDepthPass } from './hand-depth.ts';
import type { TrackedPalm } from './hand-menu-glyph.ts';
import { createTrackedHandOffset, HAND_HORIZONTAL_OFFSET } from './hand-offset.ts';
import { createLaser } from './laser.ts';
import { readThumbstick, type Vec2 } from './locomotion.ts';

/** Seated play: local-floor keeps the floor plane; medium foveation per the Quest 3 guide. */
export const XR_SESSION_OPTIONS = {
  referenceSpaces: ['local-floor', 'local'],
  foveation: 'medium',
} as const satisfies XrSessionOptions;

type Side = 'left' | 'right';

interface TrackedSource {
  readonly assetReady: Promise<boolean>;
  update(deltaSeconds: number): void;
  hide(): void;
  aim(hit: number | null, visible: boolean): void;
  readonly input: XRInputSource | null;
  readonly visual: StandardHand;
  readonly hand: THREE.XRHandSpace;
  readonly indexFingertip: THREE.Vector3 | null;
  readonly palm: TrackedPalm | null;
  readonly grip: THREE.Object3D | null;
  readonly pinch: THREE.Object3D | null;
  /** The WebXR target-ray space: its -Z axis is where the controller points. */
  readonly ray: THREE.Object3D;
}

/** A per-handedness pair; null while that hand has no tracked input. */
export interface HandPair<T> {
  left: T | null;
  right: T | null;
}

export interface XrSticks {
  /** `[x, forward]` per hand, after `readThumbstick`; zero when that hand has no gamepad. */
  left: Vec2;
  right: Vec2;
}

export interface XrRig {
  readonly handsReady: Promise<boolean[]>;
  supported(): Promise<boolean>;
  enter(): Promise<void>;
  exit(): Promise<void>;
  readonly presenting: boolean;
  handTrackingActive(side?: Side): boolean;
  updateViewer(frame?: XRFrame): void;
  updateHands(deltaSeconds: number, frame?: XRFrame): void;
  sticks(): XrSticks;
  /** Whether gamepad button `index` of the `side` controller is down (false while untracked). */
  buttonPressed(side: Side, index: number): boolean;
  /** Controller grips or tracked palms by handedness, null while that hand is not tracked. */
  grips(): HandPair<THREE.Object3D>;
  /** WebXR target-ray objects (pointing, -Z) by handedness. */
  rays(): HandPair<THREE.Object3D>;
  controllerRays(): HandPair<THREE.Object3D>;
  /** Tracked index fingertips in world space. A controller has no physical fingertip. */
  indexFingertips(): HandPair<THREE.Vector3>;
  pinchGrip(side: Side): THREE.Object3D | null;
  trackedHand(side: Side): THREE.XRHandSpace | null;
  trackedPalm(side: Side): TrackedPalm | null;
  /** Draws in-world boards against nearer hands in the same pass. */
  renderBoards(boards: THREE.Scene): void;
  warmBoardShaders(boards: THREE.Scene): Promise<void>;
  /**
   * Aims each controller's pointer beam (hidden for tracked hands and outside XR) and returns the
   * scene holding the beams, for a pass drawn after the menu boards. A hit distance ends that
   * hand's beam on what it points at; null draws the idle length.
   */
  updateLasers(hits: HandPair<number>, menuVisible: boolean): THREE.Scene;
  /** Changes the session's foveation; applied at once while presenting and at every session start. */
  setFoveation(level: FoveationLevel): void;
  dispose(): void;
}

export interface XrRigOptions {
  /** Foveation the session starts with. Default `XR_SESSION_OPTIONS.foveation` (medium). */
  foveation?: FoveationLevel;
  /** Collect raw joint and rendered fingertip distances for an owner fit check. */
  calibrateHands?: boolean;
  /** Applies the fixed inward tracked-hand translation. Enabled by default. */
  handOffset?: boolean;
}

/**
 * Owns the immersive session, both tracked inputs and the brass-tinted toolkit hands. `rig` is the
 * player's locomotion root; controllers and hands are parented to it so moving the rig moves them.
 */
export function createXrRig(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  rig: THREE.Group,
  camera: THREE.Camera,
  actions: ActionBus,
  options: XrRigOptions = {},
): XrRig {
  renderer.xr.enabled = true;
  const calibration = options.calibrateHands ? createHandCalibration(rig) : null;
  if (calibration) registerDiag('handCalibration', calibration.log);
  const handOffset = options.handOffset ?? true;
  registerDiag('handOffset', () => ({
    enabled: handOffset,
    offsetMm: handOffset ? HAND_HORIZONTAL_OFFSET * 1000 : 0,
  }));
  const handVisuals = new THREE.Group();
  handVisuals.name = 'player-hand-visuals';
  scene.add(handVisuals);
  const handDepth = createHandDepthPass(renderer, scene, handVisuals);

  const laserScene = new THREE.Scene();
  laserScene.name = 'controller-lasers';
  const sources: TrackedSource[] = [0, 1].map((index) => {
    const controller = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);
    const hand = renderer.xr.getHand(index);
    // three.js leaves controller grip space unposed for XRHand sources.
    const palmGrip = new THREE.Group();
    palmGrip.visible = false;
    palmGrip.name = 'tracked-palm-grip';
    const pinch = new THREE.Group();
    pinch.name = 'tracked-pinch';
    const eye = new THREE.Vector3();
    rig.add(palmGrip, pinch);
    const visual = createStandardHand({
      handColor: WORKSPACE_COLORS.handColor,
      armColor: WORKSPACE_COLORS.armColor,
      armNearFade: false,
      theme: {
        hand: {
          color: '#b87333',
          roughness: 0.42,
          metalness: 0.78,
          emissive: '#241006',
          emissiveIntensity: 0.08,
        },
        sleeve: {
          color: '#2b1014',
          roughness: 0.78,
          metalness: 0.12,
          emissive: '#090304',
          emissiveIntensity: 0.03,
        },
      },
    });
    const laser = createLaser(laserScene);
    const offset = createTrackedHandOffset(rig, visual.root, handOffset);
    const correctedTip = new THREE.Vector3();
    let hasSkinnedHand = false;
    void visual.assetReady.then((ready) => {
      hasSkinnedHand = ready;
    });
    const palm: TrackedPalm = {
      position: new THREE.Vector3(),
      forward: visual.palmForward,
      backNormal: new THREE.Vector3(),
      get surfaceOffset() {
        // The cartoon fallback has a thicker palm than the skinned model.
        return hasSkinnedHand ? 0.017 : 0.028;
      },
    };
    let input: XRInputSource | null = null;
    controller.addEventListener('connected', (event) => {
      input = (event as unknown as { data: XRInputSource }).data;
    });
    controller.addEventListener('disconnected', () => {
      input = null;
      palmGrip.visible = false;
      offset.reset();
      visual.hide();
    });
    rig.add(controller, grip, hand);
    visual.hide();
    handVisuals.add(visual.root);
    return {
      update(deltaSeconds: number) {
        offset.reset();
        const side = input?.handedness;
        if (!input || (side !== 'left' && side !== 'right')) {
          visual.hide();
          return;
        }
        if (input.hand) {
          visual.update(hand, camera, side, deltaSeconds);
          offset.apply(side);
          palmGrip.visible =
            hand.visible &&
            visual.root.visible &&
            !!hand.joints.wrist?.visible &&
            controller.visible;
          if (palmGrip.visible) {
            rig.worldToLocal(palmGrip.position.copy(visual.palmPosition).add(offset.world));
            camera.getWorldPosition(eye);
            palmGrip.lookAt(eye);
            pinch.visible =
              !!hand.joints['index-finger-tip']?.visible && !!hand.joints['thumb-tip']?.visible;
            if (pinch.visible) {
              rig.worldToLocal(
                pinch.position.lerpVectors(visual.indexTip, visual.thumbTip, 0.5).add(offset.world),
              );
              pinch.lookAt(eye);
            }
          }
        } else {
          visual.updateController(grip, camera, side, input.gamepad, deltaSeconds);
        }
      },
      hide() {
        visual.hide();
        laser.follow(controller, null, false);
      },
      aim(hit: number | null, visible: boolean) {
        laser.follow(controller, hit, visible);
        if (input?.hand) laser.beam.visible = false;
      },
      get input() {
        return input;
      },
      get indexFingertip() {
        return input?.hand && visual.root.visible && hand.joints['index-finger-tip']?.visible
          ? correctedTip.copy(visual.indexTip).add(offset.world)
          : null;
      },
      get palm() {
        const wrist = hand.joints.wrist;
        if (!input?.hand || !visual.root.visible || !wrist?.visible) return null;
        // The WebXR wrist's -Y points out of the palm.
        wrist.updateWorldMatrix(true, false);
        palm.backNormal.set(0, 1, 0).transformDirection(wrist.matrixWorld);
        palm.position.copy(visual.palmPosition).add(offset.world);
        return palm;
      },
      hand,
      assetReady: visual.assetReady,
      visual,
      get pinch() {
        return input?.hand && palmGrip.visible && pinch.visible ? pinch : null;
      },
      get grip() {
        return input?.hand ? (palmGrip.visible ? palmGrip : null) : grip;
      },
      ray: controller,
    };
  });

  const session = createXrSession(renderer, {
    ...XR_SESSION_OPTIONS,
    foveation: options.foveation ?? XR_SESSION_OPTIONS.foveation,
    onStart: () => actions.emit({ type: 'enter-xr' }),
    onEnd: () => {
      for (const source of sources) source.hide();
      actions.emit({ type: 'exit-xr' });
    },
    onReset: () => actions.emit({ type: 'recenter' }),
  });

  return {
    handsReady: Promise.all(sources.map((source) => source.assetReady)),
    supported: () => session.supported(),
    enter: () => session.enter(),
    exit: () => session.exit(),
    get presenting() {
      return session.presenting;
    },
    handTrackingActive: (side) =>
      sources.some(({ input }) => input?.hand && (!side || input.handedness === side)),
    updateViewer(frame) {
      if (!session.presenting) return;
      const pose = session.update(frame);
      if (pose) applyViewerPose(camera, pose);
    },
    updateHands(deltaSeconds, frame) {
      for (const source of sources) source.update(deltaSeconds);
      if (calibration && frame) {
        const reference = renderer.xr.getReferenceSpace();
        if (reference) calibration.sample(frame, reference, sources);
      }
    },
    sticks() {
      const out: XrSticks = { left: [0, 0], right: [0, 0] };
      for (const { input } of sources) {
        const side = input?.handedness;
        const axes = input?.gamepad?.axes;
        if (axes && (side === 'left' || side === 'right')) out[side] = readThumbstick(axes);
      }
      return out;
    },
    buttonPressed(side, index) {
      const source = sources.find((s) => s.input?.handedness === side);
      return !source?.input?.hand && Boolean(source?.input?.gamepad?.buttons[index]?.pressed);
    },
    grips: () => byHand(sources, (source) => source.grip),
    rays: () =>
      byHand(sources, (source) => (source.input?.hand && !source.grip ? null : source.ray)),
    controllerRays: () => byHand(sources, (source) => (source.input?.hand ? null : source.ray)),
    indexFingertips: () => byHand<THREE.Vector3>(sources, (source) => source.indexFingertip),
    pinchGrip: (side) => sources.find((source) => source.input?.handedness === side)?.pinch ?? null,
    trackedHand: (side) =>
      sources.find((s) => s.input?.handedness === side && s.input.hand && s.hand.visible)?.hand ??
      null,
    trackedPalm: (side) =>
      sources.find((source) => source.input?.handedness === side)?.palm ?? null,
    async warmBoardShaders(boards) {
      await renderer.compileAsync(boards, camera);
      await handDepth.warm(boards, camera);
    },
    renderBoards(boards) {
      if (session.presenting) handDepth.render(boards, camera);
      else renderer.render(boards, camera);
    },
    updateLasers(hits, menuVisible) {
      for (const source of sources) {
        const side = source.input?.handedness;
        if (side === 'left' || side === 'right') {
          source.aim(
            hits[side],
            session.presenting && !!source.grip && !(menuVisible && source.input?.hand),
          );
        } else source.aim(null, false);
      }
      return laserScene;
    },
    setFoveation: (level) => session.setFoveation(level),
    dispose() {
      handDepth.dispose();
      session.dispose();
    },
  };
}

/**
 * Puts the head camera (a child of the rig) at this frame's viewer pose. three.js only does that
 * inside render(), so without it the frame's logic before render reads last frame's head, and on
 * a session's first frame the zeroed head: the seated recenter then lifted the rig by its 1 m
 * maximum instead of to standing eye height.
 */
export function applyViewerPose(
  head: THREE.Object3D,
  pose: { readonly transform: Pick<XRRigidTransform, 'position' | 'orientation'> },
): void {
  const { position: p, orientation: q } = pose.transform;
  head.position.set(p.x, p.y, p.z);
  head.quaternion.set(q.x, q.y, q.z, q.w);
}

function byHand<T>(
  sources: readonly TrackedSource[],
  pick: (source: TrackedSource) => T | null,
): HandPair<T> {
  const out: HandPair<T> = { left: null, right: null };
  for (const source of sources) {
    const side = source.input?.handedness;
    if (side === 'left' || side === 'right') out[side] = pick(source);
  }
  return out;
}
