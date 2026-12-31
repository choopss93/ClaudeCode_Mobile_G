/*
 * 메타버셜 월드 (사용자 요청 — "실제 우리가 살고 있는 곳들의 지도를 기반으로 맵을 구성하고, 캐릭터 하나가 돌아다닐 수 있으면 돼.
 * 캐릭터는 원형 슬라임").
 *
 * 장소(광화문 · 강남역 … · 내 위치)를 고르면 그 자리를 가운데(0, 0)로 둔 미터 좌표에 실제 지도를 3D 로 짓는다 (city.js).
 * 위가 북쪽(−Z), 오른쪽이 동쪽(+X). 슬라임이 걸어가면 둘레의 타일을 더 받아 잇고, 멀어진 타일은 치운다.
 * 건물은 실제 높이로 서고 지나갈 수 없다. 조이스틱 · 화면 끌기 · 점프는 무지개 정원과 같은 조작(controls.js)이다.
 *
 * '내 위치' 는 이 기기에서만 쓴다 — 서버에는 타일 번호(약 2km 칸)만 간다.
 */
import * as THREE from 'three';
import { createControls } from '../../world/js/controls.js?v=2026-12-09a';
import { buildTile, createBlocker, tileOf, tickCity, setNight } from './city.js?v=m9';
import { createBuses } from './bus.js?v=m9';
import { createSky } from './sky.js?v=m9';
import { serverNow } from '../../../js/clock.js';
import { createSlime, R } from './slime.js?v=m9';
import { createDem } from './dem.js?v=m9';
import { trackPresence } from '../../../js/presence.js?v=p2';

const $ = s => document.querySelector(s);
// 처음 들어오면 서울 강남구 도곡2동 (사용자 요청 — '리얼 맵은 도곡2동을 기준으로'). 자리는 지도 자료의 도곡2동주민센터.
const PLACES = [
  { id: 'dg2', name: '서울 도곡2동', lat: 37.48367, lng: 127.04648 },
  { id: 'gwh', name: '서울 광화문', lat: 37.57207, lng: 126.97690 },
  { id: 'gn',  name: '서울 강남역', lat: 37.49794, lng: 127.02762 },
  { id: 'yid', name: '서울 여의도', lat: 37.52540, lng: 126.92400 },
  { id: 'js',  name: '서울 잠실',   lat: 37.51130, lng: 127.09810 },
  { id: 'hud', name: '부산 해운대', lat: 35.15870, lng: 129.16030 },
  { id: 'sd',  name: '인천 송도',   lat: 37.39240, lng: 126.63920 },
  { id: 'jj',  name: '제주 시청',   lat: 33.49960, lng: 126.53120 },
];
const LOAD_R = 380;       // 슬라임 둘레 이만큼 안의 타일을 받는다 (m)
const KEEP = 1;           // 지금 타일에서 이 칸 수보다 먼 타일은 치운다
const SPEED = 7.5, JUMP_V = 5.6, GRAVITY = 15;

