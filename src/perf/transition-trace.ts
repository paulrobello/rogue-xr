import type { BufferGeometry, Material, Object3D, WebGLRenderer } from 'three';

const GL_OPERATIONS = [
  'compileShader',
  'linkProgram',
  'getProgramParameter',
  'getShaderParameter',
  'getProgramInfoLog',
  'getShaderInfoLog',
  'getActiveAttrib',
  'getActiveUniform',
  'getAttribLocation',
  'getUniformLocation',
  'useProgram',
  'createBuffer',
  'createVertexArray',
  'bindVertexArray',
  'vertexAttribPointer',
  'vertexAttribIPointer',
  'vertexAttribDivisor',
  'drawArrays',
  'drawElements',
  'drawArraysInstanced',
  'drawElementsInstanced',
  'texImage2D',
  'texSubImage2D',
  'compressedTexImage2D',
  'compressedTexSubImage2D',
  'texStorage2D',
  'texImage3D',
  'texSubImage3D',
  'compressedTexImage3D',
  'compressedTexSubImage3D',
  'texStorage3D',
  'generateMipmap',
  'bufferData',
  'bufferSubData',
] as const;

type GlOperation = (typeof GL_OPERATIONS)[number];
type OperationTiming = { calls: number; totalMs: number; maxMs: number };
type Operations = Partial<Record<GlOperation, OperationTiming>>;
type FrameLocation = {
  floor: number | null;
  room: number | null;
  phase: string;
  gamePhase?: string;
  encounterPhase?: string;
  covered: boolean;
  black: boolean;
  xr: boolean;
};
type DrawableTiming = OperationTiming & {
  operation: GlOperation;
  object: string;
  parent: string;
  scenePath: string;
  material: string;
  materialType: string;
  target: string | null;
  geometryFlags: {
    indexed: boolean;
    attributes: readonly string[];
    morphTargets: boolean;
    morphNormals: boolean;
    instanced: boolean;
  };
  materialFlags: {
    maps: readonly string[];
    transparent: boolean;
    alphaTest: number;
    fog: boolean;
    toneMapped: boolean;
    vertexColors: boolean;
    flatShading: boolean;
    side: number;
    depthPacking: number | null;
  };
  objectFlags: {
    instanced: boolean;
    skinned: boolean;
    morphTargets: boolean;
  };
};
type DrawableIdentity = {
  operation: GlOperation;
  object: Object3D;
  material: Material;
  geometry: BufferGeometry | null;
  target: string | null;
  side: number;
  depthPacking: number | null;
};
type FrameTrace = FrameLocation & {
  wallMs: number;
  intervalMs: number | null;
  frameCpuMs: number;
  worldRenderCpuMs: number | null;
  operations: Operations;
  drawables?: readonly DrawableTiming[];
};
type TraceMark = { name: string; wallMs: number };

const TRANSITION_FRAME_LIMIT = 2400;
const AMBIENT_FRAME_LIMIT = 600;
const DOORWAY_WINDOW_MS = 350;
const MARK_LIMIT = 150;
const DRAWABLE_LIMIT = 24;

function scenePath(object: Object3D): string {
  const segments: string[] = [];
  let current: Object3D | null = object;
  while (current) {
    const siblingIndex = current.parent?.children.indexOf(current) ?? 0;
    const label = current.name || current.type;
    segments.unshift(`${label}[${siblingIndex}]`);
    current = current.parent;
  }
  return segments.join('/');
}

function geometryFlags(geometry: BufferGeometry): DrawableTiming['geometryFlags'] {
  return {
    indexed: geometry.index !== null,
    attributes: Object.keys(geometry.attributes).sort(),
    morphTargets: Object.keys(geometry.morphAttributes).length > 0,
    morphNormals: geometry.morphAttributes.normal !== undefined,
    instanced:
      'isInstancedBufferGeometry' in geometry && geometry.isInstancedBufferGeometry === true,
  };
}

const EMPTY_GEOMETRY_FLAGS: DrawableTiming['geometryFlags'] = {
  indexed: false,
  attributes: [],
  morphTargets: false,
  morphNormals: false,
  instanced: false,
};

