/*
 * 메타버셜 월드의 실시간 버스 (사용자 요청 — '강남역으로 다니는 버스들을 실시간으로, 시간에 맞춰서').
 * 자료: 서울특별시 버스정보시스템 공공 API (ws.bus.go.kr) — 정류소정보 · 노선정보 · 버스위치정보.
 *
 * - 인증키는 Worker 비밀 BUS_API_KEY 에만 둔다. 저장소 · 응답 · 오류 글 어디에도 싣지 않는다 (clean).
 * - 하루 호출 수에 한도가 있다 → 세상에 하나뿐인 객체(BusHub)가 받아 두고 모두가 나눠 쓴다.
 *   노선 목록 · 경로 · 정류장은 이레에 한 번, 위치는 누군가 보고 있을 때만, 남은 횟수가 줄면 뜸하게 (gap).
 * - 폰이 보내는 것은 노선 번호뿐이다 (자리는 보내지 않는다).
 *
 * POST /api/bus/routes            → { routes: [{ id, no, type, path: [[lng,lat]…][], st: [[순번, lng, lat]…] }], more }
 * POST /api/bus/pos { ids: […8] } → { at, pos: { 노선: { at, gap, b: [[차, 구간 순번, 구간 안 비율, lng, lat, 정류장에 섰나]…] } }, left }
 */
import { DurableObject } from 'cloudflare:workers';

const API = 'http://ws.bus.go.kr/api/rest/';
const HUB = { lat: 37.49794, lng: 127.02762, stop: 420, keep: 3600 };      // 강남역 — 둘레 stop(m) 의 정류장에 서는 노선, 경로는 keep(m) 안만
const WEEK = 7 * 86400000, MAX_ROUTES = 45, STEP = 6;                      // STEP: 요청 하나에 새로 받는 수
const DAY_MAX = 950;                                                       // 서비스마다 하루에 쓰는 수 (개발 계정 한도 1000 아래)
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const kday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const r5 = v => Math.round(num(v) * 1e5) / 1e5;
const far = (lng, lat) => Math.hypot((lng - HUB.lng) * 88300, (lat - HUB.lat) * 110540);

const hits = new Map();
export async function handleBus(request, env){
  if (request.method !== 'POST') return json({ error: '없는 길이에요' }, 405);
  if (!env.BUS_API_KEY || !env.BUS) return json({ error: '버스 정보가 준비되지 않았어요' }, 503);
  const ip = request.headers.get('CF-Connecting-IP') || 'local', now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (h.length >= 60) return json({ error: '잠시 뒤에 다시 해 주세요' }, 429);
  h.push(now); hits.set(ip, h); if (hits.size > 5000) hits.clear();
  const text = await request.text();
  if (text.length > 500) return json({ error: '너무 길어요' }, 413);
  return env.BUS.get(env.BUS.idFromName('seoul')).fetch(new Request('https://bus' + new URL(request.url).pathname, { method: 'POST', body: text }));
}