/* ─── 장면 ─── */
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const SKY = new THREE.Color('#CFE7FA');
const scene = new THREE.Scene();
scene.background = SKY.clone();
scene.fog = new THREE.Fog(SKY.clone(), 140, 460);
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 900);
// three r155+ 의 빛 세기는 예전의 π 배 기준 — 건물 벽이 잿빛으로 가라앉지 않게 넉넉히
const hemi = new THREE.HemisphereLight('#FFFFFF', '#EADFD2', 2.6); scene.add(hemi);
const sun = new THREE.DirectionalLight('#FFF6E8', 2.2);
sun.position.set(-0.5, 1, 0.35);
scene.add(sun);
/* 해 · 달 · 별 — 서버 시각과 지금 장소로 실제 자리에 (sky.js). 주소에 #t=21 · #t=6:30 처럼 붙이면 그 한국 시각으로 고정 (확인용) */
const skyS = createSky(scene);
const HEMI_DAY = new THREE.Color('#FFFFFF'), HEMI_NIGHT = new THREE.Color('#8D9AD6'), SUN_WARM = new THREE.Color('#FFC27A'), SUN_DAY = new THREE.Color('#FFF6E8'), MOON_C = new THREE.Color('#B9C6FF');
function skyNow(){
  const m = /t=(\d{1,2})(?::(\d\d))?/.exec(location.hash), now = serverNow();
  if (!m) return now;
  const KST = 9 * 3600000, mid = Math.floor((now + KST) / 86400000) * 86400000 - KST;
  return mid + (+m[1] + (+(m[2] || 0)) / 60) * 3600000;
}
let skyLast = 0;
function paintSky(t){
  const lat = origin ? origin.lat : PLACES[0].lat, lng = origin ? origin.lng : PLACES[0].lng;
  const r = skyS.update(skyNow(), lat, lng, camera);
  scene.background.copy(r.sky); scene.fog.color.copy(r.sky);
  if (t - skyLast < 500) return;      // 빛 · 땅 색은 0.5초마다
  skyLast = t;
  hemi.intensity = 0.75 + 1.85 * r.day;
  hemi.color.copy(HEMI_NIGHT).lerp(HEMI_DAY, r.day);
  const sunUp = Math.max(0, Math.min(1, (r.sunAlt + 2) / 12));
  if (sunUp > 0){ sun.position.copy(r.sunDir); sun.intensity = 2.2 * sunUp; sun.color.copy(SUN_WARM).lerp(SUN_DAY, Math.min(1, r.sunAlt / 15)); }
  else { sun.position.copy(r.moonDir.y > 0 ? r.moonDir : new THREE.Vector3(0, 1, 0)); sun.intensity = 0.55 * r.moonUp * (0.3 + 0.7 * r.lit); sun.color.copy(MOON_C); }
  setNight(r.night); buses.night(r.night);
  ground.material.color.set('#F4EEE5').multiply(setNight.tint);
}
// 땅 — 슬라임을 따라다니는 넓은 판 (타일이 없는 곳도 땅은 있다)
const ground = new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400), new THREE.MeshBasicMaterial({ color: '#F4EEE5', depthWrite: false }));
ground.rotation.x = -Math.PI / 2;
ground.renderOrder = 0;
scene.add(ground);

const slime = createSlime();
scene.add(slime.group);

