import { createPointer, createStickRadialNavigation } from '@par/xr-workspace';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BatchedText, configureTextBuilder } from 'troika-three-text';
import { glb_sha256 as alchemyRevision } from '../assets-source/props/alchemy-kit/manifest.json';
import { assets as portraitAssets } from '../assets-source/props/alchemy-kit/portraits/manifest.json';
import { sha256 as architecturalFinishRevision } from '../assets-source/props/architectural-finishes/report.json';
import { glb_sha256 as archiveRevision } from '../assets-source/props/archive-kit/manifest.json';
import { glb_sha256 as brassKeyRevision } from '../assets-source/props/brass-key-kit/manifest.json';
import { glb_sha256 as calibrationRevision } from '../assets-source/props/calibration-kit/manifest.json';
import { glb_sha256 as clockmakerRevision } from '../assets-source/props/clockmaker-statue/provenance.json';
import { glb_sha256 as commissionRevision } from '../assets-source/props/commission-kit/manifest.json';
import { glb_sha256 as specimensRevision } from '../assets-source/props/conservatory-specimens/manifest.json';
import { glb_sha256 as panelRevision } from '../assets-source/props/panel-kit/manifest.json';
import { hashes as instrumentHashes } from '../assets-source/props/puzzle-instruments/manifest.json';
import { sha256 as stairwellRevision } from '../assets-source/props/stairwell/report.json';
import { ARCHIVE_GATE_OPEN_SFX, audioStateForFlow, PUZZLE_GATE_OPEN_SFX } from './audio/cues.ts';
import { AudioDirector } from './audio/index.ts';
import { requestCardFaceArt } from './cards/card-face-material.ts';
import { mountCardProof } from './cards/card-proof.ts';
import {
  CombatHook,
  type CombatPick,
  sharedDiceModels,
  type XrHands,
} from './combat/combat-session.ts';
import {
  BRASS_CACHE_VERSION,
  CONSERVATORY_SPECIMENS_VERSION,
  ENCOUNTER_CONTENT_VERSION,
  PATROL_VERSION,
  RETURN_PASSAGES_VERSION,
  THEMED_FURNISHINGS_VERSION,
} from './combat/encounter-choice.ts';
import {
  type CombatTableAsset,
  loadCombatTable,
  mountTableAssetProof,
} from './combat/table-asset-proof.ts';
import { CanvasLabel } from './combat-view/canvas-label.ts';
import { CastFx } from './combat-view/cast-fx.ts';
import { CastReveal } from './combat-view/cast-reveal.ts';
import { createRivetPlateEffect } from './combat-view/foundry-fx.ts';
import { HitFeedback, hapticFor, pulseHaptics } from './combat-view/hit-feedback.ts';
import { mountCombatDebugView } from './combat-view/index.ts';
import { CARDS, STARTER_DECK } from './content/cards.ts';
import { REWARD_POOL } from './content/rewards.ts';
import { ActionBus } from './core/actions.ts';
import { isValidSeed, normalizeSeed, randomSeed } from './core/rng.ts';
import { fitCombatFraming } from './desktop/combat-framing.ts';
import { combatPitch, createDesktopControls } from './desktop/controls.ts';
import { Walker } from './desktop/walker.ts';
import { registerDiag } from './diag/diag.ts';
import { predictDiceInWorker, warmDicePredictionWorker } from './dice/prediction.ts';
import { prepareDiceWarmup } from './dice/presenter.ts';
import { DiceWorld } from './dice/world.ts';
import { makeClockworkOwlAsset } from './enemies/conservatory-actors.ts';
import {
  type EnemyActor,
  type EnemyAsset,
  SHIPPED_ENEMY_MODELS,
  tryLoadEnemyAsset,
} from './enemies/enemy-asset.ts';
import { loadPatrolClips } from './enemies/patrol-visual.ts';
import { makeWakingArmor } from './enemies/waking-armor.ts';
import { crownKeyFloor, guardianFloor } from './floor/crown-route.ts';
import { DUNGEON_SHOWCASE_SEED } from './floor/dungeon-showcase.ts';
import {
  type FloorPlan,
  isShowcaseFloor,
  type PuzzleGate,
  SHOWCASE_SEED,
  type WorldRoom,
  worldRooms,
} from './floor/generate.ts';
import { counterweightResumeRoom } from './floor/return-passages.ts';
import { placeStairEntry, type StairEntry } from './floor/stairs.ts';
import { encounterStartsFight, fleeStandPoint } from './flow/flee.ts';
import { RunFlow } from './flow/flow.ts';
import { logbookDiscoveries } from './flow/logbook-discoveries.ts';
import {
  chartFloor,
  type LogbookMap,
  type MapDoorProgress,
  type MapPoint,
  type MapTransport,
} from './flow/logbook-map.ts';
import { activeEnemyMarkers, archivedEnemyMarkers } from './flow/map-enemies.ts';
import { mapPuzzleProgress } from './flow/map-puzzle-progress.ts';
import { FlowUi, RUN_MENU_ITEMS, rewardCardTexture } from './flow/panels.ts';
import { bindFlowPersistence } from './flow/persist.ts';
import { RewardCardFaces } from './flow/reward-cards.ts';
import { HOLO_CARD_ASPECT } from './hand/fan-layout.ts';
import { flingTraceLog } from './hand/fling-trace.ts';
import { PALETTE } from './palette.ts';
import {
  foveationValue,
  mountPerf,
  perfMark,
  perfRoom,
  questPerfStageEnd,
  questPerfStageStart,
  questPerfWorldRender,
} from './perf/index.ts';
import { traceTransitions } from './perf/transition-trace.ts';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  openDb,
  type Settings,
  saveSettings,
} from './persist/db.ts';
import { loadRunSnapshot, loadWorkshop, type RunSnapshot } from './persist/saves.ts';
import { alchemyRecipe, brewNames, type FormulaClue, type Ingredient } from './rules/alchemy.ts';
import { type BellNote, bellMelody } from './rules/bell-chimes.ts';
import type { BorrowedLightControl } from './rules/borrowed-light.ts';
import { BEARINGS, calibrationPlan, GEAR_TEETH } from './rules/calibration.ts';
import {
  COMMISSION_ORDERS,
  COMMISSION_PAYOUT,
  COMMISSION_TITLES,
  commissionPlan,
} from './rules/commissions.ts';
import type { CircuitTile } from './rules/dark-circuit.ts';
import {
  DEFAULT_DIFFICULTY,
  type Difficulty,
  isDifficulty,
  runDifficulty,
} from './rules/difficulty.ts';
import type { DrumControl } from './rules/drum-gallery.ts';
import type { FloatElevatorControl } from './rules/float-elevator.ts';
import type { LogbookEntry } from './rules/logbook.ts';
import { floorSeedFor, parseLootKey, type RewardTier } from './rules/run.ts';
import type { OrganNote } from './rules/salon-organ.ts';
import type { ShadowStencilControl } from './rules/shadow-stencil.ts';
import { pipeTarget } from './rules/speaking-pipes.ts';
import type { SpringTensionControl } from './rules/spring-tension.ts';
import { createWorkshop } from './rules/workshop.ts';
import { SigilPlate } from './sigil-plate/plate.ts';
import { sharedKtx2Loader } from './ui/first-render.ts';
import { loadIconSheet } from './ui/icon-sheet.ts';
import { failLoading, revealGame, showLoading } from './ui/loading-screen.ts';
import { mountUpdateNotice } from './update/index.ts';
import type { NoticeButton } from './update/layout.ts';
import { finishCauldron } from './world/alchemy-conservatory.ts';
import type { BellChimes, BellPick } from './world/bell-chimes.ts';
import type { BorrowedLight, BorrowedLightAction } from './world/borrowed-light.ts';
import type { CalibrationAction } from './world/calibration-bench.ts';
import type { FolioPick } from './world/calibration-cabinet.ts';
import type { CalibrationGearPick } from './world/calibration-gears.ts';
import type { CommissionAction } from './world/commission-office.ts';
import { stabilizeConservatoryLights } from './world/conservatory-warmup.ts';
import type { DispatchPick } from './world/dispatch-room.ts';
import { ENEMY_SHOWCASE_SEED } from './world/enemy-showcase.ts';
import {
  type FloorView,
  mountFloorView,
  playableFloorPlan,
  restoreUpperRoomLocations,
  seedFromQuery,
} from './world/floor-view.ts';
import { buildFloorWorld } from './world/floor-world.ts';
import { RECORD_TITLES } from './world/formula-clue.ts';
import { dressHallDecor, hallEndpointDecorKind, hallEndpointSites } from './world/hall-statues.ts';
import { type HearthPick, hearthSocket } from './world/hearth.ts';
import { dressHeroRooms, fetchHeroRooms, loadHeroAssets } from './world/hero-rooms.ts';
import {
  bindBookcaseAtlas,
  dressBookcaseWood,
  INTERIOR_PAINTINGS,
  loadInteriorFurnishings,
} from './world/interior-furnishings.ts';
import { createKtx2Loader } from './world/ktx2.ts';
import { mountLightmapProof } from './world/lightmap-proof.ts';
import {
  type Coffer,
  type CofferCardFace,
  type LootMaterials,
  type LootPick,
  nearestCard,
} from './world/loot.ts';
import { mountMaterialProof } from './world/material-proof.ts';
import { loadPbrSet } from './world/materials.ts';
import type { PendulumPick } from './world/pendulum-gallery.ts';
import { dressPlanterFoliage } from './world/planter-foliage.ts';
import type { PressureAction } from './world/pressure-compartment.ts';
import { type PressureNoteRecord, PressureNotes } from './world/pressure-notes.ts';
import { loadPressureArt, type PressureArt } from './world/pressure-works.ts';
import type { PrismPick } from './world/prism-annex.ts';
import { dressPumpMaterials } from './world/pump-materials.ts';
import { mountRoomAssetProof } from './world/room-asset-proof.ts';
import { lightRoomStyle } from './world/room-style-lighting.ts';
import { type RoomStyleKit, roomStyleFor, roomStyleKitFromScene } from './world/room-styles.ts';
import type { PanelHit } from './world/service-panels.ts';
import type { SpeakingPipes, SpeakingPipesPick } from './world/speaking-pipes.ts';
import { StairFade, StairTransit } from './world/stair-transit.ts';
import type { StoneReliquary } from './world/stone-reliquary.ts';
import { type StoneRoomKit, stoneRoomKitFromScene } from './world/stone-rooms.ts';
import { loadStoneCofferDetail } from './world/stone-surface-detail.ts';
import { loadStoneWallDetail } from './world/stone-wall-detail.ts';
import { loadBookBindings } from './world/study-books.ts';
import {
  fetchStudyManifest,
  HERO_ROOMS,
  loadStudyAsset,
  type StudyAsset,
} from './world/study-room.ts';
import { loadTableDecor, type TableDecor } from './world/table-decor.ts';
import type { ValvehousePick } from './world/valvehouse.ts';
import { floorTextures, runVeil } from './world/veil.ts';
import { ComfortVignette } from './xr/comfort-vignette.ts';
import { createHandMenuGlyph } from './xr/hand-menu-glyph.ts';
import { HAND_HORIZONTAL_OFFSET } from './xr/hand-offset.ts';
import { createLaserSurfacePicker } from './xr/laser.ts';
import { Locomotion, locomotionSettingsFrom, yawFromMatrix } from './xr/locomotion.ts';
import { LocomotionDrive } from './xr/locomotion-drive.ts';
import { ButtonEdge, MAP_BUTTON, MENU_BUTTON } from './xr/menu-button.ts';
import { createMenuTouch } from './xr/menu-touch.ts';
import { Minimap } from './xr/minimap.ts';
import { PalmRoom } from './xr/palm-room.ts';
import { createXrRig } from './xr/session.ts';
import { TeleportView } from './xr/teleport-view.ts';
import { TravelRing } from './xr/travel-ring.ts';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Missing #app root');

// Menu, gauge and card glyphs must share this setting before Troika's first font request.
const xrText = { sdfGlyphSize: 128, useWorker: false };
configureTextBuilder(xrText);

const params = new URLSearchParams(location.search);
const detailedShaderLogs = params.get('shaderLogs') === '1';
const view = params.get('view');
const proofView =
  view === 'lightmap-proof' ||
  view === 'card-proof' ||
  view === 'material-proof' ||
  view === 'table-asset-proof' ||
  view === 'room-asset-proof' ||
  view === 'combat';
// Proof views keep their frame readable so a check can sample it. Stencil backs the card portals.
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  stencil: true,
  preserveDrawingBuffer: proofView,
});
// Shader log queries can block on the driver and belong in the loading veil.
renderer.debug.checkShaderErrors = false;
let transitionTrace: ReturnType<typeof traceTransitions> | null = null;
function setTransitionTrace(enabled: boolean): void {
  if (enabled === (transitionTrace !== null)) return;
  if (enabled) {
    transitionTrace = traceTransitions(renderer.getContext(), renderer);
    registerDiag('transition', transitionTrace.log);
  } else {
    transitionTrace?.stop();
    transitionTrace = null;
  }
}
setTransitionTrace(params.get('transitionPerf') === '1');
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping;
app.append(renderer.domElement);
// Card art loads at boot so the first fight's hand opens on real faces, not flat tints.
const cardArtReady = requestCardFaceArt(sharedKtx2Loader(renderer)).catch((error: unknown) =>
  console.warn('card atlas prefetch failed; the fan retries', error),
);

const scene = new THREE.Scene();
const combatLaserRay = new THREE.Ray();
scene.background = new THREE.Color(PALETTE.void);

// The rig is the player's locomotion root; the camera sits at seated-calibrated eye height.
const rig = new THREE.Group();
rig.name = 'player-rig';
const logbookDirection = new THREE.Vector3();
const liftPositionOnMap = new THREE.Vector3();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 100);
camera.position.set(0, 1.6, 0);
rig.add(camera);
rig.position.set(0, 0, 2);
scene.add(rig);

let cardProof: Awaited<ReturnType<typeof mountCardProof>> | undefined;
let floor: FloorView | undefined;
let torchSound: THREE.Object3D | undefined;
let torchLoopPlaying = false;
const torchSoundPosition = new THREE.Vector3();
let leakingJoint: THREE.Object3D | undefined;
let leakLoopPlaying = false;
const leakSoundPosition = new THREE.Vector3();
if (view === 'lightmap-proof') {
  await mountLightmapProof(scene, rig, camera, renderer);
} else if (view === 'material-proof') {
  await mountMaterialProof(scene, rig, renderer);
} else if (view === 'card-proof') {
  cardProof = await mountCardProof(scene, rig);
} else if (view === 'table-asset-proof') {
  await mountTableAssetProof(scene, rig, renderer);
} else if (view === 'room-asset-proof') {
  await mountRoomAssetProof(scene, rig, camera, renderer);
} else if (view === 'combat') {
  mountCombatDebugView(scene, rig, camera, renderer, { search: location.search });
}

// The game loop (title, run, death or victory, title) for the floor view. `?seed=` starts that run
// straight away, so seed links and scripted checks land on the floor; `?title` shows the title instead.
const playMode = !proofView;
const querySeed = params.get('seed');
const routeSeed = querySeed !== null && isValidSeed(querySeed) ? normalizeSeed(querySeed) : null;
const showcaseLink = routeSeed === SHOWCASE_SEED;
function showcaseDatabase(seed: string | null): string | null {
  if (seed === DUNGEON_SHOWCASE_SEED) return 'rogue-xr-dungeon-showcase';
  if (seed === ENEMY_SHOWCASE_SEED) return 'rogue-xr-enemy-showcase';
  return null;
}
const settingsDb = playMode ? await openDb() : null;
const runDatabase =
  showcaseDatabase(routeSeed) ??
  (params.has('playtest') ? 'rogue-xr-playtest' : showcaseLink ? 'rogue-xr-room-showcase' : null);
const db = playMode && runDatabase ? await openDb(undefined, { name: runDatabase }) : settingsDb;
const workshop = db ? await loadWorkshop(db).catch(() => createWorkshop()) : createWorkshop();
let storedSnapshot: RunSnapshot | null = db ? await loadRunSnapshot(db).catch(() => null) : null;
let settings: Settings | null = settingsDb ? await loadSettings(settingsDb) : null;
// `?difficulty=casual|normal|hard` sets the level a `?seed=` link starts at and the title's choice,
// for this page only (saved once the player changes a setting).
const queryDifficulty = params.get('difficulty');
if (isDifficulty(queryDifficulty)) {
  settings = { ...(settings ?? DEFAULT_SETTINGS), difficulty: queryDifficulty };
}
const flow = new RunFlow({ workshop, starterDeck: STARTER_DECK, rewardPool: REWARD_POOL });
const directSeed = params.has('seed') && !params.has('title');
const bootSeed = params.has('seed')
  ? seedFromQuery(location.search)
  : (storedSnapshot?.run.seed ?? randomSeed());
// The baked rooms' manifests carry their extra colliders (the study's desk and shelves, the
// gear-shaft's drive), so the world is built from them before the first floor; their models, the
// sentry and the table load afterwards (P4-T9, P5-T12). Each room falls back to its greybox alone.
const heroRooms = proofView
  ? { manifests: [], templates: undefined }
  : await fetchHeroRooms(HERO_ROOMS, (id) => fetchStudyManifest(id));
const worldTemplates = heroRooms.templates;
const mountFloor = (
  seed: string,
  runSeed = seed,
  contentVersion?: number,
  preservedBookRooms?: readonly number[],
  floorNumber: 1 | 2 | 3 = 1,
): FloorView => {
  const view = mountFloorView(scene, rig, seed, {
    runSeed,
    templates: worldTemplates,
    guidedShowcase: showcaseLink,
    floorNumber,
    contentVersion,
    preservedBookRooms,
  });
  view.encounter.tableDistance = (settings ?? DEFAULT_SETTINGS).tableDistance;
  return view;
};
if (!proofView) floor = mountFloor(bootSeed);
let readyFloor: FloorView | undefined;
let conservatoryLights: { floor: FloorView; update: () => void } | null = null;
let loadingFailed = false;
let covered = true;
const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const stairTransit = new StairTransit(reducedMotion);
const stairFade = new StairFade();
renderer.compile(stairFade.scene, camera);
const busy = () => (covered && !proofView) || stairTransit.phase !== 'idle';
/** True once a run has played on the mounted floor, so the next run needs a fresh one. */
let floorUsed = false;
/** Set when a finished run returns to the title: the next frame swaps in a pristine floor (H1). */
let titleReset = false;

// Debug readout, under `?debug` only: seed, current room, the last frame's draw calls (Quest budget:
// under 200) and, in a fight, the combat stage, log and key help.
const showDebugHud = params.has('debug');
const hud = document.createElement('div');
hud.id = 'debug-hud';
Object.assign(hud.style, {
  position: 'fixed',
  top: '12px',
  left: '12px',
  font: '500 13px ui-monospace, monospace',
  color: PALETTE.candle,
  pointerEvents: 'none',
  whiteSpace: 'pre',
  textShadow: '0 1px 2px #000',
});
if (floor && showDebugHud) app.append(hud);
const banner = document.createElement('div');
banner.id = 'combat-banner';
Object.assign(banner.style, {
  position: 'fixed',
  top: '28%',
  left: '50%',
  transform: 'translateX(-50%)',
  padding: '16px 40px',
  font: '700 44px system-ui, sans-serif',
  color: PALETTE.candle,
  background: 'rgba(18,12,7,0.85)',
  border: `2px solid ${PALETTE.brass}`,
  borderRadius: '10px',
  pointerEvents: 'none',
  display: 'none',
});
if (floor) app.append(banner);

const actions = new ActionBus();
const xr = createXrRig(renderer, scene, rig, camera, actions, {
  foveation: (settings ?? DEFAULT_SETTINGS).foveation,
  calibrateHands: params.get('handCal') === '1',
  handOffset: params.get('handOffset') !== '0',
});
const desktop = createDesktopControls(camera, renderer.domElement, actions);
const walker = new Walker(rig, actions, () => floor?.world.nearbyColliders() ?? []);
const locomotion = new Locomotion(
  rig,
  camera,
  locomotionSettingsFrom(settings ?? DEFAULT_SETTINGS),
);
const drive = new LocomotionDrive(locomotion);
const leftRing = new TravelRing('left');
const rightRing = new TravelRing('right');
const palmRoom = new PalmRoom();
const travelEye = new THREE.Vector3();
const ringOffset = params.get('handOffset') === '0' ? 0 : HAND_HORIZONTAL_OFFSET;
rig.add(leftRing.root, rightRing.root);
scene.add(palmRoom.root);
function stopTravel(): void {
  leftRing.reset();
  rightRing.reset();
  palmRoom.hide();
}
const standingAt = new THREE.Vector3();
// Comfort cues: the teleport arc lives in the world (walls hide it), the vignette is a camera-locked
// pass drawn after the boards and before the red hit flash.
const teleportView = new TeleportView();
scene.add(teleportView.root);
const comfortVignette = new ComfortVignette();
renderer.compile(comfortVignette.scene, camera);
// Head pose is only known once frames arrive, so height calibration waits for the first XR frame.
let recenterPending = false;
actions.on('recenter', () => {
  recenterPending = true;
});
const perf = mountPerf(renderer, scene, rig, {
  camera,
  foveation: foveationValue((settings ?? DEFAULT_SETTINGS).foveation),
  questContext: () => ({
    seed: flow.run?.seed ?? null,
    floor: floor?.floorNumber ?? null,
    room: floor?.world.current ?? null,
    phase: floor && floor !== readyFloor ? 'loading' : flow.phase,
  }),
});
perf.setFpsCounter((settings ?? DEFAULT_SETTINGS).fpsCounter);
// The in-scene notice gets its own pass after the boards, which clear depth and would cover it.
const noticeScene = new THREE.Scene();
const updateNotice = mountUpdateNotice({
  scene: noticeScene,
  renderer,
  xr,
  search: location.search,
});

// Audio: one director for the floor, resumed by the first gesture or the XR session start.
const audio = floor ? new AudioDirector({ camera }) : null;
if (audio && params.get('handCal') === '1')
  registerDiag('liftAudio', () => ({
    state: audio.state,
    cue: audio.musicCue,
    requested: audio.musicRequest,
    decoded: audio.decodedMusic,
  }));
const soundReady = audio?.load();
if (audio) {
  scene.add(audio.root);
  if (settings) {
    audio.setVolumes({
      master: settings.masterVolume,
      music: settings.musicVolume,
      sfx: settings.sfxVolume,
    });
  }
  audio.unlockOnGesture(window);
  audio.unlockOnGesture(document, ['visibilitychange']);
  audio.unlockOnXrSession(renderer.xr);
}
floor?.setAudio(audio);

// Player hit feedback: an edge flash drawn after the boards (desktop and both XR eyes) and a
// controller pulse in XR. Settings has no reduced-motion option, so the OS preference softens it.
const hitFx = new HitFeedback({
  reducedMotion,
});
// Compiled now (compile visits hidden meshes) so the first hit does not stall on a shader build.
renderer.compile(hitFx.scene, camera);
const onPlayerHit = (hit: Parameters<HitFeedback['trigger']>[0]): void => {
  hitFx.trigger(hit);
  if (!xr.presenting) return;
  const { intensity, milliseconds } = hapticFor(hit);
  pulseHaptics(renderer.xr.getSession()?.inputSources, intensity, milliseconds);
};

// Real combat on the floor: a session opens when an encounter goes active. Each fight takes the
// run's deck and hit points; `?cheat=win|lose` (or `__flow.setCheat` under `?debug`) rigs it.
let cheat = params.get('cheat');
const fightOptions = () => {
  const run = flow.run;
  return {
    ...(run
      ? {
          deck: run.deck,
          cogs: run.cogs,
          playerHp: Math.max(1, Math.min(run.maxHp, run.hp)),
          playerMaxHp: run.maxHp,
          bonusDice: run.bonusDice ?? 0,
          difficulty: runDifficulty(run),
        }
      : {}),
    ...(cheat === 'win' ? { enemyHp: 1 } : {}),
    ...(cheat === 'lose' ? { playerHp: 1 } : {}),
  };
};
const fightTier = (target: FloorView, room: number): RewardTier =>
  target.encounter.activePatrol
    ? 'regular'
    : room === target.world.plan.guardianRoom
      ? 'guardian'
      : (target.world.plan.rooms[room]?.encounter?.tier ?? 'regular');
const makeCombat = (target: FloorView): CombatHook => {
  const hook: CombatHook = new CombatHook({
    floor: target,
    camera,
    actions,
    ...(audio ? { audio } : {}),
    onPlayerHit,
    reducedMotion: hitFx.reducedMotion,
    fightOptions,
    // Read when a fight opens: `heroEnv` is declared below this hook's construction.
    diceEnv: () => heroEnv,
    predictDice: predictDiceInWorker,
    onEnd: ({ room, outcome, playerHp }) =>
      flow.fightEnded({
        room,
        outcome,
        tier: fightTier(target, room),
        ...(target.encounter.activePatrol ? { patrol: true } : {}),
        ...(playerHp === null ? {} : { playerHp }),
      }),
  });
  return hook;
};
let combat = floor ? makeCombat(floor) : null;
/** Wins the running fight outside the session (debug key): same path as a decided fight. */
const winFight = (): void => {
  const target = floor;
  if (!target || target.encounter.phase === 'idle') return;
  const room = target.encounter.activeRoom;
  target.encounter.end('win');
  flow.fightEnded({
    room,
    outcome: 'win',
    tier: fightTier(target, room),
    ...(target.encounter.activePatrol ? { patrol: true } : {}),
  });
};

// Hero assets reflect a dim neutral room until the baked probes ship, as their proof views do.
const heroEnv: THREE.Texture | null = floor
  ? (() => {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      return texture;
    })()
  : null;
const reflect = (root: THREE.Object3D, intensity: number): void => {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || !heroEnv) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const lit = m as THREE.MeshStandardMaterial;
      if (!lit.isMeshStandardMaterial) continue;
      lit.envMap = heroEnv;
      if (/walnut|\bwood\b/i.test(lit.name)) {
        lit.roughnessMap = null;
        lit.metalnessMap = null;
        lit.roughness = Math.max(lit.roughness, 0.84);
        lit.metalness = 0;
        lit.normalScale.set(0.35, 0.35);
        lit.envMapIntensity = Math.min(intensity, 0.14);
      } else lit.envMapIntensity = intensity;
    }
  });
};

