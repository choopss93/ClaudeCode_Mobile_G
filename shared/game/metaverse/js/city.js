/*
 * 메타버셜 월드 — 실제 지도(OpenStreetMap)를 3D 도시로 짓는다.
 *
 * 자료는 레이즈 산책 지도와 같은 OpenFreeMap 벡터 타일(z14, 한 장 약 2km)이고, 서버(raise.js 의 walkMap)가
 * 받아 두었다가 바이트 그대로 넘긴다 — `POST /api/raise/map {z:14, x, y}`. 폰은 자리가 아니라 타일 번호만 보낸다.
 * 푸는 것은 레이즈의 `readTile` · `rings` 를 그대로 쓴다.
 *
 * 한 타일 → 층마다 메시 하나: 땅 위 평면(공원 · 물 · 물가 · 인도 · 연석 · 보행로 · 자전거길 · 차도 · 차선 · 횡단보도)과
 * 건물(실제 높이 render_height 로 세운 상자) · 다리 옆면과 난간 · 가게 차양. 나무 · 벤치 · 버스 정류장은 InstancedMesh.
 * 지도에 있는 것: 길 종류 · 다리 · 하천 · 풀밭 · 숲 · 버스 정류장 · 가게(이름 · 종류). 지도에 없어서 규칙으로 놓는 것:
 * 인도(길 종류에 따른 폭) · 차선 · 횡단보도(차도 셋 이상이 만나는 교차로) · 가로수 · 공원 나무 · 벤치(공원 산책로 옆).
 * 타일 둘레의 겹침(버퍼)은 잘라 낸다 — 이웃 타일과 같은 면이 겹치면 깜빡이고, 건물이 두 번 선다.
 * 평면 층은 깊이를 쓰지 않고 그리는 차례(renderOrder)로만 쌓는다 — 땅 · 공원 · 물 · 길을 몇 cm 씩 띄워도
 * 멀리서는 깜빡이기 때문이다. 위에서 내려다보는 카메라라 건물이 그 위에 그려져도 어긋나지 않는다.
 */
import * as THREE from 'three';
import { readTile, rings } from '../../../raise/js/map.js?v=5';

export const Z = 14, N = 1 << Z;
const LAYERS = new Set(['building', 'transportation', 'park', 'landcover', 'landuse', 'water', 'waterway', 'housenumber', 'poi']);
const SKIP = new Set(['rail', 'transit', 'ferry', 'aerialway', 'raceway', 'pier']);
const GREEN_LC = new Set(['grass', 'wood', 'forest', 'park', 'meadow', 'scrub', 'wetland', 'farmland']);
const GREEN_LU = new Set(['pitch', 'playground', 'cemetery', 'stadium', 'garden', 'park']);
const ROAD_W = { motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 8, minor: 6, service: 4, track: 3, path: 2.2 };
const SIDE_W = { trunk: 3, primary: 3.5, secondary: 3, tertiary: 2.5 };     // 인도 폭 (한쪽, m) — 골목(minor)에는 인도가 없다
// 밀키한 파스텔 — 건물 벽 (지붕은 조금 밝게)
const BLD = ['#E9E1F7', '#F6E6D6', '#DDEFF2', '#F3E0E6', '#E6F0DF', '#EFEAE0', '#DCE4F5', '#F5EEDB'];

export const tileOf = (lat, lng) => [
  Math.floor((lng + 180) / 360 * N),
  Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N)
];
const lngOf = (tx) => tx / N * 360 - 180;
const latOf = (ty) => Math.atan(Math.sinh(Math.PI * (1 - 2 * ty / N))) * 180 / Math.PI;

