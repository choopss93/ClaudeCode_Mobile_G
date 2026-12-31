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
import { buildSignals } from './signal.js?v=m9';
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
function clipLine(pts, E, M = 0){        // → 조각들 (M — 둘레를 이만큼 더 남긴다)
  const out = []; let cur = null;
  for (let i = 0; i + 1 < pts.length; i++){
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], dx = x1 - x0, dy = y1 - y0;
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, q] of [[-dx, x0 + M], [dx, E + M - x0], [-dy, y0 + M], [dy, E + M - y0]]){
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
/* ─── 볼록 다각형 — 인도에서 차도를 도려낸다 (사용자 지적: 테두리만 올라가고 안쪽은 그대로였다) ─── */
const ccw = p => area2(p) < 0 ? p.slice().reverse() : p;
/** 볼록 다각형을 직선 a→b 로 가른다 → [안쪽(왼쪽), 바깥쪽] */
function split(p, a, b){
  const inn = [], out = [], dx = b[0] - a[0], dz = b[1] - a[1], side = q => dx * (q[1] - a[1]) - dz * (q[0] - a[0]);
  for (let i = 0; i < p.length; i++){
    const u = p[i], v = p[(i + 1) % p.length], su = side(u), sv = side(v);
    if (su >= 0) inn.push(u); if (su <= 0) out.push(u);
    if ((su > 0 && sv < 0) || (su < 0 && sv > 0)){ const t = su / (su - sv), m = [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t]; inn.push(m); out.push(m); }
  }
  return [inn, out];
}
const big = p => p.length > 2 && Math.abs(area2(p)) > 0.02;
/** 볼록 p 에서 볼록 c 를 뺀 조각들 */
function subtract(p, c){
  const out = []; let rest = p;
  for (let i = 0; i < c.length; i++){
    const [inn, o] = split(rest, c[i], c[(i + 1) % c.length]);
    if (big(o)) out.push(o);
    if (!big(inn)) return [p];        // 만나지 않는다 — 쪼개지 않고 그대로
    rest = inn;
  }
  return out;
}
const inConvex = (p, x, z) => { for (let i = 0; i < p.length; i++){ const a = p[i], b = p[(i + 1) % p.length]; if ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false; } return true; };
/** 볼록 다각형 모음 — 32m 칸에 나눠 둔다 */
function polySet(){
  const g = new Map(), all = [], C = 32;
  return {
    all,
    add(p, main){ p = ccw(p); if (!big(p)) return; const o = { p, main, b: bboxOf(p), n: all.length }; all.push(o);
      for (let i = Math.floor(o.b[0] / C); i <= Math.floor(o.b[2] / C); i++) for (let j = Math.floor(o.b[1] / C); j <= Math.floor(o.b[3] / C); j++){ const k = i + '_' + j; (g.get(k) || g.set(k, []).get(k)).push(o); } },
    hit(b){ const r = new Set();
      for (let i = Math.floor(b[0] / C); i <= Math.floor(b[2] / C); i++) for (let j = Math.floor(b[1] / C); j <= Math.floor(b[3] / C); j++)
        for (const o of g.get(i + '_' + j) || []) if (o.b[0] < b[2] && o.b[2] > b[0] && o.b[1] < b[3] && o.b[3] > b[1]) r.add(o);
      return r; },
    has(x, z){ for (const o of g.get(Math.floor(x / C) + '_' + Math.floor(z / C)) || []) if (x >= o.b[0] && x <= o.b[2] && z >= o.b[1] && z <= o.b[3] && inConvex(o.p, x, z)) return true; return false; }
  };
}
function fan(pos, col, p, rgb){ for (let i = 1; i + 1 < p.length; i++) pushTri(pos, col, [p[0][0], 0, p[0][1]], [p[i][0], 0, p[i][1]], [p[i + 1][0], 0, p[i + 1][1]], rgb); }
/** 토막 하나의 옆으로 u~v (왼쪽 +) 네모 */
function slab(x0, z0, x1, z1, u, v){
  const L = Math.hypot(x1 - x0, z1 - z0) || 1, nx = -(z1 - z0) / L, nz = (x1 - x0) / L;
  return [[x0 + nx * u, z0 + nz * u], [x1 + nx * u, z1 + nz * u], [x1 + nx * v, z1 + nz * v], [x0 + nx * v, z0 + nz * v]];
}
const disc = (x, z, r) => { const p = []; for (let k = 0; k < 14; k++){ const a = k / 14 * Math.PI * 2; p.push([x + Math.cos(a) * r, z + Math.sin(a) * r]); } return p; };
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
// 다리 바닥 — 아래로 다른 길이 지나가므로 땅 위 평면과 달리 깊이를 쓴다 (차선 · 연석은 같은 높이라 앞으로 당긴다)
const deckOf = (map, pull) => new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, map, polygonOffset: !!pull, polygonOffsetFactor: -pull, polygonOffsetUnits: -pull * 4 });
Object.assign(MAT, { dRoad: deckOf(TEX.asphalt, 0), dPave: deckOf(TEX.pave, 0), dMark: deckOf(null, 2),
  face: new THREE.MeshBasicMaterial({ vertexColors: true, depthWrite: false }) });      // 연석 옆면 — 차도에서만 보인다 (뒤에서는 인도에 가린다)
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
/* 인도 · 연석은 차도보다 CURB_H 높다 (사용자 요청 — 인도와 연석이 같은 높이, 횡단보도 쪽은 차도 높이로 비스듬히). 실제로는 큰길 차도를 그만큼 낮춘다.
   lift(x, z) 는 그 자리에서 더 올릴 높이, fine(x, z, 변) 이 돌려준 길이²까지 쪼갠다 (경사로가 매끈하게) */