// The P4-T5 table asset replaces the greybox once it loads; the greybox stays on any failure.
// Every rebuilt floor gets a clone of the same loaded asset.
const tableAsset: Promise<CombatTableAsset | null> = floor
  ? loadCombatTable(renderer).then((asset) => {
      if (asset) reflect(asset.scene, 0.45);
      return asset;
    })
  : Promise.resolve(null);
let tableUses = 0;
const fitTable = (target: FloorView): Promise<void> =>
  tableAsset.then((asset) => {
    if (!asset || target !== floor) return;
    target.useTableAsset(tableUses++ === 0 ? asset.scene : asset.scene.clone(true), asset.top);
  });

// P4-T9 hero assets: the baked rooms dress their templates and each automaton model replaces its
// kind's capsules. One KTX2 material set backs them all; each falls back to its greybox on its own
// failure.
const heroSet = floor
  ? (async () => {
      const ktx2 = createKtx2Loader(renderer);
      const set = await loadPbrSet('/assets/materials', {
        anisotropy: renderer.capabilities.getMaxAnisotropy(),
        ktx2,
      });
      return { ktx2, set };
    })()
  : null;
const libraryBindings = heroSet
  ?.then(({ ktx2 }) => loadBookBindings(ktx2))
  .catch((error: unknown) => {
    console.warn('Book binding atlas unavailable', error);
    return null;
  });
const roomAssets: Promise<StudyAsset[]> = heroSet
  ? heroSet
      .then(({ ktx2, set }) =>
        loadHeroAssets(heroRooms.manifests, async (study) =>
          loadStudyAsset({
            study,
            set,
            ktx2,
            bookBindings: study.template.id === 'study' ? await libraryBindings : undefined,
            envMap: heroEnv,
            reducedMotion: hitFx.reducedMotion,
          }),
        ),
      )
      .catch((error: unknown) => {
        console.warn('hero material set unavailable, greybox rooms kept', error);
        return [];
      })
  : Promise.resolve([]);
const closedHallAsset = heroSet
  ?.then(async ({ ktx2, set }) => {
    const base = '/assets/rooms/hall-closed';
    const study = await fetchStudyManifest('hall', base);
    return loadStudyAsset({
      study,
      base,
      set,
      ktx2,
      envMap: heroEnv,
      reducedMotion: hitFx.reducedMotion,
    });
  })
  .catch((error: unknown) => {
    console.warn('Closed hall lighting unavailable', error);
    return null;
  });
// Sealed doorways close with a walnut leaf from the same set, reflecting like the room surfaces.
const sealedDoorMaterial: Promise<{ material: THREE.Material; tileMeters: number } | null> = heroSet
  ? heroSet
      .then(({ set }) => {
        const walnut = set.materials.get('walnut');
        const tileMeters = set.manifest.walnut?.tileMeters;
        if (!walnut || !tileMeters) return null;
        const material = walnut.clone();
        material.name = 'sealed-door';
        if (heroEnv) {
          material.envMap = heroEnv;
          material.envMapIntensity = 0.12;
        }
        return { material, tileMeters };
      })
      .catch(() => null)
  : Promise.resolve(null);
// Coffer finishes share the room textures without changing the room materials' reflections.
const lootMaterials: Promise<LootMaterials | null> = heroSet
  ? heroSet
      .then(({ set }) => {
        const wood = set.materials.get('walnut');
        const brass = set.materials.get('brass-aged');
        if (!wood || !brass) return null;
        const dress = (source: THREE.MeshStandardMaterial, name: string, intensity: number) => {
          const material = source.clone();
          material.name = name;
          if (heroEnv) {
            material.envMap = heroEnv;
            material.envMapIntensity = intensity;
          }
          return material;
        };
        const classicWood = dress(wood, 'coffer-wood', 0.12);
        const classicBrass = dress(brass, 'coffer-brass', 0.45);
        const stone = dress(
          set.materials.get('stone-floor') ?? wood,
          'coffer-reliquary-stone',
          0.06,
        );
        stone.map = null;
        stone.color.set(0x8a7760);
        stone.roughness = 0.9;
        stone.metalness = 0;
        const iron = dress(brass, 'coffer-strongbox-iron', 0.24);
        iron.map = null;
        iron.color.set(0x525c62);
        iron.metalness = 0.74;
        iron.roughness = 0.56;
        const steel = iron.clone();
        steel.name = 'coffer-strongbox-steel';
        steel.color.set(0xa0aab0);
        steel.roughness = 0.42;
        return {
          wood: classicWood,
          brass: classicBrass,
          variants: {
            reliquary: { wood: stone, brass: classicBrass },
            strongbox: { wood: iron, brass: steel },
          },
        };
      })
      .catch(() => null)
  : Promise.resolve(null);
// Table decorations: one atlas material lit like the automatons (hero probe and the floor's lights).
const tableDecor: Promise<TableDecor | null> = heroSet
  ? heroSet
      .then(async ({ ktx2 }) => {
        const decor = await loadTableDecor(ktx2);
        decor.material.envMap = heroEnv;
        return decor;
      })
      .catch((error: unknown) => {
        console.warn('table decorations unavailable, tables left bare', error);
        return null;
      })
  : Promise.resolve(null);
// Load each packaged model once per session. Encounters with draft-only models use their capsules.
const enemyMaterials = heroSet?.then(({ set }) => set).catch(() => null) ?? null;
const enemyAssets = new Map<string, Promise<EnemyAsset | null>>(
  enemyMaterials
    ? SHIPPED_ENEMY_MODELS.map((kind) => [
        kind,
        enemyMaterials.then((set) => (set ? tryLoadEnemyAsset(kind, { materials: set }) : null)),
      ])
    : [],
);
const loadedEnemies = async (): Promise<EnemyAsset[]> =>
  (await Promise.all(enemyAssets.values())).filter((a): a is EnemyAsset => a !== null);
const prepareEnemy = (actor: EnemyActor): void => reflect(actor.object, 0.45);
let stairArt: Promise<Map<1 | 2, THREE.Object3D>> | undefined;
function stairModels() {
  stairArt ??= new GLTFLoader()
    .loadAsync(`/assets/props/stairwell/stairwell.glb?v=${stairwellRevision}`)
    .then(({ scene }) => {
      reflect(scene, 0.46);
      const up = scene.getObjectByName('StairUp'),
        down = scene.getObjectByName('StairDown');
      if (!up || !down) throw Error('Stair landings missing from the staircase kit');
      return new Map<1 | 2, THREE.Object3D>([
        [1, up],
        [2, down],
      ]);
    })
    .catch((error: unknown) => {
      stairArt = undefined;
      throw error;
    });
  return stairArt;
}
let styleKit: Promise<RoomStyleKit> | undefined;
function architecturalFinishes(): Promise<RoomStyleKit> {
  styleKit ??= new GLTFLoader()
    .loadAsync(
      `/assets/props/architectural-finishes/architectural-finishes.glb?v=${architecturalFinishRevision}`,
    )
    .then(({ scene }) => {
      reflect(scene, 0.48);
      return roomStyleKitFromScene(scene);
    })
    .catch((error: unknown) => {
      styleKit = undefined;
      throw error;
    });
  return styleKit;
}
let stoneArt: Promise<StoneRoomKit | undefined> | undefined;
function dungeonKit(): Promise<StoneRoomKit | undefined> {
  stoneArt ??= Promise.all([
    new GLTFLoader().loadAsync('/assets/props/stone-dungeon-kit/stone-dungeon-kit.glb'),
    loadStoneWallDetail(),
    loadStoneCofferDetail(),
  ])
    .then(([{ scene }, detail, coffer]) => {
      reflect(scene, 0.34);
      const kit = stoneRoomKitFromScene(scene, detail, coffer);
      dressPlanterFoliage(kit.StonePlanter);
      return kit;
    })
    .catch((error: unknown) => {
      stoneArt = undefined;
      console.warn('Stone dungeon kit unavailable, original room finishes kept', error);
      return undefined;
    });
  return stoneArt;
}
let instruments: Promise<THREE.Object3D> | undefined;
function puzzleInstruments() {
  instruments ??= new GLTFLoader()
    .loadAsync(
      `/assets/props/puzzle-instruments/puzzle-instruments.glb?v=${instrumentHashes['puzzle-instruments.glb']}`,
    )
    .then(({ scene }) => {
      reflect(scene, 0.5);
      return scene;
    })
    .catch((error: unknown) => {
      instruments = undefined;
      throw error;
    });
  return instruments;
}
let alchemyKit: Promise<THREE.Object3D> | undefined;
let portraitTextures: Promise<THREE.Texture[]> | undefined;
function conservatoryKit(): Promise<THREE.Object3D> {
  alchemyKit ??= new GLTFLoader()
    .loadAsync(`/assets/props/alchemy-kit/alchemy-kit.glb?v=${alchemyRevision}`)
    .then(({ scene }) => {
      finishCauldron(scene);
      reflect(scene, 0.58);
      return scene;
    })
    .catch((error) => {
      alchemyKit = undefined;
      throw error;
    });
  return alchemyKit;
}
let expandedAlchemyKit: Promise<THREE.Object3D> | undefined;
function conservatorySpecimenKit(): Promise<THREE.Object3D> {
  expandedAlchemyKit ??= conservatoryKit()
    .then(async (base) => {
      const combined = new THREE.Group();
      combined.add(base.clone(true));
      try {
        const { scene } = await new GLTFLoader().loadAsync(
          `/assets/props/conservatory-specimens/conservatory-specimens.glb?v=${specimensRevision}`,
        );
        for (const name of [
          'IngredientBellcap',
          'IngredientSilverleaf',
          'RecipeTileBellcap',
          'RecipeTileSilverleaf',
        ])
          if (!scene.getObjectByName(name))
            throw new Error(`Missing Conservatory specimen root ${name}`);
        reflect(scene, 0.58);
        combined.add(scene);
      } catch (error) {
        expandedAlchemyKit = undefined;
        console.warn('Conservatory specimens unavailable, using alchemy kit stand-ins', error);
        for (const [name, original] of [
          ['Bellcap', 'Mooncap'],
          ['Silverleaf', 'StarThistle'],
        ]) {
          for (const prefix of ['Ingredient', 'RecipeTile']) {
            const standIn = base.getObjectByName(prefix + original)?.clone(true);
            if (!standIn) throw error;
            standIn.name = prefix + name;
            combined.add(standIn);
          }
        }
      }
      return combined;
    })
    .catch((error: unknown) => {
      expandedAlchemyKit = undefined;
      throw error;
    });
  return expandedAlchemyKit;
}
let archiveArt: Promise<THREE.Object3D> | undefined;
function archiveKit(): Promise<THREE.Object3D> {
  archiveArt ??= new GLTFLoader()
    .loadAsync(`/assets/props/archive-kit/archive-kit.glb?v=${archiveRevision}`)
    .then(({ scene }) => {
      reflect(scene, 0.54);
      return scene;
    })
    .catch((error) => {
      archiveArt = undefined;
      throw error;
    });
  return archiveArt;
}
let commissionArt: Promise<THREE.Object3D> | undefined;
function commissionKit(): Promise<THREE.Object3D> {
  commissionArt ??= new GLTFLoader()
    .loadAsync(`/assets/props/commission-kit/commission-kit.glb?v=${commissionRevision}`)
    .then(({ scene }) => {
      reflect(scene, 0.54);
      return scene;
    })
    .catch((error) => {
      commissionArt = undefined;
      throw error;
    });
  return commissionArt;
}
let calibrationArt: Promise<THREE.Object3D> | undefined;
function calibrationKit(): Promise<THREE.Object3D> {
  calibrationArt ??= new GLTFLoader()
    .loadAsync(`/assets/props/calibration-kit/calibration-kit.glb?v=${calibrationRevision}`)
    .then(({ scene }) => {
      reflect(scene, 0.55);
      return scene;
    })
    .catch((error) => {
      calibrationArt = undefined;
      throw error;
    });
  return calibrationArt;
}
let brassKeyArt: Promise<THREE.Object3D> | undefined;
let panelArt: Promise<THREE.Object3D> | undefined;
function panelKit(): Promise<THREE.Object3D> {
  panelArt ??= new GLTFLoader()
    .loadAsync(`/assets/props/panel-kit/panel-kit.glb?v=${panelRevision}`)
    .then(({ scene }) => {
      reflect(scene, 0.52);
      return scene;
    })
    .catch((error) => {
      panelArt = undefined;
      throw error;
    });
  return panelArt;
}
function wizardPaintings(): Promise<THREE.Texture[]> {
  portraitTextures ??= Promise.all(
    portraitAssets.map(async ({ name, runtimeSha256 }) => {
      const texture = await new THREE.TextureLoader().loadAsync(
        `/assets/props/alchemy-kit/${name}.webp?v=${runtimeSha256}`,
      );
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      return texture;
    }),
  ).catch((error) => {
    portraitTextures = undefined;
    throw error;
  });
  return portraitTextures;
}
function syncPuzzles(target: FloorView, immediate = false): void {
  const run = flow.run;
  if (!run) return;
  target.crownKey?.sync(flow.crownKey);
  target.world.setPuzzleGateOpen('guardian', flow.canEnterPuzzleGate('guardian'), immediate);
  target.windowCache?.sync(flow.windowCacheRevealed, flow.windowCacheOpened);
  if (immediate) target.furnishings?.organ?.sync(run.organProgress ?? 0);
  if (run.patrolDefeated) target.clearPatrol();
  if (target.armoryAlcove)
    target.armoryAlcove.sync(
      run.armoryAwakened === true,
      target.encounter.isCleared(target.armoryAlcove.room),
    );
  if (immediate) {
    target.panels?.sync(flow.hiddenPanel, true);
    target.world.setPuzzleGateOpen('panel', flow.hiddenPanel.opened, true);
    target.office?.sync(flow.commission);
    target.loot.syncBrassLock(flow.brassKey === 'spent', true);
    target.brassKeyStand?.sync(flow.brassKey !== 'missing');
    target.calibrationBench?.sync(flow.calibration, true);
    target.chartCabinet?.sync(flow.calibration, true);
    target.calibrationKey?.sync(flow.calibration.key !== 'missing');
    target.calibrationGears?.sync(flow.calibration);
  }
  const state = flow.counterweight;
  target.counterweight?.sync(
    state.selected,
    flow.counterweightPuzzle,
    state.solved,
    immediate,
    state.found,
  );
  target.world.setPuzzleGateOpen('counterweight', state.solved, immediate);
  target.world.setPuzzleGateOpen('pressure', flow.pressure.doorOpen, immediate);
  target.world.setPuzzleGateOpen('thorn', flow.alchemy.opened, immediate);
  const formula = flow.conservatoryFormula;
  target.alchemy?.sync(flow.alchemy, immediate, formula);
  target.archive?.sync(formula, immediate);
  target.world.setPuzzleGateOpen('archive', formula.opened, immediate);
  target.prismAnnex?.sync(flow.prismSignal, immediate);
  target.world.setPuzzleGateOpen('prism', flow.prismSignal.progress === 3, immediate);
  target.clock?.sync(flow.alchemy.found.includes(alchemyRecipe(run.seed)[1]));
  target.dispatchRoom?.sync(flow.dispatch, immediate);
  target.world.setPuzzleGateOpen('dispatch', flow.dispatch.opened, immediate);
  target.speakingPipes?.sync(flow.speakingPipes, immediate);
  target.world.setPuzzleGateOpen('cistern', flow.speakingPipes === 'open', immediate);
  target.reliquary?.sync(flow.reliquarySeal, immediate);
  target.valvehouse?.sync(flow.valvehouse, immediate);
  target.pendulumGallery?.sync(flow.pendulumGallery, immediate);
  target.borrowedLight?.sync(flow.borrowedLight, immediate);
  target.floatElevator?.sync(flow.floatElevator, immediate);
  target.shadowStencil?.sync(flow.shadowStencil, immediate);
  target.springTension?.sync(flow.springTension, immediate);
  target.darkCircuit?.sync(flow.darkCircuit, immediate);
  target.drumGallery?.sync(flow.drumGallery, immediate);
}
function recordMapFixtures(target: FloorView): void {
  if (!target.furnishings || target.seed !== flow.floorSeed) return;
  flow.recordMapFixtures({
    floor: target.floorNumber,
    bookRooms: target.book.rooms,
    windowCache: target.windowCache !== null,
    bells: target.floorNumber === 2 && target.chimes !== null,
    counterweight: target.counterweight !== null,
    calibration: target.calibrationBench !== null,
  });
}

let pressureArt: Promise<PressureArt> | undefined;
let clockmakerStatue: Promise<THREE.Group | null> | undefined;
const paintingTextures = new Map<string, Promise<THREE.Texture>>();

function loadPaintingTexture(url: string): Promise<THREE.Texture> {
  const existing = paintingTextures.get(url);
  if (existing) return existing;
  const pending = new THREE.TextureLoader().loadAsync(url).then((texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  });
  paintingTextures.set(url, pending);
  return pending;
}

let salonKit: Promise<THREE.Group> | undefined;
let interiors:
  | Promise<[Awaited<ReturnType<typeof loadInteriorFurnishings>>, THREE.Texture[]]>
  | undefined;
