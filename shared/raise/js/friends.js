/*
 * 레이즈 — 친구 (사용자 요청: "서로의 캐릭터 구경, 파이트(턴 · 능력치), 채팅(차단 · 삭제), 모바일 공간에 같이 있는 신청").
 * 서버는 뿌리의 raise.js (`social` · `fr-*` · `view` · `chat` · `say` · `fight*` · `move` · `tg-*`), 파이트 규칙은 battle.js.
 *
 * 화면이 묻는다 — 평소 15초, 친구 창 4초, 채팅 3초, 파이트 1.2초. 화면을 가리면 묻지 않는다.
 * 창은 main.js 의 `#sheet` 하나를 같이 쓴다 (`draw` · `click` · `submit` 이 먼저 받아 본다). 파이트는 따로 덮는 화면(`#battle`).
 * 넘치는 것은 넘기기로 — 목록과 채팅은 창 안에 다 들어갈 때까지 한 장의 줄 수를 줄인다 (`fit`).
 *
 * 초대 — 공유 시트(`navigator.share`)로 `…/shared/raise/#friend=아이디` 링크를 보낸다. 아이폰에서는 에어드롭(폰 맞대기 포함) ·
 * 메시지 · 카카오톡 어느 것으로든. 받은 사람이 열면 로그인한 뒤 '친구 신청할까요?' 가 뜬다.
 */
import { drawForm, drawEgg, svg } from './art.js?v=5';
import { speciesOf, FORMS } from './rules.js?v=3';
import { MOVES, KIND, STAT_KEYS, STAT_LABEL, whyNot } from './battle.js?v=1';
import { serverNow } from '../../js/clock.js';

const ICON = { list: '👥', req: '📮', block: '🚫' };

