import {
  Color,
  DoubleSide,
  Matrix4,
  MeshLambertMaterial,
  Vector2,
  Vector3,
  Vector4,
  type DataTexture,
  type Material,
  type Texture,
} from 'three'
import { MAX_PAINTS } from '../paints'
import { MAX_POKES } from './poke'

const NOISE = /* glsl */ `
vec3 lattice(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}

/** Three smooth values in about -1..1 */
vec3 noise3(vec3 p) {
  vec3 i = floor(p), f = p - i;
  vec3 w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(lattice(i), lattice(i + vec3(1, 0, 0)), w.x),
        mix(lattice(i + vec3(0, 1, 0)), lattice(i + vec3(1, 1, 0)), w.x), w.y),
    mix(mix(lattice(i + vec3(0, 0, 1)), lattice(i + vec3(1, 0, 1)), w.x),
        mix(lattice(i + vec3(0, 1, 1)), lattice(i + vec3(1, 1, 1)), w.x), w.y), w.z);
}
`

// Splits space into uneven chunks. Vertices use it to fly apart and pixels to find the gaps.
const SHARDS = /* glsl */ `
uniform float uShards; // how many fit in one unit
varying vec3 vRest;
varying float vBurst;
flat varying vec2 vLetter; // colour, number
vec3 shardAt(vec3 p) { return p * uShards + 0.8 * noise3(p * uShards * 0.68 + 3.0) + 0.5; }
`

const VERTEX_HEAD = /* glsl */ `
uniform mat4 uSubject;
uniform mat4 uSubjectInv;
uniform float uTwist;
uniform bool uTwistUpright;
uniform vec3 uWave; // amplitude, waves across, phase
uniform vec2 uNoise; // amount, frequency
uniform float uBurst;
uniform int uLetterMode; // 0 no letters, 1 only coloured, 2 moving on their own
uniform highp sampler2D tLetters; // one column per letter, see POSE_ROWS
attribute float letter;

uniform vec4 uPokes[${MAX_POKES}]; // where, how far in
uniform vec4 uPokeWays[${MAX_POKES}]; // which way is out, letter or -1 for any
uniform vec3 uPokeSizes[${MAX_POKES}]; // reach across and into the shape, depth

${NOISE}
${SHARDS}
// This vertex's letter, read once because deform runs several times.
vec4 seat;  // middle, size, colour
vec4 air;   // width, height above the page, crinkle, burst
vec4 shift; // offset
vec4 lean;  // turn around x, y and z

void readLetter() {
  seat = vec4(0.0, 0.0, 1.0, -1.0);
  air = vec4(1.0, 1.0, 0.0, uBurst);
  shift = lean = vec4(0.0);
  if (uLetterMode == 0) return;
  int i = int(letter + 0.5);
  seat = texelFetch(tLetters, ivec2(i, 0), 0);
  if (uLetterMode < 2) return;
  air = texelFetch(tLetters, ivec2(i, 1), 0);
  shift = texelFetch(tLetters, ivec2(i, 2), 0);
  lean = texelFetch(tLetters, ivec2(i, 3), 0);
}

/** Pressed in under the finger, with a soft ridge around it. */
vec3 dent(vec3 p) {
  vec3 push = vec3(0.0);
  for (int i = 0; i < ${MAX_POKES}; i++) {
    if (uPokes[i].w == 0.0) continue;
    if (uPokeWays[i].w >= 0.0 && abs(uPokeWays[i].w - letter) > 0.5) continue;
    vec3 d = p - uPokes[i].xyz, n = uPokeWays[i].xyz;
    float along = dot(d, n);
    vec3 across = d - along * n;
    // Fades quickly into the shape, so the back stays where it is.
    float q = dot(across, across) / (uPokeSizes[i].x * uPokeSizes[i].x)
      + along * along / (uPokeSizes[i].y * uPokeSizes[i].y);
    push -= n * uPokes[i].w * uPokeSizes[i].z * exp(-q) * (1.0 - 0.7 * q);
  }
  return push;
}

vec2 spin(vec2 v, float a) { return vec2(v.x * cos(a) - v.y * sin(a), v.x * sin(a) + v.y * cos(a)); }

vec3 deform(vec3 p) {
  vec3 fly = vec3(0.0), pushed = dent(p);
  float burst = air.w;
  if (burst > 0.0) {
    vec3 r = lattice(floor(shardAt(p)) + 7.0);
    vec3 from = uLetterMode == 2 ? vec3(p.xy - seat.xy, p.z) : p;
    fly = (normalize(from + 0.3 * r + 0.001) * (0.75 + 0.45 * r.x) + 0.25 * r) * (1.0 - (1.0 - burst) * (1.0 - burst));
    if (uLetterMode == 2) fly *= 0.55;
    fly.y -= 0.45 * burst * burst;
  }
  float lumps = uNoise.x + air.z;
  if (lumps > 0.0) {
    // Depends on position alone, so surfaces that touch stay joined. Scaling z makes
    // front and back swell and sink together, as lumps instead of a bend. Lump height
    // follows lump size, so thick shapes don't get rougher than thin ones.
    vec3 q = p * uNoise.y + 37.0;
    vec3 n = noise3(q) + 0.4 * noise3(q * 2.1 + 11.0);
    p.z *= max(0.05, 1.0 + 1.9 * lumps * n.z / (uNoise.y * abs(p.z) + 0.35));
    p.xy += 0.28 * lumps / uNoise.y * n.xy;
  }
  p += pushed;
  if (uLetterMode == 2) {
    vec3 q = vec3((p.xy - seat.xy) * air.x, p.z * air.y);
    // Neighbours overlap. A hair's difference in depth keeps flat ones from flickering.
    q.z += sign(q.z) * 0.004 * mod(letter, 2.0);
    q.yz = spin(q.yz, lean.x);
    q.zx = spin(q.zx, lean.y);
    q.xy = spin(q.xy, lean.z);
    p = q + vec3(seat.xy, 0.0) + shift.xyz;
  }
  float a = uWave.y * 3.14159265;
  p.z += uWave.x * sin(p.x * a - uWave.z);
  p.y += uWave.x * 0.35 * sin(p.x * a * 0.5 - uWave.z);
  float t = uTwist * (uTwistUpright ? p.y : p.x);
  float c = cos(t), s = sin(t);
  mat2 turn = mat2(c, s, -s, c);
  if (uTwistUpright) p.xz = turn * p.xz;
  else p.yz = turn * p.yz;
  return p + fly;
}
`

