/*
 * 레이즈 계정 — Metaversal Studio 계정과 **따로** 둔다 (사용자 요청: 레이즈는 아예 다른 게임).
 *
 *   POST /api/raise/check    {id}             쓸 수 있는 아이디인가
 *   POST /api/raise/signup   {id, pw}         만들기 → {token, id, recovery}
 *   POST /api/raise/login    {id, pw}         들어가기 → {token, id, pet, book, rev}
 *   POST /api/raise/recover  {id, code, pw}   복구 코드로 비밀번호 새로 정하기 → {token, id, recovery(새 코드), pet, book, rev}
 *   POST /api/raise/me                         내 계정 · 키우는 아이 (X-Raise 머리글에 표)
 *   POST /api/raise/save     {pet, book, base} 아이 저장 → {rev}. base 가 서버 판과 다르면 409 와 서버 것
 *   POST /api/raise/recovery-new {pw}          복구 코드 새로 받기 (예전 코드는 못 쓴다)
 *   POST /api/raise/logout-all                 모든 기기 로그아웃 (계정열쇠를 바꾼다)
 *   POST /api/raise/delete   {pw}              계정 지우기
 *
 * 친구 (사용자 요청 — 구경 · 파이트 · 채팅 · 차단 · 삭제 · 함께 있기). 모두 로그인한 사람만, 모두 POST.
 *   social                         친구 목록(접속 · 아이 · 마지막 글 번호) · 받은/보낸 신청 · 차단 · 파이트 신청 · 함께 있기 · 내 전적
 *   fr-req {to} · fr-ok {id} · fr-no {id} · fr-del {id} · fr-block {id} · fr-unblock {id}
 *   view {id}                      친구의 아이 · 능력치 · 전적
 *   chat {id, before?} · say {id, text}
 *   fight-ask {to} · fight-ok {id} · fight-no {id} · fight-cancel · fight · move {i, turn} · fight-quit · fight-done
 *   tg-ask {to} · tg-ok {id} · tg-no {id} · tg-end      함께 있기 — 둘 다 받아들이면 서로의 화면에 함께 보인다
 *   walk {lat, lng, acc} · walk-steps {n} (흔든 걸음) · walk-stop · catch {q} · run      산책 (실제 걸음 · GPS) — 걸은 만큼 야생 아이를 만나고, 잡으면 옷 · 효과 · 메타코인
 *   buy {item, to?} · gift {item, to} · equip {item | slot} · gf-ok    스토어 · 가방 · 선물 (메타코인만 — 실제 결제는 없다)
 * 실시간은 화면이 묻는다 (평소 15초, 채팅 3초, 파이트 1.2초). 웹소켓을 쓰지 않는 것은 단순하게 두려는 것 —
 * 객체 하나가 모두를 받으므로 접속 표시(`seen`)도 기억 하나로 된다.
 * 친구 관계 · 전적은 계정 줄과 **따로** `soc` 표에 둔다 (아이 저장과 겹쳐 쓰지 않게). 글은 `chat` 표 (짝마다 300개까지),
 * 파이트는 `fight` 표 — 모두 계정과 같은 방식으로 열쇠는 HMAC, 내용은 AES-GCM 으로 잠근다.
 * 요청은 하나씩 차례로 처리한다 (`serial`) — 두 계정을 함께 고치는 일이 섞이지 않게.
 *
 * 복구 코드 (사용자 요청) — 가입할 때 한 번만 보여 주는 16자리(약 78비트). 비밀번호를 잊었을 때
 * 되찾는 **유일한 길**이다. 이메일 같은 개인정보를 받지 않으므로, 복구 코드까지 잃으면 계정을 새로 만든다.
 *
 * 지키는 법 — "철저하게 보관 · 절대 해킹당하지 않도록" (사용자 요청)
 *  1. 저장소는 Durable Object `RaiseVault` 하나의 SQLite. 밖(브라우저 · 저장소 · KV)에서 직접 읽을 길이 없다.
 *  2. 한 줄 = 한 계정. **열쇠(k)는 아이디가 아니라 HMAC(비밀, 아이디)** — 저장소를 통째로 가져가도 아이디 목록이 안 나온다.
 *  3. **내용은 통째로 AES-256-GCM 으로 잠근다** (열쇠 = HKDF(RAISE_SECRET 또는 SESSION_SECRET)). 그 줄의 열쇠(k)를
 *     덧붙인 데이터(AAD)로 묶어, 잠근 글을 다른 줄로 옮겨 붙이면 풀리지 않는다.
 *  4. 그 안의 비밀번호는 원래 글자가 없다 — 소금 친 PBKDF2-SHA256 위에 비밀 HMAC(페퍼)을 한 번 더 씌운 값뿐.
 *     복구 코드도 소금 + 비밀 HMAC 값뿐이다. 저장소와 해시가 새어도 서버 비밀 없이는 대입해 볼 수조차 없다.
 *  5. 로그인 표 = `아이디.만료.일련번호.서명`, 서명 = HMAC(비밀, … + 계정열쇠). 계정열쇠는 계정마다의 256비트
 *     무작위 값으로 서버 밖에 나가지 않는다 — 비밀번호를 되찾거나 '모든 기기 로그아웃' 하면 바뀌어 옛 표가 다 죽는다.
 *  6. 마구 넣기 막기 — 객체가 하나뿐이라 셈이 전 세계에서 하나다. IP 기준 10분 30번, 아이디 기준 실패 10분 8번,
 *     복구 코드 아이디 기준 10분 5번. 없는 아이디도 같은 말 · 같은 시간으로 답한다 (있는지 떠보지 못하게).
 *  7. 비밀번호 확인은 늘 끝까지 견준다 (걸린 시간으로 짐작 못 하게). 요청 크기는 48KB 까지.
 * `RAISE_SECRET`(없으면 SESSION_SECRET)을 바꾸면 모든 계정을 읽을 수 없게 된다 — 바꾸지 말 것.
 *
 * 마스터 (사용자 요청: "마스터 계정은 저에게만") — 아이디 `MASTER` 하나뿐. 아무나 그 아이디로 가입하지 못하게
 * 막아 두고, **사용자에게만 건넨 마스터 코드**를 함께 내야 만들어진다. 저장소에는 그 코드의 SHA-256 만 있다
 * (약 98비트라 해시로 되짚을 수 없다). 한 번 만들어지면 아이디가 차서 코드는 더 쓸 데가 없다.
 * 마스터는 지울 수 없고, '관리' (`POST /api/raise/stats`) 를 볼 수 있다.
 */
import { DurableObject } from 'cloudflare:workers';
import * as B from './shared/raise/js/battle.js';
import { ITEMS, fits, cleanLook, bondOf } from './shared/raise/js/items.js';

const ID_RE = /^[A-Z0-9_]{3,16}$/;
const ID_WHY = '아이디는 영문 대문자 · 숫자 · _ 로 3~16자예요';
const normId = v => String(v || '').trim().toUpperCase();
const MASTER = 'MASTER';
const MASTER_HASH = '8f60a27228ecbaf3b72564c09cf45ce4498b6eafc490d0327baabc9a2d129f94';   // SHA-256('raise-master:' + 코드)
async function masterOk(code){
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('raise-master:' + cleanRec(code))));
  return same(enc.encode([...h].map(x => x.toString(16).padStart(2, '0')).join('')), enc.encode(MASTER_HASH));
}
const ITER = 10000;            // 계정마다 횟수를 적어 둔다 (u.iter) — 나중에 올려도 옛 계정이 들어온다
const TOKEN_DAYS = 30;
const MAX_BODY = 48 * 1024;
const WINDOW = 10 * 60 * 1000;
const COIN_START = 50, COIN_WIN = 10, INV_MAX = 99, DEX_MAX = 300, GF_MAX = 30;
// 차로 가도 센다 (사용자 요청) — 초속 70m(252km/h) 넘으면 신호가 튄 것으로 보고, 2분 넘게 소식이 없었으면(화면을 껐던 사이) 세지 않는다.
// 초속 7m 넘게(차) 가는 동안은 야생 아이가 나오지 않고 기다린다 — 운전 중에 화면을 만지지 않게. 멈추거나 걸으면 나온다.
const WALK_SPEED = 70, WALK_GAP = 120, WALK_SLOW = 7, WALK_ACC = 50;
/* 흔들어 걷기 (사용자 요청 — '핸드폰을 흔들면 걷게') — 한 번 흔들 때 한 걸음 STEP_M 미터, 1초에 STEP_RATE 걸음까지.
   GPS 가 20초 안에 거리를 셌으면 걸음은 세지 않는다 (진짜로 걸으면 둘이 겹친다) */
