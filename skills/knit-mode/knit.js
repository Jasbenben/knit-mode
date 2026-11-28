// knit-mode for three.js: your whole game turns into knitted wool.
//
// Every material becomes knitted yarn: stockinette "V" stitches with real bumps, darker gaps and
// a little colour wobble per stitch, a halo of fuzz (shell layers) that glows when backlit, and a
// purl ridge along hard edges like a seam. Colours snap to a yarn palette. The floor becomes a
// chunky knitted blanket, characters become plushies with button eyes and stitched mouths, and
// the light turns soft and warm. Effects become yarn: pom-poms for explosions, yarn strands for
// fire and beams.
//
//   import { KnitMode } from './knit.js';
//   const knit = new KnitMode(renderer, scene, camera, { colorFor, characters: [hero.root] });
//   knit.enable();
//   knit.bindKey('KeyN');
//   // in the loop, instead of renderer.render(scene, camera):
//   knit.render(scene, camera);
//
// Only depends on three (r155+). No image files: every pattern is made in the shader.

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Yarn palette: rich but slightly muted, like real wool
// ---------------------------------------------------------------------------

export const YARN = {
  cream: 0xefe3cc,
  oatmeal: 0xd6c09c,
  honey: 0xe0a94a,
  mustard: 0xd39a2c,
  rust: 0xb5532e,
  tomato: 0xc9443a,
  berry: 0x9b2f4e,
  rose: 0xd77a8c,
  blush: 0xe8b1a5,
  lilac: 0xa48dc2,
  plum: 0x6e3d6b,
  navy: 0x2f3d66,
  denim: 0x4e73a8,
  sky: 0x8fbcd9,
  teal: 0x2f8a86,
  mint: 0x9fd0b8,
  sage: 0x9db38a,
  moss: 0x6c8f43,
  forest: 0x3d6a44,
  caramel: 0xb07945,
  chocolate: 0x6a4330,
  charcoal: 0x3c3940,
  dove: 0xa8a4a7,
};

const _c = new THREE.Color();
function srgbOf(hex) {
  // three.js Colors are linear; compare palette entries in sRGB for a perceptual match
  return new THREE.Color(hex).convertLinearToSRGB();
}
const YARN_SRGB = Object.fromEntries(Object.entries(YARN).map(([k, v]) => [k, new THREE.Color().setHex(v, THREE.SRGBColorSpace).convertLinearToSRGB()]));

