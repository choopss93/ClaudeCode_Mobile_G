/*
 * 메타버셜 월드 — 실제 지도(OpenStreetMap)를 3D 도시로 짓는다.
 *
 * 자료는 레이즈 산책 지도와 같은 OpenFreeMap 벡터 타일(z14, 한 장 약 2km)이고, 서버(raise.js 의 walkMap)가
 * 받아 두었다가 바이트 그대로 넘긴다 — `POST /api/raise/map {z:14, x, y}`. 폰은 자리가 아니라 타일 번호만 보낸다.
 * 푸는 것은 레이즈의 `readTile` · `rings` 를 그대로 쓴다.
 *
 * 한 타일 → 층마다 메시 하나: 땅 위 평면(공원 · 물 · 길)과 건물(실제 높이 render_height 로 세운 상자).
 * 타일 둘레의 겹침(버퍼)은 잘라 낸다 — 이웃 타일과 같은 면이 겹치면 깜빡이고, 건물이 두 번 선다.
 * 평면 층은 깊이를 쓰지 않고 그리는 차례(renderOrder)로만 쌓는다 — 땅 · 공원 · 물 · 길을 몇 cm 씩 띄워도
 * 멀리서는 깜빡이기 때문이다. 위에서 내려다보는 카메라라 건물이 그 위에 그려져도 어긋나지 않는다.
 */
import * as THREE from 'three';
import { readTile, rings } from '../../../raise/js/map.js?v=5';

export const Z = 14, N = 1 << Z;
const LAYERS = new Set(['building', 'transportation', 'park', 'landcover', 'landuse', 'water', 'waterway', 'housenumber']);
const SKIP = new Set(['rail', 'transit', 'ferry', 'aerialway', 'raceway', 'pier', 'bridge']);
const GREEN_LC = new Set(['grass', 'wood', 'forest', 'park', 'meadow', 'scrub', 'wetland', 'farmland']);
const GREEN_LU = new Set(['pitch', 'playground', 'cemetery', 'stadium', 'garden', 'park']);
const ROAD_W = { motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 8, minor: 6, service: 4, track: 3, path: 2.2 };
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
function mesh(pos, col, mat, order){
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = order;
  m.matrixAutoUpdate = false;
  return m;
}

// 땅 위 평면은 빛을 받지 않는다 — 모두 수평이라 음영이 없고, 색이 그대로 나와야 밀키하다
const flatMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthWrite: false });
const bldMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
const C = {
  park: new THREE.Color('#BFE6C4'), wood: new THREE.Color('#A9DBB2'), water: new THREE.Color('#BCD8FA'),
  road: new THREE.Color('#FFFFFF'), major: new THREE.Color('#FFF4D6'), path: new THREE.Color('#EFE6DA')
};
const hash = (x, z) => { let h = Math.imul(Math.round(x * 7) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(z * 7), 0xc2b2ae35); h ^= h >>> 13; return (h >>> 0); };

/**
 * 타일 하나 → { group, blds } — blds 는 부딪힘에 쓰는 건물 바닥 [{ p: [[x,z]…], b: [x0,z0,x1,z1] }]
 * toXY(lat, lng) → [x(동쪽 m), z(남쪽 m)]
 */