function materialFlags(material: Material): DrawableTiming['materialFlags'] {
  const maps = [
    'map',
    'alphaMap',
    'aoMap',
    'bumpMap',
    'displacementMap',
    'emissiveMap',
    'envMap',
    'lightMap',
    'metalnessMap',
    'normalMap',
    'roughnessMap',
    'specularMap',
  ].filter((name) => (material as Material & Record<string, unknown>)[name] != null);
  const values = material as Material & {
    alphaTest?: number;
    fog?: boolean;
    vertexColors?: boolean;
    flatShading?: boolean;
    depthPacking?: number;
  };
  return {
    maps,
    transparent: material.transparent,
    alphaTest: values.alphaTest ?? 0,
    fog: values.fog ?? false,
    toneMapped: material.toneMapped,
    vertexColors: values.vertexColors ?? false,
    flatShading: values.flatShading ?? false,
    side: material.side,
    depthPacking: values.depthPacking ?? null,
  };
}

function objectFlags(object: Object3D): DrawableTiming['objectFlags'] {
  const candidate = object as Object3D & {
    isInstancedMesh?: boolean;
    isSkinnedMesh?: boolean;
    morphTargetInfluences?: readonly number[];
    morphTexture?: unknown;
  };
  return {
    instanced: candidate.isInstancedMesh === true,
    skinned: candidate.isSkinnedMesh === true,
    morphTargets: candidate.morphTargetInfluences !== undefined,
  };
}

