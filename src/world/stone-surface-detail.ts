import * as THREE from 'three';
import relief from '../../assets-source/props/stone-dungeon-kit/coffer-relief.json';
import limestone from '../../assets-source/props/stone-dungeon-kit/wall-detail.json';

export async function loadStoneCofferDetail(): Promise<THREE.Texture | undefined> {
  try {
    const map = await new THREE.TextureLoader().loadAsync(
      `/assets/props/stone-dungeon-kit/coffer-relief.png?v=${relief.sha256}`,
    );
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 2;
    return map;
  } catch (error) {
    console.warn('Ceiling carving unavailable, keeping limestone slabs', error);
    return undefined;
  }
}

type Surface = { grain?: THREE.Texture; coffer?: THREE.Texture };
const surfaces = new WeakMap<THREE.BufferGeometry, Surface>();

export function stoneSurfaceDetail(geometry: THREE.BufferGeometry): Surface | undefined {
  return surfaces.get(geometry);
}

/** Hard edges separate horizontal faces from the bevel strips. The skylight has
 * long lintels in place of the field's square slabs, so measure each face. */
export function prepareStoneSurface(part: THREE.Object3D, maps: Surface): void {
  part.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || node.material.name !== 'Stone limestone') return;
    const g: THREE.BufferGeometry = node.geometry;
    const { position, normal } = g.attributes;
    const index = g.index;
    if (!index || surfaces.has(g)) return;
    const rim = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
    const bounds = new THREE.Box2();
    const p = new THREE.Vector2();
    for (let i = 0; i < index.count; i += 3) {
      if (Math.abs(normal.getY(index.getX(i))) < 0.98) continue;
      bounds.makeEmpty();
      for (let j = i; j < i + 3; j++) {
        const k = index.getX(j);
        bounds.expandByPoint(p.set(position.getX(k), position.getZ(k)));
      }
      for (let j = i; j < i + 3; j++) {
        const k = index.getX(j);
        p.set(position.getX(k), position.getZ(k));
        rim.setXYZW(
          k,
          p.x - bounds.min.x,
          p.y - bounds.min.y,
          bounds.max.x - p.x,
          bounds.max.y - p.y,
        );
      }
    }
    g.setAttribute('slabRim', rim);
    surfaces.set(g, maps);
  });
}

const varyings = `
varying vec4 vSlabRim;
varying vec4 vSlabUv;
varying vec3 vSlabTint;
varying vec2 vSlabLight;
`;

export function shadeStoneSurface(
  shader: Parameters<THREE.Material['onBeforeCompile']>[0],
  maps: Surface,
  lamps: readonly { x: number; y: number; z: number }[],
  edge: number,
): void {
  if (maps.grain) shader.uniforms.slabGrain = { value: maps.grain };
  if (maps.coffer) shader.uniforms.slabCoffer = { value: maps.coffer };
  shader.uniforms.slabLamps = {
    value: [0, 1].map((i) => {
      const lamp = lamps[i];
      return lamp ? new THREE.Vector4(lamp.x, lamp.y, lamp.z, 1) : new THREE.Vector4(0, 0, 0, 0);
    }),
  };
  shader.vertexShader =
    `${varyings}
    attribute vec4 slabRim;
    uniform vec4 slabLamps[2];
    vec2 slabKey(vec4 lamp, vec3 pos) {
      vec3 d = lamp.xyz - pos;
      return d.xz * (1.25 * lamp.w / (.8 + dot(d, d)));
    }
    ` +
    shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec2 span = vec2(instanceMatrix[0].x, instanceMatrix[2].z);
      vSlabRim = slabRim * span.xyxy;
      vec2 center = finishP.xz - .5 * (vSlabRim.xy - vSlabRim.zw);
      vec3 stoneId = fract(center.xyx * vec3(.173, .287, .391));
      stoneId += dot(stoneId, stoneId.yzx + 19.19);
      vec3 cut = fract((stoneId.xxy + stoneId.yzz) * stoneId.zyx);
      vSlabUv.xy = finishP.xz / ${limestone.tileMetres} + cut.xy;
      vSlabUv.zw = finishP.xz / ${relief.tileMetres.toFixed(1)};
      vSlabLight = vec2(-.39, .33) + slabKey(slabLamps[0], finishP) + slabKey(slabLamps[1], finishP);
      float wallGap = ${edge.toFixed(1)} - max(abs(finishP.x), abs(finishP.z));
      float ao = mix(.48, 1., smoothstep(.04, .62, wallGap));
      float bevel = .42 + .58 * abs(normal.y) + .68 * dot(normal.xz, vSlabLight);
      vec3 stoneTint = mix(vec3(.68,.74,.83), vec3(1.13,1.05,.94), cut.y);
      vec3 slab = stoneTint * mix(.71, 1.17, cut.z) * max(.23, bevel);
      vSlabTint = ao * ${maps.coffer ? 'mix(vec3(.94), slab, .44)' : 'slab'};
      #include <project_vertex>`,
    );
  shader.fragmentShader =
    `${varyings}
    uniform sampler2D slabGrain;
    uniform sampler2D slabCoffer;
    ` +
    shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec3 grit = ${maps.grain ? 'texture2D(slabGrain, vSlabUv.xy).rgb' : 'vec3(.5)'};
      vec2 rim = min(vSlabRim.xy, vSlabRim.zw);
      float wear = min(rim.x, rim.y) + .14 * (grit.r - .54);
      float face = smoothstep(-.012, .037, wear);
      float relief = clamp(1. + dot(grit.gb * 2. - 1., vSlabLight), .48, 1.52);
      vec3 patina = mix(vec3(.51, .45, .38), vec3(1.), face);
      vec3 weathering = patina * (2. * grit.r * relief);
      diffuseColor.rgb *= vSlabTint * ${maps.coffer ? 'mix(vec3(1.), weathering, .48)' : 'weathering'};
      ${
        maps.coffer
          ? `
      vec4 carving = texture2D(slabCoffer, vSlabUv.zw);
      vec3 inlay = mix(vec3(1.), vec3(1.83, 1.06, .34), carving.r);
      float chisel = clamp(1. + 1.58 * dot(carving.gb * 2. - 1., vSlabLight), .24, 1.95);
      diffuseColor.rgb *= inlay * (1.39 * carving.a * chisel);`
          : ''
      }`,
    );
}
