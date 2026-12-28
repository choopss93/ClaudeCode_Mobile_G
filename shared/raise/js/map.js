/*
 * 레이즈 — 산책 지도 (사용자 요청: "산책하는 페이지에서 실시간 위치를 기반으로 지도, 건물 · 도로 · 공원 정도")
 *
 * 자료는 OpenStreetMap — OpenFreeMap 의 벡터 타일(Mapbox Vector Tile, OpenMapTiles 꼴, z14 한 장 약 2km)을 서버(raise.js 의 `walkMap`)가
 * 받아 두었다가 바이트 그대로 넘기고, 여기서 풀어(`readTile` — 작은 protobuf 읽개) 우리 그림체로 캔버스에 그린다:
 * 바닥 · 공원(풀빛) · 물(하늘빛) · 도로(흰 길, 큰길은 넓게, 보행로는 옅은 실선) · 건물(연보라 블록 + 그림자).
 * 위가 북쪽, 가운데가 나. 누르면 넓게 · 좁게 (400 · 700 · 220m). 이용 조건대로 '© OpenFreeMap · OpenStreetMap' 을 늘 적는다.
 * 매 프레임 그리지 않고 자리가 바뀌거나 타일이 들어올 때 · 크기가 바뀔 때만 그린다.
 */
const Z = 14, N = 1 << Z;
const ZOOMS = [400, 700, 220];   // 반지름 m — 처음엔 넓게 (사용자 요청 — '범위를 넓혀 더 많이')
const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const PATHS = new Set(['path', 'track']);
const SKIP = new Set(['rail', 'transit', 'ferry', 'aerialway', 'raceway', 'pier', 'bridge']);
const GREEN_LC = new Set(['grass', 'wood', 'forest', 'park', 'meadow', 'scrub', 'wetland']);
const GREEN_LU = new Set(['pitch', 'playground', 'cemetery', 'stadium', 'garden']);