const dressFloor = async (target: FloorView): Promise<void> => {
  // Each model dresses its kind as soon as it lands, so a slow or broken one holds back no other.
  const dressed = [...enemyAssets.values()].map((pending) =>
    pending.then((asset) => {
      if (asset && target === floor)
        target.useEnemyAssets(new Map([[asset.id, asset]]), prepareEnemy);
    }),
  );
  if (target.pressure) {
    pressureArt ??= Promise.all([loadPressureArt(), heroSet?.catch(() => null)]).then(
      ([art, resources]) => {
        for (const model of Object.values(art)) reflect(model, 0.38);
        if (resources) dressPumpMaterials(art, resources.set);
        return art;
      },
    );
    dressed.push(
      pressureArt
        .then((art) => {
          if (target === floor) target.pressure?.dress(art);
        })
        .catch((error: unknown) => console.warn('Pressure Works dressing unavailable', error)),
    );
  }
  const endpoints = hallEndpointSites(target.world);
  if (endpoints.length) {
    const needsStatue = endpoints.some(
      ({ room }) => hallEndpointDecorKind(target.world, room) === 'statue',
    );
    const needsArt = endpoints.some(
      ({ room }) => hallEndpointDecorKind(target.world, room) === 'wall-art',
    );
    if (needsStatue)
      clockmakerStatue ??= new GLTFLoader()
        .loadAsync(`/assets/props/clockmaker-statue/clockmaker-statue.glb?v=${clockmakerRevision}`)
        .then(({ scene }) => {
          reflect(scene, 0.48);
          return scene;
        })
        .catch((error: unknown) => {
          console.warn('Hall statue unavailable', error);
          return null;
        });
    const art = needsArt
      ? loadPaintingTexture(INTERIOR_PAINTINGS[2]).catch((error: unknown) => {
          console.warn('Hall endpoint artwork unavailable', error);
          return undefined;
        })
      : undefined;
    dressed.push(
      Promise.all([needsStatue ? clockmakerStatue : null, art]).then(([asset, texture]) => {
        if (target === floor) dressHallDecor(target.world, endpoints, asset ?? null, texture);
      }),
    );
  }
  const gallery = target.seed === ENEMY_SHOWCASE_SEED;
  const furnish =
    gallery ||
    Boolean(target.pressure) ||
    target.floorNumber === 2 ||
    target.world.plan.rooms.some((room) => room.decorOnly);
  if (furnish) {
    interiors ??= Promise.all([
      Promise.all([loadInteriorFurnishings(), libraryBindings, heroSet?.catch(() => null)]).then(
        ([asset, atlas, resources]) => {
          if (atlas) bindBookcaseAtlas(asset, atlas);
          const walnut = resources?.set.materials.get('walnut');
          if (walnut) dressBookcaseWood(asset, walnut);
          reflect(asset.scene, 0.34);
          return asset;
        },
      ),
      Promise.all(INTERIOR_PAINTINGS.map(loadPaintingTexture)),
    ]);
  }
  const salon = target.world.plan.rooms.find((room) => room.salon)?.salon;
  if (salon) {
    salonKit ??= new GLTFLoader()
      .loadAsync('/assets/props/salon-kit/salon-kit.glb')
      .then(({ scene }) => {
        reflect(scene, 0.52);
        return scene;
      });
  }
  const [rooms, door, coffers, decor, furnishings, styles, stairs, chimeArt, stone, salonArt] =
    await Promise.all([
      roomAssets,
      sealedDoorMaterial,
      lootMaterials,
      tableDecor,
      furnish
        ? interiors?.catch((error: unknown) => {
            console.warn('Interior furnishing kit unavailable', error);
            return null;
          })
        : null,
      target.world.plan.rooms.some((_, index) =>
        roomStyleFor(target.world.plan, index, target.floorNumber),
      )
        ? architecturalFinishes()
        : undefined,
      target.floorNumber !== 3 && target.world.stairEntry ? stairModels() : undefined,
      (target.floorNumber !== 3 && target.world.stairEntry) ||
      target.world.plan.prismAnnex ||
      target.world.plan.pendulumGallery ||
      target.world.plan.borrowedLight ||
      target.world.plan.drumGallery ||
      target.world.plan.floatElevator ||
      target.world.plan.shadowStencil ||
      target.world.plan.springTension
        ? puzzleInstruments().catch((error: unknown) => {
            console.warn('Puzzle instruments unavailable', error);
            return undefined;
          })
        : undefined,
      target.stoneRooms.size || target.contentVersion >= THEMED_FURNISHINGS_VERSION
        ? dungeonKit()
        : undefined,
      salon && salonKit
        ? Promise.all([
            salonKit,
            loadPaintingTexture(`/assets/props/salon-kit/${salon.theme}-rug.webp`),
            loadPaintingTexture(`/assets/props/salon-kit/${salon.theme}-lancet.webp`),
          ])
            .then(([kit, rug, lancet]) => ({ kit, rug, lancet }))
            .catch((error: unknown) => {
              console.warn('Salon art unavailable, keeping standard room furnishings', error);
              return undefined;
            })
        : undefined,
      fitTable(target),
      ...dressed,
    ]);
  const closedHall = target.floorNumber === 1 ? await closedHallAsset : undefined;
  if (target === floor) {
    const missing = target.world.plan.rooms.find(
      (placed) => !rooms.some((room) => room.manifest.template.id === placed.templateId),
    );
    if (missing) throw new Error(`Couldn't load the ${missing.templateId} room`);
    const stair = target.floorNumber === 3 ? undefined : stairs?.get(target.floorNumber);
    if (stair) {
      target.dressStairs(stair);
    }
    dressHeroRooms(target, rooms, decor, styles, closedHall, stone);
    if (gallery) {
      const kit = await conservatoryKit();
      if (target !== floor) return;
      if (!furnishings) throw new Error('Missing Waking Armor furnishings');
      const owlModel = kit.getObjectByName('ClockworkOwl');
      if (!owlModel) throw new Error('Missing Clockwork Owl model');
      const owl = makeClockworkOwlAsset(owlModel);
      const armor = makeWakingArmor(furnishings[0].roots.ClockworkArmor).asset;
      target.useEnemyAssets(
        new Map([
          [owl.id, owl],
          [armor.id, armor],
        ]),
        prepareEnemy,
      );
    } else if (furnishings)
      target.setFurnishings(
        furnishings[0],
        furnishings[1],
        hitFx.reducedMotion,
        salonArt ? { ...salonArt, planter: stone?.StonePlanter, environment: heroEnv } : undefined,
      );
    if (chimeArt) {
      target.dressChimes(chimeArt);
      target.chimes?.sync(flow.run?.bellChimes);
    }
    if (target.floorNumber > 1 && target.contentVersion >= RETURN_PASSAGES_VERSION) {
      const [kit, secrets, portraits] = await Promise.all([
        target.contentVersion >= CONSERVATORY_SPECIMENS_VERSION
          ? conservatorySpecimenKit()
          : conservatoryKit(),
        archiveKit(),
        target.floorNumber === 3 ? wizardPaintings() : Promise.resolve([]),
      ]);
      if (target !== floor) return;
      target.dressConservatory(
        kit,
        secrets,
        portraits,
        flow.run?.seed ?? target.seed,
        hitFx.reducedMotion,
      );
      if (target.floorNumber === 3) {
        const owl = makeClockworkOwlAsset(kit.getObjectByName('ClockworkOwl')!);
        target.useEnemyAssets(new Map([[owl.id, owl]]), prepareEnemy);
      }
    }
    if (!gallery && target.contentVersion >= RETURN_PASSAGES_VERSION && target.floorNumber !== 3) {
      const kind = commissionPlan(
        target.floorNumber === 1 ? target.seed : (flow.run?.seed ?? target.seed),
      );
      if (target.floorNumber === 1 || kind === 'recovery') {
        const art = await commissionKit();
        if (target !== floor) return;
        target.dressCommission(art, kind, hitFx.reducedMotion);
      }
    }
    if (chimeArt && target.contentVersion >= RETURN_PASSAGES_VERSION && target.floorNumber !== 3) {
      const art = await calibrationKit();
      if (target !== floor) return;
      target.dressCalibration(
        art,
        chimeArt,
        target.floorNumber === 1 ? target.seed : (flow.run?.seed ?? target.seed),
        chestCardFace,
        hitFx.reducedMotion,
      );
    }
    if (
      target.contentVersion >= BRASS_CACHE_VERSION &&
      (target.world.plan.brassCache || (target.floorNumber === 2 && flow.brassCache))
    ) {
      brassKeyArt ??= new GLTFLoader()
        .loadAsync(`/assets/props/brass-key-kit/brass-key-kit.glb?v=${brassKeyRevision}`)
        .then(({ scene }) => {
          reflect(scene, 0.56);
          return scene;
        })
        .catch((error) => {
          brassKeyArt = undefined;
          throw error;
        });
      const art = await brassKeyArt;
      if (target !== floor) return;
      target.dressBrassKey(art);
    }
    if (target.world.plan.hiddenPassage) {
      const art = await panelKit();
      if (target !== floor) return;
      target.dressPanels(art, hitFx.reducedMotion);
    }
    if (chimeArt && target.world.plan.dispatchRoom) {
      target.dressDispatch(chimeArt, flow.run?.seed ?? target.seed, hitFx.reducedMotion);
    }
    if (target.world.plan.speakingPipes) {
      target.dressSpeakingPipes(chimeArt, flow.run?.seed ?? target.seed, hitFx.reducedMotion);
    }
    if (target.world.plan.valvehouse) {
      target.dressValvehouse(flow.run?.seed ?? target.seed, hitFx.reducedMotion);
      const fixtures = target.valvehouse;
      if (fixtures) {
        for (const node of [fixtures.supply, fixtures.controls, fixtures.gate, fixtures.chamber])
          reflect(node, 0.52);
      }
    }
    if (target.world.plan.reliquary) {
      target.dressReliquary(flow.run?.seed ?? target.seed, hitFx.reducedMotion);
      if (target.reliquary) {
        reflect(target.reliquary.gate, 0.52);
        reflect(target.reliquary.plate, 0.52);
        reflect(target.reliquary.rubbing, 0.52);
      }
    }
    if (
      target.floorNumber === 2 &&
      target.contentVersion >= PATROL_VERSION &&
      !isShowcaseFloor(target.seed, 2) &&
      !flow.run?.patrolDefeated
    ) {
      const [asset, clips] = await Promise.all([enemyAssets.get('cog-sentry'), loadPatrolClips()]);
      if (target !== floor) return;
      if (asset && clips) target.dressPatrol(asset, clips, prepareEnemy);
    }
    if (chimeArt && target.world.plan.prismAnnex)
      target.dressPrism(chimeArt, flow.run?.seed ?? target.seed, hitFx.reducedMotion);
    if (target.world.plan.pendulumGallery) {
      target.dressPendulumGallery(
        chimeArt,
        flow.run?.seed ?? target.seed,
        hitFx.reducedMotion,
        () => {
          if (target !== floor || !canOpenLoot()) return 'ignored';
          const result = flow.completePendulumTrial();
          if (result === 'opened' && target.pendulumGallery) {
            audio?.playSfx(
              PUZZLE_GATE_OPEN_SFX.pendulum,
              target.pendulumGallery.openingPosition(chimePosition),
            );
          }
          return result;
        },
        (at) => {
          audio?.playSfx('pendulum-tick', at, 0.58);
        },
      );
    }
    if (target.world.plan.borrowedLight)
      target.dressBorrowedLight(
        chimeArt,
        flow.run?.seed ?? target.seed,
        hitFx.reducedMotion,
        heroEnv,
      );
    if (target.world.plan.floatElevator)
      target.dressFloatElevator(
        chimeArt,
        flow.run?.seed ?? target.seed,
        hitFx.reducedMotion,
        heroEnv,
      );
    if (target.world.plan.shadowStencil)
      target.dressShadowStencil(
        chimeArt,
        flow.run?.seed ?? target.seed,
        hitFx.reducedMotion,
        heroEnv,
      );
    if (target.world.plan.springTension)
      target.dressSpringTension(
        chimeArt,
        flow.run?.seed ?? target.seed,
        hitFx.reducedMotion,
        heroEnv,
      );
    if (target.world.plan.darkCircuit)
      target.dressDarkCircuit(flow.run?.seed ?? target.seed, hitFx.reducedMotion, heroEnv ?? null);
    if (target.world.plan.drumGallery) {
      const reeds = ['drum-reed-low', 'drum-reed-mid', 'drum-reed-high'] as const;
      target.dressDrumGallery(
        chimeArt,
        flow.run?.seed ?? target.seed,
        hitFx.reducedMotion,
        heroEnv,
        (notes, at) => {
          audio?.playSfx('drum-index', at);
          for (const note of notes) audio?.playSfx(reeds[note], at, notes.length > 1 ? 0.7 : 1);
        },
        (at) => audio?.playSfx(PUZZLE_GATE_OPEN_SFX['drum-gallery'], at),
      );
    }
    if (stone) target.dressStoneFurnishings(stone);
    if (stone) target.dressThemedFurnishings(stone);
    if (stone) target.dressRoomTorches(hitFx.reducedMotion);
    target.dressCrownKey();
    target.panels?.mountNote(target.furnishings?.placements ?? []);
    const candles = new Set<THREE.MeshStandardMaterial>();
    for (const group of target.world.roomGroups)
      group.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        for (const m of Array.isArray(node.material) ? node.material : [node.material]) {
          if (m instanceof THREE.MeshStandardMaterial && m.name.endsWith('_flame')) candles.add(m);
        }
      });
    if (decor) candles.add(decor.material);
    target.setCandleMaterials([...candles], hitFx.reducedMotion);
    syncPuzzles(target, true);
    recordMapFixtures(target);
    const lightmapOnly = target.floorNumber === 3 && params.get('roomShading') === 'lightmap';
    for (const room of target.styledRooms)
      lightRoomStyle(room, target.furnishings?.placements ?? [], lightmapOnly);
    if (door) target.world.dressSealedDoors(door.material, door.tileMeters);
    const heroMaterials = await heroSet?.catch(() => null);
    if (target !== floor) return;
    if (heroMaterials) {
      target.world.dressPuzzleGates(heroMaterials.set, heroEnv);
      target.lift?.dress(heroMaterials.set, heroEnv);
      target.crownKey?.dress(heroMaterials.set, heroEnv);
      target.office?.dress(heroMaterials.set, heroEnv);
      target.floatElevator?.dress(heroMaterials.set, heroEnv);
      target.springTension?.dress(heroMaterials.set, heroEnv);
      target.valvehouse?.dress(heroMaterials.set);
      target.pendulumGallery?.dress(heroMaterials.set, heroEnv);
      target.speakingPipes?.dress(heroMaterials.set, heroEnv);
      target.dispatchRoom?.dress(heroMaterials.set, heroEnv);
      target.prismAnnex?.dress(heroMaterials.set, heroEnv);
      target.borrowedLight?.dress(heroMaterials.set, heroEnv);
    }
    target.dressVentSteam(hitFx.reducedMotion);
    if (coffers) {
      target.loot.dress(coffers);
      target.hearth.dress({ brass: coffers.brass });
    }
  }
};
async function prepareFloor(target: FloorView, boot = false): Promise<void> {
  const traceFloor3 = target.floorNumber === 3 ? transitionTrace : null;
  traceFloor3?.mark('Floor 3 dressing started');
  covered = true;
  loadingFailed = false;
  if (stairTransit.phase !== 'loading') showLoading('Loading the tower…');
  let debrisVariants: THREE.Group | null = null;
  try {
    await dressFloor(target);
    if (floor !== target) return;
    traceFloor3?.mark('Floor 3 dressing finished');
    ui?.sync(camera);
    await ui?.waitForArtwork();
    if (floor !== target) return;
    traceFloor3?.mark('Floor 3 artwork ready');
    const warmConservatory = target.floorNumber === 3;
    if (navigator.xr) {
      debrisVariants = target.debrisWarmupVariants();
      // Three's compile pass traverses hidden meshes, so the same light counts as the floor
      // are compiled without drawing or registering an enemy shatter.
      debrisVariants.visible = false;
      target.world.group.add(debrisVariants);
      transitionTrace?.mark(`Floor ${target.floorNumber} debris warmup started`);
    }
    const geometryRoot = target.floorNumber === 1 ? target.world.group : debrisVariants;
    const geometry = geometryRoot
      ? { root: geometryRoot, isCurrent: () => floor === target }
      : undefined;
    const stableLights =
      warmConservatory && !boot && params.get('liftWarmup') !== 'full'
        ? stabilizeConservatoryLights(
            target.world.plan,
            target.world.group,
            target.world.roomGroups,
            target.world.current,
          )
        : null;
    conservatoryLights = stableLights ? { floor: target, update: stableLights.update } : null;
    if (stableLights) traceFloor3?.mark(`Floor 3 fixed point-light count ${stableLights.count}`);
    const roomPointLights: THREE.PointLight[] = [];
    if (!stableLights)
      target.world.group.traverse((node) => {
        if (node instanceof THREE.PointLight && node.visible) roomPointLights.push(node);
      });
    if (warmConservatory) perfMark('floor 3 warmup');
    if (boot) {
      showLoading('Preparing the scene…');
      const combatShaders = navigator.xr ? new THREE.Group() : null;
      if (combatShaders) {
        warmDicePredictionWorker();
        // The veil compiles hidden materials. Keep these references alive across fights so
        // Three.js retains the programs even before a CombatSession owns matching materials.
        combatShaders.name = 'combat-shader-variants';
        combatShaders.visible = false;
        combatShaders.add(
          new CastFx(),
          new CastReveal(),
          new BatchedText(),
          new SigilPlate(),
          createRivetPlateEffect(heroEnv),
        );
        scene.add(combatShaders);
      }

      const [rooms, models, diceVariants] = await Promise.all([
        roomAssets,
        loadedEnemies(),
        combatShaders
          ? prepareDiceWarmup(renderer, sharedDiceModels(), heroEnv).catch((error: unknown) => {
              console.warn('dice warm-up unavailable', error);
              return null;
            })
          : null,
      ]);
      if (diceVariants) combatShaders?.add(diceVariants);
      const [cardArt] = await Promise.all([
        cardArtReady,
        soundReady,
        xr.handsReady,
        loadIconSheet().catch((error: unknown) => console.warn('UI icon atlas unavailable', error)),
      ]);
      if (combatShaders && ui) {
        ui.warmRewardHeaders((texture) => renderer.initTexture(texture));
        const rewardVariants = ui.rewardShaderVariants();
        uiScene.add(rewardVariants);
        await xr.warmBoardShaders(uiScene);
      }
      // One instance per baked room and per loaded automaton, so every program (the corridor's
      // cloth and lamp glass, the vault's braziers, each model's skinning) links behind the veil
      // even when this floor never places it.
      const variants: THREE.Object3D[] = rooms.map((room) => room.instantiate());
      const actors = models.map((model) => model.spawn());
      for (const actor of actors) {
        prepareEnemy(actor);
        variants.push(actor.object);
      }
      const table = await tableAsset;
      if (table) variants.push(table.scene);
      const decor = await tableDecor;
      const decorSample = decor?.sample() ?? null;
      if (decorSample) variants.push(decorSample);
      try {
        await DiceWorld.warmUp();
        const textures = new Set([
          ...rooms.flatMap((room) => room.textures),
          ...(decor?.textures ?? []),
          // The fan samples all atlas pages on its first draw, even for a small opening hand.
          ...(cardArt?.pages ?? []),
          ...(diceVariants ? floorTextures(diceVariants) : []),
          ...floorTextures(target.world.group),
        ]);
        for (const room of target.styledRooms) {
          variants.push(room);
          textures.add(room.userData.finishLightMap);
          room.traverse((mesh) => {
            if (
              !(mesh instanceof THREE.Mesh) ||
              !(mesh.material instanceof THREE.MeshStandardMaterial)
            )
              return;
            for (const map of [
              mesh.material.map,
              mesh.material.normalMap,
              mesh.material.roughnessMap,
              mesh.material.metalnessMap,
            ]) {
              if (map) textures.add(map);
            }
          });
        }
        traceFloor3?.mark('Floor 3 veil started');
        await runVeil(renderer, scene, camera, [...textures], {
          variants,
          roomPointLights,
          primeProgramBindings: !warmConservatory || debrisVariants !== null,
          geometry,
          checkShaderErrors: detailedShaderLogs,
          fadeFrames: 0,
          onPhase: (phase) => traceFloor3?.mark(`Floor 3 veil ${phase} finished`),
        });
      } finally {
        for (const actor of actors) actor.dispose();
        decorSample?.geometry.dispose();
      }
    } else if (warmConservatory) {
      // Room culling leaves distant lightmaps and material variants cold until first use.
      const textures = [...floorTextures(target.world.group)];
      traceFloor3?.mark('Floor 3 veil started');
      await runVeil(renderer, scene, camera, textures, {
        roomPointLights,
        primeProgramBindings: stableLights !== null || debrisVariants !== null,
        geometry,
        checkShaderErrors: detailedShaderLogs,
        fadeFrames: 0,
        onPhase: (phase) => traceFloor3?.mark(`Floor 3 veil ${phase} finished`),
      });
    } else {
      // Culled rooms otherwise defer their first texture uploads to the doorway.
      await runVeil(renderer, scene, camera, [...floorTextures(target.world.group)], {
        roomPointLights,
        primeProgramBindings: true,
        geometry,
        checkShaderErrors: detailedShaderLogs,
        fadeFrames: 0,
      });
    }
    if (debrisVariants) transitionTrace?.mark(`Floor ${target.floorNumber} debris warmup complete`);
    if (floor === target) {
      if (warmConservatory) perfMark('floor 3 warmup complete');
      if (liftArrival === target && target.lift) {
        const eye = camera.getWorldPosition(new THREE.Vector3());
        const at = target.lift.object.localToWorld(new THREE.Vector3(0, 0, 1.5));
        rig.position.x += at.x - eye.x;
        rig.position.z += at.z - eye.z;
        rig.updateMatrixWorld(true);
        target.world.update(at.x, at.z);
        flow.enterRoom(target.world.current);
        liftArrival = null;
      }
      readyFloor = target;
      traceFloor3?.mark('Floor 3 ready');
    }
  } catch (error) {
    if (floor === target) {
      loadingFailed = true;
      failLoading(error);
    }
  } finally {
    debrisVariants?.removeFromParent();
    if (boot)
      void heroSet?.then(
        ({ ktx2 }) => ktx2.dispose(),
        () => {},
      );
  }
}

// Flow glue: persistence, the in-scene boards, starting and resuming runs on a fresh floor.
const persistence = db
  ? bindFlowPersistence(flow, db, () => floor?.world.current ?? flow.room)
  : null;
/** Width of the card a coffer raises, metres: about a reward-board card, readable from the approach. */
const CHEST_CARD_WIDTH = 0.18;
/** The card face a coffer raises: the reward board's atlas face for one card. */
const chestCardFace = (id: string): CofferCardFace => {
  const height = CHEST_CARD_WIDTH * HOLO_CARD_ASPECT;
  const faces = new RewardCardFaces(
    [{ id, x: 0, y: 0, width: CHEST_CARD_WIDTH, height }],
    rewardCardTexture,
  );
  return { object: faces.root, width: CHEST_CARD_WIDTH, height, dispose: () => faces.dispose() };
};
const cofferAt = (target: FloorView, room: number, socketId: string): Coffer | undefined =>
  target.loot.coffers.find((c) => c.room === room && c.socketId === socketId);
/** The hand that grabbed the waiting card for the claim in flight; the card flies to the head otherwise. */
let claimHand: THREE.Object3D | null = null;
const syncNotes = (target: FloorView | null | undefined): void => {
  target?.notes?.sync(
    flow.pressure.notes,
    (room) => flow.cleared.includes(room),
    (room, socket) => flow.isLootOpened(room, socket),
    flow.phase === 'combat' && !target.encounter.activePatrol
      ? target.encounter.activeRoom
      : undefined,
  );
};
flow.onChange((event) => {
  if (event.type === 'map-fixtures') {
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    return;
  }
  syncNotes(floor);
  if (event.type === 'loot') {
    perfMark(`chest-${event.stage}`);
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    const coffer = floor ? cofferAt(floor, event.room, event.socketId) : undefined;
    const at = coffer?.object.localToWorld(new THREE.Vector3(0, 0.38, 0));
    if (event.stage === 'claimed') {
      // The card flies to the claimer; the panel over the coffer then names it.
      coffer?.claimCard(claimHand ?? camera, claimHand ? 0 : 0.3);
      if (floor?.loot.open(event.room, event.socketId, event.loot)) audio?.playSfx('card-draw', at);
    } else if (event.loot.kind === 'card') {
      // The card rises out of the coffer and waits there to be claimed: no panel yet.
      if (coffer) {
        floor?.dismissPuzzleToast();
        coffer.open(true);
        if (event.loot.cogs) coffer.showCogs(event.loot.cogs);
        coffer.showCard(event.loot.card, chestCardFace(event.loot.card), true, camera);
        audio?.playSfx('chest-open', at);
      }
    } else if (floor?.loot.open(event.room, event.socketId, event.loot)) {
      audio?.playSfx('chest-open', at);
      audio?.playSfx('cog-pickup', at);
    }
    return;
  }
  if (event.type === 'crown-key') {
    floor?.crownKey?.sync(true);
    floor?.world.setPuzzleGateOpen('guardian', flow.canEnterPuzzleGate('guardian'));
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    return;
  }
  if (event.type === 'brass-key') {
    floor?.brassKeyStand?.sync(flow.brassKey !== 'missing');
    floor?.loot.syncBrassLock(flow.brassKey === 'spent', false);
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    return;
  }
  if (event.type === 'commission') {
    floor?.office?.sync(flow.commission, event.action === 'claim' ? camera : undefined);
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    return;
  }
  if (event.type === 'calibration') {
    floor?.chartCabinet?.sync(
      flow.calibration,
      false,
      event.action === 'claim' ? camera : undefined,
    );
    floor?.calibrationBench?.sync(flow.calibration);
    floor?.calibrationKey?.sync(flow.calibration.key !== 'missing');
    floor?.calibrationGears?.sync(flow.calibration);
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    return;
  }
  if (event.type === 'hidden-panel') {
    floor?.panels?.sync(flow.hiddenPanel);
    floor?.world.setPuzzleGateOpen('panel', flow.hiddenPanel.opened);
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    return;
  }
  if (event.type === 'salon-organ') {
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    if (event.cogs && floor) {
      floor.showBookSecret({ text: `+${event.cogs} cogs`, caption: 'Salon Air' }, camera);
      audio?.playSfx(
        'cog-pickup',
        floor.furnishings?.organ?.object.getWorldPosition(chimePosition),
      );
    }
    return;
  }
  if (event.type === 'window-cache') {
    floor?.windowCache?.sync(flow.windowCacheRevealed, flow.windowCacheOpened);
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    const at = floor?.windowCache?.object.getWorldPosition(chimePosition);
    if (event.stage === 'claim') {
      audio?.playSfx('cog-pickup', at);
      floor?.showBookSecret({ text: `+${event.cogs} cogs`, caption: '' }, camera);
    } else audio?.playSfx('chest-open', at);
    return;
  }
  if (
    event.type === 'counterweight' ||
    event.type === 'alchemy' ||
    event.type === 'formula' ||
    event.type === 'prism-signal' ||
    event.type === 'dispatch' ||
    event.type === 'speaking-pipes' ||
    event.type === 'reliquary' ||
    event.type === 'valvehouse' ||
    event.type === 'pendulum-gallery' ||
    event.type === 'borrowed-light' ||
    event.type === 'float-elevator' ||
    event.type === 'shadow-stencil' ||
    event.type === 'spring-tension' ||
    event.type === 'dark-circuit' ||
    event.type === 'drum-gallery' ||
    event.type === 'armory-awakened'
  ) {
    if (event.type === 'formula') floor?.office?.sync(flow.commission);
    if (floor) syncPuzzles(floor);
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    return;
  }
  if (event.type === 'bell-chimes') {
    floor?.chimes?.sync(flow.run?.bellChimes, event.feedback === 'claimed' ? camera : undefined);
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    return;
  }
  if (event.type === 'pressure') {
    storedSnapshot = flow.snapshot(Date.now(), event.room);
    if (event.action === 'door') {
      floor?.world.setPuzzleGateOpen('pressure', event.doorOpen);
      floor?.pressure?.sync(event);
      return;
    }
    if (event.action === 'prime') floor?.office?.sync(flow.commission);
    if (event.action === 'note') {
      if (event.note) ui?.readNote(event.note, camera);
    } else {
      floor?.pressure?.sync(event, !hitFx.reducedMotion, event.action);
    }
    return;
  }
  if (event.type === 'hearth') {
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
    if (floor?.hearth.use(event.room, event.socketId, event.healed)) {
      const lit = floor.hearth.hearths.find(
        (h) => h.room === event.room && h.socketId === event.socketId,
      );
      const at = lit?.object.getWorldPosition(new THREE.Vector3());
      audio?.playSfx('steam-vent', at);
      audio?.playSfx('cog-pickup', at);
    }
    return;
  }
  if (event.type === 'book-secret') {
    storedSnapshot = flow.snapshot(Date.now(), event.room);
    floor?.book.setStage(event.room, event.stage);
    floor?.showBookSecret(
      {
        text:
          event.stage === 'key'
            ? 'Clockmaker’s key'
            : event.stage === 'unlock'
              ? 'Unlocked'
              : `+${event.cogs} cogs`,
        caption: event.inscription,
      },
      camera,
    );
    const at = floor?.book.objectAt(event.room)?.getWorldPosition(new THREE.Vector3());
    audio?.playSfx(event.stage === 'unlock' ? 'lock-release' : 'cog-pickup', at);
    return;
  }
  if (event.type !== 'phase') return;
  perfMark(`phase ${event.to}`);
  // Only a flee goes from a fight straight back to exploring: the player steps back to the doorway
  // they came in by, before the snapshot below records the room.
  if (event.from === 'combat' && event.to === 'explore' && !floor?.encounter.activePatrol)
    standAtEntry(flow.room);
  const abandoned = event.to === 'title' && (event.from === 'explore' || event.from === 'combat');
  if (event.to === 'explore' || event.to === 'reward' || event.to === 'guardian-cleared') {
    storedSnapshot = flow.snapshot(Date.now(), floor?.world.current ?? flow.room);
  } else if (event.to === 'death' || event.to === 'victory' || abandoned) {
    storedSnapshot = null;
  }
  if (event.to === 'title' && (event.from === 'death' || event.from === 'victory' || abandoned))
    titleReset = true;
});
/**
 * Moves the player to just inside `room`'s entry doorway (x/z only: in XR the rig's y holds the
 * seated lift), keeping the head where the rig puts it, and faces the desktop view into the room.
 */
function standAtEntry(room: number): void {
  const target = floor;
  const at = target && fleeStandPoint(target.world.plan, target.world.rooms, room);
  if (!target || !at) return;
  rig.updateMatrixWorld(true);
  const head = camera.getWorldPosition(new THREE.Vector3());
  rig.position.x += at.x - head.x;
  rig.position.z += at.z - head.z;
  const r = target.world.rooms[room];
  if (r && !xr.presenting) {
    const cx = (r.footprint.min[0] + r.footprint.max[0]) / 2;
    const cz = (r.footprint.min[1] + r.footprint.max[1]) / 2;
    walker.yaw = (Math.atan2(cx - at.x, -(cz - at.z)) * 180) / Math.PI;
  }
  rig.updateMatrixWorld(true);
}
/** Puts a pristine floor for `seed` under the player, rebuilding in place (no reload, XR stays up). */
const freshFloor = (
  seed: string,
  runSeed = seed,
  contentVersion?: number,
  preservedBookRooms?: readonly number[],
  floorNumber: 1 | 2 | 3 = 1,
): FloorView => {
  if (
    floor &&
    floor.seed === seed &&
    floor.floorNumber === floorNumber &&
    floor.contentVersion === (contentVersion ?? ENCOUNTER_CONTENT_VERSION) &&
    !floorUsed &&
    !preservedBookRooms?.length
  )
    return floor;
  locomotion.setGroundOffset(0);
  combat?.dispose();
  floor?.dispose();
  floor = mountFloor(seed, runSeed, contentVersion, preservedBookRooms, floorNumber);
  floor.setAudio(audio);
  combat = makeCombat(floor);
  void prepareFloor(floor);
  return floor;
};
const startRun = (seed: string, difficulty: Difficulty): void => {
  if (flow.phase !== 'title') return;
  const normalized = normalizeSeed(seed);
  if (showcaseDatabase(normalized) && normalized !== routeSeed) {
    const url = new URL(location.href);
    url.searchParams.set('seed', normalized);
    url.searchParams.set('difficulty', difficulty);
    url.searchParams.delete('title');
    location.assign(url);
    return;
  }
  const target = freshFloor(seed);
  // x/z only: in XR the rig's y holds the seated-height lift from the recenter.
  const spawn = target.world.spawnPoint();
  rig.position.set(spawn.x, rig.position.y, spawn.z);
  walker.yaw = 0;
  floorUsed = true;
  flow.newRun(target.seed, difficulty);
  recordMapFixtures(target);
};
const savedFloor = (snap: RunSnapshot): FloorView => {
  const preservedBookRooms = [
    ...new Set([
      ...(snap.run.bookSecretKeyRooms ?? []),
      ...(snap.run.bookSecretCabinetRooms ?? []),
      ...(snap.run.bookSecretOpenedRooms ?? []),
    ]),
  ];
  const target = freshFloor(
    snap.floorSeed,
    snap.run.seed,
    snap.contentVersion ?? 1,
    preservedBookRooms,
    snap.floorNumber === 3 ? 3 : snap.floorNumber === 2 ? 2 : 1,
  );
  for (const room of snap.clearedEncounters) target.markCleared(Number(room), true);
  for (const key of snap.run.openedLoot ?? []) {
    const opened = parseLootKey(key);
    if (opened) target.loot.markOpened(opened.room, opened.socketId);
  }
  for (const { key, card } of snap.run.pendingLoot ?? []) {
    const opened = parseLootKey(key);
    const coffer = opened && cofferAt(target, opened.room, opened.socketId);
    coffer?.showCard(card, chestCardFace(card), false, camera);
  }
  for (const key of snap.run.usedHearths ?? []) {
    const used = parseLootKey(key);
    if (used) target.hearth.markUsed(used.room, used.socketId);
  }
  target.book.restore(snap.run);
  target.chimes?.sync(snap.run.bellChimes);
  return target;
};

function arriveAtLanding(target: FloorView, entry: StairEntry): void {
  const [fx, fz] = entry.facing;
  if (xr.presenting) {
    const dir = camera.getWorldDirection(new THREE.Vector3());
    rig.rotation.y += Math.atan2(-fx, -fz) - Math.atan2(dir.x, dir.z);
  } else {
    walker.yaw = THREE.MathUtils.radToDeg(Math.atan2(-fx, fz));
    rig.rotation.y = -THREE.MathUtils.degToRad(walker.yaw);
  }
  rig.updateMatrixWorld(true);
  const eye = camera.getWorldPosition(new THREE.Vector3());
  const [x, z] = entry.approach;
  rig.position.x += x - eye.x;
  rig.position.z += z - eye.z;
  rig.updateMatrixWorld(true);
  target.world.update(x, z);
}

