import { Color, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { media } from './locations';

type Surface = {
  color: Texture;
  normal: Texture;
  response: Texture;
};

const surfaceSpecs = {
  masonry: { meters: 2.38, tint: '#e3ded5', relief: .78, planar: false, rotation: 0, variation: .09 },
  path: { meters: 2.0, tint: '#e5deda', relief: .75, planar: false, rotation: .24, variation: .11 },
  deck: { meters: 2.46, tint: '#e0cbb1', relief: .62, planar: true, rotation: .30, variation: .08 },
  tile: { meters: 1.44, tint: '#9cc2be', relief: .37, planar: false, rotation: 0, variation: .05 },
  grass: { meters: 5.1, tint: '#bddf84', relief: .46, planar: false, rotation: .24, variation: .32 },
  plaster: { meters: 3.35, tint: '#cbd0ce', relief: .42, planar: false, rotation: 0, variation: .10 },
} as const;

type SurfaceName = keyof typeof surfaceSpecs;

export const materialKey = (name: string) => (name.split(' | ', 1)[0]).toLowerCase()
  .normalize('NFKD').replace(/^m_/, '').replace(/\.\d{3}$/, '').replace(/[^a-z0-9]/g, '');
export const isTerrainMaterial = (name: string) => /^grass(?:green|lightgreen|darkgreen)/.test(materialKey(name));
export const isFoliage = (name: string) => /^(?:palmleaf|am113037pinus$|dav01grasspine|mtpmv39nymphaea|mtpmv33cannaindica\d+(?:leaf|flower)|bunga1|05default1$|plant|cam00439|cam004892|material1[12]$)/.test(name);

export async function loadSurfaces(anisotropy: number) {
  const loader = new TextureLoader();
  const surfaces = new Map<SurfaceName, Surface>();
  await Promise.all((Object.keys(surfaceSpecs) as SurfaceName[]).map(async (name) => {
    const maps = await Promise.allSettled(['base', 'normal', 'surface'].map((kind) => loader.loadAsync(media('materials/' + name + '-' + kind + '.webp'))));
    if (maps.some((map) => map.status === 'rejected')) {
      for (const map of maps) if (map.status === 'fulfilled') map.value.dispose();
      console.warn('Material detail unavailable:', name);
      return;
    }
    const [color, normal, response] = maps.map((map) => (map as PromiseFulfilledResult<Texture>).value);
    color.colorSpace = SRGBColorSpace;
    for (const texture of [color, normal, response]) {
      texture.wrapS = texture.wrapT = RepeatWrapping;
      texture.anisotropy = anisotropy;
    }
    surfaces.set(name, { color, normal, response });
  }));
  return surfaces;
}

export function matchSurface(material: MeshStandardMaterial): SurfaceName | undefined {
  const name = materialKey(material.name);
  if (isTerrainMaterial(material.name)) return 'grass';
  if (/^batukamarmandilantai$|^stuccoyellowrough$|stonemasonry|stonesandstone|stonevein/.test(name)) return 'masonry';
  if (/^stonework12$|paverswithgrass|^74a93e4b125322daee1aef940934a/.test(name)) return 'path';
  if (/^woodfloor121k$|^woodoaklight$/.test(name)) return 'deck';
  if (/waterpoollight|watersparkling|^poolbasintile/.test(name)) return 'tile';
  if (/^stuccowhiterough$|^concrete(?:1|2|02|3|04)$|^polishedconcreteold/.test(name)) return 'plaster';
}

export function applySurface(
  material: MeshStandardMaterial,
  name: SurfaceName,
  surface: Surface,
  compact: boolean,
) {
  const spec = surfaceSpecs[name];
  const poolFloor = materialKey(material.name) === 'poolbasintile';
  const decorate = material.onBeforeCompile.bind(material);
  const inheritedKey = material.customProgramCacheKey();
  material.color.copy(new Color(spec.tint));
  material.map = null;
  material.normalMap = null;
  material.bumpMap = null;
  material.roughnessMap = null;
  material.aoMap = null;
  material.metalnessMap = null;
  material.metalness = 0;
  material.roughness = name === 'tile' ? .46 : .82;
  material.customProgramCacheKey = () => inheritedKey + '|villa-pbr:' + name + ':' + compact + ':' + poolFloor;

  material.onBeforeCompile = (shader, renderer) => {
    decorate(shader, renderer);
    shader.uniforms.finishColor = { value: surface.color };
    shader.uniforms.finishNormal = { value: surface.normal };
    shader.uniforms.finishResponse = { value: surface.response };
    shader.uniforms.finishMeters = { value: spec.meters };
    shader.uniforms.finishRelief = { value: spec.relief * (compact ? .78 : 1) };
    shader.uniforms.finishRotation = { value: spec.rotation };
    shader.uniforms.finishVariation = { value: spec.variation };

    shader.vertexShader = 'varying vec3 finishWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', /* glsl */`
      #include <project_vertex>
      vec4 finishPoint = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        finishPoint = instanceMatrix * finishPoint;
      #endif
      finishWorld = (modelMatrix * finishPoint).xyz;
    `);

    shader.fragmentShader = /* glsl */`
      varying vec3 finishWorld;
      uniform sampler2D finishColor, finishNormal, finishResponse;
      uniform float finishMeters, finishRelief, finishRotation, finishVariation;

      float finishMacro(vec2 p) {
        return sin(p.x * .93 + p.y * .29) * .48 + cos(p.y * 1.28 - p.x * .34) * .32
          + sin(p.x * .45 + p.y * .82) * .20;
      }
      vec3 finishPerturb(vec3 n, vec3 viewPoint, vec2 uv, vec3 encoded) {
        vec3 dp1 = dFdx(viewPoint), dp2 = dFdy(viewPoint);
        vec2 uv1 = dFdx(uv), uv2 = dFdy(uv);
        vec3 side1 = cross(dp2, n), side2 = cross(n, dp1);
        vec3 tangent = side1 * uv1.x + side2 * uv2.x;
        vec3 bitangent = side1 * uv1.y + side2 * uv2.y;
        float scale = inversesqrt(max(max(dot(tangent, tangent), dot(bitangent, bitangent)), 1e-14));
        vec3 sampleNormal = encoded * 2. - 1.;
        sampleNormal.xy *= finishRelief;
        vec3 perturbed = n * max(sampleNormal.z, .12) + (tangent * sampleNormal.x + bitangent * sampleNormal.y) * scale;
        float pLen = length(perturbed);
        return pLen > 1e-6 ? perturbed / pLen : n;
      }
    ` + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */`
      vec3 coord = finishWorld / finishMeters;
      float rotSin = sin(finishRotation), rotCos = cos(finishRotation);
      vec2 uvY = mat2(rotCos, -rotSin, rotSin, rotCos) * coord.xz;
      vec2 uvX = vec2(-coord.z, coord.y);
      vec2 uvZ = coord.xy;

      ${spec.planar ? /* glsl */`
        vec3 base = texture2D(finishColor, uvY).rgb;
        vec3 response = texture2D(finishResponse, uvY).rgb;
      ` : /* glsl */`
        vec3 rawFace = cross(dFdx(finishWorld), dFdy(finishWorld));
        float faceLen = length(rawFace);
        vec3 face = faceLen > 1e-6 ? abs(rawFace / faceLen) : vec3(0., 1., 0.);
        vec3 weight = pow(face, vec3(6.));
        weight /= max(dot(weight, vec3(1.)), .0001);
        vec3 base = texture2D(finishColor, uvX).rgb * weight.x
          + texture2D(finishColor, uvY).rgb * weight.y + texture2D(finishColor, uvZ).rgb * weight.z;
        vec3 response = texture2D(finishResponse, uvX).rgb * weight.x
          + texture2D(finishResponse, uvY).rgb * weight.y + texture2D(finishResponse, uvZ).rgb * weight.z;
      `}

      ${name === 'grass' ? /* glsl */`
        float patches = .5 + .5 * finishMacro(finishWorld.xz * .72);
        vec3 newPatch = texture2D(finishColor, vec2(-uvY.y, uvY.x) * 1.37 + vec2(.38, .62)).rgb;
        base = mix(base, newPatch, smoothstep(.26, .68, patches) * .58);
        float grassChroma = dot(base, vec3(.2126, .7152, .0722));
        base = mix(base, vec3(grassChroma * .91, grassChroma * 1.58, grassChroma * .47), .77);
      ` : ''}
      ${name === 'masonry' || name === 'deck' ? 'base = mix(vec3(dot(base, vec3(.2126, .7152, .0722))), base, .72);' : ''}
      ${name === 'path' ? 'base *= 1.44;' : ''}
      ${poolFloor ? /* glsl */`
        vec2 tiles = finishWorld.xz / .24;
        vec2 inset = min(fract(tiles), 1. - fract(tiles));
        vec2 pixel = fwidth(tiles);
        float ceramic = smoothstep(.012 - pixel.x, .012 + pixel.x, inset.x)
          * smoothstep(.012 - pixel.y, .012 + pixel.y, inset.y);
        float clay = fract(sin(dot(floor(tiles), vec2(127.1, 311.7))) * 43758.5453);
        base = mix(vec3(.19, .26, .25), mix(vec3(.34, .57, .52), base, .49) * (.83 + clay * .29), ceramic);
      ` : ''}
      diffuseColor.rgb *= base * (1. + finishVariation * finishMacro(finishWorld.xz * .62));
    `).replace('#include <roughnessmap_fragment>', /* glsl */`
      float roughnessFactor = mix(roughness, response.g, .76);
    `).replace('#include <normal_fragment_maps>', /* glsl */`
      ${spec.planar ? /* glsl */`
        normal = finishPerturb(normal, -vViewPosition, uvY, texture2D(finishNormal, uvY).rgb);
      ` : /* glsl */`
        vec3 nx = finishPerturb(normal, -vViewPosition, uvX, texture2D(finishNormal, uvX).rgb);
        vec3 ny = finishPerturb(normal, -vViewPosition, uvY, texture2D(finishNormal, uvY).rgb);
        vec3 nz = finishPerturb(normal, -vViewPosition, uvZ, texture2D(finishNormal, uvZ).rgb);
        vec3 nSum = nx * weight.x + ny * weight.y + nz * weight.z;
        float nLen = length(nSum);
        normal = nLen > 1e-6 ? nSum / nLen : normal;
      `}
    `).replace('#include <aomap_fragment>', /* glsl */`
      #include <aomap_fragment>
      reflectedLight.indirectDiffuse *= mix(1., response.r, .58);
      reflectedLight.indirectSpecular *= mix(1., response.r, .26);
    `);
  };
  material.needsUpdate = true;
}
