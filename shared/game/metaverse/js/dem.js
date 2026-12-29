/*
 * 고도 (사용자 요청 — '오르막 · 내리막길도 전부, 실제 위치 고도에 맞게' · '현실과 동일한 오르막 내리막').
 *
 * 자료는 **Copernicus DEM GLO-30** (30m, AWS 공개 자료). 처음엔 AWS Terrarium 타일을 썼는데 한국은 90m 급이라
 * 우면산(293m)이 173m 로, 테헤란로의 빌딩 지붕이 100m 언덕으로 나와 실제와 달랐다 (사용자 지적).
 * Copernicus 는 우면산 290m · 매봉산 94m · 강남역 15m — 실제와 맞는다.
 *
 * 자료는 1° 한 장(3600×3600) 안의 1024×1024 조각(약 28km) 단위로 Worker 가 **풀지 않고** 넘겨 준다
 * (POST /api/raise/cop {lat, lng, t} — raise.js 의 walkCop). 여기서 푼다: zlib(deflate) → 줄마다 바이트 누적합 →
 * 바이트 평면(높은 바이트부터) 을 float32 로 다시 모은다 (TIFF 부동소수 예측, predictor 3).
 *
 * 레이더로 잰 겉면(DSM)이라 빌딩 지붕도 섞여 있다 → **열기(opening, 반지름 2칸 ≈ 60m)** 로 좁게 솟은 것(건물)만 깎고,
 * 가우스(1칸)로 편다. 산 · 언덕처럼 넓은 땅 모양은 남는다 (매봉산 94 → 83m, 우면산 281 → 273m).
 *
 * 지도 타일(z14)마다 둘레 10칸을 붙인 조각을 같은 규칙으로 다듬으므로 맞닿은 변의 마디는 양쪽에서 똑같다 (턱 없음).
 * 모든 계산은 1/3600° 전역 격자에서 — 어느 타일에서 다듬어도 같은 자리는 같은 값이다.
 */
const Z = 14, N = 256, M = 10, OPEN_R = 2, SIG = 1, KR = 3, STEP = 3600;
const KER = (() => { const k = []; let s = 0; for (let i = -KR; i <= KR; i++){ const v = Math.exp(-i * i / (2 * SIG * SIG)); k.push(v); s += v; } return k.map(v => v / s); })();
const DISK = (() => { const d = []; for (let j = -OPEN_R; j <= OPEN_R; j++) for (let i = -OPEN_R; i <= OPEN_R; i++) if (i * i + j * j <= OPEN_R * OPEN_R) d.push([i, j]); return d; })();

