// Cloudflare Worker 로 올릴 때의 문지기 (지금 쓰는 쪽).
//  - /api/raise/…  레이즈 계정 (raise.js) — Studio 계정과 따로
//  - /api/bus/…  강남역 실시간 버스 (bus.js) — 메타버셜 월드
//  - /api/…  계정 (api.js) — 누구나 쓴다. 가입 · 로그인이 여기서 일어난다.
//  - 그 밖   잠금 규칙(lock.js)을 거쳐 사이트 파일을 내준다.
// wrangler.jsonc 의 run_worker_first 덕분에 모든 요청이 먼저 여기로 온다.
import { guard } from './lock.js';
import { handleApi } from './api.js';
import { handleRaise } from './raise.js';
import { handleBus } from './bus.js';
export { Presence } from './presence.js';   // 접속자 (Durable Object)
export { RaiseVault } from './raise.js';    // 레이즈 계정 금고 (Durable Object) — Studio 계정과 따로
export { BusHub } from './bus.js';          // 실시간 버스 (Durable Object) — 메타버셜 월드

export default {
  fetch(request, env, ctx){
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/raise/')) return handleRaise(request, env);
    if (path.startsWith('/api/bus/')) return handleBus(request, env);
    if (path.startsWith('/api/')) return handleApi(request, env, ctx);
    return guard(request, env, () => env.ASSETS.fetch(request));
  }
};