/* ─── 자르기: 타일 네모 [0, E] 바깥을 버린다 ─── */
function clipPoly(pts, E){
  for (const [ax, v, ge] of [[0, 0, 1], [0, E, 0], [1, 0, 1], [1, E, 0]]){
    const out = [], n = pts.length;
    if (n < 3) return [];
    for (let i = 0; i < n; i++){
      const a = pts[i], b = pts[(i + 1) % n];
      const ia = ge ? a[ax] >= v : a[ax] <= v, ib = ge ? b[ax] >= v : b[ax] <= v;
      if (ia) out.push(a);
      if (ia !== ib){ const t = (v - a[ax]) / (b[ax] - a[ax]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    pts = out;
  }
  return pts;
}
function clipLine(pts, E){        // → 조각들
  const out = []; let cur = null;
  for (let i = 0; i + 1 < pts.length; i++){
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x0], [dx, E - x0], [-dy, y0], [dy, E - y0]]){
      if (p === 0){ if (q < 0){ ok = false; break; } continue; }
      const r = q / p;
      if (p < 0){ if (r > t1){ ok = false; break; } if (r > t0) t0 = r; }
      else { if (r < t0){ ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok){ cur = null; continue; }
    const a = [x0 + dx * t0, y0 + dy * t0], b = [x0 + dx * t1, y0 + dy * t1];
    if (!cur || t0 > 0){ cur = [a]; out.push(cur); }
    cur.push(b);
    if (t1 < 1) cur = null;
  }
  return out;
}
const pairs = r => { const a = []; for (let i = 0; i + 1 < r.length; i += 2) a.push([r[i], r[i + 1]]); return a; };
const area2 = p => { let s = 0; for (let i = 0; i < p.length; i++){ const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };

/** 다각형 모양 명령 → [{ outer, holes }] (타일 좌표, 잘라 낸 뒤) — 바깥 고리는 넓이가 양수 (MVT 규칙) */
function polygons(geom, E){
  const out = [];
  for (const r of rings(geom)){
    let p = pairs(r);
    if (p.length > 1 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop();
    const s = area2(p);
    p = clipPoly(p, E);
    if (p.length < 3) continue;
    if (s > 0) out.push({ outer: p, holes: [] });
    else if (out.length) out[out.length - 1].holes.push(p);
  }
  return out;
}

/* ─── 메시 짓기 ─── */
function pushTri(pos, col, a, b, c, rgb){
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  for (let k = 0; k < 3; k++) col.push(rgb.r, rgb.g, rgb.b);
}
/** 평면 다각형 → 삼각형 (y 높이) */
function flat(pos, col, poly, y, rgb){
  const v2 = q => q.map(([x, z]) => new THREE.Vector2(x, z));
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(v2(poly.outer), poly.holes.map(v2)); } catch (_){ return; }
  const all = poly.outer.concat(...poly.holes);
  for (const [i, j, k] of tris){
    const a = all[i], b = all[j], c = all[k];
    pushTri(pos, col, [a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], rgb);
  }
}
function ribbon(pos, col, line, w, y, rgb){
  const h = w / 2;
  for (let i = 0; i + 1 < line.length; i++){
    let [x0, z0] = line[i], [x1, z1] = line[i + 1];
    const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    if (L < 0.01) continue;
    const ux = dx / L, uz = dz / L;
    x0 -= ux * h * 0.9; z0 -= uz * h * 0.9; x1 += ux * h * 0.9; z1 += uz * h * 0.9;   // 꺾이는 데 틈이 안 나게 조금 늘인다
    const nx = -uz * h, nz = ux * h;
    const a = [x0 + nx, y, z0 + nz], b = [x0 - nx, y, z0 - nz], c = [x1 - nx, y, z1 - nz], d = [x1 + nx, y, z1 + nz];
    pushTri(pos, col, a, b, c, rgb); pushTri(pos, col, a, c, d, rgb);
  }
}
/** 끝을 늘이지 않는 띠 (차선 · 점선) */
function strip(pos, col, line, w, rgb){
  const h = w / 2;
  for (let i = 0; i + 1 < line.length; i++){
    const [x0, z0] = line[i], [x1, z1] = line[i + 1], dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
    if (L < 0.01) continue;
    const nx = -dz / L * h, nz = dx / L * h;
    pushTri(pos, col, [x0 + nx, 0, z0 + nz], [x0 - nx, 0, z0 - nz], [x1 - nx, 0, z1 - nz], rgb);
    pushTri(pos, col, [x0 + nx, 0, z0 + nz], [x1 - nx, 0, z1 - nz], [x1 + nx, 0, z1 + nz], rgb);
  }
}
/** 세운 벽 한 장 (x0,z0)→(x1,z1), 높이 y0~y1 */
function wall(pos, col, x0, z0, x1, z1, y0, y1, rgb){
  pushTri(pos, col, [x0, y0, z0], [x1, y0, z1], [x1, y1, z1], rgb);
  pushTri(pos, col, [x0, y0, z0], [x1, y1, z1], [x0, y1, z0], rgb);
}
/** 선을 옆으로 d 만큼 옮긴다 (왼쪽이 +) */
function offsetLine(line, d){
  const out = [];
  for (let i = 0; i < line.length; i++){
    let nx = 0, nz = 0;
    for (const j of [i - 1, i]){
      if (j < 0 || j + 1 >= line.length) continue;
      const dx = line[j + 1][0] - line[j][0], dz = line[j + 1][1] - line[j][1], L = Math.hypot(dx, dz) || 1;
      nx += -dz / L; nz += dx / L;
    }
    const L = Math.hypot(nx, nz) || 1;
    out.push([line[i][0] + nx / L * d, line[i][1] + nz / L * d]);
  }
  return out;
}
/** 선을 on 만큼 긋고 off 만큼 띄운 토막들로 */
function dashes(line, on, off){
  const out = []; let cur = null, t = 0;
  for (let i = 0; i + 1 < line.length; i++){
    const [x0, z0] = line[i], [x1, z1] = line[i + 1], L = Math.hypot(x1 - x0, z1 - z0);
    let s = 0;
    while (s < L){
      const ph = t % (on + off), drawing = ph < on, left = drawing ? on - ph : on + off - ph, step = Math.min(left, L - s);
      const a = [x0 + (x1 - x0) * s / L, z0 + (z1 - z0) * s / L], b = [x0 + (x1 - x0) * (s + step) / L, z0 + (z1 - z0) * (s + step) / L];
      if (drawing){ if (!cur){ cur = [a]; out.push(cur); } cur.push(b); } else cur = null;
      s += step; t += step;
    }
  }
  return out.filter(p => p.length > 1);
}
/** 선을 따라 every 마다 (x, z, 방향) */
function along(line, every, start){
  const out = []; let t = 0, next = start;
  for (let i = 0; i + 1 < line.length; i++){
    const [x0, z0] = line[i], [x1, z1] = line[i + 1], L = Math.hypot(x1 - x0, z1 - z0);
    while (next <= t + L && L > 0){ const f = (next - t) / L; out.push([x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, (x1 - x0) / L, (z1 - z0) / L]); next += every; }
    t += L;
  }
  return out;
}
function mesh(pos, col, mat, order, uv){
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (uv){       // 무늬는 세상 좌표로 깐다 — 타일 사이에서 끊기지 않는다
    const a = new Float32Array(pos.length / 3 * 2);
    for (let i = 0, j = 0; i < pos.length; i += 3, j += 2){ a[j] = pos[i] / uv; a[j + 1] = pos[i + 2] / uv; }
    g.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = order;
  m.matrixAutoUpdate = false;
  return m;
}
const pip = (p, x, z) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++){
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
};
const bboxOf = p => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of p){ if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } return [x0, z0, x1, z1]; };
function mulberry(seed){ let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ─── 땅 무늬 (잔디 · 보도블럭 · 아스팔트 · 물결) — 캔버스로 한 번 그린다. 회색조라 꼭짓점 색이 물들인다 ─── */
function canvasTex(size, draw){
  if (typeof document === 'undefined') return null;          // 노드 검사
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); draw(g, size, mulberry(size * 7 + draw.length));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const gray = v => `rgb(${v},${v},${v})`;
const TEX = {
  grass: canvasTex(256, (g, n, r) => {
    g.fillStyle = gray(236); g.fillRect(0, 0, n, n);
    for (let i = 0; i < 1600; i++){
      const x = r() * n, y = r() * n, l = 3 + r() * 6;
      g.strokeStyle = gray(r() < 0.5 ? 255 : 212); g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - l); g.stroke();
    }
  }),
  pave: canvasTex(256, (g, n, r) => {     // 보도블럭 — 엇갈린 벽돌
    const bw = 64, bh = 32;
    for (let row = 0; row < n / bh; row++) for (let k = -1; k < n / bw + 1; k++){
      const x = k * bw + (row % 2 ? bw / 2 : 0), y = row * bh;
      g.fillStyle = gray(232 + (r() * 20 | 0)); g.fillRect(x, y, bw, bh);
      g.strokeStyle = gray(206); g.lineWidth = 3; g.strokeRect(x, y, bw, bh);
    }
  }),
  asphalt: canvasTex(256, (g, n, r) => {
    g.fillStyle = gray(244); g.fillRect(0, 0, n, n);
    for (let i = 0; i < 3500; i++){ g.fillStyle = gray(r() < 0.5 ? 255 : 226); g.fillRect(r() * n, r() * n, 2, 2); }
  }),
  water: canvasTex(256, (g, n, r) => {
    g.fillStyle = gray(238); g.fillRect(0, 0, n, n);
    g.strokeStyle = gray(255); g.lineWidth = 3;
    for (let i = 0; i < 26; i++){
      const y = r() * n, x = r() * n, l = 30 + r() * 50;
      g.beginPath(); for (let s = 0; s <= l; s += 4) g.lineTo(x + s, y + Math.sin(s / 7) * 2.2); g.stroke();
    }
  })
};
for (const t of [TEX.grass, TEX.pave, TEX.asphalt, TEX.water]) if (t) t.needsUpdate = true;
/** 물결을 천천히 흘린다 (main.js 가 매 프레임) */
export function tickCity(t){ if (TEX.water) TEX.water.offset.set(t * 0.012, t * 0.007); }

const flatOf = map => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthWrite: false, map });
const MAT = { park: flatOf(TEX.grass), water: flatOf(TEX.water), pave: flatOf(TEX.pave), road: flatOf(TEX.asphalt), plain: flatOf(null) };
const bldMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const C = {
  park: new THREE.Color('#C8EDC8'), wood: new THREE.Color('#AEDDB4'), water: new THREE.Color('#B6D6FA'), bank: new THREE.Color('#E2DCD2'),
  road: new THREE.Color('#E1DEE6'), side: new THREE.Color('#F7E7DC'), curb: new THREE.Color('#FFFFFF'), curbSide: new THREE.Color('#E4E1EC'),
  path: new THREE.Color('#F2EADF'), cycle: new THREE.Color('#F2CFC6'),
  yellow: new THREE.Color('#F6CF5E'), white: new THREE.Color('#FFFFFF'),
  fascia: new THREE.Color('#D9D4E8'), rail: new THREE.Color('#F4F2FA')
};
const hash = (x, z) => { let h = Math.imul(Math.round(x * 7) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(z * 7), 0xc2b2ae35); h ^= h >>> 13; return (h >>> 0); };