/** Nearest yarn colour (by redmean distance in sRGB) for any colour. */
export function nearestYarn(color) {
  const c = color.isColor ? color.clone().convertLinearToSRGB() : srgbOf(color);
  let best = 'cream';
  let bd = Infinity;
  for (const [k, y] of Object.entries(YARN_SRGB)) {
    const rm = (c.r + y.r) / 2;
    const dr = c.r - y.r, dg = c.g - y.g, db = c.b - y.b;
    const d = (2 + rm) * dr * dr + 4 * dg * dg + (3 - rm) * db * db;
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return YARN[best];
}

// Default colours for grey prototypes, by name (checked on the mesh and its parents, nearest first).
const NAME_COLOURS = [
  [/pupil|iris/i, ['charcoal']],
  [/eye/i, ['cream']],
  [/mouth|lips|tongue/i, ['berry']],
  [/nostril/i, ['charcoal']],
  [/hat|cap|helmet/i, ['caramel', 'rust', 'navy']],
  [/handle|hilt|grip/i, ['chocolate']],
  [/guard/i, ['mustard']],
  [/mitten|glove|hand(?!le)/i, ['tomato']],
  [/foot|feet|shoe|boot/i, ['chocolate']],
  [/blade|sword|knife|axe|spear/i, ['dove']],
  [/horn|tooth|teeth|claw|spike|fang|bone/i, ['cream']],
  [/belly/i, ['mustard']],
  [/wing/i, ['plum']],
  [/dragon|boss|monster|enemy|beast|creature/i, ['teal']],
  [/hero|player|bean|character/i, ['honey']],
  [/leaf|leaves|bush|grass|foliage|canopy|hedge/i, ['moss', 'forest', 'sage']],
  [/trunk|wood|log|fence|plank|post|rail|branch|crate|barrel/i, ['caramel', 'chocolate']],
  [/roof/i, ['tomato', 'navy', 'rust', 'plum']],
  [/door/i, ['chocolate']],
  [/window|glass/i, ['sky']],
  [/chimney|brick/i, ['rust']],
  [/bulb|light|lantern|flame/i, ['mustard']],
  [/lamp|pole|metal|iron|steel/i, ['charcoal']],
  [/wall|house|home|building|hut|shop|tower/i, ['cream', 'blush', 'sky', 'mustard', 'mint']],
  [/rock|boulder|stone|cliff|pebble/i, ['dove', 'oatmeal']],
  [/path|road|street|sand|dirt/i, ['oatmeal']],
  [/water|sea|lake|river/i, ['denim']],
  [/ground|floor|terrain|land/i, ['sage']],
];
const FALLBACK = ['rose', 'denim', 'mustard', 'teal', 'lilac', 'sage', 'rust', 'sky'];

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function pathKey(o) {
  const parts = [];
  for (let n = o; n; n = n.parent) {
    const same = n.parent ? n.parent.children.filter((c) => c.name === n.name) : [n];
    parts.push(`${n.name}#${same.indexOf(n)}`);
  }
  return parts.join('/');
}

// Index of `o`'s nearest matching parent group (or, failing that, itself) among its same-named siblings,
// so each house gets its own wall colour.
function groupIndexOf(o, re) {
  for (let n = o.parent; n; n = n.parent) {
    if (n.name && re.test(n.name) && n.parent) {
      const sibs = n.parent.children.filter((c) => c.name === n.name);
      if (sibs.length > 1) return sibs.indexOf(n);
    }
  }
  for (let n = o; n; n = n.parent) {
    if (n.name && re.test(n.name) && n.parent) {
      const sibs = n.parent.children.filter((c) => c.name === n.name);
      return sibs.indexOf(n);
    }
  }
  return 0;
}

/** The colour knit-mode picks for a mesh when you don't give one: snaps real colours, guesses for grey. */
export function guessYarn(mesh, material) {
  const col = material?.color;
  if (col) {
    const s = col.clone().convertLinearToSRGB();
    const hsl = s.getHSL({});
    if (hsl.s > 0.14 && hsl.l > 0.06 && hsl.l < 0.97) return nearestYarn(col);
  }
  for (let n = mesh; n; n = n.parent) {
    if (!n.name) continue;
    for (const [re, names] of NAME_COLOURS) {
      if (re.test(n.name)) {
        const idx = names.length > 1 ? groupIndexOf(mesh, re) + (re.source.includes('leaf') ? hashString(pathKey(mesh)) : 0) : 0;
        return YARN[names[idx % names.length]];
      }
    }
  }
  return YARN[FALLBACK[hashString(pathKey(mesh)) % FALLBACK.length]];
}

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------

const KNIT_COMMON = /* glsl */ `
uniform float uKnitTime;
uniform float uKnitLodScale;
float knitHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float knitHash3( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float knitNoise( vec3 p ) {
  vec3 i = floor( p ); vec3 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( knitHash3( i ), knitHash3( i + vec3( 1, 0, 0 ) ), f.x ), mix( knitHash3( i + vec3( 0, 1, 0 ) ), knitHash3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( knitHash3( i + vec3( 0, 0, 1 ) ), knitHash3( i + vec3( 1, 0, 1 ) ), f.x ), mix( knitHash3( i + vec3( 0, 1, 1 ) ), knitHash3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// One leg of a knit stitch: a slanted, rounded lobe with twisted plies.
float knitLobe( vec2 f, vec2 c, float ang, out float ply ) {
  vec2 d = f - c;
  float cs = cos( ang ), sn = sin( ang );
  d = vec2( cs * d.x - sn * d.y, sn * d.x + cs * d.y );
  vec2 e = d / vec2( 0.225, 0.5 );
  float r = dot( e, e );
  ply = sin( ( d.y * 7.0 + d.x * 9.0 ) * 6.2831 );
  return sqrt( max( 0.0, 1.0 - r ) );
}
// Stockinette: rows of "V"s. p is in stitch units (x across, y up). Returns height 0..1.
float knitStitch( vec2 p, out vec2 cell, out float ply ) {
  vec2 q = vec2( p.x, p.y / 0.8 );
  float h = 0.0; ply = 0.0; cell = floor( q );
  for ( int j = -1; j <= 1; j++ ) {
    vec2 cc = floor( q ) + vec2( 0.0, float( j ) );
    vec2 f = q - cc - vec2( 0.5 );
    float p1, p2;
    float a = knitLobe( f, vec2( -0.21, 0.06 ), -0.45, p1 );
    float b = knitLobe( f, vec2( 0.21, 0.06 ), 0.45, p2 );
    if ( a > h ) { h = a; ply = p1; cell = cc; }
    if ( b > h ) { h = b; ply = p2; cell = cc + vec2( 0.5, 0.0 ); }
  }
  return h;
}
`;

const KNIT_VERT_HEAD = /* glsl */ `
varying vec3 vKnitPos;
varying vec3 vKnitNrm;
varying vec2 vKnitUv;
uniform vec3 uKnitScale;
uniform float uFuzzLen;
uniform float uShellCount;
varying float vShell;
`;
const KNIT_VERT_POS = /* glsl */ `
vKnitPos = transformed * uKnitScale;
vKnitNrm = normalize( objectNormal / max( uKnitScale, vec3( 1e-6 ) ) );
vKnitUv = uv;
vShell = 0.0;
#ifdef KNIT_SHELL
  vShell = ( float( gl_InstanceID ) + 1.0 ) / uShellCount;
  transformed += objectNormal * uFuzzLen * vShell / max( max( uKnitScale.x, uKnitScale.y ), uKnitScale.z );
#endif
`;

const KNIT_FRAG_HEAD = /* glsl */ `
varying vec3 vKnitPos;
varying vec3 vKnitNrm;
varying vec2 vKnitUv;
varying float vShell;
uniform float uStitch;
uniform float uKnitMode;   // 0 triplanar, 1 uv, 2 rope, 3 pompom
uniform vec2 uUvStitch;
uniform float uKnitSeed;
uniform vec3 uKnitRimCol;
uniform float uKnitRim;
uniform vec3 uKeyDir;
uniform float uBlanket;
uniform vec3 uStripeA;
uniform vec3 uStripeB;
uniform vec3 uStripeC;
float knitH;
float knitAO;
float knitVar;
vec2 knitCell;
vec2 knitP2;

float knitSample( vec2 p, out vec2 cell, out float ply ) { return knitStitch( p / uStitch + uKnitSeed, cell, ply ); }

void knitEval() {
  float ply = 0.0;
  vec2 cell = vec2( 0.0 );
  float h = 0.0;
  // level of detail: how many stitches fall in one pixel. Far away the stitches fade to a soft
  // yarn texture instead of turning to noise (and the shader skips the work).
  float knitLod = length( fwidth( vKnitPos ) ) / uStitch * uKnitLodScale;
  float detail = 1.0 - smoothstep( 0.3, 0.75, knitLod );
  if ( uKnitMode < 0.5 ) {
    // triplanar in object space (scaled to world size); rows run horizontally on the sides
    vec3 n = abs( normalize( vKnitNrm ) );
    vec3 w = pow( n, vec3( 8.0 ) );
    w /= ( w.x + w.y + w.z );
    vec2 px = vec2( vKnitPos.z * sign( vKnitNrm.x ), vKnitPos.y );
    vec2 py = vec2( vKnitPos.x, vKnitPos.z * sign( vKnitNrm.y ) ) + 37.0;
    vec2 pz = vec2( - vKnitPos.x * sign( vKnitNrm.z ), vKnitPos.y ) + 71.0;
    knitP2 = ( w.x > w.y && w.x > w.z ? px : ( w.y > w.z ? py : pz ) ) / uStitch;
    if ( detail < 0.01 ) {
      h = 0.55;
      cell = floor( vec2( knitP2.x, knitP2.y / 0.8 ) + uKnitSeed );
    } else if ( max( w.x, max( w.y, w.z ) ) > 0.9 ) {
      // one projection dominates (most pixels): sample just that one
      h = knitSample( knitP2 * uStitch, cell, ply );
    } else {
      vec2 c1, c2, c3; float p1 = 0.0, p2 = 0.0, p3 = 0.0;
      float hx = 0.0, hy = 0.0, hz = 0.0;
      if ( w.x > 0.02 ) hx = knitSample( px, c1, p1 );
      if ( w.y > 0.02 ) hy = knitSample( py, c2, p2 );
      if ( w.z > 0.02 ) hz = knitSample( pz, c3, p3 );
      h = hx * w.x + hy * w.y + hz * w.z;
      ply = p1 * w.x + p2 * w.y + p3 * w.z;
      cell = w.x > w.y && w.x > w.z ? c1 : ( w.y > w.z ? c2 + 100.0 : c3 + 200.0 );
    }
  } else if ( uKnitMode < 1.5 ) {
    knitP2 = vKnitUv * uUvStitch;
    h = knitStitch( knitP2 + uKnitSeed, cell, ply );
  } else if ( uKnitMode < 2.5 ) {
    // rope / purl ridge / yarn strand: diagonal twisted plies along the tube (uv.y along, uv.x around)
    float t = vKnitUv.y * uUvStitch.y + vKnitUv.x * 2.0;
    knitP2 = vec2( vKnitUv.x * 3.0, vKnitUv.y * uUvStitch.y );
    ply = sin( t * 6.2831 );
    h = 0.55 + 0.45 * ply;
    cell = vec2( floor( t ), 0.0 );
  } else {
    // pom-pom: dense fibres all over
    float f = knitNoise( vKnitPos / uStitch * 9.0 ) * 0.6 + knitNoise( vKnitPos / uStitch * 23.0 ) * 0.4;
    h = f;
    ply = f * 2.0 - 1.0;
    cell = vec2( 0.0 );
    knitP2 = vec2( vKnitPos.x + vKnitPos.z, vKnitPos.y ) / uStitch;
  }
  if ( uKnitMode < 1.5 ) h = mix( 0.55, h, detail );
  knitH = h;
  knitAO = smoothstep( 0.0, 0.55, h );
  knitVar = knitHash( cell + uKnitSeed ) - 0.5;
  knitCell = cell;
  // fine fibre noise on top of everything (near the camera only)
  if ( detail > 0.01 ) knitH += ( ( knitNoise( vKnitPos / uStitch * 14.0 ) - 0.5 ) * 0.12 + ply * 0.05 ) * detail;
}
`;

const KNIT_FRAG_COLOR = /* glsl */ `
knitEval();
#ifdef KNIT_SHELL
{
  // fuzz: round fibres, thinner toward the tip of the halo, fewer in the gaps between stitches
  vec2 fq = knitP2 * 26.0;
  vec2 fc = floor( fq );
  float fr = knitHash( fc + 3.1 );
  vec2 fo = vec2( knitHash( fc + 7.7 ), knitHash( fc + 1.3 ) );
  float fd = length( fract( fq ) - fo * 0.6 - 0.2 );
  float rad = 0.42 * ( 1.0 - pow( vShell, 0.85 ) ) * ( 0.45 + 0.55 * fr ) * ( 0.55 + 0.45 * knitAO );
  if ( fd > rad || fr < 0.25 ) discard;
  diffuseColor.rgb *= 1.0 + 0.22 * vShell;
}
#endif
if ( uBlanket > 0.5 ) {
  float row = floor( knitCell.y / 6.0 );
  float k = mod( row, 4.0 );
  diffuseColor.rgb = k < 1.0 ? uStripeA : ( k < 2.0 ? uStripeB : ( k < 3.0 ? uStripeA : uStripeC ) );
}
diffuseColor.rgb *= ( 0.52 + 0.48 * knitAO ) * ( 1.0 + knitVar * 0.12 );
`;

const KNIT_FRAG_NORMAL = /* glsl */ `
{
  vec3 kSurf = - vViewPosition;
  vec3 kSx = dFdx( kSurf );
  vec3 kSy = dFdy( kSurf );
  vec3 kR1 = cross( kSy, normal );
  vec3 kR2 = cross( normal, kSx );
  float kDet = dot( kSx, kR1 ) * faceDirection;
  float hh = knitH * uStitch * 0.16;
  vec2 kDh = vec2( dFdx( hh ), dFdy( hh ) );
  vec3 kGrad = sign( kDet ) * ( kDh.x * kR1 + kDh.y * kR2 );
  normal = normalize( abs( kDet ) * normal - kGrad );
}
`;

const KNIT_FRAG_EMISSIVE = /* glsl */ `
{
  // soft bright rim: wool fibres catch light at grazing angles and glow when backlit
  vec3 V = normalize( vViewPosition );
  float ndv = 1.0 - clamp( abs( dot( normal, V ) ), 0.0, 1.0 );
  float back = clamp( dot( -V, uKeyDir ), 0.0, 1.0 );
  float rim = pow( ndv, 2.2 ) * ( 0.35 + 1.2 * back * back );
  totalEmissiveRadiance += uKnitRimCol * rim * uKnitRim * ( 0.6 + 0.4 * knitAO );
}
`;

function patchKnit(mat, uniforms, { shell = false } = {}) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + KNIT_COMMON + KNIT_VERT_HEAD)
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + KNIT_VERT_POS);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + KNIT_COMMON + KNIT_FRAG_HEAD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + KNIT_FRAG_COLOR)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + KNIT_FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + KNIT_FRAG_EMISSIVE);
  };
  if (shell) mat.defines = { ...(mat.defines || {}), KNIT_SHELL: '' };
  mat.customProgramCacheKey = () => 'knit-v1' + (shell ? '-shell' : '');
}