/* ─── 장소 · 타일 ─── */
let origin = null;          // { lat, lng, kx }
const tiles = new Map();    // 'x_y' → { st: 'load'|'ok'|'err', at, group? }
const blocker = createBlocker();
let busy = false, placeTag = 0, needFree = false;
const toXY = (lat, lng) => [(lng - origin.lng) * origin.kx, (origin.lat - lat) * 110540];
const toLL = (x, z) => [origin.lat - z / 110540, origin.lng + x / origin.kx];
/* 고도 — 실제 땅 높이 (dem.js). 장소의 높이를 0 으로 둔다 (h0). 아직 자료가 없는 칸은 마지막으로 잰 높이 */
const dem = createDem(async (lat, lng, t) => {
  const r = await fetch('/api/raise/cop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lat, lng, t }) });
  if (r.status === 204) return null;      // 바다 — 자료 없음
  if (!r.ok) throw new Error('dem ' + r.status);
  const dims = (r.headers.get('X-Dem') || '').split(',').map(Number);
  if (dims.length !== 4 || !dims.every(v => v > 0)) throw new Error('dem dims');
  return { buf: await r.arrayBuffer(), dims };
});
let h0 = null, lastH = 0;
function hAt(x, z){
  const [lat, lng] = toLL(x, z), h = dem.heightLL(lat, lng);
  if (h === null) return lastH;
  if (h0 === null) h0 = h;
  return h - h0;
}

/* 강남역 실시간 버스 (bus.js) — 지도가 깔린 곳에만 그린다 */
const buses = createBuses({ scene, toXY: (la, ln) => origin ? toXY(la, ln) : [0, 0], roads: () => [...tiles.values()].filter(t => t.plan).map(t => t.plan.roads),
  me: { get x(){ return me.x; }, get z(){ return me.z; } },
  ground(x, z, up){ for (const t of tiles.values()) if (t.lift){ const v = t.lift(x, z); if (v) return hAt(x, z) + (up && v[1] !== undefined ? v[1] : v[0]); } return null; } });

/** 타일 치우기 — 나무 · 벤치 모양은 모든 타일이 나눠 쓰므로(userData.shared) 지우지 않는다 */
function dropTile(k, t){
  if (t.group){
    scene.remove(t.group);
    t.group.traverse(o => { if (o.isInstancedMesh) o.dispose(); else if (o.geometry && !o.userData.shared) o.geometry.dispose(); });
  }
  blocker.drop(k); tiles.delete(k);
  const [x, y] = k.split('_').map(Number); dem.drop(x, y);
}
function clearTiles(){
  for (const [k, t] of [...tiles]) dropTile(k, t);
  for (const s of signs){ s.mesh.visible = false; s.shop = null; }
}
function setPlace(p){
  placeTag++;
  clearTiles();
  origin = { lat: p.lat, lng: p.lng, kx: 111320 * Math.cos(p.lat * Math.PI / 180) };
  h0 = null; lastH = 0;
  me.x = 0; me.z = 0; me.y = 0; me.vy = 0;
  needFree = true; buses.move();
  $('#placeName').textContent = p.name;
  try { localStorage.setItem('metaverse.place', JSON.stringify(p)); } catch (_){}
  status('지도를 불러오는 중…');
  load();
}
function status(t){ const s = $('#status'); s.textContent = t || ''; s.hidden = !t; }

async function load(){
  if (busy || !origin) return;
  const tag = placeTag;
  const [lat, lng] = toLL(me.x, me.z);
  const dLat = LOAD_R / 110540, dLng = LOAD_R / origin.kx;
  const [xa, yb] = tileOf(lat - dLat, lng - dLng), [xb, ya] = tileOf(lat + dLat, lng + dLng), [cx, cy] = tileOf(lat, lng);
  // 멀어진 타일 치우기
  for (const [k, t] of tiles){
    const [x, y] = k.split('_').map(Number);
    if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) > KEEP && t.st !== 'load'){
      dropTile(k, t);
    }
  }
  const want = [];
  for (let x = xa; x <= xb; x++) for (let y = ya; y <= yb; y++){
    const k = x + '_' + y, t = tiles.get(k);
    if (!t || (t.st === 'err' && performance.now() - t.at > 15000)) want.push({ x, y, k, d: Math.abs(x - cx) + Math.abs(y - cy) });
  }
  if (!want.length) return;
  want.sort((a, b) => a.d - b.d);
  const w = want[0];
  busy = true;
  tiles.set(w.k, { st: 'load', at: performance.now() });
  let ok = false, why = '';
  try {
    const res = await fetch('/api/raise/map', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ z: 14, x: w.x, y: w.y }) });
    if (tag !== placeTag) return;
    if (res.ok){
      const buf = await res.arrayBuffer();
      if (tag !== placeTag) return;
      try { await dem.ensure(w.x, w.y); } catch (e){ console.warn('dem', e); }      // 고도가 없으면 평평하게
      if (tag !== placeTag) return;
      if (h0 === null){ const [la, ln] = toLL(0, 0), h = dem.heightLL(la, ln); if (h !== null) h0 = h; }
      let built;
      try { built = buildTile(buf, w.x, w.y, toXY, hAt); } catch (e){ console.warn('tile', e); throw Object.assign(e, { built: true }); }
      scene.add(built.group);
      blocker.add(built.blds, w.k);
      tiles.set(w.k, { st: 'ok', at: performance.now(), group: built.group, shops: built.shops, spots: built.spots, plan: built.plan, lift: built.lift, signals: built.signals });
      mapDirty = true;
      ok = true;
    } else why = res.status === 429 ? '잠시 뒤에 이어서 불러올게요' : '지도를 받지 못했어요';
  } catch (e){ console.warn('map', e); why = e && e.built ? '이 칸의 지도를 짓지 못했어요' : '지도 서버에 닿지 못했어요'; }
  finally { if (tag === placeTag) busy = false; }
  if (tag !== placeTag) return;
  if (!ok) tiles.set(w.k, { st: 'err', at: performance.now() });
  if (ok && needFree){ needFree = false; freeSpot(); }
  const loading = [...tiles.values()].filter(t => t.st === 'ok').length;
  status(ok ? (want.length > 1 ? `지도를 불러오는 중… ${loading}` : '') : why);
  setTimeout(load, ok ? 40 : 5000);
}
/** 시작 자리 — 장소에서 가장 가까운 인도 위 (도곡2동 주민센터처럼 블록 안쪽이면 골목 사이에 끼어 길이 안 보인다).
 *  인도가 120m 안에 없으면 둘레 5m 가 트인 가장 가까운 자리 (건물 틈에 끼면 카메라가 바짝 붙어 아무것도 안 보인다) */