/* ─── 나무 · 벤치 · 버스 정류장 — 모양은 모든 타일이 나눠 쓰고, 타일마다 InstancedMesh 하나씩 ─── */
function merge(parts){     // [[geometry, x, y, z]] → 하나 (색 없는 모양)
  const pos = [], nor = [];
  for (const [g0, x, y, z] of parts){
    const g = g0.index ? g0.toNonIndexed() : g0;
    g.translate(x, y, z);
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const GEO = {
  trunk: new THREE.CylinderGeometry(0.1, 0.16, 1, 6).translate(0, 0.5, 0),
  round: new THREE.DodecahedronGeometry(1, 0),      // 각진 낮은 폴리 — 한 타일에 나무가 수천 그루라 가볍게
  cone: new THREE.ConeGeometry(0.85, 2.3, 7).translate(0, 0.6, 0),
  benchWood: merge([[box(1.6, 0.07, 0.42), 0, 0.45, 0], [box(1.6, 0.34, 0.05), 0, 0.72, -0.21]]),
  benchLeg: merge([[box(0.06, 0.45, 0.4), -0.68, 0.225, 0], [box(0.06, 0.45, 0.4), 0.68, 0.225, 0], [box(0.06, 0.4, 0.06), -0.68, 0.7, -0.21], [box(0.06, 0.4, 0.06), 0.68, 0.7, -0.21]]),
  shelter: merge([[box(3.4, 0.14, 1.7), 0, 2.55, 0.1], [box(0.1, 2.5, 0.1), -1.6, 1.25, -0.65], [box(0.1, 2.5, 0.1), 1.6, 1.25, -0.65], [box(0.1, 2.5, 0.1), -1.6, 1.25, 0.8], [box(0.1, 2.5, 0.1), 1.6, 1.25, 0.8]]),
  glass: merge([[box(3.2, 1.9, 0.05), 0, 1.3, -0.7]]),
  pole: merge([[box(0.08, 2.6, 0.08), 0, 1.3, 0], [box(0.5, 0.5, 0.05), 0, 2.6, 0]]),
  // 가로등 — 큰길은 높게(9m) 팔을 길게, 골목은 낮게(4.5m). 앞(+Z)이 차도 쪽
  lampBig: merge([[new THREE.CylinderGeometry(0.09, 0.14, 9, 8), 0, 4.5, 0], [box(0.12, 0.12, 2.4), 0, 8.9, 1.15], [box(0.5, 0.2, 0.9), 0, 8.85, 2.2]]),
  lampSmall: merge([[new THREE.CylinderGeometry(0.06, 0.09, 4.5, 6), 0, 2.25, 0], [box(0.08, 0.08, 0.8), 0, 4.45, 0.35], [box(0.3, 0.14, 0.42), 0, 4.4, 0.75]]),
  bulbBig: box(0.4, 0.05, 0.72).translate(0, 8.73, 2.2),
  bulbSmall: box(0.24, 0.05, 0.34).translate(0, 4.32, 0.75),
  pool: new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2),
  halo: new THREE.IcosahedronGeometry(1, 0)
};
const lam = c => new THREE.MeshLambertMaterial({ color: c });
const PMAT = {
  trunk: lam('#C9A585'), crown: new THREE.MeshLambertMaterial({ color: '#FFFFFF' }), benchWood: lam('#E8C39C'), benchLeg: lam('#A7ACC2'),
  shelter: lam('#9FC2F2'), glass: new THREE.MeshLambertMaterial({ color: '#E3F0FB', transparent: true, opacity: 0.55 }), pole: lam('#7FA9E8')
};
/* 가로등 재질 — 밤의 정도(setNight)에 따라 켜진다. 큰길은 밝고 넓게, 골목은 작고 조금 어둡게 */
function poolTex(){
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const PT = poolTex();
const glow = (c, map) => new THREE.MeshBasicMaterial({ color: c, map, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
const LMAT = {
  pole: lam('#B7BCD3'), poleS: lam('#A9AEC6'),
  bulbBig: new THREE.MeshBasicMaterial({ color: '#E6E3EE' }), bulbSmall: new THREE.MeshBasicMaterial({ color: '#E6E3EE' }),
  poolBig: glow('#FFE3A6', PT), poolSmall: glow('#FFC983', PT), haloBig: glow('#FFE9B8'), haloSmall: glow('#FFD49A')
};
const OFF = new THREE.Color('#E6E3EE'), ON_B = new THREE.Color('#FFF4D2'), ON_S = new THREE.Color('#FFD99A');
const NIGHT_TINT = new THREE.Color('#6C77A8');
/** 밤의 정도 0(낮)~1(밤) — 땅 · 길(빛을 받지 않는 평면)을 어둡게 하고 가로등을 켠다 */
export function setNight(n){
  const c = new THREE.Color(1, 1, 1).lerp(NIGHT_TINT, n * 0.92);
  setNight.tint = c;
  for (const m of Object.values(MAT)) m.color.copy(c);
  groundMat.color.copy(c);
  const on = sm01((n - 0.25) / 0.5);
  LMAT.bulbBig.color.copy(OFF).lerp(ON_B, on); LMAT.bulbSmall.color.copy(OFF).lerp(ON_S, on * 0.85);
  LMAT.poolBig.opacity = 0.62 * on; LMAT.poolSmall.opacity = 0.34 * on;
  LMAT.haloBig.opacity = 0.42 * on; LMAT.haloSmall.opacity = 0.24 * on;
  for (const k of ['poolBig', 'poolSmall', 'haloBig', 'haloSmall']) LMAT[k].visible = on > 0.01;
}
const sm01 = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const CROWN = ['#A3DCA3', '#B8E5A4', '#93D2A6', '#ACE0BC', '#C6E8A2', '#9BD7B5'].map(c => new THREE.Color(c));
function instanced(geo, mat, mats, colors, hAt){
  if (!mats.length) return null;
  if (hAt) for (const x of mats){ const e = x.elements; e[13] += hAt(e[12], e[14]); }      // 땅 높이에 세운다
  const m = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((x, i) => m.setMatrixAt(i, x));
  if (colors) colors.forEach((c, i) => m.setColorAt(i, c));
  m.userData.shared = true;     // 모양은 나눠 쓴다 — 타일을 치울 때 지우지 않는다
  m.renderOrder = 10;
  m.computeBoundingSphere();
  return m;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const mat4 = (x, y, z, ry, sx, sy, sz) => _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.set(sx, sy, sz)).clone();

/* ─── 매장 (지도의 가게 점 → 건물 벽의 차양 · 간판) ─── */
const NO_SIGN = new Set(['bus', 'bicycle_rental', 'entrance', 'park', 'parking', 'information', 'gate', 'pitch', 'playground', 'toilets', 'shelter',
  'telephone', 'waste_basket', 'recycling', 'bicycle_parking', 'railway', 'golf', 'basketball', 'art_gallery', 'aerialway', 'ferry_terminal', 'harbor']);
const ICON = { cafe: '☕', restaurant: '🍴', fast_food: '🍔', bakery: '🥐', ice_cream: '🍦', bar: '🍺', beer: '🍺', alcohol_shop: '🍷',
  shop: '🛍️', convenience: '🏪', grocery: '🛒', butcher: '🥩', florist: '💐', jewelry: '💍', pet: '🐾', veterinary: '🐾', stationery: '✏️',
  mobile_phone: '📱', clothing_store: '👕', hairdresser: '✂️', beauty: '💅', bank: '🏦', pharmacy: '💊', hospital: '🏥', doctors: '🩺', dentist: '🦷',
  post: '📮', library: '📚', school: '🏫', college: '🎓', town_hall: '🏛️', police: '🚓', fire_station: '🚒', cinema: '🎬', theatre: '🎭',
  lodging: '🏨', fuel: '⛽', car: '🚗', office: '🏢', place_of_worship: '⛪', sports_centre: '🏋️', museum: '🏛️', laundry: '🧺', music: '🎵' };
const SHOP_COL = cls => /cafe|bakery|ice_cream/.test(cls) ? '#D9B48F' : /restaurant|fast_food|bar|beer|alcohol/.test(cls) ? '#F5A48C'
  : /convenience|grocery|butcher/.test(cls) ? '#7FD0B2' : /hairdresser|beauty|florist|jewelry/.test(cls) ? '#F3A7C8'
  : /pharmacy|hospital|doctors|dentist|veterinary/.test(cls) ? '#8FD3A2' : /bank|office|post|town_hall|police|fire_station|library|school/.test(cls) ? '#9DA9EA'
  : '#F2C46D';

/**
 * 타일 하나 → { group, blds, shops } — blds 는 부딪힘에 쓰는 바닥 [{ p: [[x,z]…], b: [x0,z0,x1,z1], top }]
 * (나무 · 벤치 · 난간처럼 카메라를 막지 않는 것은 top 0). shops 는 간판을 달 자리 (main.js 가 가까운 것만 그린다).
 * toXY(lat, lng) → [x(동쪽 m), z(남쪽 m)]
 */
/* ─── 땅 높이 (dem.js) — 평면 층을 땅에 덮고, 비탈은 빛 쪽으로 밝고 반대쪽은 어둡게 ─── */
const DRAPE = 7;      // 이보다 긴 변은 잘게 쪼갠다 (길 한 토막이 언덕을 가로지르며 땅속으로 파고들지 않게)
const LX = -0.45, LZ = 0.35;     // 비탈 음영에 쓰는 빛 방향 (main.js 의 해와 같은 쪽)
function slopeShade(hAt, x, z){
  const e = 4, gx = (hAt(x + e, z) - hAt(x - e, z)) / (2 * e), gz = (hAt(x, z + e) - hAt(x, z - e)) / (2 * e);
  return Math.max(0.72, Math.min(1.12, 1 + (gx * LX + gz * LZ) * -2.2 - Math.hypot(gx, gz) * 0.6));
}
/* 인도 · 연석은 차도보다 CURB_H 높다 (사용자 요청 — 인도와 연석이 같은 높이, 횡단보도 쪽은 차도 높이로 비스듬히).
   lift(x, z) 는 그 자리에서 더 올릴 높이, fine(x, z) 가 참인 삼각형은 1.2m 까지 쪼갠다 (경사로가 매끈하게) */
const CURB_H = 0.15;
function drape(pos, col, hAt, lift, fine){
  const P = [], C = [];
  const put = (a, b, c, ca, cb, cc, d) => {
    const l1 = (a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2, l2 = (b[0] - c[0]) ** 2 + (b[2] - c[2]) ** 2, l3 = (c[0] - a[0]) ** 2 + (c[2] - a[2]) ** 2, mx = Math.max(l1, l2, l3);
    const lim = fine && mx > 1.44 && fine((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3) ? 1.44 : DRAPE * DRAPE;
    if (mx > lim && d < 9){
      const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], mc = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      if (mx === l1){ const m = mid(a, b), cm = mc(ca, cb); put(a, m, c, ca, cm, cc, d + 1); put(m, b, c, cm, cb, cc, d + 1); }
      else if (mx === l2){ const m = mid(b, c), cm = mc(cb, cc); put(a, b, m, ca, cb, cm, d + 1); put(a, m, c, ca, cm, cc, d + 1); }
      else { const m = mid(c, a), cm = mc(cc, ca); put(a, b, m, ca, cb, cm, d + 1); put(m, b, c, cm, cb, cc, d + 1); }
      return;
    }
    for (const [p, q] of [[a, ca], [b, cb], [c, cc]]){
      const sh = slopeShade(hAt, p[0], p[2]);
      P.push(p[0], p[1] + hAt(p[0], p[2]) + (lift ? lift(p[0], p[2]) : 0), p[2]); C.push(q[0] * sh, q[1] * sh, q[2] * sh);
    }
  };
  for (let i = 0; i < pos.length; i += 9){
    const v = k => [pos[i + k], pos[i + k + 1], pos[i + k + 2]];
    put(v(0), v(3), v(6), [col[i], col[i + 1], col[i + 2]], [col[i + 3], col[i + 4], col[i + 5]], [col[i + 6], col[i + 7], col[i + 8]], 0);
  }
  return [P, C];
}
const GROUND = new THREE.Color('#F4EEE5');
const groundMat = new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false, side: THREE.DoubleSide });
// 깊이만 쓰는 땅 — **맨 먼저**(−1) 그린다. 평면 층은 깊이를 쓰지 않으므로, 이게 없으면 비탈에서 먼 길 · 물 · 인도가
// 가까운 땅 위로 덧칠되어 바닥이 뚫린 것처럼 보였다 (사용자 지적, 강남역). 평면 층이 이 면에 먹히지 않게 DEPTH_SINK 만큼 내려 둔다
// (땅 그물은 마디 사이를 곧게 잇고 평면 층은 7m 마다 땅을 따르므로 볼록한 데서 조금 어긋난다).
const groundDepth = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
const DEPTH_SINK = 0.7, GRID = 128;
function terrain(ax, az, bx, bz, hAt){
  const g = new THREE.PlaneGeometry(1, 1, GRID, GRID), p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++){
    const u = p.getX(i) + 0.5, v = 0.5 - p.getY(i), x = ax + (bx - ax) * u, z = az + (bz - az) * v, sh = slopeShade(hAt, x, z);
    p.setXYZ(i, x, hAt(x, z), z);
    col[i * 3] = GROUND.r * sh; col[i * 3 + 1] = GROUND.g * sh; col[i * 3 + 2] = GROUND.b * sh;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  const d = new THREE.BufferGeometry(), dp = Float32Array.from(p.array);
  for (let i = 1; i < dp.length; i += 3) dp[i] -= DEPTH_SINK;
  d.setAttribute('position', new THREE.BufferAttribute(dp, 3)); d.setIndex(g.index); d.computeBoundingSphere();
  const a = new THREE.Mesh(g, groundMat), b = new THREE.Mesh(d, groundDepth);
  a.renderOrder = 0; b.renderOrder = -1; a.matrixAutoUpdate = b.matrixAutoUpdate = false;
  return [a, b];
}

export function buildTile(buf, tx, ty, toXY, hAt = () => 0){
  const L = readTile(buf, LAYERS);
  const group = new THREE.Group();
  const blds = [];
  const props = [];      // 작은 부딪힘 (나무 줄기 · 벤치 · 난간 · 정류장)
  const segs = [];       // 길 토막 [x0, z0, x1, z1, 인도까지 반폭, 차도 반폭, 차가 다니나]
  const roads = [];      // 차도 { line, wd, sw, cls, bridge } — 교차로 · 가로수
  const paths = [];      // 보행로 { line, sub }
  const hn = [];         // 지번(주소) 점 — 건물이 그려지지 않은 자리를 채운다
  const keepOut = [];    // 집을 채우지 않을 땅 (공원 · 물 · 학교 · 운동장 …)
  const greens = [];     // 나무를 심을 풀밭 · 숲 { outer, holes, dense }
  const waters = [];     // 물 (나무 · 벤치를 두지 않는다)
  const pois = [];       // 가게 · 정류장 점
  const P = {};
  for (const k of ['park', 'water', 'bank', 'side', 'curb', 'path', 'cycle', 'road', 'mark', 'cross', 'bld']) P[k] = [[], []];
  const fixed = [];      // P.bld 안에서 통째로 한 높이만큼 올릴 자리 [시작, 끝, 높이] — 건물 · 차양 (나머지는 땅을 따라 꼭짓점마다)
  const baseOf = ring => { let m = 1e9; const st = Math.max(1, Math.floor(ring.length / 12)); for (let i = 0; i < ring.length; i += st){ const h = hAt(ring[i][0], ring[i][1]); if (h < m) m = h; } return m; };
  function addBld(q, top, bot){
    const base = baseOf(q.outer), from = P.bld[0].length;
    const wb = bot < 2 ? -3 : bot;        // 비탈에서 밑이 뜨지 않게 땅속까지 내린다
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, cx = 0, cz = 0;
    for (const [x, z] of q.outer){ if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; cx += x; cz += z; }
    cx /= q.outer.length; cz /= q.outer.length;
    const tint = new THREE.Color(BLD[hash(cx, cz) % BLD.length]);
    const wl = tint.clone().multiplyScalar(0.94), roof = tint.clone().lerp(new THREE.Color('#FFFFFF'), 0.35);
    for (const ring of [q.outer, ...q.holes]){
      for (let i = 0; i < ring.length; i++){
        const [xa, za] = ring[i], [xb, zb] = ring[(i + 1) % ring.length];
        wall(P.bld[0], P.bld[1], xa, za, xb, zb, wb, top, wl);
      }
    }
    flat(P.bld[0], P.bld[1], q, top, roof);
    fixed.push([from, P.bld[0].length, base]);
    if (bot < 2) blds.push({ p: q.outer, b: [x0, z0, x1, z1], top: top + base, h: top, base });   // 떠 있는 건물(다리 밑 등)은 지나갈 수 있다
  }
  const addProp = (x, z, hw, hd = hw, ry = 0) => {        // 돌린 작은 네모
    const c = Math.cos(ry), s = Math.sin(ry);
    const p = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([a, b]) => [x + a * c + b * s, z - a * s + b * c]);
    props.push({ p, b: bboxOf(p), top: -1e9 });
  };

  // 타일 좌표 → 미터
  const [ax, az] = toXY(latOf(ty), lngOf(tx)), [bx, bz] = toXY(latOf(ty + 1), lngOf(tx + 1));
  for (const name in L){
    const { extent: E, feats } = L[name];
    const sx = (bx - ax) / E, sz = (bz - az) / E;
    const w = ([x, y]) => [ax + x * sx, az + y * sz];
    for (const ft of feats){
      const g = ft.tags, cls = g.class;
      if (name === 'transportation'){
        if (g.brunnel === 'tunnel' || (g.layer | 0) < 0) continue;
        if (ft.type === 3){          // 다리 면 (보행 다리 등) — 보도블럭 바닥 + 옆면
          if (cls !== 'bridge') continue;
          for (const q0 of polygons(ft.geom, E)){
            const q = { outer: q0.outer.map(w), holes: q0.holes.map(h => h.map(w)) };
            flat(P.side[0], P.side[1], q, 0, C.side);
            for (let i = 0; i < q.outer.length; i++){ const [xa, za] = q.outer[i], [xb, zb] = q.outer[(i + 1) % q.outer.length]; wall(P.bld[0], P.bld[1], xa, za, xb, zb, -1.8, 0.05, C.fascia); }
          }
          continue;
        }
        if (ft.type !== 2 || SKIP.has(cls)) continue;
        const wd = ROAD_W[cls] || 5, sw = SIDE_W[cls] || 0, bridge = g.brunnel === 'bridge';
        const isPath = cls === 'path' || cls === 'track';
        for (const r of rings(ft.geom)) for (const piece of clipLine(pairs(r), E)){
          const line = piece.map(w);
          if (isPath){
            const cyc = g.subclass === 'cycleway';
            ribbon(...(cyc ? P.cycle : P.path), line, cyc ? 2.6 : wd, 0, cyc ? C.cycle : C.path);
            paths.push({ line, sub: g.subclass || '' });
          } else {
            if (sw){ ribbon(...P.side, line, wd + sw * 2, 0, C.side); ribbon(...P.curb, line, wd + 0.5, 0, C.curb); }
            ribbon(...P.road, line, wd, 0, C.road);
            roads.push({ line, wd, sw, cls, bridge, oneway: !!g.oneway });
          }
          for (let i = 0; i + 1 < line.length; i++) segs.push([line[i][0], line[i][1], line[i + 1][0], line[i + 1][1], wd / 2 + sw, wd / 2, !isPath, isPath ? -1 : roads.length - 1]);
          if (bridge){       // 다리 — 옆면(물 위로 두께가 보이게)과 난간, 난간은 지나가지 못한다
            const e = wd / 2 + sw + 0.1;
            for (const side of [e, -e]){
              const o = offsetLine(line, side);
              for (let i = 0; i + 1 < o.length; i++){
                const [x0, z0] = o[i], [x1, z1] = o[i + 1];
                wall(P.bld[0], P.bld[1], x0, z0, x1, z1, -1.8, 0.05, C.fascia);
                wall(P.bld[0], P.bld[1], x0, z0, x1, z1, 0.05, 1.0, C.rail);
                const L2 = Math.hypot(x1 - x0, z1 - z0);
                if (L2 > 0.2) addProp((x0 + x1) / 2, (z0 + z1) / 2, L2 / 2, 0.12, -Math.atan2(z1 - z0, x1 - x0));
              }
            }
          }
        }
        continue;
      }
      if (name === 'waterway'){
        if (ft.type !== 2) continue;
        for (const r of rings(ft.geom)) for (const piece of clipLine(pairs(r), E)) ribbon(...P.water, piece.map(w), /river|canal/.test(cls) ? 14 : 3, 0, C.water);
        continue;
      }
      if (name === 'housenumber' || name === 'poi'){
        if (ft.type !== 1) continue;
        for (const r of rings(ft.geom)) if (r[0] >= 0 && r[0] < E && r[1] >= 0 && r[1] < E){
          const [x, z] = w([r[0], r[1]]);
          if (name === 'housenumber'){ hn.push([x, z]); continue; }
          const nm = g['name:ko'] || g.name || g.name_int || '';
          if (cls === 'bus' || g.subclass === 'bus_stop') pois.push({ bus: 1, x, z });
          else if (nm && !NO_SIGN.has(cls)) pois.push({ x, z, cls, name: nm });
        }
        continue;
      }
      if (ft.type !== 3) continue;
      const raw = polygons(ft.geom, E);
      const polys = raw.map(q => ({ outer: q.outer.map(w), holes: q.holes.map(h => h.map(w)) }));
      if (name === 'building'){
        if (g.hide_3d) continue;
        const top = Math.max(3, +g.render_height || 8), bot = Math.max(0, +g.render_min_height || 0);
        for (const q of polys) addBld(q, top, bot);
        continue;
      }
      if (!(name === 'landuse' && /residential|commercial|retail/.test(cls))) for (const q of polys) keepOut.push(q.outer);
      if (name === 'water'){
        polys.forEach((q, i) => {
          flat(...P.water, q, 0, C.water); waters.push(q.outer);
          // 물가 돌 — 타일 가장자리를 따라 잘린 변은 진짜 물가가 아니라서 뺀다
          for (const ring of [raw[i].outer, ...raw[i].holes]) for (let k = 0; k < ring.length; k++){
            const a = ring[k], b = ring[(k + 1) % ring.length];
            const edge = (a[0] <= 0 && b[0] <= 0) || (a[0] >= E && b[0] >= E) || (a[1] <= 0 && b[1] <= 0) || (a[1] >= E && b[1] >= E);
            if (!edge) strip(...P.bank, [w(a), w(b)], 2.2, C.bank);
          }
        });
        continue;
      }
      if (name === 'park' || (name === 'landcover' && GREEN_LC.has(cls)) || (name === 'landuse' && GREEN_LU.has(cls))){
        const woody = /wood|forest/.test(cls);
        for (const q of polys){
          flat(...P.park, q, 0, woody ? C.wood : C.park);
          if (name !== 'landuse') greens.push({ ...q, dense: woody });       // 운동장 · 놀이터에는 나무를 심지 않는다
        }
      }
    }
  }

  /* 가까운 길 찾기 — 32m 칸 (둘레 한 칸까지 본다) */
  const G = 32, sg = new Map(), sk = (i, j) => i + '_' + j;
  for (const s of segs){
    const i0 = Math.floor(Math.min(s[0], s[2]) / G), i1 = Math.floor(Math.max(s[0], s[2]) / G);
    const j0 = Math.floor(Math.min(s[1], s[3]) / G), j1 = Math.floor(Math.max(s[1], s[3]) / G);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++){ const k = sk(i, j); (sg.get(k) || sg.set(k, []).get(k)).push(s); }
  }
  /** mode: 'house' 인도 바깥까지 · 'road' 길 면(차도 · 보행로) · 'drive' 차도만 → { d(가장자리까지), ux, uz(길 방향), px, pz(길에서 이 점 쪽) } */
  const near = (x, z, mode = 'house') => {
    let best = null;
    const ci = Math.floor(x / G), cj = Math.floor(z / G);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const s of sg.get(sk(i, j)) || []){
      if (mode === 'drive' && !s[6]) continue;
      const [ax2, az2, bx2, bz2] = s, h = mode === 'house' ? s[4] : s[5];
      const dx = bx2 - ax2, dz = bz2 - az2, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax2) * dx + (z - az2) * dz) / L2));
      const qx = ax2 + dx * t, qz = az2 + dz * t, dd = Math.hypot(x - qx, z - qz), d = dd - h;
      if (!best || d < best.d){ const L = Math.sqrt(L2); best = { d, ux: dx / L, uz: dz / L, px: dd ? (x - qx) / dd : 0, pz: dd ? (z - qz) / dd : 0 }; }
    }
    return best;
  };
  const blk = createBlocker();            // 이 타일의 건물 (지번 집 포함) — 나무 · 벤치가 건물 안에 서지 않게
  blk.add(blds.map(b => ({ ...b })), 'osm');
  const wat = createBlocker();
  wat.add(waters.map(p => ({ p, b: bboxOf(p) })), 'w');
  const free = (x, z, r) => !blk.blocked(x, z, r) && !wat.contains(x, z);

  fillAddresses();
  markings();
  const ramps = [];       // 횡단보도가 인도에 닿는 자리 — 인도가 차도 높이까지 내려간다
  const nodes = crossings();
  const RG = 8, rg = new Map();
  for (const r of ramps){ const k = sk(Math.floor(r[0] / RG), Math.floor(r[1] / RG)); (rg.get(k) || rg.set(k, []).get(k)).push(r); }
  const rampD = (x, z) => {      // 가장 가까운 경사로까지 (12m 넘으면 99)
    let m = 99; const ci = Math.floor(x / RG), cj = Math.floor(z / RG);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const [rx, rz] of rg.get(sk(i, j)) || []){ const d = Math.hypot(x - rx, z - rz); if (d < m) m = d; }
    return m;
  };
  const curbLift = (x, z) => { const d = rampD(x, z); if (d >= 4.2) return CURB_H; if (d <= 1.7) return 0; const t = (d - 1.7) / 2.5; return CURB_H * t * t * (3 - 2 * t); };
  const nearRamp = (x, z) => rampD(x, z) < 6.5;
  /** 차도 위인가 (ri 번 길은 빼고) */
  const onCarriage = (x, z, ri) => {
    const ci = Math.floor(x / G), cj = Math.floor(z / G);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const s of sg.get(sk(i, j)) || []){
      if (!s[6] || s[7] === ri) continue;
      const dx = s[2] - s[0], dz = s[3] - s[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / L2));
      if (Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t) < s[5] - 0.05) return true;
    }
    return false;
  };
  curbFaces();
  const shops = anchorShops();
  furnish();
  // 처음 설 만한 자리 — 인도 위 (가게 앞 · 길가가 보이게). main.js 가 장소에서 가장 가까운 것을 고른다
  const spots = [];
  for (const r of roads) if (r.sw && !r.bridge) for (const [x, z] of along(offsetLine(r.line, r.wd / 2 + r.sw * 0.3), 25, 10)) spots.push([x, z]);

  function fillAddresses(){
    if (!segs.length) return;
    // 빈 블록 채우기 — 주소 점만으로는 성기다. 길가 15m 칸마다 한 채씩 (공원 · 물 · 학교 등과 높은 아파트 둘레는 빼고)
    const out = createBlocker();
    out.add(keepOut.map(p => ({ p, b: bboxOf(p) })), 'out');
    const T = 30, tall = new Set();
    for (const b of blds) if (b.h >= 18)
      for (let i = Math.floor(b.b[0] / T) - 1; i <= Math.floor(b.b[2] / T) + 1; i++) for (let j = Math.floor(b.b[1] / T) - 1; j <= Math.floor(b.b[3] / T) + 1; j++) tall.add(i + '_' + j);
    const fill = [];
    const S = 15, [gx0, gz0, gx1, gz1] = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
    for (let gx = Math.ceil(gx0 / S) * S; gx < gx1; gx += S) for (let gz = Math.ceil(gz0 / S) * S; gz < gz1; gz += S){
      const h = hash(gx, gz), x = gx + ((h & 15) - 7.5) * 0.4, z = gz + (((h >>> 4) & 15) - 7.5) * 0.4;
      if (tall.has(Math.floor(x / T) + '_' + Math.floor(z / T))) continue;
      const n = near(x, z);
      if (!n || n.d > 30 || out.contains(x, z)) continue;     // 큰 다각형(숲 · 학교)이라 가운데 한 점만 본다
      fill.push([x, z]);
    }
    // 가게 점에도 집을 — 가게가 있는 자리에 건물이 없으면 간판을 달 데가 없다
    const shopPts = pois.filter(p => !p.bus).map(p => [p.x, p.z]);
    for (let [x, z] of shopPts.concat(hn, fill)){
      if (blk.blocked(x, z, 3)) continue;        // 이미 건물 안(이나 바로 곁)이면 — 길 쪽으로 밀다 진짜 건물 앞을 막는다
      const hh = hash(x, z);
      const wd = 8 + (hh % 4), dp = 8 + ((hh >>> 3) % 3), top = 6 + 3 * ((hh >>> 6) % 4);
      const n = near(x, z);
      let ux = 1, uz = 0;
      if (n && n.d < 40){
        ux = n.ux; uz = n.uz;
        const need = dp / 2 + 1.5;                // 인도 가장자리에서 1.5m 물러선다
        if (n.d < need){ x += n.px * (need - n.d); z += n.pz * (need - n.d); }
        const again = near(x, z);
        if (again && again.d < dp / 2 + 0.5) continue;      // 길 사이에 끼었다
      }
      if (wat.contains(x, z)) continue;
      const vx = -uz, vz = ux, a = wd / 2, b = dp / 2;
      const outer = [[x - ux * a - vx * b, z - uz * a - vz * b], [x + ux * a - vx * b, z + uz * a - vz * b], [x + ux * a + vx * b, z + uz * a + vz * b], [x - ux * a + vx * b, z - uz * a + vz * b]];
      if (blk.blocked(x, z, Math.min(a, b)) || outer.some(([px, pz]) => blk.blocked(px, pz, 0.3))) continue;
      if (out.contains(x, z) || outer.some(([px, pz]) => out.contains(px, pz))) continue;     // 물 · 공원 · 학교 땅에 걸치면 짓지 않는다
      const before = blds.length;
      addBld({ outer, holes: [] }, top, 0);
      blk.add([{ ...blds[before] }], 'hn');
    }
  }

  /** 차선 — 가운데 노란 실선(넓은 길은 겹선), 넓은 길은 흰 점선으로 차로를 가른다 */
  function markings(){
    for (const r of roads){
      if (r.wd < 8) continue;
      if (!r.oneway){
        if (r.wd >= 12) for (const o of [0.22, -0.22]) strip(...P.mark, offsetLine(r.line, o), 0.2, C.yellow);
        else strip(...P.mark, r.line, 0.28, C.yellow);
      }
      if (r.wd >= 10) for (const o of r.oneway ? [0] : [r.wd / 4, -r.wd / 4]) for (const d of dashes(offsetLine(r.line, o), 3, 5)) strip(...P.mark, d, 0.18, C.white);
    }
  }

  /** 교차로 횡단보도 — 차도 셋 이상이 만나는 꼭짓점의 각 갈래에 줄무늬 */
  function crossings(){
    const at = new Map();
    roads.forEach((r, li) => r.line.forEach(([x, z], vi) => {
      const k = x.toFixed(2) + ',' + z.toFixed(2);
      (at.get(k) || at.set(k, []).get(k)).push([li, vi]);
    }));
    const out = [];
    for (const occ of at.values()){
      const arms = [];
      for (const [li, vi] of occ){
        const r = roads[li];
        if (r.bridge) continue;
        if (vi > 0) arms.push({ r, vi, dir: -1 });
        if (vi < r.line.length - 1) arms.push({ r, vi, dir: 1 });
      }
      if (arms.length < 3) continue;
      const [nx, nz] = arms[0].r.line[arms[0].vi];
      const maxW = Math.max(...arms.map(a => a.r.wd));
      let rad = 0;
      for (const a of arms){
        const reach = Math.max(...arms.filter(b => b !== a).map(b => b.r.wd / 2 + b.r.sw)) + 1;
        rad = Math.max(rad, reach);
        if (!(a.r.wd >= 8 || (a.r.wd >= 6 && maxW >= 10))) continue;
        const c = walkFrom(a.r.line, a.vi, a.dir, reach + 1.6);
        if (!c) continue;
        const [cx, cz, tx2, tz2] = c, axx = -tz2, azz = tx2;
        for (const e of [1, -1]) ramps.push([cx + axx * e * (a.r.wd / 2 + 0.7), cz + azz * e * (a.r.wd / 2 + 0.7)]);
        const W = a.r.wd - 0.8, n = Math.floor(W / 1.0), pad = (W - n * 1.0) / 2;
        for (let k = 0; k < n; k++){
          const o = -W / 2 + pad + 0.25 + k + 0.25;
          const p = (s, t) => [cx + axx * (o + s) + tx2 * t, 0, cz + azz * (o + s) + tz2 * t];
          pushTri(...P.cross, p(-0.25, -1.5), p(0.25, -1.5), p(0.25, 1.5), C.white);
          pushTri(...P.cross, p(-0.25, -1.5), p(0.25, 1.5), p(-0.25, 1.5), C.white);
        }
        // 정지선
        const s0 = walkFrom(a.r.line, a.vi, a.dir, reach + 4.0);
        if (s0){ const [sx0, sz0, ux0, uz0] = s0; strip(...P.mark, [[sx0 - uz0 * W / 2, sz0 + ux0 * W / 2], [sx0 + uz0 * W / 2, sz0 - ux0 * W / 2]], 0.4, C.white); }
      }
      out.push([nx, nz, rad + 3]);
    }
    return out;
  }
  /** 연석 옆면 — 인도 있는 길의 차도 가장자리에 1m 토막마다 (다른 길의 차도를 가로지르는 토막은 빼고, 경사로에서는 낮아진다) */
  function curbFaces(){
    roads.forEach((r, ri) => {
      if (!r.sw) return;
      for (const e of [r.wd / 2, -r.wd / 2]){
        const o = offsetLine(r.line, e);
        for (let i = 0; i + 1 < o.length; i++){
          const [x0, z0] = o[i], [x1, z1] = o[i + 1], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 1.0));
          for (let k = 0; k < n; k++){
            const ax2 = x0 + (x1 - x0) * k / n, az2 = z0 + (z1 - z0) * k / n, bx2 = x0 + (x1 - x0) * (k + 1) / n, bz2 = z0 + (z1 - z0) * (k + 1) / n;
            if (onCarriage((ax2 + bx2) / 2, (az2 + bz2) / 2, ri)) continue;
            const ha = curbLift(ax2, az2), hb = curbLift(bx2, bz2);
            if (ha < 0.01 && hb < 0.01) continue;
            pushTri(P.bld[0], P.bld[1], [ax2, -0.1, az2], [bx2, -0.1, bz2], [bx2, hb, bz2], C.curbSide);
            pushTri(P.bld[0], P.bld[1], [ax2, -0.1, az2], [bx2, hb, bz2], [ax2, ha, az2], C.curbSide);
          }
        }
      }
    });
  }
  /** 인도 위면 그 높이 (슬라임이 올라선다) */
  function sideLift(x, z){
    if (onCarriage(x, z, -2)) return 0;
    const ci = Math.floor(x / G), cj = Math.floor(z / G);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const s of sg.get(sk(i, j)) || []){
      if (!s[6] || s[4] <= s[5]) continue;
      const dx = s[2] - s[0], dz = s[3] - s[1], L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / L2));
      if (Math.hypot(x - s[0] - dx * t, z - s[1] - dz * t) < s[4]) return curbLift(x, z);
    }
    return 0;
  }
  function walkFrom(line, vi, dir, d){        // 꼭짓점 vi 에서 dir 쪽으로 d 만큼 간 자리 [x, z, 방향 x, 방향 z]
    let t = 0;
    for (let i = vi; i + dir >= 0 && i + dir < line.length; i += dir){
      const [x0, z0] = line[i], [x1, z1] = line[i + dir], L = Math.hypot(x1 - x0, z1 - z0);
      if (t + L >= d + 1.5 && L > 0){ const f = (d - t) / L; return [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, (x1 - x0) / L, (z1 - z0) / L]; }
      t += L;
    }
    return null;
  }

  /** 가게 점 → 가장 가까운 건물 벽 (차양은 지금 짓고, 간판 자리는 main.js 로) */
  function anchorShops(){
    const CG = 20, bg = new Map();
    for (const b of blds) for (let i = Math.floor(b.b[0] / CG); i <= Math.floor(b.b[2] / CG); i++) for (let j = Math.floor(b.b[1] / CG); j <= Math.floor(b.b[3] / CG); j++){
      const k = sk(i, j); (bg.get(k) || bg.set(k, []).get(k)).push(b);
    }
    const out = [], used = new Map(), seen = []; let nid = 0;
    for (const s of pois){
      if (s.bus) continue;
      // 같은 이름이 40m 안에 또 있으면 한 번만 (지도에 같은 가게가 점 둘로 적힌 것)
      if (seen.some(q => q.name === s.name && Math.abs(q.x - s.x) < 40 && Math.abs(q.z - s.z) < 40)) continue;
      seen.push(s);
      let best = null;
      const ci = Math.floor(s.x / CG), cj = Math.floor(s.z / CG);
      const cands = new Set();
      for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const b of bg.get(sk(i, j)) || []) cands.add(b);
      let inB = null;
      for (const b of cands) if (pip(b.p, s.x, s.z)){ inB = b; break; }
      for (const b of inB ? [inB] : cands){
        const p = b.p;
        for (let k = 0; k < p.length; k++){
          const [x0, z0] = p[k], [x1, z1] = p[(k + 1) % p.length], dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz;
          if (L2 < 6.25) continue;           // 2.5m 보다 짧은 벽에는 달지 않는다
          const t = Math.max(0.1, Math.min(0.9, ((s.x - x0) * dx + (s.z - z0) * dz) / L2));
          const fx = x0 + dx * t, fz = z0 + dz * t, d = Math.hypot(s.x - fx, s.z - fz);
          // 길 쪽 벽을 고른다 — 같은 거리면 길에 가까운 벽
          const rd = near(fx, fz, 'road'), score = d + (rd ? Math.max(0, rd.d) * 0.6 : 20);
          if (!best || score < best.score) best = { score, d, b, k, fx, fz, dx, dz, L: Math.sqrt(L2) };
        }
      }
      if (!best || (!inB && best.d > 14)) continue;
      let nx = -best.dz / best.L, nz = best.dx / best.L;
      if (pip(best.b.p, best.fx + nx * 0.3, best.fz + nz * 0.3)){ nx = -nx; nz = -nz; }
      // 같은 벽 같은 자리에 이미 간판이 있으면 위층으로
      if (best.b.id === undefined) best.b.id = nid++;
      const key = best.b.id + ':' + best.k, list = used.get(key) || used.set(key, []).get(key);
      const lv = list.filter(q => Math.hypot(q[0] - best.fx, q[1] - best.fz) < 3.4).length;
      list.push([best.fx, best.fz]);
      let y = 3.55 + lv * 1.5;
      if (y + 0.45 > best.b.h) { if (lv) continue; y = Math.max(1.7, best.b.h - 0.6); }
      const wdt = Math.min(4.6, best.L - 0.4), col = SHOP_COL(s.cls);
      if (!lv && best.b.h >= 4){        // 1층 차양 — 벽에서 비스듬히 내민 천 + 앞 술 (건물과 같은 높이로 올린다)
        const from = P.bld[0].length;
        const ux = best.dx / best.L, uz = best.dz / best.L, h = Math.min(3.2, best.L - 0.4) / 2, c = new THREE.Color(col);
        const A = [best.fx - ux * h, 3.0, best.fz - uz * h], B = [best.fx + ux * h, 3.0, best.fz + uz * h];
        const Cc = [B[0] + nx * 1.0, 2.6, B[2] + nz * 1.0], D = [A[0] + nx * 1.0, 2.6, A[2] + nz * 1.0];
        pushTri(...P.bld, A, B, Cc, c); pushTri(...P.bld, A, Cc, D, c);
        const w2 = c.clone().lerp(new THREE.Color('#FFFFFF'), 0.5);
        pushTri(...P.bld, D, Cc, [Cc[0], 2.35, Cc[2]], w2); pushTri(...P.bld, D, [Cc[0], 2.35, Cc[2]], [D[0], 2.35, D[2]], w2);
        fixed.push([from, P.bld[0].length, best.b.base]);
      }
      out.push({ x: best.fx + nx * 0.14, z: best.fz + nz * 0.14, y: y + best.b.base, nx, nz, w: wdt, name: s.name, icon: ICON[s.cls] || '🏬', col });
    }
    return out;
  }

  /** 가로수 · 공원 나무 · 벤치 · 버스 정류장 */
  function furnish(){
    const T = { trunk: [], round: [], cone: [], rc: [], cc: [], bw: [], bl: [], sh: [], gl: [], po: [], lb: [], ls: [], pb: [], ps: [], hb: [], hs: [], bb: [], bs: [] };
    const taken = new Set();      // 2m 칸 — 나무끼리 · 벤치와 겹치지 않게
    const isTaken = (x, z) => { const i = Math.round(x / 2), j = Math.round(z / 2); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (taken.has((i + a) + '_' + (j + b))) return true; return false; };
    const nearNode = (x, z) => nodes.some(([nx, nz, r]) => (x - nx) ** 2 + (z - nz) ** 2 < r * r);
    const tree = (x, z, h, cr, cone, seed) => {
      T.trunk.push(mat4(x, 0, z, 0, 1, h * (cone ? 0.35 : 0.55), 1));
      taken.add(Math.round(x / 2) + '_' + Math.round(z / 2));
      const col = CROWN[seed % CROWN.length];
      if (cone){ T.cone.push(mat4(x, h * 0.35, z, seed, cr, h * 0.42, cr)); T.cc.push(col); }
      else { T.round.push(mat4(x, h * 0.55 + cr * 0.55, z, seed, cr, cr * 0.85, cr)); T.rc.push(col); }
      addProp(x, z, 0.22);
    };
    // 가로수 — 인도가 있는 길, 9m 마다 양쪽 (교차로 · 다리 · 건물 · 물 · 다른 길 위는 빼고)
    let n = 0;
    for (const r of roads){
      if (r.sw < 2.5 || r.bridge) continue;
      for (const side of [1, -1]){
        const o = offsetLine(r.line, side * (r.wd / 2 + r.sw * 0.6));
        for (const [x, z] of along(o, 9, 4.5)){
          if (n > 1800) break;
          if (nearNode(x, z) || !free(x, z, 1.2)) continue;
          const rd = near(x, z, 'road'); if (rd && rd.d < 0.5) continue;
          const h = hash(x, z); tree(x, z, 6 + (h % 3), 1.5 + (h % 5) * 0.12, false, h); n++;
        }
      }
    }
    // 가로등 — 인도 있는 큰길은 양쪽 34m 마다 엇갈려 높고 밝게, 골목은 한쪽씩 번갈아 24m 마다 작고 조금 어둡게
    let nl = 0;
    const lampAt = new Set(), lk = (x, z) => Math.round(x / 8) + '_' + Math.round(z / 8);
    const lampNear = (x, z, R) => { const i = Math.round(x / 8), j = Math.round(z / 8), n = Math.ceil(R / 8); for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if (lampAt.has((i + a) + '_' + (j + b))) return true; return false; };
    for (const r of roads){
      const big = r.sw > 0;
      if (!big && r.wd < 3) continue;
      const sides = big ? [1, -1] : [1];
      for (const side of sides){
        const o = offsetLine(r.line, side * (r.wd / 2 + (big ? 0.55 : 0.35)));
        // 길 토막이 짧아(교차로 사이 · 타일 경계) 간격보다 짧은 것이 많다 — 짧은 토막도 가운데쯤 하나, 이웃 등과는 떨어지게(lampNear)
        let Ln = 0; for (let k = 0; k + 1 < o.length; k++) Ln += Math.hypot(o[k + 1][0] - o[k][0], o[k + 1][1] - o[k][1]);
        const every = big ? 34 : 24, st = Ln >= every ? (big && side < 0 ? every * 0.75 : every * 0.25) : Ln * (side < 0 ? 0.62 : 0.38);
        along(o, every, st).forEach(([x0, z0, ux, uz], i) => {
          if (nl > 1500) return;
          let sd = side;
          let x = x0, z = z0;
          if (!big && i % 2){ x = x0 + uz * (r.wd + 0.7); z = z0 - ux * (r.wd + 0.7); sd = -1; }     // 골목은 건너편으로 번갈아
          if (onCarriage(x, z, -2) || !free(x, z, 0.5) || lampNear(x, z, big ? 14 : 11)) return;
          lampAt.add(lk(x, z));
          const vx = uz * sd, vz = -ux * sd, ry = Math.atan2(vx, vz);       // 차도 쪽
          const reach = big ? 2.2 : 0.75, px = x + vx * reach, pz = z + vz * reach;
          if (big){ T.lb.push(mat4(x, 0, z, ry, 1, 1, 1)); T.bb.push(mat4(x, 0, z, ry, 1, 1, 1)); T.pb.push(mat4(px, 0.06, pz, 0, 9.5, 1, 9.5)); T.hb.push(mat4(px, 8.7, pz, 0, 1.1, 0.55, 1.1)); }
          else { T.ls.push(mat4(x, 0, z, ry, 1, 1, 1)); T.bs.push(mat4(x, 0, z, ry, 1, 1, 1)); T.ps.push(mat4(px, 0.06, pz, 0, 4.6, 1, 4.6)); T.hs.push(mat4(px, 4.3, pz, 0, 0.55, 0.3, 0.55)); }
          addProp(x, z, 0.15); nl++;
        });
      }
    }
    // 벤치 — 공원 안 산책로 옆, 30m 마다 번갈아
    const gb = createBlocker(); gb.add(greens.map(q => ({ p: q.outer, b: bboxOf(q.outer) })), 'g');
    const benchAt = (x, z, ry) => { taken.add(Math.round(x / 2) + '_' + Math.round(z / 2)); T.bw.push(mat4(x, 0, z, ry, 1, 1, 1)); T.bl.push(mat4(x, 0, z, ry, 1, 1, 1)); addProp(x, z, 0.85, 0.3, ry); };
    let nb = 0;
    for (const p of paths){
      if (/cycleway|steps/.test(p.sub)) continue;
      along(p.line, 30, 12).forEach(([x0, z0, ux, uz], i) => {
        if (nb > 400) return;
        const sd = i % 2 ? 1 : -1, x = x0 - uz * 1.9 * sd, z = z0 + ux * 1.9 * sd;
        if (!gb.contains(x, z) || !free(x, z, 1.0)) return;
        const rd = near(x, z, 'road'); if (rd && rd.d < 0.35) return;
        benchAt(x, z, Math.atan2(uz * sd, -ux * sd)); nb++;     // 앞(+Z)이 산책로 쪽
      });
    }
    // 버스 정류장 — 지도의 정류장 점을 가장 가까운 차도 가장자리로, 차도를 보게
    for (const s of pois){
      if (!s.bus) continue;
      const rd = near(s.x, s.z, 'drive'); if (!rd || rd.d > 25) continue;
      const x = s.x + rd.px * (1.6 - rd.d), z = s.z + rd.pz * (1.6 - rd.d);
      if (blk.blocked(x, z, 1.2)) continue;
      const ry = Math.atan2(-rd.px, -rd.pz);         // 앞(+Z)이 차도 쪽
      T.sh.push(mat4(x, 0, z, ry, 1, 1, 1)); T.gl.push(mat4(x, 0, z, ry, 1, 1, 1));
      const c = Math.cos(ry), sn = Math.sin(ry);
      T.bw.push(mat4(x - sn * 0.35, 0, z - c * 0.35, ry, 1, 1, 1)); T.bl.push(mat4(x - sn * 0.35, 0, z - c * 0.35, ry, 1, 1, 1));
      T.po.push(mat4(x + c * 2.2 + sn * 0.6, 0, z - sn * 2.2 + c * 0.6, ry, 1, 1, 1));
      addProp(x - sn * 0.6, z - c * 0.6, 1.7, 0.2, ry);
    }
    // 공원 · 숲 나무 — 넓이에 맞춰 (숲은 빽빽이, 풀밭은 성기게), 길 · 벤치 · 건물 · 물 위는 빼고
    let nt = 0;
    for (const q of greens){
      const bb = bboxOf(q.outer), area = Math.abs(area2(q.outer)) / 2;
      let want = Math.min(400, Math.floor(area / (q.dense ? 55 : 240)));
      const rnd = mulberry(hash(bb[0], bb[1]));
      for (let k = 0; k < want * 3 && want > 0 && nt < 2600; k++){
        const x = bb[0] + rnd() * (bb[2] - bb[0]), z = bb[1] + rnd() * (bb[3] - bb[1]);
        if (!pip(q.outer, x, z) || q.holes.some(h => pip(h, x, z))) continue;
        const rd = near(x, z, 'road'); if (rd && rd.d < 1.6) continue;
        if (isTaken(x, z) || !free(x, z, 2)) continue;
        const h = hash(x, z), cone = q.dense && (h & 1);
        tree(x, z, 4.5 + (h % 5), 1.4 + (h % 7) * 0.16, cone, h); want--; nt++;
      }
    }
    for (const m of [
      instanced(GEO.trunk, PMAT.trunk, T.trunk, null, hAt), instanced(GEO.round, PMAT.crown, T.round, T.rc, hAt), instanced(GEO.cone, PMAT.crown, T.cone, T.cc, hAt),
      instanced(GEO.benchWood, PMAT.benchWood, T.bw, null, hAt), instanced(GEO.benchLeg, PMAT.benchLeg, T.bl, null, hAt),
      instanced(GEO.shelter, PMAT.shelter, T.sh, null, hAt), instanced(GEO.glass, PMAT.glass, T.gl, null, hAt), instanced(GEO.pole, PMAT.pole, T.po, null, hAt),
      instanced(GEO.lampBig, LMAT.pole, T.lb, null, hAt), instanced(GEO.lampSmall, LMAT.poleS, T.ls, null, hAt),
      instanced(GEO.bulbBig, LMAT.bulbBig, T.bb, null, hAt), instanced(GEO.bulbSmall, LMAT.bulbSmall, T.bs, null, hAt)
    ]) if (m) group.add(m);
    // 불빛 고임(땅) · 불빛 둘레 — 차례는 횡단보도(8.5) 뒤 · 그림자(9) 앞, 무리 · 깊이를 쓰지 않는다
    for (const [geo, mt, list, o] of [[GEO.pool, LMAT.poolBig, T.pb, 8.8], [GEO.pool, LMAT.poolSmall, T.ps, 8.8], [GEO.halo, LMAT.haloBig, T.hb, 11], [GEO.halo, LMAT.haloSmall, T.hs, 11]]){
      const m = instanced(geo, mt, list, null, hAt); if (m){ m.renderOrder = o; group.add(m); }
    }
  }

  // 그리는 차례: 땅(0) → 공원 → 물 → 물가 → 인도 → 연석 → 보행로 · 자전거길 → 차도 → 차선 → 횡단보도 → (그림자) → 건물(10)
  const LAY = [['park', 1, MAT.park, 4], ['water', 2, MAT.water, 9], ['bank', 3, MAT.plain], ['side', 4, MAT.pave, 2.2], ['curb', 5, MAT.plain],
    ['path', 6, MAT.pave, 2.2], ['cycle', 6, MAT.road, 6], ['road', 7, MAT.road, 6], ['mark', 8, MAT.plain], ['cross', 8.5, MAT.plain]];
  for (const [k, o, mt, uv] of LAY){
    const up = k === 'side' || k === 'curb';
    const [pos, col] = up ? drape(P[k][0], P[k][1], hAt, curbLift, nearRamp) : drape(P[k][0], P[k][1], hAt);
    const m = mesh(pos, col, mt, o, uv); if (m) group.add(m);
  }
  // 건물 · 차양은 통째로 한 높이, 다리 옆면 · 난간 같은 나머지는 꼭짓점마다 땅을 따라
  { const pos = P.bld[0]; let f = 0; fixed.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < pos.length; i += 3){
      while (f < fixed.length && i >= fixed[f][1]) f++;
      pos[i + 1] += f < fixed.length && i >= fixed[f][0] ? fixed[f][2] : hAt(pos[i], pos[i + 2]);
    } }
  const b = mesh(P.bld[0], P.bld[1], bldMat, 10); if (b) group.add(b);
  group.add(...terrain(ax, az, bx, bz, hAt));
  // 작은 지도에 그릴 평면 (main.js 의 지도) — 선은 상자를 붙여 둔다 (보이는 것만 그리게)
  const lb = line => { const b = bboxOf(line); return { line, b }; };
  const plan = {
    roads: roads.map(r => ({ ...lb(r.line), wd: r.wd + r.sw * 2 })),
    paths: paths.map(p => lb(p.line)),
    greens: greens.map(q => lb(q.outer)),
    waters: waters.map(lb),
    blds: blds.map(b => ({ line: b.p, b: b.b })),
  };
  const box = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
  const lift = (x, z) => x < box[0] || x > box[2] || z < box[1] || z > box[3] ? -1 : sideLift(x, z);
  return { group, blds: blds.concat(props), shops, spots, plan, lift, nb: blds.length };
}

