import type { Rect } from '../content/rooms.ts';
import {
  type FloorPlan,
  guardedConnection,
  type PuzzleGate,
  SALON_NAMES,
  type WorldRoom,
} from '../floor/generate.ts';
import type { StairEntry } from '../floor/stairs.ts';
import type { LogbookDiscovery } from './logbook-discoveries.ts';
import type { EnemyMapMarker } from './map-enemies.ts';
import { MAP_MARKER_ICONS, type MapMarker, type MapMarkerIcon } from './map-markers.ts';
import type { MapPuzzleProgress } from './map-puzzle-progress.ts';

export type MapPoint = readonly [x: number, y: number];
type MapRoom = { readonly id: number; readonly bounds: Rect };
export type MapTransport = {
  readonly kind: 'stairs' | 'lift';
  readonly room: number;
  readonly position: MapPoint;
};
type MapDoorState = 'locked' | 'unlocked' | 'doorway';
type MapDoor = {
  readonly center: MapPoint;
  readonly alongX: boolean;
  readonly width: number;
  readonly state: MapDoorState;
};
export type MapDoorProgress = {
  readonly clearedEncounters: readonly string[];
  readonly isPuzzleGateUnlocked: (gate: PuzzleGate) => boolean;
};
export const MAP_DOOR_COLORS: Readonly<Record<MapDoorState, string>> = {
  locked: '#d94343',
  unlocked: '#278751',
  doorway: '#777c82',
};

export interface LogbookMap {
  readonly floor: 1 | 2 | 3;
  readonly rooms: readonly MapRoom[];
  readonly totalRooms: number;
  readonly transport?: readonly MapTransport[];
  readonly doors: readonly MapDoor[];
  readonly discoveries?: readonly LogbookDiscovery[];
  readonly puzzleProgress?: MapPuzzleProgress;
  readonly personalMarkers?: readonly MapMarker[];
  readonly enemyMarkers?: readonly EnemyMapMarker[];
  /** The explored staircase enclosure, including its far landing. */
  readonly stair?: { readonly room: number; readonly bounds: Rect; readonly position: MapPoint };
  readonly player?: { readonly room: number; readonly label: string; readonly position: MapPoint };
}

const FLOOR_NAMES = ['Lower Works', 'Upper Works', 'Alchemical Conservatory'] as const;
const INK = '#483320';
const VISITED = '#c0b89b';
const ACTIVE = '#a1ae8e';
const PLAYER = '#85372b';

export interface MapView {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

export const FIT_MAP_VIEW: MapView = { zoom: 1, x: 0, y: 0 };
export const MAP_VIEWPORT = { x: 64, y: 154, width: 576, height: 720 } as const;
const CENTER_X = MAP_VIEWPORT.x + MAP_VIEWPORT.width / 2;
const CENTER_Y = MAP_VIEWPORT.y + MAP_VIEWPORT.height / 2;

export type MapMarkerTool = MapMarkerIcon | 'erase';
export interface MapMarkerView {
  readonly markers: readonly MapMarker[];
  readonly tool: MapMarkerTool | null;
}

const MARKER_TOOLS = [...MAP_MARKER_ICONS, 'erase'] as const;
const MARKER_NAMES: Record<MapMarkerTool, string> = {
  star: 'Star',
  flag: 'Flag',
  question: 'Question',
  danger: 'Danger',
  check: 'Check',
  erase: 'Erase',
};
const TOOLBAR = { x: 76, y: 373, slot: 91, width: 82, height: 66 };

export function mapMarkerToolAt([x, y]: MapPoint): MapMarkerTool | undefined {
  if (y < TOOLBAR.y || y > TOOLBAR.y + TOOLBAR.height) return undefined;
  return MARKER_TOOLS.find((_, index) => {
    const left = TOOLBAR.x + index * TOOLBAR.slot;
    return x >= left && x <= left + TOOLBAR.width;
  });
}

function chartLayout(map: LogbookMap) {
  if (!map.rooms.length) return undefined;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const { bounds } of map.rooms) {
    minX = Math.min(minX, bounds.min[0]);
    maxX = Math.max(maxX, bounds.max[0]);
    minZ = Math.min(minZ, bounds.min[1]);
    maxZ = Math.max(maxZ, bounds.max[1]);
  }
  if (map.stair) {
    minX = Math.min(minX, map.stair.bounds.min[0]);
    maxX = Math.max(maxX, map.stair.bounds.max[0]);
    minZ = Math.min(minZ, map.stair.bounds.min[1]);
    maxZ = Math.max(maxZ, map.stair.bounds.max[1]);
  }
  return {
    x: (minX + maxX) / 2,
    z: (minZ + maxZ) / 2,
    width: maxX - minX,
    height: maxZ - minZ,
    fit: Math.min(
      45,
      (MAP_VIEWPORT.width - 28) / (maxX - minX),
      (MAP_VIEWPORT.height - 50) / (maxZ - minZ),
    ),
  };
}