function knitUniforms(shared, { stitch, mode = 0, uvStitch = [1, 1], seed = 0, rimCol, scale, blanket = null, fuzzLen = 0.02, shells = 4 }) {
  return {
    uKnitTime: shared.uKnitTime,
    uKnitLodScale: shared.uKnitLodScale,
    uKeyDir: shared.uKeyDir,
    uKnitRim: shared.uKnitRim,
    uShellCount: shared.uShellCount ?? { value: shells },
    uStitch: { value: stitch },
    uKnitMode: { value: mode },
    uUvStitch: { value: new THREE.Vector2(...uvStitch) },
    uKnitSeed: { value: seed },
    uKnitRimCol: { value: rimCol },
    uKnitScale: { value: scale || new THREE.Vector3(1, 1, 1) },
    uFuzzLen: { value: fuzzLen },
    uBlanket: { value: blanket ? 1 : 0 },
    uStripeA: { value: new THREE.Color(blanket ? blanket[0] : 0xffffff) },
    uStripeB: { value: new THREE.Color(blanket ? blanket[1] : 0xffffff) },
    uStripeC: { value: new THREE.Color(blanket ? blanket[2] : 0xffffff) },
  };
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

// Are the UVs clean enough to knit along? (even texel density, not too stretched)
function uvStitchScale(geo, stitch) {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!uv) return null;
  const idx = geo.index;
  const n = idx ? idx.count / 3 : pos.count / 3;
  if (n < 2 || n > 200000) return null;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const su = [];
  const sv = [];
  const step = Math.max(1, Math.floor(n / 4000));
  for (let t = 0; t < n; t += step) {
    const i0 = idx ? idx.getX(3 * t) : 3 * t, i1 = idx ? idx.getX(3 * t + 1) : 3 * t + 1, i2 = idx ? idx.getX(3 * t + 2) : 3 * t + 2;
    a.fromBufferAttribute(pos, i0); b.fromBufferAttribute(pos, i1); c.fromBufferAttribute(pos, i2);
    const e1 = b.clone().sub(a), e2 = c.clone().sub(a);
    const du1 = uv.getX(i1) - uv.getX(i0), dv1 = uv.getY(i1) - uv.getY(i0);
    const du2 = uv.getX(i2) - uv.getX(i0), dv2 = uv.getY(i2) - uv.getY(i0);
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) return null; // degenerate or overlapping UVs
    const T = e1.clone().multiplyScalar(dv2).sub(e2.clone().multiplyScalar(dv1)).divideScalar(det); // dP/du
    const B = e2.clone().multiplyScalar(du1).sub(e1.clone().multiplyScalar(du2)).divideScalar(det); // dP/dv
    su.push(T.length());
    sv.push(B.length());
  }
  const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
  const cv = (x) => {
    const m = mean(x);
    return Math.sqrt(mean(x.map((v) => (v - m) ** 2))) / Math.max(m, 1e-9);
  };
  const mu = mean(su), mv = mean(sv);
  if (cv(su) > 0.18 || cv(sv) > 0.18 || mu / mv > 1.5 || mv / mu > 1.5) return null;
  return [mu / stitch, mv / stitch];
}

