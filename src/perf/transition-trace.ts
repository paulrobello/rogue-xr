import type { Material, Object3D, WebGLRenderer } from 'three';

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
  covered: boolean;
  black: boolean;
  xr: boolean;
};
type DrawableTiming = OperationTiming & {
  operation: GlOperation;
  object: string;
  parent: string;
  material: string;
  materialType: string;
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

/** Measures synchronous WebGL call duration. Veil marks delimit asynchronous program waits. */
export function traceTransitions(
  gl: Partial<Record<GlOperation, unknown>>,
  renderer?: Pick<WebGLRenderer, 'renderBufferDirect'>,
) {
  const originals = new Map<GlOperation, PropertyDescriptor | undefined>();
  let operations: Operations = {};
  let drawables: DrawableTiming[] = [];
  let object: Object3D | null = null;
  let material: Material | null = null;
  const originalDraw = renderer?.renderBufferDirect;
  if (renderer && originalDraw) {
    renderer.renderBufferDirect = function (...args) {
      const previousObject = object;
      const previousMaterial = material;
      object = args[4];
      material = args[3];
      try {
        originalDraw.apply(this, args);
      } finally {
        object = previousObject;
        material = previousMaterial;
      }
    };
  }

  function recordDrawable(operation: GlOperation, ms: number): void {
    if (!object || !material) return;
    const name = object.name || object.type;
    const parent = object.parent?.name ?? '';
    const materialName = material.name;
    const materialType = material.type;
    const existing = drawables.find(
      (draw) =>
        draw.operation === operation &&
        draw.object === name &&
        draw.parent === parent &&
        draw.material === materialName &&
        draw.materialType === materialType,
    );
    if (existing) {
      existing.calls++;
      existing.totalMs += ms;
      existing.maxMs = Math.max(existing.maxMs, ms);
    } else if (drawables.length < DRAWABLE_LIMIT) {
      drawables.push({
        operation,
        object: name,
        parent,
        material: materialName,
        materialType,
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
      const notable =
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
          frameCpuMs: end - begin,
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
    },
    log: () => ({
      marks,
      frames: [...transitions, ...ambient].sort((a, b) => a.wallMs - b.wallMs),
    }),
  };
}