/* ─── Mapbox Vector Tile 읽개 — 쓰는 만큼만 (층 이름 · 열쇠 · 값 · 꼴 · 모양) ─── */
function reader(u8){
  let p = 0;
  const varint = () => { let r = 0, m = 1, b; do { b = u8[p++]; r += (b & 0x7f) * m; m *= 128; } while (b & 0x80); return r; };
  const skip = w => { if (w === 0) varint(); else if (w === 1) p += 8; else if (w === 2){ const l = varint(); p += l; } else if (w === 5) p += 4; else throw new Error('wire ' + w); };
  const str = l => new TextDecoder().decode(u8.subarray(p, p += l));
  return { get p(){ return p; }, set p(v){ p = v; }, varint, skip, str, u8 };
}
function packed(R, end){ const a = []; while (R.p < end) a.push(R.varint()); return a; }
function readValue(R, end){
  let v = null;
  while (R.p < end){
    const t = R.varint(), f = t >> 3, w = t & 7;
    if (f === 1 && w === 2) v = R.str(R.varint());
    else if (f === 2 && w === 5){ v = new DataView(R.u8.buffer, R.u8.byteOffset + R.p, 4).getFloat32(0, true); R.p += 4; }
    else if (f === 3 && w === 1){ v = new DataView(R.u8.buffer, R.u8.byteOffset + R.p, 8).getFloat64(0, true); R.p += 8; }
    else if ((f === 4 || f === 5) && w === 0) v = R.varint();
    else if (f === 6 && w === 0){ const n = R.varint(); v = (n % 2) ? -(n + 1) / 2 : n / 2; }
    else if (f === 7 && w === 0) v = !!R.varint();
    else R.skip(w);
  }
  return v;
}
/** 층 이름 → { extent, feats: [{ type, tags, geom }] } — 필요한 층만 푼다 */
export function readTile(buf, want){
  const R = reader(new Uint8Array(buf)), out = {};
  while (R.p < R.u8.length){
    const t = R.varint();
    if ((t >> 3) !== 3 || (t & 7) !== 2){ R.skip(t & 7); continue; }
    const end = R.varint() + R.p;
    let name = '', extent = 4096; const keys = [], vals = [], raw = [];
    while (R.p < end){
      const t2 = R.varint(), f = t2 >> 3, w = t2 & 7;
      if (f === 1 && w === 2) name = R.str(R.varint());
      else if (f === 2 && w === 2){ const l = R.varint(); raw.push([R.p, R.p + l]); R.p += l; }
      else if (f === 3 && w === 2) keys.push(R.str(R.varint()));
      else if (f === 4 && w === 2){ const l = R.varint(); vals.push(readValue(R, R.p + l)); }
      else if (f === 5 && w === 0) extent = R.varint();
      else R.skip(w);
    }
    if (want && !want.has(name)) { R.p = end; continue; }
    const feats = [];
    for (const [a, b] of raw){
      R.p = a; let type = 0, tags = {}, geom = null;
      while (R.p < b){
        const t3 = R.varint(), f = t3 >> 3, w = t3 & 7;
        if (f === 2 && w === 2){ const l = R.varint(), tg = packed(R, R.p + l); for (let i = 0; i + 1 < tg.length; i += 2) tags[keys[tg[i]]] = vals[tg[i + 1]]; }
        else if (f === 3 && w === 0) type = R.varint();
        else if (f === 4 && w === 2){ const l = R.varint(); geom = packed(R, R.p + l); }
        else R.skip(w);
      }
      if (geom) feats.push({ type, tags, geom });
    }
    out[name] = { extent, feats };
    R.p = end;
  }
  return out;
}
/** 모양 명령 → 고리(선)들 [[x, y, x, y …], …] (타일 좌표) */
export function rings(geom){   // 메타버셜 월드(shared/game/metaverse)도 쓴다
  const out = []; let cur = null, x = 0, y = 0;
  for (let i = 0; i < geom.length;){
    const c = geom[i++], cmd = c & 7, n = c >> 3;
    if (cmd === 7){ if (cur && cur.length >= 2) cur.push(cur[0], cur[1]); continue; }
    for (let k = 0; k < n; k++){
      const dx = geom[i++], dy = geom[i++];
      x += (dx >>> 1) ^ -(dx & 1); y += (dy >>> 1) ^ -(dy & 1);
      if (cmd === 1){ cur = [x, y]; out.push(cur); } else if (cur) cur.push(x, y);
    }
  }
  return out;
}