let liftArrival: FloorView | null = null;
let liftMusicActive = false;
function travelStairs(byLift = false): boolean {
  const source = floor;
  const transport = byLift ? source?.lift : source?.stairs;
  if (!source || !transport || busy() || flow.phase !== 'explore' || source.locked || !flow.run)
    return false;
  const destination = transport.destination;
  const traceLift =
    byLift && source.floorNumber === 2 && destination === 3 ? transitionTrace : null;
  const nextSeed = floorSeedFor(flow.run.seed, destination);
  const destinationPlan = playableFloorPlan(
    nextSeed,
    source.contentVersion,
    destination,
    flow.run.seed,
  );
  const next = byLift ? null : placeStairEntry(destinationPlan, worldTemplates);
  const arrivalRoom = byLift ? (destinationPlan.liftRoom ?? 0) : next?.room;
  if (arrivalRoom === undefined) return false;
  const pull = ('target' in transport ? transport.target : transport.handle).getWorldPosition(
    new THREE.Vector3(),
  );
  let sounded = false;
  const started = stairTransit.start({
    swing(fraction) {
      transport.open(fraction);
      if (!sounded && fraction > 0.04) {
        sounded = true;
        audio?.playSfx(byLift ? 'astral-lift-open' : 'door-open', pull);
      }
    },
    cross() {
      traceLift?.mark('Floor 2 to 3 lift crossing');
      if (floor !== source || !flow.travelToFloor(destination, arrivalRoom)) {
        transport.open(0);
        return;
      }
      const snap = flow.snapshot(Date.now(), arrivalRoom);
      if (!snap) throw Error('No exploration state after crossing the staircase');
      traceLift?.mark('Floor 3 mount started');
      const target = savedFloor(snap);
      traceLift?.mark('Floor 3 mount finished');
      if (next) arriveAtLanding(target, next);
      else liftArrival = target;
      syncPuzzles(target, true);
      target.pressure?.sync(flow.pressure);
      syncNotes(target);
      storedSnapshot = snap;
    },
  });
  if (started) traceLift?.mark('Floor 2 to 3 lift activated');
  if (started && byLift) {
    liftMusicActive = true;
    audio?.setState('lift');
  }
  if (started) audio?.playSfx('gear-clank', pull, 0.5);
  return started;
}

const continueRun = (): void => {
  if (!storedSnapshot || flow.phase !== 'title') return;
  const saved = restoreUpperRoomLocations(storedSnapshot, worldTemplates);
  const target = savedFloor(saved);
  const roomIndex =
    target.floorNumber === 1 && !saved.run.counterweight?.solved
      ? counterweightResumeRoom(target.world.plan, saved.roomIndex)
      : saved.roomIndex;
  const snap = roomIndex === saved.roomIndex ? saved : { ...saved, roomIndex };
  const at = target.standPoint(snap.roomIndex) ?? target.world.spawnPoint();
  rig.position.set(at.x, rig.position.y, at.z);
  target.world.update(at.x, at.z);
  floorUsed = true;
  if (snap.floorNumber && target.world.stairEntry?.room === snap.roomIndex)
    arriveAtLanding(target, target.world.stairEntry);
  flow.continueRun(snap);
  recordMapFixtures(target);
  syncPuzzles(target, true);
  target.pressure?.sync(flow.pressure);
  syncNotes(target);
};
type BookPressureNote = PressureNoteRecord & { readonly room: number; readonly position: MapPoint };
let pressureBookCache:
  | { readonly layout: string; readonly notes: readonly BookPressureNote[] }
  | undefined;

function readBookPressureNotes(active: FloorView): readonly BookPressureNote[] {
  const lower = flow.explorationOnFloor(1);
  const acquired = lower?.pressure?.notes;
  if (!lower || !acquired?.length) return [];
  const layout = `${lower.floorSeed}:${active.contentVersion}`;
  const capture = (notes: PressureNotes): readonly BookPressureNote[] =>
    notes.placements.flatMap(({ id, room, location }) => {
      const record = notes.record(id);
      return record ? [{ ...record, room, position: [location.x, location.z] }] : [];
    });
  if (pressureBookCache?.layout !== layout) {
    if (active.floorNumber === 1 && active.notes) {
      pressureBookCache = { layout, notes: capture(active.notes) };
    } else {
      const plan = playableFloorPlan(lower.floorSeed, active.contentVersion, 1);
      if (!plan.pressureWing) return [];
      const world = buildFloorWorld(plan, worldTemplates);
      const notes = new PressureNotes(world, active.contentVersion);
      try {
        pressureBookCache = { layout, notes: capture(notes) };
      } finally {
        notes.dispose();
        world.dispose();
      }
    }
  }
  return pressureBookCache.notes.filter(({ id }) => acquired.includes(id));
}

const mapEye = new THREE.Vector3();
const mapViewer = (): THREE.Camera => (xr.presenting ? renderer.xr.getCamera() : camera);
function mapTransport(floorNumber: LogbookMap['floor'], stair: StairEntry | null): MapTransport[] {
  const transport: MapTransport[] = [];
  if (floorNumber !== 3 && stair)
    transport.push({ kind: 'stairs', room: stair.room, position: stair.world });
  const lift = flow.discoveredLift(floorNumber);
  if (lift) transport.push({ kind: 'lift', room: lift.room, position: lift.position });
  return transport;
}

function readMapDiscoveries(
  current: FloorView,
  number: LogbookMap['floor'],
  plan: FloorPlan,
  rooms: readonly WorldRoom[],
  explored: NonNullable<ReturnType<RunFlow['explorationOnFloor']>>,
) {
  const knownHearths = plan.rooms.flatMap((placed) => {
    const room = rooms[placed.index];
    if (placed.role !== 'rest' || !room) return [];
    const socket = hearthSocket(room.template);
    if (!socket) return [];
    return [
      {
        id: `${placed.index}/${socket.id}`,
        room: placed.index,
        position: [
          placed.position[0] + socket.position[0],
          placed.position[1] + socket.position[2],
        ] as const,
      },
    ];
  });
  return logbookDiscoveries({
    plan,
    worldRooms: rooms,
    explored: explored.reachedRooms,
    openedLoot: explored.openedLoot,
    knownNotes: number === 1 ? readBookPressureNotes(current) : undefined,
    knownRubbingRoom:
      number === 2 && flow.reliquarySeal !== 'hidden' ? plan.reliquary?.clueRoom : undefined,
    knownHearths,
    knownPuzzles: explored.puzzleLocations,
  });
}

function mapDoorProgress(
  explored: NonNullable<ReturnType<RunFlow['explorationOnFloor']>>,
): MapDoorProgress {
  return {
    clearedEncounters: explored.clearedEncounters,
    isPuzzleGateUnlocked(gate: PuzzleGate): boolean {
      switch (gate) {
        case 'guardian':
          return flow.canEnterPuzzleGate('guardian');
        case 'pressure':
          return explored.pressure?.solved === true;
        case 'counterweight':
          return flow.counterweight.solved;
        case 'thorn':
          return flow.alchemy.opened;
        case 'archive':
          return flow.conservatoryFormula.opened;
        case 'panel':
          return flow.hiddenPanel.opened;
        case 'prism':
          return explored.prismSignal?.progress === 3;
        case 'dispatch':
          return explored.dispatch?.opened === true;
        case 'cistern':
          return explored.speakingPipes === 'open';
        case 'reliquary':
          return flow.reliquarySeal === 'open';
        case 'valvehouse':
          return flow.valvehouse === 'open';
        case 'pendulum':
          return explored.pendulumGallery?.open === true;
        case 'borrowed-light':
          return flow.borrowedLight.open;
        case 'spring-tension':
          return explored.springTension?.open === true;
        case 'dark-circuit':
          return explored.darkCircuit?.open === true;
        case 'drum-gallery':
          return explored.drumGallery?.open === true;
      }
    },
  };
}

function readMapEnemies(
  current: FloorView,
  number: LogbookMap['floor'],
  explored: NonNullable<ReturnType<RunFlow['explorationOnFloor']>>,
  archivedPlan = current.world.plan,
  archivedRooms = current.world.rooms,
): NonNullable<LogbookMap['enemyMarkers']> {
  if (current.floorNumber !== number) {
    return archivedEnemyMarkers({
      plan: archivedPlan,
      rooms: archivedRooms,
      reachedRooms: explored.reachedRooms,
      clearedEncounters: explored.clearedEncounters,
      armoryAwakened: flow.run?.armoryAwakened === true,
    });
  }
  const defeatedIds = new Set(
    (combat?.session?.controller.state.enemies ?? [])
      .filter((enemy) => enemy.hp <= 0)
      .map((enemy) => enemy.id),
  );
  const sessionBodies = combat?.session?.enemies ?? [];
  const deadBodies = new Set(
    sessionBodies.filter(({ id }) => defeatedIds.has(id)).map(({ body }) => body.uuid),
  );
  return activeEnemyMarkers({
    enemies: current.world.enemies,
    reachedRooms: explored.reachedRooms,
    clearedEncounters: explored.clearedEncounters,
    armoryRoom: current.world.plan.armoryAlcove?.room,
    armoryAwakened: flow.run?.armoryAwakened === true,
    patrol: current.patrolBody,
    patrolDefeated: flow.run?.patrolDefeated === true,
    defeatedIds: deadBodies,
  });
}

function readMinimap(): LogbookMap | null {
  const current = floor;
  if (!current || current.floorNumber !== flow.floorNumber) return null;
  const explored = flow.explorationOnFloor(current.floorNumber);
  if (!explored) return null;
  const { world, floorNumber } = current;
  const eye = mapEye.setFromMatrixPosition(mapViewer().matrixWorld);
  const chart = chartFloor(
    floorNumber,
    world.plan,
    world.rooms,
    explored.reachedRooms,
    { room: world.current, position: [eye.x, eye.z] },
    mapTransport(floorNumber, world.stairEntry),
    world.stairEntry,
    mapDoorProgress(explored),
  );
  return {
    ...chart,
    discoveries: readMapDiscoveries(current, floorNumber, world.plan, world.rooms, explored),
    enemyMarkers: readMapEnemies(current, floorNumber, explored),
    personalMarkers: flow.mapMarkersOnFloor(floorNumber),
  };
}

const ui = floor
  ? new FlowUi({
      flow,
      locationLabel: () => {
        if (!floor) return null;
        const name =
          floor.floorNumber === 3
            ? 'Floor 3 · Alchemical Conservatory'
            : floor.floorNumber === 2
              ? 'Floor 2 · Upper Works'
              : 'Floor 1';
        const mapShowcase =
          floor.floorNumber !== 3 && isShowcaseFloor(floor.seed, floor.floorNumber);
        if (!mapShowcase && flow.run?.seed !== DUNGEON_SHOWCASE_SEED) return name;
        const index = floor.world.current;
        const { template, footprint } = floor.world.rooms[index];
        const width = footprint.max[0] - footprint.min[0],
          depth = footprint.max[1] - footprint.min[1];
        return `${name} · Room ${index} · ${template.id.replaceAll('-', ' ')} · ${width} × ${depth} m`;
      },
      onControlPressed: () => audio?.playSfx('ui-tick'),
      onNoteOpened: (at) => audio?.playSfx('paper-unfold', at),
      reducedMotion,
      logbookHeading: () => {
        logbookDirection.set(0, 0, -1).transformDirection(mapViewer().matrixWorld);
        return Math.atan2(logbookDirection.x, -logbookDirection.z);
      },
      logbookMaps: () => {
        const current = floor;
        if (!current) return [];
        const eye = mapEye.setFromMatrixPosition(mapViewer().matrixWorld);
        return ([1, 2, 3] as const).flatMap((number) => {
          const explored = flow.explorationOnFloor(number);
          if (!explored) return [];
          const live = number === current.floorNumber;
          const plan = live
            ? current.world.plan
            : playableFloorPlan(explored.floorSeed, current.contentVersion, number, flow.run?.seed);
          const rooms = live ? current.world.rooms : worldRooms(plan, worldTemplates);
          const player = live
            ? { room: current.world.current, position: [eye.x, eye.z] as const }
            : undefined;
          const stair =
            number === 3
              ? null
              : live
                ? current.world.stairEntry
                : placeStairEntry(plan, worldTemplates);
          const chart = chartFloor(
            number,
            plan,
            rooms,
            explored.reachedRooms,
            player,
            mapTransport(number, stair),
            stair,
            mapDoorProgress(explored),
          );
          const discoveries = readMapDiscoveries(current, number, plan, rooms, explored);
          const enemyMarkers = readMapEnemies(current, number, explored, plan, rooms);
          const puzzleProgress =
            flow.run &&
            mapPuzzleProgress(
              plan,
              explored,
              flow.run,
              current.contentVersion,
              flow.mapFixturesOnFloor(number),
            );
          return [
            { ...chart, discoveries, enemyMarkers, ...(puzzleProgress && { puzzleProgress }) },
          ];
        });
      },
      puzzlePressureNotes: () =>
        Object.fromEntries(
          (floor ? readBookPressureNotes(floor) : []).map((note) => [note.id, note]),
        ),
      noteRecord: (id) => floor?.notes?.record(id) ?? null,
      keyArt: { url: '/assets/ui/title-2048.jpg', titleSafe: { x: 0.03, y: 0.3, w: 0.27, h: 0.4 } },
      seed: bootSeed,
      snapshot: () => storedSnapshot,
      settings: () => settings ?? { ...DEFAULT_SETTINGS },
      perfTrace: { enabled: () => transitionTrace !== null, setEnabled: setTransitionTrace },
      onNewRun: startRun,
      onContinue: continueRun,
      update: updateNotice,
      // A picked reward card flies to the hand whose ray picked it, else to just before the head.
      dialProbe: heroEnv,
      flyTarget: () =>
        rewardHand ? { object: rewardHand, standoff: 0 } : { object: camera, standoff: 0.3 },
      setTableDistance: (distance) => floor?.setTableDistance(distance, camera) ?? true,
      onSettings: (next) => {
        settings = next;
        audio?.setVolumes({
          master: next.masterVolume,
          music: next.musicVolume,
          sfx: next.sfxVolume,
        });
        Object.assign(locomotion.settings, locomotionSettingsFrom(next));
        xr.setFoveation(next.foveation);
        perf.setFoveation(foveationValue(next.foveation));
        perf.setFpsCounter(next.fpsCounter);
        if (settingsDb) void saveSettings(settingsDb, next);
      },
    })
  : null;
// The boards draw in their own pass over a cleared depth buffer, so the automatons and walls of the
// fight that just ended never hide the reward or summary in front of the player.
const uiScene = new THREE.Scene();
/** The grip of the controller whose ray picked a board control, while that pick is handled. */
let rewardHand: THREE.Object3D | null = null;
/**
 * Opens the in-run menu over exploring or a fight, or closes it. Opening it mid-fight first drops
 * a staged card or a stroke (Escape's old job in a fight). Returns whether anything changed.
 */
const toggleMenu = (): boolean => {
  if (!ui || busy()) return false;
  if (!ui.menuOpen && flow.phase === 'combat') actions.emit({ type: 'combat-cancel' });
  if (!ui.toggleMenu(camera)) return false;
  audio?.playSfx('ui-tick');
  return true;
};
const menuEdge = new ButtonEdge();
const mapEdge = new ButtonEdge();
const menuStick = createStickRadialNavigation<(typeof RUN_MENU_ITEMS)[number]['id'], 'right'>({
  menu: {
    get isOpen() {
      return ui?.menuView === 'main';
    },
    get interactive() {
      return ui?.radialInteractive ?? false;
    },
    setHovered(action) {
      ui?.hover(action ? `menu-${action}` : null);
    },
  },
  items: RUN_MENU_ITEMS.map((item) => item.id),
  isBusy: () => busy() || Boolean(ui?.visible),
  onOpen: toggleMenu,
  onClose: () => {
    if (ui?.closeMenu()) audio?.playSfx('ui-tick');
  },
});
let releaseMenuStick = false;
renderer.xr.addEventListener('sessionend', () => {
  menuStick.reset();
  menuStick.update('right', { x: 0, y: 0, pressed: false });
  releaseMenuStick = false;
});
// Escape toggles the in-run menu; the boards' own Escape (back to the title) is handled below.
window.addEventListener('keydown', (event) => {
  if (busy()) return;
  if (event.key !== 'Escape' || event.repeat || xr.presenting) return;
  if (toggleMenu()) event.preventDefault();
});
if (ui) uiScene.add(ui.root);
if (ui && directSeed) startRun(bootSeed, settings?.difficulty ?? DEFAULT_DIFFICULTY);
ui?.sync(camera);
const heroReady = floor ? prepareFloor(floor, true) : Promise.resolve();
actions.on('select', ({ controlId }) => {
  if (busy()) return;
  if (ui?.activate(controlId)) audio?.playSfx('ui-tick');
});
const uiPointer = createPointer({ far: 6 });
const uiLaserSurfaces = createLaserSurfacePicker();
const handMenu = createHandMenuGlyph();
const handMenuEye = new THREE.Vector3();
scene.add(handMenu.root);
const menuTouch = { left: createMenuTouch(), right: createMenuTouch() };
const menuFront = new THREE.Vector3();
const menuControlAt = (object: THREE.Object3D): string | null => ui?.controlAt(object) ?? null;
const pickUi = (origin: THREE.Vector3, direction: THREE.Vector3): string | null => {
  if (!ui?.visible) return null;
  const hit = uiPointer.cast(origin, direction, ui.targets());
  return hit ? ui.controlAt(hit.object) : null;
};
const mouseRay = (event: Pick<MouseEvent, 'clientX' | 'clientY'>): THREE.Ray => {
  const rect = renderer.domElement.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  camera.updateMatrixWorld(true);
  const caster = new THREE.Raycaster();
  caster.setFromCamera(ndc, camera);
  return caster.ray;
};
let mapDrag: { readonly pointer: number; last: MapPoint; moved: boolean } | null = null;
let minimapPointer: number | null = null;
const endMinimapPointer = (event: PointerEvent): void => {
  if (minimapPointer !== event.pointerId) return;
  minimapPointer = null;
  const commit = event.type === 'pointerup';
  if (commit) ui?.dragMinimapSlider(mouseRay(event));
  ui?.finishMinimapSlider(commit);
  if (renderer.domElement.hasPointerCapture(event.pointerId))
    renderer.domElement.releasePointerCapture(event.pointerId);
};
renderer.domElement.addEventListener('lostpointercapture', endMinimapPointer);
window.addEventListener('pointerup', endMinimapPointer);
window.addEventListener('pointercancel', endMinimapPointer);
const endMapDrag = (event: PointerEvent): void => {
  const { pointerId } = event;
  if (mapDrag?.pointer !== pointerId) return;
  const tap = event.type === 'pointerup' && !mapDrag.moved;
  mapDrag = null;
  if (tap && ui?.visible && !xr.presenting && !busy()) {
    ui.applyLogbookMarker(mouseRay(event));
  }
  if (renderer.domElement.hasPointerCapture(pointerId))
    renderer.domElement.releasePointerCapture(pointerId);
};
renderer.domElement.addEventListener('lostpointercapture', endMapDrag);
window.addEventListener('pointerup', endMapDrag);
window.addEventListener('pointercancel', endMapDrag);
renderer.domElement.addEventListener(
  'wheel',
  (event) => {
    if (!ui || xr.presenting || event.deltaY === 0) return;
    const point = ui.logbookMapPoint(mouseRay(event));
    if (!point) return;
    event.preventDefault();
    const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1;
    const delta = Math.max(-500, Math.min(500, event.deltaY * units));
    ui.adjustLogbookMap(0, 0, Math.exp(-delta * 0.0025), point);
  },
  { passive: false },
);
// Board presses are claimed in the capture phase, so they never start drag-to-look.
window.addEventListener(
  'pointerdown',
  (event) => {
    if (!ui?.visible || xr.presenting || event.button !== 0) return;
    if (event.target !== renderer.domElement) return;
    const ray = mouseRay(event);
    event.stopImmediatePropagation();
    if (minimapPointer !== null) return;
    const id = pickUi(ray.origin, ray.direction);
    if (!busy() && id && ui.startMinimapSlider(id, ray)) {
      minimapPointer = event.pointerId;
      renderer.domElement.setPointerCapture(event.pointerId);
      return;
    }
    if (!id && !busy() && ui.selectLogbookMarkerTool(ray)) return;
    if (!id && !busy() && ui.tapLogbookEdge(ray)) return;
    const point = ui.logbookMapPoint(ray);
    if (point && !mapDrag) {
      mapDrag = { pointer: event.pointerId, last: point, moved: false };
      renderer.domElement.setPointerCapture(event.pointerId);
      return;
    }
    if (id) actions.emit({ type: 'select', controlId: id });
  },
  { capture: true },
);
window.addEventListener('pointermove', (event) => {
  if (minimapPointer === event.pointerId) {
    if (!ui?.dragMinimapSlider(mouseRay(event))) endMinimapPointer(event);
    return;
  }
  if (mapDrag?.pointer === event.pointerId) {
    const point = ui?.logbookMapPoint(mouseRay(event), false);
    if (!point) {
      endMapDrag(event);
      return;
    }
    const dx = point[0] - mapDrag.last[0];
    const dy = point[1] - mapDrag.last[1];
    if (!mapDrag.moved && Math.hypot(dx, dy) < 6) return;
    mapDrag.moved = true;
    ui?.adjustLogbookMap(dx, dy);
    mapDrag.last = point;
    return;
  }
  if (!ui?.visible || xr.presenting || event.target !== renderer.domElement) return;
  const ray = mouseRay(event);
  ui.hover(pickUi(ray.origin, ray.direction));
});
// Treasure: a desktop click on a coffer in the current room opens it, in the capture phase so the
// press never starts drag-to-look. A click that misses falls through to looking around.
const canOpenLoot = (): boolean =>
  !!floor &&
  !busy() &&
  flow.phase === 'explore' &&
  floor.encounter.phase === 'idle' &&
  !ui?.visible;
function takeCrownKey(): boolean {
  const key = floor?.crownKey;
  const run = flow.run;
  if (!key || !run || key.room !== floor?.world.current || !flow.collectCrownKey()) return false;
  const at = key.object.getWorldPosition(chimePosition);
  audio?.playSfx('cog-pickup', at);
  floor.showBookSecret(
    { text: 'Crown Key', caption: `Use at the crowned door on floor ${guardianFloor(run.seed)}.` },
    camera,
  );
  return true;
}
function takeBrassKey(): boolean {
  const stand = floor?.brassKeyStand;
  if (!stand || !flow.takeBrassKey()) return false;
  audio?.playSfx('cog-pickup', stand.key.getWorldPosition(chimePosition), 0.55);
  floor?.showBookSecret(
    { text: 'Brass key', caption: 'Stamped for a lower-floor coffer.' },
    camera,
  );
  return true;
}
function tryCofferKeyLock(pick: LootPick, keyStart: THREE.Vector3): boolean {
  const current = floor;
  const float = current?.world.plan.floatElevator;
  if (current && float?.room === pick.room && pick.socketId === 'chest' && pick.lock) {
    const opened = flow.useFloatElevatorKey();
    const coffer = cofferAt(current, pick.room, pick.socketId);
    audio?.playSfx(
      opened ? 'lock-release' : 'door-locked',
      coffer?.object.getWorldPosition(chimePosition),
    );
    current.showBookSecret(
      opened
        ? { text: 'Lock released', caption: 'Open the lid to claim what is inside.' }
        : { text: 'Reservoir lock', caption: 'The key is in the float elevator.' },
      camera,
    );
    return true;
  }
  const cache = current?.world.plan.brassCache;
  const { room, socketId } = pick;
  if (
    !current ||
    !cache ||
    room !== cache.room ||
    socketId !== cache.socketId ||
    flow.brassKey === 'spent'
  )
    return false;
  const coffer = current.loot.coffers.find((c) => c.room === room && c.socketId === socketId);
  if (flow.brassKey === 'held' && pick.lock) {
    const arrive = () => {
      if (floor !== current || !flow.inspectBrassLock(room, socketId)) return;
      audio?.playSfx('lock-release', coffer?.object.getWorldPosition(chimePosition));
      current.showBookSecret(
        { text: 'Lock released', caption: 'Open the lid to claim what is inside.' },
        camera,
      );
    };
    if (hitFx.reducedMotion) arrive();
    else current.loot.flyBrassKey(keyStart, arrive);
    return true;
  }
  if (pick.lock) flow.inspectBrassLock(room, socketId);
  audio?.playSfx('door-locked', coffer?.object.getWorldPosition(chimePosition));
  current.showBookSecret(
    {
      text: 'Brass lock',
      caption:
        flow.brassKey === 'held'
          ? 'Aim at the padlock to use your key.'
          : 'Its brass plate bears the Upper Works stamp.',
    },
    camera,
  );
  return true;
}
/** Opens the shut coffer, or claims the card waiting over an open one, that a pick found. */
const openCoffer = (pick: LootPick, keyStart: THREE.Vector3): boolean => {
  if (!canOpenLoot()) return false;
  if (tryCofferKeyLock(pick, keyStart)) return true;
  if (floor?.loot.showLock(pick.room, pick.socketId)) {
    const coffer = floor.loot.coffers.find(
      (c) => c.room === pick.room && c.socketId === pick.socketId,
    );
    audio?.playSfx('door-locked', coffer?.object.getWorldPosition(chimePosition));
    return true;
  }
  if (!pick.claim) return flow.openLoot(pick.room, pick.socketId, pick.kind) !== null;
  claimHand = null;
  return flow.claimLoot(pick.room, pick.socketId) !== null;
};
/** How near a hand must be to the waiting card for a squeeze to grab it, metres. */
const GRAB_REACH = 0.25;
/** Claims the waiting card in the current room that `hand` is close enough to grab. */
const grabLootCard = (hand: THREE.Object3D | null): boolean => {
  if (!floor || !hand || !canOpenLoot()) return false;
  const here = floor.loot.coffers.filter((c) => c.room === floor?.world.current);
  const coffer = nearestCard(here, hand.getWorldPosition(new THREE.Vector3()), GRAB_REACH);
  if (!coffer) return false;
  claimHand = hand;
  const claimed = flow.claimLoot(coffer.room, coffer.socketId) !== null;
  claimHand = null;
  return claimed;
};
const useHearth = (pick: HearthPick | null): boolean =>
  !!pick && canOpenLoot() && flow.useHearth(pick.room, pick.socketId) !== null;