// Bends happen in the subject's own upright space, after skinning, so models made of
// many parts bend as one piece. The normal is rebuilt from two nearby deformed points.
const VERTEX_PROJECT = /* glsl */ `
readLetter();
vBurst = air.w;
vLetter = vec2(seat.w, letter);
vec4 local = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  local = instanceMatrix * local;
#endif
vec3 sp = (uSubjectInv * modelMatrix * local).xyz;
#ifndef FLAT_SHADED
{
  vec3 sn = normalize(transpose(mat3(uSubject)) * inverseTransformDirection(vNormal, viewMatrix));
  vec3 st = normalize(abs(sn.x) > 0.8 ? cross(sn, vec3(0.0, 1.0, 0.0)) : cross(sn, vec3(1.0, 0.0, 0.0)));
  vec3 sb = cross(sn, st);
  const float e = 0.002;
  vec3 d0 = deform(sp);
  vec3 dn = cross(deform(sp + st * e) - d0, deform(sp + sb * e) - d0);
  vec3 wn = transpose(mat3(uSubjectInv)) * dn;
  vNormal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}
#endif
vRest = sp;
vec4 mvPosition = viewMatrix * uSubject * vec4(deform(sp), 1.0);
gl_Position = projectionMatrix * mvPosition;
`

const FRAGMENT_HEAD = /* glsl */ `
layout(location = 1) out highp vec4 gGeo;
layout(location = 2) out highp vec4 gAlbedo;
uniform float uTextureMix;
uniform float uRim;
uniform float uGloss;
uniform vec2 uDepthRange;
uniform bool uStripes;
uniform bool uPick;
uniform vec3 uPaints[${MAX_PAINTS}];
uniform float uPaintCount;
vec3 paint(float i) { return uPaints[int(mod(i, uPaintCount))]; }
${NOISE}
${SHARDS}
/** Wavy candy stripes, for artwork that has no colours to show. */
vec3 stripes(vec3 p) {
  float at = 2.1 * p.y + 1.3 * p.x + 0.8 * p.z + 0.9 * noise3(p * 1.4 + 5.0).x;
  return paint(floor(at));
}
`

const FRAGMENT_ALBEDO = /* glsl */ `
if (vBurst > 0.0) {
  // Cut along the chunk borders, where triangles are stretched, and wear the pieces away.
  vec3 gap = abs(fract(shardAt(vRest)) - 0.5) * 2.0;
  if (max(gap.x, max(gap.y, gap.z)) > 0.94 * (1.0 - vBurst * vBurst)) discard;
}
#include <color_fragment>
vec3 sourceColor = uStripes ? stripes(vRest) : vLetter.x >= 0.0 ? paint(vLetter.x) : diffuseColor.rgb;
diffuseColor.rgb = mix(vec3(0.8), diffuseColor.rgb, uTextureMix);
`

