// Load the staged bytes with the game's pinned three.js and a browser image decoder.
// No game, dev server, external network, or pointer-lock request is involved.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const stage = new URL('../../assets-source/props/roadmap-kit/staging/', import.meta.url);
const report = JSON.parse(await readFile(new URL('report.json', stage), 'utf8'));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const glb = await readFile(new URL('roadmap-kit.glb', stage));
assert.equal(sha(glb), report.sha256['assets-source/props/roadmap-kit/staging/roadmap-kit.glb']);
const browser = await chromium.launch({
  channel: 'chromium',
  headless: true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1728, height: 1728 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text());
  });
  const base = 'https://roadmap.test';
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: '<style>body{margin:0}</style><script type="importmap">{"imports":{"three":"/build/three.module.js","three/addons/":"/examples/jsm/"}}</script>',
      });
    if (url.pathname === '/roadmap-kit.glb')
      return route.fulfill({ contentType: 'model/gltf-binary', body: glb });
    if (!url.pathname.endsWith('.js')) return route.fulfill({ status: 204 });
    const path = new URL(`../../node_modules/three${url.pathname}`, import.meta.url);
    return route.fulfill({ contentType: 'text/javascript', path: fileURLToPath(path) });
  });
  await page.goto(base);
  const result = await page.evaluate(async ({ recipes, controls, sockets, atlasPixels }) => {
    const THREE = await import('three');
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(1728, 1728);
    const gl = renderer.getContext();
    const gpu = gl.getParameter(
      gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL,
    );
    if (!gpu || /swiftshader|llvmpipe/i.test(gpu)) throw Error('Expected hardware WebGL');
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    document.body.append(renderer.domElement);
    const { scene } = await new GLTFLoader().loadAsync('/roadmap-kit.glb');
    if (scene.children.length !== 9) throw Error('Wrong recipe count');
    const check = (name) => {
      const obj = scene.getObjectByName(name);
      if (!obj) throw Error(name);
      return obj;
    };
    for (const [name, entry] of Object.entries({ ...controls, ...sockets })) {
      const o = check(name);
      if (
        o.parent.name !== entry.parent ||
        o.position.distanceTo(new THREE.Vector3(...entry.offsetMm).multiplyScalar(0.001)) > 1e-6
      )
        throw Error(name);
    }
    const materialSet = new Set();
    scene.traverse((o) => {
      if (!o.isMesh) return;
      materialSet.add(o.material);
      for (const key of ['map', 'roughnessMap', 'metalnessMap', 'normalMap', 'aoMap']) {
        const image = o.material[key]?.image;
        if (image?.width !== atlasPixels[0] || image?.height !== atlasPixels[1])
          throw Error(`${o.name} ${key}`);
      }
      for (const attr of ['position', 'normal', 'uv', 'tangent']) {
        if (!o.geometry.getAttribute(attr).array.every(Number.isFinite))
          throw Error(`${o.name} ${attr}`);
      }
    });
    if (materialSet.size !== 1) throw Error('Expected one shared atlas material');
    for (const [i, [id, entry]] of Object.entries(recipes).entries()) {
      const o = check(entry.root);
      const bounds = new THREE.Box3().setFromObject(o, true);
      for (const [j, p] of [bounds.min, bounds.max].entries()) {
        if (p.distanceTo(new THREE.Vector3(...entry.boundsMetres[j])) > 2e-6)
          throw Error(`${o.name} bounds`);
      }
      o.rotation.order = 'YXZ';
      o.rotation.set([9, 13, 18, 19].includes(Number(id)) ? 0.33 : 0.08, -0.18, 0);
      const offset = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      o.position.set(((i % 3) - 1) * 0.74, (1 - Math.floor(i / 3)) * 0.74, 0).sub(offset);
    }
    const camera = new THREE.OrthographicCamera(-1.11, 1.11, 1.11, -1.11, 0.1, 10);
    camera.position.z = 4;
    renderer.setClearColor(0x292e35);
    scene.add(new THREE.HemisphereLight(0xfff4e2, 0xb8c5e8, 1.65));
    for (const [x, y, z, color, intensity] of [
      [-2.5, 3.1, 3.5, 0xffdeb2, 2.75],
      [3, 1, 2, 0xb4d7ff, 1.9],
      [1, 2, -1.5, 0xffcb84, 2.75],
    ]) {
      const light = new THREE.DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      scene.add(light);
    }
    renderer.render(scene, camera);
    const pixels = new Uint8Array(576 * 576 * 4);
    const coverage = [];
    for (let cell = 0; cell < 9; cell++) {
      gl.readPixels(
        (cell % 3) * 576,
        (2 - Math.floor(cell / 3)) * 576,
        576,
        576,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixels,
      );
      let lit = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 87) lit++;
      if (lit < 5000) throw Error(`Blank recipe cell ${cell}`);
      coverage.push(lit);
    }
    return {
      gpu,
      threeRevision: THREE.REVISION,
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.calls,
      coverage,
    };
  }, report);
  assert.deepEqual(errors, []);
  assert.equal(result.triangles, report.triangles);
  assert.equal(
    result.calls,
    Object.values(report.recipes).reduce((n, r) => n + r.primitives, 0),
  );
  const screenshot = await page.screenshot({ type: 'jpeg', quality: 94 });
  await writeFile(new URL('review-three.jpg', stage), screenshot);
  console.log(result);
  await writeFile(
    new URL('three-review.json', stage),
    `${JSON.stringify(
      {
        ...result,
        glbSha256: sha(glb),
        imageSha256: sha(screenshot),
        scriptSha256: sha(await readFile(new URL(import.meta.url))),
      },
      null,
      2,
    )}\n`,
  );
} finally {
  await browser.close();
}