// Purl ridges along hard edges: thin twisted tubes merged into one geometry.
function seamGeometry(geo, radius, maxSegs = 260) {
  const edges = new THREE.EdgesGeometry(geo, 35);
  const p = edges.attributes.position;
  const nSeg = p.count / 2;
  if (!nSeg || nSeg > maxSegs) return null;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  const R = 6;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  let base = 0;
  let along = 0;
  for (let s = 0; s < nSeg; s++) {
    a.fromBufferAttribute(p, 2 * s);
    b.fromBufferAttribute(p, 2 * s + 1);
    d.subVectors(b, a);
    const len = d.length();
    if (len < 1e-5) continue;
    d.divideScalar(len);
    u.set(0, 1, 0);
    if (Math.abs(d.dot(u)) > 0.9) u.set(1, 0, 0);
    u.cross(d).normalize();
    v.crossVectors(d, u).normalize();
    for (let e = 0; e < 2; e++) {
      const o = e ? b : a;
      for (let r = 0; r <= R; r++) {
        const th = (r / R) * Math.PI * 2;
        const nx = u.x * Math.cos(th) + v.x * Math.sin(th);
        const ny = u.y * Math.cos(th) + v.y * Math.sin(th);
        const nz = u.z * Math.cos(th) + v.z * Math.sin(th);
        positions.push(o.x + nx * radius, o.y + ny * radius, o.z + nz * radius);
        normals.push(nx, ny, nz);
        uvs.push(r / R, (along + (e ? len : 0)) / radius);
      }
    }
    for (let r = 0; r < R; r++) {
      const i0 = base + r, i1 = base + r + 1, j0 = base + R + 1 + r, j1 = base + R + 2 + r;
      indices.push(i0, j0, i1, i1, j0, j1);
    }
    base += 2 * (R + 1);
    along += len;
  }
  edges.dispose();
  if (!positions.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}

function worldScaleOf(o, target = new THREE.Vector3()) {
  o.updateWorldMatrix(true, false);
  const e = o.matrixWorld.elements;
  return target.set(Math.hypot(e[0], e[1], e[2]), Math.hypot(e[4], e[5], e[6]), Math.hypot(e[8], e[9], e[10]));
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

const DEFAULTS = {
  stitch: 0.15, // stitch width in metres
  characterStitch: 0.09, // finer stitches on characters, so they read as knitted toys
  groundStitch: 0.36, // chunkier on the floor
  colorFor: null, // (mesh, originalMaterial) => hex or null (null = snap the game's colour / guess by name)
  quality: 'auto', // 'auto' | 'high' | 'medium' | 'low'
  shells: { high: 5, medium: 3, low: 2 },
  lodScale: { high: 1, medium: 1.5, low: 2.2 }, // higher = stitches fade out closer to the camera (cheaper)
  fuzz: 0.03, // metres the fuzz reaches out
  rim: 0.9, // strength of the bright wool rim
  seams: true, // purl ridges along hard edges
  ground: null, // (mesh) => true for floor meshes; default: by name or a big flat mesh
  blanket: ['sage', 'cream', 'mustard'], // floor stripes (YARN names or hex)
  lights: true, // soft warm studio lights (the game's own are hidden while knit is on)
  shadows: true,
  shadowExtent: 24, // half-size of the shadow box around shadowCenter, in world units
  shadowCenter: [0, 0, 0],
  backdrop: true, // knitted sky
  sky: 'sky',
  characters: null, // array of objects to make into plushies (default: found by name)
  faces: true, // button eyes and stitched mouths
  looseThread: true,
  buttonColor: 0x4a3340,
  hideEffects: true, // hide see-through / additive effect meshes while knit is on (replace them with pompoms() and yarnBeam())
  skip: null, // (obj) => true to leave an object alone
  worldScale: 1, // metres per world unit
  clock: null, // () => seconds, makes knit a pure function of that clock (video renders)
};

function yarnHex(v) {
  return typeof v === 'string' ? YARN[v] ?? new THREE.Color(v).getHex() : v;
}

function defaultSkip(o) {
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  return mats.some((m) => !m || m.isShaderMaterial || m.isRawShaderMaterial || m.blending === THREE.AdditiveBlending || m.isPointsMaterial || m.isLineBasicMaterial || m.isSpriteMaterial);
}

function isEffect(o) {
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  return mats.some((m) => m && (m.blending === THREE.AdditiveBlending || (m.transparent && m.opacity < 0.999 && !m.map)));
}

// ---------------------------------------------------------------------------
// Pom-poms (instanced, analytic bounces: a pure function of time)
// ---------------------------------------------------------------------------

class Pompoms {
  constructor(knit, cap = 140) {
    this.knit = knit;
    this.cap = cap;
    const geo = new THREE.IcosahedronGeometry(0.5, 3);
    const u = knitUniforms(knit.shared, { stitch: 0.12, mode: 3, rimCol: new THREE.Color(0xffffff), fuzzLen: 0.09 });
    const mat = new THREE.MeshStandardMaterial({ roughness: 1 });
    patchKnit(mat, u);
    mat.name = 'knit-pompom';
    this.layers = 4;
    const su = { ...u, uShellCount: { value: this.layers }, uFuzzLen: { value: 0.11 } };
    const smat = new THREE.MeshStandardMaterial({ roughness: 1 });
    patchKnit(smat, su, { shell: true });
    this.body = new THREE.InstancedMesh(geo, mat, cap);
    this.shell = new THREE.InstancedMesh(geo, smat, cap * this.layers);
    // shells read gl_InstanceID / cap as the layer: patch the shell to use that layer index
    smat.onBeforeCompile = ((orig) => (shader) => {
      orig(shader);
      shader.vertexShader = shader.vertexShader.replace('vShell = ( float( gl_InstanceID ) + 1.0 ) / uShellCount;', `vShell = ( floor( float( gl_InstanceID ) / ${cap}.0 ) + 1.0 ) / uShellCount;`);
    })(smat.onBeforeCompile);
    smat.customProgramCacheKey = () => 'knit-pompom-shell-' + cap;
    for (const m of [this.body, this.shell]) {
      m.name = 'knit-pompoms';
      m.frustumCulled = false;
      m.castShadow = m === this.body;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count * 3), 3);
      m.userData.knitInternal = true;
    }
    this.items = [];
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  attach(scene) {
    scene.add(this.body, this.shell);
  }

  spawn(p0, v0, color, size, t0, groundY) {
    const g = 9.8 / this.knit.opts.worldScale;
    const segs = [];
    let p = p0.clone();
    let v = v0.clone();
    let t = 0;
    for (let b = 0; b < 6; b++) {
      const gy = groundY + size * 0.5;
      const A = -0.5 * g, B = v.y, C = p.y - gy;
      const disc = B * B - 4 * A * C;
      const s = disc < 0 ? 0 : (-B - Math.sqrt(disc)) / (2 * A);
      segs.push({ t, p: p.clone(), v: v.clone(), dur: Math.max(0, s) });
      t += Math.max(0, s);
      p = new THREE.Vector3(p.x + v.x * s, gy, p.z + v.z * s);
      const impact = v.y - g * s;
      v = new THREE.Vector3(v.x * 0.7, -impact * 0.62, v.z * 0.7); // boing
      if (Math.abs(v.y) < 0.5) break;
    }
    segs.push({ t, p: p.clone(), v: new THREE.Vector3(), dur: Infinity });
    this.items.push({ t0, segs, color: new THREE.Color(color), size, landT: t });
    if (this.items.length > this.cap * 3) this.items.splice(0, this.items.length - this.cap * 3);
  }

  clear() {
    this.items.length = 0;
    this.body.count = this.shell.count = 0;
  }

  update(now) {
    const g = 9.8 / this.knit.opts.worldScale;
    const alive = this.items.filter((it) => now >= it.t0 && now - it.t0 < it.landT + 3.5);
    alive.sort((a, b) => b.t0 - a.t0);
    alive.length = Math.min(alive.length, this.cap);
    let i = 0;
    for (const it of alive) {
      const age = now - it.t0;
      let seg = it.segs[0];
      for (const s of it.segs) if (age >= s.t) seg = s;
      const dt = Math.min(age - seg.t, seg.dur === Infinity ? 0 : seg.dur);
      this._p.set(seg.p.x + seg.v.x * dt, seg.p.y + seg.v.y * dt - 0.5 * g * dt * dt, seg.p.z + seg.v.z * dt);
      // squash on each landing
      let squash = 1;
      for (const s of it.segs) {
        const since = age - s.t;
        if (s.t > 0 && since >= 0 && since < 0.12) squash = 1 - 0.3 * Math.sin((since / 0.12) * Math.PI);
      }
      const shrink = 1 - Math.min(1, Math.max(0, (age - it.landT - 3) / 0.5));
      const pop = Math.min(1, age / 0.08);
      const s = it.size * shrink * pop;
      this._s.set(s / Math.sqrt(squash), s * squash, s / Math.sqrt(squash));
      this._q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.t0 * 13.1);
      this._m.compose(this._p, this._q, this._s);
      this.body.setMatrixAt(i, this._m);
      this.body.instanceColor.setXYZ(i, it.color.r, it.color.g, it.color.b);
      for (let l = 0; l < this.layers; l++) {
        this.shell.setMatrixAt(l * this.cap + i, this._m);
        this.shell.instanceColor.setXYZ(l * this.cap + i, it.color.r, it.color.g, it.color.b);
      }
      i++;
    }
    this.body.count = i;
    // shells: draw all layers; unused slots in each layer get a zero-scale matrix
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let l = 0; l < this.layers; l++) for (let k = i; k < this.cap; k++) this.shell.setMatrixAt(l * this.cap + k, zero);
    this.shell.count = i ? this.cap * this.layers : 0;
    for (const m of [this.body, this.shell]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Yarn strands (fire, beams, trails): tubes along curves that extend, coil and unravel
// ---------------------------------------------------------------------------

const STRAND_VERT = /* glsl */ `
attribute vec4 aStrand;      // phase, radius scale, spread, length scale
uniform vec3 uOrigin;
uniform vec3 uDir;
uniform float uLen;
uniform float uGrow;
uniform float uUnravel;
uniform float uSpread;
uniform float uRadius;
uniform float uCoil;
uniform float uT;
vec3 strandAt( float t ) {
  vec3 d = normalize( uDir );
  vec3 up = abs( d.y ) > 0.95 ? vec3( 1.0, 0.0, 0.0 ) : vec3( 0.0, 1.0, 0.0 );
  vec3 U = normalize( cross( d, up ) );
  vec3 V = cross( U, d );
  float L = uLen * aStrand.w * uGrow;
  float ph = aStrand.x;
  float r = ( 0.08 + t * aStrand.z ) * uSpread;
  float a = ph + t * uCoil * 6.2831 - uT * 7.0;
  vec3 p = uOrigin + d * ( t * L );
  p += ( U * cos( a ) + V * sin( a ) ) * r;
  // whip: a travelling wave
  p += ( U * sin( t * 9.0 - uT * 14.0 + ph * 3.0 ) + V * cos( t * 7.0 - uT * 11.0 + ph ) ) * 0.12 * t * uSpread;
  // unravel: the strands go slack and droop as they let go
  p.y -= uUnravel * t * t * L * 0.45;
  p += ( U * cos( ph * 5.0 ) + V * sin( ph * 5.0 ) ) * uUnravel * t * L * 0.25;
  return p;
}
`;

// ---------------------------------------------------------------------------
// KnitMode
// ---------------------------------------------------------------------------

export class KnitMode {
  constructor(renderer, scene, camera, options = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.opts = { ...DEFAULTS, ...options, shells: { ...DEFAULTS.shells, ...(options.shells || {}) }, lodScale: { ...DEFAULTS.lodScale, ...(options.lodScale || {}) } };
    this.enabled = false;
    this.time = 0;
    this.tier = this.opts.quality === 'auto' ? 'high' : this.opts.quality;
    this.shared = {
      uKnitTime: { value: 0 },
      uKnitLodScale: { value: this.opts.lodScale[this.tier] ?? 1 },
      uKeyDir: { value: new THREE.Vector3(0, 0, 1) },
      uKnitRim: { value: this.opts.rim },
    };
    this._meshes = new Map(); // mesh -> record
    this._added = new Set();
    this._hidden = new Set();
    this._lights = null;
    this._savedLights = [];
    this._threads = [];
    this._beams = new Set();
    this._key = null;
    this._frameTimes = [];
    this._lastReal = null;
    this.pompomFx = null;
  }

  get now() {
    return this.opts.clock ? this.opts.clock() : this.time;
  }

  enable() {
    if (this.enabled) return this;
    this.enabled = true;
    this._setupLights();
    if (!this.pompomFx) this.pompomFx = new Pompoms(this);
    this.pompomFx.attach(this.scene);
    this._convertAll();
    return this;
  }

  disable() {
    if (!this.enabled) return this;
    this.enabled = false;
    for (const [mesh, r] of this._meshes) {
      mesh.material = r.material;
      mesh.castShadow = r.castShadow;
      mesh.receiveShadow = r.receiveShadow;
      delete mesh.userData.knitDone;
      this._disposeRecord(r);
    }
    this._meshes.clear();
    for (const c of this._plushed || []) delete c.userData.knitPlush;
    this._plushed = new Set();
    for (const o of this._added) o.removeFromParent();
    this._added.clear();
    for (const o of this._hidden) o.visible = true;
    this._hidden.clear();
    this._threads.length = 0;
    for (const b of this._beams) b.dispose();
    this._beams.clear();
    this.pompomFx?.clear();
    this.pompomFx?.body.removeFromParent();
    this.pompomFx?.shell.removeFromParent();
    this._teardownLights();
    return this;
  }

  toggle(on = !this.enabled) {
    return on ? this.enable() : this.disable();
  }

  bindKey(code = 'KeyN') {
    if (this._key) removeEventListener('keydown', this._key);
    this._key = (e) => {
      if (e.code === code && !e.repeat) this.toggle();
    };
    addEventListener('keydown', this._key);
    return this;
  }

  setQuality(tier) {
    this.tier = tier;
    this.shared.uKnitLodScale.value = this.opts.lodScale[tier] ?? 1;
    const n = this.opts.shells[tier];
    for (const [, r] of this._meshes) {
      if (!r.shell) continue;
      const c = Math.min(r.ground ? Math.min(2, n) : n, r.shell.instanceMatrix.count);
      r.shell.count = c;
      r.shell.userData.shellUniforms.uShellCount.value = c;
    }
  }

  /** Replace renderer.render(scene, camera) with this. */
  render(scene = this.scene, camera = this.camera) {
    this.update();
    this.renderer.render(scene, camera);
  }

  /** Per-frame work without rendering (use with an EffectComposer). */
  update(dt) {
    const real = performance.now() / 1000;
    if (dt === undefined) dt = this._lastReal === null ? 1 / 60 : Math.min(0.1, real - this._lastReal);
    this._lastReal = real;
    this.time += dt;
    if (!this.enabled) return;
    this._autoQuality(dt);
    if ((this._frame = (this._frame || 0) + 1) % 30 === 0) this._collect();
    this._convertAll();
    const now = this.now;
    this.shared.uKnitTime.value = now;
    // key light direction in view space, for the backlit glow
    if (this._key3) {
      const d = this._key3.position.clone().sub(this._key3.target.position).normalize();
      this.camera.updateMatrixWorld();
      this.shared.uKeyDir.value.copy(d).transformDirection(this.camera.matrixWorldInverse);
    }
    if (this._backdrop) this._backdrop.position.copy(this.camera.getWorldPosition(new THREE.Vector3()));
    this.pompomFx?.update(now);
    for (const t of this._threads) t.update(now);
    for (const b of this._beams) b._update(now);
  }

  /** Explosion replacement: a burst of bouncing pom-poms. */
  pompoms(position, { count = 34, colors = ['tomato', 'mustard', 'rose', 'sky', 'mint', 'lilac', 'cream'], speed = 1, size = 0.34, ground = 0 } = {}) {
    if (!this.enabled || !this.pompomFx) return;
    const rand = mulberry32((Math.floor(position.x * 997) ^ Math.floor(position.z * 991) ^ Math.floor(this.now * 1000)) >>> 0);
    for (let i = 0; i < count; i++) {
      const dir = new THREE.Vector3(rand() - 0.5, 0.55 + rand() * 0.9, rand() - 0.5).normalize();
      const v = dir.multiplyScalar((4 + rand() * 5) * speed / this.opts.worldScale);
      const col = new THREE.Color(yarnHex(colors[Math.floor(rand() * colors.length)]));
      this.pompomFx.spawn(position.clone(), v, col, (size * (0.6 + rand() * 0.8)) / this.opts.worldScale, this.now, ground);
    }
  }

  /**
   * Fire, beams and trails as yarn. Returns a handle: call handle.set(origin, direction) every
   * frame while it lasts (or pass `follow`), and handle.stop() to let the yarn unravel and go.
   */
  yarnBeam({ origin = new THREE.Vector3(), direction = new THREE.Vector3(0, 0, 1), length = 7, strands = 9, colors = ['tomato', 'rust', 'honey', 'tomato', 'mustard', 'berry'], spread = 0.9, radius = 0.085, coil = 1.4, follow = null } = {}) {
    if (!this.enabled) return null;
    const beam = new YarnBeam(this, { origin, direction, length, strands, colors, spread, radius, coil, follow });
    this._beams.add(beam);
    return beam;
  }

  /** A ball of yarn (Group) of the given radius, for props. */
  yarnBall({ radius = 1, color = 'tomato', turns = 26, seed = 3 } = {}) {
    const g = new THREE.Group();
    g.name = 'yarn-ball';
    const core = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.93, 32, 20), new THREE.MeshStandardMaterial({ color: yarnHex(color), roughness: 1 }));
    core.name = 'yarn-ball-core';
    g.add(core);
    const rand = mulberry32(seed);
    const mat = new THREE.MeshStandardMaterial({ color: yarnHex(color), roughness: 1 });
    const u = knitUniforms(this.shared, { stitch: radius * 0.08, mode: 2, uvStitch: [1, 0.25], rimCol: new THREE.Color(yarnHex(color)).lerp(new THREE.Color(1, 1, 1), 0.5), seed: seed });
    patchKnit(mat, u);
    mat.name = 'knit-yarn';
    const geos = [];
    for (let i = 0; i < turns; i++) {
      const axis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const tor = new THREE.TorusGeometry(radius * (0.95 + rand() * 0.05), radius * 0.045, 6, 64);
      tor.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis));
      geos.push(tor);
    }
    const merged = mergeGeos(geos);
    const wraps = new THREE.Mesh(merged, mat);
    wraps.name = 'yarn-ball-wraps';
    wraps.userData.knitDone = true;
    core.userData.knitDone = true;
    g.add(wraps);
    // the core is knitted like everything else
    this._knitMesh(core, true);
    return g;
  }

  /** The knitted material on a mesh (to change its colour at runtime). */
  materialOf(mesh) {
    return this._meshes.get(mesh)?.knit || null;
  }

  dispose() {
    this.disable();
    if (this._key) removeEventListener('keydown', this._key);
  }

  _disposeRecord(r) {
    r.knit?.dispose();
    if (r.shell) {
      r.shell.material.dispose();
      r.shell.removeFromParent();
      this._added.delete(r.shell);
    }
    if (r.seam) {
      r.seam.geometry.dispose();
      r.seam.material.dispose();
      r.seam.removeFromParent();
      this._added.delete(r.seam);
    }
  }

  // forget meshes the game removed from the scene (and free what knit made for them)
  _collect() {
    for (const [mesh, r] of this._meshes) {
      let n = mesh;
      while (n.parent) n = n.parent;
      if (n !== this.scene) {
        this._disposeRecord(r);
        this._meshes.delete(mesh);
        delete mesh.userData.knitDone;
        mesh.material = r.material;
      }
    }
  }

  // ---- internals ----------------------------------------------------------

  _autoQuality(dt) {
    if (this.opts.quality !== 'auto' || this.opts.clock) return;
    this._frameTimes.push(dt);
    if (this._frameTimes.length < 120) return;
    const avg = this._frameTimes.reduce((a, b) => a + b, 0) / this._frameTimes.length;
    this._frameTimes.length = 0;
    if (avg > 1 / 50 && this.tier !== 'low') this.setQuality(this.tier === 'high' ? 'medium' : 'low');
  }

  _isGround(mesh) {
    if (this.opts.ground) return this.opts.ground(mesh);
    if (/ground|floor|terrain|land|grass/i.test(mesh.name)) return true;
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const s = g.boundingBox.getSize(new THREE.Vector3()).multiply(worldScaleOf(mesh));
    const box = new THREE.Box3().setFromObject(mesh);
    const flat = box.max.y - box.min.y < 0.05 * Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    return flat && (box.max.x - box.min.x) * (box.max.z - box.min.z) > 400 * this.opts.worldScale ** -2 && s.length() > 0;
  }

  _skip(o) {
    if (o.userData.knitInternal || o.userData.knitDone) return true;
    if (this.opts.skip && this.opts.skip(o)) return true;
    return defaultSkip(o);
  }

  _convertAll() {
    const todo = [];
    this.scene.traverse((o) => {
      if (!o.isMesh || this._meshes.has(o) || o.userData.knitInternal) return;
      if (o.userData.knitDone) return;
      if (this.opts.hideEffects && isEffect(o) && !(this.opts.skip && this.opts.skip(o))) {
        if (o.visible) {
          o.visible = false;
          this._hidden.add(o);
        }
        return;
      }
      if (this._skip(o)) return;
      todo.push(o);
    });
    if (todo.length)
      this._charSet = new Map(
        this._characters().map((c) => {
          if (c.userData.knitCharH === undefined) c.userData.knitCharH = new THREE.Box3().setFromObject(c).getSize(new THREE.Vector3()).y;
          return [c, c.userData.knitCharH];
        })
      );
    for (const o of todo) this._knitMesh(o);
    if (todo.length && this.opts.faces) this._plushies();
  }

  _knitMesh(mesh, internal = false) {
    const orig = mesh.material;
    const origMat = Array.isArray(orig) ? orig[0] : orig;
    const ws = this.opts.worldScale;
    const ground = this._isGround(mesh);
    let hex = this.opts.colorFor ? this.opts.colorFor(mesh, origMat) : null;
    if (hex === null || hex === undefined) hex = guessYarn(mesh, origMat);
    hex = yarnHex(hex);
    const color = new THREE.Color(hex);
    // characters get finer stitches, scaled to their size (a hero ~0.09 m, a big boss nearer the normal size)
    let charH = 0;
    if (this._charSet) for (const [c, h] of this._charSet) if (c === mesh || isAncestor(c, mesh)) charH = h;
    const charStitch = Math.min(this.opts.stitch * 1.2, Math.max(this.opts.characterStitch, charH * ws * 0.055));
    const stitch = (ground ? this.opts.groundStitch : charH ? charStitch : this.opts.stitch) / ws;
    const scale = worldScaleOf(mesh);
    let mode = 0;
    let uvStitch = [1, 1];
    if (!ground && mesh.geometry.attributes.uv && !mesh.isSkinnedMesh) {
      const s = uvStitchScale(mesh.geometry, stitch / Math.max(1e-6, (scale.x + scale.y + scale.z) / 3));
      if (s) {
        mode = 1;
        uvStitch = s;
      }
    }
    const seed = (hashString(pathKey(mesh)) % 1000) * 0.37;
    const rimCol = color.clone().lerp(new THREE.Color(1, 0.97, 0.9), 0.35).multiplyScalar(ground ? 0.4 : 1);
    const blanket = ground ? this.opts.blanket.map((c) => new THREE.Color(yarnHex(c))) : null;
    const u = knitUniforms(this.shared, { stitch, mode, uvStitch, seed, rimCol, scale, blanket, fuzzLen: this.opts.fuzz / ws });
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 1,
      metalness: 0,
      map: origMat?.map && !ground ? origMat.map : null,
      side: origMat?.side ?? THREE.FrontSide,
      transparent: false,
    });
    if (mat.map) mat.color.set(0xffffff).lerp(color, 0.5);
    mat.name = 'knit';
    patchKnit(mat, u);
    const rec = { material: orig, castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow, knit: mat, ground, shell: null };
    this._meshes.set(mesh, rec);
    mesh.material = Array.isArray(orig) ? orig.map(() => mat) : mat;
    mesh.userData.knitDone = true;
    if (this.opts.shadows) {
      mesh.castShadow = !ground;
      mesh.receiveShadow = true;
    }
    // fuzz shells
    const nShell = this.opts.shells[this.tier];
    if (nShell > 0 && !mesh.isSkinnedMesh && !mesh.isInstancedMesh) {
      const maxShell = Math.max(...Object.values(this.opts.shells));
      const drawn = ground ? Math.min(2, nShell) : nShell;
      const su = { ...u, uShellCount: { value: drawn }, uFuzzLen: { value: (ground ? 0.006 : this.opts.fuzz) / ws } };
      const smat = new THREE.MeshStandardMaterial({ color, roughness: 1, side: mat.side });
      patchKnit(smat, su, { shell: true });
      smat.name = 'knit-fuzz';
      const shell = new THREE.InstancedMesh(mesh.geometry, smat, maxShell);
      for (let i = 0; i < maxShell; i++) shell.setMatrixAt(i, new THREE.Matrix4());
      shell.count = drawn;
      shell.userData.shellUniforms = su;
      shell.name = 'knit-fuzz';
      shell.userData.knitInternal = true;
      shell.castShadow = false;
      shell.receiveShadow = true;
      shell.frustumCulled = mesh.frustumCulled;
      shell.raycast = () => {};
      mesh.add(shell);
      this._added.add(shell);
      rec.shell = shell;
    }
    // purl ridges on hard edges
    if (this.opts.seams && !ground && !mesh.isSkinnedMesh && !mesh.isInstancedMesh) {
      const avgScale = (scale.x + scale.y + scale.z) / 3;
      const sg = seamGeometry(mesh.geometry, (this.opts.stitch * 0.17) / ws / Math.max(avgScale, 1e-6));
      if (sg) {
        const seamCol = color.clone().multiplyScalar(0.82);
        const smu = knitUniforms(this.shared, { stitch, mode: 2, uvStitch: [1, 0.22], seed, rimCol, scale, fuzzLen: 0 });
        const smat = new THREE.MeshStandardMaterial({ color: seamCol, roughness: 1 });
        patchKnit(smat, smu);
        smat.name = 'knit-seam';
        const seam = new THREE.Mesh(sg, smat);
        seam.name = 'knit-seam';
        seam.userData.knitInternal = true;
        seam.castShadow = false;
        seam.receiveShadow = true;
        seam.raycast = () => {};
        mesh.add(seam);
        this._added.add(seam);
        rec.seam = seam;
      }
    }
    return mat;
  }

  _setupLights() {
    this._savedBackground = this.scene.background;
    this._savedShadow = { enabled: this.renderer.shadowMap.enabled, type: this.renderer.shadowMap.type };
    if (this.opts.lights) this._addLights();
    if (this.opts.backdrop) this._addSky();
  }

  _addLights() {
    this._savedLights = [];
    this.scene.traverse((o) => {
      if (o.isLight && !o.userData.knitInternal) {
        this._savedLights.push([o, o.visible, o.intensity]);
        if (o.isDirectionalLight || o.isAmbientLight || o.isHemisphereLight) o.visible = false;
        else o.intensity *= 0.5;
      }
    });
    const g = new THREE.Group();
    g.name = 'knit-lights';
    g.userData.knitInternal = true;
    const hemi = new THREE.HemisphereLight(0xfff1dc, 0x8f7461, 1.25);
    const key = new THREE.DirectionalLight(0xffe0bd, 2.3);
    const sc = new THREE.Vector3(...this.opts.shadowCenter);
    key.position.set(-7, 12, 9).add(sc);
    key.target.position.copy(sc);
    if (this.opts.shadows) {
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048);
      const ext = this.opts.shadowExtent;
      key.shadow.camera.left = key.shadow.camera.bottom = -ext;
      key.shadow.camera.right = key.shadow.camera.top = ext;
      key.shadow.camera.near = 0.5;
      key.shadow.camera.far = 70;
      key.shadow.radius = 4;
      key.shadow.bias = -0.0006;
      key.shadow.normalBias = 0.03;
    }
    const fill = new THREE.DirectionalLight(0xd7e3ff, 0.55);
    fill.position.set(9, 5, 6);
    const back = new THREE.DirectionalLight(0xfff3e2, 1.1);
    back.position.set(3, 7, -12);
    for (const l of [hemi, key, key.target, fill, back]) {
      l.userData.knitInternal = true;
      g.add(l);
    }
    this.scene.add(g);
    this._lights = g;
    this._key3 = back; // the glow comes from the light behind
    this._added.add(g);
  }

  _addSky() {
    {
      // drawn last, far away, with depth test on: it only shades pixels nothing else covers
      const far = this.camera.far && this.camera.far < 1e5 ? this.camera.far : 1000;
      const R = far * 0.85;
      const sky = new THREE.Mesh(new THREE.SphereGeometry(R, 48, 24), new THREE.MeshBasicMaterial({ color: yarnHex(this.opts.sky), side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false }));
      sky.name = 'knit-sky';
      sky.renderOrder = 1e6;
      sky.frustumCulled = false;
      sky.userData.knitInternal = true;
      const skyCol = new THREE.Color(yarnHex(this.opts.sky));
      const u = knitUniforms(this.shared, { stitch: R * 0.022, mode: 0, seed: 5, rimCol: skyCol.clone(), scale: new THREE.Vector3(1, 1, 1) });
      sky.material.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, u);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\n' + KNIT_COMMON + KNIT_VERT_HEAD + '\nvec3 objectNormal;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nobjectNormal = normal;\n' + KNIT_VERT_POS);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\n' + KNIT_COMMON + KNIT_FRAG_HEAD)
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            knitEval();
            float hgt = clamp( normalize( vKnitPos ).y, -0.2, 1.0 );
            diffuseColor.rgb = mix( diffuseColor.rgb * 1.25, diffuseColor.rgb * 0.92, smoothstep( -0.05, 0.6, hgt ) );
            diffuseColor.rgb *= 0.78 + 0.22 * knitAO;`
          );
      };
      sky.material.customProgramCacheKey = () => 'knit-sky';
      this.scene.add(sky);
      this._backdrop = sky;
      this._added.add(sky);
      this.scene.background = new THREE.Color(yarnHex(this.opts.sky));
    }
  }

  _teardownLights() {
    for (const [o, vis, inten] of this._savedLights) {
      o.visible = vis;
      o.intensity = inten;
    }
    this._savedLights = [];
    this._lights = null;
    this._key3 = null;
    this._backdrop = null;
    this.scene.background = this._savedBackground ?? null;
    if (this._savedShadow) {
      this.renderer.shadowMap.enabled = this._savedShadow.enabled;
      this.renderer.shadowMap.type = this._savedShadow.type;
    }
  }

  _characters() {
    if (this.opts.characters) return this.opts.characters.filter(Boolean);
    const out = [];
    this.scene.traverse((o) => {
      if (o.userData.knitInternal) return;
      if (/^(hero|player|character|npc|enemy|boss|dragon|monster)\b/i.test(o.name) && !out.some((p) => isAncestor(p, o))) out.push(o);
    });
    return out;
  }

  // Plushies: button eyes, stitched mouths, a loose thread
  _plushies() {
    for (const ch of this._characters()) {
      if (ch.userData.knitPlush) continue;
      ch.userData.knitPlush = true;
      (this._plushed ||= new Set()).add(ch);
      ch.updateWorldMatrix(true, true);
      const eyes = [];
      const pupils = [];
      const mouths = [];
      let body = null;
      let bodyR = 0;
      ch.traverse((o) => {
        if (!o.isMesh || o.userData.knitInternal) return;
        if (/pupil|iris|catchlight|glint/i.test(o.name)) pupils.push(o);
        else if (/eye(?!brow|lid|lash)/i.test(o.name)) eyes.push(o);
        else if (/mouth|smile|lips/i.test(o.name)) mouths.push(o);
        else {
          o.geometry.computeBoundingSphere();
          const r = o.geometry.boundingSphere.radius * Math.max(...worldScaleOf(o).toArray());
          if (r > bodyR) {
            bodyR = r;
            body = o;
          }
        }
      });
      for (const eye of eyes) this._button(eye, ch);
      for (const p of pupils) this._hide(p);
      for (const m of mouths) this._stitchMouth(m, ch);
      if (this.opts.looseThread && body && /hero|player|character|npc|bean/i.test(ch.name)) this._looseThread(body);
    }
  }

  _hide(o) {
    if (o.visible) {
      o.visible = false;
      this._hidden.add(o);
    }
  }

  // The box of the nearest big mesh (the head or body an eye or mouth sits on).
  _nearestBig(mesh, root) {
    const c = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
    let best = null;
    let bestD = Infinity;
    root.traverse((o) => {
      if (!o.isMesh || o === mesh || o.userData.knitInternal || /eye|pupil|iris|mouth|catchlight|brow|blush/i.test(o.name) || !o.visible) return;
      const b = new THREE.Box3().setFromObject(o);
      const size = b.getSize(new THREE.Vector3());
      const vol = size.x * size.y * size.z;
      if (vol <= 0) return;
      const score = b.distanceToPoint(c) - Math.cbrt(vol) * 0.25;
      if (score < bestD) {
        bestD = score;
        best = b;
      }
    });
    return best;
  }

  // Outward direction at an eye: from the nearest big mesh's centre (its axis, for capsules).
  _outward(mesh, root) {
    const c = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
    let best = null;
    let bestD = Infinity;
    root.traverse((o) => {
      if (!o.isMesh || o === mesh || o.userData.knitInternal || /eye|pupil|iris|mouth/i.test(o.name) || !o.visible) return;
      const b = new THREE.Box3().setFromObject(o);
      const size = b.getSize(new THREE.Vector3());
      const d = b.distanceToPoint(c);
      const vol = size.x * size.y * size.z;
      if (vol <= 0) return;
      const score = d - Math.cbrt(vol) * 0.25;
      if (score < bestD) {
        bestD = score;
        best = b;
      }
    });
    if (!best) return new THREE.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    const bc = best.getCenter(new THREE.Vector3());
    const size = best.getSize(new THREE.Vector3());
    const half = Math.max(0, (size.y - Math.max(size.x, size.z)) / 2);
    const axisPt = new THREE.Vector3(bc.x, THREE.MathUtils.clamp(c.y, bc.y - half, bc.y + half), bc.z);
    const n = c.clone().sub(axisPt);
    if (n.lengthSq() < 1e-8) n.set(0, 0, 1);
    return n.normalize();
  }

  _button(eye, root) {
    const box = new THREE.Box3().setFromObject(eye);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const n = this._outward(eye, root);
    const r = Math.max(size.x, size.y, size.z) * 0.5 * 0.95;
    const geo = new THREE.CylinderGeometry(r, r * 0.96, r * 0.38, 28);
    const mat = new THREE.MeshPhysicalMaterial({ color: this.opts.buttonColor, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15 });
    mat.name = 'knit-button';
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBtnUv;\nvarying float vBtnTop;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBtnUv = uv; vBtnTop = normal.y;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBtnUv;\nvarying float vBtnTop;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          if ( vBtnTop > 0.5 ) {
            vec2 q = vBtnUv - 0.5;
            float rr = length( q );
            // raised rim, two holes, thread across them
            diffuseColor.rgb *= rr > 0.38 ? 1.9 : ( rr > 0.33 ? 0.7 : 1.0 );
            float h1 = length( q - vec2( 0.0, 0.15 ) ), h2 = length( q + vec2( 0.0, 0.15 ) );
            if ( abs( q.x ) < 0.035 && abs( q.y ) < 0.15 ) diffuseColor.rgb = vec3( 0.96, 0.9, 0.78 );
            if ( min( h1, h2 ) < 0.07 ) diffuseColor.rgb = vec3( 0.03 );
            if ( min( h1, h2 ) < 0.07 && abs( q.x ) < 0.03 ) diffuseColor.rgb = vec3( 0.96, 0.9, 0.78 );
          }`
        );
    };
    mat.customProgramCacheKey = () => 'knit-button';
    const btn = new THREE.Mesh(geo, mat);
    btn.name = 'knit-button-eye';
    btn.userData.knitInternal = true;
    btn.castShadow = true;
    // place in the eye's parent space
    const parent = eye.parent;
    parent.updateWorldMatrix(true, false);
    const pInv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
    const pos = c.clone().addScaledVector(n, r * 0.15).applyMatrix4(pInv);
    const pq = parent.getWorldQuaternion(new THREE.Quaternion());
    // button axis along n, its holes side by side horizontally
    let bx = new THREE.Vector3(0, 1, 0).cross(n);
    if (bx.lengthSq() < 1e-6) bx.set(1, 0, 0);
    bx.normalize();
    const bz = new THREE.Vector3().crossVectors(bx, n).normalize();
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(bx, n, bz));
    btn.quaternion.copy(pq.clone().invert().multiply(q));
    btn.position.copy(pos);
    const ps = worldScaleOf(parent);
    btn.scale.set(1 / ps.x, 1 / ps.y, 1 / ps.z);
    parent.add(btn);
    this._added.add(btn);
    this._hide(eye);
  }

  _stitchMouth(mouth, root) {
    const box = new THREE.Box3().setFromObject(mouth);
    const size = box.getSize(new THREE.Vector3());
    const head = this._nearestBig(mouth, root);
    const hs = head ? head.getSize(new THREE.Vector3()) : new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    if (Math.max(size.x, size.y, size.z) > 0.4 * Math.max(hs.x, hs.y, hs.z)) return; // a big open mouth (a dragon's): keep it, knitted
    const c = box.getCenter(new THREE.Vector3());
    const n = this._outward(mouth, root);
    const w = Math.max(size.x, size.z, 0.08) * 1.5;
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(up, n).normalize();
    const lift = new THREE.Vector3().crossVectors(n, side).normalize();
    const pts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12 - 0.5;
      pts.push(c.clone().addScaledVector(side, t * w).addScaledVector(lift, -Math.cos(t * Math.PI) * w * 0.28 + w * 0.12).addScaledVector(n, w * 0.06));
    }
    const thick = w * 0.06;
    const geos = [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, thick, 6, false)];
    // little cross stitches over the line
    for (let i = 1; i < 6; i++) {
      const p = pts[Math.round((i / 6) * 12)];
      const a = p.clone().addScaledVector(lift, w * 0.11);
      const b = p.clone().addScaledVector(lift, -w * 0.11);
      geos.push(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 2, thick * 0.8, 5, false));
    }
    const geo = mergeGeos(geos);
    const parent = mouth.parent;
    parent.updateWorldMatrix(true, false);
    geo.applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert());
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x3a2630, roughness: 1 }));
    m.name = 'knit-stitched-mouth';
    m.userData.knitInternal = true;
    parent.add(m);
    this._added.add(m);
    this._hide(mouth);
  }

  _looseThread(body) {
    const rec = this._meshes.get(body);
    const color = rec ? rec.knit.color.clone() : new THREE.Color(YARN.honey);
    const box = new THREE.Box3().setFromObject(body);
    const parent = body.parent;
    parent.updateWorldMatrix(true, false);
    const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const back = new THREE.Vector3(0, 0, -1).applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
    const anchorW = new THREE.Vector3(c.x, box.min.y + size.y * 0.16, c.z).addScaledVector(back, Math.max(size.x, size.z) * 0.44);
    const anchor = anchorW.applyMatrix4(inv);
    const len = size.y * 0.32;
    const N = 10;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 1 });
    const u = knitUniforms(this.shared, { stitch: this.opts.stitch, mode: 2, uvStitch: [1, 0.25], rimCol: color.clone().lerp(new THREE.Color(1, 1, 1), 0.5) });
    patchKnit(mat, u);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.name = 'knit-loose-thread';
    mesh.userData.knitInternal = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
    this._added.add(mesh);
    const ps = worldScaleOf(parent);
    const self = this;
    const thread = {
      update(now) {
        const pts = [];
        for (let i = 0; i <= N; i++) {
          const t = i / N;
          const sway = Math.sin(now * 3.1 + t * 2.4) * 0.06 * t + Math.sin(now * 5.3 + t * 4) * 0.025 * t;
          pts.push(new THREE.Vector3(anchor.x + sway * len * 3 / ps.x, anchor.y - t * len / ps.y + Math.sin(t * 3) * 0.02, anchor.z - (0.1 + 0.25 * t * (1 - t)) * len / ps.z + sway * len / ps.z));
        }
        mesh.geometry.dispose();
        mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, (self.opts.stitch * 0.09) / self.opts.worldScale / ps.x, 5, false);
      },
    };
    thread.update(this.now);
    this._threads.push(thread);
  }
}