function freeSpot(){
  let best = null;
  for (const t of tiles.values()) if (t.spots) for (const [x, z] of t.spots){
    const d = x * x + z * z;
    if (d < 120 * 120 && (!best || d < best[0]) && !blocker.blocked(x, z, 0.8)) best = [d, x, z];
  }
  if (best){ me.x = best[1]; me.z = best[2]; return; }
  for (const need of [5, 3, R]){
    if (!blocker.blocked(me.x, me.z, need)) return;
    for (let r = 2; r < 200; r += 2) for (let k = 0; k < 24; k++){
      const a = k / 24 * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!blocker.blocked(x, z, need)){ me.x = x; me.z = z; return; }
    }
  }
}

/* ─── 조작 ─── */
const controls = createControls(canvas, { stick: $('#stick'), knob: $('#knob') });
controls.state.pitch = 0.34;
const me = { x: 0, z: 0, y: 0, vy: 0, face: 0 };   // 처음엔 카메라 쪽(얼굴)을 본다
function jump(){ if (me.y <= 0.001){ me.vy = JUMP_V; } }
$('#jumpBtn').addEventListener('pointerdown', e => { e.preventDefault(); jump(); });
addEventListener('keydown', e => { if (e.code === 'Space' && !controls.isTyping()){ e.preventDefault(); jump(); } });

/* ─── 크기 ─── */
let W = 0, H = 0;
function fit(){
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h || (w === W && h === H)) return;
  W = w; H = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(fit).observe(canvas);

