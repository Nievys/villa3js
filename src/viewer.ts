import {
  ACESFilmicToneMapping, Box3, CatmullRomCurve3, Color, CubeCamera, DepthTexture, Euler, FogExp2, InstancedMesh, MathUtils, Mesh,
  DoubleSide, HalfFloatType, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Quaternion, Scene, UnsignedIntType, Vector2, Vector3,
  WebGLCubeRenderTarget, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { colorGrade, PresentFrame, SiteBloom, SiteOcclusion } from './film';
import { applySurface, isFoliage, loadSurfaces, matchSurface, materialKey } from './materials';
import type { plantTheSite } from './planting';
import { ContactShadows } from './contact-shadows';
import { lightTheSite, makeSurroundings, sunDirection } from './lighting';
import { makeTerrainBlend } from './terrain';
import type { createPonds } from './water';
import { WalkSpace, crouchEyeHeight, eyeHeight } from './walk';
import { entrance, media, places, type Coordinate, type Place } from './locations';

const tiltShader = {
  uniforms: {
    tDiffuse: { value: null }, mixAmount: { value: 1 }, size: { value: new Vector2() },
    axis: { value: new Vector2(.20, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 size, axis;
    uniform float mixAmount;
    varying vec2 vUv;
    void main() {
      float distanceFromFocus = abs(dot(vUv - vec2(.5, .51), axis));
      float blur = smoothstep(.17, .54, distanceFromFocus) * mixAmount * 4.4;
      vec2 sampleSize = blur / max(size, vec2(1.));
      vec4 rgb = texture2D(tDiffuse, vUv) * .242;
      rgb += texture2D(tDiffuse, vUv + sampleSize * vec2(1., 0.)) * .1263;
      rgb += texture2D(tDiffuse, vUv + sampleSize * vec2(-1., 0.)) * .1263;
      rgb += texture2D(tDiffuse, vUv + sampleSize * vec2(0., 1.)) * .1263;
      rgb += texture2D(tDiffuse, vUv + sampleSize * vec2(0., -1.)) * .1263;
      rgb += texture2D(tDiffuse, vUv + sampleSize * vec2(1., 1.)) * .0632;
      rgb += texture2D(tDiffuse, vUv + sampleSize * vec2(-1., 1.)) * .0632;
      rgb += texture2D(tDiffuse, vUv + sampleSize * vec2(1., -1.)) * .0632;
      rgb += texture2D(tDiffuse, vUv - sampleSize) * .0632;
      gl_FragColor = vec4(rgb.rgb, 1.);
    }
  `,
};

const asVector = (point: Coordinate) => new Vector3(...point);
const responsive = window.matchMedia('(max-width: 720px), (pointer: coarse)');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const easing = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);
const physicsStep = 1 / 120;
const noTurn = new Quaternion();

export class Viewer {
  readonly camera = new PerspectiveCamera(38, 1, .12, 370);
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly composer: EffectComposer;
  private readonly tilt: ShaderPass;
  private readonly antialias = new ShaderPass(FXAAShader);
  private smaa?: SMAAPass;
  private readonly bloom = new SiteBloom();
  private readonly contact: ContactShadows;
  private readonly occlusion: SiteOcclusion;
  private readonly lighting: ReturnType<typeof lightTheSite>;
  private readonly atmosphericFog = new FogExp2('#a8a298', .0055);
  private readonly bufferSize = new Vector2();
  private surfaces?: Awaited<ReturnType<typeof loadSurfaces>>;
  private readonly draco = new DRACOLoader().setDecoderPath(media('draco/')).setWorkerLimit(3);
  private readonly loader = new GLTFLoader().setDRACOLoader(this.draco).setMeshoptDecoder(MeshoptDecoder);
  private readonly look = new Vector3();
  private readonly movement = new Vector2();
  private readonly velocity = new Vector2();
  private readonly keys = new Set<string>();
  private readonly windTime = { value: 0 };
  private readonly reflectiveMaterials = new Set<MeshStandardMaterial>();
  private readonly aim = new Euler(0, 0, 0, 'YXZ');
  private readonly activity = new Vector3();
  private readonly walkOffset = new Vector3();
  private readonly walkTurn = new Quaternion();
  private readonly poseCamera = new PerspectiveCamera();
  private readonly bounds = new Box3();
  private readonly touchCoarse = responsive.matches;
  private frame = 0;
  private hasModel = false;
  private compact = responsive.matches;
  private lastFrame = 0;
  private slowTime = 0;
  private shadowDirty = true;
  private walking = false;
  private crouched = false;
  private walkClock = 0;
  private stride = 0;
  private motion = 0;
  private probePending = false;
  private localProbe?: WebGLCubeRenderTarget;
  private current = entrance;
  private flight?: {
    curve: CatmullRomCurve3; start: number; duration: number; from: Quaternion; to: Quaternion;
    tilt: number; place: Place; done: () => void;
  };
  private ponds?: ReturnType<typeof createPonds>;
  private planting?: ReturnType<typeof plantTheSite>;
  private collision?: WalkSpace;
  private preparingCollision?: Promise<WalkSpace>;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly onFrame: () => void, private readonly onLoss: () => void) {
    this.renderer = new WebGLRenderer({
      canvas, powerPreference: 'high-performance', preserveDrawingBuffer: true,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.scene.background = new Color('#b4a099');
    this.scene.fog = this.atmosphericFog;
    this.lighting = lightTheSite(this.scene, this.compact);

    const depth = new DepthTexture(1, 1, UnsignedIntType);
    this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(1, 1, {
      // All screen-space effects sample this depth attachment directly.
      type: HalfFloatType, samples: 0, depthTexture: depth,
    }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.contact = new ContactShadows(this.camera);
    this.composer.addPass(this.contact);
    this.occlusion = new SiteOcclusion(this.scene, this.camera, depth);
    this.composer.addPass(this.occlusion);
    this.composer.addPass(this.bloom);
    this.tilt = new ShaderPass(tiltShader);
    this.composer.addPass(this.tilt);
    this.composer.addPass(colorGrade());
    this.composer.addPass(this.antialias);
    this.composer.addPass(new PresentFrame());
    this.resize();
    this.setPose(entrance);
    window.addEventListener('resize', this.handleResize);
    canvas.addEventListener('webglcontextlost', this.contextLost);
    document.addEventListener('visibilitychange', this.visibility);
  }

  async load(progress: (fraction?: number) => void) {
    const planting = import('./planting');
    const [{ scene }, { scene: repairs }, { scene: vegetation }, plants, surfaces, landscape, plantingTools, water] = await Promise.all([
      this.loader.loadAsync(media('models/villa.glb'), (event) => {
        progress(event.lengthComputable ? event.loaded / event.total : undefined);
      }),
      this.loader.loadAsync(media('models/site-repairs.glb')),
      this.loader.loadAsync(media('models/vegetation.glb')),
      planting.then(module => module.loadPlantVariants(this.loader)),
      loadSurfaces(this.compact ? 3 : 8),
      makeSurroundings(this.compact),
      planting,
      import('./water'),
      this.lighting.ready,
      this.compact ? undefined : import('three/addons/postprocessing/SMAAPass.js').then(({ SMAAPass }) => {
        this.smaa = new SMAAPass();
        this.composer.insertPass(this.smaa, this.composer.passes.length - 1);
      }).catch(() => { /* FXAA remains available if the SMAA textures cannot load. */ }),
    ]);
    this.surfaces = surfaces;
    this.scene.add(landscape);
    scene.add(repairs, vegetation);
    scene.updateMatrixWorld(true);
    plantingTools.hideLegacyPlanting(scene);
    this.bounds.setFromObject(scene);
    this.ponds = water.createPonds(scene, this.scene, this.renderer, this.compact);
    this.drawMaterials(scene);
    this.scene.add(scene);
    const cliff = makeTerrainBlend(scene, surfaces.get('grass')?.color, surfaces.get('masonry')?.color);
    if (cliff) this.scene.add(cliff);
    this.planting = plantingTools.plantTheSite(scene, cliff, plants, this.compact, this.windTime,
      (x, y, z) => this.ponds?.contains(x, y, z) ?? false);
    this.scene.add(this.planting.group);
    this.renderer.compile(this.scene, this.camera);
    this.hasModel = true;
    this.render(performance.now());
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    document.removeEventListener('visibilitychange', this.visibility);
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('webglcontextlost', this.contextLost);
    this.composer.dispose();
    this.occlusion.dispose();
    this.bloom.dispose();
    this.smaa?.dispose();
    this.antialias.dispose();
    this.lighting.dispose();
    this.draco.dispose();
    this.planting?.dispose();
    this.ponds?.dispose();
    this.localProbe?.dispose();
    for (const surface of this.surfaces?.values() ?? []) {
      surface.color.dispose();
      surface.normal.dispose();
      surface.response.dispose();
    }
    this.renderer.dispose();
  }

  prefetch() {
    this.probePending = !this.compact && !this.localProbe;
  }

  prepareWalk() {
    this.preparingCollision ??= this.loader.loadAsync(media('models/collision.glb')).then(({ scene }) => {
      scene.updateMatrixWorld(true);
      const mesh = scene.getObjectByProperty('isMesh', true) as Mesh;
      const source = mesh.geometry.attributes.position;
      const vertices = new Float32Array(source.count * 3);
      const point = new Vector3();
      for (let index = 0; index < source.count; index++) {
        point.fromBufferAttribute(source, index).applyMatrix4(mesh.matrixWorld).toArray(vertices, index * 3);
      }
      const indices = Uint32Array.from(mesh.geometry.index!.array);
      mesh.geometry.dispose();
      this.collision = new WalkSpace(vertices, indices, (x, y, z) => this.ponds?.contains(x, y, z) ?? false);
      return this.collision;
    }).catch((error: unknown) => {
      this.preparingCollision = undefined;
      throw error;
    });
    return this.preparingCollision;
  }

  travel(place: Place, done: () => void, walk = false) {
    const departedOnFoot = this.walking;
    this.walking = false;
    this.clearInput();
    this.current = place;
    if (reducedMotion.matches) {
      this.setPose(place);
      done();
      return;
    }

    const origin = this.camera.position.clone();
    const destination = this.cameraPoint(place);
    const focus = asVector(place.look);
    this.poseCamera.position.copy(destination);
    this.poseCamera.lookAt(focus);
    const direct = origin.distanceTo(destination);
    if (direct < .5) {
      this.setPose(place);
      done();
      return;
    }

    const points = [origin];
    if (!walk || direct > 9) {
      const approach = walk ? place.walkArrival : place.arrival;
      const arrival = approach ? asVector(approach) : destination.clone().lerp(origin, .28).add(new Vector3(0, 6, 0));
      const departure = origin.clone().lerp(arrival, departedOnFoot ? .10 : .27);
      departure.y = departedOnFoot
        ? Math.min(18, Math.max(origin.y + 4.4, departure.y))
        : Math.max(departure.y, Math.min(19, origin.y + 5.8));
      if (this.collision && departedOnFoot && !this.collision.clear(origin, departure)) {
        departure.set(origin.x, origin.y + 5.3, origin.z);
      }
      if (direct > 8) points.push(departure, arrival);
    }
    points.push(destination);
    let curve = new CatmullRomCurve3(points, false, 'centripetal');
    if (this.collision && !this.pathClear(curve)) {
      const lift = origin.clone().lerp(destination, .21);
      const descent = destination.clone().lerp(origin, .14);
      lift.y = Math.max(origin.y, destination.y) + (walk ? 3.2 : 12);
      descent.y = lift.y;
      const detour = new CatmullRomCurve3([origin, lift, descent, destination], false, 'centripetal');
      if (this.pathClear(detour)) curve = detour;
      else {
        this.setPose(place);
        done();
        return;
      }
    }
    this.flight = {
      curve, start: performance.now(),
      duration: walk ? MathUtils.clamp(1250 + direct * 45, 1400, 2400) : MathUtils.clamp(2600 + direct * 21, 2800, 5300),
      from: this.camera.quaternion.clone(), to: this.poseCamera.quaternion.clone(), place,
      tilt: this.tilt.uniforms.mixAmount.value as number, done,
    };
  }

  skip() {
    if (this.flight) this.completeFlight();
  }

  startWalking(settleFromView = false): boolean {
    const spawn = this.current.walk;
    if (!spawn || !this.collision?.enter(spawn)) return false;
    const feet = this.collision.feet;
    const walkLook = settleFromView && this.current.walkLook;
    if (walkLook) {
      this.poseCamera.position.copy(feet).y += eyeHeight;
      this.poseCamera.lookAt(asVector(walkLook));
      this.aim.setFromQuaternion(this.poseCamera.quaternion, 'YXZ');
    } else {
      this.aim.setFromQuaternion(this.camera.quaternion, 'YXZ');
    }
    if (settleFromView && !reducedMotion.matches) {
      this.walkOffset.copy(this.camera.position).sub(feet);
      this.walkOffset.y -= eyeHeight;
      this.walkTurn.setFromEuler(this.aim).invert().multiply(this.camera.quaternion);
    } else {
      this.walkOffset.set(0, 0, 0);
      this.walkTurn.identity();
      this.camera.position.copy(feet).y += eyeHeight;
      this.camera.quaternion.setFromEuler(this.aim);
      this.camera.fov = this.touchCoarse ? 72 : 70;
      this.camera.updateProjectionMatrix();
    }
    this.crouched = false;
    this.stride = 0;
    this.motion = 0;
    this.walking = true;
    return true;
  }

  press(code: string, down: boolean) {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  drag(dx: number, dy: number) {
    if (!this.walking) return;
    this.aim.y -= dx * .0032;
    this.aim.x = MathUtils.clamp(this.aim.x - dy * .003, -1.36, 1.36);
  }

  joystick(x: number, z: number) { this.movement.set(x, z); }
  clearInput() {
    this.keys.clear();
    this.movement.set(0, 0);
    this.velocity.set(0, 0);
    this.walkClock = 0;
  }

  project(coordinate: Coordinate, target: Vector3) { return target.fromArray(coordinate).project(this.camera); }

  // Development preview permits checking real model coordinates without editing published viewpoints.
  debug() {
    return { camera: this.camera, walk: this.collision, ponds: this.ponds, bounds: this.bounds, info: this.renderer.info, scene: this.scene, tilt: this.tilt };
  }

  private pathClear(curve: CatmullRomCurve3) {
    if (!this.collision) return true;
    const previous = curve.getPointAt(0);
    const sample = new Vector3();
    const subdivisions = Math.max(12, Math.ceil(curve.getLength() / 1.5));
    for (let i = 1; i <= subdivisions; i++) {
      curve.getPointAt(i / subdivisions, sample);
      if (!this.collision.clear(previous, sample, .025)) return false;
      previous.copy(sample);
    }
    return true;
  }

  private drawMaterials(site: Object3D) {
    const seen = new Set<MeshStandardMaterial>();
    site.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const names = materials.map((material) => materialKey(material.name));
      object.receiveShadow = true;
      object.castShadow = !names.some(name => /water|glass|translucent|dav01grasspine|^material1[12]$|floor/.test(name));
      if (object instanceof InstancedMesh) object.computeBoundingSphere();
      for (const material of materials) {
        if (!(material instanceof MeshStandardMaterial) || seen.has(material)) continue;
        seen.add(material);
        const name = materialKey(material.name);
        const finish = matchSurface(material);
        if (/^(translucentglass|glassbasic01)/.test(name)) {
          material.roughness = .12;
          material.metalness = .05;
          material.envMapIntensity = 1.48;
          material.color.set(name.includes('blue') ? '#92bfd7' : '#d1dce1');
          material.transparent = true;
          material.depthWrite = false;
          material.opacity = Math.min(material.opacity, .51);
          if (material instanceof MeshPhysicalMaterial) {
            material.clearcoat = .68;
            material.clearcoatRoughness = .11;
            material.ior = 1.46;
            material.specularIntensity = .85;
          }
          this.reflectiveMaterials.add(material);
        } else if (/metal|steel|inox|aluminum|bronze/.test(name)) {
          material.metalness = .47;
          material.roughness = .43;
          this.reflectiveMaterials.add(material);
        } else if (/stone|batu|concrete|wood|cherry|stucco|roof|bubungan|groundcover|soil/.test(name)
          || finish === 'grass' || finish === 'path') {
          const mineral = /stone|batu|concrete|stucco|groundcover|soil/.test(name) || finish === 'grass' || finish === 'path';
          material.roughness = mineral ? .90 : .69;
          if (mineral && material instanceof MeshPhysicalMaterial) material.specularIntensity = .20;
          if (name === 'bubungan') material.color.multiply(new Color('#9eacc3'));
          if (material.map && !material.normalMap && !material.bumpMap) {
            material.bumpMap = material.map;
            material.bumpScale = mineral ? .072 : .043;
          }
        }
        if (material.map) material.map.anisotropy = this.compact ? 2 : 6;
        if (/waterpoollight|watersparkling/.test(name)) {
          material.onBeforeCompile = (shader) => {
            shader.uniforms.waterTime = this.windTime;
            shader.vertexShader = 'varying vec3 wetPoint;\n' + shader.vertexShader.replace('#include <project_vertex>', /* glsl */`
              #include <project_vertex>
              vec4 waterfallPoint = vec4(transformed, 1.);
              #ifdef USE_INSTANCING
                waterfallPoint = instanceMatrix * waterfallPoint;
              #endif
              wetPoint = (modelMatrix * waterfallPoint).xyz;
            `);
            shader.fragmentShader = 'uniform float waterTime; varying vec3 wetPoint;\n'
              + shader.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */`
                #include <normal_fragment_maps>
                vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
                float vertical = 1. - smoothstep(.18, .58, abs(worldNormal.y));
                float along = dot(wetPoint.xz, vec2(15., 21.));
                float downFlow = wetPoint.y * 21. + waterTime * 9.2;
                float ribbons = .5 + .5 * sin(along + .6 * sin(downFlow * .12 + along * .38));
                float sprayBase = max(0., .5 + .5 * sin(downFlow + along * .11));
                float spray = (sprayBase > 1e-4 ? pow(sprayBase, 11.) : 0.) * ribbons;
                float bubbleBase = max(0., sin(wetPoint.y * 35. + waterTime * 14. + along));
                float bubble = bubbleBase > 1e-4 ? pow(bubbleBase, 6.) : 0.;
                vec3 flowColor = diffuseColor.rgb * (.68 + .26 * ribbons)
                  + vec3(.37, .68, .70) * (spray * .28 + bubble * .09);
                diffuseColor.rgb = mix(diffuseColor.rgb, flowColor, vertical * .88);
                vec3 streakNormal = mat3(viewMatrix) * vec3(.10 * cos(along), .20 * cos(downFlow + ribbons), -.10 * sin(along));
                normal = normalize(normal + vertical * streakNormal);
                roughnessFactor = mix(roughnessFactor, .23 + .12 * bubble, vertical * .80);
              `);
          };
          material.customProgramCacheKey = () => 'villa-cascade-flow';
        } else if (isFoliage(name)) {
          const flower = /bunga|flower/.test(name);
          const cutout = /^(?:palmleaf|am113037pinus$|cam00439)/.test(name);
          material.alphaTest = cutout ? .34 : 0;
          material.opacity = 1;
          material.transparent = false;
          material.depthWrite = true;
          material.side = DoubleSide;
          material.roughness = .86;
          if (material instanceof MeshPhysicalMaterial) material.specularIntensity = .23;
          if (!material.map) material.color.set(flower ? '#eac3a7' : '#748769');
          material.onBeforeCompile = (shader) => {
            shader.uniforms.windTime = this.windTime;
            shader.uniforms.leafSun = { value: sunDirection };
            shader.fragmentShader = 'uniform vec3 leafSun;\n' + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */`
              #include <map_fragment>
              float greenMask = smoothstep(.015, .145, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
              float leafGray = dot(diffuseColor.rgb, vec3(.21, .72, .07));
              diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(leafGray), diffuseColor.rgb, .76), greenMask);
            `).replace('#include <emissivemap_fragment>', /* glsl */`
              #include <emissivemap_fragment>
              vec3 leafLight = normalize(mat3(viewMatrix) * leafSun);
              float ndl = max(0., -dot(normal, leafLight));
              float transmitted = ndl > 1e-4 ? pow(ndl, 1.35) : 0.;
              totalEmissiveRadiance += diffuseColor.rgb * vec3(1.12, 1.07, .76) * greenMask * (.020 + transmitted * .15);
            `);
            shader.vertexShader = 'uniform float windTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
              #include <begin_vertex>
              mat4 windBasis = modelMatrix;
              #ifdef USE_INSTANCING
                windBasis = modelMatrix * instanceMatrix;
              #endif
              vec3 wp = (windBasis * vec4(position, 1.)).xyz;
              // The instanced shader makes one wind decision per plant. Joined
              // foliage uses soft-edged patches with quiet ground between them.
              float activeWind;
              #ifdef USE_INSTANCING
                vec2 root = windBasis[3].xz;
                float which = fract(sin(dot(root, vec2(127.1, 311.7))) * 43758.5453);
                activeWind = step(.64, which);
              #else
                float windPatch = sin(wp.x * .72 + sin(wp.z * .28)) * cos(wp.z * .71 - wp.x * .12);
                activeWind = smoothstep(.27, .76, windPatch);
              #endif
              float phase = windTime * 1.06 + wp.x * .39 + wp.z * .56;
              vec3 drift = vec3(.023 * sin(phase) + .010 * sin(phase * 2.7), .007 * sin(phase + .34), .015 * sin(phase + 1.55));
              vec3 bx = windBasis[0].xyz, by = windBasis[1].xyz, bz = windBasis[2].xyz;
              transformed += activeWind * vec3(dot(drift, bx), dot(drift, by), dot(drift, bz))
                / max(vec3(dot(bx,bx), dot(by,by), dot(bz,bz)), vec3(.00001));
            `);
          };
          material.customProgramCacheKey = () => 'villa-cutout-leaf-transmission';
          material.needsUpdate = true;
        }
        const maps = finish && this.surfaces?.get(finish);
        if (finish && maps) applySurface(material, finish, maps, this.compact);
      }
    });
  }

  private cameraPoint(place: Place) {
    const point = asVector(place.eye);
    if (!place.marker && place.id === 'tapak' && this.camera.aspect < 1) {
      const target = asVector(place.look);
      point.sub(target).multiplyScalar(1 + (1 - this.camera.aspect) * .55).add(target);
    }
    return point;
  }

  private setPose(place: Place) {
    this.camera.position.copy(this.cameraPoint(place));
    this.look.fromArray(place.look);
    this.camera.lookAt(this.look);
    this.camera.fov = this.targetFov(place);
    this.camera.updateProjectionMatrix();
    this.tilt.uniforms.mixAmount.value = place.id === 'tapak' ? 1 : 0;
    this.tilt.enabled = place.id === 'tapak';
  }

  private targetFov(place: Place) {
    if (this.camera.aspect >= 1) return place.id === 'tapak' ? 40 : place.fov ?? 47;
    if (place === entrance) {
      return Math.min(113, MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad((place.fov ?? 70) / 2)) / this.camera.aspect)));
    }
    return place.id === 'tapak' ? 65 : 61;
  }

  private resize = () => {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.compact ? 1 : 1.4));
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.renderer.getDrawingBufferSize(this.bufferSize);
    this.antialias.uniforms.resolution.value.set(1 / this.bufferSize.x, 1 / this.bufferSize.y);
    this.tilt.uniforms.size.value.set(width, height);
    if (this.flight || this.walking) this.camera.updateProjectionMatrix();
    else this.setPose(this.current);
  };

  private handleResize = () => {
    this.resize();
    if (this.hasModel && !document.hidden) {
      this.ponds?.update(this.windTime.value, this.camera, this.bufferSize.x, this.bufferSize.y, !this.compact, performance.now());
      this.composer.render(0);
    }
  };

  private contextLost = (event: Event) => {
    event.preventDefault();
    cancelAnimationFrame(this.frame);
    this.onLoss();
  };

  private visibility = () => {
    cancelAnimationFrame(this.frame);
    this.lastFrame = 0;
    if (!document.hidden && this.hasModel) this.frame = requestAnimationFrame(this.render);
  };

  private completeFlight() {
    const active = this.flight;
    if (!active) return;
    this.flight = undefined;
    this.setPose(active.place);
    active.done();
  }

  private walkFrame(space: WalkSpace, delta: number) {
    const lateral = Number(this.keys.has('KeyD') || this.keys.has('ArrowRight'))
      - Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft')) + this.movement.x;
    const forward = Number(this.keys.has('KeyS') || this.keys.has('ArrowDown'))
      - Number(this.keys.has('KeyW') || this.keys.has('ArrowUp')) + this.movement.y;
    const crouching = this.keys.has('KeyC');
    this.crouched = crouching || (this.crouched && !space.canStand());
    const height = this.crouched ? crouchEyeHeight : eyeHeight;
    const brisk = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const speed = (this.crouched ? 1.24 : brisk ? 3.62 : 2.18) / Math.max(1, Math.hypot(lateral, forward));
    const sin = Math.sin(this.aim.y);
    const cos = Math.cos(this.aim.y);
    const goalX = (lateral * cos + forward * sin) * speed;
    const goalZ = (forward * cos - lateral * sin) * speed;
    const response = lateral || forward ? 14 : 21;
    this.activity.copy(space.feet);
    this.walkClock += delta;
    while (this.walkClock >= physicsStep) {
      this.velocity.x = MathUtils.damp(this.velocity.x, goalX, response, physicsStep);
      this.velocity.y = MathUtils.damp(this.velocity.y, goalZ, response, physicsStep);
      if (this.velocity.lengthSq() > .0001) {
        space.step(this.velocity.x * physicsStep, this.velocity.y * physicsStep, height);
      }
      this.walkClock -= physicsStep;
    }
    const moved = Math.hypot(space.feet.x - this.activity.x, space.feet.z - this.activity.z);
    this.stride = (this.stride + moved * (this.crouched ? 10.2 : 8.5)) % (2 * Math.PI);
    this.motion = MathUtils.damp(this.motion, Math.min(1, moved / (delta * 1.8)), 12, delta);
    const bob = reducedMotion.matches ? 0 : Math.sin(this.stride) * (this.crouched ? .012 : .022) * this.motion;
    const eyeY = this.camera.position.y - this.walkOffset.y;
    const remaining = Math.exp(-13 * delta);
    this.walkOffset.multiplyScalar(remaining);
    this.walkTurn.slerp(noTurn, 1 - remaining);
    this.camera.quaternion.setFromEuler(this.aim).multiply(this.walkTurn);
    this.camera.position.x = space.feet.x + this.walkOffset.x;
    this.camera.position.z = space.feet.z + this.walkOffset.z;
    this.camera.position.y = MathUtils.damp(eyeY, space.feet.y + height + bob, 16, delta) + this.walkOffset.y;
    const walkingFov = this.touchCoarse ? 72 : 70;
    if (this.camera.fov !== walkingFov) {
      this.camera.fov = Math.abs(this.camera.fov - walkingFov) < .05
        ? walkingFov : MathUtils.damp(this.camera.fov, walkingFov, 13, delta);
      this.camera.updateProjectionMatrix();
    }
  }

  private captureReflections() {
    this.probePending = false;
    if (!this.reflectiveMaterials.size) return;
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = true;
    try {
      const target = new WebGLCubeRenderTarget(128, { type: HalfFloatType });
      const probe = new CubeCamera(.5, 300, target);
      probe.position.set(16.5, 4.1, -30.5);
      probe.update(this.renderer, this.scene);
      this.localProbe = target;
      for (const material of this.reflectiveMaterials) {
        material.envMap = target.texture;
        material.needsUpdate = true;
      }
    } finally {
      this.renderer.autoClear = autoClear;
    }
  }

  private render = (now: number) => {
    const delta = this.lastFrame ? Math.min((now - this.lastFrame) / 1000, .08) : 0;
    this.lastFrame = now;
    if (this.flight) {
      const active = this.flight;
      const elapsed = Math.max(0, (now - active.start) / active.duration);
      if (elapsed >= 1) this.completeFlight();
      else {
        const position = easing(elapsed);
        active.curve.getPointAt(position, this.camera.position);
        this.camera.quaternion.slerpQuaternions(active.from, active.to, MathUtils.smoothstep(position, .02, .95));
        this.camera.fov = MathUtils.lerp(this.camera.fov, this.targetFov(active.place), delta * 3);
        this.camera.updateProjectionMatrix();
        const to = active.place.id === 'tapak' ? 1 : 0;
        this.tilt.uniforms.mixAmount.value = MathUtils.lerp(active.tilt, to, position);
        this.tilt.enabled = this.tilt.uniforms.mixAmount.value > .01;
      }
    }
    if (this.walking && this.collision && delta > 0) this.walkFrame(this.collision, delta);

    this.windTime.value = reducedMotion.matches ? 0 : now * .001;
    if (!this.compact && delta >= .042 && this.flight && this.lastFrame) {
      this.slowTime += delta;
      if (this.slowTime > 1.65) { this.compact = true; this.resize(); }
    } else this.slowTime = Math.max(0, this.slowTime - delta * .35);
    this.occlusion.enabled = !this.compact;
    this.contact.enabled = this.compact && this.tilt.uniforms.mixAmount.value < .55;
    this.antialias.enabled = this.compact || !this.smaa;
    if (this.smaa) this.smaa.enabled = !this.compact;
    const nearGround = 1 - MathUtils.smoothstep(this.camera.position.y, 4, 27);
    this.atmosphericFog.density = MathUtils.lerp(.0038, .0071, nearGround);
    if (this.shadowDirty) {
      this.renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
    }
    this.renderer.info.reset();
    this.renderer.getDrawingBufferSize(this.bufferSize);
    if (this.probePending && !this.compact && !this.flight) this.captureReflections();
    this.ponds?.update(this.windTime.value, this.camera, this.bufferSize.x, this.bufferSize.y, !this.compact, now);
    this.composer.render(delta);
    this.onFrame();
    if (!document.hidden) this.frame = requestAnimationFrame(this.render);
  };
}