export function initFriends(X){
  const { $, esc, api } = X;
  let soc = null, fTab = 'list', page = 0, per = 5, msg = '';
  let fid = null, fv = null, arm = '', lastFq = '', foGone = '', askHash = null;
  let chat = { id: null, msgs: [], more: false, page: 0, per: 6, n: 0, on: false };
  let fight = null, fightAt = 0, fightOpen = false, fightKey = '', lastHp = {};
  let timer = 0, busy = false, perSz = '', chatSz = '';
  const land = () => innerWidth > innerHeight && innerHeight < 520;

  const me = () => X.auth() && X.auth().id;
  const artOf = (c, mood = 'ok') => !c ? '' : c.stage === 0 ? drawEgg(c.type) : drawForm(c.type, c.stage, c.sp, mood, c.look);
  const petLine = c => !c ? '키우는 아이가 없어요' : c.stage === 0 ? `${esc(c.name)} · 알` :
    `${esc(c.name)} · ${speciesOf(c.type, c.sp).name} · ${c.stage}/7`;
  const readMap = () => { try { return JSON.parse(localStorage.getItem('raise.read:' + me())) || {}; } catch { return {}; } };
  const unread = f => (f.n | 0) > (readMap()[f.id] | 0);
  function markRead(id, n){
    const m = readMap(); if ((m[id] | 0) >= n) return;
    m[id] = n; try { localStorage.setItem('raise.read:' + me(), JSON.stringify(m)); } catch {}
  }
  const friendOf = id => soc && soc.f.find(f => f.id === id);

  /* ─── 묻기 ─── */
  function rate(){
    if (fightOpen) return 1200;
    const s = X.sheetFor();
    if (s === 'chat') return 3000;
    if (['friends', 'friend', 'fq', 'fo'].includes(s)) return 4000;
    return 15000;
  }
  async function tick(){
    clearTimeout(timer);
    if (X.auth() && !document.hidden && !busy){
      busy = true;
      try {
        if (fightOpen) await pollFight();
        else {
          await pollSocial();
          if (X.sheetFor() === 'chat') await loadChat();
        }
      } catch (e){ console.warn(e); }
      busy = false;
    }
    timer = setTimeout(tick, rate());
  }
  function kick(ms = 30){ clearTimeout(timer); timer = setTimeout(tick, ms); }

  async function pollSocial(){
    const r = await api('social');
    if (r.status === 401) return X.expired();
    if (r.status !== 200) return;
    soc = r.data;
    badge();
    if (X.socChanged) X.socChanged(soc);
    X.duoChanged();
    if (soc.fight){ openFight(); return; }
    const s = X.sheetFor();
    if (soc.fq){
      const k = soc.fq.id + soc.fq.at;
      if (k !== lastFq && (!s || ['friends', 'friend'].includes(s))){ lastFq = k; msg = ''; X.openSheet('fq'); return; }
    } else if (s === 'fq'){ msg = '신청이 없어졌어요'; X.openSheet('friends'); return; }
    if (s === 'fo' && !soc.fo) foGone = foGone || '대답이 없어요. 다음에 다시 신청해 보세요';
    if (askHash && me()){ const id = askHash; askHash = null; if (id !== me() && !s){ fid = id; X.openSheet('ask'); return; } }
    if (['friends', 'fo'].includes(s)) redraw();
  }

  /** 탭 바의 친구 단추에 받은 것 수 */
  function badge(){
    const n = !soc ? 0 : soc.i.length + soc.ti.length + (soc.fq ? 1 : 0) + soc.f.filter(unread).length;
    document.querySelectorAll('.frBadge:not(.wkBadge)').forEach(e => { e.textContent = n > 9 ? '9+' : n; e.hidden = !n; });
  }

  /** 창을 다시 그리되 적던 칸은 그대로 */
  function redraw(){
    const a = document.activeElement, id = a && a.id, v = a && a.value, ss = a && a.selectionStart;
    const keep = [...document.querySelectorAll('#sheetBody input')].map(i => [i.id, i.value]);
    X.redrawSheet();
    for (const [i, val] of keep){ const e = document.getElementById(i); if (e) e.value = val; }
    if (id){ const e = document.getElementById(id); if (e){ e.focus(); if (v != null && e.setSelectionRange) try { e.setSelectionRange(ss, ss); } catch {} } }
  }
  /** 창 안이 넘치지 않을 때까지 한 장의 줄 수를 줄인다 */
  function fit(B, get, set, min = 1){
    let guard = 12;
    while (guard-- && B.scrollHeight > B.clientHeight + 1 && get() > min){ set(get() - 1); X.redrawSheet(true); }
  }

  /* ─── 창 그리기 ─── */
  function draw(what, T, Sub, B, F, refit){
    if (what === 'friends'){
      // 한 장의 줄 수는 화면 크기가 바뀔 때만 다시 잰다 (넘길 때마다 다시 재면 넘긴 장이 1장으로 돌아간다)
      if (!refit && perSz !== innerWidth + 'x' + innerHeight){ perSz = innerWidth + 'x' + innerHeight; per = land() ? 4 : 7; }
      const list = !soc ? [] : fTab === 'list' ? soc.f : fTab === 'req' ? reqRows() : soc.b.map(id => ({ id }));
      const pages = Math.max(1, Math.ceil(list.length / per));
      page = Math.max(0, Math.min(pages - 1, page));
      const on = soc ? soc.f.filter(f => f.on).length : 0;
      T.textContent = '👥 친구';
      Sub.textContent = msg || (soc ? `내 아이디 ${me()} · 친구 ${soc.f.length}명${on ? ` · ${on}명 접속 중` : ''}` : '불러오는 중…');
      const reqN = soc ? soc.i.length + soc.ti.length + (soc.fq ? 1 : 0) : 0;
      const rows = list.slice(page * per, page * per + per).map(row).join('');
      B.innerHTML = `<form id="frAdd" class="fradd" autocomplete="off"><input id="frIdIn" class="field" placeholder="친구 아이디로 신청" maxlength="16" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="send"><button class="btn primary" type="submit">신청</button></form>
        <div class="tabs ftabs" role="tablist">${['list', 'req', 'block'].map(t => `<button type="button" role="tab" data-do="ftab" data-t="${t}" aria-selected="${fTab === t}">${ICON[t]} ${t === 'list' ? '친구' : t === 'req' ? '요청' : '차단'}${t === 'req' && reqN ? ` <i class="nb">${reqN}</i>` : t === 'list' && soc && soc.f.some(unread) ? ' <i class="nb">•</i>' : ''}</button>`).join('')}</div>
        <div class="frlist ${innerWidth > innerHeight && innerHeight < 520 ? 'two' : ''}">${rows || `<p class="frnone">${!soc ? '불러오는 중…' : fTab === 'list' ? '아직 친구가 없어요. 아이디로 신청하거나 초대 링크를 보내 보세요.' : fTab === 'req' ? '받은 신청이 없어요' : '차단한 아이디가 없어요'}</p>`}</div>
        ${pages > 1 ? `<div class="pager"><button class="btn" data-do="fprev" type="button" ${page ? '' : 'disabled'}>‹</button>${page + 1} / ${pages}<button class="btn" data-do="fnext" type="button" ${page < pages - 1 ? '' : 'disabled'}>›</button></div>` : ''}`;
      F.innerHTML = `<button class="btn" data-do="fme" type="button">⚔ 내 능력치</button><button class="btn" data-do="invite" type="button">📤 초대</button><button class="btn" data-do="close" type="button">닫기</button>`;
      if (!refit) fit(B, () => per, v => { per = v; }, 1);
      return true;
    }
    if (what === 'friend'){
      const self = fid === me();
      T.textContent = self ? '⚔ 내 아이 능력치' : `👤 ${fid}`;
      if (!fv || fv.id !== fid){ Sub.textContent = '불러오는 중…'; B.innerHTML = ''; F.innerHTML = `<button class="btn" data-do="close" type="button">닫기</button>`; return true; }
      const c = fv.pet;
      Sub.textContent = self ? `${fv.bt.w}승 ${fv.bt.l}패 · 이기면 능력치 +2, 지면 −1 · 30분 휴식` : `${fv.on ? '🟢 접속 중' : '⚪ 접속하지 않음'} · ${fv.bt.w}승 ${fv.bt.l}패${fv.tg ? ' · 🏠 함께 있어요' : ''}`;
      const bars = fv.st ? STAT_KEYS.map(k => `<div class="fst"><span>${STAT_LABEL[k]}</span><div class="bar"><i style="width:${Math.min(100, fv.st[k] / (k === 'hp' ? 1.6 : 0.8))}%"></i></div><em>${fv.st[k]}${fv.bt.pts[k] ? `<small>+${fv.bt.pts[k] * (k === 'hp' ? 2 : 1)}</small>` : ''}</em></div>`).join('') : '';
      const moves = c && c.stage > 0 ? (MOVES[c.type] || []).map(m => `<span>${esc(m.n)}</span>`).join('') : '';
      B.innerHTML = `<div class="fp"><div class="fpart">${svg(artOf(c, fv.on ? 'happy' : 'ok'))}</div>
        <div class="fpinfo"><b>${c ? esc(c.name) : '아이 없음'}</b><small>${c ? (c.stage ? `${speciesOf(c.type, c.sp).name} · ${FORMS[c.type][c.stage]} · ${c.stage}/7` : '아직 알이에요') : ''}</small>
        ${c && fv.bond ? `<small>💗 친밀도 ${fv.bond}단계</small>` : ''}<small class="${fv.why ? 'warnS' : 'okS'}">${fv.why ? fv.why : '⚔ 파이트할 수 있어요'}</small>${bars}</div></div>
        ${moves ? `<div class="fmoves">${moves}</div>` : ''}
        ${self ? '' : `<div class="facts">
          <button class="btn" type="button" data-do="chat">💬 채팅${friendOf(fid) && unread(friendOf(fid)) ? ' <i class="nb">•</i>' : ''}</button>
          <button class="btn" type="button" data-do="fask">⚔ 파이트</button>
          <button class="btn" type="button" data-do="${fv.tg ? 'tgend' : 'tgask'}">${fv.tg ? '🏠 함께 그만' : soc && soc.to === fid ? '🏠 신청했어요' : '🏠 함께 있기'}</button>
          <button class="btn" type="button" data-do="fmore">⋯ 삭제 · 차단</button></div>`}
        <p class="formMsg">${esc(msg)}</p>`;
      F.innerHTML = `<button class="btn" data-do="${self ? 'close' : 'fback'}" type="button">${self ? '닫기' : '‹ 친구 목록'}</button>`;
      return true;
    }
    if (what === 'fmore'){
      T.textContent = `${fid}`;
      Sub.textContent = '삭제하면 친구에서 빠지고 대화가 지워져요. 차단하면 다시 신청할 수 없어요.';
      B.innerHTML = `<div class="sform"><button class="btn danger" type="button" data-do="fdel">${arm === 'del' ? '정말 삭제하기' : '🗑 친구 삭제'}</button>
        <button class="btn danger" type="button" data-do="fblock">${arm === 'block' ? '정말 차단하기' : '🚫 차단'}</button><p class="formMsg">${esc(msg)}</p></div>`;
      F.innerHTML = `<button class="btn" data-do="fback1" type="button">‹ 돌아가기</button>`;
      return true;
    }
    if (what === 'chat'){
      const f = friendOf(chat.id);
      T.textContent = `💬 ${chat.id}`;
      Sub.textContent = `${chat.on || (f && f.on) ? '🟢 접속 중' : '⚪ 접속하지 않음'} · 대화는 둘만 봐요`;
      if (!refit && chatSz !== innerWidth + 'x' + innerHeight){ chatSz = innerWidth + 'x' + innerHeight; chat.per = land() ? 4 : 8; }
      const all = chat.msgs, pages = Math.max(1, Math.ceil(all.length / chat.per));
      chat.page = Math.max(0, Math.min(pages - 1, chat.page));
      const end = all.length - chat.page * chat.per, items = all.slice(Math.max(0, end - chat.per), end);
      const older = chat.page < pages - 1 || chat.more;
      B.innerHTML = `<div class="msgs">${items.map(m => `<div class="msg ${m.me ? 'mine' : ''} ${chat.open === m.n ? 'full' : ''}" data-do="cmsg" data-n="${m.n}"><p><span>${esc(m.t)}</span></p><small>${timeOf(m.at)}</small></div>`).join('') || '<p class="frnone">첫 인사를 건네 보세요 👋</p>'}</div>
        <div class="pager cpager"><button class="btn" data-do="cold" type="button" ${older ? '' : 'disabled'}>‹ 이전</button><span>${chat.page ? `${chat.page}장 전` : '최근'}</span><button class="btn" data-do="cnew" type="button" ${chat.page ? '' : 'disabled'}>다음 ›</button></div>
        <form id="chatForm" class="chatf" autocomplete="off"><input id="chatIn" class="field" maxlength="120" placeholder="메시지 (120자까지)" enterkeyhint="send"><button class="btn primary" type="submit">보내기</button></form>
        <p class="formMsg">${esc(msg)}</p>`;
      F.innerHTML = `<button class="btn" data-do="fback" type="button">‹ 친구 목록</button>`;
      if (!refit) fit(B, () => chat.per, v => { chat.per = v; }, 1);
      return true;
    }
    if (what === 'fq'){
      const q = soc && soc.fq, f = q && friendOf(q.id);
      T.textContent = '⚔ 파이트 신청';
      Sub.textContent = q ? `${q.id}(이)가 파이트를 신청했어요 · 1분 안에 받아 주세요` : '신청이 없어졌어요';
      B.innerHTML = q ? `<div class="big">${svg(artOf(f && f.pet, 'happy'))}<b>${f ? petLine(f.pet) : esc(q.id)}</b><p>${esc(whyNot(X.pet(), soc.bt.rest, serverNow()) || '내 아이도 준비됐어요')}</p></div><p class="formMsg">${esc(msg)}</p>` : '';
      F.innerHTML = q ? `<button class="btn" data-do="fno" type="button">거절</button><button class="btn primary" data-do="fok" type="button">받기 ⚔</button>` : `<button class="btn" data-do="close" type="button">닫기</button>`;
      return true;
    }
    if (what === 'fo'){
      const id = soc && soc.fo ? soc.fo.id : fid;
      T.textContent = '⚔ 파이트 신청';
      Sub.textContent = foGone || `${id}의 대답을 기다려요… (1분)`;
      B.innerHTML = `<div class="big">${svg(artOf(X.petCard(), 'happy'))}<b>vs ${esc(id)}</b><p>${foGone ? '' : '상대가 받으면 바로 파이트 화면으로 넘어가요'}</p></div>`;
      F.innerHTML = foGone ? `<button class="btn" data-do="close" type="button">닫기</button>` : `<button class="btn" data-do="fcancel" type="button">신청 취소</button>`;
      return true;
    }
    if (what === 'ask'){
      T.textContent = '👥 친구 신청';
      Sub.textContent = `초대 링크로 왔어요. ${fid}에게 친구 신청할까요?`;
      B.innerHTML = `<p class="formMsg">${esc(msg)}</p>`;
      F.innerHTML = `<button class="btn" data-do="close" type="button">그만두기</button><button class="btn primary" data-do="askGo" type="button">신청하기</button>`;
      return true;
    }
    return false;
  }
  function reqRows(){
    const out = [];
    if (soc.fq) out.push({ id: soc.fq.id, kind: 'fq' });
    for (const id of soc.ti) out.push({ id, kind: 'ti' });
    for (const id of soc.i) out.push({ id, kind: 'i' });
    for (const id of soc.o) out.push({ id, kind: 'o' });
    return out;
  }
  function row(x){
    if (fTab === 'list'){
      const u = unread(x);
      return `<button type="button" class="fr" data-do="fview" data-id="${esc(x.id)}"><span class="frart">${svg(artOf(x.pet))}</span>
        <span class="frtx"><b><i class="on ${x.on ? 'y' : ''}"></i>${esc(x.id)}${soc.tg && soc.tg.id === x.id ? ' 🏠' : ''}</b><small>${petLine(x.pet)}</small></span>${u ? '<i class="nb">새 글</i>' : '<span class="chev">›</span>'}</button>`;
    }
    if (fTab === 'block') return `<div class="fr"><span class="frtx"><b>${esc(x.id)}</b><small>차단함</small></span><button class="btn sm" type="button" data-do="unblock" data-id="${esc(x.id)}">풀기</button></div>`;
    const lab = { fq: '⚔ 파이트 신청', ti: '🏠 함께 있기 신청', i: '👥 친구 신청', o: '보낸 친구 신청' }[x.kind];
    const btns = x.kind === 'o' ? `<button class="btn sm" type="button" data-do="rno" data-k="i" data-id="${esc(x.id)}">취소</button>`
      : `<button class="btn sm" type="button" data-do="rno" data-k="${x.kind}" data-id="${esc(x.id)}">거절</button><button class="btn sm primary" type="button" data-do="rok" data-k="${x.kind}" data-id="${esc(x.id)}">수락</button>`;
    return `<div class="fr"><span class="frtx"><b>${esc(x.id)}</b><small>${lab}</small></span>${btns}</div>`;
  }
  function timeOf(ms){
    const d = new Date(ms + 9 * 3600000), now = new Date(serverNow() + 9 * 3600000);
    const hm = `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    return d.getUTCDate() === now.getUTCDate() && d.getUTCMonth() === now.getUTCMonth() ? hm : `${d.getUTCMonth() + 1}.${d.getUTCDate()} ${hm}`;
  }

  /* ─── 열기 ─── */
  async function view(id){
    fid = id; fv = null; msg = ''; X.openSheet('friend');
    const r = await api('view', { id });
    if (r.status === 401) return X.expired();
    if (r.status !== 200){ msg = r.data.error || '불러오지 못했어요'; fv = null; if (X.sheetFor() === 'friend'){ $('#sheetSub').textContent = msg; } return; }
    fv = r.data;
    if (X.sheetFor() === 'friend' && fid === id) X.redrawSheet();
  }
  async function openChat(id){
    if (chat.id !== id) chat = { id, msgs: [], more: false, page: 0, per: chat.per, n: 0, on: false };
    msg = ''; X.openSheet('chat');
    await loadChat();
  }
  async function loadChat(older = false){
    if (!chat.id) return;
    const body = { id: chat.id };
    if (older && chat.msgs.length) body.before = chat.msgs[0].n;
    if (!older && chat.page) return;          // 지난 글을 보는 동안은 새로 받지 않는다
    const r = await api('chat', body);
    if (r.status === 401) return X.expired();
    if (r.status !== 200){ msg = r.data.error || ''; if (X.sheetFor() === 'chat') redraw(); return; }
    mergeChat(r.data, older);
  }
  function mergeChat(d, older){
    const had = chat.msgs.length ? chat.msgs.at(-1).n : 0;
    if (older){ chat.msgs = [...d.msgs, ...chat.msgs]; chat.more = d.more; }
    else {
      const have = new Set(chat.msgs.map(m => m.n));
      const add = d.msgs.filter(m => !have.has(m.n));
      if (!chat.msgs.length) chat.more = d.more;
      chat.msgs = [...chat.msgs, ...add].sort((a, b) => a.n - b.n);
    }
    chat.n = d.n; chat.on = d.on;
    markRead(chat.id, d.n);
    const f = friendOf(chat.id); if (f) f.n = d.n;
    badge();
    if (X.sheetFor() === 'chat' && (older || chat.msgs.length && chat.msgs.at(-1).n !== had || !had)) redraw();
  }
  async function act(path, body, then){
    msg = '';
    const r = await api(path, body);
    if (r.status === 401) return X.expired();
    msg = r.status === 200 ? (r.data.msg || '') : (r.data.error || '잠시 뒤에 다시 해 주세요');
    if (r.status === 200 && then) await then(r.data);
    await pollSocial();
    redraw();
    return r.status === 200;
  }

  /* ─── 누르기 ─── */
  async function click(d, b){
    switch (d){
      case 'ftab': fTab = b.dataset.t; page = 0; msg = ''; X.redrawSheet(); return true;
      case 'fprev': page--; X.redrawSheet(); return true;
      case 'fnext': page++; X.redrawSheet(); return true;
      case 'fview': view(b.dataset.id); return true;
      case 'fme': view(me()); return true;
      case 'fback': msg = ''; X.openSheet('friends'); kick(); return true;
      case 'fback1': arm = ''; msg = ''; X.openSheet('friend'); return true;
      case 'unblock': await act('fr-unblock', { id: b.dataset.id }); return true;
      case 'rok': case 'rno': {
        const k = b.dataset.k, id = b.dataset.id, ok = d === 'rok';
        b.disabled = true;
        if (k === 'fq'){ if (ok) await acceptFight(id); else await act('fight-no', { id }); return true; }
        const path = k === 'ti' ? (ok ? 'tg-ok' : 'tg-no') : (ok ? 'fr-ok' : 'fr-no');
        await act(path, { id });
        if (ok && k === 'ti'){ msg = `${id}와(과) 함께 있어요 — 키우기 화면에 함께 보여요`; redraw(); }
        return true;
      }
      case 'invite': invite(); return true;
      case 'fmore': arm = ''; msg = ''; X.openSheet('fmore'); return true;
      case 'fdel': case 'fblock': {
        const k = d === 'fdel' ? 'del' : 'block';
        if (arm !== k){ arm = k; X.redrawSheet(); return true; }
        arm = '';
        await act(d === 'fdel' ? 'fr-del' : 'fr-block', { id: fid });
        msg = d === 'fdel' ? `${fid}(을)를 친구에서 뺐어요` : `${fid}(을)를 차단했어요`;
        if (d === 'fblock') fTab = 'list';
        X.openSheet('friends');
        return true;
      }
      case 'chat': openChat(fid); return true;
      case 'cold': {
        const pages = Math.ceil(chat.msgs.length / chat.per);
        if (chat.page < pages - 1){ chat.page++; X.redrawSheet(); }
        else if (chat.more){ chat.page++; await loadChat(true); }
        return true;
      }
      case 'cmsg': {             // 눌러서 긴 글 다 보기 — 그만큼 한 장의 글 수가 준다
        const n = +b.dataset.n;
        chat.open = chat.open === n ? 0 : n;
        if (!chat.open) chatSz = '';
        X.redrawSheet(); return true;
      }
      case 'cnew': chat.page = Math.max(0, chat.page - 1); X.redrawSheet(); if (!chat.page) loadChat(); return true;
      case 'tgask': await act('tg-ask', { to: fid }); await view2(); return true;
      case 'tgend': await act('tg-end', {}); msg = '함께 있기를 그만뒀어요'; await view2(); return true;
      case 'fask': {
        const r = await api('fight-ask', { to: fid });
        if (r.status === 401) return X.expired();
        if (r.status !== 200){ msg = r.data.error || '신청하지 못했어요'; redraw(); return true; }
        foGone = ''; await pollSocial(); if (!fightOpen) X.openSheet('fo'); kick(1200);
        return true;
      }
      case 'fcancel': await api('fight-cancel'); X.closeSheet(); kick(); return true;
      case 'fok': b.disabled = true; await acceptFight(soc.fq.id); return true;
      case 'fno': b.disabled = true; await api('fight-no', { id: soc.fq.id }); X.closeSheet(); kick(); return true;
      case 'askGo': {
        const ok = await act('fr-req', { to: fid });
        if (ok){ X.openSheet('friends'); }
        return true;
      }
    }
    return false;
  }
  async function view2(){
    const r = await api('view', { id: fid });
    if (r.status === 200){ fv = r.data; }
    if (X.sheetFor() === 'friend') redraw();
  }
  async function acceptFight(id){
    const r = await api('fight-ok', { id });
    if (r.status === 401) return X.expired();
    if (r.status !== 200){ msg = r.data.error || '받지 못했어요'; await pollSocial(); redraw(); return; }
    fight = r.data.fight; fightAt = performance.now();
    openFight();
  }
  async function submit(f){
    if (f.id === 'frAdd'){
      const id = $('#frIdIn').value.trim().toUpperCase();
      if (!id) return true;
      const ok = await act('fr-req', { to: id });
      if (ok){ const i = $('#frIdIn'); if (i) i.value = ''; }
      return true;
    }
    if (f.id === 'chatForm'){
      const i = $('#chatIn'), t = i.value.trim();
      if (!t) return true;
      i.value = '';
      const r = await api('say', { id: chat.id, text: t });
      if (r.status === 401) return X.expired();
      if (r.status !== 200){ i.value = t; msg = r.data.error || '보내지 못했어요'; redraw(); return true; }
      msg = ''; chat.page = 0; mergeChat(r.data, false); redraw();
      return true;
    }
    return false;
  }
  async function invite(){
    const url = location.origin + location.pathname + '#friend=' + encodeURIComponent(me());
    const text = `레이즈에서 친구해요! 내 아이디는 ${me()} 예요.`;
    try {
      if (navigator.share){ await navigator.share({ title: '레이즈 친구 초대', text, url }); return; }
    } catch (e){ if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(`${text} ${url}`); msg = '초대 링크를 복사했어요 — 메시지로 보내 주세요'; }
    catch { msg = url; }
    redraw();
  }

  /* ─── 파이트 화면 ─── */
  const BT = $('#battle');
  function openFight(){
    if (fightOpen) return;
    fightOpen = true; X.closeSheetNow();
    BT.hidden = false; fightKey = ''; lastHp = {};
    if (fight) paintFight(); else $('#bStat').textContent = '불러오는 중…';
    kick(10);
  }
  function closeFight(){
    fightOpen = false; fight = null; BT.hidden = true; fightKey = '';
    kick(10);
  }
  async function pollFight(){
    const r = await api('fight');
    if (r.status === 401) return X.expired();
    if (r.status === 404) return closeFight();
    if (r.status !== 200) return;
    fight = r.data.fight; fightAt = performance.now();
    paintFight();
  }
  function hpBar(s){ return Math.max(0, Math.min(100, s.hp / s.st.hp * 100)); }
  function paintFight(){
    const f = fight;
    if (!f) return;
    const key = f.fid;
    if (key !== fightKey){
      fightKey = key; lastHp = {};
      $('#bMoves').innerHTML = (MOVES[f.me.type] || MOVES.dog).map((m, i) =>
        `<button type="button" data-mv="${i}"><b>${esc(m.n)}</b><small>${KIND[m.k]}${m.p ? ` · 위력 ${m.p}` : ''}</small></button>`).join('');
    }
    const moodOf = (s, win) => f.over ? (f.win === s.id ? 'happy' : 'sad') : s.hp / s.st.hp < 0.3 ? 'sad' : 'ok';
    for (const [k, s] of [['Me', f.me], ['You', f.you]]){
      $(`#b${k}N`).textContent = `${s.name || s.id}${k === 'You' ? ` · ${s.id}` : ''}`;
      $(`#b${k}S`).textContent = `${speciesOf(s.type, s.sp).name} · ${s.stage}/7${s.au ? ` · 공격${s.au > 0 ? '↑' : '↓'}${Math.abs(s.au)}` : ''}${s.du ? ` · 방어↑${s.du}` : ''}`;
      const bar = $(`#b${k}Hp`), pct = hpBar(s);
      bar.style.width = pct + '%'; bar.className = pct < 25 ? 'low' : pct < 50 ? 'mid' : '';
      $(`#b${k}HpT`).textContent = `${s.hp} / ${s.st.hp}`;
      const art = $(`#b${k}Art`), mood = moodOf(s), ak = `${s.type}|${s.stage}|${s.sp}|${mood}|${JSON.stringify(s.look || {})}`;
      if (art.dataset.k !== ak){ art.dataset.k = ak; art.innerHTML = svg(drawForm(s.type, s.stage, s.sp, mood, s.look)); }
      if (lastHp[k] != null && s.hp < lastHp[k]){ art.classList.remove('hit'); void art.offsetWidth; art.classList.add('hit'); }
      lastHp[k] = s.hp;
    }
    $('#bTurn').textContent = `${f.turn}턴`;
    $('#bLog').innerHTML = f.log.length ? f.log.map(l => `<p>${esc(l)}</p>`).join('') : `<p>${esc(f.you.name || f.you.id)}(와)과의 파이트! 기술을 골라 주세요.</p>`;
    document.querySelectorAll('#bMoves button').forEach((b, i) => {
      b.disabled = f.over || f.me.pick >= 0;
      b.classList.toggle('on', f.me.pick === i);
    });
    $('#bQuit').hidden = f.over;
    $('#bQuit').textContent = arm === 'quit' ? '정말 항복' : '항복';
    const O = $('#bOver');
    if (f.over){
      const won = f.win === f.me.id;
      const got = (f.got || []).filter(g => g !== 'coin').map(g => `${STAT_LABEL[g.slice(1)]} ${g[0] === '+' ? '+1' : '−1'}`).join(' · ');
      const coin = (f.got || []).includes('coin');
      O.hidden = false;
      O.innerHTML = `<div class="bres ${won ? 'win' : 'lose'}"><b>${won ? '🏆 이겼어요!' : '😵 졌어요…'}</b>
        ${f.why ? `<p>${esc(f.why)}</p>` : ''}
        <p>${won ? `능력치 점수를 얻었어요${got ? ` — ${got}` : ' (점수가 가득 찼어요)'}` : `${got ? `능력치가 깎였어요 — ${got} · ` : ''}30분 동안 쉬어야 해요`}</p>${coin ? '<p>🪙 메타코인 +10</p>' : ''}
        <button class="btn primary" type="button" id="bDone">확인</button></div>`;
    } else O.hidden = true;
    paintClock();
  }
  function paintClock(){
    const f = fight;
    if (!f || !fightOpen) return;
    if (f.over){ $('#bStat').textContent = ''; return; }
    const left = Math.max(0, Math.ceil((f.left - (performance.now() - fightAt)) / 1000));
    $('#bStat').textContent = f.me.pick >= 0
      ? `골랐어요 · ${f.you.picked ? '곧 겨뤄요' : '상대를 기다려요'} · ${left}초`
      : `기술을 골라 주세요 · ${left}초${f.you.picked ? ' · 상대는 골랐어요' : ''}`;
    $('#bStat').classList.toggle('hurry', left <= 5 && f.me.pick < 0);
  }
  setInterval(paintClock, 250);
  $('#bMoves').addEventListener('click', async e => {
    const b = e.target.closest('[data-mv]');
    if (!b || !fight || fight.over || fight.me.pick >= 0) return;
    fight.me.pick = +b.dataset.mv; paintFight();
    const r = await api('move', { i: +b.dataset.mv, turn: fight.turn });
    if (r.status === 200){ fight = r.data.fight; fightAt = performance.now(); paintFight(); }
    kick(600);
  });
  $('#bQuit').addEventListener('click', async () => {
    if (arm !== 'quit'){ arm = 'quit'; paintFight(); setTimeout(() => { if (arm === 'quit'){ arm = ''; if (fight) paintFight(); } }, 3000); return; }
    arm = '';
    const r = await api('fight-quit');
    if (r.status === 200){ fight = r.data.fight; fightAt = performance.now(); paintFight(); }
  });
  BT.addEventListener('click', async e => {
    if (!e.target.closest('#bDone')) return;
    e.target.disabled = true;
    await api('fight-done');
    closeFight();
    X.fightEnded();
  });

  /* ─── 시작 ─── */
  const h = /^#friend=([A-Za-z0-9_]{3,16})$/.exec(location.hash);
  if (h){ askHash = h[1].toUpperCase(); history.replaceState(null, '', location.pathname + location.search); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

  return {
    draw, click, submit, kick,
    start(){ kick(10); },
    stop(){ clearTimeout(timer); soc = null; badge(); if (fightOpen){ fightOpen = false; BT.hidden = true; } },
    open(){ msg = ''; page = 0; X.openSheet('friends'); kick(); },
    view,
    duo(){ return soc && soc.tg ? soc.tg : null; },
    bt(){ return soc ? soc.bt : null; },
    soc(){ return soc; },
    /** 산책 · 스토어의 답에 실려 온 지갑 · 가방 · 입은 것을 받아 둔다 */
    merge(d){
      if (!soc || !d) return;
      for (const k of ['coin', 'inv', 'look', 'gf', 'dex', 'walk', 'enc', 'bond']) if (k in d) soc[k] = d[k];
      if (X.socChanged) X.socChanged(soc);
    },
    fighting(){ return fightOpen; },
  };
}