export function mapViewportContains([x, y]: MapPoint): boolean {
  const bounds = MAP_VIEWPORT;
  return (
    x >= bounds.x && x <= bounds.x + bounds.width && y >= bounds.y && y <= bounds.y + bounds.height
  );
}

function projectMap(map: LogbookMap, view: MapView) {
  const layout = chartLayout(map);
  if (!layout) return undefined;
  const scale = layout.fit * view.zoom;
  return {
    scale,
    x: (worldX: number) => CENTER_X + view.x + (worldX - layout.x) * scale,
    y: (worldZ: number) => CENTER_Y + view.y + (worldZ - layout.z) * scale,
    world: ([x, y]: MapPoint): MapPoint => [
      layout.x + (x - CENTER_X - view.x) / scale,
      layout.z + (y - CENTER_Y - view.y) / scale,
    ],
  };
}

export function mapMarkerPosition(
  map: LogbookMap,
  view: MapView,
  point: MapPoint,
): MapPoint | null {
  if (!mapViewportContains(point)) return null;
  const world = projectMap(map, view)?.world(point);
  if (!world) return null;
  const [x, z] = world;
  const contains = ({ min, max }: Rect) => x >= min[0] && x <= max[0] && z >= min[1] && z <= max[1];
  return map.rooms.some((room) => contains(room.bounds)) ||
    (map.stair && contains(map.stair.bounds))
    ? world
    : null;
}

export function mapMarkerIndex(
  map: LogbookMap,
  view: MapView,
  markers: readonly MapMarker[],
  point: MapPoint,
): number {
  const projection = projectMap(map, view);
  if (!projection || !mapViewportContains(point)) return -1;
  let found = -1;
  let reach = 21;
  markers.forEach(({ position: [x, z] }, index) => {
    const distance = Math.hypot(projection.x(x) - point[0], projection.y(z) - point[1]);
    if (distance <= reach) {
      found = index;
      reach = distance;
    }
  });
  return found;
}

export function moveMapView(
  map: LogbookMap,
  view: MapView,
  dx: number,
  dy: number,
  multiplier: number,
  anchor: MapPoint = [CENTER_X, CENTER_Y],
): MapView {
  const layout = chartLayout(map);
  if (!layout) return FIT_MAP_VIEW;
  const zoom = Math.max(1, Math.min(6, view.zoom * multiplier));
  if (zoom === 1) return FIT_MAP_VIEW;
  const ratio = zoom / view.zoom;
  const scale = layout.fit * zoom;
  const limitX = Math.max(0, (layout.width * scale + 28 - MAP_VIEWPORT.width) / 2);
  const limitY = Math.max(0, (layout.height * scale + 50 - MAP_VIEWPORT.height) / 2);
  const x = view.x * ratio + dx + (anchor[0] - CENTER_X) * (1 - ratio);
  const y = view.y * ratio + dy + (anchor[1] - CENTER_Y) * (1 - ratio);
  return {
    zoom,
    x: Math.max(-limitX, Math.min(limitX, x)),
    y: Math.max(-limitY, Math.min(limitY, y)),
  };
}

