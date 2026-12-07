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
const enc = new TextEncoder(), dec = new TextDecoder();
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
  return stub.fetch(new Request('https://vault' + url.pathname, { method: 'POST', body: text, headers: {
    'Content-Type': 'application/json',
    'X-Raise': request.headers.get('X-Raise') || '',
    'X-Ip': request.headers.get('CF-Connecting-IP') || 'local',
  } }));
}

export class RaiseVault extends DurableObject {
  constructor(ctx, env){
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.tries = new Map();
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS acct (k TEXT PRIMARY KEY, data TEXT NOT NULL)');
    });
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

  async fetch(request){
    const path = new URL(request.url).pathname.replace('/api/raise/', '');
    const ip = request.headers.get('X-Ip') || 'local';
    let b = {};
    try { b = await request.json(); } catch (_){}
    if (!b || typeof b !== 'object') b = {};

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

    if (path === 'save'){
      if (this.over('w:' + u.id, 240)) return fail('잠시 뒤에 다시 해 주세요', 429);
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
      this.sql.exec('DELETE FROM acct WHERE k = ?', got.k);
      return json({ ok: true });
    }

    return fail('없는 길이에요', 404);
  }
}