export function createWalkMap(cv){
  const ctx = cv.getContext('2d');
  const cells = new Map();          // 'x_y' (z14 타일) → { st: 'load' | 'ok' | 'err', at }
  const F = { park: [], water: [], river: [], bld: [], road: [[], [], []] };
  let pos = null, acc = 0, o = null, zi = 0, busy = false, W = 0, H = 0, dpr = 1, raf = 0, nFeat = 0;

  const toXY = (lat, lng) => [(lng - o.lng) * o.kx, (o.lat - lat) * 110540];
  const tileOf = (lat, lng) => [Math.floor((lng + 180) / 360 * N), Math.floor((1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * N)];
  function eat(buf, tx, ty){
    const L = readTile(buf, new Set(['building', 'transportation', 'park', 'landcover', 'landuse', 'water', 'waterway']));
    for (const name in L){
      const { extent, feats } = L[name];
      for (const ft of feats){
        const g = ft.tags, cls = g.class;
        let to = null, w = 0, area = ft.type === 3;
        if (name === 'building' && area) to = F.bld;
        else if (name === 'transportation' && ft.type === 2){
          if (SKIP.has(cls) || g.brunnel === 'tunnel') continue;
          to = F.road[MAJOR.has(cls) ? 0 : PATHS.has(cls) ? 2 : 1];
        }
        else if (name === 'water' && area) to = F.water;
        else if (name === 'waterway' && ft.type === 2){ to = F.river; w = /river|canal/.test(cls) ? 7 : 2.5; }
        else if (area && (name === 'park' || (name === 'landcover' && GREEN_LC.has(cls)) || (name === 'landuse' && GREEN_LU.has(cls)))) to = F.park;
        if (!to) continue;
        const parts = rings(ft.geom);
        if (area){ to.push(proj(parts, extent, tx, ty, w)); nFeat++; }
        else for (const r of parts){ to.push(proj([r], extent, tx, ty, w)); nFeat++; }
      }
    }
  }
  /** 타일 좌표 고리들 → 미터 (Float32Array 하나에 고리마다 NaN 으로 끊는다) */
  function proj(parts, extent, tx, ty, w){
    let len = 0; for (const r of parts) len += r.length + 2;
    const a = new Float32Array(len);
    let i = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const r of parts){
      for (let k = 0; k < r.length; k += 2){
        const lng = (tx + r[k] / extent) / N * 360 - 180;
        const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + r[k + 1] / extent) / N))) * 180 / Math.PI;
        const [x, y] = toXY(lat, lng);
        a[i++] = x; a[i++] = y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      a[i++] = NaN; a[i++] = NaN;
    }
    return { a, b: [x0, y0, x1, y1], w };
  }
  async function load(){
    if (busy || !pos) return;
    const r = ZOOMS[zi] * 1.3 + 60, dLat = r / 110540, dLng = r / o.kx;
    const [xa, yb] = tileOf(pos.lat - dLat, pos.lng - dLng), [xb, ya] = tileOf(pos.lat + dLat, pos.lng + dLng), [cx, cy] = tileOf(pos.lat, pos.lng);
    const want = [];
    for (let x = xa; x <= xb; x++) for (let y = ya; y <= yb; y++){
      const k = x + '_' + y, c = cells.get(k);
      if (!c || (c.st === 'err' && performance.now() - c.at > 30000)) want.push({ x, y, k, d: Math.abs(x - cx) + Math.abs(y - cy) });
    }
    if (!want.length) return;
    want.sort((a, b) => a.d - b.d);
    const t = want[0];
    busy = true; cells.set(t.k, { st: 'load', at: performance.now() }); draw();
    let ok = false;
    try {
      const res = await fetch('/api/raise/map', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ z: Z, x: t.x, y: t.y }) });
      if (res.ok){ eat(await res.arrayBuffer(), t.x, t.y); ok = true; }
    } catch (e){ console.warn('map', e); }
    busy = false;
    cells.set(t.k, { st: ok ? 'ok' : 'err', at: performance.now() });
    draw();
    if (want.length > 1 || !ok) setTimeout(load, ok ? 30 : 4000);
  }

  function size(){
    const r = cv.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    const w = Math.round(r.width), h = Math.round(r.height);
    if (!w || !h) return false;
    if (w !== W || h !== H){ W = w; H = h; cv.width = w * dpr; cv.height = h * dpr; }
    return true;
  }
  function path(p, close){
    const a = p.a; let start = true;
    for (let k = 0; k < a.length; k += 2){
      const x = a[k];
      if (x !== x){ if (close && !start) ctx.closePath(); start = true; continue; }     // NaN — 고리 끝
      if (start){ ctx.moveTo(x, a[k + 1]); start = false; } else ctx.lineTo(x, a[k + 1]);
    }
  }
  function draw(){ if (!raf) raf = requestAnimationFrame(paint); }
  function paint(){
    raf = 0;
    if (!pos || !size()) return;
    const R = ZOOMS[zi], s = Math.min(W, H) / 2 / R, [cx, cy] = toXY(pos.lat, pos.lng);
    const v = [cx - R * 1.5, cy - R * 1.5, cx + R * 1.5, cy + R * 1.5];
    const inView = p => p.b[2] >= v[0] && p.b[0] <= v[2] && p.b[3] >= v[1] && p.b[1] <= v[3];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.min(W, H) / 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#FBF5EF'; ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-cx, -cy);
    const px = n => n / s;                       // 화면 픽셀 → 미터
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // 공원 · 물
    const area = (list, fill, line) => {
      ctx.beginPath(); for (const p of list) if (inView(p)) path(p, true);
      ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = line; ctx.lineWidth = px(1); ctx.stroke();
    };
    area(F.park, '#CFEFD6', '#B6E2C1');
    area(F.water, '#D3E3FF', '#B9CFF7');
    for (const p of F.river) if (inView(p)){ ctx.beginPath(); path(p); ctx.strokeStyle = '#C6DAFB'; ctx.lineWidth = Math.max(px(2), p.w); ctx.stroke(); }
    // 도로 — 바깥 테두리를 먼저, 흰 길을 위에
    const roads = [[F.road[1], 7, 3], [F.road[0], 13, 5]];
    for (const [list, wm, wp] of roads){
      ctx.beginPath(); for (const p of list) if (inView(p)) path(p);
      ctx.strokeStyle = '#E4D8EE'; ctx.lineWidth = Math.max(px(wp + 2), wm + px(2)); ctx.stroke();
    }
    for (const [list, wm, wp] of roads){
      ctx.beginPath(); for (const p of list) if (inView(p)) path(p);
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = Math.max(px(wp), wm); ctx.stroke();
    }
    ctx.beginPath(); for (const p of F.road[2]) if (inView(p)) path(p);
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = px(1.4); ctx.stroke();   // 보행로(인도 · 산책로) — 옅은 실선 (점선은 차도 곁마다 붙어 어지러웠다)
    // 건물 — 그림자 한 겹 아래로 비껴, 그 위에 블록
    ctx.save(); ctx.translate(px(1.5), px(2.5));
    ctx.beginPath(); for (const p of F.bld) if (inView(p)) path(p, true);
    ctx.fillStyle = 'rgba(110,90,170,.16)'; ctx.fill();
    ctx.restore();
    ctx.beginPath(); for (const p of F.bld) if (inView(p)) path(p, true);
    ctx.fillStyle = '#EADFF7'; ctx.fill(); ctx.strokeStyle = '#D2C1EA'; ctx.lineWidth = px(1); ctx.stroke();
    // 정확도 · 나
    if (acc > 0 && acc < R * 2){ ctx.beginPath(); ctx.arc(cx, cy, acc, 0, Math.PI * 2); ctx.fillStyle = 'rgba(124,199,156,.13)'; ctx.fill(); ctx.strokeStyle = 'rgba(124,199,156,.45)'; ctx.lineWidth = px(1); ctx.stroke(); }
    ctx.restore();
    // 글씨 — 축척 · 북쪽 · 출처
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const D = Math.min(W, H);
    ctx.font = `600 ${Math.max(9, Math.round(D / 34))}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(70,60,110,.55)';
    ctx.fillText('N', W / 2, H / 2 - D / 2 + D * 0.12);   // 가장자리는 흐려지므로 안쪽에
    // 원 아래쪽은 좁으니 두 줄로 — 출처는 이용 조건이라 빼지 않는다
    ctx.fillText(`${R * 2 >= 1000 ? (R / 500).toFixed(1) + 'km' : R * 2 + 'm'}`, W / 2, H / 2 + D / 2 - D * 0.2);
    ctx.fillText('© OpenFreeMap · OSM', W / 2, H / 2 + D / 2 - D * 0.13);
    if (!nFeat){
      const loading = [...cells.values()].some(c => c.st === 'load'), err = [...cells.values()].some(c => c.st === 'err');
      ctx.fillText(loading ? '지도를 불러오는 중…' : err ? '지도를 받지 못했어요 · 잠시 뒤에 다시' : cells.size ? '이 근처는 그릴 것이 없어요' : '', W / 2, H / 2 - D * 0.3);
    }
  }

  new ResizeObserver(draw).observe(cv);
  return {
    /** GPS 자리가 올 때마다 */
    setPos(lat, lng, a){
      if (!o) o = { lat, lng, kx: 111320 * Math.cos(lat * Math.PI / 180) };
      pos = { lat, lng }; acc = a || 0;
      draw(); load();
    },
    has: () => !!pos,
    zoom(){ zi = (zi + 1) % ZOOMS.length; draw(); load(); return ZOOMS[zi]; },
    redraw: draw,
  };
}
