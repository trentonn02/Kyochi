// The night theme's moon: a lit sphere (with maria and a soft halo) that belongs to the sky, not the screen.
// It sits in a fixed direction "at infinity": every frame it is placed that far from the camera, so turning the
// view moves it across the screen like a real celestial body, while zooming and panning leave it in place.
// It hangs a few degrees above the horizon, so it only comes into view when the camera is tilted up toward the sky,
// and it is depth-tested, so the land and mountains in front of it hide it rather than it showing over them.
import * as THREE from 'three';

/** distance from the camera (inside the camera's far plane) and the radius that gives ~1.7° on screen */
const DIST = 5000;
const RADIUS = 72;
/** height above the horizon (the camera's 24° view, tilted as low as it goes, shows up to ~8.6° above it) */
const ELEVATION = THREE.MathUtils.degToRad(4.2);

const vertex = /* glsl */ `
varying vec3 vN;
varying vec3 vP;
varying vec3 vW;
void main() {
  vP = position / ${RADIUS.toFixed(1)};
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragment = /* glsl */ `
uniform vec3 uLight;
varying vec3 vN;
varying vec3 vP;
varying vec3 vW;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; }
  return s;
}
void main() {
  vec3 n = normalize(vN);
  // dark maria, lighter highlands, fine speckle
  float maria = smoothstep(0.47, 0.6, fbm(vP * 2.1 + 3.7));
  float detail = fbm(vP * 10.0);
  vec3 base = mix(vec3(0.97, 0.94, 0.85), vec3(0.6, 0.6, 0.62), maria * 0.7);
  base *= 0.86 + 0.28 * detail;
  // a soft terminator (gibbous phase) and a faint earthshine on the night side
  float lit = smoothstep(-0.1, 0.3, dot(n, uLight));
  vec3 col = base * (0.05 + 1.0 * lit) + vec3(0.04, 0.06, 0.1) * (1.0 - lit);
  // slightly darker toward the limb
  vec3 v = normalize(cameraPosition - vW);
  col *= 0.8 + 0.2 * max(0.0, dot(n, v));
  gl_FragColor = vec4(col, 1.0);
}`;

function haloTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 244, 205, 0.55)');
  grad.addColorStop(0.18, 'rgba(255, 244, 205, 0.32)');
  grad.addColorStop(0.45, 'rgba(190, 210, 255, 0.1)');
  grad.addColorStop(1, 'rgba(190, 210, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class NightMoon {
  readonly group = new THREE.Group();
  private dir = new THREE.Vector3(0, 0.3, -1).normalize();
  private sphere: THREE.Mesh;
  private light = new THREE.Vector3();

  constructor() {
    const mat = new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, uniforms: { uLight: { value: this.light } }, depthWrite: false, depthTest: true });
    this.sphere = new THREE.Mesh(new THREE.SphereGeometry(RADIUS, 48, 32), mat);
    this.sphere.rotation.set(0.4, 2.2, 0.1); // which side of the "moon" faces us
    this.sphere.renderOrder = 6; // after the land, so the depth test hides it behind mountains
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, transparent: true }));
    halo.scale.setScalar(RADIUS * 7);
    halo.renderOrder = 5.9;
    this.group.add(halo, this.sphere);
    this.group.visible = false;
    this.group.frustumCulled = false;
  }

  /**
   * Fix the moon's direction: a little above the horizon, off to one side of where the overview camera faces
   * (yaw in radians, positive = to the right). The sunlight on it comes from the side: a waxing gibbous moon.
   */
  aim(eye: THREE.Vector3, target: THREE.Vector3, yaw: number) {
    const f = new THREE.Vector3().subVectors(target, eye).setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
    this.dir.copy(f).multiplyScalar(Math.cos(ELEVATION)).setY(Math.sin(ELEVATION)).normalize();
    const side = new THREE.Vector3().crossVectors(this.dir, new THREE.Vector3(0, 1, 0)).normalize();
    this.light.copy(this.dir).multiplyScalar(-0.5).addScaledVector(side, -0.86).normalize();
  }

  /** each frame: keep it the same (great) distance away in its direction */
  follow(camera: THREE.Camera) {
    if (this.group.visible) this.group.position.copy(camera.position).addScaledVector(this.dir, DIST);
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material & { map?: THREE.Texture | null };
      mat?.map?.dispose();
      mat?.dispose?.();
    });
  }
}
