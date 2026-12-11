/*
 * 레이즈 — 산책 · 잡기 · 스토어 · 가방 · 선물 (사용자 요청: "이동하다가 캐릭터를 랜덤하게 만나서 잡으면 옷 · 효과 · 메타코인 중 하나",
 * "각 캐릭터에 알맞는 옷 또는 효과를 스토어에서 선물", 이동은 '실제 걸음 (GPS)', 스토어는 '메타코인만').
 * 서버는 뿌리의 raise.js (`walk` · `walk-stop` · `catch` · `run` · `buy` · `gift` · `equip` · `gf-ok`), 물건은 items.js.
 *
 * 걸음 — `watchPosition` 의 자리를 4초마다 서버로 보낸다. 거리는 서버가 잰다 (정확도 50m 넘게 흐리면 · 초속 7m 넘게 빠르면 ·
 * 400m 넘게 건너뛰면 세지 않는다). 90~200m 마다 야생 아이를 만난다. 위치는 마지막 한 곳만 암호화해 두고, 멈추면 지운다.
 * 폰 웹은 화면이 꺼지면 위치를 받지 못한다 — 걷는 동안 화면을 켜 두게(`wakeLock`) 한다.
 * 흔들어 걷기 (사용자 요청 — '핸드폰을 흔들면 걷게') — 산책 중에 폰을 흔들면 한 번에 한 걸음(0.7m). `devicemotion` 의 흔들림이
 * 크게 솟을 때마다 센다 (0.28초에 한 번까지). 모아서 4초마다 `walk-steps {n}` 로 보내고, 1초 3.5걸음까지 · GPS 가 막 센 동안은
 * 서버가 세지 않는다. 아이폰은 '산책 시작' 을 누를 때 동작 권한을 묻는다. GPS 를 못 써도 흔들어 걸을 수 있다.
 * 지도 — 자리가 오면 산책 고리 안에 둘레 지도를 그린다 (map.js, OpenStreetMap). 아이는 가운데에 작게 선다. 누르면 넓게 · 좁게.
 * 잡기 — 줄어드는 고리가 가운데 고리와 겹칠 때 던진다. 얼마나 맞았는지(q, 0~1)만 보내고 잡혔는지는 서버가 굴린다.
 */
import { drawForm, svg } from './art.js?v=7';
import { speciesOf, FORMS } from './rules.js?v=4';
import { ITEMS, SLOTS, fits } from './items.js?v=2';
import { createWalkMap } from './map.js?v=1';