export function chartFloor(
  floor: LogbookMap['floor'],
  plan: FloorPlan,
  worldRooms: readonly WorldRoom[],
  explored: readonly number[],
  player?: { readonly room: number; readonly position: MapPoint },
  transport: readonly MapTransport[] = [],
  stair?: StairEntry | null,
  doorProgress?: MapDoorProgress,
): LogbookMap {
  const reached = new Set(explored);
  if (player) reached.add(player.room);
  const rooms = plan.rooms.flatMap(({ index }) => {
    const room = worldRooms[index];
    return room && reached.has(index) ? [{ id: index, bounds: room.footprint }] : [];
  });
  const guarded = guardedConnection(plan);
  const doors = plan.connections.flatMap((connection): MapDoor[] => {
    const [a, b] = connection;
    if (!reached.has(a.room) && !reached.has(b.room)) return [];
    if (connection.puzzleGate === 'panel' && !(reached.has(a.room) && reached.has(b.room)))
      return [];
    const door = worldRooms[a.room]?.doors.find(({ id }) => id === a.door);
    const unlocked = connection.puzzleGate
      ? (doorProgress?.isPuzzleGateUnlocked(connection.puzzleGate) ?? false)
      : connection === guarded
        ? (doorProgress?.clearedEncounters.includes(String(a.room)) ?? false)
        : undefined;
    return door
      ? [
          {
            center: door.world,
            alongX: door.facing === 'N' || door.facing === 'S',
            width: door.width,
            state: unlocked === undefined ? 'doorway' : unlocked ? 'unlocked' : 'locked',
          },
        ]
      : [];
  });
  const here = player && worldRooms[player.room];
  const salon = player && plan.rooms[player.room]?.salon;
  const exploredStair = stair && reached.has(stair.room) ? stair : undefined;
  return {
    floor,
    rooms,
    totalRooms: plan.rooms.length,
    doors,
    transport: transport.filter(({ room }) => reached.has(room)),
    ...(exploredStair && {
      stair: {
        room: exploredStair.room,
        bounds: exploredStair.alcove,
        position: exploredStair.world,
      },
    }),
    ...(here && {
      player: {
        ...player,
        label: salon ? SALON_NAMES[salon.theme] : here.template.id.replaceAll('-', ' '),
      },
    }),
  };
}

function locationArrow(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number,
): void {
  context.save();
  context.translate(x, y);
  context.rotate(heading);
  context.beginPath();
  context.moveTo(0, -19);
  context.lineTo(13, 14);
  context.lineTo(0, 8);
  context.lineTo(-13, 14);
  context.closePath();
  context.fillStyle = PLAYER;
  context.fill();
  context.strokeStyle = '#fff0c9';
  context.lineWidth = 3;
  context.stroke();
  context.restore();
}

export function transportIcon(
  context: CanvasRenderingContext2D,
  kind: MapTransport['kind'],
  x: number,
  y: number,
): void {
  context.fillStyle = kind === 'stairs' ? '#634b3b' : '#344f4e';
  context.strokeStyle = '#fff0c9';
  context.lineWidth = 3;
  context.fillRect(x - 14, y - 14, 28, 28);
  context.strokeRect(x - 14, y - 14, 28, 28);
  context.beginPath();
  if (kind === 'stairs') {
    context.moveTo(x - 8, y + 5);
    context.lineTo(x - 3, y + 5);
    context.lineTo(x - 3, y);
    context.lineTo(x + 2, y);
    context.lineTo(x + 2, y - 5);
    context.lineTo(x + 8, y - 5);
  } else {
    context.moveTo(x - 6, y - 4);
    context.lineTo(x, y - 9);
    context.lineTo(x + 6, y - 4);
    context.moveTo(x - 6, y + 4);
    context.lineTo(x, y + 9);
    context.lineTo(x + 6, y + 4);
  }
  context.stroke();
}