/** Measures synchronous WebGL call duration. Veil marks delimit asynchronous program waits. */
export function traceTransitions(
  gl: Partial<Record<GlOperation, unknown>>,
  renderer?: Pick<WebGLRenderer, 'renderBufferDirect'> &
    Partial<Pick<WebGLRenderer, 'getRenderTarget'>>,
) {
  const originals = new Map<GlOperation, PropertyDescriptor | undefined>();
  let operations: Operations = {};
  let drawables: DrawableTiming[] = [];
  let object: Object3D | null = null;
  let material: Material | null = null;
  let geometry: BufferGeometry | null = null;
  let target: string | null = null;
  let drawableKeys: DrawableIdentity[] = [];
  const originalDraw = renderer?.renderBufferDirect;
  if (renderer && originalDraw) {
    renderer.renderBufferDirect = function (...args) {
      const previousObject = object;
      const previousMaterial = material;
      const previousGeometry = geometry;
      const previousTarget = target;
      object = args[4];
      material = args[3];
      geometry = args[2];
      const renderTarget = renderer?.getRenderTarget?.();
      target = renderTarget ? renderTarget.texture.name || renderTarget.constructor.name : null;
      try {
        originalDraw.apply(this, args);
      } finally {
        object = previousObject;
        material = previousMaterial;
        geometry = previousGeometry;
        target = previousTarget;
      }
    };
  }

  function recordDrawable(operation: GlOperation, ms: number): void {
    if (!object || !material) return;
    const name = object.name || object.type;
    const parent = object.parent?.name ?? '';
    const materialName = material.name;
    const materialType = material.type;
    const values = material as Material & { depthPacking?: number };
    const depthPacking = values.depthPacking ?? null;
    const keyIndex = drawableKeys.findIndex(
      (key) =>
        key.operation === operation &&
        key.object === object &&
        key.material === material &&
        key.geometry === geometry &&
        key.target === target &&
        key.side === material.side &&
        key.depthPacking === depthPacking,
    );
    if (keyIndex >= 0) {
      const existing = drawables[keyIndex];
      existing.calls++;
      existing.totalMs += ms;
      existing.maxMs = Math.max(existing.maxMs, ms);
    } else if (drawables.length < DRAWABLE_LIMIT) {
      drawableKeys.push({
        operation,
        object,
        material,
        geometry,
        target,
        side: material.side,
        depthPacking,
      });
      const path = scenePath(object);
      const geometryVariantFlags = geometry ? geometryFlags(geometry) : EMPTY_GEOMETRY_FLAGS;
      const materialVariantFlags = materialFlags(material);
      const objectVariantFlags = objectFlags(object);
      drawables.push({
        operation,
        object: name,
        parent,
        scenePath: path,
        material: materialName,
        materialType,
        target,
        geometryFlags: geometryVariantFlags,
        materialFlags: materialVariantFlags,
        objectFlags: objectVariantFlags,
        calls: 1,
        totalMs: ms,
        maxMs: ms,
      });
    }
  }
  const transitions: FrameTrace[] = [];
  const ambient: FrameTrace[] = [];
  const marks: TraceMark[] = [];
  let stopped = false;
  let lastTime: number | undefined;
  let lastLocation: FrameLocation | undefined;
  let lastDoorwayTime = -Infinity;
  let worldRenderCpuMs: number | null = null;

  for (const name of GL_OPERATIONS) {
    const call = gl[name];
    if (typeof call !== 'function') continue;
    originals.set(name, Object.getOwnPropertyDescriptor(gl, name));
    Object.defineProperty(gl, name, {
      configurable: true,
      value: (...args: unknown[]) => {
        const start = performance.now();
        try {
          return Reflect.apply(call, gl, args);
        } finally {
          const ms = performance.now() - start;
          operations[name] ??= { calls: 0, totalMs: 0, maxMs: 0 };
          const stats = operations[name];
          stats.calls++;
          stats.totalMs += ms;
          stats.maxMs = Math.max(stats.maxMs, ms);
          if (
            name === 'linkProgram' ||
            (name === 'getProgramParameter' && ms >= 2) ||
            name === 'compressedTexImage2D' ||
            name === 'compressedTexSubImage2D'
          )
            recordDrawable(name, ms);
        }
      },
    });
  }

  return {
    stop(): void {
      stopped = true;
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(gl, name, descriptor);
        else delete gl[name];
      }
      originals.clear();
      if (renderer && originalDraw) renderer.renderBufferDirect = originalDraw;
    },
    mark(name: string): void {
      if (stopped) return;
      if (marks.length === MARK_LIMIT) marks.shift();
      marks.push({ name, wallMs: performance.timeOrigin + performance.now() });
    },
    worldRender(ms: number): void {
      worldRenderCpuMs = ms;
    },
    frame(time: number, begin: number, location: FrameLocation): void {
      if (stopped) return;
      const end = performance.now();
      const intervalMs = lastTime === undefined ? null : time - lastTime;
      if (
        lastLocation &&
        location.floor !== null &&
        location.floor === lastLocation.floor &&
        location.room !== lastLocation.room
      )
        lastDoorwayTime = time;
      const changed =
        !lastLocation ||
        location.floor !== lastLocation.floor ||
        location.room !== lastLocation.room ||
        location.phase !== lastLocation.phase ||
        location.covered !== lastLocation.covered ||
        location.black !== lastLocation.black ||
        location.xr !== lastLocation.xr;
      const focused =
        changed || location.phase !== 'idle' || time - lastDoorwayTime <= DOORWAY_WINDOW_MS;
      const frameCpuMs = end - begin;
      const notable =
        frameCpuMs >= 33.3 ||
        (intervalMs ?? 0) >= 40 ||
        (worldRenderCpuMs ?? 0) >= 30 ||
        drawables.length > 0 ||
        !!operations.linkProgram ||
        !!operations.compileShader ||
        Object.values(operations).some((operation) => operation.maxMs >= 2);
      if (focused || notable) {
        const buffer = focused ? transitions : ambient;
        const limit = focused ? TRANSITION_FRAME_LIMIT : AMBIENT_FRAME_LIMIT;
        if (buffer.length === limit) buffer.shift();
        buffer.push({
          ...location,
          wallMs: performance.timeOrigin + begin,
          intervalMs,
          frameCpuMs,
          worldRenderCpuMs,
          operations,
          ...(drawables.length > 0 ? { drawables } : {}),
        });
      }
      lastLocation = location;
      lastTime = time;
      worldRenderCpuMs = null;
      operations = {};
      if (drawables.length > 0) drawables = [];
      drawableKeys = [];
    },
    log: () => ({
      marks,
      frames: [...transitions, ...ambient].sort((a, b) => a.wallMs - b.wallMs),
    }),
  };
}
