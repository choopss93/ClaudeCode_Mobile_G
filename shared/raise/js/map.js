/*
 * 레이즈 — 산책 지도 (사용자 요청: "산책하는 페이지에서 실시간 위치를 기반으로 지도, 건물 · 도로 · 공원 정도")
 *
 * 자료는 OpenStreetMap — 서버(raise.js 의 `walkMap`)가 Overpass 에서 칸(가로 0.003° × 세로 0.0025°)씩 받아 그대로 넘기고, 여기서 풀어
 * 우리 그림체로 캔버스에 그린다: 바닥 · 공원(풀빛) · 물(하늘빛) · 도로(흰 길, 큰길은 넓게, 산책로는 점선) · 건물(연보라 블록 + 그림자).
 * 위가 북쪽, 가운데가 나. 누르면 넓게 · 좁게 (120 · 200 · 350m). 이용 조건대로 '© OpenStreetMap' 을 늘 적는다.
 * 매 프레임 그리지 않고 자리가 바뀌거나 칸이 들어올 때 · 크기가 바뀔 때만 그린다.
 */
const LAT = 0.0025, LNG = 0.003;
const ZOOMS = [200, 350, 120];
const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link']);
const PATHS = new Set(['footway', 'path', 'cycleway', 'pedestrian', 'steps', 'track', 'bridleway', 'corridor']);
const PARK = { leisure: /^(park|garden|playground|pitch|nature_reserve)$/, landuse: /^(grass|forest|recreation_ground|meadow|village_green|cemetery)$/, natural: /^(wood|scrub|grassland)$/ };

export function createWalkMap(cv, api){
  const ctx = cv.getContext('2d');
  const cells = new Map();          // 'i_j' → { st: 'load' | 'ok' | 'err', at }
  const seen = new Set();           // 칸 경계에 걸친 길은 두 칸에 다 온다 — 한 번만
  const F = { park: [], water: [], river: [], bld: [], road: [[], [], []] };
  let pos = null, acc = 0, o = null, zi = 0, busy = false, W = 0, H = 0, dpr = 1, raf = 0, nFeat = 0;

  const toXY = (lat, lng) => [(lng - o.lng) * o.kx, (o.lat - lat) * 110540];
  function poly(g){
    const a = new Float32Array(g.length * 2);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let k = 0; k < g.length; k++){
      const p = g[k]; if (!p) continue;
      const [x, y] = toXY(p.lat, p.lon);
      a[k * 2] = x; a[k * 2 + 1] = y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return { a, b: [x0, y0, x1, y1] };
  }
  function eat(json){
    for (const el of (json && json.elements) || []){
      if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2 || seen.has(el.id)) continue;
      seen.add(el.id);
      const t = el.tags || {};
      let to = null, f = null;
      if (t.building && t.building !== 'no') to = F.bld;
      else if (t.highway){
        if (t.area === 'yes') continue;
        to = F.road[MAJOR.has(t.highway) ? 0 : PATHS.has(t.highway) ? 2 : 1];
      }
      else if (t.waterway){ to = F.river; f = /river|canal/.test(t.waterway) ? 7 : 2.5; }
      else if (t.natural === 'water' || t.landuse === 'reservoir') to = F.water;
      else if (Object.keys(PARK).some(k => t[k] && PARK[k].test(t[k]))) to = F.park;
      if (!to) continue;
      const p = poly(el.geometry); p.w = f;
      to.push(p); nFeat++;
    }
  }
  async function load(){
    if (busy || !pos) return;
    const r = ZOOMS[zi] * 1.25 + 60, dLat = r / 110540, dLng = r / o.kx;
    const want = [];
    for (let i = Math.floor((pos.lat - dLat) / LAT); i <= Math.floor((pos.lat + dLat) / LAT); i++)
      for (let j = Math.floor((pos.lng - dLng) / LNG); j <= Math.floor((pos.lng + dLng) / LNG); j++){
        const k = i + '_' + j, c = cells.get(k);
        if (!c || (c.st === 'err' && performance.now() - c.at > 30000)) want.push({ i, j, k, d: Math.hypot((i + .5) * LAT - pos.lat, ((j + .5) * LNG - pos.lng) * 0.8) });
      }
    if (!want.length) return;
    want.sort((a, b) => a.d - b.d);            // 가까운 칸부터
    const w = want[0];
    busy = true; cells.set(w.k, { st: 'load', at: performance.now() }); draw();
    const res = await api('map', { i: w.i, j: w.j });
    busy = false;
    if (res.status === 200 && res.data && res.data.elements){ eat(res.data); cells.set(w.k, { st: 'ok', at: performance.now() }); draw(); }
    else cells.set(w.k, { st: 'err', at: performance.now() });
    if (want.length > 1 || res.status !== 200) setTimeout(load, res.status === 200 ? 50 : 3000);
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
    const a = p.a;
    ctx.moveTo(a[0], a[1]);
    for (let k = 2; k < a.length; k += 2) ctx.lineTo(a[k], a[k + 1]);
    if (close) ctx.closePath();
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
    ctx.setLineDash([px(4), px(4)]); ctx.strokeStyle = '#D7C6EA'; ctx.lineWidth = px(1.6); ctx.stroke(); ctx.setLineDash([]);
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
    ctx.fillText('N', W / 2, H / 2 - D / 2 + D * 0.07);
    ctx.fillText(`© OpenStreetMap · ${R * 2 >= 1000 ? (R / 500).toFixed(1) + 'km' : R * 2 + 'm'}`, W / 2, H / 2 + D / 2 - D * 0.07);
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