export function discoveryIcon(
  context: CanvasRenderingContext2D,
  kind: LogbookDiscovery['kind'],
  x: number,
  y: number,
): void {
  if (kind === 'hearth') {
    context.save();
    context.translate(x, y);
    context.fillStyle = '#b65e32';
    context.strokeStyle = '#fff0c9';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(0, -13);
    context.bezierCurveTo(12, -3, 8, 9, 0, 12);
    context.bezierCurveTo(-8, 9, -12, -3, 0, -13);
    context.fill();
    context.stroke();
    context.restore();
    return;
  }
  if (kind === 'puzzle') {
    context.save();
    context.translate(x, y);
    context.fillStyle = '#8e6b3a';
    context.strokeStyle = '#fff0c9';
    context.lineWidth = 3;
    context.rotate(Math.PI / 4);
    context.fillRect(-10, -10, 20, 20);
    context.strokeRect(-10, -10, 20, 20);
    context.restore();
    return;
  }
  const chest = kind === 'chest' || kind === 'cache';
  const width = chest ? 25 : 18;
  context.fillStyle = chest ? '#774c27' : '#4d5548';
  context.strokeStyle = '#fff0c9';
  context.lineWidth = 4;
  context.fillRect(x - width / 2, y - 10, width, 20);
  context.strokeRect(x - width / 2, y - 10, width, 20);
  context.fillStyle = '#fff0c9';
  if (chest) context.fillRect(x - 3, y - 1, 6, 6);
  else for (const line of [-4, 2]) context.fillRect(x - 5, y + line, 10, 2);
}

const MARKER_COLOR: Record<MapMarkerTool, string> = {
  star: '#79521d',
  flag: '#344d5f',
  question: '#635073',
  danger: '#873629',
  check: '#345640',
  erase: '#574234',
};

