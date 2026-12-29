/*
 * 고도 (사용자 요청 — '오르막 · 내리막길도 전부, 실제 위치 고도에 맞게').
 *
 * 자료는 AWS 공개 지형 타일(Terrarium PNG, z14 — 지도 타일과 같은 칸, 256×256 한 칸 약 7.6m).
 * 폰이 직접 묻지 않고 Worker 가 대신 받아 둔다 (POST /api/raise/dem {z:14,x,y} — raise.js 의 walkDem).
 * 높이 = R×256 + G + B/256 − 32768 (m).
 *
 * 날 자료는 건물 · 나무 위를 잰 자리가 섞여 울퉁불퉁하므로 부드럽게 편다 (가우스, 반지름 4칸 ≈ 30m).
 * 타일마다 모서리에 맞춘 257×257 마디를 짓는데, 이웃 타일 자료를 둘레에 붙여 같이 펴므로 맞닿은 변의 마디는
 * 양쪽 타일에서 똑같다 — 타일 사이에 턱이 생기지 않는다. 그래서 타일을 지을 때 이웃 여덟 칸의 자료도 받는다.
 */
const Z = 14, N = 256, PAD = 6, SIG = 2.2, KR = 4;
const KER = (() => { const k = []; let s = 0; for (let i = -KR; i <= KR; i++){ const v = Math.exp(-i * i / (2 * SIG * SIG)); k.push(v); s += v; } return k.map(v => v / s); })();

export function createDem(fetchPng){
  const raw = new Map();      // 'x_y' → Promise<Float32Array|null>
  const nodes = new Map();    // 'x_y' → Float32Array(257×257)
  const key = (x, y) => x + '_' + y;

  async function decode(buf){
    const bmp = await createImageBitmap(new Blob([buf], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(N, N) : Object.assign(document.createElement('canvas'), { width: N, height: N });
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, N, N).data, out = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    bmp.close && bmp.close();
    return out;
  }
  function getRaw(x, y){
    const k = key(x, y);
    if (!raw.has(k)) raw.set(k, (async () => {
      for (let a = 0; a < 3; a++){
        try { const buf = await fetchPng(x, y); if (buf === null) return null; if (buf) return await decode(buf); } catch (e){ console.warn('dem', e); }
        await new Promise(r => setTimeout(r, 1500 * (a + 1)));
      }
      raw.delete(k);      // 다음에 다시 해 본다
      return null;
    })());
    return raw.get(k);
  }

  /** 이 타일의 마디를 지어 둔다 (이웃 여덟 칸 자료까지 받아서) */
  async function ensure(tx, ty){
    const k = key(tx, ty);
    if (nodes.has(k)) return;
    const R = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) R.push(getRaw(tx + i, ty + j));
    const got = await Promise.all(R);
    const mid = got[4];
    if (!mid) throw new Error('dem missing');
    // 둘레 PAD 칸을 붙인 판 (이웃이 없으면 가운데 타일 가장자리를 늘인다)
    const S = N + PAD * 2, A = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
      let gx = x - PAD, gy = y - PAD, ti = 1, tj = 1;
      if (gx < 0){ ti = 0; gx += N; } else if (gx >= N){ ti = 2; gx -= N; }
      if (gy < 0){ tj = 0; gy += N; } else if (gy >= N){ tj = 2; gy -= N; }
      const src = got[tj * 3 + ti];
      A[y * S + x] = src ? src[gy * N + gx] : mid[Math.min(N - 1, Math.max(0, y - PAD)) * N + Math.min(N - 1, Math.max(0, x - PAD))];
    }
    // 가로 · 세로로 나눠 편다
    const B = new Float32Array(S * S), C = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
      let s = 0; for (let i = -KR; i <= KR; i++) s += A[y * S + Math.min(S - 1, Math.max(0, x + i))] * KER[i + KR]; B[y * S + x] = s;
    }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
      let s = 0; for (let i = -KR; i <= KR; i++) s += B[Math.min(S - 1, Math.max(0, y + i)) * S + x] * KER[i + KR]; C[y * S + x] = s;
    }
    // 마디 (i, j) = 타일 모서리 기준 자리 → 픽셀 가운데 격자에서 (i − 0.5, j − 0.5) 를 이선형으로
    const M = N + 1, out = new Float32Array(M * M);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++){
      const x = i - 0.5 + PAD, y = j - 0.5 + PAD, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
      const a = C[y0 * S + x0], b = C[y0 * S + x0 + 1], c = C[(y0 + 1) * S + x0], d = C[(y0 + 1) * S + x0 + 1];
      out[j * M + i] = (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
    }
    nodes.set(k, out);
  }
  /** 위도 · 경도 → 높이 (m). 마디가 없는 칸이면 null */
  function heightLL(lat, lng){
    const n = (1 << Z), gx = (lng + 180) / 360 * n, s = Math.sin(lat * Math.PI / 180);
    const gy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
    const tx = Math.floor(gx), ty = Math.floor(gy), nd = nodes.get(key(tx, ty));
    if (!nd) return null;
    const M = N + 1, x = (gx - tx) * N, y = (gy - ty) * N, x0 = Math.min(N - 1, Math.floor(x)), y0 = Math.min(N - 1, Math.floor(y)), fx = x - x0, fy = y - y0;
    const a = nd[y0 * M + x0], b = nd[y0 * M + x0 + 1], c = nd[(y0 + 1) * M + x0], d = nd[(y0 + 1) * M + x0 + 1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  }
  function drop(tx, ty){ nodes.delete(key(tx, ty)); }
  function clear(){ nodes.clear(); }
  return { ensure, heightLL, drop, clear, has: (x, y) => nodes.has(key(x, y)) };
}