export function buildTile(buf, tx, ty, toXY){
  const L = readTile(buf, LAYERS);
  const group = new THREE.Group();
  const blds = [];
  const segs = [];       // 길 토막 [x0, z0, x1, z1, 반폭] — 지번 집을 길 위에 세우지 않으려고
  const hn = [];         // 지번(주소) 점 — 건물이 그려지지 않은 자리를 채운다
  const keepOut = [];    // 집을 채우지 않을 땅 (공원 · 물 · 학교 · 운동장 …)
  const P = { park: [[], []], water: [[], []], road: [[], []], path: [[], []], major: [[], []], bld: [[], []] };
  function addBld(q, top, bot){
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9, cx = 0, cz = 0;
    for (const [x, z] of q.outer){ if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; cx += x; cz += z; }
    cx /= q.outer.length; cz /= q.outer.length;
    const base = new THREE.Color(BLD[hash(cx, cz) % BLD.length]);
    const wall = base.clone().multiplyScalar(0.94), roof = base.clone().lerp(new THREE.Color('#FFFFFF'), 0.35);
    for (const ring of [q.outer, ...q.holes]){
      for (let i = 0; i < ring.length; i++){
        const [xa, za] = ring[i], [xb, zb] = ring[(i + 1) % ring.length];
        pushTri(P.bld[0], P.bld[1], [xa, bot, za], [xb, bot, zb], [xb, top, zb], wall);
        pushTri(P.bld[0], P.bld[1], [xa, bot, za], [xb, top, zb], [xa, top, za], wall);
      }
    }
    flat(P.bld[0], P.bld[1], q, top, roof);
    if (bot < 2) blds.push({ p: q.outer, b: [x0, z0, x1, z1], top });   // 떠 있는 건물(다리 밑 등)은 지나갈 수 있다
  }
  /**
   * 지번 집 — OpenStreetMap 에 건물 모양이 아직 안 그려진 동네가 많다 (도곡2동 주민센터 둘레의 낮은 집들).
   * 주소 점은 있으니, 건물이 없는 주소 점마다 작은 집(가로 8~11m · 2~5층)을 세운다. 가장 가까운 길과 나란히 돌리고,
   * 길에서 조금 물러 세우고, 이미 있는 건물 · 앞서 세운 집과 겹치면 세우지 않는다. 모양은 자리로 정해져 누구에게나 같다.
   */
  function fillAddresses(){
    if (!segs.length) return;
    const G = 24, sg = new Map(), sk = (i, j) => i + '_' + j;
    for (const sgm of segs){
      const i0 = Math.floor(Math.min(sgm[0], sgm[2]) / G), i1 = Math.floor(Math.max(sgm[0], sgm[2]) / G);
      const j0 = Math.floor(Math.min(sgm[1], sgm[3]) / G), j1 = Math.floor(Math.max(sgm[1], sgm[3]) / G);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++){ const k = sk(i, j); (sg.get(k) || sg.set(k, []).get(k)).push(sgm); }
    }
    const near = (x, z) => {        // → { d(길 가장자리까지), ux, uz(길 방향), px, pz(길에서 이 점 쪽) }
      let best = null;
      const ci = Math.floor(x / G), cj = Math.floor(z / G);
      for (let i = ci - 2; i <= ci + 2; i++) for (let j = cj - 2; j <= cj + 2; j++) for (const [ax, az, bx, bz, h] of sg.get(sk(i, j)) || []){
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const qx = ax + dx * t, qz = az + dz * t, dd = Math.hypot(x - qx, z - qz), d = dd - h;
        if (!best || d < best.d){ const L = Math.sqrt(L2); best = { d, ux: dx / L, uz: dz / L, px: dd ? (x - qx) / dd : 0, pz: dd ? (z - qz) / dd : 0 }; }
      }
      return best;
    };
    const local = createBlocker();
    local.add(blds.map(b => ({ ...b })), 'osm');
    // 빈 블록 채우기 — 주소 점만으로는 성기다. 길가 15m 칸마다 한 채씩 (공원 · 물 · 학교 등과 높은 아파트 둘레는 빼고)
    const out = createBlocker();
    out.add(keepOut.map(p => { let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const [x, z] of p){ if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; } return { p, b: [x0, z0, x1, z1] }; }), 'out');
    const T = 30, tall = new Set();
    for (const b of blds) if (b.top >= 18)
      for (let i = Math.floor(b.b[0] / T) - 1; i <= Math.floor(b.b[2] / T) + 1; i++) for (let j = Math.floor(b.b[1] / T) - 1; j <= Math.floor(b.b[3] / T) + 1; j++) tall.add(i + '_' + j);
    const fill = [];
    const S = 15, [gx0, gz0, gx1, gz1] = [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)];
    for (let gx = Math.ceil(gx0 / S) * S; gx < gx1; gx += S) for (let gz = Math.ceil(gz0 / S) * S; gz < gz1; gz += S){
      const h = hash(gx, gz), x = gx + ((h & 15) - 7.5) * 0.4, z = gz + (((h >>> 4) & 15) - 7.5) * 0.4;
      if (tall.has(Math.floor(x / T) + '_' + Math.floor(z / T))) continue;
      const n = near(x, z);
      if (!n || n.d > 30 || out.blocked(x, z, 4)) continue;
      fill.push([x, z]);
    }
    for (let [x, z] of hn.concat(fill)){
      const hh = hash(x, z);
      const wd = 8 + (hh % 4), dp = 8 + ((hh >>> 3) % 3), top = 6 + 3 * ((hh >>> 6) % 4);
      const n = near(x, z);
      let ux = 1, uz = 0;
      if (n && n.d < 40){
        ux = n.ux; uz = n.uz;
        const need = dp / 2 + 1.5;                // 길 가장자리에서 1.5m 물러선다
        if (n.d < need){ x += n.px * (need - n.d); z += n.pz * (need - n.d); }
        const again = near(x, z);
        if (again && again.d < dp / 2 + 0.5) continue;      // 길 사이에 끼었다
      }
      const vx = -uz, vz = ux, a = wd / 2, b = dp / 2;
      const outer = [[x - ux * a - vx * b, z - uz * a - vz * b], [x + ux * a - vx * b, z + uz * a - vz * b], [x + ux * a + vx * b, z + uz * a + vz * b], [x - ux * a + vx * b, z - uz * a + vz * b]];
      if (local.blocked(x, z, Math.min(a, b)) || outer.some(([px, pz]) => local.blocked(px, pz, 0.3))) continue;
      const before = blds.length;
      addBld({ outer, holes: [] }, top, 0);
      local.add([{ ...blds[before] }], 'hn');
    }
  }
  // 타일 좌표 → 미터 (타일 안에서는 선형으로 어림한다 — 2km 한 장에서 어긋남은 몇 cm)
  const [ax, az] = toXY(latOf(ty), lngOf(tx)), [bx, bz] = toXY(latOf(ty + 1), lngOf(tx + 1));
  for (const name in L){
    const { extent: E, feats } = L[name];
    const sx = (bx - ax) / E, sz = (bz - az) / E;
    const w = ([x, y]) => [ax + x * sx, az + y * sz];
    for (const ft of feats){
      const g = ft.tags, cls = g.class;
      if (name === 'transportation'){
        if (ft.type !== 2 || SKIP.has(cls) || g.brunnel === 'tunnel') continue;
        const wd = ROAD_W[cls] || 5;
        const to = wd >= 10 ? P.major : wd <= 3 ? P.path : P.road;
        for (const r of rings(ft.geom)) for (const piece of clipLine(pairs(r), E)){
          const line = piece.map(w);
          ribbon(to[0], to[1], line, wd, 0, wd >= 10 ? C.major : wd <= 3 ? C.path : C.road);
          for (let i = 0; i + 1 < line.length; i++) segs.push([line[i][0], line[i][1], line[i + 1][0], line[i + 1][1], wd / 2]);
        }
        continue;
      }
      if (name === 'waterway'){
        if (ft.type !== 2) continue;
        for (const r of rings(ft.geom)) for (const piece of clipLine(pairs(r), E)) ribbon(P.water[0], P.water[1], piece.map(w), /river|canal/.test(cls) ? 14 : 3, 0, C.water);
        continue;
      }
      if (name === 'housenumber'){
        if (ft.type !== 1) continue;
        for (const r of rings(ft.geom)) if (r[0] >= 0 && r[0] < E && r[1] >= 0 && r[1] < E) hn.push(w([r[0], r[1]]));
        continue;
      }
      if (ft.type !== 3) continue;
      const polys = polygons(ft.geom, E).map(q => ({ outer: q.outer.map(w), holes: q.holes.map(h => h.map(w)) }));
      if (name === 'building'){
        if (g.hide_3d) continue;
        const top = Math.max(3, +g.render_height || 8), bot = Math.max(0, +g.render_min_height || 0);
        for (const q of polys) addBld(q, top, bot);
        continue;
      }
      if (!(name === 'landuse' && /residential|commercial|retail/.test(cls))) for (const q of polys) keepOut.push(q.outer);
      let to = null, color = null;
      if (name === 'water'){ to = P.water; color = C.water; }
      else if (name === 'park' || (name === 'landcover' && GREEN_LC.has(cls)) || (name === 'landuse' && GREEN_LU.has(cls))){
        to = P.park; color = /wood|forest/.test(cls) ? C.wood : C.park;
      }
      if (!to) continue;
      for (const q of polys) flat(to[0], to[1], q, 0, color);
    }
  }
  fillAddresses();
  // 그리는 차례: 땅(0) → 공원(1) → 물(2) → 보행로(3) → 길(4) → 큰길(5) → 건물(10)
  for (const [k, o] of [['park', 1], ['water', 2], ['path', 3], ['road', 4], ['major', 5]]){
    const m = mesh(P[k][0], P[k][1], flatMat, o); if (m){ m.position.y = 0.02 * o; m.updateMatrix(); group.add(m); }
  }
  const b = mesh(P.bld[0], P.bld[1], bldMat, 10); if (b) group.add(b);
  return { group, blds, nb: blds.length };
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
  /** (x, z) 를 덮은 건물의 높이 (없으면 0) */
  function heightAt(x, z){
    const a = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!a) return 0;
    let h = 0;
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
  return { add, drop, blocked, heightAt };
}