export class BusHub extends DurableObject {
  constructor(ctx, env){
    super(ctx, env);
    this.pos = new Map();       // 노선 → { at, b }
    this.busy = new Map();      // 노선 → 받는 중인 약속
    this.cat = null; this.use = null; this.bad = null;
    ctx.blockConcurrencyWhile(async () => { this.cat = await ctx.storage.get('cat') || null; this.use = await ctx.storage.get('use') || null; });
  }
  clean(s){ const k = this.env.BUS_API_KEY; return String(s).split(k).join('***').split(encodeURIComponent(k)).join('***').replace(/\s+/g, ' ').slice(0, 160); }
  async count(svc){
    const d = kday(); if (!this.use || this.use.d !== d) this.use = { d, n: {} };
    if ((this.use.n[svc] || 0) >= DAY_MAX) throw new Error('오늘 쓸 수 있는 횟수를 다 썼어요');
    this.use.n[svc] = (this.use.n[svc] || 0) + 1;
    await this.ctx.storage.put('use', this.use);
  }
  /** 한 번 묻기 → itemList. 결과 없음(headerCd 4)은 빈 목록 */
  async ask(op, q){
    const svc = op.split('/')[0];
    await this.count(svc);
    const key = this.env.BUS_API_KEY.trim();
    const url = `${API}${op}?serviceKey=${key.includes('%') ? key : encodeURIComponent(key)}&resultType=json&${new URLSearchParams(q)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(9000) }), t = await r.text();
    let j; try { j = JSON.parse(t); } catch (_){ throw new Error(this.clean(`${svc} ${r.status} ${t}`)); }
    const c = j.msgHeader && String(j.msgHeader.headerCd);
    if (c === '4') return [];
    if (c !== '0') throw new Error(this.clean(`${svc} ${r.status} ${c} ${j.msgHeader ? j.msgHeader.headerMsg : t}`));
    const l = j.msgBody && j.msgBody.itemList; return Array.isArray(l) ? l : l ? [l] : [];
  }
  /** 노선 목록을 조금씩 채운다 — 정류장 → 정류장마다 노선 → 노선마다 경로 · 정류장 */
  async grow(){
    let c = this.cat;
    if (!c || (c.done && Date.now() - c.at > WEEK)) c = this.next || { at: Date.now(), stops: null, si: 0, found: {}, routes: [], done: false };
    if (c !== this.cat) this.next = c;          // 도중에 막혀도 받은 데까지는 남긴다
    let left = STEP;
    if (!c.stops){
      const s = await this.ask('stationinfo/getStationByPos', { tmX: HUB.lng, tmY: HUB.lat, radius: HUB.stop }); left--;
      c.stops = [...new Set(s.map(x => String(x.arsId || '')).filter(a => a && a !== '0'))].slice(0, 30);
    }
    while (left > 0 && c.si < c.stops.length){
      const l = await this.ask('stationinfo/getRouteByStation', { arsId: c.stops[c.si] }); left--; c.si++;
      for (const x of l) if (x.busRouteId && !c.found[x.busRouteId]) c.found[x.busRouteId] = [String(x.busRouteAbrv || x.busRouteNm || ''), num(x.busRouteType)];
    }
    if (c.si >= c.stops.length){
      if (!c.order) c.order = Object.keys(c.found).filter(id => [1, 2, 3, 4, 5, 6].includes(c.found[id][1])).sort((a, b) => a < b ? -1 : 1).slice(0, MAX_ROUTES);      // 경기 · 인천 버스는 서울 자료에 위치가 없다
      while (left > 1 && c.routes.length < c.order.length){
        const id = c.order[c.routes.length];
        const p = await this.ask('busRouteInfo/getRoutePath', { busRouteId: id }), s = await this.ask('busRouteInfo/getStaionByRoute', { busRouteId: id }); left -= 2;
        const path = []; let run = null;
        for (const q of p){ const lng = num(q.gpsX), lat = num(q.gpsY); if (far(lng, lat) < HUB.keep){ if (!run) path.push(run = []); run.push([r5(lng), r5(lat)]); } else run = null; }
        const st = s.filter(q => far(num(q.gpsX), num(q.gpsY)) < HUB.keep + 900).map(q => [num(q.seq), r5(q.gpsX), r5(q.gpsY)]);
        c.routes.push({ id, no: c.found[id][0], type: c.found[id][1], path: path.filter(a => a.length > 1), st });
      }
      if (c.routes.length >= c.order.length) c.done = true;
    }
    if (c.done || !this.cat || !this.cat.done){ if (this.cat !== c) this.saved = 0; this.cat = c; this.next = null; await this.save(); }      // 옛 목록은 새것이 다 될 때까지 쓴다
  }
  async save(){       // 한 값에 128KB 까지라 노선마다 따로 적는다
    const { routes, ...head } = this.cat;
    await this.ctx.storage.put('cat', { ...head, n: routes.length, routes: [] });
    for (let i = this.saved || 0; i < routes.length; i++) await this.ctx.storage.put('r:' + i, routes[i]);
    this.saved = routes.length;
  }
  async fetch(request){
    const op = new URL(request.url).pathname.split('/').pop();
    let b = {}; try { b = JSON.parse(await request.text()) || {}; } catch (_){}
    if (this.cat && !this.cat.routes.length && this.cat.n){
      const m = await this.ctx.storage.list({ prefix: 'r:' });
      for (let i = 0; i < this.cat.n; i++) if (m.get('r:' + i)) this.cat.routes.push(m.get('r:' + i));
      this.saved = this.cat.routes.length;
    }
    if (op === 'check'){        // 키가 서비스마다 살아 있는가 — 10분에 한 번만 (키를 막 신청하면 서비스마다 켜지는 때가 다르다)
      if (!this.chk || Date.now() - this.chk.at > 600000){
        const o = {}; this.chk = { at: Date.now(), o };
        const t = async (n, f) => { try { o[n] = await f(); } catch (e){ o[n] = this.clean(e && e.message || e); } };
        const key = this.env.BUS_API_KEY.trim();
        // 보내는 꼴이 틀렸는지 가린다 — 이름 · 주소 · 형식을 바꿔 보고, 틀린 키의 답과 견준다 (키는 글자 수만 알린다)
        const raw = (n, u) => t(n, async () => { const r = await fetch(u, { signal: AbortSignal.timeout(9000) }); return r.status + ' ' + this.clean(await r.text()); });
        const P = 'ws.bus.go.kr/api/rest/buspos/getBusPosByRtid?', Q = 'busRouteId=100100025', bad = '0'.repeat(63) + '1';
        o['키 글자 수'] = `${this.env.BUS_API_KEY.length} (다듬으면 ${key.length}, 16진수 ${/^[0-9a-f]+$/.test(key)})`;
        await Promise.all([
          raw('이름 ServiceKey', `http://${P}ServiceKey=${encodeURIComponent(key)}&${Q}`),
          raw('XML', `http://${P}serviceKey=${encodeURIComponent(key)}&${Q}`),
          raw('https', `https://${P}serviceKey=${encodeURIComponent(key)}&${Q}`),
          raw('틀린 키', `http://${P}serviceKey=${bad}&${Q}`),
          raw('키 없음', `http://${P}${Q}`),
          raw('경기 틀린 키', `https://apis.data.go.kr/6410000/buslocationservice/v2/getBusLocationListv2?serviceKey=${bad}&routeId=200000085&format=json`),
          t('정류소정보', async () => 'ok ' + (await this.ask('stationinfo/getStationByPos', { tmX: HUB.lng, tmY: HUB.lat, radius: 100 })).length),
          t('노선정보', async () => 'ok ' + (await this.ask('busRouteInfo/getBusRouteList', { strSrch: '146' })).length),
          t('버스위치', async () => 'ok ' + (await this.ask('buspos/getBusPosByRtid', { busRouteId: '100100025' })).length),
          t('경기위치', async () => { const r = await fetch(`https://apis.data.go.kr/6410000/buslocationservice/v2/getBusLocationListv2?serviceKey=${key.includes('%') ? key : encodeURIComponent(key)}&routeId=200000085&format=json`, { signal: AbortSignal.timeout(9000) }); return r.status + ' ' + this.clean(await r.text()); }),
        ]);
      }
      return json(this.chk);
    }
    if (op === 'routes'){
      if (!this.cat || !this.cat.done || Date.now() - this.cat.at > WEEK){
        if (this.bad && Date.now() - this.bad.at < 60000) return json({ error: '버스 정보를 받지 못했어요', why: this.bad.why, routes: this.cat ? this.cat.routes : [] }, this.cat && this.cat.routes.length ? 200 : 502);
        this.growing = this.growing || this.grow().finally(() => { this.growing = null; });
        try { await this.growing; this.bad = null; } catch (e){ this.bad = { at: Date.now(), why: this.clean(e && e.message || e) }; }
      }
      if (!this.cat) return json({ error: '버스 정보를 받지 못했어요', why: this.bad && this.bad.why }, 502);
      return json({ routes: this.cat.routes, more: !this.cat.done, stops: this.cat.stops ? this.cat.stops.length : 0, of: this.cat.order ? this.cat.order.length : null, why: this.bad ? this.bad.why : undefined });
    }
    if (op === 'pos'){
      const know = new Set((this.cat ? this.cat.routes : []).map(r => r.id));
      const ids = [...new Set(Array.isArray(b.ids) ? b.ids.map(String) : [])].filter(id => know.has(id)).slice(0, 8);
      const d = kday(), used = this.use && this.use.d === d ? this.use.n.buspos || 0 : 0, left = DAY_MAX - used;
      const gap = left > 600 ? 30000 : left > 300 ? 45000 : left > 100 ? 75000 : 120000;
      await Promise.all(ids.map(id => {
        const p = this.pos.get(id);
        if (p && Date.now() - p.at < gap) return null;
        if (!this.busy.has(id)) this.busy.set(id, this.ask('buspos/getBusPosByRtid', { busRouteId: id }).then(l => {
          this.pos.set(id, { at: Date.now(), b: l.filter(x => String(x.isrunyn) !== '0').map(x => {
            const lng = num(x.gpsX), lat = num(x.gpsY), full = num(x.fullSectDist);
            return [String(x.vehId), num(x.sectOrd), full > 0 ? Math.round(Math.max(0, Math.min(1, num(x.sectDist) / full)) * 1000) / 1000 : 0, r5(lng), r5(lat), String(x.stopFlag) === '1' ? 1 : 0];
          }).filter(x => far(x[3], x[4]) < HUB.keep) });
        }).catch(e => { this.bad = { at: Date.now(), why: this.clean(e && e.message || e) }; if (p) p.at = Date.now() - gap + 15000; else this.pos.set(id, { at: Date.now() - gap + 15000, b: [] }); }).finally(() => this.busy.delete(id)));
        return this.busy.get(id);
      }));
      const pos = {}; for (const id of ids){ const p = this.pos.get(id); if (p) pos[id] = p; }
      return json({ now: Date.now(), gap, left, pos, why: this.bad && Date.now() - this.bad.at < 60000 ? this.bad.why : undefined });
    }
    return json({ error: '없는 길이에요' }, 404);
  }
}
