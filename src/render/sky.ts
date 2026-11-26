import * as THREE from 'three';

export type Daylight = 'alpine' | 'rose' | 'moon';

const PALETTES = {
  alpine: { zenith: 0x347fb9, horizon: 0xddeef4, ridge: 0x527889, snow: 0xefeff2,
    orb: 0xffd7a1, key: 0xffead0, upper: 0xe9f5ff, lower: 0x99b5d6, hemi: 2.05, direct: 2.45, night: 0 },
  rose: { zenith: 0x536e9c, horizon: 0xf6c9bc, ridge: 0x776f91, snow: 0xffe2d4,
    orb: 0xffa976, key: 0xffc7a6, upper: 0xd7e8ff, lower: 0x9da8cb, hemi: 2.1, direct: 2.45, night: 0 },
  moon: { zenith: 0x142849, horizon: 0x82a9bd, ridge: 0x3e687f, snow: 0xbcdbe8,
    orb: 0xc4e8fa, key: 0xd9f0ff, upper: 0xc8e9fa, lower: 0x799fbd, hemi: 2.05, direct: 2.0, night: 1 },
} as const;

const VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vDirection;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uRidge;
uniform vec3 uSnow;
uniform vec3 uOrb;
uniform vec3 uSun;
uniform float uNight;

float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }

float ridge(float az, float frequency, float offset) {
  float x = az * frequency + offset;
  float a = hash(floor(x));
  float b = hash(floor(x) + 1.0);
  return mix(a, b, fract(x));
}

vec3 mountains(vec3 sky, float az, float h, float sunSide) {
  for (int i = 0; i < 3; i++) {
    float k = float(i);
    float contour = ridge(az, 7.0 + k * 3.0, 3.7 + 29.0 * k);
    float detail = ridge(az, 48.0 + k * 12.0, 2.0 + 17.0 * k);
    // Leave a lower saddle along the piste, between the backlit ridges.
    float valley = 0.86 + 0.14 * abs(sin(az));
    float top = (0.015 + contour * 0.13 + detail * 0.014 - 0.026 * k) * valley;
    float rock = ridge(az + h * 1.9, 82.0, k * 7.0);
    float snowLine = smoothstep(top - 0.038 - rock * 0.008, top - 0.005, h);
    vec3 cliff = uRidge * (0.72 + contour * 0.34 + rock * 0.13 + sunSide * 0.17);
    vec3 surface = mix(cliff, uSnow, snowLine * (0.5 + sunSide * 0.26));
    surface = mix(surface, uHorizon, 0.67 - 0.18 * k);
    sky = mix(sky, surface, 1.0 - smoothstep(top - 0.002, top + 0.002, h));
  }
  return sky;
}

void main() {
  vec3 ray = normalize(vDirection);
  float az = atan(ray.x, -ray.z);
  float h = ray.y;
  float up = clamp(h, 0.0, 1.0);
  float sunSide = max(dot(ray, uSun), 0.0);
  float skyHeight = smoothstep(0.0, 0.81, pow(up, 0.64));
  vec3 color = mix(uHorizon, uZenith, skyHeight);
  color = mix(color, uOrb, pow(sunSide, 37.0) * 0.27);
  color = mix(color, uOrb, smoothstep(0.99945, 0.99963, sunSide));

  float wind = sin(az * 7.0 + h * 15.0) * 0.018;
  float cloud = smoothstep(0.50, 0.82, ridge(az + h * 0.15, 17.0, 12.0));
  cloud *= 1.0 - smoothstep(0.007, 0.038, abs(h - 0.27 + wind));
  color = mix(color, uSnow, cloud * mix(0.36, 0.16, uNight));

  if (uNight > 0.5) {
    vec2 star = vec2(az, h) * vec2(83.0, 136.0);
    vec2 cell = floor(star);
    float sparkle = step(0.978, hash(cell.x + cell.y * 127.1));
    sparkle *= (1.0 - smoothstep(0.03, 0.14, length(fract(star) - 0.5))) * smoothstep(0.13, 0.4, h);
    float bend = sin(az * 2.8 + 0.4) * 0.065 + sin(az * 6.5) * 0.028;
    float curtain = h - 0.37 - bend;
    float aurora = smoothstep(-0.011, 0.006, curtain) * (1.0 - smoothstep(0.016, 0.14, curtain));
    aurora *= (0.65 + 0.35 * sin(az * 23.0 + h * 8.0)) * (0.6 + 0.4 * cos(az * 2.0));
    color += vec3(0.055, 0.32, 0.23) * aurora + vec3(0.78, 0.93, 1.0) * sparkle;
  }

  color = mountains(color, az, h, sunSide);
  color = mix(color, uHorizon, 1.0 - smoothstep(-0.12, 0.01, h));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

export class MountainSky {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: {
        uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
        uRidge: { value: new THREE.Color() }, uSnow: { value: new THREE.Color() },
        uOrb: { value: new THREE.Color() }, uSun: { value: new THREE.Vector3() }, uNight: { value: 0 },
      },
      side: THREE.BackSide, depthWrite: false, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(360, 24, 12), material);
    this.mesh.renderOrder = 50;
    this.mesh.frustumCulled = false;
  }

  apply(preset: Daylight, fog: THREE.Fog, hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight): void {
    const p = PALETTES[preset];
    const u = this.mesh.material.uniforms;
    (u.uZenith!.value as THREE.Color).set(p.zenith);
    (u.uHorizon!.value as THREE.Color).set(p.horizon);
    (u.uRidge!.value as THREE.Color).set(p.ridge);
    (u.uSnow!.value as THREE.Color).set(p.snow);
    (u.uOrb!.value as THREE.Color).set(p.orb);
    (u.uSun!.value as THREE.Vector3).set(preset === 'rose' ? -0.64 : -0.48, preset === 'alpine' ? 0.31 : 0.22, -0.86).normalize();
    u.uNight!.value = p.night;
    fog.color.set(p.horizon);
    hemi.color.set(p.upper);
    hemi.groundColor.set(p.lower);
    hemi.intensity = p.hemi;
    sun.color.set(p.key);
    sun.intensity = p.direct;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