const FRAGMENT_OUT = /* glsl */ `
vec3 V = normalize(vViewPosition);
float facing = saturate(dot(normal, V));
outgoingLight += uRim * pow(1.0 - facing, 2.5);
#if NUM_DIR_LIGHTS > 0
  vec3 H = normalize(directionalLights[0].direction + V);
  outgoingLight += uGloss * step(0.0, dot(normal, directionalLights[0].direction))
    * pow(saturate(dot(normal, H)), mix(8.0, 90.0, uGloss));
#endif
#include <opaque_fragment>
// Nearness runs from 1 at the front to just above 0 at the back; 0 is empty space.
float nearness = 1.0 - clamp((vViewPosition.z - uDepthRange.x) / (uDepthRange.y - uDepthRange.x), 0.0, 0.99);
gGeo = vec4(normal, nearness);
gAlbedo = vec4(sourceColor, 1.0);
if (uPick) {
  // For finding what's under the cursor: which letter, where on it and which way that faces.
  vec3 out_ = normalize(cross(dFdx(vRest), dFdy(vRest)));
  gl_FragColor = vec4(mod(vLetter.y, 256.0) / 255.0, floor(vLetter.y / 256.0) / 255.0, 0.0, 1.0);
  gGeo = vec4(vRest * 0.4 + 0.5, 1.0);
  gAlbedo = vec4(out_ * 0.5 + 0.5, 1.0);
}
`

export const shadeUniforms = () => ({
  uSubject: { value: new Matrix4() },
  uSubjectInv: { value: new Matrix4() },
  uTwist: { value: 0 },
  /** Twist around the vertical axis instead of the horizontal one */
  uTwistUpright: { value: false },
  uWave: { value: new Vector3(0, 1, 0) },
  uNoise: { value: new Vector2(0, 1) },
  uBurst: { value: 0 },
  uShards: { value: 3.4 },
  uLetterMode: { value: 0 },
  tLetters: { value: null as DataTexture | null },
  uPokes: { value: Array.from({ length: MAX_POKES }, () => new Vector4()) },
  uPokeWays: { value: Array.from({ length: MAX_POKES }, () => new Vector4()) },
  uPokeSizes: { value: Array.from({ length: MAX_POKES }, () => new Vector3()) },
  uPick: { value: false },
  uTextureMix: { value: 0 },
  uRim: { value: 0 },
  uGloss: { value: 0 },
  uDepthRange: { value: new Vector2(0, 1) },
  uStripes: { value: false },
  uPaints: { value: Array.from({ length: MAX_PAINTS }, () => new Color()) },
  uPaintCount: { value: 1 },
})

/**
 * Makes the one material everything on stage uses. It lights the surface and, in the same
 * draw, writes normals, depth and unlit colour for the character pass to read.
 */
export class ShadeMaterials {
  readonly uniforms = shadeUniforms()
  private live = new Set<MeshLambertMaterial>()
  private flat = false
  private _puffed?: MeshLambertMaterial

  /**
   * Shared by every inflated mesh. Those are rebuilt while sliders move, and a fresh
   * material each time would mean compiling the shader again.
   */
  get puffed() {
    return (this._puffed ??= this.create({ vertexColors: true }))
  }

  create(params: ConstructorParameters<typeof MeshLambertMaterial>[0] = {}) {
    const m = new MeshLambertMaterial({ side: DoubleSide, flatShading: this.flat, ...params })
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', `${VERTEX_HEAD}\nvoid main() {`)
        .replace('#include <project_vertex>', VERTEX_PROJECT)
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `${FRAGMENT_HEAD}\nvoid main() {`)
        .replace('#include <color_fragment>', FRAGMENT_ALBEDO)
        .replace('#include <opaque_fragment>', FRAGMENT_OUT)
    }
    m.customProgramCacheKey = () => 'ascii-shade'
    this.live.add(m)
    m.addEventListener('dispose', () => this.live.delete(m))
    return m
  }

  /** Carries over the parts of a loaded material that still matter in ASCII. */
  from(source: Material, vertexColors: boolean) {
    const s = source as Material & {
      color?: Color
      map?: Texture | null
      normalMap?: Texture | null
      normalScale?: Vector2
      alphaMap?: Texture | null
      emissive?: Color
      emissiveMap?: Texture | null
      emissiveIntensity?: number
    }
    const m = this.create({
      color: s.color?.clone() ?? new Color(1, 1, 1),
      map: s.map ?? null,
      normalMap: s.normalMap ?? null,
      alphaMap: s.alphaMap ?? null,
      vertexColors,
      // Blending makes no sense per character, so see-through textures become cut-outs.
      alphaTest: s.alphaTest || (s.transparent && (s.map || s.alphaMap) ? 0.4 : 0),
    })
    if (s.normalMap && s.normalScale) m.normalScale.copy(s.normalScale)
    if (s.emissive && s.emissiveMap) {
      m.emissive.copy(s.emissive)
      m.emissiveMap = s.emissiveMap
      m.emissiveIntensity = s.emissiveIntensity ?? 1
    }
    m.visible = source.visible
    return m
  }

  setFlat(flat: boolean) {
    if (flat === this.flat) return
    this.flat = flat
    for (const m of this.live) {
      m.flatShading = flat
      m.needsUpdate = true
    }
  }

  dispose() {
    for (const m of [...this.live]) m.dispose()
  }
}