const openBook = (pick: ReturnType<FloorView['book']['pick']> | null): boolean => {
  if (!pick || !canOpenLoot()) return false;
  if (pick.kind === 'cabinet') return flow.unlockBookSecret(pick.room);
  if (pick.kind === 'cog') return flow.claimBookSecret(pick.room);
  return flow.findBookSecretKey(pick.room);
};
function operateMachine(hit: PressureAction, hand?: XRHandedness): boolean {
  if (!floor || !canOpenLoot()) return false;
  const room = floor.world.current;
  const result =
    hit.action === 'turn'
      ? flow.turnPressureValve(room, hit.valve)
      : hit.action === 'prime'
        ? flow.primePressure(room)
        : hit.action === 'open'
          ? flow.openPressureDrawer(room)
          : flow.claimPressureReward(room);
  if (floor.pressure) {
    const at = floor.pressure.soundPosition(hit, chimePosition);
    const cue =
      hit.action === 'turn'
        ? 'rotary-dial-detent'
        : hit.action === 'prime'
          ? 'weighted-lever-throw'
          : hit.action === 'claim' && result
            ? 'cog-pickup'
            : 'gear-clank';
    audio?.playSfx(hit.action === 'open' && result ? 'chest-open' : cue, at);
  }
  if (!result && hit.action === 'prime') floor.pressure?.primeMiss(!hitFx.reducedMotion);
  if (hand) {
    const inputs = Array.from(renderer.xr.getSession()?.inputSources ?? []).filter(
      (source) => source.handedness === hand,
    );
    pulseHaptics(
      inputs,
      result ? (hit.action === 'prime' ? 0.6 : hit.action === 'open' ? 0.36 : 0.2) : 0.12,
      result && hit.action === 'prime' ? 260 : 70,
    );
  }
  return true;
}

const BEAT_SECONDS = 0.7;
let playback: { box: BellChimes; notes: readonly BellNote[]; next: number; delay: number } | null =
  null;
const chimePosition = new THREE.Vector3();

function ringNote(box: BellChimes, note: BellNote): void {
  box.cue(note);
  audio?.playChime(note, box.object.getWorldPosition(chimePosition));
}

function operateChimes(pick: BellPick): boolean {
  const box = floor?.chimes;
  if (!box || !canOpenLoot()) return false;
  if (pick.action === 'listen') {
    if (!flow.run || !flow.listenToChimes()) return false;
    const notes = bellMelody(flow.run.seed);
    ringNote(box, notes[0]);
    playback = { box, notes, next: 1, delay: BEAT_SECONDS };
    return true;
  }
  if (pick.action === 'strike' && pick.note !== undefined) {
    const result = flow.strikeChime(pick.note);
    if (!result) return false;
    ringNote(box, pick.note);
    if (result === 'mistake') box.miss();
    if (result === 'solved')
      audio?.playSfx('gear-clank', box.object.getWorldPosition(chimePosition));
    return true;
  }
  if (pick.action === 'claim' && flow.claimChimeReward()) {
    audio?.playSfx('cog-pickup', box.object.getWorldPosition(chimePosition));
    return true;
  }
  return false;
}

function advanceMusicBox(dt: number): void {
  if (!playback) return;
  const { box, notes } = playback;
  if (floor?.chimes !== box || floor.world.current !== box.room || !canOpenLoot()) {
    playback = null;
    return;
  }
  playback.delay -= dt;
  if (playback.delay > 0) return;
  ringNote(box, notes[playback.next++]);
  if (playback.next === notes.length) playback = null;
  else playback.delay += BEAT_SECONDS;
}

function operateWeight(
  hit: NonNullable<ReturnType<NonNullable<FloorView['counterweight']>['pick']>>,
): boolean {
  const station = floor?.counterweight;
  if (!floor || !station) return false;
  if (hit.action === 'collect') {
    if (station.pickupRoom !== floor.world.current || !flow.collectCounterweight()) return false;
    audio?.playSfx('gear-clank');
    floor.showBookSecret(
      { text: 'Counterweight found', caption: 'Return to the Upper Works scale.' },
      camera,
    );
    return true;
  }
  if (station.room !== floor.world.current) return false;
  if (hit.action === 'hang' && !station.hookReady) {
    audio?.playSfx('gear-clank', station.hook.getWorldPosition(chimePosition), 0.4);
    return true;
  }
  const result =
    hit.action === 'weigh' ? flow.weighCounterweight(hit.weight) : flow.hangCounterweight();
  if (result)
    audio?.playSfx(
      result === 'solved' ? PUZZLE_GATE_OPEN_SFX.counterweight : 'gear-clank',
      station.object.getWorldPosition(chimePosition),
    );
  return !!result;
}
function operateCommission(input: CommissionAction): boolean {
  if (!floor?.office || !canOpenLoot()) return false;
  const job = flow.commission;
  if (input.action === 'spring') {
    if (!flow.collectSpring(input.spring)) return false;
    floor.showBookSecret(
      { text: 'Marked escapement', caption: `${flow.commission.progress} of 3 recovered` },
      camera,
    );
    audio?.playSfx('gear-clank');
    return true;
  }
  if (input.action === 'read') {
    floor.office.read();
    floor.showBookSecret(
      {
        text: COMMISSION_TITLES[job.kind],
        caption: job.claimed
          ? 'Paid in full.'
          : job.accepted && job.progress === job.total
            ? 'The keeper has left your payment.'
            : COMMISSION_ORDERS[job.kind],
      },
      camera,
    );
    audio?.playSfx('card-draw');
    return true;
  }
  if (input.action === 'accept') {
    if (!flow.acceptCommission()) return false;
    floor.showBookSecret({ text: 'Order filed', caption: COMMISSION_TITLES[job.kind] }, camera);
    audio?.playSfx('brass-button-press', floor.office.object.getWorldPosition(chimePosition));
    return true;
  }
  if (!flow.claimCommission()) return false;
  floor.showBookSecret(
    { text: `+${COMMISSION_PAYOUT[job.kind]} cogs`, caption: 'Commission settled' },
    camera,
  );
  audio?.playSfx('cog-pickup');
  return true;
}
function readFolio(input: FolioPick): boolean {
  if (!floor || !flow.run) return false;
  const plan = calibrationPlan(flow.run.seed);
  if (input.action === 'key') {
    if (!flow.takeCalibrationKey()) return false;
    floor.showBookSecret(
      { text: 'Square winding key', caption: 'Insert it in the orrery’s lower drive socket.' },
      camera,
    );
    audio?.playSfx('gear-clank');
    return true;
  }
  if (input.action === 'part') {
    if (!flow.takeCalibrationSpare()) return false;
    floor.showBookSecret(
      { text: 'Spare shaft coupling', caption: 'For the Upper Works orrery' },
      camera,
    );
    audio?.playSfx('gear-clank');
    return true;
  }
  if (input.action === 'card') {
    const card = flow.claimCalibrationCard();
    if (!card) return false;
    audio?.playSfx('card-draw');
    floor.showBookSecret(
      { text: 'Card added to deck', caption: CARDS.find((c) => c.id === card)?.name ?? card },
      camera,
    );
    return true;
  }
  const acquired = flow.takeCalibrationChart();
  floor.showBookSecret(
    {
      text:
        plan.kind === 'gears'
          ? acquired
            ? 'Winding key and chart'
            : 'Service diagram'
          : 'Celestial table',
      caption:
        plan.kind === 'gears'
          ? plan.gearOrder.map((id) => GEAR_TEETH[id]).join(' · ') + ' teeth'
          : plan.detents.map((d) => BEARINGS[d]).join(' · '),
    },
    camera,
  );
  audio?.playSfx(acquired ? 'gear-clank' : 'card-draw');
  return true;
}
function takeCalibrationGear({ id }: CalibrationGearPick): boolean {
  if (!flow.takeCalibrationGear(id)) return false;
  floor?.showBookSecret(
    {
      text: `${GEAR_TEETH[id]}-tooth gear found`,
      caption: `${flow.calibration.found.length} of 3 gears`,
    },
    camera,
  );
  audio?.playSfx('gear-clank', undefined, 0.48);
  return true;
}

function operateCalibration(hit: CalibrationAction): boolean {
  const bench = floor?.calibrationBench;
  if (!bench) return false;
  const at = bench.object.getWorldPosition(chimePosition);
  if (hit.action === 'insert-key') {
    audio?.playSfx('gear-clank', at);
    if (flow.insertCalibrationKey()) {
      floor?.showBookSecret(
        { text: 'Winding key seated', caption: 'Turn it once the three bodies match the chart.' },
        camera,
      );
    } else {
      floor?.showBookSecret(
        { text: 'Square socket', caption: 'Find the winding key in the Upper Works.' },
        camera,
      );
    }
    return true;
  }
  if (hit.action === 'repair') {
    audio?.playSfx('gear-clank', at);
    if (flow.repairCalibrationDrive()) {
      floor?.showBookSecret(
        { text: 'Drive restored', caption: 'The rings now move on the shaft.' },
        camera,
      );
    } else if (!flow.calibration.repaired) {
      floor?.showBookSecret(
        { text: 'Split shaft coupling', caption: 'A matching part belongs here.' },
        camera,
      );
    }
    return true;
  }
  if (hit.action === 'wind') {
    audio?.playSfx('spring-wind', at);
    const state = flow.calibration;
    if (state.kind === 'gears' && state.found.length < GEAR_TEETH.length) {
      floor?.showBookSecret(
        {
          text: `${state.found.length} of 3 gears found`,
          caption: 'Find the remaining gears around the Upper Works.',
        },
        camera,
      );
      return true;
    }
    const outcome = flow.windCalibration();
    if (outcome) {
      bench.drive(outcome);
    } else if (!flow.calibration.chart)
      floor?.showBookSecret(
        flow.calibration.kind === 'orrery'
          ? {
              text: 'Celestial table missing',
              caption: 'Read the chart in the pressure supply room.',
            }
          : { text: 'Empty winding arbor', caption: 'A square key fits this spindle.' },
        camera,
      );
    else if (flow.calibration.kind === 'orrery' && !flow.calibration.repaired)
      floor?.showBookSecret(
        { text: 'Drive disconnected', caption: 'The split coupling slips under load.' },
        camera,
      );
    return true;
  }
  const changed =
    hit.action === 'gear'
      ? flow.selectCalibrationGear(hit.id)
      : hit.action === 'seat'
        ? flow.seatCalibrationGear(hit.id)
        : hit.action === 'ring' && flow.turnCalibrationRing(hit.id);
  audio?.playSfx(
    hit.action === 'ring' ? 'rotary-dial-detent' : 'gear-clank',
    at,
    changed ? 1 : 0.5,
  );
  return changed;
}
function checkServiceKnocks(): void {
  const panels = floor?.panels;
  if (panels?.checkKnocks() && flow.discoverHiddenPanel())
    audio?.playSfx('spring-catch', panels.handlePosition());
}

function operatePanel(hit: PanelHit, side?: XRHandedness): boolean {
  if (!floor?.panels || !canOpenLoot()) return false;
  const panels = floor.panels;
  const strong = hit.action === 'unlatch';
  if (hit.action === 'unlatch') {
    const at = panels.handlePosition();
    if (!flow.openHiddenPanel()) return false;
    audio?.playSfx(PUZZLE_GATE_OPEN_SFX.panel, at);
  } else {
    const knock = panels.knock();
    if (!knock) return false;
    audio?.playSfx('panel-hollow', knock.at);
  }
  if (side) {
    const inputs = Array.from(renderer.xr.getSession()?.inputSources ?? []).filter(
      (s) => s.handedness === side,
    );
    pulseHaptics(inputs, strong ? 0.29 : 0.15, strong ? 110 : 35);
  }
  return true;
}
function inspectFormula(clue: FormulaClue): boolean {
  if (!floor || !flow.run) return false;
  flow.learnFormulaClue(clue);
  const recipe = flow.conservatoryFormula.recipe;
  floor.showBookSecret(
    {
      text:
        clue === 'portrait'
          ? 'The painted seal'
          : recipe === 'stillwind'
            ? 'Stillwind · Conservatory cauldron'
            : RECORD_TITLES[recipe],
      caption: flow.describeFormulaClue(clue),
    },
    camera,
  );
  audio?.playSfx('card-draw');
  return true;
}
function operateArchive(
  action: 'pour' | 'unlatch',
  hand?: XRHandedness,
  contact?: THREE.Vector3,
): boolean {
  const archive = floor?.archive;
  const alchemy = floor?.alchemy;
  if (!archive) return false;
  if (action === 'unlatch') {
    if (!flow.useFormula('unlatch')) return false;
    audio?.playSfx(
      ARCHIVE_GATE_OPEN_SFX[flow.conservatoryFormula.recipe],
      (archive.latch ?? archive.object).getWorldPosition(chimePosition),
    );
    return true;
  }
  const formula = flow.conservatoryFormula;
  if (!formula.brewed || formula.revealed) return false;
  if (!formula.carried) {
    audio?.playSfx('brass-button-release');
    floor?.showBookSecret(
      { text: brewNames[formula.recipe], caption: 'Collect the vial from the brew bench.' },
      camera,
    );
    return true;
  }
  const target = contact ?? archive.object.localToWorld(new THREE.Vector3(0, 1.15, 0));
  return (
    alchemy?.throwPotion(alchemyCollector(hand), target, () => {
      if (!flow.useFormula('pour')) return;
      const { opened, recipe } = flow.conservatoryFormula;
      audio?.playSfx(opened ? ARCHIVE_GATE_OPEN_SFX[recipe] : 'sigil-cast', target);
    }) ?? false
  );
}
function alchemyCollector(hand?: XRHandedness): THREE.Object3D {
  return hand === 'left' || hand === 'right' ? (xr.grips()[hand] ?? camera) : camera;
}
function collectAlchemy(
  ingredient: Ingredient,
  hand?: XRHandedness,
  source?: THREE.Object3D,
): boolean {
  if (!flow.collectIngredient(ingredient)) return false;
  floor?.alchemy?.animatePickup(ingredient, alchemyCollector(hand), source);
  audio?.playSfx('card-draw');
  return true;
}
function operateAlchemy(
  hit: NonNullable<ReturnType<NonNullable<FloorView['alchemy']>['pick']>>,
  hand?: XRHandedness,
  contact?: THREE.Vector3,
): boolean {
  if (hit.action === 'take-potion') {
    if (!flow.takePotion()) return false;
    floor?.alchemy?.animatePotionPickup(alchemyCollector(hand));
    const archive = flow.alchemy.opened;
    floor?.showBookSecret(
      {
        text: archive ? brewNames[flow.conservatoryFormula.recipe] : 'Thornwake Draught',
        caption: archive
          ? 'Use the vial on the Conservatory archive.'
          : 'Use the vial on the thorn ward.',
      },
      camera,
    );
    audio?.playSfx('card-draw');
    return true;
  }
  if (hit.action === 'apply') {
    const alchemy = floor?.alchemy;
    if (!alchemy || flow.alchemy.opened || !flow.alchemy.brewed) return false;
    if (!flow.alchemy.carried) {
      audio?.playSfx('brass-button-release');
      floor?.showBookSecret(
        { text: 'Thornwake Draught', caption: 'Collect the vial from the brew bench.' },
        camera,
      );
      return true;
    }
    const target = contact ?? alchemy.wardSeal.getWorldPosition(new THREE.Vector3());
    return alchemy.throwPotion(alchemyCollector(hand), target, () => {
      if (flow.applyPotion()) audio?.playSfx(PUZZLE_GATE_OPEN_SFX.thorn, target);
    });
  }
  if (hit.action === 'collect') return collectAlchemy(hit.ingredient, hand);
  const result = flow.alchemy.opened
    ? flow.addFormulaIngredient(hit.ingredient, floor?.alchemy?.inStillInterval ?? false)
    : flow.addIngredient(hit.ingredient);
  if (result === 'waiting') {
    audio?.playSfx('brass-button-release');
    floor?.showBookSecret(
      {
        text: 'The draft stirs the mixture',
        caption: 'Watch this cauldron’s dial for the marked hour.',
      },
      camera,
    );
  }
  if (result === 'correct' || result === 'mistake') {
    floor?.alchemy?.animateIngredient(hit.ingredient);
    audio?.playSfx('steam-vent');
  }
  return !!result;
}
function operatePrism(hit: NonNullable<PrismPick>): boolean {
  if (hit.action === 'clue') {
    if (!floor?.prismAnnex || !flow.saveLogbookEntry(floor.prismAnnex.clueEntry())) return false;
    audio?.playSfx('paper-unfold');
    return true;
  }
  const prism = floor?.prismAnnex;
  if (!prism) return false;
  if (hit.action === 'exhibit') {
    audio?.playSfx('rotary-dial-detent');
    floor?.showBookSecret(
      { text: prism.cycleDisplay(), caption: 'The prism separates one mark at a time.' },
      camera,
    );
    return true;
  }
  const at = prism.object.getWorldPosition(chimePosition);
  if (hit.action === 'turn') {
    if (!flow.turnPrism()) return false;
    audio?.playSfx('rotary-dial-detent', at);
    return true;
  }
  const result = flow.latchPrismReceiver(hit.channel);
  if (!result) return false;
  audio?.playSfx('brass-button-press', at);
  if (result === 'solved') {
    audio?.playSfx(PUZZLE_GATE_OPEN_SFX.prism, prism.openingPosition(chimePosition));
  } else {
    audio?.playSfx(result === 'mistake' ? 'sigil-fizzle' : 'block-ward', at);
  }
  return true;
}
function operateDispatch(hit: DispatchPick): boolean {
  const station = floor?.dispatchRoom;
  if (!station) return false;
  if (hit.action === 'open') {
    if (!flow.openDispatch()) return false;
    audio?.playSfx(PUZZLE_GATE_OPEN_SFX.dispatch, station.openingPosition(chimePosition));
    return true;
  }
  const at = station.object.getWorldPosition(chimePosition);
  if (hit.action === 'turn') {
    if (!flow.turnDispatch()) return false;
    audio?.playSfx('rotary-dial-detent', at);
    return true;
  }
  const result = flow.sendDispatch();
  if (!result) return false;
  audio?.playSfx('brass-button-press', at);
  station.sendFeedback(result === 'misrouted');
  audio?.playSfx(result === 'misrouted' ? 'gear-clank' : 'steam-vent', at);
  return true;
}

let soundedPipeReceiver: SpeakingPipes | undefined;

function playPipeReply(pipes: SpeakingPipes): void {
  if (!flow.run) return;
  pipes.pulse();
  audio?.playChime(pipeTarget(flow.run.seed), pipes.signalPosition(chimePosition));
}

function operateSpeakingPipes(hit: SpeakingPipesPick): boolean {
  const pipes = floor?.speakingPipes;
  if (!pipes) return false;
  if (hit.action === 'send') {
    if (!flow.primeSpeakingPipes()) return false;
    const at = pipes.senderPosition(chimePosition);
    audio?.playSfx('brass-button-press', at);
    audio?.playSfx('cistern-pipe-send', at);
    return true;
  }
  if (hit.action === 'replay') {
    if (flow.speakingPipes !== 'primed') return false;
    audio?.playSfx('brass-button-press', pipes.signalPosition(chimePosition));
    playPipeReply(pipes);
    return true;
  }
  if (hit.action !== 'select') return false;
  const result = flow.selectSpeakingPipe(hit.channel);
  if (result === 'ignored') return false;
  audio?.playSfx('brass-button-press', pipes.signalPosition(chimePosition));
  if (result === 'opened') {
    audio?.playSfx(PUZZLE_GATE_OPEN_SFX.cistern, pipes.openingPosition(chimePosition));
  } else {
    pipes.reject(hit.channel);
    audio?.playSfx('gear-clank', pipes.signalPosition(chimePosition), 0.5);
  }
  return true;
}

function operateValvehouse(hit: ValvehousePick): boolean {
  const station = floor?.valvehouse;
  if (!station) return false;
  if (hit.action === 'collect') {
    if (!flow.collectValvehouseGasket()) return false;
    audio?.playSfx('cog-pickup', station.supply.getWorldPosition(chimePosition));
    floor?.showBookSecret(
      { text: 'Spare gasket', caption: 'Fit it to the leaking Valvehouse joint.' },
      camera,
    );
    return true;
  }
  if (hit.action === 'seat') {
    const seated = flow.seatValvehouseGasket();
    audio?.playSfx(
      seated ? 'spring-catch' : 'gear-clank',
      station.joint.getWorldPosition(chimePosition),
    );
    return true;
  }
  const tested = flow.testValvehousePressure();
  if (tested !== 'ignored')
    audio?.playSfx('weighted-lever-throw', station.controls.getWorldPosition(chimePosition));
  if (tested === 'leak') {
    station.vent();
    audio?.playSfx('steam-vent', station.joint.getWorldPosition(chimePosition));
    floor?.showBookSecret(
      { text: 'Pressure lost', caption: 'Fit the gasket at the leaking joint.' },
      camera,
    );
  }
  if (tested === 'opened')
    audio?.playSfx(PUZZLE_GATE_OPEN_SFX.valvehouse, station.openingPosition(chimePosition));
  return tested !== 'ignored';
}

function operateFloatElevator(action: FloatElevatorControl): boolean {
  const station = floor?.floatElevator;
  if (!station || (action === 'take' && !station.fittingReachable)) return false;
  const result = flow.operateFloatElevator(action);
  if (result === 'ignored') return false;
  const cue =
    action === 'take'
      ? 'reservoir-release'
      : action === 'fill'
        ? 'reservoir-fill'
        : 'reservoir-drain';
  audio?.playSfx(cue, station.soundPosition(action, chimePosition));
  if (result === 'released')
    floor?.showBookSecret(
      { text: 'Reservoir key found', caption: 'Select the chest’s padlock to use it.' },
      camera,
    );
  return true;
}

function operateShadowStencil(action: ShadowStencilControl): boolean {
  const station = floor?.shadowStencil;
  if (!floor || !station) return false;
  const state = flow.shadowStencil;
  if (action.kind === 'take-plate') {
    if (
      floor.world.current !== station.plateRoom ||
      flow.operateShadowStencil(action) === 'ignored'
    )
      return false;
    audio?.playSfx('gear-clank', station.soundPosition(action, chimePosition));
    floor.showBookSecret(
      { text: 'Etched stencil plate', caption: 'Bring it back to the projector.' },
      camera,
    );
    return true;
  }
  if (floor.world.current !== station.room) return false;
  const at = station.soundPosition(action, chimePosition);
  if (state.plate !== 'installed' && !(action.kind === 'insert-plate' && state.plate === 'held')) {
    audio?.playSfx('gear-clank', at);
    floor.showBookSecret(
      state.plate === 'held'
        ? { text: 'Plate on hand', caption: 'Select the brass slot above the shutter.' }
        : { text: 'Plate missing', caption: 'Look for the etched plate in another room.' },
      camera,
    );
    return true;
  }
  if (action.kind === 'tile' && !station.aligned) {
    audio?.playSfx('brass-button-release', at);
    floor.showBookSecret(
      { text: 'Projection out of line', caption: 'Center it with the shutter and lamp pitch.' },
      camera,
    );
    return true;
  }
  const result = flow.operateShadowStencil(action);
  if (action.kind === 'tile' && action.tile !== station.target.code[state.entry?.length ?? 0]) {
    audio?.playSfx('brass-button-release', at);
    floor.showBookSecret(
      { text: 'Sequence reset', caption: 'Read the projected symbols from left to right.' },
      camera,
    );
    return true;
  }
  if (result === 'ignored') {
    audio?.playSfx('brass-button-release', at);
    return false;
  }
  if (action.kind === 'tile') audio?.playSfx('brass-button-press', at);
  else audio?.playSfx(action.kind === 'pitch' ? 'rotary-dial-detent' : 'stencil-slide', at);
  if (result === 'released') {
    audio?.playSfx('stencil-release', at);
    audio?.playSfx(
      'lock-release',
      cofferAt(floor, station.room, 'chest')?.object.getWorldPosition(chimePosition),
    );
  }
  return true;
}

function operateSpringTension(action: SpringTensionControl): boolean {
  const station = floor?.springTension;
  if (!floor || !station) return false;
  if (action === 'release' && station.sampledTension > 0 && !station.falling) {
    audio?.playSfx('weighted-lever-throw', station.soundPosition(action, false, chimePosition));
    floor.showBookSecret(
      {
        text: 'Wait for the needle to fall',
        caption: 'Pull the clutch as it enters the marked band.',
      },
      camera,
    );
    return true;
  }
  const result = flow.operateSpringTension(action, station.sampledTension);
  if (result === 'ignored') return false;
  floor.dismissPuzzleToast();
  if (action === 'release') {
    audio?.playSfx('weighted-lever-throw', station.soundPosition(action, false, chimePosition));
    station.testCatch(result === 'partial');
  }
  if (result === 'opened') {
    audio?.playSfx('spring-catch', station.soundPosition(action, false, chimePosition));
    floor.showBookSecret(
      { text: 'Catch set', caption: 'The gate opens to the spring recess.' },
      camera,
    );
  } else if (result === 'partial')
    floor.showBookSecret(
      {
        text: 'The catch slipped back',
        caption: 'Wind above the band and try again as the needle falls.',
      },
      camera,
    );
  else if (result === 'slipped')
    floor.showBookSecret(
      { text: 'The spring unwound', caption: 'Stop inside the engraved interval.' },
      camera,
    );
  const cue =
    result === 'opened'
      ? PUZZLE_GATE_OPEN_SFX['spring-tension']
      : result === 'partial'
        ? 'spring-catch'
        : result === 'wound'
          ? 'spring-wind'
          : 'spring-slip';
  const atGate = result === 'opened' || result === 'partial';
  audio?.playSfx(cue, station.soundPosition(action, atGate, chimePosition));
  return true;
}

function operateBorrowedLight(action: BorrowedLightAction, origin: THREE.Vector3): boolean {
  if (action === 'trace') return true;
  if (action === 'glyph') {
    if (!flow.copyBorrowedLightGlyph()) return false;
    floor?.showBookSecret(
      { text: 'Glyph copied to Logbook', caption: 'Trace it on the recess door.' },
      camera,
    );
    audio?.playSfx('paper-unfold', floor?.borrowedLight?.receiverPosition(chimePosition));
    return true;
  }
  const station = floor?.borrowedLight;
  if (action !== 'install-relay') return applyBorrowedLight(action);
  return (
    station?.insertRelayKey(origin, () => {
      if (floor?.borrowedLight === station) applyBorrowedLight(action);
    }) ?? false
  );
}

