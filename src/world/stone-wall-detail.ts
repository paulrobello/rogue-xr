import * as THREE from 'three';
import detail from '../../assets-source/props/stone-dungeon-kit/wall-detail.json';

export async function loadStoneWallDetail(): Promise<THREE.Texture | undefined> {
  try {
    const map = await new THREE.TextureLoader().loadAsync(
      `/assets/props/stone-dungeon-kit/limestone-detail.png?v=${detail.sha256}`,
    );
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 2;
    return map;
  } catch (error) {
    console.warn('Wall detail unavailable, keeping embedded limestone', error);
    return undefined;
  }
}

const walls = new WeakMap<THREE.BufferGeometry, THREE.Texture>();

/** Each flat ashlar face is a pair of triangles split from the bevels by hard normals.
 * Interpolating four edge distances keeps dirt out of the middle of the block. */
export function prepareStoneWall(part: THREE.Object3D, map: THREE.Texture): void {
  part.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || node.material.transparent) return;
    const g = node.geometry;
    const { position, normal } = g.attributes;
    const index = g.index;
    if (!index || walls.has(g)) return;
    const edges = new THREE.BufferAttribute(new Float32Array(position.count * 4), 4);
    const box = new THREE.Box2();
    const p = new THREE.Vector2();
    for (let i = 0; i < index.count; i += 3) {
      if (normal.getZ(index.getX(i)) < 0.98) continue;
      box.makeEmpty();
      for (let j = i; j < i + 3; j++)
        box.expandByPoint(p.fromBufferAttribute(position, index.getX(j)));
      for (let j = i; j < i + 3; j++) {
        const k = index.getX(j);
        p.fromBufferAttribute(position, k);
        edges.setXYZW(k, p.x - box.min.x, p.y - box.min.y, box.max.x - p.x, box.max.y - p.y);
      }
    }
    g.setAttribute('stoneEdges', edges);
    walls.set(g, map);
  });
}

export function stoneWallDetail(geometry: THREE.BufferGeometry): THREE.Texture | undefined {
  return walls.get(geometry);
}

const varyings = `
varying vec4 vStone;
varying vec4 vStoneEdges;
varying float vStoneShade;
`;

export function shadeStoneWall(
  shader: Parameters<THREE.Material['onBeforeCompile']>[0],
  map: THREE.Texture,
  lamps: readonly { x: number; y: number; z: number }[],
): void {
  shader.uniforms.stoneDetail = { value: map };
  shader.uniforms.stoneLights = {
    value: [0, 1].map((i) => {
      const l = lamps[i];
      return l ? new THREE.Vector4(l.x, l.y, l.z, 1) : new THREE.Vector4(0, 0, 0, 0);
    }),
  };
  shader.vertexShader =
    `${varyings}
    attribute vec4 stoneEdges;
    uniform vec4 stoneLights[2];
    vec2 stoneKey(vec4 lamp, vec3 pos, vec3 axis) {
      vec3 d = lamp.xyz - pos;
      return vec2(dot(d, axis), d.y) * (.84 * lamp.w / (.46 + dot(d, d)));
    }
    ` +
    shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec3 stoneAxis = normalize(instanceMatrix[0].xyz);
      vec2 faceUV = vec2(dot(finishP, stoneAxis), finishP.y);
      vec2 anchor = position.xy - .5 * (stoneEdges.xy - stoneEdges.zw);
      vStone.xy = faceUV / ${detail.tileMetres} + anchor.yx * vec2(.71, -.43) + instanceMatrix[3].xz * .31;
      vStone.zw = vec2(-.14, .42) + stoneKey(stoneLights[0], finishP, stoneAxis) + stoneKey(stoneLights[1], finishP, stoneAxis);
      vStoneEdges = stoneEdges;
      vStoneShade = (.55 + .45 * max(normal.z, 0.) + .43 * dot(normal.xy, vStone.zw))
                  * mix(.66, 1., smoothstep(.03, .65, finishP.y));
      #include <project_vertex>`,
    );
  shader.fragmentShader =
    `${varyings}
    uniform sampler2D stoneDetail;
    ` +
    shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec3 mineral = texture2D(stoneDetail, vStone.xy).rgb;
      vec2 rim = min(vStoneEdges.xy, vStoneEdges.zw);
      float border = min(rim.x, rim.y) + (mineral.r - .5) * .082;
      float weather = smoothstep(-.008, .048, border);
      float relief = clamp(1. + dot(mineral.gb * 2. - 1., vStone.zw), .45, 1.55);
      diffuseColor.rgb *= mix(vec3(.74, .70, .62), vec3(1.), weather)
                        * (2. * mineral.r * vStoneShade * relief);`,
    );
}