const CURB_H = 0.15;
function drape(pos, col, hAt, lift, fine){
  const P = [], C = [];
  const put = (a, b, c, ca, cb, cc, d) => {
    const l1 = (a[0] - b[0]) ** 2 + (a[2] - b[2]) ** 2, l2 = (b[0] - c[0]) ** 2 + (b[2] - c[2]) ** 2, l3 = (c[0] - a[0]) ** 2 + (c[2] - a[2]) ** 2, mx = Math.max(l1, l2, l3);
    let lim = DRAPE * DRAPE; const f = fine && mx > 1.44 && fine((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3, Math.sqrt(mx)); if (f) lim = f;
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

/** 이 타일의 높이를 257×257 마디로 미리 재 둔다 (dem.js 의 마디와 같은 자리) — 꼭짓점 수십만 개마다 위경도를 다시 푸는 것이 짓는 시간의 절반이었다 */
function localHeight(tx, ty, toXY, h){
  const n = 256, [ax, az] = toXY(latOf(ty), lngOf(tx)), [bx, bz] = toXY(latOf(ty + 1), lngOf(tx + 1)), g = new Float32Array((n + 1) * (n + 1)), e = 1e-3;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) g[j * (n + 1) + i] = h(Math.max(ax + e, Math.min(bx - e, ax + (bx - ax) * i / n)), Math.max(az + e, Math.min(bz - e, az + (bz - az) * j / n)));
  const kx = n / (bx - ax), kz = n / (bz - az);
  return (x, z) => {
    const u = (x - ax) * kx, v = (z - az) * kz;
    if (u < 0 || v < 0 || u > n || v > n) return h(x, z);
    const i = Math.min(n - 1, u | 0), j = Math.min(n - 1, v | 0), fu = u - i, fv = v - j, k = j * (n + 1) + i;
    return (g[k] * (1 - fu) + g[k + 1] * fu) * (1 - fv) + (g[k + n + 1] * (1 - fu) + g[k + n + 2] * fu) * fv;
  };
}

export function buildTile(buf, tx, ty, toXY, hAt0 = () => 0){
  const hAt = localHeight(tx, ty, toXY, hAt0);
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
  const cars = [];       // 차도 토막 { x0, z0, x1, z1, h(반폭), sw, bridge } — 타일 둘레 30m 바깥까지 (경계에서 연석이 길을 가로막지 않게)
  const decks = [];      // 다리 { line, L, h0, h1, out } — 바닥은 양 끝을 곧게 잇는다 (땅은 강 쪽으로 꺼진다)
  const areas = [];      // 다리 면 (삼각형)
  const P = {};
  for (const k of ['park', 'water', 'bank', 'side', 'curb', 'path', 'cycle', 'road', 'mark', 'cross', 'main', 'face', 'dRoad', 'dPath', 'dSide', 'dCurb', 'dMark', 'dFace', 'rail', 'bld']) P[k] = [[], []];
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

  const rails = [];
  const railing = (o, bar) => rails.push([o, bar]);      // 다리 높이는 모든 다리를 안 뒤에 — surfaces 에서 세운다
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
            const t = [[], []]; flat(t[0], t[1], q, 0, C.side);
            for (let i = 0; i < t[0].length; i += 9) areas.push([[t[0][i], t[0][i + 2]], [t[0][i + 3], t[0][i + 5]], [t[0][i + 6], t[0][i + 8]]]);
            for (let i = 0; i < q.outer.length; i++) railing([q.outer[i], q.outer[(i + 1) % q.outer.length]], false);
          }
          continue;
        }
        if (ft.type !== 2 || SKIP.has(cls)) continue;
        const wd = ROAD_W[cls] || 5, sw = SIDE_W[cls] || 0, bridge = g.brunnel === 'bridge';
        const isPath = cls === 'path' || cls === 'track';
        for (const r of rings(ft.geom)){
          const src = pairs(r);
          if (bridge) for (const p of clipLine(src, E, 60)){
            const l = p.map(w); let Ln = 0; for (let i = 0; i + 1 < l.length; i++) Ln += Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]);
            if (Ln > 1) decks.push({ line: l, L: Ln, h0: hAt(...l[0]), h1: hAt(...l[l.length - 1]), out: wd / 2 + sw + 0.4 });
          }
          if (!isPath) for (const p of clipLine(src, E, 60)){ const l = p.map(w); for (let i = 0; i + 1 < l.length; i++) cars.push({ x0: l[i][0], z0: l[i][1], x1: l[i + 1][0], z1: l[i + 1][1], h: wd / 2, sw, bridge }); }
          for (const piece of clipLine(src, E)){
            const line = piece.map(w);
            if (isPath){
              const cyc = g.subclass === 'cycleway';
              ribbon(...(bridge ? P.dPath : cyc ? P.cycle : P.path), line, cyc ? 2.6 : wd, 0, cyc ? C.cycle : C.path);
              paths.push({ line, sub: g.subclass || '' });
            } else roads.push({ line, wd, sw, cls, bridge, oneway: !!g.oneway });
            for (let i = 0; i + 1 < line.length; i++) segs.push([line[i][0], line[i][1], line[i + 1][0], line[i + 1][1], wd / 2 + sw, wd / 2, !isPath, isPath ? -1 : roads.length - 1]);
            if (bridge) for (const side of [1, -1]) railing(offsetLine(line, side * (wd / 2 + sw + 0.1)), true);      // 옆면과 난간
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
  const sigs = [];        // 신호등을 세울 횡단보도
  const nodes = crossings();
  const RG = 8, rg = new Map();
  for (const r of ramps){ const k = sk(Math.floor(r[0] / RG), Math.floor(r[1] / RG)); (rg.get(k) || rg.set(k, []).get(k)).push(r); }
  const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  /* 높이 — 땅 · 인도 · 골목 · 건물 바닥이 0, **인도 있는 길의 차도만 CURB_H 낮다**. 그래서 연석 안쪽은 어디나 인도와 같은 높이로 채워진다.
     인도는 횡단보도 끝에서 차도 높이까지 내려간다: 길 방향 1.6m 안은 평평, 3.4m 에서 다 오르고, 차도에서 2.4m 물러나면 다 오른다. */
  const sideLift = (x, z) => {
    let m = 1; const ci = Math.floor(x / RG), cj = Math.floor(z / RG);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const [rx, rz, ux, uz] of rg.get(sk(i, j)) || []){
      const dx = x - rx, dz = z - rz, al = Math.abs(dx * ux + dz * uz), ac = Math.abs(-dx * uz + dz * ux);
      m = Math.min(m, Math.max(smooth((al - 1.6) / 1.8), smooth((ac - 0.5) / 1.9)));
    }
    return -CURB_H * (1 - m);
  };
  const nearRamp = (x, z, s) => { const ci = Math.floor(x / RG), cj = Math.floor(z / RG);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const [rx, rz] of rg.get(sk(i, j)) || []) if (Math.hypot(x - rx, z - rz) < 3.8 + s * 0.6) return 1.44; return 0; };
  const cg = new Map();        // 큰길 토막을 둘레 (반폭 + 9m) 까지 넓혀 넣어 둔다 — 한 칸만 보면 된다
  for (const c of cars) if (c.sw){ const e = c.h + 9;
    for (let i = Math.floor((Math.min(c.x0, c.x1) - e) / 16); i <= Math.floor((Math.max(c.x0, c.x1) + e) / 16); i++) for (let j = Math.floor((Math.min(c.z0, c.z1) - e) / 16); j <= Math.floor((Math.max(c.z0, c.z1) + e) / 16); j++){ const k = i * 65536 + j; (cg.get(k) || cg.set(k, []).get(k)).push(c); } }
  const mainD = (x, z) => {       // 인도 있는 길의 차도까지 (안이면 음수, 9m 넘으면 99)
    const a = cg.get(Math.floor(x / 16) * 65536 + Math.floor(z / 16)); let m = 99;
    if (a) for (const c of a){
      const dx = c.x1 - c.x0, dz = c.z1 - c.z0, t = Math.max(0, Math.min(1, ((x - c.x0) * dx + (z - c.z0) * dz) / (dx * dx + dz * dz || 1)));
      m = Math.min(m, Math.sqrt((x - c.x0 - dx * t) ** 2 + (z - c.z0 - dz * t) ** 2) - c.h);
    }
    return m;
  };
  const slivers = polySet();
  const roadLift = (x, z) => slivers.has(x, z) ? -CURB_H : -CURB_H * (1 - smooth(mainD(x, z) / 4));      // 골목은 큰길로 나오며 4m 에 걸쳐 내려간다
  const nearMain = (x, z, s) => { const d = mainD(x, z); return d > -1 - s * 0.6 && d < 4 + s * 0.6 ? 4 : 0; };
  /** 다리 바닥이 땅보다 얼마나 높은가 (다리 위가 아니면 null) — R: 다리 줄에서 이만큼까지 다리로 본다 */
  const deckAt = (x, z, R) => {
    let best = null;
    for (const d of decks){
      if (x < d.b[0] - 45 || x > d.b[2] + 45 || z < d.b[1] - 45 || z > d.b[3] + 45) continue;
      let t = 0;
      for (let i = 0; i + 1 < d.line.length; i++){
        const [x0, z0] = d.line[i], [x1, z1] = d.line[i + 1], dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz) || 1e-6;
        const raw = ((x - x0) * dx + (z - z0) * dz) / (L * L), f = Math.max(0, Math.min(1, raw)), q = Math.hypot(x - x0 - dx * f, z - z0 - dz * f);
        if (q < (R || d.out) && (!best || q < best[0])) best = [q, d.h0 + (d.h1 - d.h0) * (t + L * f) / d.L];
        t += L;
      }
    }
    return best ? Math.max(0, best[1] - hAt(x, z)) : null;
  };
  for (const d of decks) d.b = bboxOf(d.line);
  const hDeck = (x, z) => hAt(x, z) + (deckAt(x, z, 40) || 0);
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
  const ground = polySet(), over = polySet();      // 차도 면 — 땅 위 · 다리 위
  surfaces();
  const signals = placeSignals();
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
      const K = r.bridge ? P.dMark : P.mark;
      if (!r.oneway){
        if (r.wd >= 12) for (const o of [0.22, -0.22]) strip(...K, offsetLine(r.line, o), 0.2, C.yellow);
        else strip(...K, r.line, 0.28, C.yellow);
      }
      if (r.wd >= 10) for (const o of r.oneway ? [0] : [r.wd / 4, -r.wd / 4]) for (const d of dashes(offsetLine(r.line, o), 3, 5)) strip(...K, d, 0.18, C.white);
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
    // 큰길끼리 만나는 꼭짓점 — 왕복이 따로 그려진 길은 한 교차로가 꼭짓점 여럿이라, 그 사이를 잇는 짧은 토막에는 횡단보도를 두지 않는다
    const hub = new Set();
    for (const [k, occ] of at){ let n = 0, w = 0; for (const [li, vi] of occ){ const r = roads[li]; if (r.wd < 8) continue; n += (vi > 0) + (vi < r.line.length - 1); w = Math.max(w, r.wd); } if (n >= 3 && w >= 10) hub.add(k); }
    const inner = (r, vi, dir) => { let t = 0;
      for (let i = vi; i + dir >= 0 && i + dir < r.line.length; i += dir){ const a = r.line[i], b = r.line[i + dir]; t += Math.hypot(b[0] - a[0], b[1] - a[1]); if (t > 42) return false; if (hub.has(b[0].toFixed(2) + ',' + b[1].toFixed(2))) return true; } return false; };
    for (const [key, occ] of at){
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
        if (hub.has(key) && inner(a.r, a.vi, a.dir)) continue;
        const c = walkFrom(a.r.line, a.vi, a.dir, reach + 1.6);
        if (!c) continue;
        const [cx, cz, tx2, tz2] = c, axx = -tz2, azz = tx2;
        if (hub.has(key)) sigs.push({ x: cx, z: cz, tx: tx2, tz: tz2, wd: a.r.wd, oneway: a.r.oneway, car: !(a.r.oneway && a.dir === 1), nx, nz });
        for (const e of [1, -1]) ramps.push([cx + axx * e * a.r.wd / 2, cz + azz * e * a.r.wd / 2, tx2, tz2]);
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
  /** 차도 · 인도 · 연석을 겹치지 않는 면으로 — 차도(네모 + 꺾이는 데 동그라미)를 모으고, 인도는 거기서 차도를 도려낸다.
   *  연석은 차도 면을 모두 합친 바깥선에만 선다. 차도에 둘러싸인 빈 땅은 통째로 인도로 채우고(교통섬), 아주 작은 조각은 차도로 메운다. */
  function surfaces(){
    const bx0 = Math.min(ax, bx), bz0 = Math.min(az, bz), bx1 = Math.max(ax, bx), bz1 = Math.max(az, bz);
    const walk = polySet(), walkUp = polySet();
    const nodesAt = new Map();
    const arm = (x, z, c, ux, uz) => { const k = x.toFixed(1) + ',' + z.toFixed(1); (nodesAt.get(k) || nodesAt.set(k, { x, z, a: [] }).get(k)).a.push({ h: c.h, o: c.sw ? c.h + c.sw : 0, ux, uz, up: c.bridge }); };
    for (const c of cars){
      const L = Math.hypot(c.x1 - c.x0, c.z1 - c.z0); if (L < 0.05) continue;
      const ux = (c.x1 - c.x0) / L, uz = (c.z1 - c.z0) / L;
      arm(c.x0, c.z0, c, ux, uz); arm(c.x1, c.z1, c, -ux, -uz);
      (c.bridge ? over : ground).add(slab(c.x0, c.z0, c.x1, c.z1, c.h, -c.h), !!c.sw);
      if (c.sw) for (const e of [1, -1]) for (let k = 0, n = Math.ceil(L / 40); k < n; k++){
        const p = f => [c.x0 + (c.x1 - c.x0) * f, c.z0 + (c.z1 - c.z0) * f], [a0, a1] = p(k / n), [b0, b1] = p((k + 1) / n);
        (c.bridge ? walkUp : walk).add(slab(a0, a1, b0, b1, e * c.h, e * (c.h + c.sw)));
      }
    }
    for (const { x, z, a } of nodesAt.values()){
      if (a.length < 2) continue;
      if (a.length === 2 && a[0].ux * a[1].ux + a[0].uz * a[1].uz < -0.9995 && a[0].h === a[1].h) continue;      // 곧게 이어진다
      const up = a.every(q => q.up), second = k => a.map(q => q[k]).sort((p, q) => q - p)[1];
      (up ? over : ground).add(disc(x, z, second('h') * 1.01), a.filter(q => q.o).length > 1);
      const o = second('o'); if (o) (up ? walkUp : walk).add(disc(x, z, o));
    }
    // 둘러싸인 땅 찾기 — 2m 칸으로 칠해 이어진 덩어리를 센다
    const S = 2, NX = Math.ceil((bx1 - bx0) / S), NZ = Math.ceil((bz1 - bz0) / S), M = new Uint8Array(NX * NZ);
    for (const set of [ground, over]) for (const { p, b } of set.all)
      for (let j = Math.max(0, Math.floor((b[1] - bz0) / S)); j <= Math.min(NZ - 1, Math.floor((b[3] - bz0) / S)); j++) for (let i = Math.max(0, Math.floor((b[0] - bx0) / S)); i <= Math.min(NX - 1, Math.floor((b[2] - bx0) / S)); i++)
        if (!M[j * NX + i] && inConvex(p, bx0 + (i + 0.5) * S, bz0 + (j + 0.5) * S)) M[j * NX + i] = 1;
    const st = new Int32Array(NX * NZ);
    for (let q0 = 0; q0 < M.length; q0++){
      if (M[q0]) continue;
      let n = 0, top = 0, edge = false; st[top++] = q0; M[q0] = 2;
      const keep = [];
      while (top){
        const q = st[--top], i = q % NX, j = (q - i) / NX; n++;
        if (keep.length < 800) keep.push(q);
        if (!i || !j || i === NX - 1 || j === NZ - 1) edge = true;
        if (i && !M[q - 1]){ M[q - 1] = 2; st[top++] = q - 1; }
        if (i < NX - 1 && !M[q + 1]){ M[q + 1] = 2; st[top++] = q + 1; }
        if (j && !M[q - NX]){ M[q - NX] = 2; st[top++] = q - NX; }
        if (j < NZ - 1 && !M[q + NX]){ M[q + NX] = 2; st[top++] = q + NX; }
      }
      if (edge || n >= 800) continue;
      const at = q => [bx0 + (q % NX + 0.5) * S, bz0 + (Math.floor(q / NX) + 0.5) * S];
      if (!keep.some(q => mainD(...at(q)) < 3)) continue;              // 골목끼리 둘러싼 땅은 그대로
      const tiny = n * S * S < 40;
      if (!tiny && keep.some(q => { const [x, z] = at(q); return blk.contains(x, z) || wat.contains(x, z); })) continue;
      keep.sort((a, b) => a - b);
      for (let k = 0; k < keep.length;){       // 줄마다 이어진 칸을 한 네모로 (차도 쪽으로 넉넉히 — 어차피 도려낸다)
        let e = k; while (e + 1 < keep.length && keep[e + 1] === keep[e] + 1 && keep[e + 1] % NX) e++;
        const [x0, z0] = at(keep[k]), [x1] = at(keep[e]), g = tiny ? 1.6 : 3;
        const r = [[x0 - g, z0 - (tiny ? 1.6 : 2.2)], [x1 + g, z0 - (tiny ? 1.6 : 2.2)], [x1 + g, z0 + (tiny ? 1.6 : 2.2)], [x0 - g, z0 + (tiny ? 1.6 : 2.2)]];
        if (tiny){ ground.add(r, true); slivers.add(r); } else walk.add(r);
        k = e + 1;
      }
    }
    // 아주 좁은 틈(1.8m 아래) — 두 차도 사이에 낀 부스러기 땅은 차도로 메운다 (칸으로는 놓친다)
    for (const o of ground.all.slice()) for (let i = 0; i < o.p.length; i++){
      const [x0, z0] = o.p[i], [x1, z1] = o.p[(i + 1) % o.p.length], L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / 1.2); if (L < 0.3) continue;
      const nx = (z1 - z0) / L, nz = -(x1 - x0) / L;
      let from = -1;
      for (let k = 0; k <= n; k++){
        let gap = false;
        if (k < n){ const f = (k + 0.5) / n, mx = x0 + (x1 - x0) * f, mz = z0 + (z1 - z0) * f; gap = !ground.has(mx + nx * 0.05, mz + nz * 0.05) && ground.has(mx + nx * 1.8, mz + nz * 1.8) && mainD(mx, mz) < 2; }
        if (gap && from < 0) from = k;
        if (!gap && from >= 0){ const a = Math.max(0, from / n - 0.4 / L), b = Math.min(1, k / n + 0.4 / L), u = [x0 + (x1 - x0) * a, z0 + (z1 - z0) * a], v = [x0 + (x1 - x0) * b, z0 + (z1 - z0) * b];
          const r = [u, v, [v[0] + nx * 1.85, v[1] + nz * 1.85], [u[0] + nx * 1.85, u[1] + nz * 1.85]]; ground.add(r, true); slivers.add(r); from = -1; }
      }
    }
    for (const p of areas) walkUp.add(p);
    const inBox = p => { for (const [u, v] of [[[bx0, bz0], [bx1, bz0]], [[bx1, bz0], [bx1, bz1]], [[bx1, bz1], [bx0, bz1]], [[bx0, bz1], [bx0, bz0]]]){ p = split(p, u, v)[0]; if (!big(p)) return null; } return p; };
    for (const [set, out] of [[ground, P.road], [over, P.dRoad]]) for (const { p, main } of set.all){ const q = inBox(p); if (q) fan(...(main && out === P.road ? P.main : out), q, C.road); }
    for (const [w, cut, out] of [[walk, ground, P.side], [walkUp, over, P.dSide]]) for (const o of w.all){
      let q = inBox(o.p); if (!q) continue;
      q = [q];
      for (const c of cut.hit(o.b)){ const nx = []; for (const f of q) nx.push(...subtract(f, c.p)); q = nx; if (!q.length) break; }
      for (const f of q) fan(...out, f, C.side);
    }
    // 연석 — 차도 면의 변에서 다른 차도 안에 든 데를 빼고 남은 곳
    for (const [set, face, curb] of [[ground, P.face, P.curb], [over, P.dFace, P.dCurb]]) for (const o of set.all) for (let i = 0; i < o.p.length; i++){
      const [x0, z0] = o.p[i], [x1, z1] = o.p[(i + 1) % o.p.length], L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.05) continue;
      const nx = (z1 - z0) / L, nz = -(x1 - x0) / L, ox = x0 + nx * 0.03, oz = z0 + nz * 0.03;      // 바깥쪽
      if (Math.max(x0, x1) < bx0 || Math.min(x0, x1) > bx1 || Math.max(z0, z1) < bz0 || Math.min(z0, z1) > bz1) continue;
      let free = [[0, 1]];
      const eb = [Math.min(x0, x1) - 0.1, Math.min(z0, z1) - 0.1, Math.max(x0, x1) + 0.1, Math.max(z0, z1) + 0.1];
      for (const s2 of [ground, over]) for (const c of s2.hit(eb)){
        if (c === o) continue;
        let t0 = 0, t1 = 1;
        for (let k = 0; k < c.p.length && t0 < t1; k++){
          const a = c.p[k], b = c.p[(k + 1) % c.p.length], ex = b[0] - a[0], ez = b[1] - a[1];
          const f0 = ex * (oz - a[1]) - ez * (ox - a[0]), df = ex * (z1 - z0) - ez * (x1 - x0);
          if (Math.abs(df) < 1e-9){ if (f0 < 0) t1 = -1; } else if (df > 0) t0 = Math.max(t0, -f0 / df); else t1 = Math.min(t1, -f0 / df);
        }
        if (t0 >= t1) continue;
        const nf = []; for (const [a, b] of free){ if (t1 <= a || t0 >= b){ nf.push([a, b]); continue; } if (t0 > a) nf.push([a, t0]); if (t1 < b) nf.push([t1, b]); }
        free = nf; if (!free.length) break;
      }
      for (const [a, b] of free){
        const n = Math.ceil((b - a) * L / 1.5);
        if ((b - a) * L < 0.03) continue;
        for (let k = 0; k < n; k++){
          const f = a + (b - a) * k / n, g = a + (b - a) * (k + 1) / n;
          const px = x0 + (x1 - x0) * f, pz = z0 + (z1 - z0) * f, qx = x0 + (x1 - x0) * g, qz = z0 + (z1 - z0) * g, mx = (px + qx) / 2, mz = (pz + qz) / 2;
          if (mx < bx0 || mx > bx1 || mz < bz0 || mz > bz1) continue;
          const tp = sideLift(px, pz), tq = sideLift(qx, qz), bp = roadLift(px, pz), bq = roadLift(qx, qz);
          if (tp - bp < 0.02 && tq - bq < 0.02) continue;
          // 차도에서 볼 때 앞면이 되게 감는다
          pushTri(...face, [px, bp, pz], [qx, tq, qz], [qx, bq, qz], C.curbSide);
          pushTri(...face, [px, bp, pz], [px, tp, pz], [qx, tq, qz], C.curbSide);
          const e = 0.28;
          pushTri(...curb, [px, tp, pz], [px + nx * e, tp, pz + nz * e], [qx + nx * e, tq, qz + nz * e], C.curb);
          pushTri(...curb, [px, tp, pz], [qx + nx * e, tq, qz + nz * e], [qx, tq, qz], C.curb);
        }
      }
    }
    // 다리 옆면 · 난간 · 기둥 (6m 토막마다 다리 바닥 높이에)
    for (const [o, bar] of rails) for (let i = 0; i + 1 < o.length; i++){
      const [x0, z0] = o[i], [x1, z1] = o[i + 1], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 6));
      if (L < 0.1) continue;
      for (let k = 0; k < n; k++){
        const px = x0 + (x1 - x0) * k / n, pz = z0 + (z1 - z0) * k / n, qx = x0 + (x1 - x0) * (k + 1) / n, qz = z0 + (z1 - z0) * (k + 1) / n;
        const hp = hDeck(px, pz), hq = hDeck(qx, qz);
        const quad = (lo, hi, c) => { pushTri(...P.rail, [px, hp + lo, pz], [qx, hq + lo, qz], [qx, hq + hi, qz], c); pushTri(...P.rail, [px, hp + lo, pz], [qx, hq + hi, qz], [px, hp + hi, pz], c); };
        quad(-1.2, 0.05, C.fascia);
        if (bar){
          quad(0.05, 1.0, C.rail);
          const m = props.length; addProp((px + qx) / 2, (pz + qz) / 2, L / n / 2, 0.12, -Math.atan2(z1 - z0, x1 - x0));
          props[m].lo = Math.min(hp, hq);          // 다리 밑을 지나는 슬라임은 막지 않는다
        }
      }
    }
    for (const d of decks) for (const [x, z, ux, uz] of along(d.line, 24, 12)){
      const lf = d.out ? deckAt(x, z) : 0; if (!(lf > 2.2) || x < bx0 || x > bx1 || z < bz0 || z > bz1) continue;
      if (ground.has(x, z)) continue;               // 밑으로 지나는 길 위에는 세우지 않는다
      const h = hAt(x, z), a = Math.max(0.6, d.out * 0.6), b = 0.6, c = [[a, b], [a, -b], [-a, -b], [-a, b]].map(([u, v]) => [x - uz * u + ux * v, z + ux * u + uz * v]);
      for (let k = 0; k < 4; k++){ const p = c[k], q = c[(k + 1) % 4]; wall(...P.rail, p[0], p[1], q[0], q[1], h - 1, h + lf - 0.3, C.fascia); }
      const m = props.length; addProp(x, z, a, b, -Math.atan2(ux, -uz)); props[m].hi = h + lf - 1.5;
    }
  }
  /** 신호등 — 60m 안의 꼭짓점은 한 교차로로 묶어 같은 때 바뀌게 한다. 가장 넓은 길의 방향이 첫째 축, 그것과 엇갈리는 길이 둘째 축 */
  function placeSignals(){
    const pt = [], id = new Map();
    for (const s of sigs){ const k = s.nx.toFixed(1) + ',' + s.nz.toFixed(1); if (!id.has(k)){ id.set(k, pt.length); pt.push({ x: s.nx, z: s.nz, up: pt.length }); } s.n = id.get(k); }
    const root = i => { while (pt[i].up !== i) i = pt[i].up; return i; };
    for (let i = 0; i < pt.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(pt[i].x - pt[j].x, pt[i].z - pt[j].z) < 60) pt[root(i)].up = root(j);
    const main = new Map();
    for (const s of sigs){ const r = root(s.n), m = main.get(r); if (!m || s.wd > m.wd) main.set(r, s); }
    for (const s of sigs){
      const r = root(s.n), m = main.get(r), c = pt[r];
      s.axis = Math.abs(s.tx * m.tz - s.tz * m.tx) > 0.7 ? 1 : 0;
      s.off = hash(tx * 512 + Math.round((c.x - ax) / (bx - ax) * 500), ty * 512 + Math.round((c.z - az) / (bz - az) * 500)) % 100;      // 장소와 상관없이 지도 위 자리로
    }
    const g = buildSignals(sigs, hAt, (x, z) => !ground.has(x, z) && !blk.contains(x, z));
    for (const [x, z] of g.posts) addProp(x, z, 0.14);
    group.add(g.group);
    return g.tick;
  }
  /** 그 자리에서 설 수 있는 높이 — 땅(인도 0 · 차도 −)과, 있으면 다리 바닥 */
  function standAt(x, z){
    const g = ground.has(x, z) ? roadLift(x, z) : sideLift(x, z), d = deckAt(x, z);
    return d === null ? [g] : [g, d + (over.has(x, z) ? -CURB_H : 0)];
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
          if (nearNode(x, z) || ground.has(x, z) || !free(x, z, 1.2)) continue;
          const rd = near(x, z, 'road'); if (rd && rd.d < 0.5) continue;
          const h = hash(x, z); tree(x, z, 6 + (h % 3), 1.5 + (h % 5) * 0.12, false, h); n++;
        }
      }
    }
    // 가로등 — 인도 있는 큰길은 양쪽 34m 마다 엇갈려 높고 밝게, 골목은 한쪽씩 번갈아 24m 마다 작고 조금 어둡게
    let nl = 0;
    const lampAt = new Set(), lk = (x, z) => Math.round(x / 8) + '_' + Math.round(z / 8);
    const lampNear = (x, z, R) => { const i = Math.round(x / 8), j = Math.round(z / 8), n = Math.ceil(R / 8); for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if (lampAt.has((i + a) + '_' + (j + b))) return true; return false; };
    for (const r of roads.slice().sort((a, b) => b.sw - a.sw)){      // 큰길부터 — 골목이 먼저면 강남처럼 빽빽한 곳에서 개수를 다 써 버린다
      const big = r.sw > 0;
      if (!big && r.wd < 3) continue;
      const sides = big ? [1, -1] : [1];
      for (const side of sides){
        const o = offsetLine(r.line, side * (r.wd / 2 + (big ? 0.55 : 0.35)));
        // 길 토막이 짧아(교차로 사이 · 타일 경계) 간격보다 짧은 것이 많다 — 짧은 토막도 가운데쯤 하나, 이웃 등과는 떨어지게(lampNear)
        let Ln = 0; for (let k = 0; k + 1 < o.length; k++) Ln += Math.hypot(o[k + 1][0] - o[k][0], o[k + 1][1] - o[k][1]);
        const every = big ? 34 : 24, st = Ln >= every ? (big && side < 0 ? every * 0.75 : every * 0.25) : Ln * (side < 0 ? 0.62 : 0.38);
        along(o, every, st).forEach(([x0, z0, ux, uz], i) => {
          if (nl > 2200) return;
          let sd = side;
          let x = x0, z = z0;
          if (!big && i % 2){ x = x0 + uz * (r.wd + 0.7); z = z0 - ux * (r.wd + 0.7); sd = -1; }     // 골목은 건너편으로 번갈아
          if (onCarriage(x, z, -2) || (!r.bridge && ground.has(x, z)) || !free(x, z, 0.5) || lampNear(x, z, big ? 14 : 11)) return;
          lampAt.add(lk(x, z));
          const vx = uz * sd, vz = -ux * sd, ry = Math.atan2(vx, vz);       // 차도 쪽
          const up = r.bridge ? deckAt(x, z, 40) || 0 : 0;
          const reach = big ? 2.2 : 0.75, px = x + vx * reach, pz = z + vz * reach;
          if (big){ T.lb.push(mat4(x, up, z, ry, 1, 1, 1)); T.bb.push(mat4(x, up, z, ry, 1, 1, 1)); T.pb.push(mat4(px, up + 0.06, pz, 0, 9.5, 1, 9.5)); T.hb.push(mat4(px, up + 8.7, pz, 0, 1.1, 0.55, 1.1)); }
          else { T.ls.push(mat4(x, up, z, ry, 1, 1, 1)); T.bs.push(mat4(x, up, z, ry, 1, 1, 1)); T.ps.push(mat4(px, up + 0.06, pz, 0, 4.6, 1, 4.6)); T.hs.push(mat4(px, up + 4.3, pz, 0, 0.55, 0.3, 0.55)); }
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

  // 그리는 차례: 땅(0) → 공원 → 물 → 물가 → 보행로 · 자전거길 → 차도 → 차선 → 횡단보도 → 연석 옆면 → 인도 → 연석 → 다리(깊이를 쓴다) → (그림자) → 건물(10)
  // 인도는 차도보다 높으므로 뒤에 그린다 — 앞에 그렸더니 낮은 차도가 인도 가장자리를 덮어 연석만 선 것처럼 보였다
  const LAY = [['park', 1, MAT.park, 4], ['water', 2, MAT.water, 9], ['bank', 3, MAT.plain], ['path', 6, MAT.pave, 2.2], ['cycle', 6, MAT.road, 6],
    ['road', 7, MAT.road, 6, hAt, roadLift, nearMain], ['main', 7.1, MAT.road, 6, hAt, () => -CURB_H], ['mark', 8, MAT.plain, 0, hAt, roadLift], ['cross', 8.5, MAT.plain, 0, hAt, roadLift],
    ['face', 8.55, MAT.face], ['side', 8.6, MAT.pave, 2.2, hAt, sideLift, nearRamp], ['curb', 8.65, MAT.plain],
    ['dRoad', 9.1, MAT.dRoad, 6, hDeck, () => -CURB_H], ['dPath', 9.1, MAT.dPave, 2.2, hDeck], ['dSide', 9.2, MAT.dPave, 2.2, hDeck], ['dMark', 9.3, MAT.dMark, 0, hDeck, () => -CURB_H],
    ['dFace', 9.3, MAT.dMark, 0, hDeck], ['dCurb', 9.4, MAT.dMark, 0, hDeck]];
  for (const [k, o, mt, uv, h, lf, fine] of LAY){
    if (!P[k][0].length) continue;
    const [pos, col] = drape(P[k][0], P[k][1], h || hAt, lf, fine);
    const m = mesh(pos, col, mt, o, uv); if (m) group.add(m);
  }
  { const m = mesh(P.rail[0], P.rail[1], bldMat, 10); if (m) group.add(m); }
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
    roads: roads.map(r => ({ ...lb(r.line), wd: r.wd + r.sw * 2, cw: r.wd, oneway: r.oneway, bridge: r.bridge })),
    paths: paths.map(p => lb(p.line)),
    greens: greens.map(q => lb(q.outer)),
    waters: waters.map(lb),
    blds: blds.map(b => ({ line: b.p, b: b.b })),
  };
  const box = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
  const lift = (x, z) => x < box[0] || x > box[2] || z < box[1] || z > box[3] ? null : standAt(x, z);
  return { group, blds: blds.concat(props), shops, spots, plan, lift, signals, nb: blds.length };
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
  function inside(x, z, y){
    const a = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!a) return false;
    for (const { p, b, lo, hi } of a){
      if (y !== undefined && ((lo !== undefined && y < lo - 1) || (hi !== undefined && y > hi))) continue;      // 다리 난간은 밑에서, 기둥은 위에서 막지 않는다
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
  function blocked(x, z, r, y){
    if (inside(x, z, y)) return true;
    for (const rr of r > 1.5 ? [r, r / 2] : [r])
      for (let k = 0; k < 8; k++){ const a = k * Math.PI / 4; if (inside(x + Math.cos(a) * rr, z + Math.sin(a) * rr, y)) return true; }
    return false;
  }
  return { add, drop, blocked, heightAt, contains: inside };
}
