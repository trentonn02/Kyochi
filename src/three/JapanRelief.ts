// 3D physical relief model of Japan (Three.js).
//
// Layers
//   1. Terrain   — grid mesh displaced by real elevation (国土地理院 標高タイル, resampled to 1 km in the national
//                  projection at build time), tinted hypsometrically, lit by a soft directional light.
//   2. Land mask / prefecture identity — the N03 prefecture polygons rendered into an ID texture on the GPU
//                  (no antialiasing ⇒ exact IDs). The terrain shader discards sea, and tints the hovered/selected
//                  prefecture by ID, so every island of a prefecture highlights together.
//   3. Boundaries — prefecture borders as lines draped on the terrain; hover outline drawn from all rings.
//   4. Model      — vertical walls along the coastline give the "cut-out slab" look; shadows fall on a white floor.
//   5. Lush Menu  — optional: greener terrain + an animated ocean covering the whole background.
//
// Island thickness (slab height) and terrain exaggeration (mountain height) are independent and can be changed live:
//   surface y = thickness + elevation_m × exaggeration / 1000
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { ShapeUtils } from 'three';
import { merge, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { MultiPolygon, Polygon, Position } from 'geojson';
import { nationalProjection } from '../geo/projection';
import { loadWater, type Lake } from '../geo/water';
import { loadRivers, type River } from '../geo/rivers';
import type { Mountain } from '../geo/mountains';
import type { ThemeStyle } from './menuThemes';
import { NightMoon } from './moon';
import { TIER_COLORS } from '../srs/tiers';

/** silver on the map: a deeper, bluer tone than the UI's, so it stands out on pale terrain */
const RELIEF_SILVER = '#8b9cb8';

type NationalTopo = Topology<{ units: GeometryCollection<{ code: string }>; prefs: GeometryCollection<{ pref: string }> }>;

interface TerrainMeta {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  height: number;
  res: number;
}

export interface ReliefOptions {
  exaggeration: number; // vertical exaggeration of terrain (×)
  thickness: number; // slab thickness (world units ≈ km)
  lush: boolean; // Lush Menu: greener land + animated ocean everywhere
  animations: 'full' | 'reduced' | 'off';
  onHover: (pref: string | null, client: { x: number; y: number } | null) => void;
  onSelect: (pref: string) => void;
  onReady?: () => void;
  look: ReliefLook;
  colors?: ReliefColors;
  /** feature mode: the mountain/lake under the cursor (null = none) */
  onFeatureHover?: (f: Feature | null, client: { x: number; y: number } | null) => void;
  /** feature mode: a click on a mountain/lake (null = clicked elsewhere) */
  onFeatureSelect?: (f: Feature | null) => void;
}

/** A pickable map feature in feature mode: a named peak or a lake (index into the lists given to the map). */
export type Feature = { kind: 'mountain'; index: number; mountain: Mountain } | { kind: 'lake'; index: number; lake: Lake };
const sameFeature = (a: Feature | null, b: Feature | null) => (a && b ? a.kind === b.kind && a.index === b.index : a === b);
/** peak search grid cell (world units ≈ km) */
const PEAK_CELL = 20;

/** User colors for the main-menu map (Settings → Main menu appearance). Unset = built-in color. */
export interface ReliefColors {
  land?: string;
  ocean?: string;
  shallow?: string;
  shelfKm: number;
  side?: string;
  sky?: string;
  /** prefecture outlines: 0 = hidden … 1 = solid (unset = DEFAULT_BORDER_OPACITY) */
  borderOpacity?: number;
  /** lakes (unset = LAKE_DEFAULT for the current look) */
  lake?: string;
}
export const DEFAULT_BORDER_OPACITY = 0.55;
/** lake color while unset: a soft water blue on the paper table, a deeper one with the Lush Menu's sea */
export const LAKE_DEFAULT = { paper: '#a3c3cc', lush: '#4f93a6' };
export const DEFAULT_OCEAN = '#3f8199';
export const DEFAULT_SHALLOW = '#6fb6bd';

export interface ReliefLook {
  hover: string; // highlight color (theme accent)
  border: string; // prefecture borders (theme ink)
  dark: boolean;
}

const ID_TEX_W = 4096;
/** the camera always stays at least this far (world units ≈ km) above the ground/sea below it */
const MIN_CLEARANCE = 25;
// home camera on portrait (phone) screens
const PORTRAIT_AZ = -0.62;
const PORTRAIT_POLAR = 0.6;
const PORTRAIT_DIST = 3000;
export const OCEAN_HORIZON = '#a7cbd2';

export class JapanRelief {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private proj = nationalProjection();
  private meta!: TerrainMeta;
  private heights!: Float32Array;
  private vs: number;
  private thick: number;
  /** effective sea / colors: the theme's while a fixed theme is on, else the user's */
  private lush: boolean;
  private colors: ReliefColors;
  private userLush: boolean;
  private userColors: ReliefColors;
  private userLook: ReliefLook | null = null;
  private style: ThemeStyle | null = null;
  private hemi: THREE.HemisphereLight | null = null;
  private cityLights: THREE.Points | null = null;
  private moon: NightMoon | null = null;
  private cityData: { lon: number; lat: number; pop: number }[] = [];
  private idRT!: THREE.WebGLRenderTarget;
  private uniforms = {
    uIdTex: { value: null as THREE.Texture | null },
    uIdSize: { value: new THREE.Vector2() },
    uExtent: { value: new THREE.Vector4() },
    uHover: { value: 0 },
    uHoverT: { value: 0 },
    uSelected: { value: 0 },
    uHoverColor: { value: new THREE.Color('#c99a4a') },
    uLakeTex: { value: null as THREE.Texture | null },
    uLakeColor: { value: new THREE.Color(LAKE_DEFAULT.paper) },
    /** lake number + 1 to highlight (feature mode), 0 = none */
    uLakeHL: { value: 0 },
    // contour lines (topographic theme): interval in m (0 = off), and the elevation scale to recover meters
    uContour: { value: 0 },
    uContourColor: { value: new THREE.Color('#8a5f3c') },
    uThick: { value: 0 },
    uVs: { value: 0.005 },
    // mastery tiers per prefecture id (0 none, 1 bronze, 2 silver, 3 gold, 4 diamond): the hover tint/outline takes the tier's
    // color, and with uTierAlways every tiered prefecture is tinted all the time
    uTier: { value: new Array<number>(48).fill(0) },
    uTierColors: { value: [new THREE.Color(), new THREE.Color(TIER_COLORS.bronze), new THREE.Color(RELIEF_SILVER), new THREE.Color(TIER_COLORS.gold), new THREE.Color(TIER_COLORS.diamond)] },
    uTierAlways: { value: 0 },
  };
  private tierLines = new Map<number, LineSegments2>();
  private lakeRT: THREE.WebGLRenderTarget | null = null;
  private lakeScene: THREE.Scene | null = null;
  private lakes: Lake[] = [];
  private lakeIds = new Uint16Array(0);
  // ---- feature mode (mountains / lakes instead of prefectures) ----
  private featureMode = false;
  private peaks: { m: Mountain; x: number; z: number }[] = [];
  private peakGrid = new Map<string, number[]>();
  private hoverFeature: Feature | null = null;
  private selectedFeature: Feature | null = null;
  private marker: THREE.Group | null = null;
  private terrainGeo!: THREE.BufferGeometry;
  private terrainElev!: Float32Array; // elevation (m) per terrain vertex
  private walls: THREE.Mesh | null = null;
  private coastRings: { ring: [number, number][]; flip: number }[] = [];
  private borderLines: THREE.LineSegments | null = null;
  // rivers (always shown on the main menu): projected paths, cut where they cross a lake
  private riverPaths: [number, number][][] = [];
  private riverLines: THREE.LineSegments | null = null;
  private riverMat: THREE.LineBasicMaterial | null = null;
  /** user switches (Main menu appearance): prefecture outlines, rivers and their opacity */
  private overlays = { outlines: true, rivers: true, riverOpacity: 0.6 };
  private riversLoading = false;
  private borderPaths: [number, number][][] = [];
  private borderMat: THREE.LineBasicMaterial | null = null;
  private outlineColor = new THREE.Color('#8a6526');
  private water: THREE.Mesh | null = null;
  private waterUniforms: Record<string, THREE.IUniform> | null = null;
  private floor: THREE.Mesh | null = null;
  private sun!: THREE.DirectionalLight;
  private hoverLines = new Map<number, LineSegments2>();
  private hoverLine: LineSegments2 | null = null;
  private hovered = 0;
  private hoverTarget = 0;
  private raf = 0;
  private disposed = false;
  private ready = false;
  private clock = new THREE.Clock();
  private pointer: { x: number; y: number; cx: number; cy: number } | null = null;
  private pointerDirty = false;
  private downAt: { x: number; y: number } | null = null;
  private flight: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number; dur: number; start: number; done?: () => void } | null = null;
  private flightTimer = 0;
  private prefPolys = new Map<number, Position[][][]>();
  private homeCam = new THREE.Vector3();
  private homeTarget = new THREE.Vector3();
  private idScene!: THREE.Scene;
  private idCam!: THREE.OrthographicCamera;
  private idRaster!: Uint8Array;

  constructor(private container: HTMLElement, private topo: NationalTopo, private opts: ReliefOptions) {
    this.vs = opts.exaggeration / 1000;
    this.thick = opts.thickness;
    this.lush = this.userLush = opts.lush;
    this.colors = this.userColors = opts.colors ?? { shelfKm: 0 };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x000000, 0);
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(24, 1, 20, 30000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
  }

  async init(): Promise<void> {
    const base = document.baseURI;
    const [meta, img, lakes] = await Promise.all([
      fetch(new URL('data/terrain/terrain.json', base)).then((r) => r.json() as Promise<TerrainMeta>),
      fetch(new URL('data/terrain/height.png', base))
        .then((r) => r.blob())
        .then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })),
      // lakes are scenery: without them the map still works
      loadWater().catch(() => [] as Lake[]),
    ]);
    if (this.disposed) return;
    this.meta = meta;
    this.decodeHeights(img);
    this.buildIdTexture();
    this.buildLakeTexture(lakes);
    const landMask = this.readLandMask();
    this.buildTerrain(landMask, this.readLakeMask());
    this.prepareCoast();
    this.buildWalls();
    this.prepareBorders();
    this.buildBorders();
    this.buildLights();
    this.buildFloor();
    this.applyLush();
    this.setLook(this.userLook ?? this.opts.look);
    this.applyLights();
    this.uniforms.uContour.value = this.style?.contours?.every ?? 0;
    if (this.style?.contours) this.uniforms.uContourColor.value.set(this.style.contours.color);
    this.applyCityLights();
    this.setupCamera();
    this.attachEvents();
    this.resize();
    this.ready = true;
    this.buildTierLines(); // tiers set before the terrain was ready
    this.applyMoon(); // needs the overview camera
    this.loadRiversIfWanted();
    this.loop();
    this.opts.onReady?.();
  }

  // ---------------------------------------------------------------- data
  private decodeHeights(img: ImageBitmap) {
    const { width: W, height: H } = this.meta;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, W, H).data;
    const h = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const has = px[i * 4 + 2] > 127;
      h[i] = has ? (px[i * 4] * 256 + px[i * 4 + 1]) / 4 - 500 : 0;
    }
    this.heights = h;
  }

  /** Elevation (m) at projected coordinates, bilinear. */
  elevation(x: number, y: number): number {
    const { x0, y0, res, width: W, height: H } = this.meta;
    const fx = (x - x0) / res - 0.5, fy = (y - y0) / res - 0.5;
    const i = Math.floor(fx), j = Math.floor(fy);
    if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return 0;
    const dx = fx - i, dy = fy - j, hh = this.heights;
    const a = hh[j * W + i], b = hh[j * W + i + 1], c = hh[(j + 1) * W + i], d = hh[(j + 1) * W + i + 1];
    return a * (1 - dx) * (1 - dy) + b * dx * (1 - dy) + c * (1 - dx) * dy + d * dx * dy;
  }
  surfaceY(x: number, y: number): number {
    return this.thick + Math.max(-100, this.elevation(x, y)) * this.vs;
  }
  private get waterY() {
    return this.thick * 0.55;
  }

  private projectRings(p: Position[][]): Position[][] {
    return p.map((ring) => ring.map((pt) => this.proj(pt as [number, number]) ?? [0, 0]));
  }

  // ---------------------------------------------------------------- ID texture (GPU, exact)
  private buildIdTexture() {
    const { x0, y0, x1, y1 } = this.meta;
    const W = ID_TEX_W;
    const H = Math.round((W * (y1 - y0)) / (x1 - x0));
    const scene = new THREE.Scene();
    const mat = (id: number) =>
      new THREE.ShaderMaterial({
        uniforms: { uId: { value: id } },
        vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform float uId; void main(){ gl_FragColor = vec4(uId/255.0, 1.0, 0.0, 1.0); }',
        side: THREE.DoubleSide,
      });
    for (const g of this.topo.objects.prefs.geometries) {
      const id = parseInt((g.properties as { pref: string }).pref, 10);
      const f = merge(this.topo, [g as any]) as MultiPolygon;
      const polys = f.coordinates.map((p) => this.projectRings(p));
      this.prefPolys.set(id, polys);
      const positions: number[] = [];
      for (const poly of polys) {
        const contour = poly[0].map(([x, y]) => new THREE.Vector2(x, -y));
        const holes = poly.slice(1).map((r) => r.map(([x, y]) => new THREE.Vector2(x, -y)));
        if (contour.length < 3) continue;
        const strip = (a: THREE.Vector2[]) => (a.length > 1 && a[0].equals(a[a.length - 1]) ? a.slice(0, -1) : a);
        const c2 = strip(contour), h2 = holes.map(strip);
        const tris = ShapeUtils.triangulateShape(c2, h2);
        const all = [...c2, ...h2.flat()];
        for (const t of tris) for (const k of t) positions.push(all[k].x, all[k].y, 0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      scene.add(new THREE.Mesh(geo, mat(id)));
    }
    const cam = new THREE.OrthographicCamera(x0, x1, -y0, -y1, -10, 10);
    const rt = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
    this.renderer.setRenderTarget(rt);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    this.renderer.setRenderTarget(null);
    this.idRT = rt;
    this.idScene = scene;
    this.idCam = cam;
    this.uniforms.uIdTex.value = rt.texture;
    this.uniforms.uIdSize.value.set(W, H);
    this.uniforms.uExtent.value.set(x0, y0, x1, y1);
  }

  // ---------------------------------------------------------------- lakes (GPU mask in the ID texture's frame)
  /**
   * Lakes are drawn by the terrain shader from a mask texture (green = lake), so they lie exactly on the surface
   * at every exaggeration. Lakes outside every prefecture shape (琵琶湖 …) are otherwise holes in the land: the
   * terrain mesh is extended over them (see buildTerrain) and the shader keeps those pixels as water.
   */
  private buildLakeTexture(lakes: Lake[]) {
    const { x0, y0, x1, y1 } = this.meta;
    const W = ID_TEX_W;
    const H = Math.round((W * (y1 - y0)) / (x1 - x0));
    this.lakes = lakes;
    const scene = new THREE.Scene();
    // green = lake (the shader's mask); red + 256·blue = the lake's number + 1 (for picking / highlighting)
    const mat = new THREE.ShaderMaterial({
      vertexShader: 'attribute float aId; varying float vId; void main(){ vId = aId; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying float vId; void main(){ float id = floor(vId + 0.5); gl_FragColor = vec4(mod(id, 256.0) / 255.0, 1.0, floor(id / 256.0) / 255.0, 1.0); }',
      side: THREE.DoubleSide,
    });
    const positions: number[] = [];
    const ids: number[] = [];
    const strip = (a: THREE.Vector2[]) => (a.length > 1 && a[0].equals(a[a.length - 1]) ? a.slice(0, -1) : a);
    lakes.forEach((l, li) => {
      const rings = this.projectRings(l.geometry.coordinates);
      const contour = strip(rings[0].map(([x, y]) => new THREE.Vector2(x, -y)));
      if (contour.length < 3) return;
      const holes = rings.slice(1).map((r) => strip(r.map(([x, y]) => new THREE.Vector2(x, -y))));
      const tris = ShapeUtils.triangulateShape(contour, holes);
      const all = [...contour, ...holes.flat()];
      for (const t of tris)
        for (const k of t) {
          positions.push(all[k].x, all[k].y, 0);
          ids.push(li + 1);
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('aId', new THREE.Float32BufferAttribute(ids, 1));
    scene.add(new THREE.Mesh(geo, mat));
    const rt = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
    this.renderer.setRenderTarget(rt);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(scene, this.idCam);
    this.renderer.setRenderTarget(null);
    this.lakeRT = rt;
    this.lakeScene = scene;
    this.uniforms.uLakeTex.value = rt.texture;
  }

  /**
   * CPU lake raster at terrain resolution (lake number + 1, 0 = none): the terrain mesh also covers lakes that
   * aren't land, and the feature picker finds the lake under the cursor. Returns the 0/1 mask.
   */
  private readLakeMask(): Uint8Array {
    const { width: W, height: H } = this.meta;
    const out = new Uint8Array(W * H);
    this.lakeIds = new Uint16Array(W * H);
    if (!this.lakeScene) return out;
    const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
    this.renderer.setRenderTarget(rt);
    this.renderer.clear();
    this.renderer.render(this.lakeScene, this.idCam);
    const buf = new Uint8Array(W * H * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    this.renderer.setRenderTarget(null);
    rt.dispose();
    for (let j = 0; j < H; j++) {
      const src = (H - 1 - j) * W;
      for (let i = 0; i < W; i++) {
        const k = (src + i) * 4;
        if (buf[k + 1] === 0) continue;
        out[j * W + i] = 1;
        this.lakeIds[j * W + i] = buf[k] + buf[k + 2] * 256;
      }
    }
    return out;
  }

  /** CPU prefecture-id raster at terrain resolution (for masks, picking and the coast-distance field). */
  private readLandMask(): Uint8Array {
    const { width: W, height: H } = this.meta;
    const rt = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
    this.renderer.setRenderTarget(rt);
    this.renderer.clear();
    this.renderer.render(this.idScene, this.idCam);
    const buf = new Uint8Array(W * H * 4);
    this.renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
    this.renderer.setRenderTarget(null);
    rt.dispose();
    const ids = new Uint8Array(W * H);
    for (let j = 0; j < H; j++) {
      const src = (H - 1 - j) * W;
      for (let i = 0; i < W; i++) ids[j * W + i] = buf[(src + i) * 4 + 1] > 0 ? buf[(src + i) * 4] : 0;
    }
    this.idRaster = ids;
    return ids;
  }

  // ---------------------------------------------------------------- terrain
  private buildTerrain(mask: Uint8Array, lakeMask: Uint8Array) {
    const { x0, y0, res, width: W, height: H } = this.meta;
    // dilate land (and lakes) by 2 px so the shader (not the mesh) defines the coastline and the shores
    const near = new Uint8Array(W * H);
    const R = 2;
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        if (!mask[j * W + i] && !lakeMask[j * W + i]) continue;
        for (let dj = -R; dj <= R; dj++) {
          const jj = j + dj;
          if (jj < 0 || jj >= H) continue;
          for (let di = -R; di <= R; di++) {
            const ii = i + di;
            if (ii >= 0 && ii < W) near[jj * W + ii] = 1;
          }
        }
      }
    const index = new Int32Array(W * H).fill(-1);
    const pos: number[] = [];
    const elev: number[] = [];
    let n = 0;
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        if (!near[j * W + i]) continue;
        const h = this.heights[j * W + i];
        index[j * W + i] = n++;
        pos.push(x0 + (i + 0.5) * res, 0, y0 + (j + 0.5) * res);
        elev.push(h);
      }
    const idx: number[] = [];
    for (let j = 0; j < H - 1; j++)
      for (let i = 0; i < W - 1; i++) {
        const a = index[j * W + i], b = index[j * W + i + 1], c = index[(j + 1) * W + i], d = index[(j + 1) * W + i + 1];
        if (a < 0 || b < 0 || c < 0 || d < 0) continue;
        idx.push(a, c, b, b, c, d);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    geo.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    this.terrainGeo = geo;
    this.terrainElev = new Float32Array(elev);
    this.updateTerrainHeights();
    this.updateTerrainColors();

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vXZ;\nvarying float vYw;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvXZ = (modelMatrix * vec4(transformed,1.0)).xz;\nvYw = (modelMatrix * vec4(transformed,1.0)).y;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec2 vXZ;
varying float vYw;
uniform float uContour; uniform vec3 uContourColor; uniform float uThick; uniform float uVs;
uniform sampler2D uIdTex; uniform vec2 uIdSize; uniform vec4 uExtent;
uniform float uHover; uniform float uHoverT; uniform float uSelected; uniform vec3 uHoverColor;
uniform float uTier[48]; uniform vec3 uTierColors[5]; uniform float uTierAlways;
uniform sampler2D uLakeTex; uniform vec3 uLakeColor; uniform float uLakeHL;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
vec2 idUv = vec2((vXZ.x - uExtent.x) / (uExtent.z - uExtent.x), 1.0 - (vXZ.y - uExtent.y) / (uExtent.w - uExtent.y));
float lake = texture2D(uLakeTex, idUv).g;
if (texture2D(uIdTex, idUv).g < 0.5 && lake < 0.5) discard;
float pid = floor(texelFetch(uIdTex, ivec2(idUv * uIdSize), 0).r * 255.0 + 0.5);
int tierI = (pid > 0.5 && pid < 47.5) ? int(uTier[int(pid + 0.5)] + 0.5) : 0;
if (uTierAlways > 0.5 && tierI > 0) diffuseColor.rgb = mix(diffuseColor.rgb, uTierColors[tierI], 0.5);
// hover: a tiered prefecture glows in its tier's color; any other one just darkens
if (abs(pid - uHover) < 0.5) {
  if (tierI > 0) diffuseColor.rgb = mix(diffuseColor.rgb, uTierColors[tierI] * 1.12, 0.68 * uHoverT);
  else diffuseColor.rgb *= 1.0 - 0.28 * uHoverT;
}
// contour lines (topographic theme): thin lines every uContour m, a stronger index line every 5th
if (uContour > 0.0) {
  float em = (vYw - uThick) / max(uVs, 1e-6);
  if (em > 4.0) {
    float f1 = em / uContour, f5 = em / (uContour * 5.0);
    float w1 = fwidth(f1), w5 = fwidth(f5);
    float l1 = 1.0 - smoothstep(0.0, w1 * 1.2, abs(fract(f1 + 0.5) - 0.5));
    float l5 = 1.0 - smoothstep(0.0, w5 * 1.8, abs(fract(f5 + 0.5) - 0.5));
    // lines closer together than a few pixels fade out (no brown haze when zoomed out; detail appears zooming in)
    l1 *= 1.0 - smoothstep(0.12, 0.28, w1);
    l5 *= 1.0 - smoothstep(0.12, 0.28, w5);
    diffuseColor.rgb = mix(diffuseColor.rgb, uContourColor, max(l1 * 0.35, l5 * 0.65));
  }
}
// lakes: their own color over the terrain (soft shore from the filtered mask), never tinted by hover
vec3 lakeCol = uLakeColor;
if (uLakeHL > 0.5) {
  vec4 lt = texelFetch(uLakeTex, ivec2(idUv * uIdSize), 0);
  if (lt.g > 0.5 && abs(floor(lt.r * 255.0 + 0.5) + floor(lt.b * 255.0 + 0.5) * 256.0 - uLakeHL) < 0.5) lakeCol = mix(uLakeColor, uHoverColor, 0.55);
}
diffuseColor.rgb = mix(diffuseColor.rgb, lakeCol, smoothstep(0.25, 0.75, lake));`
        );
    };
    const meshObj = new THREE.Mesh(geo, mat);
    meshObj.castShadow = true;
    meshObj.receiveShadow = true;
    this.scene.add(meshObj);
  }

  private updateTerrainHeights() {
    const p = this.terrainGeo.getAttribute('position') as THREE.BufferAttribute;
    const e = this.terrainElev;
    for (let i = 0; i < e.length; i++) p.setY(i, this.thick + Math.max(-100, e[i]) * this.vs);
    this.uniforms.uThick.value = this.thick;
    this.uniforms.uVs.value = this.vs;
    p.needsUpdate = true;
    this.terrainGeo.computeVertexNormals();
    this.terrainGeo.computeBoundingSphere();
  }

  private updateTerrainColors() {
    const c = this.terrainGeo.getAttribute('color') as THREE.BufferAttribute;
    const tint = new THREE.Color();
    const pal = this.style ? this.style.stops.map((s) => new THREE.Color(s)) : landPalette(this.lush ? LUSH_STOP_COLORS : STOP_COLORS, this.colors.land);
    for (let i = 0; i < this.terrainElev.length; i++) {
      hypsometric(this.terrainElev[i], tint, pal);
      c.setXYZ(i, tint.r, tint.g, tint.b);
    }
    c.needsUpdate = true;
  }

  // ---------------------------------------------------------------- walls (coastline cut)
  private prepareCoast() {
    const land = merge(this.topo, this.topo.objects.prefs.geometries as any) as MultiPolygon;
    for (const poly of land.coordinates)
      for (const ringLL of poly) {
        const ring = ringLL.map((p) => this.proj(p as [number, number])!) as [number, number][];
        if (ring.length < 4) continue;
        // skip walls for specks smaller than ~1.5 km² (they still appear on the surface via the land mask)
        if (Math.abs(ringArea(ring)) < 1.5) continue;
        const [ax, ay] = ring[0], [bx, by] = ring[1];
        const nx = by - ay, ny = -(bx - ax);
        const L = Math.hypot(nx, ny) || 1;
        const probe: [number, number] = [(ax + bx) / 2 + (nx / L) * 0.01, (ay + by) / 2 + (ny / L) * 0.01];
        this.coastRings.push({ ring, flip: pointInRing(probe, ring) ? -1 : 1 });
      }
  }

  private buildWalls() {
    if (this.walls) {
      this.scene.remove(this.walls);
      this.walls.geometry.dispose();
      (this.walls.material as THREE.Material).dispose();
    }
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const lush = this.lush;
    // Lush: dark cliffs that shade into the sea color at the waterline (no light rim between land and water)
    const top = new THREE.Color(lush ? '#4a4c35' : '#cdbf9f'), mid = new THREE.Color(lush ? '#2a4a50' : '#e4d9c2'), bot = new THREE.Color(lush ? '#24505e' : '#efe7d6');
    if (this.style) {
      top.set(this.style.walls[0]);
      mid.set(this.style.walls[1]);
      bot.set(this.style.walls[2]);
    } else if (this.colors.side) {
      // custom side color at the top edge; lower down it shades into the sea (Lush) or lightens (paper table)
      top.set(this.colors.side);
      const toward = lush ? new THREE.Color(this.colors.ocean ?? DEFAULT_OCEAN).multiplyScalar(0.7) : new THREE.Color('#ffffff');
      mid.copy(top).lerp(toward, lush ? 0.45 : 0.3);
      bot.copy(top).lerp(toward, lush ? 0.8 : 0.5);
    }
    const T = this.thick;
    const m = T * 0.62;
    for (const { ring, flip } of this.coastRings) {
      for (let i = 0; i < ring.length - 1; i++) {
        const [x1, z1] = ring[i], [x2, z2] = ring[i + 1];
        const sx = (z2 - z1) * flip, sz = -(x2 - x1) * flip;
        const sl = Math.hypot(sx, sz) || 1;
        const n1 = sx / sl, n3 = sz / sl;
        const t1 = Math.max(T, this.surfaceY(x1, z1)), t2 = Math.max(T, this.surfaceY(x2, z2));
        const quads: [number, number, THREE.Color, THREE.Color][] = [
          [0, m, bot, mid],
          [m, -1, mid, top],
        ];
        for (const [ya, yb, ca, cb] of quads) {
          const yb1 = yb < 0 ? t1 : yb, yb2 = yb < 0 ? t2 : yb;
          pos.push(x1, ya, z1, x2, ya, z2, x2, yb2, z2, x1, ya, z1, x2, yb2, z2, x1, yb1, z1);
          for (let k = 0; k < 6; k++) nor.push(n1, 0, n3);
          for (const c of [ca, ca, cb, ca, cb, cb]) col.push(c.r, c.g, c.b);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const walls = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide }));
    walls.castShadow = true;
    walls.receiveShadow = true;
    this.scene.add(walls);
    this.walls = walls;
  }

  // ---------------------------------------------------------------- borders
  private densify(lineLL: Position[]): [number, number][] {
    const pts = lineLL.map((p) => this.proj(p as [number, number])!);
    const dense: [number, number][] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 1.0));
      for (let k = 0; k < n; k++) dense.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
    }
    dense.push(pts[pts.length - 1] as [number, number]);
    return dense;
  }
  private drapePaths(paths: [number, number][][], lift: number): Float32Array {
    let n = 0;
    for (const p of paths) n += Math.max(0, p.length - 1);
    const out = new Float32Array(n * 6);
    let o = 0;
    for (const p of paths)
      for (let i = 0; i < p.length - 1; i++) {
        const [ax, ay] = p[i], [bx, by] = p[i + 1];
        out[o++] = ax;
        out[o++] = this.surfaceY(ax, ay) + lift;
        out[o++] = ay;
        out[o++] = bx;
        out[o++] = this.surfaceY(bx, by) + lift;
        out[o++] = by;
      }
    return out;
  }

  private prepareBorders() {
    const borders = mesh(this.topo, this.topo.objects.prefs as any, (a, b) => a !== b);
    this.borderPaths = borders.coordinates.map((l) => this.densify(l));
  }

  // ---------------------------------------------------------------- rivers
  /** Main menu appearance switches: prefecture outlines, rivers (on/off) and the rivers' opacity. */
  setOverlays(o: { outlines: boolean; rivers: boolean; riverOpacity: number }) {
    this.overlays = { ...o };
    this.applyBorderOpacity();
    this.applyRiverLook();
    this.loadRiversIfWanted();
  }

  /** rivers are scenery and a large file: fetched only when shown, drawn once they arrive without holding up the map */
  private loadRiversIfWanted() {
    if (!this.ready || !this.overlays.rivers || this.riverPaths.length || this.riversLoading) return;
    this.riversLoading = true;
    loadRivers()
      .then((r) => !this.disposed && this.prepareRivers(r))
      .catch((e) => console.warn('Kyōchi: rivers not shown', e))
      .finally(() => (this.riversLoading = false));
  }

  private applyRiverLook() {
    if (this.riverMat) this.riverMat.opacity = Math.max(0.05, Math.min(1, this.overlays.riverOpacity));
    if (this.riverLines) this.riverLines.visible = this.overlays.rivers;
  }

  /** The rivers long enough to read on the overview (≥ 25 km), projected and split where they enter a lake. */
  private prepareRivers(rivers: River[]) {
    const { x0, y0, res, width: W, height: H } = this.meta;
    const inLake = (x: number, y: number) => {
      const i = Math.floor((x - x0) / res), j = Math.floor((y - y0) / res);
      return i >= 0 && j >= 0 && i < W && j < H && this.lakeIds[j * W + i] > 0;
    };
    const paths: [number, number][][] = [];
    for (const r of rivers) {
      if (r.km < 25) continue;
      for (const line of r.geometry.coordinates) {
        let cur: [number, number][] = [];
        for (const [x, y] of this.densify(line)) {
          if (inLake(x, y)) {
            if (cur.length > 1) paths.push(cur);
            cur = [];
          } else cur.push([x, y]);
        }
        if (cur.length > 1) paths.push(cur);
      }
    }
    this.riverPaths = paths;
    this.buildRivers();
  }

  private buildRivers() {
    if (!this.riverPaths.length) return;
    if (!this.riverMat) this.riverMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.6, depthWrite: false });
    this.applyRiverColor();
    if (this.riverLines) {
      this.scene.remove(this.riverLines);
      this.riverLines.geometry.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.drapePaths(this.riverPaths, 0.3), 3));
    const lines = new THREE.LineSegments(geo, this.riverMat);
    lines.renderOrder = 1;
    this.scene.add(lines);
    this.riverLines = lines;
    this.applyRiverLook();
  }

  /** rivers take the lake color, deepened toward a river blue so a 1px line still reads on the land */
  private riverDeep = new THREE.Color('#2f6f99');
  private applyRiverColor() {
    this.riverMat?.color.copy(this.uniforms.uLakeColor.value).lerp(this.riverDeep, 0.6);
  }

  private buildBorders() {
    if (!this.borderMat) this.borderMat = new THREE.LineBasicMaterial({ color: '#5e5344', transparent: true, opacity: DEFAULT_BORDER_OPACITY, depthWrite: false });
    if (this.borderLines) {
      this.scene.remove(this.borderLines);
      this.borderLines.geometry.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.drapePaths(this.borderPaths, 0.35), 3));
    const lines = new THREE.LineSegments(geo, this.borderMat);
    lines.renderOrder = 2;
    this.scene.add(lines);
    this.borderLines = lines;
    this.applyBorderOpacity();
  }

  /** A prefecture's outline draped on the terrain (lift = height above the surface). */
  private outlinePositions(id: number, lift: number): Float32Array {
    const g = this.topo.objects.prefs.geometries.find((x) => parseInt((x.properties as { pref: string }).pref, 10) === id)!;
    const f = merge(this.topo, [g as any]) as MultiPolygon | Polygon;
    const rings: Position[][] = f.type === 'Polygon' ? f.coordinates : f.coordinates.flat();
    return this.drapePaths(rings.map((r) => this.densify(r)), lift);
  }

  /** A thick outline (width in screen pixels; plain WebGL lines are always 1px). */
  private fatOutline(id: number, lift: number, color: THREE.Color, width: number, opacity: number): LineSegments2 {
    const geo = new LineSegmentsGeometry();
    geo.setPositions(this.outlinePositions(id, lift));
    const mat = new LineMaterial({ color: color.getHex(), linewidth: width, transparent: true, opacity, depthWrite: false });
    const size = this.renderer.getSize(new THREE.Vector2());
    mat.resolution.set(size.x, size.y);
    return new LineSegments2(geo, mat);
  }

  /** hover outline color: the prefecture's tier color if it has one, else the theme outline as before (1 px) */
  private lineColor(id: number): THREE.Color {
    const tier = Math.round(this.uniforms.uTier.value[id] ?? 0);
    return tier > 0 ? this.tierLineColor(tier) : this.outlineColor;
  }
  /** tier outlines: the tier color a little darker, so the edge reads against its own tint */
  private tierLineCols = [1, 2, 3, 4].map(() => new THREE.Color());
  private tierLineColor(tier: number): THREE.Color {
    return this.tierLineCols[tier - 1].copy(this.uniforms.uTierColors.value[tier]).multiplyScalar(0.8);
  }
  private lineWidth(id: number): number {
    return (this.uniforms.uTier.value[id] ?? 0) > 0 ? 2.6 : 1;
  }

  private outlineFor(id: number): LineSegments2 {
    let l = this.hoverLines.get(id);
    if (l) {
      l.material.color.copy(this.lineColor(id));
      l.material.linewidth = this.lineWidth(id);
      return l;
    }
    l = this.fatOutline(id, 0.6, this.lineColor(id), this.lineWidth(id), 0);
    l.renderOrder = 3;
    this.hoverLines.set(id, l);
    this.scene.add(l);
    return l;
  }

  private clearOutlines() {
    for (const l of this.hoverLines.values()) {
      this.scene.remove(l);
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    this.hoverLines.clear();
    this.hoverLine = null;
    this.hovered = 0;
    this.uniforms.uHover.value = 0;
    this.uniforms.uHoverT.value = 0;
    this.buildTierLines();
  }

  /** Always-on outlines of the tiered prefectures (only while "always show tiers" is on). */
  private buildTierLines() {
    for (const l of this.tierLines.values()) {
      this.scene.remove(l);
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    this.tierLines.clear();
    if (!this.ready || this.uniforms.uTierAlways.value < 0.5) return;
    this.uniforms.uTier.value.forEach((tier, id) => {
      if (!tier) return;
      const l = this.fatOutline(id, 0.5, this.tierLineColor(tier), 2, 0.95);
      l.renderOrder = 2;
      this.tierLines.set(id, l);
      this.scene.add(l);
    });
  }

  /**
   * Mastery tier of each prefecture ('01'…'47' → 0 none … 4 diamond) and whether to show them all the time; the hovered
   * prefecture always takes its tier's color.
   */
  setTiers(tiers: Record<string, number>, always: boolean) {
    const next = new Array<number>(48).fill(0);
    for (const [code, tier] of Object.entries(tiers)) {
      const id = parseInt(code, 10);
      if (id > 0 && id < 48) next[id] = tier;
    }
    const a = always ? 1 : 0;
    const cur = this.uniforms.uTier.value;
    if (a === this.uniforms.uTierAlways.value && next.every((v, i) => v === cur[i])) return;
    this.uniforms.uTier.value = next;
    this.uniforms.uTierAlways.value = a;
    if (this.hoverLine && this.hovered) {
      this.hoverLine.material.color.copy(this.lineColor(this.hovered));
      this.hoverLine.material.linewidth = this.lineWidth(this.hovered);
    }
    this.buildTierLines();
  }

  // ---------------------------------------------------------------- lights, floor
  private buildLights() {
    this.hemi = new THREE.HemisphereLight('#fffaf0', '#d9cfbd', 1.25);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight('#fff4e2', 2.4);
    sun.position.set(-900, 1400, -700); // from the north-west, like a classic hillshade
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const s = sun.shadow.camera as THREE.OrthographicCamera;
    s.left = -1900;
    s.right = 1900;
    s.top = 1900;
    s.bottom = -1900;
    s.near = 100;
    s.far = 5000;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.6;
    sun.shadow.radius = 4;
    sun.target.position.set(0, 0, 0);
    this.scene.add(sun, sun.target);
    this.sun = sun;
  }

  private buildFloor() {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), new THREE.ShadowMaterial({ color: '#4a3f30', opacity: 0.16 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.floor = floor;
  }

  // ---------------------------------------------------------------- live settings
  /** Live color changes from the theme (no rebuild needed). */
  setLook(look: ReliefLook) {
    this.userLook = look;
    if (this.style) look = { ...look, hover: this.style.hover, border: this.style.border };
    this.uniforms.uHoverColor.value.set(look.hover);
    this.marker?.children.forEach((c) => ((c as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(look.hover));
    // plain (untiered) hover outline: a soft dark gray rather than black (lighter on the night map, where it would vanish)
    this.outlineColor.set(this.style?.cityLights ? '#8d9099' : '#5f6368');
    for (const [id, l] of this.hoverLines) l.material.color.copy(this.lineColor(id));
    if (this.borderMat) this.borderMat.color.set(look.border);
  }

  /** Change island thickness and/or terrain exaggeration in place (independent of each other). */
  setRelief(exaggeration: number, thickness: number) {
    if (!this.ready) {
      this.vs = exaggeration / 1000;
      this.thick = thickness;
      return;
    }
    if (exaggeration / 1000 === this.vs && thickness === this.thick) return;
    const dT = thickness - this.thick;
    this.vs = exaggeration / 1000;
    this.thick = thickness;
    this.updateTerrainHeights();
    this.buildWalls();
    this.buildBorders();
    this.buildRivers();
    this.clearOutlines();
    if (this.cityLights) this.setCityData(this.cityData); // they sit on the (now higher/lower) surface
    if (this.water) this.water.position.y = this.waterY;
    this.updateFeatureLook(); // the marker sits on the (now higher/lower) surface
    // keep the camera's relation to the surface
    this.controls.target.y += dT;
    this.camera.position.y += dT;
    this.homeTarget.y = this.thick;
  }

  /** Lush Menu on/off: greener terrain + animated ocean across the whole background. */
  setLush(on: boolean) {
    this.userLush = on;
    if (this.style || on === this.lush) return;
    this.lush = on;
    if (this.ready) this.applyLush(true);
  }

  private applyLush(recolor = false) {
    if (recolor) {
      this.updateTerrainColors();
      this.buildWalls();
    }
    if (this.lush) {
      if (!this.water) this.buildWater();
      this.water!.visible = true;
      if (this.floor) this.floor.visible = false;
    } else {
      if (this.water) this.water.visible = false;
      if (this.floor) this.floor.visible = true;
    }
    this.applySkyAndWater();
  }

  /** Sky (clear color) and the Lush sea's colors, from the user's color settings. */
  private applySkyAndWater() {
    const c = this.colors;
    if (this.lush) this.renderer.setClearColor(c.sky ?? OCEAN_HORIZON, 1);
    else if (c.sky) this.renderer.setClearColor(c.sky, 1);
    else this.renderer.setClearColor(0x000000, 0); // the page shows through (paper + ambient light)
    this.uniforms.uLakeColor.value.set(c.lake ?? LAKE_DEFAULT[this.lush ? 'lush' : 'paper']);
    this.applyRiverColor();
    const u = this.waterUniforms;
    if (u) {
      (u.uDeep.value as THREE.Color).set(c.ocean ?? DEFAULT_OCEAN);
      (u.uHorizon.value as THREE.Color).set(c.sky ?? OCEAN_HORIZON);
      (u.uShallow.value as THREE.Color).set(c.shallow ?? DEFAULT_SHALLOW);
      u.uShelf.value = c.shelfKm;
      u.uSheen.value = this.style?.sheen ?? 0.2;
    }
  }

  /**
   * Main-menu theme with fixed colors (night, topographic), or null for the themes that follow the
   * user's colors (paper / lush). Applied live: palette, sea, walls, sky, lights, borders, contours, lights.
   */
  setTheme(style: ThemeStyle | null) {
    this.style = style;
    this.lush = style ? style.sea : this.userLush;
    this.colors = style ? style.colors : this.userColors;
    if (this.userLook) this.setLook(this.userLook);
    if (!this.ready) return;
    this.applyLush(true);
    this.applyBorderOpacity();
    this.applyLights();
    this.uniforms.uContour.value = style?.contours?.every ?? 0;
    if (style?.contours) this.uniforms.uContourColor.value.set(style.contours.color);
    this.applyCityLights();
    this.applyMoon();
  }

  /** the night theme's moon (a 3D object in the sky) */
  private applyMoon() {
    if (!this.style?.moon) {
      if (this.moon) this.moon.group.visible = false;
      return;
    }
    if (!this.moon) {
      this.moon = new NightMoon();
      this.scene.add(this.moon.group);
    }
    this.aimMoon();
    this.moon.group.visible = true;
  }
  /** high in the overview, in the empty sky between the title and the islands */
  private aimMoon() {
    this.moon?.aim(this.homeCam, this.homeTarget, this.homePortrait ? 0.1 : 0.22);
  }

  private applyLights() {
    const l = this.style?.light ?? { sky: '#fffaf0', ground: '#d9cfbd', hemi: 1.25, sun: '#fff4e2', sunI: 2.4, exposure: 1.05 };
    if (this.hemi) {
      this.hemi.color.set(l.sky);
      this.hemi.groundColor.set(l.ground);
      this.hemi.intensity = l.hemi;
    }
    if (this.sun) {
      this.sun.color.set(l.sun);
      this.sun.intensity = l.sunI;
    }
    this.renderer.toneMappingExposure = l.exposure;
    if (this.floor) ((this.floor.material as THREE.ShadowMaterial).opacity = this.style?.floorShadow ?? 0.16);
  }

  /** Places that light up in the night theme (municipality label points with their population). */
  setCityData(points: { lon: number; lat: number; pop: number }[]) {
    this.cityData = points;
    if (this.cityLights) {
      this.scene.remove(this.cityLights);
      this.cityLights.geometry.dispose();
      (this.cityLights.material as THREE.Material).dispose();
      this.cityLights = null;
    }
    if (this.ready) this.applyCityLights();
  }

  private applyCityLights() {
    const color = this.style?.cityLights;
    if (!color) {
      if (this.cityLights) this.cityLights.visible = false;
      return;
    }
    if (!this.cityLights && this.cityData.length) this.buildCityLights();
    if (!this.cityLights) return;
    ((this.cityLights.material as THREE.ShaderMaterial).uniforms.uColor.value as THREE.Color).set(color);
    this.cityLights.visible = true;
  }

  /** One soft glowing point per place, sized and brightened by population (log scale), resting on the terrain. */
  private buildCityLights() {
    const pos: number[] = [], size: number[] = [], bright: number[] = [];
    const lo = Math.log(500), hi = Math.log(3_800_000);
    for (const c of this.cityData) {
      const xy = this.proj([c.lon, c.lat]);
      if (!xy) continue;
      const t = Math.max(0, Math.min(1, (Math.log(Math.max(500, c.pop)) - lo) / (hi - lo)));
      pos.push(xy[0], this.surfaceY(xy[0], xy[1]) + 1.5, xy[1]);
      size.push(4 + 22 * t * t);
      bright.push(0.35 + 0.65 * t);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
    geo.setAttribute('aBright', new THREE.Float32BufferAttribute(bright, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#ffd38a') }, uScale: { value: this.renderer.getPixelRatio() } },
      vertexShader: `
        attribute float aSize; attribute float aBright; uniform float uScale;
        varying float vB;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = min(90.0, aSize * uScale * (2600.0 / -mv.z));
          gl_Position = projectionMatrix * mv;
          vB = aBright;
        }`,
      fragmentShader: `
        uniform vec3 uColor; varying float vB;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          if (r > 1.0) discard;
          // bright core + soft halo
          float a = (exp(-r * r * 9.0) + 0.35 * exp(-r * r * 2.5)) * vB;
          gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.97, 0.9), exp(-r * r * 20.0) * 0.6) * a, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const pts = new THREE.Points(geo, mat);
    pts.renderOrder = 4;
    pts.frustumCulled = false;
    this.scene.add(pts);
    this.cityLights = pts;
  }

  /** Prefecture outlines' opacity from the user's setting (0 hides them entirely). */
  private applyBorderOpacity() {
    const o = Math.max(0, Math.min(1, this.colors.borderOpacity ?? DEFAULT_BORDER_OPACITY));
    if (this.borderMat) this.borderMat.opacity = o;
    if (this.borderLines) this.borderLines.visible = o > 0 && this.overlays.outlines;
  }

  /** Live color changes from Settings → Main menu appearance. */
  setColors(colors: ReliefColors) {
    this.userColors = colors;
    if (this.style) return; // a fixed theme's colors win
    const prev = this.colors;
    this.colors = colors;
    this.applyBorderOpacity();
    if (!this.ready) return;
    if (prev.land !== colors.land) this.updateTerrainColors();
    if (prev.side !== colors.side || (colors.side && prev.ocean !== colors.ocean)) this.buildWalls();
    this.applySkyAndWater();
  }

  /**
   * Lush Menu ocean: one plane at sea level that covers the entire view, so the archipelago sits in a continuous
   * sea. Coast distance comes from a coarse distance field (2 km cells) computed once from the land mask; the
   * shader darkens the water slightly at the coast (no light halo), adds slowly moving ripples/subdued reflections and fades into the horizon
   * color (which is also the clear color), so there is no visible edge.
   */
  private buildWater() {
    const { x0, y0, width: W, height: H, res } = this.meta;
    const cell = 2;
    const dw = Math.ceil(W / cell), dh = Math.ceil(H / cell);
    // exact Euclidean distance to the nearest land cell (Felzenszwalb–Huttenlocher), so bands of equal distance —
    // the optional coastal-water color — follow the coastline smoothly instead of forming octagons
    const INF = 1e12;
    const dist = new Float32Array(dw * dh).fill(INF);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) if (this.idRaster[j * W + i]) dist[Math.floor(j / cell) * dw + Math.floor(i / cell)] = 0;
    edt2d(dist, dw, dh);
    for (let k = 0; k < dist.length; k++) dist[k] = Math.sqrt(dist[k]);
    const kmPerCell = cell * res;
    const data = new Uint8Array(dw * dh);
    for (let k = 0; k < data.length; k++) data[k] = Math.min(255, Math.round((dist[k] * kmPerCell) / 2));
    const tex = new THREE.DataTexture(data, dw, dh, THREE.RedFormat, THREE.UnsignedByteType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.flipY = false;
    tex.needsUpdate = true;

    const size = 60000; // far beyond the camera's reach: the sea fills the whole background
    const geo = new THREE.PlaneGeometry(size, size, 1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate(x0 + (W * res) / 2, 0, y0 + (H * res) / 2);
    this.waterUniforms = {
      uTime: { value: 0 },
      uDist: { value: tex },
      uExtent: { value: new THREE.Vector4(x0, y0, x0 + dw * cell * res, y0 + dh * cell * res) },
      uSun: { value: new THREE.Vector3(-0.5, 0.75, -0.4).normalize() },
      uDeep: { value: new THREE.Color(this.colors.ocean ?? DEFAULT_OCEAN) },
      uHorizon: { value: new THREE.Color(this.colors.sky ?? OCEAN_HORIZON) },
      uShallow: { value: new THREE.Color(this.colors.shallow ?? DEFAULT_SHALLOW) },
      uShelf: { value: this.colors.shelfKm },
      uSheen: { value: this.style?.sheen ?? 0.2 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.waterUniforms,
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `
        uniform float uTime; uniform sampler2D uDist; uniform vec4 uExtent; uniform vec3 uSun;
        uniform vec3 uDeep; uniform vec3 uHorizon; uniform vec3 uShallow; uniform float uShelf; uniform float uSheen;
        varying vec3 vWorld;
        float wave(vec2 p, vec2 dir, float freq, float speed) { return sin(dot(p, dir) * freq + uTime * speed); }
        void main() {
          vec2 uv = (vWorld.xz - uExtent.xy) / (uExtent.zw - uExtent.xy);
          float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          float dkm = mix(510.0, texture2D(uDist, uv).r * 510.0, inside);
          vec2 p = vWorld.xz;
          float r1 = wave(p, normalize(vec2(0.8, 0.6)), 0.43, 0.9);
          float r2 = wave(p, normalize(vec2(-0.35, 0.94)), 0.61, 1.25);
          float r3 = wave(p, normalize(vec2(0.97, -0.25)), 0.29, 0.7);
          float sw = wave(p, normalize(vec2(-0.6, -0.8)), 0.05, 0.35);
          float camD = length(cameraPosition - vWorld);
          vec3 v = normalize(cameraPosition - vWorld);
          // ripples fade with distance and at grazing angles (no moire / striping)
          float ra = 0.018 * smoothstep(2600.0, 700.0, camD) * smoothstep(0.05, 0.35, v.y);
          vec3 n = normalize(vec3(ra * (r1 + 0.7 * r2) + 0.008 * sw, 1.0, ra * (r3 - 0.6 * r2) + 0.008 * sw));
          float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
          float spec = pow(max(dot(reflect(-uSun, n), v), 0.0), 90.0);
          // open-sea color, gently deepening offshore. No bright shallow shelf or surf line at the coast
          // (they read as a glow around the land); the water right at the coast is slightly darker instead,
          // matching the shaded cliff walls.
          vec3 col = mix(uDeep, uDeep * 0.92, smoothstep(80.0, 400.0, dkm) * 0.5);
          col *= mix(0.86, 1.0, smoothstep(0.0, 12.0, dkm));
          // optional coastal water: its own color near the land, blending into the open sea over uShelf km
          if (uShelf > 0.0) col = mix(uShallow, col, smoothstep(0.0, uShelf, dkm));
          col *= 0.96 + 0.04 * sin(p.x * 0.012 + p.y * 0.009 + uTime * 0.15);
          // reflections: sky sheen and sun glints, toned down
          col = mix(col, vec3(0.95, 0.97, 0.97), fres * uSheen) + spec * 0.75 * uSheen;
          // atmospheric fade toward the horizon color (= clear color) so the sea has no visible edge
          col = mix(col, uHorizon, smoothstep(4500.0, 16000.0, camD));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const water = new THREE.Mesh(geo, mat);
    water.position.y = this.waterY;
    water.renderOrder = -1;
    this.scene.add(water);
    this.water = water;
  }

  // ---------------------------------------------------------------- camera
  private isPortrait() {
    return this.container.clientWidth < this.container.clientHeight * 0.85;
  }
  /** The overview camera for the current screen shape (sets homeCam / homeTarget). */
  private computeHome() {
    // frame the main archipelago (Kyushu–Hokkaido + Okinawa), viewed obliquely from the south-east (Pacific side).
    // Portrait screens (phones): view from the south-west and more from above, so the archipelago runs up the
    // screen instead of across it and fills the narrow viewport.
    const portrait = (this.homePortrait = this.isPortrait());
    const c = this.proj(portrait ? [135.2, 34.6] : [136.8, 36.2])!;
    const target = new THREE.Vector3(c[0], this.thick, c[1]);
    const az = portrait ? PORTRAIT_AZ : 0.32; // radians east of south
    const polar = portrait ? PORTRAIT_POLAR : 0.86; // radians from vertical
    const dist = portrait ? PORTRAIT_DIST : 3350;
    this.homeCam.set(target.x + dist * Math.sin(polar) * Math.sin(az), target.y + dist * Math.cos(polar), target.z + dist * Math.sin(polar) * Math.cos(az));
    this.homeTarget.copy(target);
  }
  private homePortrait = false;
  private setupCamera() {
    this.computeHome();
    this.camera.position.copy(this.homeCam);
    this.controls.target.copy(this.homeTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.45;
    this.controls.zoomSpeed = 0.7;
    this.controls.panSpeed = 1.0;
    // free orbit ABOVE the map: any azimuth, from straight down to just above the horizon (never underneath)
    this.controls.minDistance = 250;
    this.controls.maxDistance = 7000;
    this.controls.minPolarAngle = 0;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    this.controls.minAzimuthAngle = -Infinity;
    this.controls.maxAzimuthAngle = Infinity;
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true;
    // left-drag rotates; middle-drag (and right-drag) pans like grabbing the map; the wheel zooms
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    this.controls.update();
  }

  /** Ground height under a point: terrain on land, sea level (Lush) or the table elsewhere. */
  private groundY(x: number, z: number): number {
    const base = this.lush ? this.waterY : 0;
    return this.landAt(x, z) ? Math.max(base, this.surfaceY(x, z)) : base;
  }

  /** Keep the orbit center near Japan and the camera above the terrain at all times (rotate, zoom and pan). */
  private constrainCamera() {
    const tg = this.controls.target, cam = this.camera.position, { x0, y0, x1, y1 } = this.meta;
    const cx = Math.min(x1, Math.max(x0, tg.x)), cz = Math.min(y1, Math.max(y0, tg.z));
    const cy = Math.min(300, Math.max(this.groundY(cx, cz), tg.y));
    if (cx !== tg.x || cy !== tg.y || cz !== tg.z) {
      const dx = cx - tg.x, dy = cy - tg.y, dz = cz - tg.z;
      tg.set(cx, cy, cz);
      cam.x += dx;
      cam.y += dy;
      cam.z += dz;
    }
    // minimum height above whatever is directly below the camera (mountains included)
    const floorY = this.groundY(cam.x, cam.z) + MIN_CLEARANCE;
    if (cam.y < floorY) cam.y = floorY;
    // and never at/below the orbit center's horizon (the controls' polar limit can be bypassed by panning/zoom-to-cursor)
    if (cam.y < tg.y + 5) cam.y = tg.y + 5;
  }

  // ---------------------------------------------------------------- interaction
  private onPointerMove = (e: PointerEvent) => {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1, cx: e.clientX, cy: e.clientY };
    this.pointerDirty = true;
  };
  private onPointerLeave = () => {
    this.pointer = null;
    this.pointerDirty = true;
  };
  private onPointerDown = (e: PointerEvent) => {
    this.downAt = { x: e.clientX, y: e.clientY };
  };
  /** middle-button drag pans the map; it must not start the browser's autoscroll */
  private onMouseDown = (e: MouseEvent) => {
    if (e.button === 1) e.preventDefault();
  };
  private onAuxClick = (e: MouseEvent) => {
    if (e.button === 1) e.preventDefault();
  };
  private onContextMenu = (e: MouseEvent) => e.preventDefault();
  private onClick = (e: MouseEvent) => {
    if (this.downAt && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 5) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = -((e.clientY - r.top) / r.height) * 2 + 1;
    if (this.featureMode) {
      // mountains/lakes mode: never opens a prefecture
      const f = this.featureAt(nx, ny);
      this.selectFeature(f);
      this.opts.onFeatureSelect?.(f);
      return;
    }
    const id = this.pick(nx, ny);
    if (id) this.opts.onSelect(String(id).padStart(2, '0'));
  };

  // ---------------------------------------------------------------- feature mode (mountains / lakes)
  /** Mountains/lakes mode on/off: while on, hovering/clicking picks peaks and lakes, never prefectures. */
  setFeatureMode(on: boolean) {
    if (on === this.featureMode) return;
    this.featureMode = on;
    this.hoverTarget = 0; // fade out any prefecture hover
    this.hoverFeature = null;
    if (!on) this.selectFeature(null);
    this.updateFeatureLook();
    this.pointerDirty = true;
    this.opts.onHover(null, null);
  }

  /** Peaks that can be picked (highest first is best: the search keeps the first, i.e. highest, of equals). */
  setMountains(list: Mountain[]) {
    this.peaks = [];
    this.peakGrid.clear();
    list.forEach((m) => {
      const p = this.proj([m.lon, m.lat]);
      if (!p) return;
      const i = this.peaks.push({ m, x: p[0], z: p[1] }) - 1;
      const k = `${Math.floor(p[0] / PEAK_CELL)},${Math.floor(p[1] / PEAK_CELL)}`;
      let cell = this.peakGrid.get(k);
      if (!cell) this.peakGrid.set(k, (cell = []));
      cell.push(i);
    });
    this.pointerDirty = true;
  }

  /** Show a feature as selected (marker / lake tint), or clear it. */
  selectFeature(f: Feature | null) {
    this.selectedFeature = f;
    this.updateFeatureLook();
  }

  /** The point on the ground (land or lake) under the cursor, in projected coordinates. */
  private groundAt(nx: number, ny: number): { x: number; z: number } | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    if (d.y >= 0) return null;
    const yTop = this.thick + 4000 * this.vs;
    let t = Math.max(0, (yTop - o.y) / d.y);
    const tEnd = (0 - o.y) / d.y;
    const step = 0.5 / Math.max(0.05, Math.hypot(d.x, d.z));
    const p = new THREE.Vector3();
    for (; t < tEnd; t += step) {
      p.copy(o).addScaledVector(d, t);
      if (!this.landAt(p.x, p.z) && !this.lakeAt(p.x, p.z)) continue;
      if (p.y <= this.surfaceY(p.x, p.z)) return { x: p.x, z: p.z };
    }
    return null;
  }

  private lakeAt(x: number, y: number): number {
    const { x0, y0, res, width: W, height: H } = this.meta;
    const i = Math.floor((x - x0) / res), j = Math.floor((y - y0) / res);
    if (i < 0 || j < 0 || i >= W || j >= H || !this.lakeIds.length) return 0;
    return this.lakeIds[j * W + i];
  }

  /**
   * The lake under the cursor, else the best peak near it: within a radius that grows with the camera distance
   * (zoomed out you get the big mountains, zoomed in the small one you point at); higher and nearer wins.
   */
  private featureAt(nx: number, ny: number): Feature | null {
    const g = this.groundAt(nx, ny);
    if (!g) return null;
    const lake = this.lakeAt(g.x, g.z);
    if (lake && this.lakes[lake - 1]) return { kind: 'lake', index: lake - 1, lake: this.lakes[lake - 1] };
    if (!this.peaks.length) return null;
    const dist = this.camera.position.distanceTo(this.controls.target);
    const r = Math.max(1.2, Math.min(30, dist * 0.008));
    let best = -1, bestScore = -Infinity;
    const c0 = Math.floor((g.x - r) / PEAK_CELL), c1 = Math.floor((g.x + r) / PEAK_CELL);
    const r0 = Math.floor((g.z - r) / PEAK_CELL), r1 = Math.floor((g.z + r) / PEAK_CELL);
    for (let cx = c0; cx <= c1; cx++)
      for (let cz = r0; cz <= r1; cz++)
        for (const i of this.peakGrid.get(`${cx},${cz}`) ?? []) {
          const pk = this.peaks[i];
          const d = Math.hypot(pk.x - g.x, pk.z - g.z);
          if (d > r) continue;
          const score = (pk.m.elevation + 200) * (1 - (d / r) ** 2);
          if (score > bestScore) (bestScore = score), (best = i);
        }
    return best < 0 ? null : { kind: 'mountain', index: best, mountain: this.peaks[best].m };
  }

  /** Marker on the selected (else hovered) peak; tint on the selected (else hovered) lake. */
  private updateFeatureLook() {
    const f = this.featureMode ? this.selectedFeature ?? this.hoverFeature : null;
    this.uniforms.uLakeHL.value = f?.kind === 'lake' ? f.index + 1 : 0;
    if (f?.kind !== 'mountain') {
      if (this.marker) this.marker.visible = false;
      return;
    }
    if (!this.marker) this.marker = this.buildMarker();
    const pk = this.peaks[f.index];
    this.marker.position.set(pk.x, this.surfaceY(pk.x, pk.z), pk.z);
    this.marker.visible = true;
    const solid = !!this.selectedFeature;
    this.marker.children.forEach((c) => (((c as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = solid ? 1 : 0.7));
  }

  /** A small pin: stem + head, in the theme's accent color, kept a constant size on screen (see loop). */
  private buildMarker(): THREE.Group {
    const color = this.uniforms.uHoverColor.value.clone();
    const mat = () => new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false });
    const g = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.02, 3, 8), mat());
    stem.position.y = 1.5;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), mat());
    head.position.y = 3.2;
    g.add(stem, head);
    g.renderOrder = 10;
    stem.renderOrder = head.renderOrder = 10;
    this.scene.add(g);
    return g;
  }

  private attachEvents() {
    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerleave', this.onPointerLeave);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('click', this.onClick);
    el.addEventListener('mousedown', this.onMouseDown);
    el.addEventListener('auxclick', this.onAuxClick);
    el.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('resize', this.resize);
  }

  /** Ray-march the height field to find the prefecture under the cursor. */
  pick(nx: number, ny: number): number {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    if (d.y >= 0) return 0;
    const yTop = this.thick + 4000 * this.vs;
    let t = Math.max(0, (yTop - o.y) / d.y);
    const tEnd = (0 - o.y) / d.y;
    const step = 0.5 / Math.max(0.05, Math.hypot(d.x, d.z));
    const p = new THREE.Vector3();
    let prevAbove = true;
    for (; t < tEnd; t += step) {
      p.copy(o).addScaledVector(d, t);
      const land = this.landAt(p.x, p.z);
      const sy = land ? this.surfaceY(p.x, p.z) : 0;
      const above = p.y > sy;
      if (land && prevAbove && !above) return land;
      if (land && !above && p.y > 0) return land; // hit a wall
      prevAbove = above;
    }
    return 0;
  }

  /** Prefecture id at a projected point, from the GPU-rendered ID raster (same polygons as the shader uses). */
  private landAt(x: number, y: number): number {
    const { x0, y0, res, width: W, height: H } = this.meta;
    const i = Math.floor((x - x0) / res), j = Math.floor((y - y0) / res);
    if (i < 0 || j < 0 || i >= W || j >= H) return 0;
    return this.idRaster[j * W + i];
  }

  setSelected(pref: string | null) {
    this.uniforms.uSelected.value = pref ? parseInt(pref, 10) : 0;
  }

  private startFlight(f: Omit<NonNullable<JapanRelief['flight']>, 't' | 'start'>) {
    clearTimeout(this.flightTimer);
    this.flight = { ...f, t: 0, start: performance.now() };
    // rAF can be throttled (background tabs); guarantee completion on wall-clock time
    this.flightTimer = window.setTimeout(() => this.finishFlight(), f.dur * 1000 + 250);
  }
  private finishFlight() {
    const f = this.flight;
    if (!f) return;
    clearTimeout(this.flightTimer);
    this.flight = null;
    this.camera.position.copy(f.to);
    this.controls.target.copy(f.tTo);
    f.done?.();
  }

  /** Smoothly fly toward a prefecture, then call `done`. */
  flyTo(pref: string, done?: () => void) {
    const id = parseInt(pref, 10);
    const polys = this.prefPolys.get(id);
    if (!polys) return done?.();
    let best: Position[] = polys[0][0], bestA = 0;
    for (const p of polys) {
      const a = Math.abs(ringArea(p[0] as [number, number][]));
      if (a > bestA) {
        bestA = a;
        best = p[0];
      }
    }
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of best) b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
    const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2;
    const span = Math.max(b[2] - b[0], b[3] - b[1]);
    const tTo = new THREE.Vector3(cx, this.surfaceY(cx, cz), cz);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const to = tTo.clone().addScaledVector(dir, Math.max(500, span * 4.2));
    const dur = this.opts.animations === 'off' ? 0 : this.opts.animations === 'reduced' ? 0.45 : 1.1;
    this.startFlight({ from: this.camera.position.clone(), to, tFrom: this.controls.target.clone(), tTo, dur, done });
  }

  resetView() {
    const dur = this.opts.animations === 'off' ? 0 : 1.0;
    this.startFlight({ from: this.camera.position.clone(), to: this.homeCam.clone(), tFrom: this.controls.target.clone(), tTo: this.homeTarget.clone(), dur });
  }

  /**
   * Pause/resume rendering. The main menu keeps its relief alive while other screens are shown (so returning
   * is instant); while hidden it draws nothing and uses no GPU time.
   */
  setActive(on: boolean) {
    if (this.disposed || on === !this.paused) return;
    this.paused = !on;
    if (on) {
      this.resize();
      this.clock.getDelta(); // don't count the paused time as one huge frame
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(this.loop);
    } else {
      cancelAnimationFrame(this.raf);
      this.pointer = null;
      this.hoverTarget = 0;
      this.pointerDirty = true;
    }
  }
  private paused = false;

  private resize = () => {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    for (const l of [...this.hoverLines.values(), ...this.tierLines.values()]) l.material.resolution.set(w, h);
    this.renderer.domElement.style.width = w + 'px';
    this.renderer.domElement.style.height = h + 'px';
    this.camera.aspect = w / h;
    // keep the horizontal extent of a 1.66:1 / 24° framing on any aspect ratio
    const aspect = w / h;
    this.camera.fov = Math.min(60, Math.max(24, (2 * Math.atan((Math.tan((12 * Math.PI) / 180) * 1.66) / aspect) * 180) / Math.PI));
    this.camera.updateProjectionMatrix();
    // phone turned between portrait and landscape: switch to that shape's overview
    if (this.ready && this.isPortrait() !== this.homePortrait) {
      this.computeHome();
      if (!this.paused && !this.flight) this.resetView();
    }
    this.aimMoon();
  };

  private loop = () => {
    if (this.disposed || this.paused) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;

    if (this.flight) {
      const f = this.flight;
      f.t = f.dur ? (performance.now() - f.start) / 1000 / f.dur : 1;
      const k = Math.min(1, f.t);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      this.camera.position.lerpVectors(f.from, f.to, e);
      this.controls.target.lerpVectors(f.tFrom, f.tTo, e);
      if (k >= 1) this.finishFlight();
    }
    this.controls.update();
    this.constrainCamera();
    this.moon?.follow(this.camera);

    if (this.pointerDirty && this.featureMode) {
      this.pointerDirty = false;
      const f = this.pointer ? this.featureAt(this.pointer.x, this.pointer.y) : null;
      if (!sameFeature(f, this.hoverFeature)) {
        this.hoverFeature = f;
        this.updateFeatureLook();
      }
      this.renderer.domElement.style.cursor = f ? 'pointer' : 'grab';
      this.opts.onFeatureHover?.(f, f && this.pointer ? { x: this.pointer.cx, y: this.pointer.cy } : null);
    } else if (this.pointerDirty) {
      this.pointerDirty = false;
      const id = this.pointer ? this.pick(this.pointer.x, this.pointer.y) : 0;
      if (id !== this.hoverTarget) {
        this.hoverTarget = id;
        this.renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
      }
      this.opts.onHover(id ? String(id).padStart(2, '0') : null, this.pointer && id ? { x: this.pointer.cx, y: this.pointer.cy } : null);
    }
    // hover cross-fade
    const speed = this.opts.animations === 'off' ? 1000 : 7;
    if (this.hovered !== this.hoverTarget) {
      this.uniforms.uHoverT.value = Math.max(0, this.uniforms.uHoverT.value - dt * speed);
      if (this.hoverLine) this.hoverLine.material.opacity = this.uniforms.uHoverT.value * (this.uniforms.uTier.value[this.hovered] ? 1 : 0.9);
      if (this.uniforms.uHoverT.value <= 0) {
        if (this.hoverLine) this.hoverLine.visible = false;
        this.hovered = this.hoverTarget;
        this.uniforms.uHover.value = this.hovered;
        this.hoverLine = this.hovered ? this.outlineFor(this.hovered) : null;
        if (this.hoverLine) this.hoverLine.visible = true;
      }
    } else if (this.hovered) {
      this.uniforms.uHoverT.value = Math.min(1, this.uniforms.uHoverT.value + dt * speed);
      if (this.hoverLine) this.hoverLine.material.opacity = this.uniforms.uHoverT.value * (this.uniforms.uTier.value[this.hovered] ? 1 : 0.9);
    }

    // very slow drift of the sun (gentle light movement)
    if (this.opts.animations === 'full') {
      const a = Math.sin(time * 0.05) * 0.12;
      this.sun.position.set(-900 * Math.cos(a) - 700 * Math.sin(a), 1400, -700 * Math.cos(a) + 900 * Math.sin(a));
    }
    if (this.waterUniforms) this.waterUniforms.uTime.value = this.opts.animations === 'off' ? 0 : time;
    if (this.marker?.visible) this.marker.scale.setScalar(this.camera.position.distanceTo(this.marker.position) * 0.006);
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.flightTimer);
    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerleave', this.onPointerLeave);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('click', this.onClick);
    el.removeEventListener('mousedown', this.onMouseDown);
    el.removeEventListener('auxclick', this.onAuxClick);
    el.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('resize', this.resize);
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    });
    this.idScene?.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
    this.idRT?.dispose();
    this.lakeScene?.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
    this.lakeRT?.dispose();
    this.renderer.dispose();
    el.remove();
  }
}

// ---------------------------------------------------------------- helpers
const STOPS: [number, string][] = [
  [-50, '#e7e3d2'],
  [0, '#ebe6d3'],
  [100, '#e3e2c9'],
  [400, '#d6d9ba'],
  [900, '#cdcca9'],
  [1500, '#c8bb9c'],
  [2200, '#c2b39a'],
  [2900, '#dcd5c9'],
  [3800, '#f1ede6'],
];
const STOP_COLORS = STOPS.map(([, c]) => new THREE.Color(c));
// Lush Menu: natural greens — paddies/lowland, forested hills, darker montane forest, alpine scrub, bare peaks
const LUSH_STOPS: [number, string][] = [
  [-50, '#a7c48c'],
  [0, '#aac78d'],
  [100, '#9cc082'],
  [400, '#82aa6b'],
  [900, '#6b9459'],
  [1500, '#768a5c'],
  [2200, '#968f76'],
  [2900, '#c9c3b4'],
  [3800, '#f0eee8'],
];
const LUSH_STOP_COLORS = LUSH_STOPS.map(([, c]) => new THREE.Color(c));
/** In-place 2D squared Euclidean distance transform (0 = feature cell, large = background). */
function edt2d(g: Float32Array, w: number, h: number) {
  const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  const pass = (len: number, get: (i: number) => number, put: (i: number, x: number) => void) => {
    for (let i = 0; i < len; i++) f[i] = get(i);
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
    for (let i = 0; i < len; i++) put(i, d[i]);
  };
  for (let x = 0; x < w; x++) pass(h, (i) => g[i * w + x], (i, val) => (g[i * w + x] = val));
  for (let y = 0; y < h; y++) pass(w, (i) => g[y * w + i], (i, val) => (g[y * w + i] = val));
}

/**
 * Elevation palette tinted toward a chosen island color: the lowland stop becomes that color and the stops
 * above it shift by the same hue/saturation/lightness difference, fading out toward the bare peaks.
 */
function landPalette(base: THREE.Color[], land: string | undefined): THREE.Color[] {
  if (!land) return base;
  const want = new THREE.Color(land).getHSL({ h: 0, s: 0, l: 0 });
  const ref = base[1].getHSL({ h: 0, s: 0, l: 0 });
  const dh = ((want.h - ref.h + 1.5) % 1) - 0.5, ds = want.s - ref.s, dl = want.l - ref.l;
  return base.map((c, i) => {
    const h = STOPS[i][0];
    const w = h <= 1500 ? 1 : Math.max(0, 1 - (h - 1500) / 1400);
    return c.clone().offsetHSL(dh * w, ds * w, dl * w);
  });
}
function hypsometric(h: number, out: THREE.Color, colors: THREE.Color[]) {
  if (h <= STOPS[0][0]) return out.copy(colors[0]);
  for (let i = 1; i < STOPS.length; i++) {
    if (h <= STOPS[i][0]) {
      const t = (h - STOPS[i - 1][0]) / (STOPS[i][0] - STOPS[i - 1][0]);
      return out.copy(colors[i - 1]).lerp(colors[i], t);
    }
  }
  return out.copy(colors[colors.length - 1]);
}
function ringArea(r: Position[]): number {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return a / 2;
}
function pointInRing(p: Position, ring: Position[]): boolean {
  const [x, y] = p;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