/* ─── 가게 간판 — 지도의 가게 이름을 건물 벽에. 글씨 그림이 무거워서 슬라임 가까운 것(SIGN_R 안 SIGN_N 개)만 그린다 ─── */
const SIGN_N = 56, SIGN_R = 280;
const signs = [];
for (let i = 0; i < SIGN_N; i++){
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 112;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 112 / 512), new THREE.MeshBasicMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.visible = false; mesh.renderOrder = 11;
  scene.add(mesh);
  signs.push({ cv, tex, mesh, shop: null });
}
/** 둥근 네모 — ctx.roundRect 가 없는 폰(옛 사파리 · 안드로이드 웹뷰)이 있어 직접 그린다. 없는 채로 부르면 간판이 하나도 안 떴다 */
function rr(g, x, y, w, h, r){
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function drawSign(s, shop){
  const g = s.cv.getContext('2d'), W = 512, H = 112;
  g.clearRect(0, 0, W, H);
  g.fillStyle = shop.col; rr(g, 0, 0, W, H, 18); g.fill();
  g.fillStyle = 'rgba(255,255,255,.9)'; rr(g, 8, 8, W - 16, H - 16, 12); g.fill();
  g.fillStyle = shop.col; g.beginPath(); g.arc(58, H / 2, 38, 0, Math.PI * 2); g.fill();
  g.textBaseline = 'middle'; g.textAlign = 'center';
  g.font = '44px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; g.fillText(shop.icon, 58, H / 2 + 3);
  let fs = 50; const max = W - 132;
  g.fillStyle = '#2E2A4F'; g.textAlign = 'left';
  do { g.font = `800 ${fs}px Pretendard,"Apple SD Gothic Neo","Noto Sans KR",sans-serif`; fs -= 2; } while (g.measureText(shop.name).width > max && fs > 22);
  let t = shop.name; while (g.measureText(t).width > max && t.length > 1) t = t.slice(0, -1);
  if (t !== shop.name) t = t.slice(0, -1) + '…';
  g.fillText(t, 112, H / 2 + 2);
  s.tex.needsUpdate = true;
}
function placeSigns(){
  const near = [];
  for (const t of tiles.values()) if (t.shops) for (const sh of t.shops){
    const d = (sh.x - me.x) ** 2 + (sh.z - me.z) ** 2;
    if (d < SIGN_R * SIGN_R) near.push([d, sh]);
  }
  near.sort((a, b) => a[0] - b[0]);
  const want = new Set(near.slice(0, SIGN_N).map(n => n[1]));
  for (const s of signs) if (s.shop && !want.has(s.shop)){ s.shop = null; s.mesh.visible = false; }
  const shown = new Set(signs.map(s => s.shop));
  for (const sh of want){
    if (shown.has(sh)) continue;
    const s = signs.find(x => !x.shop); if (!s) break;
    s.shop = sh;
    try { drawSign(s, sh); } catch (e){ console.warn('sign', e); }
    s.mesh.position.set(sh.x, sh.y, sh.z);
    s.mesh.rotation.set(0, Math.atan2(sh.nx, sh.nz), 0);
    s.mesh.scale.setScalar(sh.w);
    s.mesh.visible = true;
  }
}

/* ─── 지도 — 오른쪽 위 작은 지도(사용자 요청 '내가 어디 있는지'), 누르면 큰 지도 창 ───
 * 타일마다 buildTile 이 남긴 평면(plan — 길 · 보행로 · 풀밭 · 물 · 건물)을 2D 로 그린다. 위가 북쪽, 가운데가 나.
 * 보이는 상자 안의 것만, 0.25초마다 (작은 지도는 늘, 큰 지도는 창이 열렸을 때만). */
let mapDirty = true, bigR = 300;
const BIG_RS = [150, 300, 600];
const mini = $('#mini'), big = $('#bigMap');
const MC = { ground: '#F4EEE5', green: '#BFE3A6', water: '#9CCFF0', road: '#FFFFFF', edge: '#D8CFC2', path: '#E3CFAE', bld: '#C9BEEA', bldEdge: '#ADA0DA' };
function sizeCanvas(cv){
  const r = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * r), h = Math.round(cv.clientHeight * r);
  if (w && h && (cv.width !== w || cv.height !== h)){ cv.width = w; cv.height = h; }
  return cv.width && cv.height;
}
function paintMap(cv, rad, isBig){
  if (!sizeCanvas(cv)) return;
  const g = cv.getContext('2d'), Wd = cv.width, Ht = cv.height, k = Math.min(Wd, Ht) / (rad * 2);
  const x0 = me.x - Wd / 2 / k, x1 = me.x + Wd / 2 / k, z0 = me.z - Ht / 2 / k, z1 = me.z + Ht / 2 / k;
  const seen = b => b[2] >= x0 && b[0] <= x1 && b[3] >= z0 && b[1] <= z1;
  const P = ([x, z]) => [(x - me.x) * k + Wd / 2, (z - me.z) * k + Ht / 2];
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = MC.ground; g.fillRect(0, 0, Wd, Ht);
  const plans = [...tiles.values()].filter(t => t.plan).map(t => t.plan);
  const poly = (list, fill, stroke) => {
    g.beginPath();
    for (const it of list) if (seen(it.b)){
      const l = it.line; let [a, b] = P(l[0]); g.moveTo(a, b);
      for (let i = 1; i < l.length; i++){ [a, b] = P(l[i]); g.lineTo(a, b); }
      g.closePath();
    }
    g.fillStyle = fill; g.fill('evenodd');
    if (stroke){ g.strokeStyle = stroke; g.lineWidth = Math.max(0.6, k * 0.4); g.stroke(); }
  };
  const lines = (list, color, wf) => {
    g.strokeStyle = color; g.lineCap = g.lineJoin = 'round';
    for (const it of list) if (seen(it.b)){
      g.lineWidth = wf(it); g.beginPath();
      const l = it.line; let [a, b] = P(l[0]); g.moveTo(a, b);
      for (let i = 1; i < l.length; i++){ [a, b] = P(l[i]); g.lineTo(a, b); }
      g.stroke();
    }
  };
  for (const p of plans) poly(p.greens, MC.green);
  for (const p of plans) poly(p.waters, MC.water);
  for (const p of plans) lines(p.paths, MC.path, () => Math.max(1, k * 1.6));
  for (const p of plans) lines(p.roads, MC.edge, r => Math.max(2.2, r.wd * k + 2));
  for (const p of plans) lines(p.roads, MC.road, r => Math.max(1.4, r.wd * k));
  for (const p of plans) poly(p.blds, MC.bld, isBig ? MC.bldEdge : null);
  if (isBig){
    // 가게 — 점과 (가까운 것만) 이름
    const near = [];
    for (const t of tiles.values()) if (t.shops) for (const sh of t.shops) if (sh.x > x0 && sh.x < x1 && sh.z > z0 && sh.z < z1) near.push(sh);
    near.sort((a, b) => ((a.x - me.x) ** 2 + (a.z - me.z) ** 2) - ((b.x - me.x) ** 2 + (b.z - me.z) ** 2));
    const r0 = Math.max(3, Wd / 150), fs = Math.round(Wd / 34);
    g.font = `600 ${fs}px 'IBM Plex Sans KR',sans-serif`; g.textBaseline = 'middle';
    const boxes = [];
    near.forEach((sh, i) => {
      const [a, b] = P([sh.x, sh.z]);
      g.fillStyle = sh.col; g.beginPath(); g.arc(a, b, r0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#fff'; g.lineWidth = r0 * 0.5; g.stroke();
      if (i >= 40) return;
      const w = g.measureText(sh.name).width, bx = [a + r0 + 3, b - fs / 2, w, fs];
      if (boxes.some(q => bx[0] < q[0] + q[2] && q[0] < bx[0] + bx[2] && bx[1] < q[1] + q[3] && q[1] < bx[1] + bx[3])) return;
      boxes.push(bx);
      g.lineWidth = fs * 0.22; g.strokeStyle = 'rgba(255,255,255,.92)'; g.strokeText(sh.name, bx[0], b);
      g.fillStyle = '#3A3656'; g.fillText(sh.name, bx[0], b);
    });
  }
  // 실시간 버스 — 노선 색 점, 큰 지도에는 번호도
  for (const b of buses.list()) if (b.x > x0 && b.x < x1 && b.z > z0 && b.z < z1){
    const [a, c] = P([b.x, b.z]), r = Math.min(Wd, Ht) * (isBig ? 0.013 : 0.036);
    g.fillStyle = b.col; g.strokeStyle = '#fff'; g.lineWidth = r * 0.5; g.beginPath(); g.arc(a, c, r, 0, Math.PI * 2); g.fill(); g.stroke();
    if (isBig){ g.font = `700 ${Math.round(Wd / 32)}px 'IBM Plex Sans KR',sans-serif`; g.textBaseline = 'middle'; g.lineWidth = Wd / 130; g.strokeText(b.no, a + r * 1.7, c); g.fillText(b.no, a + r * 1.7, c); }
  }
  // 나 — 보는 쪽을 가리키는 세모 (얼굴 쪽 = (sin face, cos face))
  const s = Math.min(Wd, Ht) * (isBig ? 0.03 : 0.085);
  g.translate(Wd / 2, Ht / 2); g.rotate(-me.face + Math.PI);
  g.beginPath(); g.moveTo(0, -s * 1.25); g.lineTo(s * 0.85, s * 0.8); g.lineTo(0, s * 0.35); g.lineTo(-s * 0.85, s * 0.8); g.closePath();
  g.fillStyle = '#FF5A6E'; g.fill(); g.lineWidth = s * 0.28; g.strokeStyle = '#fff'; g.stroke();
  g.setTransform(1, 0, 0, 1, 0, 0);
}
function drawMaps(){
  paintMap(mini, 110, false);
  if (!mapSheet.hidden) paintMap(big, bigR, true);
}
const mapSheet = $('#mapSheet');
function openMap(){ closeSheet(); mapSheet.hidden = false; requestAnimationFrame(() => paintMap(big, bigR, true)); }
function closeMap(){ mapSheet.hidden = true; }
mini.addEventListener('click', openMap);
mapSheet.addEventListener('click', e => { if (e.target === mapSheet || e.target.closest('[data-close]')) closeMap(); });
function zoom(d){
  const i = Math.max(0, Math.min(BIG_RS.length - 1, BIG_RS.indexOf(bigR) + d));
  bigR = BIG_RS[i]; $('#zoomIn').disabled = i === 0; $('#zoomOut').disabled = i === BIG_RS.length - 1;
  $('#mapScale').textContent = `반경 ${bigR}m`;
  paintMap(big, bigR, true);
}
$('#zoomIn').addEventListener('click', () => zoom(-1));
$('#zoomOut').addEventListener('click', () => zoom(1));
addEventListener('keydown', e => { if (e.key === 'Escape') closeMap(); });

/* ─── 1인칭 · 3인칭 (사용자 요청 — '뷰를 1인칭으로 볼 수도 있게') ───
   1인칭은 슬라임 눈높이(EYE)에서 보는 쪽(yaw)을 그대로 본다. 슬라임은 감추고(제 몸 속이 보이므로), 걸으면 보는 쪽을 향한다.
   위아래는 3인칭의 기울기(pitch 0.16~1.1)를 고개 각도(pitch − 0.55)로 바꿔 쓴다 — 기본(0.5)이 거의 수평, 손가락을 올리면 위, 내리면 아래 (옆으로 끌기와 같은 결). 고른 것은 기기에 기억. */
const EYE = 1.25;
let firstP = localStorage.getItem('metaverse.view') === 'fp';
function paintView(){
  const b = $('#viewBtn');
  b.textContent = firstP ? '3인칭' : '1인칭';
  b.classList.toggle('fp', firstP);
  b.setAttribute('aria-label', firstP ? '3인칭으로 보기' : '1인칭으로 보기');
  slime.group.visible = !firstP;
  camera.near = firstP ? 0.08 : 0.3; camera.updateProjectionMatrix();
}
function toggleView(){ firstP = !firstP; localStorage.setItem('metaverse.view', firstP ? 'fp' : 'tp'); paintView(); }
$('#viewBtn').addEventListener('click', toggleView);
addEventListener('keydown', e => { if ((e.key === 'v' || e.key === 'V') && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) toggleView(); });
paintView();

/* ─── 매 프레임 ─── */
let curbY = 0, lastG = 0, last = performance.now(), loadAt = 0, sigAt = 0, signAt = 0, mapAt = 0, camDist = 7;
function frame(now){
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  fit();
  const s = controls.update();
  const yaw = s.yaw;
  // 카메라 기준 → 세상: 앞 = (−sin yaw, −cos yaw), 오른쪽 = (cos yaw, −sin yaw)
  const vx = (Math.cos(yaw) * s.move.x - Math.sin(yaw) * s.move.z) * SPEED;
  const vz = (-Math.sin(yaw) * s.move.x - Math.cos(yaw) * s.move.z) * SPEED;
  const sp = Math.hypot(s.move.x, s.move.z);
  if (sp > 0.05){
    const nx = me.x + vx * dt, nz = me.z + vz * dt;
    // 건물에 막히면 한쪽 축으로 미끄러진다
    if (!blocker.blocked(nx, nz, R, lastG)){ me.x = nx; me.z = nz; }
    else if (!blocker.blocked(nx, me.z, R, lastG)) me.x = nx;
    else if (!blocker.blocked(me.x, nz, R, lastG)) me.z = nz;
    const want = firstP ? Math.atan2(-Math.sin(yaw), -Math.cos(yaw)) : Math.atan2(vx, vz);
    let d = want - me.face; d = Math.atan2(Math.sin(d), Math.cos(d));
    me.face += d * Math.min(1, dt * 10);
  }
  const bp = buses.push(me.x, me.z, lastG + me.y, R);      // 지나가는 버스는 옆으로 밀어낸다
  if (bp && !blocker.blocked(me.x + bp[0], me.z + bp[1], R, lastG)){ me.x += bp[0]; me.z += bp[1]; }
  if (me.y > 0 || me.vy > 0){
    me.vy -= GRAVITY * dt; me.y += me.vy * dt;
    if (me.y <= 0){ me.y = 0; me.vy = 0; }
  }
  // 차도는 인도보다 낮고, 다리 바닥은 땅보다 높다 — 설 수 있는 높이 가운데 지금 높이에서 올라설 만한(1.2m) 가장 높은 것
  const gr = hAt(me.x, me.z); lastH = gr;
  let lf = 0;
  for (const t of tiles.values()) if (t.lift){ const v = t.lift(me.x, me.z); if (v){ lf = v[0]; if (v[1] !== undefined && gr + v[1] < lastG + 1.2) lf = Math.max(lf, v[1]); break; } }
  if (Math.abs(lf - curbY) > 6) curbY = lf;
  curbY += (lf - curbY) * Math.min(1, dt * 18);
  const gh = gr + curbY; lastG = gh;
  slime.group.position.set(me.x, gh + me.y, me.z);
  slime.group.rotation.y = me.face;
  slime.update(dt, me.y > 0 ? 0 : sp, me.y);
  ground.position.set(me.x, gh - 0.5, me.z);
  if (firstP){
    // 1인칭 — 눈높이에서 보는 쪽으로. 뛰면 눈도 같이 오른다
    const look = s.pitch - 0.55, ey = gh + me.y + EYE;
    camera.position.set(me.x, ey, me.z);
    camera.lookAt(me.x - Math.sin(yaw) * Math.cos(look), ey + Math.sin(look), me.z - Math.cos(yaw) * Math.cos(look));
    camDist = 1.2;
    me.face = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));      // 작은 지도의 세모도 보는 쪽으로
  } else {
  // 카메라: 슬라임 뒤 위
  let dist = s.dist * 1.6; const p = s.pitch;
  const tx = me.x, ty = gh + me.y * 0.5 + 0.7, tz = me.z;
  // 카메라와 슬라임 사이에 건물이 있으면 그 앞으로 당긴다 (건물 속에 들어가 회색 벽만 보이지 않게)
  const ux = Math.sin(yaw) * Math.cos(p), uy = Math.sin(p), uz = Math.cos(yaw) * Math.cos(p);
  for (let d = 0.8; d <= dist; d += 0.4){
    const cx = tx + ux * d, cz = tz + uz * d, cy = ty + uy * d;
    // 건물 · 언덕(오르막에서 뒤를 보면 땅이 카메라를 가린다)
    if (blocker.heightAt(cx, cz) > cy - 0.3 || hAt(cx, cz) > cy - 0.6){ dist = Math.max(1.2, d - 0.6); break; }
  }
  camDist += (dist - camDist) * Math.min(1, dt * (dist < camDist ? 20 : 3));   // 당길 때는 바로, 물러날 때는 천천히
  dist = camDist;
  camera.position.set(tx + Math.sin(yaw) * Math.cos(p) * dist, ty + Math.sin(p) * dist, tz + Math.cos(yaw) * Math.cos(p) * dist);
  camera.lookAt(tx, ty, tz);
  }
  if (now - loadAt > 700){ loadAt = now; load(); }
  if (now - signAt > 400){ signAt = now; placeSigns(); }
  if (now - mapAt > 250){ mapAt = now; drawMaps(); }
  tickCity(now / 1000);
  if (origin) buses.update(now, dt);
  $('#busCredit').hidden = !buses.state().routes;
  if (now - sigAt > 240){ sigAt = now; const sec = serverNow() / 1000; for (const t of tiles.values()) if (t.signals) t.signals(sec); }
  paintSky(now);
  renderer.render(scene, camera);
}

