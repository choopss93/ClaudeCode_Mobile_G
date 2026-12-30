/*
 * 하늘 — 해 · 달 · 별을 실제 자리에 (사용자 요청: '해 뜨고 지는 것을 실제 한국 시간으로, 달 뜨는 것도 실시간으로').
 * 시각은 서버 시계(serverNow), 자리는 지금 장소의 위도 · 경도. 해 · 달의 고도 · 방위는 천문 근사식으로 (몇 분 · 1° 안쪽 — 눈으로는 같다).
 * 하늘색 · 빛 세기 · 밤의 정도(night)를 돌려주고, main.js 가 가로등 · 땅 색(city.js 의 setNight)에 쓴다.
 * 세상 방향: 북 = −Z, 동 = +X, 위 = +Y.
 */
import * as THREE from 'three';

const RAD = Math.PI / 180;
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 해 · 달의 고도 · 방위 (라디안, 방위는 북에서 동쪽으로) + 달이 얼마나 찼나 (0~1) */
export function astro(ms, lat, lng){
  const d = ms / 86400000 + 2440587.5 - 2451545.0;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const gmst = (280.46061837 + 360.98564736629 * d) * RAD;
  const toHor = (ra, dec) => {
    const H = gmst + lng * RAD - ra, f = lat * RAD;
    const alt = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H));
    const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(f) - Math.sin(f) * Math.cos(H));
    return { alt, az: (az + 2 * Math.PI) % (2 * Math.PI) };
  };
  // 해
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const sl = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD;
  const sun = toHor(Math.atan2(Math.cos(e) * Math.sin(sl), Math.cos(sl)), Math.asin(Math.sin(e) * Math.sin(sl)));
  // 달 (주된 흔들림 몇 개만)
  const L = (218.316 + 13.176396 * d) * RAD, M = (134.963 + 13.064993 * d) * RAD, F = (93.272 + 13.229350 * d) * RAD;
  const D = (297.850 + 12.190749 * d) * RAD, Ms = g;
  const lon = L + (6.289 * Math.sin(M) - 1.274 * Math.sin(M - 2 * D) + 0.658 * Math.sin(2 * D) - 0.186 * Math.sin(Ms) - 0.059 * Math.sin(2 * M - 2 * D)) * RAD;
  const la = (5.128 * Math.sin(F)) * RAD;
  const ra = Math.atan2(Math.sin(lon) * Math.cos(e) - Math.tan(la) * Math.sin(e), Math.cos(lon));
  const dec = Math.asin(Math.sin(la) * Math.cos(e) + Math.cos(la) * Math.sin(e) * Math.sin(lon));
  const moon = toHor(ra, dec);
  // 시차(달이 가까워 지평선 쪽에서 1° 쯤 낮아 보인다)
  moon.alt -= 0.95 * RAD * Math.cos(moon.alt);
  const elong = Math.acos(Math.cos(la) * Math.cos(lon - sl));
  const lit = (1 - Math.cos(elong)) / 2;
  const waxing = Math.sin(lon - sl) > 0;
  return { sun, moon, lit, waxing };
}
export const dirOf = ({ alt, az }) => new THREE.Vector3(Math.cos(alt) * Math.sin(az), Math.sin(alt), -Math.cos(alt) * Math.cos(az));

/* 하늘색 — 낮 · 노을(노란빛 금색) · 밤 */
const DAY = new THREE.Color('#CFE7FA'), GOLD = new THREE.Color('#F7D58E'), DUSK = new THREE.Color('#8E96C8'), NIGHT = new THREE.Color('#1E2748');

