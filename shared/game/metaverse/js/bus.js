/*
 * 강남역 실시간 버스 (사용자 요청 — '실시간 강남역으로 다니는 버스들', '시간에 맞춰서 다녀줘').
 * 서버(뿌리의 bus.js)가 서울시 버스위치정보를 받아 나눠 준다. 자료는 30초~2분에 한 번이라 그 사이는 **노선 경로를 따라**
 * 마지막으로 잰 빠르기로 이어 간다. 자료에 없는 버스를 지어내지 않는다 — 못 받으면 버스가 없다.
 * 경로 줄은 OSM 길과 몇 m 어긋나므로 같은 방향의 가장 가까운 차도 위로 옮겨 그린다 (snap).
 */
import * as THREE from 'three';
import { serverNow } from '../../../js/clock.js';

const SHOW = 8, NEAR = 330;                   // 내 둘레 NEAR(m) 를 지나는 노선 SHOW 개까지
export const TYPE = { 1: ['공항', '#9BC4EE'], 2: ['마을', '#8CCB86'], 3: ['간선', '#6F9BEA'], 4: ['지선', '#79C489'], 5: ['순환', '#F2C75C'], 6: ['광역', '#EE7F7F'] };
const W = 2.5, H = 3.05;

/* ─── 모양 ─── 앞 = +Z. 상자를 색과 함께 한 덩어리로 */
function solid(list){
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [g0, x, y, z, hex] of list){
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal; c.set(hex);
    for (let i = 0; i < p.count; i++){ pos.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const glassMat = new THREE.MeshBasicMaterial({ color: '#5E6A8C' });
const lampMat = new THREE.MeshBasicMaterial({ color: '#FFF6DC' }), tailMat = new THREE.MeshBasicMaterial({ color: '#E8686C' });
const shapes = new Map();
function shape(type){
  if (shapes.has(type)) return shapes.get(type);
  const L = type === 2 ? 7.5 : 11, col = (TYPE[type] || TYPE[3])[1], wheel = new THREE.CylinderGeometry(0.5, 0.5, 0.34, 14).rotateZ(Math.PI / 2), list = [
    [box(W, H - 0.55, L), 0, 0.42 + (H - 0.55) / 2, 0, col], [box(W - 0.12, 0.14, L - 0.2), 0, H - 0.06, 0, '#F7F6FB'], [box(W + 0.03, 0.16, L + 0.03), 0, 0.62, 0, '#F7F6FB'],
    [box(1.5, 0.26, 2.4), 0, H + 0.12, -L * 0.18, '#ECEBF4']];
  for (const z of [L * 0.3, -L * 0.28]) for (const x of [-1, 1]) list.push([wheel, x * (W / 2 - 0.12), 0.5, z, '#4A4D61']);
  const glass = solid([[box(W + 0.04, 0.92, L - 1.1), 0, 1.95, -0.1, '#FFF'], [box(W - 0.3, 1.25, 0.06), 0, 1.78, L / 2 + 0.01, '#FFF'], [box(W - 0.5, 0.8, 0.06), 0, 1.98, -L / 2 - 0.01, '#FFF']]);
  const lamp = solid([[box(0.42, 0.2, 0.06), -0.85, 0.86, L / 2 + 0.02, '#FFF'], [box(0.42, 0.2, 0.06), 0.85, 0.86, L / 2 + 0.02, '#FFF']]);
  const tail = solid([[box(0.3, 0.34, 0.06), -0.95, 0.95, -L / 2 - 0.02, '#FFF'], [box(0.3, 0.34, 0.06), 0.95, 0.95, -L / 2 - 0.02, '#FFF']]);
  const s = { L, body: solid(list), glass, lamp, tail }; shapes.set(type, s); return s;
}
/** 노선 번호 — 앞 · 뒤 · 옆의 판과 머리 위 이름표 */
const plates = new Map();
function plate(no, type){
  const k = no + '_' + type; if (plates.has(k)) return plates.get(k);
  const mk = pill => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 96; const g = cv.getContext('2d'), col = (TYPE[type] || TYPE[3])[1];
    if (pill){ g.beginPath(); g.moveTo(48, 6); g.lineTo(208, 6); g.arc(208, 48, 42, -Math.PI / 2, Math.PI / 2); g.lineTo(48, 90); g.arc(48, 48, 42, Math.PI / 2, Math.PI * 1.5); g.closePath(); g.fillStyle = col; g.fill(); g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke(); }
    else { g.fillStyle = '#2F3347'; g.fillRect(0, 0, 256, 96); }
    let fs = 64; g.textAlign = 'center'; g.textBaseline = 'middle';
    do { g.font = `700 ${fs}px 'IBM Plex Sans KR',sans-serif`; fs -= 4; } while (g.measureText(no).width > (pill ? 190 : 232) && fs > 22);
    g.fillStyle = pill ? '#fff' : '#FFE9A8'; g.fillText(no, 128, 51);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  };
  const p = { sign: new THREE.MeshBasicMaterial({ map: mk(false) }), tag: new THREE.SpriteMaterial({ map: mk(true), depthTest: true, fog: false }) };
  plates.set(k, p); return p;
}
const signGeo = new THREE.PlaneGeometry(1.5, 0.5);
function makeBus(no, type){
  const s = shape(type), p = plate(no, type), g = new THREE.Group(), add = (geo, mat, x = 0, y = 0, z = 0, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.renderOrder = 10; g.add(m); return m; };
  add(s.body, bodyMat); add(s.glass, glassMat); add(s.lamp, lampMat); add(s.tail, tailMat);
  add(signGeo, p.sign, 0, 2.7, s.L / 2 + 0.05); add(signGeo, p.sign, 0, 2.7, -s.L / 2 - 0.05, Math.PI);
  add(signGeo, p.sign, -W / 2 - 0.04, 1.1, s.L * 0.12, -Math.PI / 2); add(signGeo, p.sign, W / 2 + 0.04, 1.1, s.L * 0.12, Math.PI / 2);
  const tag = new THREE.Sprite(p.tag); tag.scale.set(2.9, 1.09, 1); tag.position.y = H + 1.5; tag.renderOrder = 12; g.add(tag);
  return { g, tag, L: s.L };
}
export function nightBus(n){
  glassMat.color.set('#5E6A8C').lerp(new THREE.Color('#F6DFA6'), n * 0.85);
  lampMat.color.set('#F2F0E4').lerp(new THREE.Color('#FFFBE6'), n); tailMat.color.set('#C9666B').lerp(new THREE.Color('#FF5A5F'), n);
}

/** scene, toXY(lat,lng)→[x,z], ground(x,z,다리)→높이 | null(지도 없음), roads()→[{ line, b, cw, oneway, bridge }…][], me */
export function createBuses({ scene, toXY, ground, roads, me }){
  let raw = [], more = true, routes = [], live = new Map(), tag = 0, catAt = 0, posAt = 0, pickAt = 0, asking = false, picked = [], why = '', wait = 0;
  const post = async (p, b) => { const r = await fetch('/api/bus/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.why || j.error || 'bus ' + r.status); return j; };

  /** 노선 자료 → 지금 장소의 미터 좌표. 정류장마다 경로 위 자리(s)를 순번 차례로 찾아 둔다 (갈 때 · 올 때가 같은 길이라 헷갈리지 않게) */
  function prep(r){
    const runs = r.path.map(p => { const pts = p.map(([ln, la]) => toXY(la, ln)), s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { pts, s, L: s[s.length - 1] }; });
    const st = new Map(); let ri = 0, from = 0;
    for (const [seq, ln, la] of r.st.slice().sort((a, b) => a[0] - b[0])){
      const [x, z] = toXY(la, ln); let hit = null;
      for (let k = ri; k < runs.length && !hit; k++){ const c = near(runs[k], x, z, 45, k === ri ? from : 0)[0]; if (c) hit = { run: k, s: c.s }; }
      if (hit){ ri = hit.run; from = hit.s; st.set(seq, hit); }
    }
    return { ...r, runs, st };
  }
  /** 경로에서 (x, z) 에 가까운 자리들 — 지나갈 때마다 하나씩, 앞에서부터 */
  function near(run, x, z, R, from = 0){
    const out = []; let cur = null;
    for (let i = 0; i + 1 < run.pts.length; i++){
      if (run.s[i + 1] < from) continue;
      const [x0, z0] = run.pts[i], [x1, z1] = run.pts[i + 1], dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1e-9, t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L2));
      const d = Math.hypot(x - x0 - dx * t, z - z0 - dz * t), s = run.s[i] + Math.sqrt(L2) * t;
      if (d < R && s >= from){ if (!cur || s - cur.s > 160){ cur = { d, s }; out.push(cur); } else if (d < cur.d){ cur.d = d; cur.s = s; } } else if (d > R * 2) cur = null;
    }
    return out;
  }
  function at(run, s){
    s = Math.max(0, Math.min(run.L, s)); let a = 0, b = run.s.length - 1;
    while (b - a > 1){ const m = (a + b) >> 1; if (run.s[m] <= s) a = m; else b = m; }
    const [x0, z0] = run.pts[a], [x1, z1] = run.pts[b], L = run.s[b] - run.s[a] || 1, f = (s - run.s[a]) / L;
    return [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, (x1 - x0) / L, (z1 - z0) / L];
  }
  /** 받은 자리 → 경로 위 자리. 여럿이면 지금 구간(정류장 순번)에, 그것도 모르면 앞서 있던 자리에 가까운 것 */
  function locate(r, ord, x, z, was){
    const c = []; r.runs.forEach((run, k) => { for (const h of near(run, x, z, 60)) c.push({ run: k, s: h.s, d: h.d }); });
    if (!c.length) return null;
    const p = r.st.get(ord) || r.st.get(ord + 1) || r.st.get(ord - 1);
    const cost = h => h.d * 2 + (p ? (h.run === p.run ? Math.abs(h.s - p.s) : 5000) : 0) + (was ? (h.run === was.run && h.s >= was.s - 60 ? 0 : 400) : 0);
    return c.sort((a, b) => cost(a) - cost(b))[0];
  }
  /** 같은 방향의 가장 가까운 차도 — 경로 점에서 옮길 만큼 [dx, dz, 다리인가]. 왕복 길은 오른쪽 차로 */
  function snap(x, z, ux, uz){
    let best = null;
    for (const list of roads()) for (const r of list){
      if (r.cw < 6 || x < r.b[0] - 16 || x > r.b[2] + 16 || z < r.b[1] - 16 || z > r.b[3] + 16) continue;
      for (let i = 0; i + 1 < r.line.length; i++){
        const [x0, z0] = r.line[i], [x1, z1] = r.line[i + 1], dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz); if (L < 0.1) continue;
        const dot = (dx * ux + dz * uz) / L; if ((r.oneway ? dot : Math.abs(dot)) < 0.8) continue;
        const t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (L * L))), o = r.oneway ? 0 : r.cw / 4;
        const qx = x0 + dx * t - uz * o, qz = z0 + dz * t + ux * o, d = Math.hypot(qx - x, qz - z) - Math.min(3, r.cw / 5);
        if (d < 14 && (!best || d < best.d)) best = { d, x: qx - x, z: qz - z, up: r.bridge };
      }
    }
    return best;
  }
  function pick(){
    const l = [];
    for (const r of routes){ let m = 1e9; for (const run of r.runs) for (const h of near(run, me.x, me.z, NEAR)) m = Math.min(m, h.d); if (m < NEAR) l.push([Math.floor(m / 60) - (picked.includes(r.id) ? 0.5 : 0), r.id]); }
    picked = l.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).slice(0, SHOW).map(a => a[1]);
  }
  async function catalog(){
    try {
      const j = await post('routes', {}); why = j.why || ''; more = !!j.more; raw = j.routes || []; routes = raw.map(prep); pickAt = 0; catAt = performance.now() + (more ? 2500 : 1e12);
      if (why) catAt = performance.now() + 90000;
    } catch (e){ why = e.message; catAt = performance.now() + 90000; }
  }
  async function poll(){
    const t = tag;
    try {
      const j = await post('pos', { ids: picked }); if (t !== tag) return;
      why = j.why || ''; wait = Math.max(12000, j.gap || 30000);
      for (const id in j.pos) take(id, j.pos[id]);
      for (const [k, b] of live) if (!picked.includes(b.route.id)) kill(k);
    } catch (e){ why = e.message; wait = 60000; }
  }
  function kill(k){ const b = live.get(k); if (b){ scene.remove(b.m.g); live.delete(k); } }
  function take(id, p){
    const r = routes.find(x => x.id === id); if (!r) return;
    const here = new Set();
    for (const [veh, ord, , ln, la, stop] of p.b){
      const k = id + ':' + veh, [x, z] = toXY(la, ln), b = live.get(k); here.add(k);
      if (b && b.at === p.at) continue;
      const h = locate(r, ord, x, z, b && b.fix); if (!h){ kill(k); here.delete(k); continue; }
      if (!b){ const m = makeBus(r.no, r.type); m.g.visible = false; scene.add(m.g); live.set(k, { route: r, m, at: p.at, fix: h, v: stop ? 0 : 5, stop, s: null, dx: 0, dz: 0, snapAt: 0 }); continue; }
      const dt = (p.at - b.at) / 1000, ds = h.s - b.fix.s;
      b.v = h.run === b.fix.run && ds >= 0 && ds < dt * 25 ? Math.min(14, b.v * 0.3 + ds / dt * 0.7) : 5;
      if (h.run !== b.fix.run) b.s = null;
      b.fix = h; b.at = p.at; b.stop = stop;
    }
    for (const [k, b] of live) if (b.route.id === id && !here.has(k)) kill(k);
  }
  function update(now, dt){
    if (document.hidden) return;
    if (!asking && now > catAt){ asking = true; catalog().finally(() => { asking = false; }); }
    if (routes.length && now - pickAt > 3000){ pickAt = now; const was = picked.join(); pick(); if (picked.some(i => !was.includes(i))) posAt = Math.min(posAt, now + 300); }
    if (!asking && picked.length && now > posAt){ asking = true; wait = 30000; poll().finally(() => { asking = false; posAt = performance.now() + wait; }); }
    const sn = serverNow();
    for (const b of live.values()){
      const run = b.route.runs[b.fix.run], age = Math.max(0, (sn - b.at) / 1000), goal = b.fix.s + b.v * Math.min(75, Math.max(0, age - (b.stop ? 8 : 0)));
      if (b.s === null || goal - b.s > 260 || goal - b.s < -120) b.s = goal;        // 처음 · 너무 어긋나면 바로 그 자리로
      const step = Math.max(0, Math.min(15, (goal - b.s) * 0.7)); b.s += step * dt;      // 뒤로 가지 않는다 — 앞서 있으면 서서 기다린다
      const [x, z, ux, uz] = at(run, b.s);
      if (now - b.snapAt > 200){ b.snapAt = now; b.sn = snap(x, z, ux, uz); }
      const q = b.sn, e = b.x === undefined ? 1 : Math.min(1, dt * 1.6);
      b.dx += ((q ? q.x : 0) - b.dx) * e; b.dz += ((q ? q.z : 0) - b.dz) * e;
      const px = x + b.dx, pz = z + b.dz, y = ground(px, pz, q && q.up), g = b.m.g;
      if (y === null || b.s >= run.L - 1){ g.visible = false; b.x = undefined; continue; }
      const want = Math.atan2(ux, uz); if (b.x === undefined) b.ry = want; else { let d = want - b.ry; d = Math.atan2(Math.sin(d), Math.cos(d)); b.ry += d * Math.min(1, dt * 2.5); }
      const fx = Math.sin(b.ry) * 3.6, fz = Math.cos(b.ry) * 3.6, yf = ground(px + fx, pz + fz, q && q.up), yb = ground(px - fx, pz - fz, q && q.up);
      const my = yf !== null && yb !== null ? (yf + yb) / 2 : y; b.y = b.x === undefined ? my : b.y + (my - b.y) * Math.min(1, dt * 6);
      g.position.set(px, b.y, pz); g.rotation.set(yf !== null && yb !== null ? -Math.atan2(yf - yb, 7.2) : 0, b.ry, 0, 'YXZ'); g.visible = true;
      b.m.tag.visible = Math.hypot(px - me.x, pz - me.z) < 190;
      b.x = px; b.z = pz;
    }
  }
  /** 슬라임이 버스에 겹치면 옆으로 밀어낸다 → [dx, dz] | null */
  function push(x, z, y, r){
    for (const b of live.values()){
      if (b.x === undefined || Math.abs(x - b.x) > 8 || Math.abs(z - b.z) > 8 || y > b.y + H || y < b.y - 2) continue;
      const c = Math.cos(b.ry), s = Math.sin(b.ry), dx = x - b.x, dz = z - b.z, lx = dx * c - dz * s, lz = dx * s + dz * c, ax = W / 2 + r - Math.abs(lx), az = b.m.L / 2 + r - Math.abs(lz);
      if (ax <= 0 || az <= 0) continue;
      return ax < az || lz < 0 ? [Math.sign(lx || 1) * ax * c, -Math.sign(lx || 1) * ax * s] : [az * s, az * c];
    }
    return null;
  }
  return {
    update, push, night: nightBus,
    move(){ tag++; for (const k of [...live.keys()]) kill(k); routes = raw.map(prep); picked = []; pickAt = 0; posAt = 0; },      // 장소가 바뀌었다
    list: () => [...live.values()].filter(b => b.x !== undefined).map(b => ({ x: b.x, z: b.z, no: b.route.no, col: (TYPE[b.route.type] || TYPE[3])[1] })),
    state: () => ({ why, more, routes: routes.length, picked: picked.length, live: live.size })
  };
}
