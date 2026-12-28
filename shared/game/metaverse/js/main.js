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
import { buildTile, createBlocker, tileOf } from './city.js?v=m1';
import { createSlime, R } from './slime.js?v=m1';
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
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 140, 460);
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, 900);
// three r155+ 의 빛 세기는 예전의 π 배 기준 — 건물 벽이 잿빛으로 가라앉지 않게 넉넉히
scene.add(new THREE.HemisphereLight('#FFFFFF', '#EADFD2', 2.6));
const sun = new THREE.DirectionalLight('#FFF6E8', 2.2);
sun.position.set(-0.5, 1, 0.35);
scene.add(sun);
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

function clearTiles(){
  for (const [k, t] of tiles){ if (t.group){ scene.remove(t.group); t.group.traverse(o => o.geometry && o.geometry.dispose()); } blocker.drop(k); }
  tiles.clear();
}
function setPlace(p){
  placeTag++;
  clearTiles();
  origin = { lat: p.lat, lng: p.lng, kx: 111320 * Math.cos(p.lat * Math.PI / 180) };
  me.x = 0; me.z = 0; me.y = 0; me.vy = 0;
  needFree = true;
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
      if (t.group){ scene.remove(t.group); t.group.traverse(o => o.geometry && o.geometry.dispose()); }
      blocker.drop(k); tiles.delete(k);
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
      let built;
      try { built = buildTile(buf, w.x, w.y, toXY); } catch (e){ console.warn('tile', e); throw Object.assign(e, { built: true }); }
      scene.add(built.group);
      blocker.add(built.blds, w.k);
      tiles.set(w.k, { st: 'ok', at: performance.now(), group: built.group });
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
/** 시작 자리 — 둘레 5m 가 트인 가장 가까운 자리로 (건물 틈에 끼면 카메라가 바짝 붙어 아무것도 안 보인다) */
function freeSpot(){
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

/* ─── 매 프레임 ─── */
let last = performance.now(), loadAt = 0, camDist = 7;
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
    if (!blocker.blocked(nx, nz, R)){ me.x = nx; me.z = nz; }
    else if (!blocker.blocked(nx, me.z, R)) me.x = nx;
    else if (!blocker.blocked(me.x, nz, R)) me.z = nz;
    const want = Math.atan2(vx, vz);
    let d = want - me.face; d = Math.atan2(Math.sin(d), Math.cos(d));
    me.face += d * Math.min(1, dt * 10);
  }
  if (me.y > 0 || me.vy > 0){
    me.vy -= GRAVITY * dt; me.y += me.vy * dt;
    if (me.y <= 0){ me.y = 0; me.vy = 0; }
  }
  slime.group.position.set(me.x, me.y, me.z);
  slime.group.rotation.y = me.face;
  slime.update(dt, me.y > 0 ? 0 : sp, me.y);
  ground.position.set(me.x, 0, me.z);
  // 카메라: 슬라임 뒤 위
  let dist = s.dist * 1.6; const p = s.pitch;
  const tx = me.x, ty = me.y * 0.5 + 0.7, tz = me.z;
  // 카메라와 슬라임 사이에 건물이 있으면 그 앞으로 당긴다 (건물 속에 들어가 회색 벽만 보이지 않게)
  const ux = Math.sin(yaw) * Math.cos(p), uy = Math.sin(p), uz = Math.cos(yaw) * Math.cos(p);
  for (let d = 0.8; d <= dist; d += 0.4){
    if (blocker.heightAt(tx + ux * d, tz + uz * d) > ty + uy * d - 0.3){ dist = Math.max(1.2, d - 0.6); break; }
  }
  camDist += (dist - camDist) * Math.min(1, dt * (dist < camDist ? 20 : 3));   // 당길 때는 바로, 물러날 때는 천천히
  dist = camDist;
  camera.position.set(tx + Math.sin(yaw) * Math.cos(p) * dist, ty + Math.sin(p) * dist, tz + Math.cos(yaw) * Math.cos(p) * dist);
  camera.lookAt(tx, ty, tz);
  if (now - loadAt > 700){ loadAt = now; load(); }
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