const STEP_M = 0.7, STEP_RATE = 3.5, STEP_GPS = 20000;
const STAGE_W = [0, 30, 24, 18, 12, 8, 5, 3], CATCH_BASE = [0, .8, .72, .64, .55, .46, .38, .3];
const TYPES6 = ['plant', 'dog', 'cat', 'animal', 'bug', 'monster'];
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const kday = t => Math.floor((t + 9 * 3600000) / 86400000);
function hav(a, b, c, d){
  const R = 6371000, r = x => x * Math.PI / 180;
  const x = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
function newEnc(){
  let n = Math.random() * STAGE_W.reduce((x, y) => x + y, 0), stage = 1;
  for (let i = 1; i < STAGE_W.length; i++){ n -= STAGE_W[i]; if (n < 0){ stage = i; break; } }
  return { id: b64u(rand(6)), type: TYPES6[rnd(0, 5)], sp: rnd(0, 19), stage, tries: 3, at: Date.now() };
}
/** 잡았을 때 — 메타코인 45%, 옷 · 효과 55% (비싼 것일수록 드물게) */
function rollReward(stage){
  if (Math.random() < 0.45) return { coin: 5 + stage * 3 + rnd(0, 10) };
  const keys = Object.keys(ITEMS), w = keys.map(k => 1 / ITEMS[k].p);
  let n = Math.random() * w.reduce((x, y) => x + y, 0);
  for (let i = 0; i < keys.length; i++){ n -= w[i]; if (n < 0) return { item: keys[i] }; }
  return { item: keys[0] };
}
const FR_MAX = 100, IN_MAX = 50, BLOCK_MAX = 200, CHAT_KEEP = 300, MSG_MAX = 120, ONLINE_MS = 45000;
const enc = new TextEncoder(), dec = new TextDecoder();
const rm = (a, x) => (a || []).filter(v => v !== x);
const addTo = (a, x, max) => { a = rm(a, x); a.unshift(x); return a.slice(0, max); };
/** 남에게 보여 줄 아이 — 이름 · 종류 · 모습만 */
const cardOf = p => p && typeof p === 'object' && p.type ? { name: String(p.name || '').slice(0, 10), type: String(p.type), sp: p.sp | 0,
  stage: Math.max(0, Math.min(7, p.stage | 0)), hue: p.hue | 0, sick: !!p.sick, asleep: !!p.asleep, born: +p.born || 0 } : null;
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const rand = n => crypto.getRandomValues(new Uint8Array(n));

function json(data, status = 200){
  return new Response(JSON.stringify(data), { status, headers: {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } });
}
const fail = (msg, status = 400) => json({ error: msg }, status);
function same(a, b){
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
const sameStr = (a, b) => same(enc.encode(String(a)), enc.encode(String(b)));

const REC_CHARS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
function newRecovery(){
  // 30 글자에서 고르므로 치우침이 없도록 240 이상은 버리고 다시 뽑는다
  let out = '';
  while (out.replace(/-/g, '').length < 16){
    for (const b of rand(32)){
      if (b >= 240) continue;
      const n = out.replace(/-/g, '').length;
      if (n >= 16) break;
      if (n && n % 4 === 0) out += '-';
      out += REC_CHARS[b % 30];
    }
  }
  return out;
}
const cleanRec = c => String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

/** 워커 쪽 입구 — 크기를 재고 금고(Durable Object)로 넘긴다. */
export async function handleRaise(request, env){
  if (!env.RAISE || !(env.RAISE_SECRET || env.SESSION_SECRET)) return fail('계정 서버가 아직 준비되지 않았어요', 503);
  if (request.method !== 'POST') return fail('잘못된 요청이에요', 405);
  const len = +request.headers.get('Content-Length') || 0;
  if (len > MAX_BODY) return fail('너무 커요', 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return fail('너무 커요', 413);
  const url = new URL(request.url);
  const stub = env.RAISE.get(env.RAISE.idFromName('vault'));
  if (/\/map-(get|put)$/.test(url.pathname)) return fail('없는 길이에요', 404);      // 안에서만 쓰는 길
  if (url.pathname.endsWith('/map')) return walkMap(text, stub, request.headers.get('CF-Connecting-IP') || 'local');
  if (url.pathname.endsWith('/dem')) return walkDem(text, stub, request.headers.get('CF-Connecting-IP') || 'local');
  if (url.pathname.endsWith('/cop')) return walkCop(text, request.headers.get('CF-Connecting-IP') || 'local');
  return stub.fetch(new Request('https://vault' + url.pathname, { method: 'POST', body: text, headers: {
    'Content-Type': 'application/json',
    'X-Raise': request.headers.get('X-Raise') || '',
    'X-Ip': request.headers.get('CF-Connecting-IP') || 'local',
  } }));
}

/* ─── 산책 지도 (사용자 요청 — '실시간 위치로 지도 · 건물 · 도로 · 공원') ───
   OpenStreetMap 자료를 **OpenFreeMap** 의 벡터 타일(z14, 한 장 약 2km)로 받는다 — CDN 이라 튼튼하다.
   (처음엔 Overpass API 였는데 Cloudflare 에서 묻는 사람이 많아 열에 일곱은 막혔다.)
   폰이 바깥에 직접 묻지 않아서 사용자의 자리(IP 와 함께)가 나가지 않고, 받은 타일은 금고의 mapc 표에 30일 둔다
   (누가 물었는지는 적지 않는다). 바이트를 풀지 않고 그대로 넘기므로 Worker 의 CPU 를 거의 쓰지 않는다 — 푸는 것은 폰(map.js)이 한다.
   지도 그림 아래에 '© OpenFreeMap · OpenStreetMap' 을 적어야 한다 (이용 조건). */
const OFM = 'https://tiles.openfreemap.org/planet', MAP_Z = 14;
const MAP_TTL = 30 * 86400000, MAP_MAX = 1900000;
const mapHits = new Map();
let ofm = null, ofmAt = 0;
async function tileUrl(){
  if (ofm && Date.now() - ofmAt < 6 * 3600000) return ofm;
  const r = await fetch(OFM, { headers: { 'User-Agent': 'raise-walk-map/1' } });
  const j = r.ok ? await r.json() : null;
  if (!j || !Array.isArray(j.tiles) || !j.tiles[0]) throw new Error('tilejson ' + r.status);
  ofm = j.tiles[0]; ofmAt = Date.now();
  return ofm;
}
const PBF = { 'Content-Type': 'application/x-protobuf' };
async function walkMap(text, stub, ip){
  let b = {}; try { b = JSON.parse(text); } catch (_){}
  const n = 1 << MAP_Z, x = b && b.x, y = b && b.y;
  if (b.z !== MAP_Z || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= n || y >= n) return fail('잘못된 칸이에요');
  const k = `t${MAP_Z}_${x}_${y}`;
  const hit = await stub.fetch(new Request('https://vault/api/raise/map-get', { method: 'POST', body: JSON.stringify({ k }) }));
  if (hit.status === 200) return new Response(hit.body, { headers: { ...PBF, 'X-Map': 'hit' } });
  // 새로 받는 것만 센다 (IP 마다 1분 30장)
  const now = Date.now(), h = (mapHits.get(ip) || []).filter(t => now - t < 60000);
  if (h.length >= 30) return fail('잠시 뒤에 다시 해 주세요', 429);
  h.push(now); mapHits.set(ip, h);
  if (mapHits.size > 5000) mapHits.clear();
  let why = '';
  for (let a = 0; a < 2; a++){
    try {
      const url = (await tileUrl()).replace('{z}', MAP_Z).replace('{x}', x).replace('{y}', y);
      const r = await fetch(url, { headers: { 'User-Agent': 'raise-walk-map/1' } });
      if (r.status === 404 || r.status === 204){ return new Response(new Uint8Array(0), { headers: { ...PBF, 'X-Map': 'empty' } }); }   // 바다 한가운데 등
      if (!r.ok){ why = 'tile ' + r.status; ofm = null; continue; }             // 판이 바뀌었을 수 있다 — 주소를 다시 받는다
      const buf = await r.arrayBuffer();
      if (buf.byteLength < MAP_MAX) await stub.fetch(new Request('https://vault/api/raise/map-put', { method: 'POST', body: buf, headers: { 'X-K': k } }));
      return new Response(buf, { headers: { ...PBF, 'X-Map': 'new' } });
    } catch (e){ why = String(e && e.message || e).slice(0, 80); ofm = null; }
  }
  return json({ error: '지도를 받지 못했어요', why }, 502);
}

/* ─── 고도 (메타버셜 월드 — '오르막 · 내리막도 실제 고도에 맞게') ───
   AWS 공개 지형 타일(Terrarium PNG, z14 — 지도 타일과 같은 칸). 지도처럼 Worker 가 대신 받아 금고의 mapc 표에 30일 둔다 (열쇠 d14_x_y).
   바이트를 풀지 않고 넘긴다 — 높이로 바꾸는 것은 폰(shared/game/metaverse/js/dem.js). */
const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const demHits = new Map();
async function walkDem(text, stub, ip){
  let b = {}; try { b = JSON.parse(text); } catch (_){}
  const n = 1 << MAP_Z, x = b && b.x, y = b && b.y;
  if (b.z !== MAP_Z || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= n || y >= n) return fail('잘못된 칸이에요');
  const k = `d${MAP_Z}_${x}_${y}`, PNG = { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' };
  const hit = await stub.fetch(new Request('https://vault/api/raise/map-get', { method: 'POST', body: JSON.stringify({ k }) }));
  if (hit.status === 200) return new Response(hit.body, { headers: { ...PNG, 'X-Map': 'hit' } });
  // 새로 받는 것만 센다 (IP 마다 1분 60장 — 타일 하나를 지을 때 이웃 여덟 칸도 받는다)
  const now = Date.now(), h = (demHits.get(ip) || []).filter(t => now - t < 60000);
  if (h.length >= 60) return fail('잠시 뒤에 다시 해 주세요', 429);
  h.push(now); demHits.set(ip, h);
  if (demHits.size > 5000) demHits.clear();
  let why = '';
  for (let a = 0; a < 2; a++){
    try {
      const r = await fetch(`${DEM_URL}/${MAP_Z}/${x}/${y}.png`, { headers: { 'User-Agent': 'metaverse-dem/1' } });
      if (r.status === 404 || r.status === 403) return new Response(null, { status: 204 });
      if (!r.ok){ why = 'dem ' + r.status; continue; }
      const buf = await r.arrayBuffer();
      if (buf.byteLength < MAP_MAX) await stub.fetch(new Request('https://vault/api/raise/map-put', { method: 'POST', body: buf, headers: { 'X-K': k } }));
      return new Response(buf, { headers: { ...PNG, 'X-Map': 'new' } });
    } catch (e){ why = String(e && e.message || e).slice(0, 80); }
  }
  return json({ error: '고도를 받지 못했어요', why }, 502);
}

/* ─── 메타버셜 월드 고도 2 — Copernicus GLO-30 (사용자 지적 '현실과 다른 오르막 · 내리막') ───
   위의 Terrarium 은 한국에서 90m 급이라 우면산(293m)이 173m 로 나오고 건물 지붕이 언덕으로 섞였다.
   Copernicus DEM 30m (AWS 공개 자료, 1° 한 장 = 3600×3600 COG) 는 우면산 290m · 강남역 15m 로 맞는다.
   COG 안의 1024×1024 조각(약 28km, 0.8~3MB) 하나를 **풀지 않고 그대로** 넘긴다 — Worker CPU 10ms.
   푸는 것(deflate · 부동소수 예측)은 폰의 dem.js. 2MB 가 넘을 수 있어 금고에는 두지 않는다. IP 1분 20조각. */
const COP_URL = 'https://copernicus-dem-30m.s3.amazonaws.com';
const copHits = new Map();
async function walkCop(text, ip){
  let b = {}; try { b = JSON.parse(text); } catch (_){}
  const la = b && b.lat, ln = b && b.lng, t = b && b.t;
  if (!Number.isInteger(la) || !Number.isInteger(ln) || !Number.isInteger(t) || la < -90 || la > 89 || ln < -180 || ln > 179 || t < 0 || t > 63) return fail('잘못된 칸이에요');
  const now = Date.now(), h = (copHits.get(ip) || []).filter(x => now - x < 60000);
  if (h.length >= 20) return fail('잠시 뒤에 다시 해 주세요', 429);
  h.push(now); copHits.set(ip, h);
  if (copHits.size > 5000) copHits.clear();
  const pad = (v, n) => String(Math.abs(v)).padStart(n, '0');
  const nm = `Copernicus_DSM_COG_10_${la < 0 ? 'S' : 'N'}${pad(la, 2)}_00_${ln < 0 ? 'W' : 'E'}${pad(ln, 3)}_00_DEM`;
  const src = `${COP_URL}/${nm}/${nm}.tif`;
  let why = '';
  for (let a = 0; a < 2; a++){
    try {
      const hr = await fetch(src, { headers: { Range: 'bytes=0-4095' } });
      if (hr.status === 404 || hr.status === 403) return new Response(null, { status: 204 });      // 바다 · 자료 없음
      if (!hr.ok){ why = 'cop ' + hr.status; continue; }
      const head = new DataView(await hr.arrayBuffer());
      if (head.getUint16(0, true) !== 0x4949 || head.getUint16(2, true) !== 42) return fail('고도 자료 꼴이 달라요', 502);
      const ifd = head.getUint32(4, true), cnt = head.getUint16(ifd, true), tag = {};
      for (let i = 0; i < cnt; i++){
        const e = ifd + 2 + i * 12;
        tag[head.getUint16(e, true)] = { type: head.getUint16(e + 2, true), n: head.getUint32(e + 4, true), v: e + 8 };
      }
      const one = g => g && (g.type === 3 ? head.getUint16(g.v, true) : head.getUint32(g.v, true));
      const W = one(tag[256]), H = one(tag[257]), TW = one(tag[322]), TH = one(tag[323]), O = tag[324], C = tag[325];
      if (!W || !TW || !O || !C || O.type !== 4 || C.type !== 4 || t >= O.n) return fail('고도 자료 꼴이 달라요', 502);
      const oa = O.n > 1 ? head.getUint32(O.v, true) : O.v, ca = C.n > 1 ? head.getUint32(C.v, true) : C.v;
      if (oa + O.n * 4 > 4096 || ca + C.n * 4 > 4096) return fail('고도 자료 꼴이 달라요', 502);
      const off = head.getUint32(oa + t * 4, true), len = head.getUint32(ca + t * 4, true);
      if (!len || len > 8e6) return fail('고도 자료 꼴이 달라요', 502);
      const r = await fetch(src, { headers: { Range: `bytes=${off}-${off + len - 1}` } });
      if (r.status !== 206 && r.status !== 200){ why = 'cop ' + r.status; continue; }
      return new Response(r.body, { headers: { 'Content-Type': 'application/octet-stream', 'X-Dem': `${W},${H},${TW},${TH}`,
        'Access-Control-Expose-Headers': 'X-Dem' } });
    } catch (e){ why = String(e && e.message || e).slice(0, 80); }
  }
  return json({ error: '고도를 받지 못했어요', why }, 502);
}

export class RaiseVault extends DurableObject {
  constructor(ctx, env){
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.tries = new Map();
    this.seen = new Map();          // 아이디 → 마지막으로 다녀간 때 (접속 표시)
    this.pc = new Map();            // 아이디 → { at, card } 잠깐 기억 (친구 목록을 물을 때마다 계정을 풀지 않게)
    this.q = Promise.resolve();
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS acct (k TEXT PRIMARY KEY, data TEXT NOT NULL)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS soc (k TEXT PRIMARY KEY, data TEXT NOT NULL)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS chat (k TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (k, n))');
      this.sql.exec('CREATE TABLE IF NOT EXISTS fight (k TEXT PRIMARY KEY, data TEXT NOT NULL)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS mapc (k TEXT PRIMARY KEY, at INTEGER NOT NULL, v BLOB NOT NULL)');      // 산책 지도 칸 (공개 자료 — 잠그지 않는다)
    });
  }
  /** 하나씩 차례로 — 앞의 것이 끝나야 다음 것을 시작한다 */
  serial(fn){ const r = this.q.then(fn); this.q = r.catch(() => {}); return r; }

  /* ─── 친구 · 전적 (soc) ─── */
  async socKey(id){ return b64u(await this.mac('soc:' + id)); }
  async loadSoc(id){
    const k = await this.socKey(id);
    const row = this.sql.exec('SELECT data FROM soc WHERE k = ?', k).toArray()[0];
    const got = row ? await this.open(k, row.data) : null;
    const s = { f: [], i: [], o: [], b: [], ti: [], to: null, tg: null, fq: null, fo: null, fight: null, bt: { w: 0, l: 0, pts: {}, rest: 0, pid: 0 },
      coin: COIN_START, inv: {}, look: {}, gf: [], dex: [], wk: null, enc: null,
      ...(got && got.id === id ? got : {}), id };
    return { k, s };
  }
  async storeSoc(x){ this.sql.exec('INSERT OR REPLACE INTO soc (k, data) VALUES (?, ?)', x.k, await this.seal(x.k, x.s)); }
  async card(id){
    const c = this.pc.get(id);
    if (c && Date.now() - c.at < 20000) return c.card;
    const got = await this.load(id);
    const card = got ? cardOf(got.u.pet) : null;
    if (card) card.look = cleanLook((await this.loadSoc(id)).s.look, card.type);
    this.pc.set(id, { at: Date.now(), card, gone: !got });
    if (this.pc.size > 5000) this.pc.clear();
    return card;
  }
  online(id){ return Date.now() - (this.seen.get(id) || 0) < ONLINE_MS; }
  async pairKey(a, b){ return b64u(await this.mac('pair:' + [a, b].sort().join('|'))); }
  chatN(k){ return this.sql.exec('SELECT MAX(n) AS n FROM chat WHERE k = ?', k).toArray()[0]?.n || 0; }
  /** 아이가 바뀌었으면(새 알) 모은 점수를 비운다 — 전적(승 · 패)은 계정에 남는다 */
  fixBt(s, pet){
    const pid = pet ? +pet.born || 0 : 0;
    if (s.bt.pid === pid) return false;
    s.bt.pid = pid; s.bt.pts = {};
    return true;
  }
  tidy(s, now){
    let d = false;
    if (s.fq && now - s.fq.at > B.ASK_MS){ s.fq = null; d = true; }
    if (s.fo && now - s.fo.at > B.ASK_MS){ s.fo = null; d = true; }
    return d;
  }
  /** 둘 사이를 모두 끊는다 (삭제 · 차단) */
  cut(a, b){
    for (const [x, y] of [[a, b], [b, a]]){
      x.s.f = rm(x.s.f, y.s.id); x.s.i = rm(x.s.i, y.s.id); x.s.o = rm(x.s.o, y.s.id); x.s.ti = rm(x.s.ti, y.s.id);
      if (x.s.tg === y.s.id) x.s.tg = null;
      if (x.s.to === y.s.id) x.s.to = null;
      if (x.s.fq && x.s.fq.id === y.s.id) x.s.fq = null;
      if (x.s.fo && x.s.fo.id === y.s.id) x.s.fo = null;
    }
  }
  async fightKey(fid){ return b64u(await this.mac('fight:' + fid)); }
  async loadFight(fid){
    if (!fid) return null;
    const k = await this.fightKey(fid);
    const row = this.sql.exec('SELECT data FROM fight WHERE k = ?', k).toArray()[0];
    const f = row ? await this.open(k, row.data) : null;
    return f && f.fid === fid ? { k, f } : null;
  }
  async storeFight(x){ this.sql.exec('INSERT OR REPLACE INTO fight (k, data) VALUES (?, ?)', x.k, await this.seal(x.k, x.f)); }
  /** 끝난 판의 점수를 한 번만 준다 */
  async pay(x){
    const f = x.f;
    if (!f.over || f.paid) return;
    const now = Date.now();
    f.got = {};
    for (const k of ['a', 'b']){
      const id = f[k].id;
      if (!(await this.load(id))) continue;       // 지운 계정
      const s = await this.loadSoc(id);
      f.got[k] = B.reward(s.s.bt, f.win === id, now);
      if (f.win === id){ s.s.coin = (s.s.coin | 0) + COIN_WIN; f.got[k].push('coin'); }
      await this.storeSoc(s);
    }
    f.paid = true;
  }
  /** 파이트를 내 쪽에서 본 모습 — 상대가 고른 기술은 감춘다 */
  fightView(f, me){
    const mk = f.a.id === me ? 'a' : 'b', yk = mk === 'a' ? 'b' : 'a';
    const pub = s => ({ id: s.id, name: s.name, type: s.type, sp: s.sp, stage: s.stage, hue: s.hue, st: s.st, hp: s.hp, au: s.au, du: s.du, last: s.last ?? -1, look: s.look || {} });
    return { fid: f.fid, turn: f.turn, left: f.over ? 0 : Math.max(0, f.dl - Date.now()), log: f.log, over: f.over, win: f.win, why: f.why,
      me: { ...pub(f[mk]), pick: f[mk].pick }, you: { ...pub(f[yk]), picked: f[yk].pick >= 0 }, got: f.got ? f.got[mk] || [] : [] };
  }

  /* ─── 열쇠 ─── */
  async keys(){
    if (this._k) return this._k;
    const secret = this.env.RAISE_SECRET || this.env.SESSION_SECRET;
    const base = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
    const salt = enc.encode('raise-vault');
    const aes = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('raise-aes') },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const mac = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('raise-mac') },
      base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
    return (this._k = { aes, mac });
  }
  async mac(text){
    return new Uint8Array(await crypto.subtle.sign('HMAC', (await this.keys()).mac, enc.encode(text)));
  }
  async rowKey(id){ return b64u(await this.mac('row:' + id)); }
  async seal(k, obj){
    const iv = rand(12);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(k) }, (await this.keys()).aes, enc.encode(JSON.stringify(obj)));
    return b64u(iv) + '.' + b64u(ct);
  }
  async open(k, text){
    try {
      const [iv, ct] = String(text).split('.');
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv), additionalData: enc.encode(k) }, (await this.keys()).aes, unb64u(ct));
      return JSON.parse(dec.decode(pt));
    } catch (_){ return null; }
  }
  async load(id){
    if (!ID_RE.test(id)) return null;
    const k = await this.rowKey(id);
    const row = this.sql.exec('SELECT data FROM acct WHERE k = ?', k).toArray()[0];
    if (!row) return null;
    const u = await this.open(k, row.data);
    return u && u.id === id ? { k, u } : null;
  }
  async store(k, u){ this.sql.exec('INSERT OR REPLACE INTO acct (k, data) VALUES (?, ?)', k, await this.seal(k, u)); }

  /* ─── 비밀번호 · 복구 코드 ─── */
  async pwHash(pw, salt, iter){
    const key = await crypto.subtle.importKey('raw', enc.encode(String(pw)), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(salt), iterations: iter }, key, 256);
    return b64u(await this.mac('pw:' + b64u(bits)));          // 페퍼 — 서버 비밀 없이는 대입해 볼 수 없다
  }
  async pwOk(u, pw){ return sameStr(u.hash, await this.pwHash(pw, u.salt, u.iter || ITER)); }
  async recHash(code, salt){ return b64u(await this.mac('rec:' + salt + ':' + cleanRec(code))); }
  async setRecovery(u){
    const code = newRecovery();
    u.rsalt = b64u(rand(16));
    u.rhash = await this.recHash(code, u.rsalt);
    return code;
  }
  async setPassword(u, pw){
    u.salt = b64u(rand(16)); u.iter = ITER;
    u.hash = await this.pwHash(pw, u.salt, ITER);
  }

  /* ─── 로그인 표 ─── */
  async token(u){
    const exp = Math.floor(Date.now() / 1000) + TOKEN_DAYS * 86400;
    const body = `${u.id}.${exp}.${b64u(rand(16))}`;
    return `${body}.${b64u(await this.mac('tok:' + body + '.' + u.key))}`;
  }
  async who(token){
    const p = String(token || '').split('.');
    if (p.length !== 4) return null;
    const [id, exp, nonce, sig] = p;
    if (!ID_RE.test(id) || !/^\d{1,12}$/.test(exp) || +exp < Date.now() / 1000 || nonce.length < 20) return null;
    const got = await this.load(id);
    if (!got || !got.u.key) return null;
    const want = b64u(await this.mac(`tok:${id}.${exp}.${nonce}.${got.u.key}`));
    return sameStr(sig, want) ? got : null;
  }

  /* ─── 마구 넣기 막기 (객체가 하나뿐이라 전 세계 셈이 하나) ─── */
  over(key, limit, add = true){
    const now = Date.now();
    let t = this.tries.get(key);
    if (!t || now - t.at > WINDOW) t = { n: 0, at: now };
    if (add) t.n++;
    this.tries.set(key, t);
    if (this.tries.size > 20000) for (const [k, v] of this.tries) if (now - v.at > WINDOW) this.tries.delete(k);
    return t.n > limit;
  }
  clear(key){ this.tries.delete(key); }

  out(u){ return { id: u.id, master: u.id === MASTER, pet: u.pet || null, book: u.book || [], rev: u.rev || 0 }; }

  async fetch(request){ return this.serial(() => this.handle(request)); }

  async handle(request){
    const path = new URL(request.url).pathname.replace('/api/raise/', '');
    const ip = request.headers.get('X-Ip') || 'local';
    if (path === 'map-put'){                    // 지도 타일 (바이트 그대로)
      const k = request.headers.get('X-K') || '', v = await request.arrayBuffer();
      if (!/^[td]\d+_\d+_\d+$/.test(k) || v.byteLength >= MAP_MAX) return fail('안 돼요', 400);
      this.sql.exec('INSERT OR REPLACE INTO mapc (k, at, v) VALUES (?, ?, ?)', k, Date.now(), v);
      if (Math.random() < 0.02) this.sql.exec('DELETE FROM mapc WHERE at < ?', Date.now() - MAP_TTL);
      return json({ ok: true });
    }
    let b = {};
    try { b = await request.json(); } catch (_){}
    if (!b || typeof b !== 'object') b = {};

    if (path === 'map-get'){
      const row = this.sql.exec('SELECT at, v FROM mapc WHERE k = ?', String(b.k)).toArray()[0];
      if (!row || Date.now() - row.at > MAP_TTL) return fail('없어요', 404);
      return new Response(row.v, { headers: PBF });
    }

    if (path === 'check'){
      if (this.over('c:' + ip, 150)) return fail('잠시 뒤에 다시 해 주세요', 429);
      const id = normId(b.id);
      if (!ID_RE.test(id)) return json({ ok: false, id, why: ID_WHY });
      if (await this.load(id)) return json({ ok: false, id, why: '이미 있는 아이디예요' });
      return json(id === MASTER ? { ok: true, id, master: true } : { ok: true, id });
    }

    if (path === 'signup'){
      if (this.over('s:' + ip, 10)) return fail('잠시 뒤에 다시 해 주세요', 429);
      const id = normId(b.id), pw = String(b.pw || '');
      if (!ID_RE.test(id)) return fail(ID_WHY);
      if (pw.length < 8 || pw.length > 72) return fail('비밀번호는 8~72자로 해 주세요');
      if (pw.toUpperCase() === id) return fail('아이디와 다른 비밀번호를 써 주세요');
      if (await this.load(id)) return fail('이미 있는 아이디예요', 409);
      if (id === MASTER){
        if (this.over('m:' + ip, 5) || this.over('m:all', 30)) return fail('잠시 뒤에 다시 해 주세요', 429);
        if (!(await masterOk(b.master))) return fail('마스터 코드가 맞지 않아요', 403);
      }
      const u = { id, key: b64u(rand(32)), at: Date.now(), pet: null, book: [], rev: 0 };
      await this.setPassword(u, pw);
      const recovery = await this.setRecovery(u);
      await this.store(await this.rowKey(id), u);
      return json({ token: await this.token(u), id, recovery });
    }

    if (path === 'login'){
      const id = normId(b.id), pw = String(b.pw || '').slice(0, 200);
      if (this.over('l:' + ip, 30) || this.over('f:' + id, 8, false)) return fail('너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요', 429);
      const got = await this.load(id);
      // 없는 아이디도 같은 일을 하고 같은 말로 답한다 — 걸린 시간 · 말로 아이디가 있는지 떠보지 못하게
      const ok = got ? await this.pwOk(got.u, pw) : (await this.pwHash(pw, 'AAAAAAAAAAAAAAAAAAAAAA', ITER), false);
      if (!ok){ this.over('f:' + id, 8); return fail('아이디나 비밀번호가 맞지 않아요', 401); }
      this.clear('f:' + id);
      return json({ token: await this.token(got.u), ...this.out(got.u) });
    }

    if (path === 'recover'){
      const id = normId(b.id), pw = String(b.pw || '');
      if (this.over('r:' + ip, 20) || this.over('rf:' + id, 5, false)) return fail('너무 많이 틀렸어요. 10분 뒤에 다시 해 주세요', 429);
      if (pw.length < 8 || pw.length > 72) return fail('새 비밀번호는 8~72자로 해 주세요');
      const got = await this.load(id);
      const code = cleanRec(b.code);
      const ok = got && got.u.rhash && code.length === 16 && sameStr(got.u.rhash, await this.recHash(code, got.u.rsalt));
      if (!ok){ this.over('rf:' + id, 5); return fail('아이디나 복구 코드가 맞지 않아요', 401); }
      const u = got.u;
      await this.setPassword(u, pw);
      u.key = b64u(rand(32));                       // 다른 기기는 모두 끊는다
      const recovery = await this.setRecovery(u);   // 쓴 코드는 버리고 새 코드
      await this.store(got.k, u);
      this.clear('rf:' + id); this.clear('f:' + id);
      return json({ token: await this.token(u), recovery, ...this.out(u) });
    }

    // ─── 여기부터는 로그인한 사람만 ───
    const got = await this.who(request.headers.get('X-Raise'));
    if (!got) return fail('다시 로그인해 주세요', 401);
    const u = got.u;

    if (path === 'me') return json(this.out(u));

    this.seen.set(u.id, Date.now());
    if (this.seen.size > 20000) for (const [k, v] of this.seen) if (Date.now() - v > ONLINE_MS) this.seen.delete(k);

    if (path === 'save'){
      if (this.over('w:' + u.id, 240)) return fail('잠시 뒤에 다시 해 주세요', 429);
      this.pc.delete(u.id);
      if ((b.base | 0) !== (u.rev || 0)) return json({ conflict: true, ...this.out(u) }, 409);
      const pet = b.pet && typeof b.pet === 'object' ? b.pet : null;
      const book = Array.isArray(b.book) ? b.book.slice(0, 150) : [];
      if (JSON.stringify(pet).length > 6000 || JSON.stringify(book).length > 40000) return fail('너무 커요', 413);
      u.pet = pet; u.book = book; u.rev = (u.rev || 0) + 1;
      await this.store(got.k, u);
      return json({ rev: u.rev });
    }

    if (path === 'recovery-new'){
      if (this.over('f:' + u.id, 8, false) || !(await this.pwOk(u, b.pw))){ this.over('f:' + u.id, 8); return fail('비밀번호가 맞지 않아요', 401); }
      const recovery = await this.setRecovery(u);
      await this.store(got.k, u);
      return json({ recovery });
    }

    if (path === 'logout-all'){
      u.key = b64u(rand(32));
      await this.store(got.k, u);
      return json({ ok: true });
    }

    if (path === 'stats'){
      if (u.id !== MASTER) return fail('볼 수 없어요', 403);
      return json({ accounts: this.sql.exec('SELECT COUNT(*) AS c FROM acct').one().c });
    }

    if (path === 'delete'){
      if (u.id === MASTER) return fail('마스터 계정은 지울 수 없어요', 403);
      if (this.over('f:' + u.id, 8, false) || !(await this.pwOk(u, b.pw))){ this.over('f:' + u.id, 8); return fail('비밀번호가 맞지 않아요', 401); }
      await this.leaveAll(u);
      this.sql.exec('DELETE FROM acct WHERE k = ?', got.k);
      this.pc.delete(u.id);
      return json({ ok: true });
    }

    if (path.startsWith('fr-') || path.startsWith('tg-') || path.startsWith('fight') || path.startsWith('walk') ||
        ['social', 'view', 'chat', 'say', 'move', 'catch', 'run', 'buy', 'gift', 'equip', 'gf-ok'].includes(path)) return this.social(path, b, u);

    return fail('없는 길이에요', 404);
  }

  /** 지우는 계정 — 친구들의 목록에서 빠지고, 글을 지우고, 하던 파이트는 진다 */
  async leaveAll(u){
    const me = await this.loadSoc(u.id);
    if (me.s.fight){
      const x = await this.loadFight(me.s.fight);
      if (x && !x.f.over){ B.end(x.f, x.f.a.id === u.id ? 'b' : 'a', `${u.id}(이)가 떠났어요`); await this.pay(x); await this.storeFight(x); }
    }
    const ids = new Set([...me.s.f, ...me.s.i, ...me.s.o, ...me.s.ti, me.s.tg, me.s.to, me.s.fq && me.s.fq.id, me.s.fo && me.s.fo.id].filter(Boolean));
    for (const id of ids){
      const you = await this.loadSoc(id);
      if (!(await this.load(id))) continue;
      this.cut(me, you);
      await this.storeSoc(you);
      this.sql.exec('DELETE FROM chat WHERE k = ?', await this.pairKey(u.id, id));
    }
    this.sql.exec('DELETE FROM soc WHERE k = ?', me.k);
  }

  async social(path, b, u){
    const now = Date.now();
    const me = await this.loadSoc(u.id);
    const S = me.s;
    let dirty = this.tidy(S, now);
    const save = async (...xs) => { for (const x of xs) await this.storeSoc(x); };
    const other = async raw => {
      const id = normId(raw);
      if (!ID_RE.test(id) || id === u.id) return null;
      const acct = await this.load(id);
      return acct ? { id, acct, soc: await this.loadSoc(id) } : null;
    };
    const isFriend = id => S.f.includes(id);

    if (path === 'social'){
      const f = [];
      for (const id of S.f) f.push({ id, on: this.online(id), pet: await this.card(id), n: this.chatN(await this.pairKey(u.id, id)) });
      let fight = null;
      if (S.fight){
        const x = await this.loadFight(S.fight);
        if (x) fight = { fid: x.f.fid, over: x.f.over }; else { S.fight = null; dirty = true; }
      }
      if (dirty) await save(me);
      return json({ f, i: S.i, o: S.o, b: S.b, ti: S.ti, to: S.to, fq: S.fq, fo: S.fo, fight,
        tg: S.tg ? { id: S.tg, on: this.online(S.tg), pet: await this.card(S.tg) } : null,
        bt: { w: S.bt.w | 0, l: S.bt.l | 0, pts: B.cleanPts(S.bt.pts), rest: S.bt.rest || 0 }, now, ...this.bag(S, u) });
    }

    /* ─── 산책 (실제 걸음) ─── */
    if (path === 'walk'){
      const lat = +b.lat, lng = +b.lng, acc = +b.acc || 999;
      if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return fail('위치가 이상해요');
      const day = kday(now);
      const w = S.wk || (S.wk = { m: 0, need: rnd(90, 200), day, dm: 0 });
      if (w.day !== day){ w.day = day; w.dm = 0; }
      let weak = false;
      if (now - (w.t || 0) >= 3000){
        if (acc > WALK_ACC) weak = true;
        else if (w.lat == null){ w.lat = +lat.toFixed(5); w.lng = +lng.toFixed(5); w.t = now; }
        else {
          const d = hav(w.lat, w.lng, lat, lng), dt = Math.max(1, (now - w.t) / 1000);
          if (d >= Math.max(8, acc * 0.6)){
            const v = d / dt;
            if (v <= WALK_SPEED && dt <= WALK_GAP){
              w.m += d; w.dm += d; w.v = v; w.gt = now;
              const pet = u.pet;              // 친밀도 — 지금 키우는 아이와 함께 다닌 거리
              if (pet){ if (!S.bond || S.bond.born !== pet.born) S.bond = { born: pet.born, m: 0 }; S.bond.m += d; }
            } else w.v = 0;
            w.lat = +lat.toFixed(5); w.lng = +lng.toFixed(5); w.t = now;
          } else if (now - w.t > 15000) w.v = 0;     // 15초 넘게 제자리 — 멈춘 것
        }
        if (!S.enc && w.m >= w.need && !((w.v || 0) > WALK_SLOW)){ S.enc = newEnc(); w.m = 0; w.need = rnd(90, 200); }
        await save(me);
      }
      return json({ ...this.walkOut(S, u), weak });
    }
    if (path === 'walk-steps'){
      const n = Math.max(0, Math.min(40, b.n | 0));
      const day = kday(now);
      const w = S.wk || (S.wk = { m: 0, need: rnd(90, 200), day, dm: 0 });
      if (w.day !== day){ w.day = day; w.dm = 0; }
      const k = Math.min(n, Math.floor(Math.min(60000, now - (w.st || 0)) / 1000 * STEP_RATE));
      w.st = now;
      let d = 0;
      if (k > 0 && !(now - (w.gt || 0) < STEP_GPS)){
        d = k * STEP_M; w.m += d; w.dm += d;
        const pet = u.pet;
        if (pet){ if (!S.bond || S.bond.born !== pet.born) S.bond = { born: pet.born, m: 0 }; S.bond.m += d; }
      }
      if (!S.enc && w.m >= w.need && !((w.v || 0) > WALK_SLOW)){ S.enc = newEnc(); w.m = 0; w.need = rnd(90, 200); }
      await save(me);
      return json({ ...this.walkOut(S, u), steps: d ? k : 0 });
    }
    if (path === 'walk-stop'){                 // 멈추면 마지막 자리를 지운다 (걸은 거리만 남긴다)
      if (S.wk){ delete S.wk.lat; delete S.wk.lng; delete S.wk.t; await save(me); }
      if (S.wk) S.wk.v = 0;
      return json(this.walkOut(S, u));
    }
    if (path === 'catch' || path === 'run'){
      const e = S.enc;
      if (!e) return fail('만난 아이가 없어요', 404);
      if (path === 'run'){ S.enc = null; await save(me); return json({ ok: true, ...this.bag(S, u) }); }
      if (this.over('ct:' + u.id, 120)) return fail('잠시 뒤에 다시 해 주세요', 429);
      const q = Math.max(0, Math.min(1, +b.q || 0));
      const ok = Math.random() < Math.min(0.97, CATCH_BASE[e.stage] * (0.55 + 0.75 * q));
      let reward = null, fled = false;
      if (ok){
        reward = rollReward(e.stage);
        if (reward.coin) S.coin = (S.coin | 0) + reward.coin;
        else S.inv[reward.item] = Math.min(INV_MAX, (S.inv[reward.item] | 0) + 1);
        S.dex = [{ type: e.type, sp: e.sp, stage: e.stage, at: now }, ...(S.dex || [])].slice(0, DEX_MAX);
        S.enc = null;
      } else if (--e.tries <= 0){ S.enc = null; fled = true; }
      await save(me);
      return json({ caught: ok, fled, tries: e.tries, reward, enc: S.enc, ...this.bag(S, u) });
    }

    /* ─── 스토어 · 가방 · 선물 ─── */
    if (path === 'buy' || path === 'gift'){
      const key = String(b.item || '');
      const it = ITEMS[key];
      if (!it) return fail('없는 물건이에요');
      if (this.over('buy:' + u.id, 120)) return fail('잠시 뒤에 다시 해 주세요', 429);
      const toId = b.to ? normId(b.to) : '';
      let y = null;
      if (toId){
        if (!isFriend(toId)) return fail('친구에게만 선물할 수 있어요', 403);
        y = await other(toId);
        if (!y) return fail('없는 아이디예요', 404);
      } else if (path === 'gift') return fail('누구에게 줄지 골라 주세요');
      if (path === 'buy'){
        if ((S.coin | 0) < it.p) return fail(`메타코인이 모자라요 (${it.p - (S.coin | 0)} 더 필요해요)`);
        S.coin -= it.p;
      } else {
        if (!((S.inv[key] | 0) > 0)) return fail('가방에 없는 물건이에요');
        S.inv[key]--;
        if (!S.inv[key]){ delete S.inv[key]; for (const sl in S.look) if (S.look[sl] === key) delete S.look[sl]; }
      }
      const tgt = y ? y.soc.s : S;
      if ((tgt.inv[key] | 0) >= INV_MAX) return fail('더 넣을 수 없어요 (한 가지에 99개까지)');
      tgt.inv[key] = (tgt.inv[key] | 0) + 1;
      if (y){ y.soc.s.gf = [{ f: u.id, i: key, at: now }, ...(y.soc.s.gf || [])].slice(0, GF_MAX); this.pc.delete(y.id); }
      await save(me); if (y) await save(y.soc);
      return json({ ok: true, msg: y ? `${y.id}에게 ${it.n}(을)를 선물했어요 🎁` : `${it.n}(을)를 샀어요`, ...this.bag(S, u) });
    }
    if (path === 'equip'){
      const pet = u.pet;
      if (b.item){
        const key = String(b.item), it = ITEMS[key];
        if (!it || !((S.inv[key] | 0) > 0)) return fail('가방에 없는 물건이에요');
        if (!pet || !(pet.stage > 0)) return fail('깨어난 아이만 입을 수 있어요');
        if (!fits(key, pet.type)) return fail('이 아이에게는 맞지 않아요');
        S.look = { ...cleanLook(S.look, pet.type), [it.s]: key };
      } else if (b.slot) delete S.look[String(b.slot)];
      this.pc.delete(u.id);
      await save(me);
      return json({ ok: true, ...this.bag(S, u) });
    }
    if (path === 'gf-ok'){ S.gf = []; await save(me); return json({ ok: true, ...this.bag(S, u) }); }

    /* ─── 친구 신청 · 받기 · 끊기 ─── */
    if (path === 'fr-req'){
      if (this.over('fr:' + u.id, 60)) return fail('잠시 뒤에 다시 해 주세요', 429);
      const to = normId(b.to);
      if (to === u.id) return fail('나 자신은 친구로 더할 수 없어요');
      if (!ID_RE.test(to)) return fail(ID_WHY);
      const y = await other(to);
      if (!y) return fail('없는 아이디예요', 404);
      if (S.b.includes(to)) return fail('차단한 아이디예요. 차단을 먼저 풀어 주세요');
      if (isFriend(to)) return json({ ok: true, msg: '이미 친구예요' });
      if (y.soc.s.b.includes(u.id)) return json({ ok: true, msg: '친구 신청을 보냈어요' });   // 막힌 줄 모르게
      if (S.f.length >= FR_MAX) return fail(`친구는 ${FR_MAX}명까지예요`);
      if (S.i.includes(to)){       // 상대가 먼저 보냈다 — 바로 친구
        this.befriend(me, y.soc); await save(me, y.soc);
        return json({ ok: true, msg: `${to}와(과) 친구가 되었어요`, friend: true });
      }
      if (y.soc.s.i.length >= IN_MAX && !y.soc.s.i.includes(u.id)) return fail('상대가 받은 신청이 너무 많아요');
      y.soc.s.i = addTo(y.soc.s.i, u.id, IN_MAX); S.o = addTo(S.o, to, IN_MAX);
      await save(me, y.soc);
      return json({ ok: true, msg: '친구 신청을 보냈어요' });
    }
    if (path === 'fr-ok'){
      const y = await other(b.id);
      if (!y || !S.i.includes(y.id)){ S.i = rm(S.i, normId(b.id)); await save(me); return fail('신청이 없어졌어요', 404); }
      if (S.f.length >= FR_MAX) return fail(`친구는 ${FR_MAX}명까지예요`);
      this.befriend(me, y.soc); await save(me, y.soc);
      return json({ ok: true });
    }
    if (path === 'fr-no' || path === 'fr-del' || path === 'fr-block'){
      const id = normId(b.id);
      if (!ID_RE.test(id) || id === u.id) return fail('잘못된 아이디예요');
      const you = await this.loadSoc(id);
      const exists = !!(await this.load(id));
      if (path === 'fr-no'){ S.i = rm(S.i, id); S.o = rm(S.o, id); you.s.o = rm(you.s.o, u.id); you.s.i = rm(you.s.i, u.id); }
      else {
        this.cut(me, you);
        this.sql.exec('DELETE FROM chat WHERE k = ?', await this.pairKey(u.id, id));
        if (path === 'fr-block') S.b = addTo(S.b, id, BLOCK_MAX);
      }
      await save(me); if (exists) await save(you);
      return json({ ok: true });
    }
    if (path === 'fr-unblock'){
      S.b = rm(S.b, normId(b.id)); await save(me);
      return json({ ok: true });
    }

    /* ─── 친구 구경 ─── */
    if (path === 'view'){
      const id = normId(b.id);
      if (id !== u.id && !isFriend(id)) return fail('친구만 볼 수 있어요', 403);
      const acct = id === u.id ? { u } : await this.load(id);
      if (!acct) return fail('없는 아이디예요', 404);
      const ys = id === u.id ? me : await this.loadSoc(id);
      const pet = acct.u.pet;
      if (this.fixBt(ys.s, pet)) await save(ys);
      const pc = cardOf(pet);
      if (pc) pc.look = cleanLook(ys.s.look, pc.type);
      return json({ id, on: id === u.id || this.online(id), pet: pc, st: pet ? B.statsOf(pet, ys.s.bt.pts) : null,
        bt: { w: ys.s.bt.w | 0, l: ys.s.bt.l | 0, pts: B.cleanPts(ys.s.bt.pts), rest: ys.s.bt.rest || 0 },
        why: B.whyNot(pet, ys.s.bt.rest, now), tg: S.tg === id, since: acct.u.at || 0, bond: this.bondFor(ys.s, pet).lv });
    }

    /* ─── 채팅 ─── */
    if (path === 'chat' || path === 'say'){
      const id = normId(b.id);
      if (!isFriend(id)) return fail('친구와만 이야기할 수 있어요', 403);
      const k = await this.pairKey(u.id, id);
      if (path === 'say'){
        if (this.over('say:' + u.id, 120)) return fail('너무 빨리 보내고 있어요. 잠시 뒤에 보내 주세요', 429);
        const t = String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, MSG_MAX);
        if (!t) return fail('보낼 말을 적어 주세요');
        const n = this.chatN(k) + 1;
        this.sql.exec('INSERT INTO chat (k, n, data) VALUES (?, ?, ?)', k, n, await this.seal(k + ':' + n, { f: u.id, t, at: now }));
        if (n > CHAT_KEEP) this.sql.exec('DELETE FROM chat WHERE k = ? AND n <= ?', k, n - CHAT_KEEP);
      }
      const before = Math.floor(+b.before) || 0;
      const rows = (before > 0
        ? this.sql.exec('SELECT n, data FROM chat WHERE k = ? AND n < ? ORDER BY n DESC LIMIT 31', k, before)
        : this.sql.exec('SELECT n, data FROM chat WHERE k = ? ORDER BY n DESC LIMIT 31', k)).toArray();
      const more = rows.length > 30;
      const msgs = [];
      for (const r of rows.slice(0, 30).reverse()){
        const m = await this.open(k + ':' + r.n, r.data);
        if (m) msgs.push({ n: r.n, me: m.f === u.id, t: m.t, at: m.at });
      }
      return json({ msgs, more, n: this.chatN(k), on: this.online(id) });
    }

    /* ─── 함께 있기 ─── */
    if (path === 'tg-ask'){
      const y = await other(b.to);
      if (!y || !isFriend(y.id)) return fail('친구에게만 신청할 수 있어요', 403);
      if (S.tg === y.id) return json({ ok: true, msg: '이미 함께 있어요' });
      if (S.ti.includes(y.id)) return this.social('tg-ok', { id: y.id }, u);
      y.soc.s.ti = addTo(y.soc.s.ti, u.id, 20); S.to = y.id;
      await save(me, y.soc);
      return json({ ok: true, msg: '함께 있기를 신청했어요' });
    }
    if (path === 'tg-ok'){
      const y = await other(b.id);
      if (!y || !S.ti.includes(y.id) || !isFriend(y.id)){ S.ti = rm(S.ti, normId(b.id)); await save(me); return fail('신청이 없어졌어요', 404); }
      // 전에 함께 있던 사람들과는 헤어진다
      for (const x of [me, y.soc]){
        const old = x.s.tg;
        if (old && old !== (x === me ? y.id : u.id)){ const o = await this.loadSoc(old); if (o.s.tg === x.s.id) o.s.tg = null; await save(o); }
      }
      S.tg = y.id; y.soc.s.tg = u.id;
      S.ti = rm(S.ti, y.id); y.soc.s.ti = rm(y.soc.s.ti, u.id);
      if (S.to === y.id) S.to = null;
      if (y.soc.s.to === u.id) y.soc.s.to = null;
      await save(me, y.soc);
      return json({ ok: true });
    }
    if (path === 'tg-no'){
      const id = normId(b.id);
      S.ti = rm(S.ti, id);
      if (ID_RE.test(id) && await this.load(id)){ const you = await this.loadSoc(id); if (you.s.to === u.id){ you.s.to = null; await save(you); } }
      await save(me);
      return json({ ok: true });
    }
    if (path === 'tg-end'){
      const id = S.tg || S.to;
      if (id && await this.load(id)){ const you = await this.loadSoc(id); if (you.s.tg === u.id) you.s.tg = null; you.s.ti = rm(you.s.ti, u.id); await save(you); }
      S.tg = null; S.to = null;
      await save(me);
      return json({ ok: true });
    }

    /* ─── 파이트 ─── */
    const live = async s => {          // 끝나지 않은 판이 있는가
      if (!s.fight) return false;
      const x = await this.loadFight(s.fight);
      return !!(x && !x.f.over);
    };
    if (path === 'fight-ask' || path === 'fight-ok'){
      const y = await other(path === 'fight-ask' ? b.to : b.id);
      if (!y || !isFriend(y.id)) return fail('친구와만 싸울 수 있어요', 403);
      const myPet = u.pet, yourPet = y.acct.u.pet;
      if (this.fixBt(S, myPet)) dirty = true;
      if (this.fixBt(y.soc.s, yourPet)) await save(y.soc);
      const mine = B.whyNot(myPet, S.bt.rest, now);
      if (mine){ if (dirty) await save(me); return fail('내 아이가 ' + mine); }
      const yours = B.whyNot(yourPet, y.soc.s.bt.rest, now);
      if (yours){ if (dirty) await save(me); return fail(`${y.id}의 아이가 ${yours}`); }
      if (await live(S)) return fail('이미 파이트 중이에요');
      if (await live(y.soc.s)) return fail(`${y.id}(은)는 다른 파이트 중이에요`);
      if (path === 'fight-ask'){
        if (this.over('fa:' + u.id, 40)) return fail('잠시 뒤에 다시 해 주세요', 429);
        y.soc.s.fq = { id: u.id, at: now }; S.fo = { id: y.id, at: now };
        await save(me, y.soc);
        return json({ ok: true });
      }
      if (!S.fq || S.fq.id !== y.id) return fail('신청이 없어졌어요', 404);
      const fid = b64u(rand(9));
      const sa = B.side(y.id, yourPet, y.soc.s.bt.pts), sb = B.side(u.id, myPet, S.bt.pts);
      sa.look = cleanLook(y.soc.s.look, yourPet.type); sb.look = cleanLook(S.look, myPet.type);
      const x = { k: await this.fightKey(fid), f: B.newFight(fid, sa, sb, now) };
      await this.storeFight(x);
      for (const old of [S.fight, y.soc.s.fight]) if (old) this.sql.exec('DELETE FROM fight WHERE k = ?', await this.fightKey(old));
      S.fight = fid; y.soc.s.fight = fid; S.fq = null; y.soc.s.fo = null;
      await save(me, y.soc);
      return json({ ok: true, fight: this.fightView(x.f, u.id) });
    }
    if (path === 'fight-no'){
      const id = normId(b.id);
      if (S.fq && S.fq.id === id) S.fq = null;
      if (ID_RE.test(id) && await this.load(id)){ const you = await this.loadSoc(id); if (you.s.fo && you.s.fo.id === u.id){ you.s.fo = null; await save(you); } }
      await save(me);
      return json({ ok: true });
    }
    if (path === 'fight-cancel'){
      const id = S.fo && S.fo.id;
      if (id && await this.load(id)){ const you = await this.loadSoc(id); if (you.s.fq && you.s.fq.id === u.id){ you.s.fq = null; await save(you); } }
      S.fo = null; await save(me);
      return json({ ok: true });
    }
    if (path === 'fight' || path === 'move' || path === 'fight-quit' || path === 'fight-done'){
      const x = await this.loadFight(S.fight);
      if (!x){ if (S.fight){ S.fight = null; await save(me); } return path === 'fight-done' ? json({ ok: true }) : fail('파이트가 없어요', 404); }
      const f = x.f, mk = f.a.id === u.id ? 'a' : 'b';
      if (path === 'fight-done'){
        if (!f.over) return fail('아직 끝나지 않았어요');
        S.fight = null; await save(me);
        const yid = f[mk === 'a' ? 'b' : 'a'].id;
        const you = await this.load(yid) ? await this.loadSoc(yid) : null;
        if (!you || you.s.fight !== f.fid) this.sql.exec('DELETE FROM fight WHERE k = ?', x.k);
        return json({ ok: true });
      }
      let changed = false;
      if (path === 'move' && !f.over){
        const i = Math.floor(+b.i);
        if ((b.turn | 0) !== f.turn) return json({ fight: this.fightView(f, u.id), stale: true });
        if (!(i >= 0 && i < 4)) return fail('잘못된 기술이에요');
        f[mk].pick = i; f[mk].miss = 0; changed = true;
      }
      if (path === 'fight-quit' && !f.over){ B.end(f, mk === 'a' ? 'b' : 'a', `${f[mk].name || u.id}(이)가 항복했어요`); changed = true; }
      if (B.settle(f, now)) changed = true;
      if (f.over && !f.paid){ await this.pay(x); changed = true; }
      if (changed) await this.storeFight(x);
      return json({ fight: this.fightView(f, u.id) });
    }

    return fail('없는 길이에요', 404);
  }

  /** 내 지갑 · 가방 · 입은 것 · 받은 선물 · 잡은 아이 · 산책 */
  bag(S, u){
    return { coin: S.coin | 0, inv: S.inv || {}, look: cleanLook(S.look, u.pet && u.pet.type), gf: S.gf || [], dex: S.dex || [], ...this.walkOut(S, u) };
  }
  walkOut(S, u){
    const w = S.wk, day = kday(Date.now());
    return { walk: { m: w ? Math.round(w.m) : 0, need: w ? w.need : 150, dm: w && w.day === day ? Math.round(w.dm) : 0, drive: !!(w && w.v > WALK_SLOW) },
      enc: S.enc || null, bond: this.bondFor(S, u && u.pet) };
  }
  /** 지금 아이의 친밀도 (새 알이면 처음부터) */
  bondFor(S, pet){
    return bondOf(pet && S.bond && S.bond.born === pet.born ? S.bond.m : 0);
  }

  befriend(a, b){
    for (const [x, y] of [[a, b], [b, a]]){
      x.s.i = rm(x.s.i, y.s.id); x.s.o = rm(x.s.o, y.s.id);
      x.s.f = addTo(x.s.f, y.s.id, FR_MAX);
    }
  }
}
