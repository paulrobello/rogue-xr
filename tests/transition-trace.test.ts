import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { traceTransitions } from '../src/perf/transition-trace.ts';

it('keeps transition boundaries and WebGL activity without recording every idle frame', () => {
  const gl = {
    linkProgram: vi.fn(),
    texSubImage2D: vi.fn(),
    getProgramParameter: vi.fn((_program: WebGLProgram, _pname: number) => true),
  };
  const trace = traceTransitions(gl);
  const where = { floor: 2, room: 0, phase: 'idle', covered: false, black: false, xr: true };
  trace.frame(10, performance.now(), where);
  trace.frame(20, performance.now(), where);
  trace.mark('lift');
  const program = {} as WebGLProgram;
  gl.linkProgram(program);
  gl.texSubImage2D(0, 0, 0, 0, 0, 0, 0, 0, null);
  expect(gl.getProgramParameter(program, 0)).toBe(true);
  trace.worldRender(8);
  trace.frame(30, performance.now(), { ...where, floor: 3 });
  trace.frame(139, performance.now(), { ...where, floor: 3, room: 1 });

  const { frames, marks } = trace.log();
  expect(frames).toHaveLength(3);
  expect(marks.map((mark) => mark.name)).toEqual(['lift']);
  expect(frames[1]).toMatchObject({
    floor: 3,
    intervalMs: 10,
    worldRenderCpuMs: 8,
    operations: {
      linkProgram: { calls: 1 },
      texSubImage2D: { calls: 1 },
      getProgramParameter: { calls: 1 },
    },
  });
  expect(frames[2]).toMatchObject({ room: 1, intervalMs: 109, operations: {} });
});

it('retains lift and doorway operations after later frame work fills the ambient buffer', () => {
  const gl = { texSubImage2D: vi.fn(), linkProgram: vi.fn() };
  const trace = traceTransitions(gl);
  const where = { floor: 3, room: 0, phase: 'loading', covered: true, black: true, xr: true };
  gl.linkProgram({});
  trace.frame(10, performance.now(), where);
  gl.texSubImage2D();
  trace.frame(20, performance.now(), where);
  const arrived = { ...where, phase: 'idle', covered: false, black: false };
  trace.frame(30, performance.now(), arrived);
  gl.linkProgram({});
  trace.frame(40, performance.now(), { ...arrived, room: 1 });
  for (let time = 90; time < 70_000; time += 50) {
    gl.texSubImage2D();
    trace.frame(time, performance.now(), { ...arrived, room: 1 });
  }
  const { frames } = trace.log();
  expect(frames.find((frame) => frame.black && frame.operations.linkProgram)).toBeDefined();
  expect(frames.find((frame) => frame.black && frame.operations.texSubImage2D)).toBeDefined();
  expect(frames.find((frame) => frame.room === 1 && frame.operations.linkProgram)).toBeDefined();
  expect(frames.length).toBeLessThan(650);
});

it('records lower-floor doorway frames and restores WebGL methods when stopped', () => {
  const drawArrays = vi.fn();
  const parent = { drawArrays };
  const gl = Object.create(parent) as typeof parent;
  const linkProgram = vi.fn();
  const original = { configurable: true, enumerable: true, writable: true, value: linkProgram };
  Object.defineProperty(gl, 'linkProgram', original);
  const trace = traceTransitions(gl);
  const where = { floor: 1, room: 3, phase: 'idle', covered: false, black: false, xr: true };
  trace.frame(10, performance.now(), where);
  trace.frame(20, performance.now(), { ...where, room: 10 });
  gl.drawArrays();
  trace.frame(30, performance.now(), { ...where, room: 10 });
  trace.stop();

  expect(gl.drawArrays).toBe(drawArrays);
  expect(Object.hasOwn(gl, 'drawArrays')).toBe(false);
  expect(Object.getOwnPropertyDescriptor(gl, 'linkProgram')).toEqual(original);
  trace.mark('after stop');
  trace.frame(40, performance.now(), where);
  const { frames, marks } = trace.log();
  expect(marks).toEqual([]);
  expect(frames).toHaveLength(3);
  expect(frames[2]).toMatchObject({ room: 10, operations: { drawArrays: { calls: 1 } } });
});

it('attributes links and compressed uploads to the drawable and restores the original draw method', () => {
  const gl = { linkProgram: vi.fn(), compressedTexSubImage2D: vi.fn() };
  const draw: THREE.WebGLRenderer['renderBufferDirect'] = () => {
    gl.linkProgram();
    gl.compressedTexSubImage2D();
    gl.compressedTexSubImage2D();
  };
  const renderer = { renderBufferDirect: draw };
  const trace = traceTransitions(gl, renderer);
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.name = 'card-fan';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial());
  mesh.name = 'card-fan-bodies';
  group.add(mesh);
  renderer.renderBufferDirect(new THREE.Camera(), scene, mesh.geometry, mesh.material, mesh, {
    start: 0,
    count: 3,
  });
  const where = { floor: 3, room: 2, phase: 'idle', covered: false, black: false, xr: true };
  trace.frame(0, performance.now(), where);
  trace.frame(16, performance.now(), where);
  trace.stop();
  expect(trace.log().frames[0].drawables).toMatchObject([
    {
      operation: 'linkProgram',
      object: mesh.name,
      parent: group.name,
      materialType: 'ShaderMaterial',
      calls: 1,
    },
    { operation: 'compressedTexSubImage2D', object: mesh.name, calls: 2 },
  ]);
  expect(renderer.renderBufferDirect).toBe(draw);
});