export function paintMapMarker(
  ctx: CanvasRenderingContext2D,
  icon: MapMarkerTool,
  x: number,
  y: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = MARKER_COLOR[icon];
  ctx.strokeStyle = '#fff0ca';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fff0ca';
  ctx.lineWidth = 2.7;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  switch (icon) {
    case 'star':
      for (let i = 0; i < 10; i++) {
        const angle = (i * Math.PI) / 5 - Math.PI / 2;
        const radius = i % 2 === 0 ? 10 : 4.5;
        ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      ctx.closePath();
      ctx.fill();
      break;
    case 'flag':
      ctx.moveTo(-5, 9);
      ctx.lineTo(-5, -9);
      ctx.lineTo(7, -5);
      ctx.lineTo(-5, -1);
      ctx.stroke();
      break;
    case 'question':
      ctx.font = 'bold 24px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('?', 0, 8);
      break;
    case 'danger':
      ctx.moveTo(0, -9);
      ctx.lineTo(9, 7);
      ctx.lineTo(-9, 7);
      ctx.closePath();
      ctx.stroke();
      ctx.fillRect(-1, -4, 2, 5);
      ctx.fillRect(-1, 3, 2, 2);
      break;
    case 'check':
      ctx.moveTo(-7, 0);
      ctx.lineTo(-2, 5);
      ctx.lineTo(8, -6);
      ctx.stroke();
      break;
    case 'erase':
      ctx.moveTo(-6, -6);
      ctx.lineTo(6, 6);
      ctx.moveTo(6, -6);
      ctx.lineTo(-6, 6);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

export function paintEnemyMarker(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#c32924';
  ctx.strokeStyle = '#fff0ca';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.lineTo(12, 0);
  ctx.lineTo(0, 12);
  ctx.lineTo(-12, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function paintMarkerTools(ctx: CanvasRenderingContext2D, tool: MapMarkerTool | null): void {
  ctx.fillStyle = INK;
  ctx.font = 'bold 29px Georgia, serif';
  ctx.fillText('Personal markers', TOOLBAR.x, 357);
  for (const [index, icon] of MARKER_TOOLS.entries()) {
    const x = TOOLBAR.x + index * TOOLBAR.slot;
    ctx.fillStyle = icon === tool ? '#d5b77e' : '#e9d7b0';
    ctx.strokeStyle = icon === tool ? INK : '#9b7e55';
    ctx.lineWidth = icon === tool ? 4 : 1.5;
    ctx.fillRect(x, TOOLBAR.y, TOOLBAR.width, TOOLBAR.height);
    ctx.strokeRect(x, TOOLBAR.y, TOOLBAR.width, TOOLBAR.height);
    const center = x + TOOLBAR.width / 2;
    paintMapMarker(ctx, icon, center, TOOLBAR.y + 22);
    ctx.fillStyle = INK;
    ctx.font = '21px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(MARKER_NAMES[icon], center, TOOLBAR.y + 58, TOOLBAR.width - 6);
  }
  ctx.textAlign = 'left';
  ctx.font = '25px Georgia, serif';
  ctx.fillText(
    tool === 'erase'
      ? 'Select a marker to erase it.'
      : tool === null
        ? 'Choose an icon, then select a spot on the map.'
        : 'Select a spot in an explored room.',
    TOOLBAR.x,
    471,
    550,
  );
}

export function paintMapPage(
  context: CanvasRenderingContext2D,
  map: LogbookMap,
  right: boolean,
  view: MapView = FIT_MAP_VIEW,
  showFinds = false,
  heading = 0,
  markerView?: MapMarkerView,
): void {
  context.fillStyle = INK;
  context.textAlign = 'left';
  if (!right) {
    context.font = 'bold 50px Georgia, serif';
    context.fillText('Exploration map', 77, 145, 550);
    context.fillRect(77, 176, 550, 2);
    context.font = '36px Georgia, serif';
    context.fillText(`Floor ${map.floor}`, 77, 253);
    context.font = 'bold 42px Georgia, serif';
    context.fillText(FLOOR_NAMES[map.floor - 1], 77, 314, 550);
    if (markerView) paintMarkerTools(context, markerView.tool);
    context.font = '26px Georgia, serif';
    for (const [state, label, x] of [
      ['locked', 'Locked', 79],
      ['unlocked', 'Unlocked', 248],
      ['doorway', 'Doorway', 434],
    ] as const) {
      context.fillStyle = MAP_DOOR_COLORS[state];
      context.fillRect(x, 503, 27, 8);
      context.fillStyle = INK;
      context.fillText(label, x + 36, 517);
    }
    context.fillStyle = VISITED;
    context.fillRect(79, 543, 30, 25);
    context.strokeStyle = INK;
    context.lineWidth = 3;
    context.strokeRect(79, 543, 30, 25);
    context.fillStyle = INK;
    context.font = '34px Georgia, serif';
    context.fillText('Explored room', 131, 567);
    if (map.player) {
      locationArrow(context, 94, 611, 0);
      context.fillStyle = INK;
      context.fillText('You are here', 131, 622);
      context.font = 'italic 30px Georgia, serif';
      context.fillText(map.player.label, 131, 655, 480);
    }
    discoveryIcon(context, 'chest', 94, 683);
    discoveryIcon(context, 'note', 254, 683);
    context.fillStyle = INK;
    context.font = '28px Georgia, serif';
    context.fillText('Chest', 117, 693);
    context.fillText('Clue', 277, 693);
    discoveryIcon(context, 'hearth', 414, 683);
    context.fillText('Hearth', 437, 693);
    discoveryIcon(context, 'puzzle', 94, 733);
    context.fillText('Puzzle', 117, 743);
    paintEnemyMarker(context, 254, 733);
    context.fillText('Enemy', 277, 743);
    transportIcon(context, 'stairs', 94, 783);
    transportIcon(context, 'lift', 254, 783);
    context.fillStyle = INK;
    context.fillText('Stairs', 117, 793);
    context.fillText('Lift', 277, 793);
    context.fillText('Desktop · Drag and scroll', 79, 842);
    context.fillText('VR · Pinch-drag or right stick', 79, 881);
    return;
  }

  context.font = '32px Georgia, serif';
  const exploredPercent =
    map.totalRooms > 0 && map.rooms.length === map.totalRooms
      ? 100
      : Math.floor((map.rooms.length / Math.max(1, map.totalRooms)) * 100);
  context.fillText(`${exploredPercent}% of rooms explored`, 77, 105);
  const progress = map.puzzleProgress;
  if (progress) {
    context.font = '26px Georgia, serif';
    if (progress.total > 0) {
      const percent = Math.floor((100 * progress.completed) / progress.total);
      const count = `${progress.completed}/${progress.total}${progress.surveyed ? '' : ' recorded'}`;
      context.fillText(`Puzzles & secrets · ${percent}% (${count})`, 77, 139, 480);
    } else {
      const caption = progress.surveyed
        ? 'No puzzles or secrets'
        : 'Puzzles & secrets · Revisit to tally';
      context.fillText(caption, 77, 139, 480);
    }
  }
  context.font = 'bold 34px Georgia, serif';
  context.textAlign = 'center';
  context.fillText('N', 604, 101);
  context.beginPath();
  context.moveTo(604, 115);
  context.lineTo(593, 139);
  context.lineTo(615, 139);
  context.closePath();
  context.fill();

  const projection = projectMap(map, view);
  if (!projection) return;
  const { scale, x: projectX, y: projectZ } = projection;

  context.save();
  context.beginPath();
  context.rect(MAP_VIEWPORT.x, MAP_VIEWPORT.y, MAP_VIEWPORT.width, MAP_VIEWPORT.height);
  context.clip();
  for (const { id, bounds } of map.rooms) {
    const x = projectX(bounds.min[0]) + 2;
    const y = projectZ(bounds.min[1]) + 2;
    const w = (bounds.max[0] - bounds.min[0]) * scale - 4;
    const h = (bounds.max[1] - bounds.min[1]) * scale - 4;
    context.fillStyle = id === map.player?.room ? ACTIVE : VISITED;
    context.strokeStyle = INK;
    context.lineWidth = 3;
    context.fillRect(x, y, w, h);
    context.strokeRect(x, y, w, h);
  }
  if (map.stair) {
    const x = projectX(map.stair.bounds.min[0]) + 2;
    const y = projectZ(map.stair.bounds.min[1]) + 2;
    const w = (map.stair.bounds.max[0] - map.stair.bounds.min[0]) * scale - 4;
    const h = (map.stair.bounds.max[1] - map.stair.bounds.min[1]) * scale - 4;
    context.fillStyle = '#8f8068';
    context.globalAlpha = 0.42;
    context.fillRect(x, y, w, h);
    context.globalAlpha = 1;
    context.strokeStyle = INK;
    context.lineWidth = 3;
    context.strokeRect(x, y, w, h);
  }
  for (const door of map.doors) {
    context.fillStyle = MAP_DOOR_COLORS[door.state];
    const x = projectX(door.center[0]);
    const y = projectZ(door.center[1]);
    const width = Math.max(10, door.width * scale);
    if (door.alongX) context.fillRect(x - width / 2, y - 4, width, 8);
    else context.fillRect(x - 4, y - width / 2, 8, width);
  }
  if (showFinds) {
    for (const {
      kind,
      position: [x, z],
    } of map.discoveries ?? []) {
      discoveryIcon(context, kind, projectX(x), projectZ(z));
    }
  }
  for (const {
    position: [x, z],
  } of map.enemyMarkers ?? [])
    paintEnemyMarker(context, projectX(x), projectZ(z));
  for (const {
    kind,
    position: [x, z],
  } of map.transport ?? []) {
    transportIcon(context, kind, projectX(x), projectZ(z));
  }
  if (map.player) {
    const [x, z] = map.player.position;
    locationArrow(context, projectX(x), projectZ(z), heading);
  }
  for (const {
    icon,
    position: [x, z],
  } of markerView?.markers ?? [])
    paintMapMarker(context, icon, projectX(x), projectZ(z));
  context.restore();
}