async function inflate(buf){
  const s = new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/** 부동소수 예측을 되돌린다 — 줄마다 바이트 누적합, 그다음 평면(높은 바이트 먼저) → 작은 끝 float32 */
function unpredict(u8, TW, TH){
  const out = new Float32Array(TW * TH), ob = new Uint8Array(out.buffer), RB = TW * 4;
  for (let y = 0; y < TH; y++){
    const o = y * RB;
    for (let i = 1; i < RB; i++) u8[o + i] = (u8[o + i] + u8[o + i - 1]) & 255;
    for (let x = 0; x < TW; x++){
      const p = (y * TW + x) * 4;
      ob[p] = u8[o + 3 * TW + x]; ob[p + 1] = u8[o + 2 * TW + x]; ob[p + 2] = u8[o + TW + x]; ob[p + 3] = u8[o + x];
    }
  }
  return out;
}

export function createDem(fetchCop){
  const blocks = new Map();   // 'la_ln_t' → Promise<{W,H,TW,TH,d}|null>
  const files = new Map();    // 'la_ln' → {W,H,TW,TH} (첫 조각에서 안다) · null = 바다
  const nodes = new Map();    // 'x_y' → Float32Array(257×257)
  const key = (x, y) => x + '_' + y;

  function getBlock(la, ln, t){
    const k = la + '_' + ln + '_' + t;
    if (!blocks.has(k)){
      blocks.set(k, (async () => {
        for (let a = 0; a < 3; a++){
          try {
            const r = await fetchCop(la, ln, t);
            if (r === null){ files.set(la + '_' + ln, null); return null; }
            const [W, H, TW, TH] = r.dims;
            files.set(la + '_' + ln, { W, H, TW, TH });
            const d = unpredict(await inflate(r.buf), TW, TH);
            for (let i = 0; i < d.length; i++) if (!(d[i] > -500)) d[i] = 0;      // 비어 있는 값
            return { W, H, TW, TH, d };
          } catch (e){ console.warn('dem', e); }
          await new Promise(res => setTimeout(res, 1500 * (a + 1)));
        }
        blocks.delete(k);
        return null;
      })());
      while (blocks.size > 6) blocks.delete(blocks.keys().next().value);      // 가장 오래된 조각부터 (한 조각 4MB)
    }
    return blocks.get(k);
  }
  /** 전역 칸 (I, J) — 가운데의 위도 · 경도가 들어 있는 1° 장과 그 안의 조각 · 자리 */
  function where(I, J, f){
    const lng = (I + 0.5) / STEP - 180, lat = 90 - (J + 0.5) / STEP, la = Math.floor(lat), ln = Math.floor(lng);
    const W = f ? f.W : STEP, H = f ? f.H : STEP, TW = f ? f.TW : 1024, TH = f ? f.TH : 1024;
    const c = Math.min(W - 1, Math.floor((lng - ln) * W)), r = Math.min(H - 1, Math.floor((la + 1 - lat) * H));
    return { la, ln, t: Math.floor(r / TH) * Math.ceil(W / TW) + Math.floor(c / TW), x: c % TW, y: r % TH };
  }

  async function ensure(tx, ty){
    const k = key(tx, ty);
    if (nodes.has(k)) return;
    const n = 1 << Z, lng0 = tx / n * 360 - 180, lng1 = (tx + 1) / n * 360 - 180;
    const lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI, latN = lat(ty), latS = lat(ty + 1);
    const I0 = Math.floor((lng0 + 180) * STEP) - M, I1 = Math.ceil((lng1 + 180) * STEP) + M;
    const J0 = Math.floor((90 - latN) * STEP) - M, J1 = Math.ceil((90 - latS) * STEP) + M;
    const SW = I1 - I0 + 1, SH = J1 - J0 + 1;
    // 쓰는 1° 장의 꼴을 먼저 안다 (네 귀퉁이의 장에서 첫 조각)
    const fk = new Set();
    for (const [I, J] of [[I0, J0], [I1, J0], [I0, J1], [I1, J1]]){ const w = where(I, J); fk.add(w.la + '_' + w.ln + '_' + w.t); }
    await Promise.all([...fk].map(s => { const [la, ln, t] = s.split('_').map(Number); return files.has(la + '_' + ln) ? null : getBlock(la, ln, t); }));
    const need = new Map();
    for (let J = J0; J <= J1; J += 8) for (let I = I0; I <= I1; I += 8) for (const [a, b] of [[I, J], [Math.min(I + 8, I1), J], [I, Math.min(J + 8, J1)], [Math.min(I + 8, I1), Math.min(J + 8, J1)]]){
      const w = where(a, b), f = files.get(w.la + '_' + w.ln); if (f === null) continue;
      const v = where(a, b, f), s = v.la + '_' + v.ln + '_' + v.t; if (!need.has(s)) need.set(s, getBlock(v.la, v.ln, v.t));
    }
    const got = new Map(); for (const [s, p] of need) got.set(s, await p);
    const A = new Float32Array(SW * SH);
    for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++){
      const w0 = where(I0 + i, J0 + j), f = files.get(w0.la + '_' + w0.ln);
      if (!f) continue;                                    // 바다 · 못 받음 → 0
      const w = where(I0 + i, J0 + j, f), b = got.get(w.la + '_' + w.ln + '_' + w.t);
      A[j * SW + i] = b ? b.d[w.y * b.TW + w.x] : 0;
    }
    if (![...got.values()].some(Boolean)) throw new Error('dem missing');
    // 열기 — 깎기(가장 낮은 값) 뒤 불리기(가장 높은 값)
    const morph = (S, fn) => { const D = new Float32Array(SW * SH);
      for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++){
        let v = fn === Math.min ? Infinity : -Infinity;
        for (const [di, dj] of DISK){ const x = Math.min(SW - 1, Math.max(0, i + di)), y = Math.min(SH - 1, Math.max(0, j + dj)); v = fn(v, S[y * SW + x]); }
        D[j * SW + i] = v;
      } return D; };
    const O = morph(morph(A, Math.min), Math.max);
    const B = new Float32Array(SW * SH), C = new Float32Array(SW * SH);
    for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++){ let s = 0; for (let q = -KR; q <= KR; q++) s += O[j * SW + Math.min(SW - 1, Math.max(0, i + q))] * KER[q + KR]; B[j * SW + i] = s; }
    for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++){ let s = 0; for (let q = -KR; q <= KR; q++) s += B[Math.min(SH - 1, Math.max(0, j + q)) * SW + i] * KER[q + KR]; C[j * SW + i] = s; }
    // 마디 (i, j) = 지도 타일 모서리 기준 자리 → 조각의 칸 가운데 격자에서 이선형으로
    const MM = N + 1, out = new Float32Array(MM * MM);
    for (let j = 0; j < MM; j++){
      const la = lat(ty + j / N), v = (90 - la) * STEP - J0 - 0.5, y0 = Math.floor(v), fy = v - y0;
      for (let i = 0; i < MM; i++){
        const u = ((tx + i / N) / n * 360) * STEP - I0 - 0.5, x0 = Math.floor(u), fx = u - x0;
        const a = C[y0 * SW + x0], b = C[y0 * SW + x0 + 1], c = C[(y0 + 1) * SW + x0], d = C[(y0 + 1) * SW + x0 + 1];
        out[j * MM + i] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
      }
    }
    nodes.set(k, out);
  }
  /** 위도 · 경도 → 높이 (m). 마디가 없는 칸이면 null */
  function heightLL(lat, lng){
    const n = (1 << Z), gx = (lng + 180) / 360 * n, s = Math.sin(lat * Math.PI / 180);
    const gy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    const tx = Math.floor(gx), ty = Math.floor(gy), nd = nodes.get(key(tx, ty));
    if (!nd) return null;
    const MM = N + 1, x = (gx - tx) * N, y = (gy - ty) * N, x0 = Math.min(N - 1, Math.floor(x)), y0 = Math.min(N - 1, Math.floor(y)), fx = x - x0, fy = y - y0;
    const a = nd[y0 * MM + x0], b = nd[y0 * MM + x0 + 1], c = nd[(y0 + 1) * MM + x0], d = nd[(y0 + 1) * MM + x0 + 1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  function drop(tx, ty){ nodes.delete(key(tx, ty)); }
  function clear(){ nodes.clear(); }
  return { ensure, heightLL, drop, clear, has: (x, y) => nodes.has(key(x, y)) };
}