function applyBorrowedLight(action: BorrowedLightControl): boolean {
  const station = floor?.borrowedLight;
  if (!station) return false;
  const at = station.controlPosition(action, chimePosition);
  const result = flow.operateBorrowedLight(action);
  if (result === 'ignored') return false;
  const cue =
    typeof action === 'number' || action === 'align'
      ? 'rotary-dial-detent'
      : action === 'install-relay' || action === 'install'
        ? 'spring-catch'
        : action === 'reset'
          ? 'brass-button-release'
          : 'cog-pickup';
  audio?.playSfx(cue, at);
  if (result === 'revealed') {
    audio?.playSfx('borrowed-light-receiver', station.receiverPosition(chimePosition));
  } else {
    if (action === 'take-reflector')
      floor?.showBookSecret(
        {
          text: 'Refractor found',
          caption: 'Use Fit Refractor on the post below the brass ring.',
        },
        camera,
      );
    if (action === 'install')
      floor?.showBookSecret(
        { text: 'Refractor fitted', caption: 'Use Turn Refractor on the same plate.' },
        camera,
      );
  }
  return true;
}

function operateDarkCircuit(tile: CircuitTile): boolean {
  const station = floor?.darkCircuit;
  if (!floor || !station) return false;
  const result = flow.turnCircuitTile(tile);
  if (result === 'ignored') return false;
  floor.dismissPuzzleToast();
  audio?.playSfx('circuit-bridge', station.soundPoint(tile));
  if (result === 'opened')
    audio?.playSfx(PUZZLE_GATE_OPEN_SFX['dark-circuit'], station.soundPoint('release'));
  return true;
}

function operateDrumGallery(action: DrumControl): boolean {
  const station = floor?.drumGallery;
  if (!floor || !station || station.playing || !flow.operateDrumGallery(action)) return false;
  floor.dismissPuzzleToast();
  if (action.kind === 'wind') {
    audio?.playSfx('spring-wind', station.soundPoint(action));
    station.play();
  } else audio?.playSfx('drum-pin', station.soundPoint(action));
  return true;
}

function operatePendulum(hit: PendulumPick): boolean {
  const gallery = floor?.pendulumGallery;
  if (!gallery) return false;
  const at = gallery.controlPosition(hit.action, chimePosition);
  if (hit.action === 'release') {
    if (!gallery.start()) return false;
    audio?.playSfx('weighted-lever-throw', at);
    return true;
  }
  if (hit.action.startsWith('weight-')) {
    const weight = Number(hit.action.slice(-1)) as 0 | 1 | 2;
    if (!flow.setPendulumWeight(weight)) return false;
    audio?.playSfx('spring-catch', at);
    return true;
  }
  if (!flow.advancePendulumDetent()) return false;
  audio?.playSfx('rotary-dial-detent', at);
  return true;
}

function operateOrgan(note: OrganNote): boolean {
  const organ = floor?.furnishings?.organ;
  if (!organ || organ.room !== floor?.world.current || !flow.playOrganNote(note)) return false;
  const at = organ.press(note);
  audio?.playOrganNote(note, at);
  const progress = flow.run?.organProgress ?? 0;
  organ.sync(progress, progress === 0);
  return true;
}

function operateArmory(): boolean {
  const station = floor?.armoryAlcove;
  if (!floor || !station) return false;
  if (station.canChallenge) {
    audio?.playSfx('brass-button-press', station.windPosition(chimePosition));
    floor.challengeArmor(camera);
    return true;
  }
  if (!flow.awakenArmory()) return false;
  station.wind();
  audio?.playSfx('armory-awaken', station.windPosition(new THREE.Vector3()));
  return true;
}

function fieldHit(origin: THREE.Vector3, direction: THREE.Vector3) {
  if (!floor) return null;
  const plaque = inspectInstructionalPlaque(origin, direction);
  const stair = floor.stairs?.pick(floor.world.current, origin, direction);
  const note = floor.notes?.pick(origin, direction);
  const machine = floor.pressure?.pick(origin, direction);
  const coffer = floor.loot.pick(origin, direction);
  const hearth = floor.hearth.pick(origin, direction);
  const book = floor.book.pick(origin, direction);
  const chime = floor.chimes?.pick(origin, direction);
  const weight = floor.counterweight?.pick(origin, direction);
  const gate = floor.world.pickLockedDoor(origin, direction);
  const lift = floor.lift?.pick(origin, direction);
  const brew = floor.alchemy?.pick(origin, direction);
  const clock = floor.clock?.pick(origin, direction);
  const archive = floor.archive?.pick(origin, direction);
  const prism = floor.prismAnnex?.pick(origin, direction);
  const evidence = floor.formulaEvidence?.pick(origin, direction);
  const office = floor.office?.pick(origin, direction);
  const looseGear = floor.calibrationGears?.pick(origin, direction);
  const calibration = floor.calibrationBench?.pick(origin, direction),
    folio =
      floor.chartCabinet?.pick(origin, direction) ?? floor.calibrationKey?.pick(origin, direction);
  const crown = floor.crownKey?.pick(origin, direction);
  const key = floor.brassKeyStand?.pick(origin, direction);
  const panel = floor.panels?.pick(origin, direction);
  const windowCache = floor.windowCache?.pick(origin, direction);
  const dispatch = floor.dispatchRoom?.pick(origin, direction);
  const pipes = floor.speakingPipes?.pick(origin, direction);
  const reliquary = floor.reliquary?.pick(origin, direction);
  const valvehouse = floor.valvehouse?.pick(origin, direction);
  const pendulum = floor.pendulumGallery?.pick(origin, direction);
  const borrowedLight = floor.borrowedLight?.pick(origin, direction);
  const floatElevator = floor.floatElevator?.pick(origin, direction);
  const shadowStencil = floor.shadowStencil?.pick(origin, direction);
  const springTension = floor.springTension?.pick(origin, direction);
  const darkCircuit = floor.darkCircuit?.pick(origin, direction);
  const drumGallery = floor.drumGallery?.pick(origin, direction);
  const armory = floor.armoryAlcove?.pick(origin, direction);
  const instrument = floor.furnishings?.organ;
  const organ =
    instrument?.room === floor.world.current ? instrument.pick(origin, direction) : null;
  const score =
    instrument?.room === floor.world.current ? instrument.musicBook.pick(origin, direction) : null;
  const hits = [
    ...(score !== null && instrument
      ? [
          {
            kind: 'logbook-plaque' as const,
            hit: { ...instrument.musicBook.entry, distance: score },
          },
        ]
      : []),
    ...(organ ? [{ kind: 'salon-organ' as const, hit: organ }] : []),
    ...(plaque ? [{ kind: 'logbook-plaque' as const, hit: plaque }] : []),
    ...(pendulum ? [{ kind: 'pendulum' as const, hit: pendulum }] : []),
    ...(borrowedLight ? [{ kind: 'borrowed-light' as const, hit: borrowedLight }] : []),
    ...(floatElevator ? [{ kind: 'float-elevator' as const, hit: floatElevator }] : []),
    ...(shadowStencil ? [{ kind: 'shadow-stencil' as const, hit: shadowStencil }] : []),
    ...(springTension ? [{ kind: 'spring-tension' as const, hit: springTension }] : []),
    ...(darkCircuit ? [{ kind: 'dark-circuit' as const, hit: darkCircuit }] : []),
    ...(drumGallery ? [{ kind: 'drum-gallery' as const, hit: drumGallery }] : []),
    ...(armory ? [{ kind: 'armory' as const, hit: armory }] : []),
    ...(valvehouse ? [{ kind: 'valvehouse' as const, hit: valvehouse }] : []),
    ...(reliquary ? [{ kind: 'reliquary' as const, hit: reliquary }] : []),
    ...(pipes ? [{ kind: 'speaking-pipes' as const, hit: pipes }] : []),
    ...(dispatch ? [{ kind: 'dispatch' as const, hit: dispatch }] : []),
    ...(windowCache ? [{ kind: 'window-cache' as const, hit: windowCache }] : []),
    ...(crown ? [{ kind: 'crown-key' as const, hit: crown }] : []),
    ...(key ? [{ kind: 'brass-key' as const, hit: key }] : []),
    ...(office ? [{ kind: 'commission' as const, hit: office }] : []),
    ...(calibration ? [{ kind: 'calibration' as const, hit: calibration }] : []),
    ...(looseGear ? [{ kind: 'calibration-gear' as const, hit: looseGear }] : []),
    ...(folio ? [{ kind: 'folio' as const, hit: folio }] : []),
    ...(panel ? [{ kind: 'hidden-panel' as const, hit: panel }] : []),
    ...(archive ? [{ kind: 'archive' as const, hit: archive }] : []),
    ...(prism ? [{ kind: 'prism' as const, hit: prism }] : []),
    ...(evidence ? [{ kind: 'formula-clue' as const, hit: evidence }] : []),
    ...(weight ? [{ kind: 'counterweight' as const, hit: weight }] : []),
    ...(lift ? [{ kind: 'lift' as const, hit: lift }] : []),
    ...(brew ? [{ kind: 'alchemy' as const, hit: brew }] : []),
    ...(clock ? [{ kind: 'clock' as const, hit: clock }] : []),
    ...(chime ? [{ kind: 'chime' as const, hit: chime }] : []),
    ...(stair ? [{ kind: 'stairs' as const, hit: stair }] : []),
    ...(note ? [{ kind: 'note' as const, hit: note }] : []),
    ...(machine ? [{ kind: 'machine' as const, hit: machine }] : []),
    ...(coffer ? [{ kind: 'coffer' as const, hit: coffer }] : []),
    ...(hearth ? [{ kind: 'hearth' as const, hit: hearth }] : []),
    ...(book ? [{ kind: 'book' as const, hit: book }] : []),
    ...(gate ? [{ kind: 'gate' as const, hit: gate }] : []),
  ];
  return hits.sort((a, b) => a.hit.distance - b.hit.distance)[0] ?? null;
}

const plaqueRay = new THREE.Raycaster();
const plaqueBounds = new THREE.Box3();
const plaqueContact = new THREE.Vector3();

function inspectInstructionalPlaque(
  origin: THREE.Vector3,
  direction: THREE.Vector3,
): (LogbookEntry & { readonly distance: number }) | null {
  if (!floor) return null;
  const { current, plan, colliders } = floor.world;
  const candidates = [
    [
      'plaque-service-door',
      floor.panels?.note?.object,
      floor.panels?.note?.room,
      /^service-knock-note$/,
    ],
    [
      'plaque-dispatch',
      floor.dispatchRoom?.object,
      plan.dispatchRoom?.source.room,
      /^dispatch-route-scale$/,
    ],
    [
      'plaque-dispatch-return',
      floor.dispatchRoom?.reply,
      plan.dispatchRoom?.replyRoom,
      /^dispatch-routing-slip$/,
    ],
    [
      'plaque-speaking-pipes',
      floor.speakingPipes?.object,
      plan.speakingPipes?.source.room,
      /^speaking-pipes-transmitter-label$/,
    ],
    [
      'plaque-speaking-pipes-receiver',
      floor.speakingPipes?.receiver,
      plan.speakingPipes?.receiverRoom,
      /^speaking-pipes-(receiver|released)-label$/,
    ],
    [
      'plaque-valvehouse',
      floor.valvehouse?.controls,
      plan.valvehouse?.source.room,
      /^valvehouse-controls-sign$/,
    ],
    [
      'plaque-valvehouse-supply',
      floor.valvehouse?.supply,
      plan.valvehouse?.supplyRoom,
      /^valvehouse-supply-sign$/,
    ],
    [
      'plaque-reservoir',
      floor.floatElevator?.clueObject,
      floor.floatElevator?.clueRoom,
      /^reservoir-instructions$/,
    ],
    [
      'plaque-drum-gallery',
      floor.drumGallery?.clueObject,
      floor.drumGallery?.clueRoom,
      /^drum-gallery-score-clue$/,
    ],
  ] as const;
  plaqueRay.set(origin, direction);
  plaqueRay.far = 4;
  let best: (LogbookEntry & { readonly distance: number }) | null = null;
  for (const [id, object, room, name] of candidates) {
    if (!object || room !== current) continue;
    const signs: THREE.Object3D[] = [];
    object.updateWorldMatrix(true, true);
    object.traverseVisible((node) => {
      if (name.test(node.name) && typeof node.userData.labelText === 'string') signs.push(node);
    });
    const hit = plaqueRay.intersectObjects(signs, false)[0];
    if (!hit || (best && best.distance <= hit.distance)) continue;
    const blocked = colliders[current].some(({ min, max }) => {
      plaqueBounds.min.fromArray(min);
      plaqueBounds.max.fromArray(max);
      return (
        !plaqueBounds.containsPoint(hit.point) &&
        plaqueRay.ray.intersectBox(plaqueBounds, plaqueContact) !== null &&
        origin.distanceTo(plaqueContact) < hit.distance - 0.04
      );
    });
    if (blocked) continue;
    const [title, ...lines] = (hit.object.userData.labelText as string).split('\n');
    const body = lines.filter(Boolean).join('\n');
    if (body) best = { id, title, body, origin: title, distance: hit.distance };
  }
  return best;
}
function fileClue(entry: LogbookEntry, at: THREE.Vector3): boolean {
  const saved = flow.saveWorldClue(entry);
  if (!saved) return false;
  floor?.showBookSecret(
    {
      text: saved === 'added' ? 'Added to your Logbook' : 'Already in your Logbook',
      caption: entry.title,
    },
    camera,
  );
  if (saved === 'present') audio?.playSfx('ui-tick');
  else audio?.playSfx('paper-unfold', at);
  return true;
}
const activatePickup = (
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  hand?: XRHandedness,
): boolean => {
  if (!canOpenLoot()) return false;
  checkServiceKnocks();
  const pick = fieldHit(origin, direction);
  if (!pick) return false;
  const activated = (() => {
    switch (pick.kind) {
      case 'logbook-plaque':
        return fileClue(pick.hit, origin.clone().addScaledVector(direction, pick.hit.distance));
      case 'pendulum':
        return operatePendulum(pick.hit);
      case 'borrowed-light': {
        const start =
          pick.hit.action === 'install-relay' && hand === undefined
            ? origin.clone().addScaledVector(direction, 0.36)
            : origin;
        if (start !== origin) start.y -= 0.18;
        return operateBorrowedLight(pick.hit.action, start);
      }
      case 'float-elevator':
        return operateFloatElevator(pick.hit.action);
      case 'shadow-stencil':
        return operateShadowStencil(pick.hit.action);
      case 'spring-tension':
        return operateSpringTension(pick.hit.action);
      case 'dark-circuit':
        return operateDarkCircuit(pick.hit.action);
      case 'drum-gallery':
        return operateDrumGallery(pick.hit.action);
      case 'armory':
        return operateArmory();
      case 'salon-organ':
        return operateOrgan(pick.hit.note);
      case 'valvehouse':
        return operateValvehouse(pick.hit);
      case 'reliquary':
        if (pick.hit.action === 'trace') return true;
        flow.rememberReliquaryRubbing();
        return ui?.readReliquaryRubbing(camera) ?? false;
      case 'speaking-pipes':
        return operateSpeakingPipes(pick.hit);
      case 'dispatch':
        return operateDispatch(pick.hit);
      case 'window-cache':
        return pick.hit.action === 'claim' ? flow.claimWindowCache() : flow.openWindowCache();
      case 'crown-key':
        return takeCrownKey();
      case 'brass-key':
        return takeBrassKey();
      case 'commission':
        return operateCommission(pick.hit);
      case 'calibration':
        return operateCalibration(pick.hit);
      case 'calibration-gear':
        return takeCalibrationGear(pick.hit);
      case 'folio':
        return readFolio(pick.hit);
      case 'hidden-panel':
        return operatePanel(pick.hit, hand);
      case 'archive':
        return operateArchive(
          pick.hit.action,
          hand,
          pick.hit.action === 'pour'
            ? origin.clone().addScaledVector(direction, pick.hit.distance)
            : undefined,
        );
      case 'prism':
        return operatePrism(pick.hit);
      case 'formula-clue':
        return inspectFormula(pick.hit.clue);
      case 'counterweight':
        return operateWeight(pick.hit);
      case 'clock':
        return collectAlchemy(pick.hit.ingredient, hand, floor?.clock?.target);
      case 'alchemy':
        return operateAlchemy(
          pick.hit,
          hand,
          pick.hit.action === 'apply'
            ? origin.clone().addScaledVector(direction, pick.hit.distance)
            : undefined,
        );
      case 'lift':
        return travelStairs(true);
      case 'gate': {
        const hit = pick.hit;
        if (hit.kind === 'pressure' && flow.openPressureDoor()) {
          const at = chimePosition.copy(origin).addScaledVector(direction, hit.distance);
          audio?.playSfx(PUZZLE_GATE_OPEN_SFX.pressure, at);
          return true;
        }
        if (hit.kind === 'guardian' && flow.run) {
          if (flow.unlockGuardianVault()) {
            const at = chimePosition.copy(origin).addScaledVector(direction, hit.distance);
            audio?.playSfx('lock-release', at);
            audio?.playSfx(PUZZLE_GATE_OPEN_SFX.guardian, at);
            return true;
          }
          const where =
            crownKeyFloor(flow.run.seed) === 2 ? 'Upper Works cistern' : 'Prism Annex upstairs';
          floor?.showBookSecret(
            { text: 'Guardian vault', caption: `Find the Crown Key in the ${where}.` },
            camera,
          );
        }
        const rattle =
          hit.kind === 'encounter'
            ? undefined
            : floor?.world.rattlePuzzleGate(hit.kind, hit.gateIndex);
        const at = rattle ?? chimePosition.copy(origin).addScaledVector(direction, hit.distance);
        audio?.playSfx('door-locked', at);
        return true;
      }
      case 'chime':
        return operateChimes(pick.hit);
      case 'stairs':
        return travelStairs();
      case 'note':
        return flow.collectPressureNote(pick.hit.room, pick.hit.id) !== null;
      case 'machine':
        return operateMachine(pick.hit, hand);
      case 'coffer':
        return openCoffer(
          pick.hit,
          origin
            .clone()
            .addScaledVector(direction, 0.32)
            .add(new THREE.Vector3(0, -0.12, 0)),
        );
      case 'hearth':
        return useHearth(pick.hit);
      case 'book':
        return openBook(pick.hit);
    }
  })();
  if (
    activated &&
    floor &&
    (pick.kind !== 'coffer' || pick.hit.lock === true) &&
    pick.kind !== 'gate' &&
    pick.kind !== 'stairs' &&
    pick.kind !== 'lift' &&
    pick.kind !== 'note' &&
    pick.kind !== 'hearth' &&
    pick.kind !== 'book'
  )
    flow.discoverPuzzle(pick.kind, floor.world.current);
  return activated;
};
function recordPuzzleInteraction(id: string, activated: boolean): boolean {
  if (activated && floor) flow.discoverPuzzle(id, floor.world.current);
  return activated;
}
const pickupDistance = (origin: THREE.Vector3, direction: THREE.Vector3): number | null =>
  fieldHit(origin, direction)?.hit.distance ?? null;
/** Ray origin and direction of an XR controller (its -Z axis, the beam the laser draws). */
const controllerRay = (
  controller: THREE.Object3D,
): { origin: THREE.Vector3; direction: THREE.Vector3 } => {
  controller.updateWorldMatrix(true, false);
  return {
    origin: new THREE.Vector3().setFromMatrixPosition(controller.matrixWorld),
    direction: new THREE.Vector3(0, 0, -1).transformDirection(controller.matrixWorld),
  };
};
type FieldTraceSource = { pointer: number } | { controller: THREE.Object3D };
type FieldTraceInput = { source: FieldTraceSource } & (
  | { kind: 'reliquary'; station: StoneReliquary }
  | { kind: 'borrowed-light'; station: BorrowedLight }
);
let fieldTraceInput: FieldTraceInput | null = null;
const fieldTraceSelects = new WeakSet<THREE.Object3D>();
function traceAvailable(input: FieldTraceInput): boolean {
  if (!canOpenLoot() || !floor) return false;
  return input.kind === 'borrowed-light'
    ? floor.borrowedLight === input.station && input.station.canTrace
    : floor.reliquary === input.station &&
        floor.world.current === floor.world.plan.reliquary?.source.room;
}
function beginFieldTrace(
  source: FieldTraceSource,
  origin: THREE.Vector3,
  direction: THREE.Vector3,
): boolean {
  if (fieldTraceInput || !floor) return false;
  const pick = fieldHit(origin, direction);
  if (pick?.kind === 'reliquary' && pick.hit.action === 'trace') {
    const station = floor.reliquary;
    if (!station?.begin(origin, direction)) return false;
    fieldTraceInput = { kind: 'reliquary', station, source };
  } else if (pick?.kind === 'borrowed-light' && pick.hit.action === 'trace') {
    const station = floor.borrowedLight;
    if (!station?.begin(origin, direction)) return false;
    fieldTraceInput = { kind: 'borrowed-light', station, source };
  } else return false;
  audio?.startLoop('sigil-trace', origin.clone().addScaledVector(direction, pick.hit.distance));
  return recordPuzzleInteraction(fieldTraceInput.kind, true);
}
function endFieldTrace(submit: boolean): void {
  const input = fieldTraceInput;
  if (!input) return;
  fieldTraceInput = null;
  audio?.stopLoop('sigil-trace');
  const { station } = input;
  if (!submit || !traceAvailable(input)) {
    station.cancel();
    return;
  }
  const points = station.finish();
  const result =
    input.kind === 'borrowed-light'
      ? flow.submitBorrowedLightTrace(points)
      : flow.submitReliquaryTrace(points);
  if (result === 'opened') {
    const at =
      input.kind === 'borrowed-light'
        ? input.station.gatePosition(chimePosition)
        : input.station.openingPosition(chimePosition);
    audio?.playSfx(PUZZLE_GATE_OPEN_SFX[input.kind], at);
  } else if (result === 'wrong') {
    station.reject();
    const at =
      input.kind === 'borrowed-light'
        ? input.station.gatePosition(chimePosition)
        : input.station.plate.getWorldPosition(chimePosition);
    audio?.playSfx('sigil-fizzle', at);
  } else station.cancel();
}
function closeFpsGauge(origin: THREE.Vector3, direction: THREE.Vector3): boolean {
  if (!perf.closeGauge(origin, direction)) return false;
  audio?.playSfx('ui-tick');
  settings = { ...(settings ?? DEFAULT_SETTINGS), fpsCounter: false };
  ui?.refresh();
  if (settingsDb) void saveSettings(settingsDb, settings);
  return true;
}

window.addEventListener(
  'pointerdown',
  (event) => {
    if (xr.presenting || event.button !== 0 || event.target !== renderer.domElement) return;
    const { origin, direction } = mouseRay(event);
    if (closeFpsGauge(origin, direction)) {
      event.stopImmediatePropagation();
      return;
    }
    if (!floor || !canOpenLoot()) return;
    if (
      beginFieldTrace({ pointer: event.pointerId }, origin, direction) ||
      activatePickup(origin, direction)
    )
      event.stopImmediatePropagation();
  },
  { capture: true },
);
window.addEventListener('pointermove', (event) => {
  const input = fieldTraceInput;
  if (input && 'pointer' in input.source && input.source.pointer === event.pointerId) {
    const { origin, direction } = mouseRay(event);
    if (traceAvailable(input)) input.station.sample(origin, direction);
    else endFieldTrace(false);
    return;
  }
  if (xr.presenting || event.target !== renderer.domElement) return;
  let over = false;
  if (floor && canOpenLoot()) {
    const { origin, direction } = mouseRay(event);
    over = pickupDistance(origin, direction) !== null;
  }
  renderer.domElement.style.cursor = over ? 'pointer' : '';
});
window.addEventListener('pointerup', (event) => {
  const input = fieldTraceInput;
  if (!input || !('pointer' in input.source) || input.source.pointer !== event.pointerId) return;
  if (traceAvailable(input)) {
    const { origin, direction } = mouseRay(event);
    input.station.sample(origin, direction);
  }
  endFieldTrace(true);
});
window.addEventListener('pointercancel', (event) => {
  const input = fieldTraceInput;
  if (input && 'pointer' in input.source && input.source.pointer === event.pointerId)
    endFieldTrace(false);
});
window.addEventListener('blur', () => endFieldTrace(false));
renderer.xr.addEventListener('sessionend', () => endFieldTrace(false));
// Keyboard on the boards: type a seed, arrows move focus, Enter activates, Escape backs out.
let focusIndex = -1;
window.addEventListener('keydown', (event) => {
  if (busy()) return;
  if (!ui?.visible || xr.presenting) return;
  if (ui.typeKey(event.key)) {
    event.preventDefault();
    return;
  }
  const ids = ui.controlIds();
  if (ids.length === 0) return;
  if (ui.nudgeMinimapSlider(ids[focusIndex] ?? null, event.key)) {
    event.preventDefault();
    return;
  }
  if (['ArrowDown', 'ArrowRight', 'Tab'].includes(event.key)) {
    focusIndex = (focusIndex + 1) % ids.length;
  } else if (['ArrowUp', 'ArrowLeft'].includes(event.key)) {
    focusIndex = (focusIndex - 1 + ids.length) % ids.length;
  } else if (event.key === 'Enter' && focusIndex >= 0 && ids[focusIndex]) {
    actions.emit({ type: 'select', controlId: ids[focusIndex] as string });
    focusIndex = -1;
    event.preventDefault();
    return;
  } else if (event.key === 'Escape') {
    flow.toTitle();
    return;
  } else return;
  event.preventDefault();
  ui.hover(ids[focusIndex] ?? null);
});

