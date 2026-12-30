/*
 * 신호등 (사용자 요청 — '신호등도 만들고') — 큰길 교차로의 횡단보도 앞에 차량 신호(가로 셋), 횡단보도 양끝에 보행 신호(세로 둘).
 * 지도 자료에는 신호 위치 · 주기가 없다. 그래서 자리는 횡단보도에서, 주기는 규칙으로 정한다 (실제 교차로의 신호 시간이 아니다):
 *   한 바퀴 100초 — 한 축 50초(초록 45 · 노랑 3 · 모두 빨강 2), 이어서 다른 축 50초. 보행 신호는 그 길의 차가 멈춘 동안.
 * 서버 시각으로만 정하므로 누구에게나 같은 때 같은 불이다. 교차로마다 시작이 조금씩 다르다 (off — 지도 위 자리에서 뽑는다).
 */
import * as THREE from 'three';

const HALF = 50, GREEN = 45, YELLOW = 3;
/** 차량 신호: 0 빨강 · 1 노랑 · 2 초록 */
export function carState(sec, off, axis){
  const t = (((sec + off - axis * HALF) % (HALF * 2)) + HALF * 2) % (HALF * 2);
  return t < GREEN ? 2 : t < GREEN + YELLOW ? 1 : 0;
}
/** 보행 신호: 0 빨강 · 1 초록 · 2 깜빡이는 초록 (axis — 건너는 길의 축. 그 길이 빨간불일 때 건넌다) */
export function walkState(sec, off, axis){
  const t = (((sec + off - (1 - axis) * HALF) % (HALF * 2)) + HALF * 2) % (HALF * 2);
  return t < 1 || t > GREEN - 2 ? 0 : t < 28 ? 1 : 2;
}

const lam = c => new THREE.MeshLambertMaterial({ color: c });
const M = { pole: lam('#C4C8DA'), box: lam('#4B4F66'), lens: new THREE.MeshBasicMaterial({ color: '#FFFFFF' }) };
const G = { pole: new THREE.CylinderGeometry(0.08, 0.1, 1, 7).translate(0, 0.5, 0), box: new THREE.BoxGeometry(1, 1, 1), lens: new THREE.CircleGeometry(1, 14) };
const COL = { r: new THREE.Color('#FF5A5F'), y: new THREE.Color('#FFC93C'), g: new THREE.Color('#2FD48A'), off: new THREE.Color('#2C2F3E') };

/** list: [{ x, z(횡단보도 가운데), tx, tz(교차로에서 멀어지는 쪽), wd, car(들어오는 차가 있나), oneway, axis, off }] → { group, tick, posts } */
export function buildSignals(list, hAt, ok = () => true){
  // 기둥이 차도 위에 서게 되면(갈림길 · 비스듬한 교차로) 바깥으로 조금씩 물린다. 3m 를 물려도 차도면 세우지 않는다
  const place = (x, z, dx, dz) => { for (const m of [0, 0.7, 1.4, 2.2, 3]) if (ok(x + dx * m, z + dz * m)) return [x + dx * m, z + dz * m, m]; return null; };
  const poles = [], boxes = [], lenses = [], tags = [], posts = [];
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), k = new THREE.Vector3();
  const mat = (x, y, z, ry, sx, sy, sz) => new THREE.Matrix4().compose(v.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), k.set(sx, sy, sz));
  for (const s of list){
    const ax = -s.tz, az = s.tx;           // 길을 가로지르는 쪽 (들어오는 차의 왼쪽이 +)
    const cp = s.car && place(s.x + s.tx * 3 - ax * (s.wd / 2 + 0.6), s.z + s.tz * 3 - az * (s.wd / 2 + 0.6), -ax, -az);
    if (cp){
      const [px, pz, m] = cp, y = hAt(px, pz), ry = Math.atan2(s.tx, s.tz);
      const arm = Math.min(5.5, s.wd * (s.oneway ? 0.5 : 0.28)) + 0.6 + m;
      poles.push(mat(px, y - 0.2, pz, 0, 1.2, 6.3, 1.2)); posts.push([px, pz]);
      boxes.push(mat(px + ax * arm / 2, y + 6, pz + az * arm / 2, ry, arm, 0.1, 0.1));
      const hx = px + ax * arm, hz = pz + az * arm;
      boxes.push(mat(hx, y + 5.7, hz, ry, 1.65, 0.56, 0.3));
      for (let i = 0; i < 3; i++){       // 운전자가 볼 때 왼쪽부터 빨강 · 노랑 · 초록
        const o = (1 - i) * 0.5;
        lenses.push(mat(hx + ax * o + s.tx * 0.16, y + 5.7, hz + az * o + s.tz * 0.16, ry, 0.2, 0.2, 0.2)); tags.push([0, i, s.off, s.axis]);
      }
    }
    for (const d of [1, -1]){
      const pp = place(s.x + s.tx * 2 + ax * d * (s.wd / 2 + 0.5), s.z + s.tz * 2 + az * d * (s.wd / 2 + 0.5), ax * d, az * d); if (!pp) continue;
      const [px, pz] = pp, y = hAt(px, pz), nx = -ax * d, nz = -az * d, ry = Math.atan2(nx, nz);
      poles.push(mat(px, y - 0.2, pz, 0, 0.8, 3.2, 0.8)); posts.push([px, pz]);
      boxes.push(mat(px + nx * 0.18, y + 2.6, pz + nz * 0.18, ry, 0.42, 0.86, 0.24));
      for (let i = 0; i < 2; i++){ lenses.push(mat(px + nx * 0.31, y + 2.8 - i * 0.4, pz + nz * 0.31, ry, 0.15, 0.15, 0.15)); tags.push([1, i, s.off, s.axis]); }
    }
  }
  const group = new THREE.Group();
  const inst = (g, m, a) => { const o = new THREE.InstancedMesh(g, m, a.length); a.forEach((x, i) => o.setMatrixAt(i, x)); o.userData.shared = true; o.renderOrder = 10; o.computeBoundingSphere(); group.add(o); return o; };
  if (!lenses.length) return { group, tick(){}, posts };
  inst(G.pole, M.pole, poles); inst(G.box, M.box, boxes);
  const L = inst(G.lens, M.lens, lenses), was = new Int8Array(lenses.length).fill(-1);
  function tick(sec){
    const blink = (sec * 2 | 0) % 2; let ch = false;
    for (let i = 0; i < tags.length; i++){
      const [kind, n, off, axis] = tags[i]; let on, c;
      if (!kind){ on = carState(sec, off, axis) === n; c = n === 0 ? COL.r : n === 1 ? COL.y : COL.g; }
      else { const w = walkState(sec, off, axis); on = n === 0 ? w === 0 : w === 1 || (w === 2 && blink === 1); c = n === 0 ? COL.r : COL.g; }
      if (was[i] === +on) continue;
      was[i] = +on; L.setColorAt(i, on ? c : COL.off); ch = true;
    }
    if (ch) L.instanceColor.needsUpdate = true;
  }
  tick(0);
  return { group, tick, posts };
}