/* ─── 장소 창 ─── */
const sheet = $('#placeSheet');
function openSheet(){ sheet.hidden = false; $('#geoMsg').textContent = ''; }
function closeSheet(){ sheet.hidden = true; }
$('#placeBtn').addEventListener('click', openSheet);
sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('[data-close]')) closeSheet(); });
addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
$('#places').innerHTML = PLACES.map(p => `<button type="button" data-p="${p.id}">${p.name}</button>`).join('');
$('#places').addEventListener('click', e => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  setPlace(PLACES.find(p => p.id === b.dataset.p)); closeSheet();
});
$('#geoBtn').addEventListener('click', () => {
  const msg = $('#geoMsg');
  if (!navigator.geolocation){ msg.textContent = '이 기기에서는 위치를 쓸 수 없어요'; return; }
  msg.textContent = '위치를 찾는 중…';
  navigator.geolocation.getCurrentPosition(
    pos => { setPlace({ id: 'me', name: '내 위치', lat: pos.coords.latitude, lng: pos.coords.longitude }); closeSheet(); },
    err => { msg.textContent = err.code === 1 ? '위치 허락이 필요해요 (브라우저 설정)' : '위치를 찾지 못했어요'; },
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 }
  );
});

let start = PLACES[0];
try { const p = JSON.parse(localStorage.getItem('metaverse.place') || 'null'); if (p && isFinite(p.lat) && isFinite(p.lng)) start = p; } catch (_){}
setPlace(start);
trackPresence(() => ({ state: 'game', place: '메타버셜 월드' }));
requestAnimationFrame(frame);