// Desktop combat verbs: the mouse becomes combat-pointer actions. Presses that land on a combat
// control are claimed in the capture phase so they never start drag-to-look.
const pointerNdc = new THREE.Vector2();
const pointerRaycaster = new THREE.Raycaster();
let pointerCaptured = false;
const emitPointer = (event: PointerEvent, phase: 'down' | 'move' | 'up'): boolean => {
  const session = combat?.session;
  if (!session || xr.presenting || ui?.menuOpen) return false;
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  camera.updateMatrixWorld(true);
  pointerRaycaster.setFromCamera(pointerNdc, camera);
  const { origin, direction } = pointerRaycaster.ray;
  const o = [origin.x, origin.y, origin.z] as const;
  const d = [direction.x, direction.y, direction.z] as const;
  if (phase === 'down' && !session.claims(o, d)) return false;
  actions.emit({
    type: 'combat-pointer',
    phase,
    origin: o,
    direction: d,
    ndc: [pointerNdc.x, pointerNdc.y],
  });
  return true;
};
window.addEventListener(
  'pointerdown',
  (event) => {
    if (event.button !== 0 || event.target !== renderer.domElement) return;
    if (!emitPointer(event, 'down')) return;
    event.stopPropagation();
    pointerCaptured = true;
  },
  { capture: true },
);
window.addEventListener('pointermove', (event) => {
  if (pointerCaptured || event.target === renderer.domElement) emitPointer(event, 'move');
});
const pointerUp = (event: PointerEvent): void => {
  if (!pointerCaptured) return;
  pointerCaptured = false;
  emitPointer(event, 'up');
};
window.addEventListener('pointerup', pointerUp);
window.addEventListener('pointercancel', pointerUp);
// A right click puts a picked-up card back in the hand, the desktop form of letting go of the grip.
renderer.domElement.addEventListener('contextmenu', (event) => {
  if (!combat?.session?.holdingCard || xr.presenting) return;
  event.preventDefault();
  actions.emit({ type: 'combat-cancel' });
});
window.addEventListener('keydown', (event) => {
  if (busy()) return;
  if (floor?.encounter.phase !== 'active' || event.repeat || ui?.menuOpen) return;
  if (event.code === 'KeyE') actions.emit({ type: 'end-turn' });
  else if (event.code === 'KeyT' || event.code === 'Space') actions.emit({ type: 'throw-dice' });
  // F flees through the session, so an elite or guardian fight refuses it as the button would.
  else if (event.code === 'KeyF') combat?.session?.flee();
  // Debug resolution, kept from the greybox phase.
  else if (event.code === 'KeyK') winFight();
});

// XR combat verbs: main hand (right) squeeze grabs a card (letting go puts it back) and holds the
// die; the trigger uses the held card, draws on the plate, throws and presses.
let pullMark: {
  controller: THREE.Object3D;
  side: 'left' | 'right';
  hand: THREE.Object3D;
  start: THREE.Vector3;
} | null = null;
const pullPoint = new THREE.Vector3();
const MAIN_HAND = 'right' as const;
const OFF_HAND = 'left' as const;
const minimapRay = new THREE.Ray();
const minimapControllerRay = (controller: THREE.Object3D): THREE.Ray => {
  controller.updateWorldMatrix(true, false);
  minimapRay.origin.setFromMatrixPosition(controller.matrixWorld);
  minimapRay.direction.set(0, 0, -1).transformDirection(controller.matrixWorld);
  return minimapRay;
};
let xrMinimapDrag: THREE.Object3D | null = null;
let sliderFinger: 'left' | 'right' | null = null;
const fingerRay = new THREE.Ray();
function sliderContact(tip: THREE.Vector3): THREE.Ray {
  fingerRay.origin.copy(tip).addScaledVector(menuFront, 0.065);
  fingerRay.direction.copy(menuFront).negate();
  return fingerRay;
}
const consumedPinches = new WeakSet<THREE.Object3D>();
const sliderSelects = new WeakSet<THREE.Object3D>();
const gaugeCloseSelects = new WeakSet<THREE.Object3D>();
function endXrMinimapDrag(commit: boolean): void {
  if (!xrMinimapDrag) return;
  if (commit) ui?.dragMinimapSlider(minimapControllerRay(xrMinimapDrag));
  xrMinimapDrag = null;
  ui?.finishMinimapSlider(commit);
}
renderer.xr.addEventListener('sessionend', () => endXrMinimapDrag(false));
for (const index of [0, 1]) {
  const controller = renderer.xr.getController(index);
  let gaugeGrip: THREE.Object3D | null = null;
  let noticeButton: NoticeButton | null = null;
  let combatPinch = false;
  let pinchCompleted = false;
  let pinchedKey: FloorView['floatElevator'] = null;
  const bind = (
    type: 'squeezestart' | 'squeezeend' | 'selectstart' | 'selectend',
    control: 'squeeze' | 'trigger',
    pressed: boolean,
  ): void => {
    controller.addEventListener(type, (event) => {
      if (
        gaugeGrip ||
        busy() ||
        (control === 'trigger' &&
          (noticeButton || sliderSelects.has(controller) || gaugeCloseSelects.has(controller)))
      )
        return;
      const input = (event as unknown as { data?: XRInputSource }).data;
      const side = input?.handedness;
      if (side !== 'left' && side !== 'right') return;
      if (
        input?.hand &&
        (control === 'squeeze' ||
          ui?.visible ||
          consumedPinches.has(controller) ||
          !controller.visible)
      )
        return;
      if (input?.hand && !pressed && !pinchCompleted) {
        combat?.session?.cancelPinch(side === MAIN_HAND ? 'main' : 'off');
        return;
      }
      actions.emit({
        type: 'combat-hand',
        hand: side === MAIN_HAND ? 'main' : 'off',
        control,
        pressed,
      });
    });
  };
  controller.addEventListener('selectstart', (event) => {
    const input = (event as unknown as { data?: XRInputSource }).data;
    const side = input?.handedness;
    // The fight may end and show rewards before the pinch is released.
    pinchCompleted = false;
    pinchedKey = null;
    combatPinch = !!input?.hand && !!combat?.session && !ui?.visible;
    consumedPinches.delete(controller);
    noticeButton = input?.hand ? null : (updateNotice.panel?.buttonUnder(controller) ?? null);
    if (input?.hand && (ui?.visible || updateNotice.panel?.visible)) {
      consumedPinches.add(controller);
      return;
    }
    if (noticeButton) return;
    if (
      input?.hand &&
      (side === 'left' || side === 'right') &&
      (menuTouch[side].held || (side === 'right' && handMenu.held) || busy() || !controller.visible)
    ) {
      consumedPinches.add(controller);
      return;
    }
    fieldTraceSelects.delete(controller);
    sliderSelects.delete(controller);
    gaugeCloseSelects.delete(controller);
    if (gaugeGrip || !xr.presenting || busy()) return;
    const { origin, direction } = controllerRay(controller);
    if (closeFpsGauge(origin, direction)) {
      gaugeCloseSelects.add(controller);
      return;
    }
    if (ui?.visible && !xrMinimapDrag) {
      const ray = minimapControllerRay(controller);
      const id = pickUi(ray.origin, ray.direction);
      if (id && ui.startMinimapSlider(id, ray)) {
        xrMinimapDrag = controller;
        sliderSelects.add(controller);
        return;
      }
    }
    if (!canOpenLoot()) return;
    const reservoir = floor?.floatElevator;
    if (input?.hand && (side === 'left' || side === 'right') && reservoir?.fittingReachable) {
      const pinch = xr.pinchGrip(side);
      if (
        pinch &&
        reservoir.near(pinch.getWorldPosition(new THREE.Vector3()), GRAB_REACH)?.action === 'take'
      ) {
        pinchedKey = reservoir;
        return;
      }
    }
    if (beginFieldTrace({ controller }, origin, direction)) {
      fieldTraceSelects.add(controller);
      return;
    }
    if (input?.hand && (side === 'left' || side === 'right')) {
      const pinch = xr.pinchGrip(side);
      if (pinch && operateNearby(side, pinch, 0.1)) consumedPinches.add(controller);
    }
  });
  controller.addEventListener('selectend', (event) => {
    const source = (event as unknown as { data?: XRInputSource }).data;
    if (source?.hand && pullMark?.controller === controller) pullMark = null;
    if (xrMinimapDrag === controller) endXrMinimapDrag(true);
    const input = fieldTraceInput;
    if (input && 'controller' in input.source && input.source.controller === controller)
      endFieldTrace(controller.visible && (!source?.hand || pinchCompleted));
  });
  controller.addEventListener('disconnected', () => {
    pinchedKey = null;
    if (pullMark?.controller === controller) pullMark = null;
    consumedPinches.delete(controller);
    if (xrMinimapDrag === controller) endXrMinimapDrag(false);
    sliderSelects.delete(controller);
    gaugeCloseSelects.delete(controller);
    if (gaugeGrip) perf.releaseGauge(gaugeGrip);
    gaugeGrip = null;
    fieldTraceSelects.delete(controller);
    const input = fieldTraceInput;
    if (input && 'controller' in input.source && input.source.controller === controller)
      endFieldTrace(false);
  });
  controller.addEventListener('select', (event) => {
    pinchCompleted = true;
    const key = pinchedKey;
    pinchedKey = null;
    if (noticeButton) {
      if (updateNotice.panel?.buttonUnder(controller) === noticeButton)
        updateNotice.panel.activate(noticeButton);
      return;
    }
    if (
      gaugeGrip ||
      gaugeCloseSelects.has(controller) ||
      combatPinch ||
      consumedPinches.has(controller) ||
      sliderSelects.has(controller) ||
      fieldTraceSelects.delete(controller) ||
      busy()
    )
      return;
    if (!ui?.visible) {
      if (floor && canOpenLoot() && xr.presenting) {
        if (key) {
          if (key === floor.floatElevator && key.room === floor.world.current)
            recordPuzzleInteraction('float-elevator', operateFloatElevator('take'));
          return;
        }
        const { origin, direction } = controllerRay(controller);
        activatePickup(
          origin,
          direction,
          (event as unknown as { data?: XRInputSource }).data?.handedness,
        );
      }
      return;
    }
    const source = (event as unknown as { data?: XRInputSource }).data;
    if (source?.hand) return;
    const side = source?.handedness;
    if (side === 'right' && menuStick.owns(side)) {
      if (ui.radialInteractive) {
        const action = menuStick.confirm() ?? 'cancel';
        actions.emit({ type: 'select', controlId: `menu-${action}` });
      }
      return;
    }
    const hit = uiPointer.castFrom(controller, ui.targets());
    const id = hit ? ui.controlAt(hit.object) : null;
    if (!id) {
      const { origin, direction } = controllerRay(controller);
      const ray = new THREE.Ray(origin, direction);
      if (!ui.selectLogbookMarkerTool(ray) && !ui.tapLogbookEdge(ray)) ui.applyLogbookMarker(ray);
      return;
    }
    rewardHand = side === 'left' || side === 'right' ? xr.grips()[side] : null;
    actions.emit({ type: 'select', controlId: id });
    rewardHand = null;
  });
  controller.addEventListener('squeezestart', (event) => {
    if (busy()) return;
    const input = (event as unknown as { data?: XRInputSource }).data;
    const side = input?.handedness;
    if (!xr.presenting || (side !== 'left' && side !== 'right')) return;
    const hand = xr.grips()[side];
    if (!hand || input?.hand) return;
    if (!fieldTraceInput && perf.grabGauge(controller, hand)) {
      audio?.playSfx('ui-tick');
      gaugeGrip = hand;
      return;
    }
    operateNearby(side, hand, GRAB_REACH);
  });
  function operateNearby(side: 'left' | 'right', hand: THREE.Object3D, reach: number): boolean {
    if (!canOpenLoot() || !floor) return false;
    const position = hand.getWorldPosition(new THREE.Vector3());
    const organ = floor.furnishings?.organ;
    if (organ?.room === floor.world.current) {
      if (organ.musicBook.near(position, reach)) return fileClue(organ.musicBook.entry, position);
      const key = organ.near(position, Math.min(reach, 0.1));
      if (key) return recordPuzzleInteraction('salon-organ', operateOrgan(key.note));
    }
    const note = floor.notes?.near(position, reach)[0];
    if (note) {
      flow.collectPressureNote(note.room, note.id);
      return true;
    }
    if (
      floor.crownKey?.near(position, reach) &&
      recordPuzzleInteraction('crown-key', takeCrownKey())
    )
      return true;
    if (
      floor.brassKeyStand?.near(position, reach) &&
      recordPuzzleInteraction('brass-key', takeBrassKey())
    )
      return true;
    const office = floor.office?.near(position, reach);
    if (office && recordPuzzleInteraction('commission', operateCommission(office))) return true;
    const looseGear = floor.calibrationGears?.near(position, reach);
    if (looseGear && recordPuzzleInteraction('calibration-gear', takeCalibrationGear(looseGear)))
      return true;
    const cal = floor.calibrationBench?.near(position, reach);
    if (cal && recordPuzzleInteraction('calibration', operateCalibration(cal))) return true;
    const folio =
      floor.chartCabinet?.near(position, reach) ?? floor.calibrationKey?.near(position, reach);
    if (folio && recordPuzzleInteraction('folio', readFolio(folio))) return true;
    checkServiceKnocks();
    const panel = floor.panels?.near(position, reach);
    if (panel && recordPuzzleInteraction('hidden-panel', operatePanel(panel, side))) return true;
    const archive = floor.archive?.near(position, reach);
    if (archive && recordPuzzleInteraction('archive', operateArchive(archive.action, side)))
      return true;
    const prism = floor.prismAnnex?.near(position, reach);
    if (prism && recordPuzzleInteraction('prism', operatePrism(prism))) return true;
    const evidence = floor.formulaEvidence?.near(position, reach);
    if (evidence && recordPuzzleInteraction('formula-clue', inspectFormula(evidence.clue)))
      return true;
    const dispatch = floor.dispatchRoom?.near(position, reach);
    if (dispatch && recordPuzzleInteraction('dispatch', operateDispatch(dispatch))) return true;
    const pipes = floor.speakingPipes?.near(position, reach);
    if (pipes && recordPuzzleInteraction('speaking-pipes', operateSpeakingPipes(pipes)))
      return true;
    const valvehouse = floor.valvehouse?.near(position, reach);
    if (valvehouse && recordPuzzleInteraction('valvehouse', operateValvehouse(valvehouse)))
      return true;
    const pendulum = floor.pendulumGallery?.near(position, reach);
    if (pendulum && recordPuzzleInteraction('pendulum', operatePendulum(pendulum))) return true;
    const borrowedLight = floor.borrowedLight?.near(position, reach);
    if (
      borrowedLight &&
      recordPuzzleInteraction(
        'borrowed-light',
        operateBorrowedLight(borrowedLight.action, position),
      )
    )
      return true;
    const floatElevator = floor.floatElevator?.near(position, reach);
    if (
      floatElevator &&
      recordPuzzleInteraction('float-elevator', operateFloatElevator(floatElevator.action))
    )
      return true;
    const shadowStencil = floor.shadowStencil?.near(position, reach);
    if (
      shadowStencil &&
      recordPuzzleInteraction('shadow-stencil', operateShadowStencil(shadowStencil.action))
    )
      return true;
    const springTension = floor.springTension?.near(position, reach);
    if (
      springTension &&
      recordPuzzleInteraction('spring-tension', operateSpringTension(springTension.action))
    )
      return true;
    const darkCircuit = floor.darkCircuit?.near(position, reach);
    if (
      darkCircuit &&
      recordPuzzleInteraction('dark-circuit', operateDarkCircuit(darkCircuit.action))
    )
      return true;
    const drumGallery = floor.drumGallery?.near(position, reach);
    if (
      drumGallery &&
      recordPuzzleInteraction('drum-gallery', operateDrumGallery(drumGallery.action))
    )
      return true;
    if (
      floor.armoryAlcove?.near(position, reach) &&
      recordPuzzleInteraction('armory', operateArmory())
    )
      return true;
    const clock = floor.clock?.near(position, reach);
    if (
      clock &&
      recordPuzzleInteraction('clock', collectAlchemy(clock.ingredient, side, floor.clock?.target))
    )
      return true;
    const brew = floor.alchemy?.near(position, reach);
    if (brew && recordPuzzleInteraction('alchemy', operateAlchemy(brew, side))) return true;
    const weight = floor.counterweight?.near(position, reach);
    if (weight && recordPuzzleInteraction('counterweight', operateWeight(weight))) return true;
    const chime = floor.chimes?.near(position, reach);
    if (chime && recordPuzzleInteraction('chime', operateChimes(chime))) return true;
    const book = floor.book.near(position, reach);
    if (book) {
      openBook(book);
      return true;
    }
    const machine = floor.pressure?.near(position, reach);
    if (floor.pressure && machine?.action === 'open') {
      // A nearby grip can physically pull the badge; the laser offers the same action at a distance.
      audio?.playSfx('brass-button-press', position);
      pullMark = { side, hand, controller, start: floor.pressure.pump.worldToLocal(position) };
      return true;
    }
    if (machine) {
      recordPuzzleInteraction('machine', operateMachine(machine, side));
      return true;
    }
    return grabLootCard(hand);
  }
  bind('squeezestart', 'squeeze', true);
  controller.addEventListener('squeezeend', (event) => {
    if (
      pullMark &&
      (event as unknown as { data?: XRInputSource }).data?.handedness === pullMark.side
    )
      pullMark = null;
  });
  bind('squeezeend', 'squeeze', false);
  controller.addEventListener('squeezeend', () => {
    if (gaugeGrip) perf.releaseGauge(gaugeGrip);
    gaugeGrip = null;
  });
  bind('selectstart', 'trigger', true);
  bind('selectend', 'trigger', false);
}
const xrHands = (): XrHands => {
  const grips = xr.grips();
  const tips = xr.indexFingertips();
  const rays = xr.rays();
  return {
    main: grips[MAIN_HAND],
    mainRay: rays[MAIN_HAND],
    offRay: rays[OFF_HAND],
    off: grips[OFF_HAND],
    trackedHand:
      xr.handTrackingActive(MAIN_HAND) || (!grips[MAIN_HAND] && xr.handTrackingActive(OFF_HAND)),
    indexTip: tips[MAIN_HAND],
    offIndexTip: tips[OFF_HAND],
    offPinch: xr.pinchGrip(OFF_HAND),
    pinch: xr.pinchGrip(MAIN_HAND),
  };
};

// Scripted-check handle: `?debug` exposes the session and a projection for pointer automation.
if (floor && params.has('debug')) {
  const screenOf = (kind: CombatPick, key?: number | string, u?: number, v?: number) => {
    const point = combat?.session?.worldOf(kind, key, u, v);
    if (!point) return null;
    camera.updateMatrixWorld(true);
    point.project(camera);
    const rect = renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((point.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - point.y) / 2) * rect.height,
    };
  };
  /**
   * Moves the rig 1 m south of the first live automaton, facing north at it, to start that fight.
   * A room number picks that room's fight (guardian included); otherwise the first uncleared
   * room that is not the guardian's (regular or elite), or the guardian's with `{ guardian: true }`.
   */
  const teleportToEncounter = (opts: { guardian?: boolean } | number = {}): number | null => {
    const target = floor;
    if (!target) return null;
    const only = typeof opts === 'number' ? opts : null;
    const guardian = typeof opts === 'number' ? false : (opts.guardian ?? false);
    for (const [room, bodies] of target.world.enemies) {
      const body = bodies.find((b) => b.parent !== null);
      if (!body || target.encounter.isCleared(room)) continue;
      if (only !== null ? room !== only : (room === target.world.plan.guardianRoom) !== guardian)
        continue;
      const at = body.getWorldPosition(new THREE.Vector3());
      rig.position.set(at.x, rig.position.y, at.z + 1);
      walker.yaw = 0;
      return room;
    }
    return null;
  };
  /** Where a scripted approach stands facing the first unopened coffer (or `room`'s), or null. */
  const lootStand = (
    room?: number,
  ): { x: number; z: number; yaw: number; coffer: string } | null => {
    const target = floor;
    if (!target) return null;
    const coffer = target.loot.coffers.find(
      (c) =>
        !c.opened &&
        (room === undefined
          ? target.world.plan.rooms[c.room]?.role === 'treasure'
          : c.room === room),
    );
    const at = coffer ? target.loot.approachPoint(coffer.room, coffer.socketId) : null;
    if (!coffer || !at) return null;
    const there = coffer.object.getWorldPosition(new THREE.Vector3());
    const yaw = (Math.atan2(there.x - at.x, -(there.z - at.z)) * 180) / Math.PI;
    return { x: at.x, z: at.z, yaw, coffer: coffer.object.name };
  };
  /** Where a scripted approach stands facing the first unused hearth (or `room`'s), or null. */
  const hearthStand = (
    room?: number,
  ): { x: number; z: number; yaw: number; hearth: string } | null => {
    const target = floor;
    if (!target) return null;
    const lit = target.hearth.hearths.find(
      (h) => !h.used && (room === undefined || h.room === room),
    );
    const at = lit ? target.hearth.approachPoint(lit.room, lit.socketId) : null;
    if (!lit || !at) return null;
    const there = lit.object.getWorldPosition(new THREE.Vector3());
    const yaw = (Math.atan2(there.x - at.x, -(there.z - at.z)) * 180) / Math.PI;
    return { x: at.x, z: at.z, yaw, hearth: lit.object.name };
  };
  /** Screen point `lift` m above a coffer's or hearth's base, for pointer automation, or null when it is behind the view. */
  const screenOfCoffer = (name: string, lift = 0.3) => {
    const node = floor?.world.group.getObjectByName(name);
    if (!node) return null;
    const p = node.getWorldPosition(new THREE.Vector3());
    p.y += lift;
    camera.updateMatrixWorld(true);
    p.project(camera);
    if (p.z > 1) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((p.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - p.y) / 2) * rect.height,
    };
  };
  Object.assign(window, {
    __combat: {
      get stairTransition() {
        return { phase: stairTransit.phase, opacity: stairTransit.opacity };
      },
      /** Moves the rig to a spot facing the first unopened coffer (or `room`'s), as the walk does for fights. */
      teleportToLoot(room?: number) {
        const stand = lootStand(room);
        if (!stand) return null;
        rig.position.set(stand.x, rig.position.y, stand.z);
        walker.yaw = stand.yaw;
        return stand.coffer;
      },
      screenOfCoffer,
      /** Screen point of the card waiting over the coffer `name`, for a claim click, or null. */
      screenOfLootCard(name: string) {
        const node = floor?.world.group.getObjectByName(name)?.getObjectByName('coffer-card');
        return node?.parent ? screenOfCoffer(name, node.position.y) : null;
      },
      /**
       * Lowers the live phase-1 guardian to `margin` hp (default 1) above its phase-2 threshold, so
       * the next card that damages it crosses the threshold through the rules' own `checkPhase`.
       * Never raises hp, and flips no flag. Returns the new hp and the threshold, or null when no
       * fight is live or no enemy with a phase 2 is in phase 1.
       */
      setGuardianNearPhaseTwo(margin = 1) {
        const controller = combat?.session?.controller;
        const enemy = controller?.state.enemies.find(
          (e) => e.phaseTwo && e.phase === 1 && e.hp > 0,
        );
        if (!controller || !enemy?.phaseTwo) return null;
        const threshold = enemy.maxHp * enemy.phaseTwo.hpFraction;
        const hp = Math.min(enemy.hp, Math.floor(threshold) + Math.max(1, Math.floor(margin)));
        controller.state = {
          ...controller.state,
          enemies: controller.state.enemies.map((e) => (e.id === enemy.id ? { ...e, hp } : e)),
        };
        return { id: enemy.id, hp, maxHp: enemy.maxHp, threshold };
      },
      /** Moves the rig to a spot facing the first unused hearth (or `room`'s). Returns its node name, or null. */
      teleportToHearth(room?: number) {
        const stand = hearthStand(room);
        if (!stand) return null;
        rig.position.set(stand.x, rig.position.y, stand.z);
        walker.yaw = stand.yaw;
        return stand.hearth;
      },
      get session() {
        return combat?.session ?? null;
      },
      /** The floor's audio director, for reading its state and music request. */
      get audio() {
        return audio;
      },
      get banner() {
        return combat?.banner ?? '';
      },
      get floor() {
        return floor;
      },
      camera,
      screenOf,
      /** Stand beside a service slip, facing it, for a seeded exploration walk. */
      teleportToNote(id: Parameters<RunFlow['collectPressureNote']>[1]) {
        const note = floor?.notes?.placements.find((p) => p.id === id);
        if (!floor || !note) return null;
        const at = note.location;
        const room = floor.world.rooms[note.room];
        const cx = (room.footprint.min[0] + room.footprint.max[0]) / 2,
          cz = (room.footprint.min[1] + room.footprint.max[1]) / 2;
        const dir = new THREE.Vector3(cx - at.x, 0, cz - at.z);
        if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
        dir.normalize();
        for (const angle of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) {
          const side = dir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
          const x = at.x + side.x * 1.8,
            z = at.z + side.z * 1.8;
          if (
            x < room.footprint.min[0] + 0.25 ||
            x > room.footprint.max[0] - 0.25 ||
            z < room.footprint.min[1] + 0.25 ||
            z > room.footprint.max[1] - 0.25
          )
            continue;
          if (
            floor.world.colliders[note.room].some(
              (b) =>
                x > b.min[0] - 0.18 &&
                x < b.max[0] + 0.18 &&
                z > b.min[2] - 0.18 &&
                z < b.max[2] + 0.18,
            )
          )
            continue;
          rig.position.set(x, rig.position.y, z);
          walker.yaw = (Math.atan2(at.x - x, -(at.z - z)) * 180) / Math.PI;
          floor.world.update(x, z);
          return note.room;
        }
        return null;
      },
      teleportToPressure(place: 'entrance' | 'gallery' | 'pump') {
        const works = floor?.pressure;
        if (!works || !floor) return null;
        const fixture = works[place];
        const offset = place === 'gallery' ? 1.25 : place === 'pump' ? 2.38 : 2.6;
        const at = fixture.localToWorld(new THREE.Vector3(place === 'pump' ? 0.24 : 0, 0, offset));
        const target = fixture.getWorldPosition(new THREE.Vector3());
        rig.position.set(at.x, rig.position.y, at.z);
        walker.yaw = (Math.atan2(target.x - at.x, -(target.z - at.z)) * 180) / Math.PI;
        floor.world.update(at.x, at.z);
        return floor.world.current;
      },
      teleportToEncounter,
      hitFx,
      locomotion,
      drive,
      comfortVignette,
      teleportView,
      heroReady,
      /** Draw calls and triangles of the last scene pass (before the board pass). */
      get stats() {
        return { ...sceneStats };
      },
    },
    __flow: {
      flow,
      ui,
      setCheat(next: 'win' | 'lose' | null) {
        cheat = next;
      },
      /** Screen point of a board control, for pointer automation. */
      screenOfControl(controlId: string) {
        const radialNames: Record<string, string> = {
          'menu-settings': 'radial-menu-settings',
          'menu-deck': 'radial-menu-deck',
          'menu-items': 'radial-menu-items',
          'menu-logbook': 'radial-menu-logbook',
          'menu-cancel': 'radial-menu-cancel',
          'menu-resume': 'radial-menu-cancel',
        };
        const node = ui?.root.getObjectByName(radialNames[controlId] ?? controlId);
        if (!node) return null;
        const p = node.getWorldPosition(new THREE.Vector3());
        camera.updateMatrixWorld(true);
        p.project(camera);
        const rect = renderer.domElement.getBoundingClientRect();
        return {
          x: rect.left + ((p.x + 1) / 2) * rect.width,
          y: rect.top + ((1 - p.y) / 2) * rect.height,
        };
      },
      flushed: () => persistence?.flushed() ?? Promise.resolve(),
    },
  });
}

