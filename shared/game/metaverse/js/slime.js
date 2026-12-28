/*
 * 메타버셜 월드의 캐릭터 — 동그란 슬라임 (사용자 요청).
 *
 * 몸은 젤리처럼: 색은 진하고 탁하게(불투명한 빛깔), 그 너머의 배경은 **뿌옇게 흐려 비친다** (사용자 요청 —
 * '캐릭터 색상은 불투명하고 캐릭터 뒤로 비치는 배경은 블러처리되어 보여'). three 의 MeshPhysicalMaterial
 * 투과(transmission)에 거칠기(roughness)를 주면 뒤의 장면을 흐린 채로 굴절해 보여 준다 — 젖빛 유리 같은 몸.
 * 눈 · 볼 · 반짝이는 겉빛은 불투명하다.
 *
 * 움직임: 걸으면 통통 튀며 납작 · 길쭉해지고(찌그러짐), 서 있으면 숨 쉬듯 출렁인다. 뛰면 길쭉하게 솟았다 내려앉으며 납작.
 */
import * as THREE from 'three';

export const R = 0.55;              // 몸 반지름 (m)

export function createSlime(color = '#8FE3CF'){
  const group = new THREE.Group();     // 자리 · 방향 (바깥에서 옮긴다)
  const body = new THREE.Group();      // 찌그러짐 · 통통 (안에서만)
  group.add(body);

  const mat = new THREE.MeshPhysicalMaterial({
    color, roughness: 0.42, metalness: 0,
    transmission: 0.62, thickness: 1.1, ior: 1.33,       // 뒤가 흐리게 비친다
    attenuationColor: new THREE.Color(color), attenuationDistance: 1.6,   // 빛깔이 짙게 남는다
    clearcoat: 1, clearcoatRoughness: 0.12,              // 겉은 반들반들
    sheen: 0.4, sheenColor: new THREE.Color('#FFFFFF')
  });
  // 아래가 살짝 퍼진 물방울 — 공을 눌러 아래쪽을 넓힌다
  const g = new THREE.SphereGeometry(R, 40, 28);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++){
    const y = p.getY(i), t = (R - y) / (2 * R);           // 0 위 · 1 아래
    const s = 1 + 0.14 * t * t;
    p.setX(i, p.getX(i) * s); p.setZ(i, p.getZ(i) * s);
    if (y < -R * 0.55) p.setY(i, -R * 0.55 + (y + R * 0.55) * 0.35);   // 바닥은 납작하게
  }
  g.computeVertexNormals();
  const blob = new THREE.Mesh(g, mat);
  blob.position.y = R * 0.72;
  body.add(blob);

  // 얼굴 (불투명) — 앞은 +Z
  const ink = new THREE.MeshBasicMaterial({ color: '#2B2A3A' });
  const shine = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
  const blush = new THREE.MeshBasicMaterial({ color: '#FF9FB8', transparent: true, opacity: 0.75 });
  const face = new THREE.Group();
  face.position.set(0, R * 0.82, 0);
  body.add(face);
  const eyes = [];
  for (const sx of [-1, 1]){
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), ink);
    e.scale.set(0.85, 1.15, 0.5);
    e.position.set(sx * 0.17, 0.04, R * 0.93);
    face.add(e); eyes.push(e);
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), shine);
    s.position.set(sx * 0.17 + 0.022, 0.08, R * 0.93 + 0.035);
    face.add(s);
    const c = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), blush);
    c.position.set(sx * 0.3, -0.06, R * 0.97);
    c.rotation.y = sx * 0.5;
    c.scale.y = 0.6;
    face.add(c);
  }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.012, 6, 14, Math.PI), ink);
  mouth.rotation.z = Math.PI;
  mouth.position.set(0, -0.06, R * 1.05);
  face.add(mouth);
  // 머리 위 반짝 (겉빛)
  const hl = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.85 }));
  hl.scale.set(1.4, 0.6, 0.9);
  hl.position.set(-0.18, R * 1.18, 0.18);
  body.add(hl);

  // 발밑 그림자 (땅에 남는다)
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(R * 1.05, 28),
    new THREE.MeshBasicMaterial({ color: '#4A4F6A', transparent: true, opacity: 0.22, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.renderOrder = 9;      // 땅 위 평면(횡단보도 8.5)보다 뒤, 건물(10)보다 앞
  group.add(shadow);

  let t = 0, hop = 0, blinkAt = 2, land = 0, wasAir = false;
  /** speed 0~1 (걷는 빠르기), y 공중 높이 */
  function update(dt, speed, y){
    t += dt;
    const air = y > 0.02;
    if (wasAir && !air) land = 1;          // 내려앉는 순간 — 납작
    wasAir = air;
    land = Math.max(0, land - dt * 4);
    let sq;                                 // + 납작, − 길쭉
    if (air) sq = -0.16;
    else if (speed > 0.05){
      hop += dt * (6 + speed * 5);
      const k = Math.abs(Math.sin(hop));
      body.position.y = k * 0.22 * speed;   // 통통
      sq = (1 - k) * 0.22 * speed - k * 0.08 * speed;
    } else {
      hop = 0;
      body.position.y += (0 - body.position.y) * Math.min(1, dt * 10);
      sq = Math.sin(t * 2.4) * 0.035;       // 숨 쉬기
    }
    sq += land * 0.28;
    body.scale.set(1 + sq * 0.6, 1 - sq, 1 + sq * 0.6);
    // 깜빡
    blinkAt -= dt;
    const shut = blinkAt < 0.12 && blinkAt > 0;
    if (blinkAt < 0) blinkAt = 2 + Math.random() * 3;
    for (const e of eyes) e.scale.y = shut ? 0.15 : 1.15;
    // 그림자: 높이 뜨면 작고 옅게
    shadow.position.y = 0.13 - y;
    const f = Math.max(0.4, 1 - y * 0.4);
    shadow.scale.setScalar(f);
    shadow.material.opacity = 0.22 * f;
  }
  return { group, update, mat };
}