const LOOP = 1300;                  // 고리가 한 번 줄어드는 시간
export function initWalk(X){
  const { $, esc, api } = X;
  const W = $('#walk');
  let open = false, watchId = null, lastSent = 0, sending = false, gps = '', lock = null;
  let on = false, motion = false, steps = 0, stepSum = 0, stepT = 0, stepTimer = 0, base = 9.8, armed = true, hopT = 0;
  let enc = null, phase = 'walk', res = null, throwing = false, ringT0 = 0, raf = 0;
  let stTab = 'wear', stTo = '', stSel = '', stPage = 0, stPer = 6, stSz = '', msg = '', gfSeen = '';
  const map = createWalkMap($('#wMap'), api);
  $('#wRad').addEventListener('click', () => { if (map.has()) map.zoom(); });
  const land = () => innerWidth > innerHeight && innerHeight < 520;
  const soc = () => X.soc() || {};

  /* ─── 메타코인 · 배지 ─── */
  function paint(){
    const s = soc();
    document.querySelectorAll('.coinN').forEach(e => { e.textContent = s.coin == null ? '–' : s.coin; });
    document.querySelectorAll('.wkBadge').forEach(e => { e.hidden = !s.enc; });
    if (open) paintWalk();
  }
  /** 받은 선물 알림 — 창이 비어 있을 때 한 번 */
  function socChanged(){
    paint();
    const s = soc(), g = s.gf || [];
    const k = g.length ? g[0].f + g[0].at : '';
    if (k && k !== gfSeen && !X.sheetFor() && !open && !X.busy()){ gfSeen = k; X.openSheet('gift'); }
  }

  /* ─── 산책 화면 ─── */
  function show(){
    if (open) return;
    open = true; W.hidden = false; phase = 'walk'; res = null; gps = '';
    X.closeSheetNow();
    paintWalk();
    startGps();
  }
  function hide(){
    open = false; W.hidden = true; stopGps(); cancelAnimationFrame(raf);
    X.lookChanged();
  }
  function startGps(){
    if (on) return;
    on = true; stepSum = 0;
    startMotion();
    keepAwake();
    if (!navigator.geolocation){ gps = '위치를 못 써요 · 폰을 흔들면 걸어요'; return paintWalk(); }
    gps = '위치를 찾는 중… · 폰을 흔들어도 걸어요';
    watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
    paintWalk();
  }
  async function stopGps(){
    if (on){ on = false; stopMotion(); await sendSteps(); api('walk-stop'); }
    if (watchId != null){ navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (lock){ try { await lock.release(); } catch {} lock = null; }
    gps = '';
  }
  async function keepAwake(){
    try { if (navigator.wakeLock && !lock && !document.hidden) lock = await navigator.wakeLock.request('screen'); lock && lock.addEventListener('release', () => { lock = null; }); } catch {}
  }
  /* ─── 흔들어 걷기 ─── */
  function startMotion(){
    if (motion) return;
    const D = window.DeviceMotionEvent;
    if (!D) return;
    motion = true; base = 9.8; armed = true; addEventListener('devicemotion', onMotion);
    askMotion();
  }
  /* 아이폰은 허락을 받아야 흔들림이 온다 — 손가락으로 누른 그 순간에만 물을 수 있어서, 산책 화면을 처음 누를 때 한 번 더 묻는다 */
  let motionOk = false;
  function askMotion(){
    const D = window.DeviceMotionEvent;
    if (motionOk || !D || typeof D.requestPermission !== 'function') return;
    D.requestPermission().then(s => { if (s === 'granted') motionOk = true; }).catch(() => {});
  }
  W.addEventListener('pointerdown', () => { if (on) askMotion(); });
  function stopMotion(){
    if (motion){ removeEventListener('devicemotion', onMotion); motion = false; }
  }
  function onMotion(e){
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    const m = Math.hypot(a.x, a.y || 0, a.z || 0);
    base += (m - base) * 0.08;                  // 천천히 따라가는 바탕 (중력)
    const dev = m - base, t = performance.now();
    if (armed && dev > 2.6 && t - stepT > 280){ armed = false; stepT = t; step(); }
    else if (!armed && dev < 0.8) armed = true;
  }
  function step(){
    if (!on || phase !== 'walk') return;
    steps++; stepSum++;
    const pet = $('#wPet');
    if (pet && t0ok()){ pet.classList.remove('hop'); void pet.offsetWidth; pet.classList.add('hop'); }
    if (open) paintSteps();
    if (!stepTimer) stepTimer = setTimeout(sendSteps, 4000);
  }
  const t0ok = () => { const t = performance.now(); if (t - hopT < 240) return false; hopT = t; return true; };
  async function sendSteps(){
    clearTimeout(stepTimer); stepTimer = 0;
    if (!steps) return;
    const n = Math.min(40, steps); steps -= n;
    const r = await api('walk-steps', { n });
    if (r.status === 401) return X.expired();
    if (r.status === 200){
      X.merge(r.data);
      if (r.data.enc && phase === 'walk'){ try { navigator.vibrate && navigator.vibrate([120, 60, 120]); } catch {} }
      paint();
    }
    if (steps && on) stepTimer = setTimeout(sendSteps, 4000);
  }
  function paintSteps(){
    const e = $('#wSteps');
    if (e) e.textContent = stepSum ? `👣 ${stepSum}걸음` : '';
  }
  function onErr(e){
    gps = e && e.code === 1 ? '위치 권한이 없어요 · 폰을 흔들면 걸어요' : '위치 신호를 찾는 중… · 폰을 흔들어도 걸어요';
    if (e && e.code === 1){ navigator.geolocation.clearWatch(watchId); watchId = null; }
    paintWalk();
  }
  async function onPos(p){
    const c = p.coords;
    if (c.accuracy < 300){ map.setPos(c.latitude, c.longitude, c.accuracy); $('#wRad').classList.add('map'); }
    gps = `${soc().walk && soc().walk.drive ? '차로 이동 중 · 운전 중엔 화면을 만지지 마세요' : '걷는 중'} · ±${Math.round(c.accuracy)}m`;
    if (sending || performance.now() - lastSent < 4000){ paintWalk(); return; }
    sending = true; lastSent = performance.now();
    const r = await api('walk', { lat: c.latitude, lng: c.longitude, acc: c.accuracy });
    sending = false;
    if (r.status === 401) return X.expired();
    if (r.status !== 200) return;
    if (r.data.weak) gps = `신호가 약해요 (±${Math.round(c.accuracy)}m) · 하늘이 보이는 곳으로`;
    X.merge(r.data);
    if (r.data.enc && phase === 'walk'){ try { navigator.vibrate && navigator.vibrate([120, 60, 120]); } catch {} }
    paint();
  }

  function paintWalk(){
    if (!open) return;
    const s = soc(), wk = s.walk || { m: 0, need: 150, dm: 0 };
    enc = s.enc || null;
    if (enc && phase === 'walk') phase = 'enc';
    if (!enc && phase === 'enc') phase = 'walk';
    $('#wWalk').hidden = phase !== 'walk';
    $('#wEnc').hidden = phase === 'walk';
    $('#wRes').hidden = !res;
    if (phase === 'walk'){
      const pct = Math.min(1, wk.m / Math.max(1, wk.need)), left = Math.max(0, wk.need - wk.m);
      const P = X.pet(), look = s.look || null;
      const ak = P ? `${P.type}|${P.stage}|${P.sp}|${JSON.stringify(look)}` : '-';
      const box = $('#wPet');
      if (box.dataset.k !== ak){ box.dataset.k = ak; box.innerHTML = P && P.stage > 0 ? svg(drawForm(P.type, P.stage, P.sp, 'happy', look)) : ''; }
      $('#wRing').style.strokeDashoffset = String(301.6 * (1 - pct));
      $('#wLeft').textContent = wk.drive && left <= 0 ? '🚗 멈추면 야생 아이가 나와요' : `${wk.drive ? '🚗 ' : ''}다음 만남까지 약 ${Math.ceil(left)}m`;
      const bd = s.bond;
      $('#wDay').textContent = `오늘 ${wk.dm >= 1000 ? (wk.dm / 1000).toFixed(2) + 'km' : wk.dm + 'm'}${bd && P ? ` · 💗 친밀도 ${bd.lv}단계${bd.next ? ` (다음까지 ${bd.next >= 1000 ? (bd.next / 1000).toFixed(1) + 'km' : bd.next + 'm'})` : ' · 최고'}` : ''}`;
      $('#wGps').textContent = gps || '산책을 시작해 주세요 · 걷거나 폰을 흔들면 걸어요';
      $('#wGps').className = 'wgps ' + (/권한|못 써|약해/.test(gps) ? 'bad' : on ? 'on' : '');
      $('#wGo').textContent = on ? '■ 산책 멈추기' : '▶ 산책 시작';
      $('#wGo').classList.toggle('primary', !on);
      paintSteps();
    } else if (enc){
      const k = `${enc.id}`;
      const a = $('#wFoe');
      if (a.dataset.k !== k){ a.dataset.k = k; a.innerHTML = svg(drawForm(enc.type, enc.stage, enc.sp, 'ok')); }
      $('#wEncT').textContent = `앗! 야생 ${speciesOf(enc.type, enc.sp).name}(이)가 나타났어요`;
      $('#wEncS').textContent = `${FORMS[enc.type][enc.stage]} · ${enc.stage}/7번째 모습 · 높을수록 잡기 어려워요`;
      $('#wTries').innerHTML = Array.from({ length: 3 }, (_, i) => `<i class="${i < enc.tries ? 'y' : ''}"></i>`).join('') + `<span>기회 ${enc.tries}번</span>`;
      $('#wThrow').disabled = throwing;
      if (!raf) loopRing();
    }
  }
  function ringScale(){ const t = ((performance.now() - ringT0) % LOOP) / LOOP; return 1 - 0.78 * t; }
  function loopRing(){
    cancelAnimationFrame(raf);
    const tick = () => {
      if (!open || phase !== 'enc'){ raf = 0; return; }
      if (!throwing) $('#wShrink').style.transform = `scale(${ringScale()})`;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  async function doThrow(){
    if (throwing || !enc) return;
    throwing = true;
    const sc = ringScale(), q = Math.max(0, 1 - Math.abs(sc - 0.5) / 0.32);
    $('#wGrade').textContent = q > 0.85 ? '완벽해요!' : q > 0.5 ? '좋아요!' : q > 0.15 ? '조금 아쉬워요' : '빗나갔어요…';
    $('#wGrade').className = 'wgrade show ' + (q > 0.5 ? 'good' : '');
    const foe = $('#wFoe'); foe.classList.remove('shake'); void foe.offsetWidth; foe.classList.add('shake');
    paintWalk();
    const [r] = await Promise.all([api('catch', { q }), new Promise(ok => setTimeout(ok, 1100))]);
    throwing = false; $('#wGrade').className = 'wgrade';
    if (r.status === 401) return X.expired();
    if (r.status !== 200){ res = { err: r.data.error || '잠시 뒤에 다시 해 주세요' }; X.merge(r.data); return showRes(); }
    const caught = enc;
    X.merge(r.data);
    if (r.data.caught) res = { ok: true, foe: caught, reward: r.data.reward };
    else if (r.data.fled) res = { fled: true, foe: caught };
    else { res = null; $('#wGrade').textContent = `빠져나왔어요! 기회 ${r.data.tries}번 남았어요`; $('#wGrade').className = 'wgrade show'; setTimeout(() => { if (!throwing) $('#wGrade').className = 'wgrade'; }, 1600); }
    if (res) showRes(); else paint();
  }
  function showRes(){
    const R = $('#wRes');
    let h = '';
    if (res.err) h = `<b>앗</b><p>${esc(res.err)}</p>`;
    else if (res.fled) h = `<b>💨 도망갔어요</b><p>${esc(speciesOf(res.foe.type, res.foe.sp).name)}(이)가 숲으로 돌아갔어요. 또 만날 거예요.</p>`;
    else {
      const g = res.reward || {}, it = g.item && ITEMS[g.item];
      const P = X.pet();
      const prev = it && P && P.stage > 0 && fits(g.item, P.type) ? svg(drawForm(P.type, P.stage, P.sp, 'happy', { [it.s]: g.item })) : '';
      h = `<div class="wcaught">${svg(drawForm(res.foe.type, res.foe.stage, res.foe.sp, 'happy'))}${prev}</div>
        <b>🎉 잡았어요!</b><p>${esc(speciesOf(res.foe.type, res.foe.sp).name)}(을)를 도감에 남겼어요.</p>
        <p class="wgot">${g.coin ? `🪙 메타코인 +${g.coin}` : it ? `${it.s === 'fx' ? '✨ 효과' : '👕 옷'} · ${esc(it.n)} — 가방에 넣었어요` : ''}</p>`;
    }
    R.innerHTML = `<div class="bres">${h}<div class="wresb">${res.ok && res.reward && res.reward.item ? `<button class="btn" type="button" data-w="bag">🎒 가방 보기</button>` : ''}<button class="btn primary" type="button" data-w="resOk">계속 걷기</button></div></div>`;
    phase = res.err ? phase : 'walk';
    paintWalk();
  }
  W.addEventListener('click', async e => {
    const b = e.target.closest('[data-w]');
    if (!b) return;
    const d = b.dataset.w;
    if (d === 'back') hide();
    else if (d === 'go'){ if (on) await stopGps(); else startGps(); paintWalk(); }
    else if (d === 'throw') doThrow();
    else if (d === 'run'){ const r = await api('run'); if (r.status === 200) X.merge(r.data); phase = 'walk'; paint(); }
    else if (d === 'resOk'){ res = null; paintWalk(); }
    else if (d === 'bag'){ res = null; hide(); openStore('bag'); }
    else if (d === 'store'){ hide(); openStore(); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && open && on) keepAwake(); if (document.hidden && steps) sendSteps(); });

  /* ─── 스토어 · 가방 ─── */
  function openStore(t){ if (t) stTab = t; stSel = ''; stPage = 0; msg = ''; X.openSheet('store'); }
  function target(){
    if (!stTo){
      const P = X.pet();
      return { me: true, c: P && P.stage > 0 ? { type: P.type, stage: P.stage, sp: P.sp, look: soc().look || {} } : null, type: P ? P.type : null };
    }
    const f = (soc().f || []).find(x => x.id === stTo);
    const c = f && f.pet && f.pet.stage > 0 ? f.pet : null;
    return { me: false, c, type: f && f.pet ? f.pet.type : null };
  }
  function listFor(tg){
    const inv = soc().inv || {};
    if (stTab === 'bag') return Object.keys(inv).filter(k => ITEMS[k] && inv[k] > 0);
    return Object.keys(ITEMS).filter(k => (stTab === 'fx') === (ITEMS[k].s === 'fx') && fits(k, tg.type));
  }
  function preview(tg, k){
    const it = ITEMS[k], c = tg.c;
    const look = { ...(c && c.look || {}), [it.s]: k };
    return c ? drawForm(c.type, c.stage, c.sp, 'happy', look) : drawForm(tg.type || 'dog', 4, 0, 'happy', { [it.s]: k });
  }
  function draw(what, T, Sub, B, F, refit){
    if (what === 'gift'){
      const g = soc().gf || [];
      T.textContent = '🎁 선물이 왔어요';
      Sub.textContent = g.length > 1 ? `받은 선물 ${g.length}개 — 모두 가방에 넣었어요` : '가방에 넣었어요';
      B.innerHTML = `<div class="gifts">${g.slice(0, land() ? 3 : 4).map(x => `<div class="fr"><span class="frtx"><b>${esc(x.f)}</b><small>${ITEMS[x.i] ? esc(ITEMS[x.i].n) : ''}(을)를 보냈어요</small></span></div>`).join('')}</div>`;
      F.innerHTML = `<button class="btn" data-do="gfOk" type="button">확인</button><button class="btn primary" data-do="gfBag" type="button">🎒 가방 보기</button>`;
      return true;
    }
    if (what !== 'store') return false;
    const s = soc(), tg = target(), inv = s.inv || {}, look = s.look || {};
    if (!refit && stSz !== innerWidth + 'x' + innerHeight){ stSz = innerWidth + 'x' + innerHeight; stPer = land() ? 4 : 6; }
    const list = listFor(tg), pages = Math.max(1, Math.ceil(list.length / stPer));
    stPage = Math.max(0, Math.min(pages - 1, stPage));
    T.textContent = '🛍 스토어';
    Sub.textContent = msg || `🪙 ${s.coin ?? '–'} 메타코인 · 산책에서 잡거나 파이트에서 이기면 모여요`;
    const fr = s.f || [];
    const cells = list.slice(stPage * stPer, stPage * stPer + stPer).map(k => {
      const it = ITEMS[k], worn = tg.me && look[it.s] === k, ok = fits(k, tg.type);
      return `<button type="button" class="it ${stSel === k ? 'on' : ''} ${ok ? '' : 'no'}" data-do="stSel" data-k="${k}">${svg(preview(tg, k))}<b>${esc(it.n)}</b><small>${stTab === 'bag' ? `×${inv[k]}${worn ? ' · 입음' : ok ? '' : ' · 안 맞음'}` : `🪙 ${it.p}${inv[k] ? ` · 가방 ${inv[k]}` : ''}`}</small></button>`;
    });
    const empty = stTab === 'bag' ? '가방이 비어 있어요. 스토어에서 사거나 산책에서 잡아 보세요.' : '이 아이에게 맞는 물건이 없어요';
    B.innerHTML = `<div class="sthead"><div class="sttop"><label for="stTo">받을 아이</label><select id="stTo" class="field">
        <option value="">나 · ${X.pet() ? esc(X.pet().name) : '아이 없음'}</option>${fr.map(f => `<option value="${esc(f.id)}" ${stTo === f.id ? 'selected' : ''}>🎁 ${esc(f.id)}${f.pet ? ' · ' + esc(f.pet.name) : ''}</option>`).join('')}</select></div>
      <div class="tabs sttabs" role="tablist">${[['wear', '👕 옷'], ['fx', '✨ 효과'], ['bag', '🎒 가방']].map(([k, l]) => `<button type="button" role="tab" data-do="stTab" data-t="${k}" aria-selected="${stTab === k}">${l}</button>`).join('')}</div></div>
      <div class="items">${cells.join('') || `<p class="frnone">${empty}</p>`}</div>
      ${pages > 1 ? `<div class="pager"><button class="btn" data-do="stPrev" type="button" ${stPage ? '' : 'disabled'}>‹</button>${stPage + 1} / ${pages}<button class="btn" data-do="stNext" type="button" ${stPage < pages - 1 ? '' : 'disabled'}>›</button></div>` : ''}`;
    const it = stSel && ITEMS[stSel];
    let go = `<button class="btn primary" type="button" disabled>골라 주세요</button>`;
    if (it){
      if (stTab === 'bag'){
        if (tg.me) go = look[it.s] === stSel ? `<button class="btn primary" data-do="stOff" type="button">벗기기</button>` : `<button class="btn primary" data-do="stOn" type="button" ${fits(stSel, tg.type) && tg.c ? '' : 'disabled'}>${SLOTS[it.s] === '효과' ? '켜기' : '입히기'}</button>`;
        else go = `<button class="btn primary" data-do="stGift" type="button">🎁 가방에서 선물</button>`;
      } else go = `<button class="btn primary" data-do="stBuy" type="button" ${(s.coin | 0) >= it.p ? '' : 'disabled'}>${tg.me ? `🪙 ${it.p} 사기` : `🎁 🪙 ${it.p} 선물`}</button>`;
    }
    F.innerHTML = `<button class="btn" data-do="close" type="button">닫기</button>${go}`;
    if (!refit){ let g = 6; while (g-- && B.scrollHeight > B.clientHeight + 1 && stPer > 2){ stPer -= land() ? 1 : 3; X.redrawSheet(true); } }
    return true;
  }
  async function act(path, body){
    const r = await api(path, body);
    if (r.status === 401){ X.expired(); return false; }
    msg = r.status === 200 ? (r.data.msg || '') : (r.data.error || '잠시 뒤에 다시 해 주세요');
    if (r.status === 200) X.merge(r.data);
    return r.status === 200;
  }
  async function click(d, b){
    switch (d){
      case 'stTab': stTab = b.dataset.t; stSel = ''; stPage = 0; msg = ''; X.redrawSheet(); return true;
      case 'stSel': stSel = stSel === b.dataset.k ? '' : b.dataset.k; msg = ''; X.redrawSheet(); return true;
      case 'stPrev': stPage--; X.redrawSheet(); return true;
      case 'stNext': stPage++; X.redrawSheet(); return true;
      case 'stBuy': {
        b.disabled = true;
        const it = ITEMS[stSel];
        if (await act('buy', stTo ? { item: stSel, to: stTo } : { item: stSel })){
          if (!stTo && target().c && fits(stSel, target().type) && await act('equip', { item: stSel })) msg = `${it.n}(을)를 사서 입혔어요`;
          X.lookChanged();
        }
        X.redrawSheet(); return true;
      }
      case 'stGift': b.disabled = true; if (await act('gift', { item: stSel, to: stTo })) stSel = ''; X.redrawSheet(); return true;
      case 'stOn': b.disabled = true; if (await act('equip', { item: stSel })) msg = `${ITEMS[stSel].n} — 입었어요`; X.lookChanged(); X.redrawSheet(); return true;
      case 'stOff': b.disabled = true; if (await act('equip', { slot: ITEMS[stSel].s })) msg = '벗었어요'; X.lookChanged(); X.redrawSheet(); return true;
      case 'gfOk': await act('gf-ok', {}); X.closeSheet(); return true;
      case 'gfBag': await act('gf-ok', {}); stTo = ''; openStore('bag'); return true;
    }
    return false;
  }
  $('#sheet').addEventListener('change', e => {
    if (e.target.id !== 'stTo') return;
    stTo = e.target.value; stSel = ''; stPage = 0; msg = ''; X.redrawSheet();
  });
  document.addEventListener('click', e => {
    if (e.target.closest('[data-walk]')){ show(); return; }
    if (e.target.closest('[data-store]')){ openStore(); }
  });

  return { draw, click, paint, socChanged, show, hide, openStore, walking: () => open };
}