actions.on('new-run', ({ seed }) => {
  if (flow.phase === 'title') {
    startRun(seed ?? ui?.seed ?? randomSeed(), settings?.difficulty ?? DEFAULT_DIFFICULTY);
  }
});

const enterButton = document.createElement('button');
enterButton.id = 'enter-vr';
enterButton.textContent = 'Enter VR';
enterButton.disabled = true;
Object.assign(enterButton.style, {
  position: 'fixed',
  bottom: '24px',
  left: '50%',
  transform: 'translateX(-50%)',
  padding: '12px 28px',
  font: '600 16px system-ui, sans-serif',
  color: PALETTE.void,
  background: PALETTE.brass,
  border: 'none',
  borderRadius: '6px',
});
enterButton.addEventListener('click', () => {
  // Resume audio inside the click, before requestSession: window gestures stop once immersive.
  if (busy()) return;
  audio?.unlock('enter-vr');
  void xr.enter();
});
app.append(enterButton);
if (proofView) enterButton.hidden = true;
let vrSupported = false;
void xr.supported().then((ok) => {
  vrSupported = ok;
  enterButton.disabled = busy() || !ok;
  if (!ok) enterButton.textContent = 'VR not available';
});
// `?debug` keeps every card release as a replay trace (P3-T3) and offers them as one JSON download
// outside the headset session, for `tests/fixtures/fling/recorded/`.
const traceButton = document.createElement('button');
traceButton.id = 'fling-trace-download';
Object.assign(traceButton.style, {
  position: 'fixed',
  bottom: '24px',
  right: '24px',
  padding: '10px 18px',
  font: '600 14px system-ui, sans-serif',
  color: PALETTE.void,
  background: PALETTE.candle,
  border: 'none',
  borderRadius: '6px',
  display: 'none',
});
traceButton.addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([flingTraceLog.toJson()], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `fling-traces-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
let traceCount = -1;
const syncTraceButton = (inXr: boolean): void => {
  const n = flingTraceLog.traces.length;
  if (n !== traceCount) {
    traceCount = n;
    traceButton.textContent = `Download ${n} fling trace${n === 1 ? '' : 's'}`;
  }
  traceButton.style.display = !inXr && n > 0 ? '' : 'none';
};
if (showDebugHud) {
  flingTraceLog.enabled = true;
  app.append(traceButton);
}
actions.on('enter-xr', () => {
  enterButton.style.display = 'none';
  syncTraceButton(true);
  camera.position.set(0, 0, 0);
  recenterPending = true;
});
actions.on('exit-xr', () => {
  stopTravel();
  enterButton.style.display = '';
  syncTraceButton(false);
  camera.position.set(0, 1.6, 0);
  rig.position.y = locomotion.standingFloorY;
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const sceneStats = { calls: 0, triangles: 0 };
let minimap: Minimap | null = null;
let framedSession: unknown = null;
let framedAspect = 0;
const loadingScene = new THREE.Scene();
loadingScene.background = new THREE.Color(PALETTE.void);
let loadingLabel: CanvasLabel | undefined;
const timer = new THREE.Timer();
const desktopEyes = [camera];
function updateFrame(time: number, frame?: XRFrame): void {
  timer.update(time);
  const deltaSeconds = Math.min(timer.getDelta(), 0.1);
  if (titleReset) {
    // Rebuilt between frames: Return to title fires inside the board's input handling.
    titleReset = false;
    const target = freshFloor(ui?.seed ?? randomSeed());
    const spawn = target.world.spawnPoint();
    rig.position.set(spawn.x, rig.position.y, spawn.z);
    floorUsed = false;
    // The title board was placed before the move: re-place it in front of the moved head.
    rig.updateMatrixWorld(true);
    ui?.recenter(camera);
  }
  stairTransit.update(deltaSeconds, floor === readyFloor || loadingFailed);
  if (liftMusicActive && (stairTransit.phase === 'idle' || loadingFailed)) {
    liftMusicActive = false;
    if (loadingFailed) audio?.setState('explore');
  }
  if (floor && floor !== readyFloor) {
    if (liftMusicActive || loadingFailed) audio?.update(deltaSeconds);
    if (stairTransit.phase === 'loading' && !loadingFailed) {
      stairFade.render(renderer, camera, 1);
      return;
    }
    if (xr.presenting) {
      loadingLabel ??= new CanvasLabel(768, 128, 0.85);
      const message = loadingFailed ? 'Load failed · Exit VR to retry' : 'Loading the tower…';
      if (loadingLabel.mesh.userData.message !== message) {
        loadingLabel.mesh.userData.message = message;
        loadingLabel.draw((ctx, w, h) => {
          ctx.font = '46px Georgia, serif';
          ctx.fillStyle = PALETTE.parchment;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(message, w / 2, h / 2);
        });
        loadingScene.add(loadingLabel.mesh);
      }
      camera.getWorldQuaternion(loadingLabel.mesh.quaternion);
      camera.getWorldPosition(loadingLabel.mesh.position);
      loadingLabel.mesh.translateZ(-1.4);
      renderer.render(loadingScene, camera);
    }
    return;
  }
  const inputStage = questPerfStageStart('input.update');
  if (xr.presenting) {
    xr.updateViewer(frame);
    const colliders = floor?.world.nearbyColliders() ?? [];
    const walkable = floor?.world.nearbyWalkable() ?? [];
    if (floor) locomotion.setWorld(colliders, walkable, 0, floor.world.teleportSurfaceHeight);
    if (recenterPending && frame) {
      locomotion.recenter();
      recenterPending = false;
      // A board up at Enter VR (the title) still holds its desktop placement, which can sit
      // behind a player who entered facing elsewhere.
      ui?.recenter(camera);
    }
    if (mapEdge.step(xr.buttonPressed(MAP_BUTTON.side, MAP_BUTTON.index))) ui?.openMap(camera);
    if (menuEdge.step(xr.buttonPressed(MENU_BUTTON.side, MENU_BUTTON.index))) toggleMenu();
    const sticks = xr.sticks();
    const { right } = sticks;
    const mode = (settings ?? DEFAULT_SETTINGS).handMovement;
    if (
      floor &&
      flow.phase === 'explore' &&
      !floor.locked &&
      !ui?.visible &&
      !busy() &&
      !fieldTraceInput &&
      !pullMark &&
      xr.handTrackingActive()
    ) {
      camera.updateMatrix();
      const yaw = -THREE.MathUtils.degToRad(yawFromMatrix(camera.matrix.elements));
      const left = leftRing.sample(xr.trackedHand('left'), mode, yaw, ringOffset);
      if (leftRing.active) sticks.left = left;
      const turn = rightRing.sample(
        xr.trackedHand('right'),
        mode,
        yaw,
        -ringOffset,
        locomotion.settings.turnMode,
      );
      if (rightRing.active) sticks.right = turn;
    } else stopTravel();
    // Locomotion reports +Y forward; the shared radial uses WebXR's raw -Y for up.
    menuStick.update('right', { x: right[0], y: -right[1], pressed: xr.buttonPressed('right', 3) });
    const panningMap = ui?.panLogbookStick(right[0], right[1], deltaSeconds);
    if (menuStick.active || panningMap) releaseMenuStick = true;
    else if (Math.hypot(...right) < 0.2) releaseMenuStick = false;
    const aimSource = xr.rays().right;
    const aimRay = aimSource ? controllerRay(aimSource) : null;
    drive.step({
      dt: deltaSeconds,
      left: sticks.left,
      right: releaseMenuStick ? [0, 0] : sticks.right,
      rightRay: aimRay
        ? {
            origin: [aimRay.origin.x, aimRay.origin.y, aimRay.origin.z],
            direction: [aimRay.direction.x, aimRay.direction.y, aimRay.direction.z],
          }
        : null,
      locked: stairTransit.phase !== 'idle' || (floor?.locked ?? false),
      boardVisible: ui?.visible ?? false,
    });
    // The skinned hands use world-space poses, so sample after the rig has moved.
    xr.updateHands(deltaSeconds, frame);
    const palm = mode === 'miniature' && leftRing.active ? xr.trackedPalm('left') : null;
    if (palm) {
      camera.getWorldPosition(travelEye);
      const at = palmRoom.update(
        palm.position,
        travelEye,
        yawFromMatrix(camera.matrixWorld.elements),
        rightRing.active ? null : xr.indexFingertips().right,
        walkable,
        colliders,
        (x, z) => locomotion.miniatureLanding(travelEye, x, z) !== null,
      );
      if (at) {
        locomotion.jumpFromMiniature(travelEye, at);
        xr.updateHands(0);
        palmRoom.hide();
      }
    } else palmRoom.hide();
  } else {
    const pose = floor?.encounter.tablePose;
    const encounter = floor?.encounter;
    const fighting =
      encounter?.phase === 'active' ||
      (encounter?.phase === 'unfolding' && (!encounter.activePatrol || encounter.patrolAtSlot));
    if (fighting && pose) {
      const eye = camera.getWorldPosition(new THREE.Vector3());
      const ahead = Math.hypot(pose.x - eye.x, pose.z - eye.z);
      // Walls can push the table off the player's heading, and the walker cannot turn mid-fight,
      // so the desktop view turns to the table as the fight opens.
      if (desktop.frameCombat(combatPitch(ahead, eye.y - pose.height, camera.fov))) {
        walker.yaw = pose.yaw;
      }
      // Once the HUD exists, fit the tray, plate and automatons (wider fov if the table is close).
      const session = combat?.session;
      if (session && (framedSession !== session || framedAspect !== camera.aspect)) {
        framedSession = session;
        framedAspect = camera.aspect;
        desktop.refineCombat(
          fitCombatFraming({
            eye,
            headingDeg: pose.yaw,
            aspect: camera.aspect,
            baseFov: desktop.baseFov,
            ...session.framingPoints(),
          }),
        );
      }
    } else {
      desktop.frameCombat(null);
      framedSession = null;
    }
    desktop.update();
    walker.enabled = !floor?.locked && !ui?.visible && stairTransit.phase === 'idle';
    walker.update(deltaSeconds, locomotion.standingFloorY);
  }
  questPerfStageEnd(inputStage);
  camera.getWorldPosition(standingAt);
  locomotion.followGround(
    standingAt.x,
    standingAt.z,
    floor?.world.stairGroundHeight(standingAt.x, standingAt.z) ?? 0,
  );
  cardProof?.update(time / 1000, xr.presenting);
  // The in-run menu pauses the floor and the fight: no triggers, no encounter clock, no session.
  if (xr.presenting) renderer.xr.updateCamera(camera);
  else camera.updateWorldMatrix(true, false);
  advanceMusicBox(deltaSeconds);
  const paused = stairTransit.phase !== 'idle' || (ui?.menuOpen ?? false);
  if (floor) floor.suspendTriggers = flow.phase !== 'explore' || paused;
  const floorStage = questPerfStageStart('floor.update');
  floor?.update(
    camera,
    paused ? 0 : deltaSeconds,
    xr.presenting ? renderer.xr.getCamera().cameras : desktopEyes,
  );
  questPerfStageEnd(floorStage);
  if (floor && flow.inRun) {
    const lift = floor.lift;
    if (lift?.room === floor.world.current && !flow.discoveredLift(floor.floorNumber)) {
      lift.object.getWorldPosition(liftPositionOnMap);
      flow.discoverLift(lift.room, [liftPositionOnMap.x, liftPositionOnMap.z]);
    }
    flow.enterRoom(floor.world.current);
    checkServiceKnocks();
    perfRoom(floor.world);
    if (encounterStartsFight(floor.encounter.phase, flow.phase)) {
      const room = floor.encounter.activeRoom;
      if (flow.fightStarted(room, !!floor.encounter.activePatrol) && xr.presenting) {
        ui?.prepareReward(fightTier(floor, room), (texture) => renderer.initTexture(texture));
      }
    }
  }
  if (combat) combat.paused = paused;
  const combatStage = questPerfStageStart('combat.update');
  combat?.update(deltaSeconds, xr.presenting ? xrHands() : null);
  questPerfStageEnd(combatStage);
  // The XR layout is the 3D table's; only the desktop view slides the HUD into frame.
  if (xr.presenting) combat?.session?.resetHud();
  else combat?.session?.fitHudToView(camera);
  ui?.setHandTracking(xr.presenting && xr.handTrackingActive(), camera);
  const hands = xr.presenting && !busy() ? xr.indexFingertips() : null;
  const notice = updateNotice.panel?.visible ? updateNotice.panel : null;
  if (notice) {
    const rays = xr.controllerRays();
    notice.update(camera, hands?.left ?? null, hands?.right ?? null, [rays.left, rays.right]);
  }
  const glyphPalm =
    hands && !palmRoom.root.visible && (flow.phase === 'explore' || flow.phase === 'combat')
      ? xr.trackedPalm('left')
      : null;
  if (glyphPalm) camera.getWorldPosition(handMenuEye);
  if (handMenu.update(glyphPalm, hands?.right ?? null, handMenuEye)) {
    const ray = xr.rays().right;
    if (ray) consumedPinches.add(ray);
    toggleMenu();
  }
  const rewardUiStage = flow.phase === 'reward' ? questPerfStageStart('flow.reward-ui') : null;
  ui?.sync(camera);
  if (rewardUiStage !== null) questPerfStageEnd(rewardUiStage);
  let touchHover: string | null = null;
  const menuInteractive = xr.presenting && !busy() && ui?.visible;
  const leftTip = menuInteractive && hands?.left && !notice?.covers(hands.left) ? hands.left : null;
  const rightTip =
    menuInteractive && !handMenu.held && hands?.right && !notice?.covers(hands.right)
      ? hands.right
      : null;
  const touchTargets = (leftTip || rightTip) && ui ? ui.targets() : [];
  if (touchTargets.length && ui) {
    ui.root.updateWorldMatrix(true, true);
    menuFront.set(0, 0, 1).transformDirection(ui.root.matrixWorld);
  }
  const leftTouch = menuTouch.left.sample(leftTip, menuFront, touchTargets, menuControlAt);
  const rightTouch = menuTouch.right.sample(rightTip, menuFront, touchTargets, menuControlAt);
  const press = rightTouch.pressed ?? leftTouch.pressed;
  if (press) {
    const side = rightTouch.pressed ? 'right' : 'left';
    const ray = xr.rays()[side];
    if (ray) consumedPinches.add(ray);
    const tip = side === 'left' ? leftTip : rightTip;
    if (tip && ui?.startMinimapSlider(press, sliderContact(tip))) sliderFinger = side;
    else {
      rewardHand = xr.grips()[side];
      actions.emit({ type: 'select', controlId: press });
      rewardHand = null;
    }
  } else {
    touchHover = rightTouch.hovered ?? leftTouch.hovered;
    if (menuInteractive && ui?.menuView === 'logbook') {
      ui.sampleLogbookHand('left', leftTip);
      ui.sampleLogbookHand('right', rightTip);
    }
  }
  ui?.update(deltaSeconds);
  if (sliderFinger) {
    const tip = sliderFinger === 'left' ? leftTip : rightTip;
    if (!tip || !menuTouch[sliderFinger].held || !ui?.dragMinimapSlider(sliderContact(tip))) {
      ui?.finishMinimapSlider(!!tip);
      sliderFinger = null;
    }
  }
  if (xrMinimapDrag && !ui?.dragMinimapSlider(minimapControllerRay(xrMinimapDrag)))
    endXrMinimapDrag(false);
  const laserHits = { left: null as number | null, right: null as number | null };
  if (xr.presenting && combat?.session && !ui?.visible) {
    const rays = xr.rays();
    for (const side of ['left', 'right'] as const) {
      const source = rays[side];
      if (!source) continue;
      source.updateWorldMatrix(true, false);
      combatLaserRay.origin.setFromMatrixPosition(source.matrixWorld);
      combatLaserRay.direction.set(0, 0, -1).transformDirection(source.matrixWorld);
      laserHits[side] = combat.session.rayDistance(combatLaserRay);
    }
    const status = combat.session.statusHover?.distance;
    if (status !== undefined)
      laserHits[MAIN_HAND] = Math.min(laserHits[MAIN_HAND] ?? Infinity, status);
  }
  if (ui?.visible && xr.presenting) {
    const controllers = xr.controllerRays();
    let surfacesReady = false;
    for (const side of ['left', 'right'] as const) {
      const source = controllers[side];
      if (!source) continue;
      if (!surfacesReady) {
        uiLaserSurfaces.setRoot(ui.root);
        surfacesReady = true;
      }
      laserHits[side] = uiLaserSurfaces.distanceFrom(source);
    }
    if (!menuStick.active) {
      const hit = controllers.right && uiPointer.castFrom(controllers.right, ui.targets());
      ui.hover(touchHover ?? (hit ? ui.controlAt(hit.object) : null));
    }
  }
  if (pullMark) {
    if (
      !xr.presenting ||
      !canOpenLoot() ||
      !floor?.pressure ||
      !pullMark.controller.visible ||
      !pullMark.hand.visible
    )
      pullMark = null;
    else {
      pullMark.hand.getWorldPosition(pullPoint);
      const before = pullMark.start;
      const now = floor.pressure.pump.worldToLocal(pullPoint);
      if (now.z - before.z >= 0.085) {
        const hand = pullMark.side;
        pullMark = null;
        operateMachine({ action: 'open', distance: 0 }, hand);
      }
    }
  }
  if (fieldTraceInput) {
    const { source, station } = fieldTraceInput;
    if (!traceAvailable(fieldTraceInput)) endFieldTrace(false);
    else if ('controller' in source && !source.controller.visible) endFieldTrace(false);
    else if ('controller' in source) {
      const { origin, direction } = controllerRay(source.controller);
      station.sample(origin, direction);
    }
  }
  if (floor && xr.presenting && canOpenLoot()) {
    // The beam ends on a coffer it can open.
    for (const side of ['left', 'right'] as const) {
      const source = xr.rays()[side];
      if (!source) continue;
      const { origin, direction } = controllerRay(source);
      const distance = pickupDistance(origin, direction);
      if (distance !== null)
        laserHits[side] =
          laserHits[side] === null ? distance : Math.min(laserHits[side] as number, distance);
    }
  }
  if (xr.presenting && perf.fpsCounter) {
    const rays = xr.rays();
    for (const side of ['left', 'right'] as const) {
      const ray = rays[side];
      const distance = ray && perf.gaugeHitDistance(ray);
      if (distance !== null) laserHits[side] = Math.min(laserHits[side] ?? Infinity, distance);
    }
  }
  if (audio) {
    const torch =
      floor && flow.phase === 'explore' ? floor.stoneTorches.get(floor.world.current) : undefined;
    if (torchSound !== torch) {
      audio.stopLoop('dungeon-torch-crackle');
      torchSound = torch;
      torchLoopPlaying = false;
    }
    if (torch && !torchLoopPlaying) {
      torchLoopPlaying = audio.startLoop(
        'dungeon-torch-crackle',
        torch.getWorldPosition(torchSoundPosition),
      );
    }
  }
  if (audio) {
    const leak =
      floor &&
      flow.phase === 'explore' &&
      !ui?.menuOpen &&
      floor.valvehouse?.leaking &&
      floor.world.current === floor.world.plan.valvehouse?.source.room
        ? floor.valvehouse.joint
        : undefined;
    if (leak !== leakingJoint) {
      audio.stopLoop('valvehouse-leak');
      leakingJoint = leak;
      leakLoopPlaying = false;
    }
    if (leak && !leakLoopPlaying)
      leakLoopPlaying = audio.startLoop(
        'valvehouse-leak',
        leak.getWorldPosition(leakSoundPosition),
      );
  }
  if (floor && audio) {
    audio.preloadLiftMusic(flow.phase === 'explore' && floor.lift?.room === floor.world.current);
    const pipeReceiver =
      flow.phase === 'explore' &&
      flow.speakingPipes === 'primed' &&
      floor.world.current === floor.world.plan.speakingPipes?.receiverRoom
        ? (floor.speakingPipes ?? undefined)
        : undefined;
    if (!pipeReceiver) soundedPipeReceiver = undefined;
    else if (pipeReceiver !== soundedPipeReceiver && audio.contextState === 'running') {
      soundedPipeReceiver = pipeReceiver;
      playPipeReply(pipeReceiver);
    }
    if (!liftMusicActive) {
      const fighting = floor.encounter.phase !== 'idle';
      audio.setState(
        audioStateForFlow(flow.phase, floor.encounter.phase, {
          tier: fighting ? fightTier(floor, floor.encounter.activeRoom) : null,
          room: floor.world.plan.rooms[floor.world.current]?.role ?? null,
        }),
      );
    }
    audio.update(deltaSeconds);
  }
  const preview = xr.presenting ? locomotion.teleportPreview : null;
  const mark = preview?.landing;
  teleportView.update(
    preview,
    !!mark && floor?.world.teleportSurfaceHeight(mark[0], mark[2]) != null,
  );
  if (conservatoryLights && conservatoryLights.floor === floor) conservatoryLights.update();
  const renderStage = questPerfStageStart('render.submit.cpu');
  const renderStart = transitionTrace ? performance.now() : 0;
  renderer.render(scene, camera);
  transitionTrace?.worldRender(performance.now() - renderStart);
  questPerfStageEnd(renderStage);
  sceneStats.calls = renderer.info.render.calls;
  sceneStats.triangles = renderer.info.render.triangles;
  questPerfWorldRender(sceneStats.calls, sceneStats.triangles);
  const overlayStage = questPerfStageStart('render.overlays.cpu');
  if (ui?.visible) {
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      renderer.clearDepth();
      xr.renderBoards(uiScene);
    } finally {
      renderer.autoClear = autoClear;
    }
  }
  if (!settings?.minimapEnabled) {
    minimap?.dispose();
    minimap = null;
  } else if (
    flow.phase === 'explore' &&
    floor?.encounter.phase === 'idle' &&
    stairTransit.phase === 'idle' &&
    (!ui?.visible || ui.menuView === 'minimap')
  ) {
    minimap ??= new Minimap();
    const placement = ui?.minimapPlacementPreview;
    const options = placement ? { ...settings, ...placement } : settings;
    if (minimap.update(mapViewer(), deltaSeconds, options, readMinimap)) {
      renderer.autoClear = false;
      renderer.render(minimap.scene, camera);
      renderer.autoClear = true;
    }
  } else minimap?.hide();
  // Comfort vignette, then the red hit flash on top of it, so the two stack.
  comfortVignette.update(
    xr.presenting
      ? Math.max(
          locomotion.vignetteStrength,
          locomotion.settings.vignette ? (floor?.turnVignette ?? 0) : 0,
        )
      : 0,
  );
  if (comfortVignette.active) {
    renderer.autoClear = false;
    renderer.render(comfortVignette.scene, camera);
    renderer.autoClear = true;
  }
  hitFx.update(deltaSeconds);
  if (hitFx.active) {
    renderer.autoClear = false;
    renderer.render(hitFx.scene, camera);
    renderer.autoClear = true;
  }
  if (xr.presenting) {
    renderer.autoClear = false;
    if (updateNotice.panel?.visible) {
      renderer.clearDepth();
      xr.renderBoards(noticeScene);
    }
    renderer.render(xr.updateLasers(laserHits, !!ui?.visible), camera);
    renderer.autoClear = true;
  }
  stairFade.render(renderer, camera, stairTransit.opacity);
  questPerfStageEnd(overlayStage);
  if (floor && showDebugHud && !xr.presenting) {
    const room = floor.world.plan.rooms[floor.world.current];
    const fight = floor.encounter.phase === 'idle' ? '' : ` · encounter ${floor.encounter.phase}`;
    const session = combat?.session;
    const combatLines = session
      ? `\n${session.hudText()}\n${session.log.slice(-4).join('\n')}\nClick a card to pick it up, click again to use it (at an enemy) · right click puts it back · draw on the plate · T throw dice · E end turn · F twice flee · Esc menu`
      : '';
    syncTraceButton(renderer.xr.isPresenting);
    hud.textContent = `seed ${floor.seed} · room ${floor.world.current} ${room?.templateId} (${room?.role}) · calls ${renderer.info.render.calls}${fight}${audio ? `\n${audio.statusLine}` : ''}${combatLines}`;
  }
  if (floor) {
    const text = combat?.banner ?? '';
    banner.textContent = text;
    // A flow board (reward, death, victory) replaces the fight banner, never sits under it.
    banner.style.display = text && !xr.presenting && !ui?.visible ? '' : 'none';
  }
  if (covered && (!floor || floor === readyFloor)) {
    revealGame();
    covered = false;
    enterButton.disabled = !vrSupported;
  }
}

renderer.setAnimationLoop((time, frame) => {
  const trace = transitionTrace;
  const traceStart = trace ? performance.now() : 0;
  perf.frame(null, time);
  const frameStage = questPerfStageStart('frame.cpu');
  try {
    updateFrame(time, frame);
  } finally {
    questPerfStageEnd(frameStage);
    if (trace && trace === transitionTrace) {
      trace.frame(time, traceStart, {
        floor: floor?.floorNumber ?? null,
        room: floor?.world.current ?? null,
        phase: stairTransit.phase,
        gamePhase: flow.phase,
        encounterPhase: floor?.encounter.phase,
        covered,
        black: stairTransit.opacity === 1,
        xr: renderer.xr.isPresenting,
      });
    }
  }
});