function glowTex(inner, outer){
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner); gr.addColorStop(0.32, inner); gr.addColorStop(0.42, outer); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** 달 그림 — 찬 정도(lit)만큼 오른쪽이 밝다 (스프라이트를 돌려 해 쪽을 보게 한다) */
function moonTex(){
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  let last = -1;
  t.paint = lit => {
    const k = Math.round(lit * 60) / 60; if (k === last) return; last = k;
    const x = c.getContext('2d'); x.clearRect(0, 0, 128, 128);
    const gr = x.createRadialGradient(64, 64, 20, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,248,220,.35)'); gr.addColorStop(1, 'rgba(255,248,220,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
    const R = 26;
    x.fillStyle = 'rgba(120,130,170,.55)'; x.beginPath(); x.arc(64, 64, R, 0, Math.PI * 2); x.fill();      // 어두운 쪽 (희미하게)
    // 밝은 쪽: 오른쪽 반원 + 가운데 타원 (lit 0.5 에서 반달)
    x.fillStyle = '#FFF6D8'; x.beginPath();
    x.arc(64, 64, R, -Math.PI / 2, Math.PI / 2, false);
    const w = R * Math.abs(1 - 2 * k);
    x.ellipse(64, 64, w, R, 0, Math.PI / 2, -Math.PI / 2, k < 0.5);
    x.fill();
    x.fillStyle = 'rgba(200,190,160,.35)';       // 얼룩
    for (const [a, b, r] of [[56, 56, 5], [70, 70, 4], [60, 74, 3], [72, 54, 3]]){ x.beginPath(); x.arc(a, b, r, 0, Math.PI * 2); x.fill(); }
    t.needsUpdate = true;
  };
  return t;
}

export function createSky(scene){
  const sunSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('#FFF3C4', 'rgba(255,214,120,.45)'), fog: false, depthWrite: false, transparent: true }));
  sunSp.scale.setScalar(90); sunSp.renderOrder = -2;
  const mt = moonTex();
  const moonSp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mt, fog: false, depthWrite: false, transparent: true }));
  moonSp.scale.setScalar(70); moonSp.renderOrder = -2;
  // 별 — 하늘 반구에 고정 씨앗으로 뿌린다
  const N = 700, sp = new Float32Array(N * 3);
  let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++){
    const y = 0.05 + rnd() * 0.95, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    sp[i * 3] = Math.cos(a) * r * 650; sp[i * 3 + 1] = y * 650; sp[i * 3 + 2] = Math.sin(a) * r * 650;
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#FFFFFF', size: 2.2, sizeAttenuation: false, fog: false, transparent: true, depthWrite: false }));
  stars.renderOrder = -3;
  scene.add(sunSp, moonSp, stars);
  const sky = new THREE.Color(), tmp = new THREE.Color(), v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();

  /** ms 시각 · 위경도 → 하늘을 바꾸고 { sky, day, night, sunDir, moonDir, moonUp, sunAlt } */
  function update(ms, lat, lng, camera){
    const A = astro(ms, lat, lng), alt = A.sun.alt / RAD;
    const day = sm(-6, 8, alt), night = 1 - sm(-9, 2, alt);
    const tw = Math.exp(-(((alt - 1) / 6) ** 2));       // 해가 지평선 가까울 때 금빛
    sky.copy(NIGHT).lerp(DUSK, sm(-12, -3, alt)).lerp(DAY, day);
    sky.lerp(GOLD, tw * 0.55 * (alt > -4 ? 1 : 0.4));
    const sunDir = dirOf(A.sun), moonDir = dirOf(A.moon);
    sunSp.position.copy(camera.position).addScaledVector(sunDir, 700);
    sunSp.visible = alt > -3;
    tmp.set('#FFF3C4').lerp(new THREE.Color('#FFB866'), tw); sunSp.material.color.copy(tmp);
    const mAlt = A.moon.alt / RAD, moonUp = sm(-2, 3, mAlt);
    moonSp.position.copy(camera.position).addScaledVector(moonDir, 700);
    moonSp.visible = mAlt > -3;
    mt.paint(A.lit);
    moonSp.material.opacity = 0.35 + 0.65 * (1 - day * 0.7);
    // 밝은 쪽이 해를 보게 — 화면에서 달 → 해 방향
    a.copy(moonSp.position).project(camera); b.copy(camera.position).addScaledVector(sunDir, 700).project(camera);
    let ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (a.z > 1 || b.z > 1) ang = A.waxing ? 0 : Math.PI;      // 뒤에 있으면 대충
    moonSp.material.rotation = ang;
    stars.position.copy(camera.position);
    stars.material.opacity = night * 0.9;
    stars.visible = night > 0.02;
    return { sky, day, night, sunDir, moonDir, moonUp, sunAlt: alt, lit: A.lit };
  }
  return { update };
}