/* ─── 부딪힘: 건물 바닥을 16m 칸에 나눠 둔다 ─── */
const CELL = 16;
export function createBlocker(){
  const grid = new Map();      // 'i_j' → [bld …]
  const key = (i, j) => i + '_' + j;
  function add(list, tag){
    for (const b of list){
      b.tag = tag;
      for (let i = Math.floor(b.b[0] / CELL); i <= Math.floor(b.b[2] / CELL); i++)
        for (let j = Math.floor(b.b[1] / CELL); j <= Math.floor(b.b[3] / CELL); j++){
          const k = key(i, j); (grid.get(k) || grid.set(k, []).get(k)).push(b);
        }
    }
  }
  function drop(tag){
    for (const [k, a] of grid){ const f = a.filter(b => b.tag !== tag); f.length ? grid.set(k, f) : grid.delete(k); }
  }
  /** (x, z) 를 덮은 건물 지붕의 높이 (해발 기준 · 없으면 −1e9) */
  function heightAt(x, z){
    const a = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!a) return -1e9;
    let h = -1e9;
    for (const bl of a) if (bl.top > h && hit(bl, x, z)) h = bl.top;
    return h;
  }
  function hit({ p, b }, x, z){
    if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) return false;
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++){
      const [xi, zi] = p[i], [xj, zj] = p[j];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
    }
    return c;
  }
  function inside(x, z){
    const a = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!a) return false;
    for (const { p, b } of a){
      if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      let c = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++){
        const [xi, zi] = p[i], [xj, zj] = p[j];
        if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
      }
      if (c) return true;
    }
    return false;
  }
  /** 반지름 r 의 동그라미가 건물에 걸리는가 */
  function blocked(x, z, r){
    if (inside(x, z)) return true;
    for (const rr of r > 1.5 ? [r, r / 2] : [r])
      for (let k = 0; k < 8; k++){ const a = k * Math.PI / 4; if (inside(x + Math.cos(a) * rr, z + Math.sin(a) * rr)) return true; }
    return false;
  }
  return { add, drop, blocked, heightAt, contains: inside };
}