function isAncestor(a, o) {
  for (let n = o.parent; n; n = n.parent) if (n === a) return true;
  return false;
}

function mergeGeos(geos) {
  // minimal merge of non-indexed / indexed geometries with position, normal, uv
  let total = 0;
  const parts = geos.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    total += ng.attributes.position.count;
    return ng;
  });
  const pos = new Float32Array(total * 3);
  const nrm = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nrm.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}

class YarnBeam {
  constructor(knit, o) {
    this.knit = knit;
    this.o = o;
    this.t0 = knit.now;
    this.tStop = null;
    this.origin = o.origin.clone();
    this.dir = o.direction.clone().normalize();
    const ws = knit.opts.worldScale;
    const geo = new THREE.CylinderGeometry(1, 1, 1, 7, 64, true);
    geo.translate(0, 0.5, 0);
    const inst = new THREE.InstancedBufferAttribute(new Float32Array(o.strands * 4), 4);
    const rand = mulberry32(Math.floor(this.t0 * 1000) + 11);
    for (let i = 0; i < o.strands; i++) inst.setXYZW(i, (i / o.strands) * Math.PI * 2 + rand() * 0.5, 0.7 + rand() * 0.6, 0.3 + rand() * 0.9, 0.75 + rand() * 0.4);
    geo.setAttribute('aStrand', inst);
    this.uniforms = {
      uOrigin: { value: this.origin },
      uDir: { value: this.dir },
      uLen: { value: o.length / ws },
      uGrow: { value: 0 },
      uUnravel: { value: 0 },
      uSpread: { value: o.spread / ws },
      uRadius: { value: o.radius / ws },
      uCoil: { value: o.coil },
      uT: { value: 0 },
    };
    const mat = new THREE.MeshStandardMaterial({ roughness: 1 });
    const ku = knitUniforms(knit.shared, { stitch: knit.opts.stitch / ws, mode: 2, uvStitch: [1, o.length / (o.radius * 3.2)], rimCol: new THREE.Color(0.9, 0.45, 0.2) });
    const U = this.uniforms;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, ku, U);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + KNIT_COMMON + KNIT_VERT_HEAD + STRAND_VERT)
        .replace(
          '#include <beginnormal_vertex>',
          `float sT = position.y;
          float ang = atan( position.z, position.x );
          vec3 sC = strandAt( sT );
          vec3 sTan = normalize( strandAt( min( sT + 0.01, 1.0 ) ) - strandAt( max( sT - 0.01, 0.0 ) ) + vec3( 1e-5 ) );
          vec3 sRef = abs( sTan.y ) > 0.9 ? vec3( 1.0, 0.0, 0.0 ) : vec3( 0.0, 1.0, 0.0 );
          vec3 sN = normalize( cross( sTan, sRef ) );
          vec3 sB = cross( sTan, sN );
          vec3 sDir = sN * cos( ang ) + sB * sin( ang );
          vec3 objectNormal = sDir;
          #ifdef USE_TANGENT
          vec3 objectTangent = sTan;
          #endif`
        )
        .replace(
          '#include <begin_vertex>',
          `float sTaper = smoothstep( 0.0, 0.04, sT ) * ( 1.0 - 0.5 * sT ) + 0.25;
          vec3 transformed = sC + sDir * uRadius * aStrand.y * sTaper;
          #ifdef USE_ALPHAHASH
          vPosition = vec3( position );
          #endif`
        )
        .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + KNIT_VERT_POS + '\nvKnitUv = vec2( ang / 6.2831, sT );');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + KNIT_COMMON + KNIT_FRAG_HEAD)
        .replace('#include <color_fragment>', '#include <color_fragment>\nknitEval();\ndiffuseColor.rgb *= 0.45 + 0.55 * knitAO;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + KNIT_FRAG_EMISSIVE);
    };
    mat.customProgramCacheKey = () => 'knit-strand';
    mat.name = 'knit-strand';
    this.mesh = new THREE.InstancedMesh(geo, mat, o.strands);
    this.mesh.name = 'knit-yarn-beam';
    this.mesh.userData.knitInternal = true;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false; // the strands are bent in the vertex shader; a plain depth pass would draw a stray tube
    const colors = o.colors.map((c) => new THREE.Color(yarnHex(c)));
    for (let i = 0; i < o.strands; i++) {
      this.mesh.setMatrixAt(i, new THREE.Matrix4());
      this.mesh.setColorAt(i, colors[i % colors.length]);
    }
    knit.scene.add(this.mesh);
    knit._added.add(this.mesh);
  }

  /** Move the beam's start and direction (world space). */
  set(origin, direction) {
    this.origin.copy(origin);
    if (direction) this.dir.copy(direction).normalize();
    return this;
  }

  /** Let go: the strands go slack, droop and vanish. */
  stop() {
    if (this.tStop === null) this.tStop = this.knit.now;
  }

  get done() {
    return this.disposed || (this.tStop !== null && this.knit.now - this.tStop > 0.9);
  }

  _update(now) {
    const f = this.o.follow;
    if (f && typeof f === 'function') {
      const r = f();
      if (r) this.set(r.origin || r.pos, r.direction || r.dir);
    }
    const age = now - this.t0;
    this.uniforms.uT.value = now;
    this.uniforms.uGrow.value = Math.min(1, Math.max(0, age / 0.35)) ** 0.7;
    const un = this.tStop === null ? 0 : Math.min(1, (now - this.tStop) / 0.8);
    this.uniforms.uUnravel.value = un;
    this.mesh.visible = age >= 0 && un < 1;
    if (this.done) this.dispose();
  }

  dispose() {
    this.disposed = true;
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.knit._beams.delete(this);
    this.knit._added.delete(this.mesh);
  }
}
