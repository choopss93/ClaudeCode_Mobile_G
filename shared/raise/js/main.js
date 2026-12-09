/*
 * 레이즈 — 화면. 규칙은 rules.js, 그림은 art.js.
 * 계정은 레이즈만의 것 (Studio 계정과 따로, 서버는 뿌리의 raise.js). 가입하면 복구 코드를 한 번만 보여 주고,
 * 키우는 아이 · 도감은 계정에 저장된다. 이 기기에는 그 계정의 사본만 둔다 (`raise:<아이디>`).
 * 저장은 돌봄 · 진화가 있을 때만 '바뀜' 으로 치고 30초마다 · 화면을 떠날 때 서버로 보낸다 — 시간이 흐른 것은
 * `last` 에서 다시 셀 수 있으니 보낼 필요가 없다. 다른 기기가 먼저 저장했으면(409) 그쪽을 받는다.
 * 시간은 서버 시계(serverNow) — 폰 시계를 돌려 빨리 키울 수 없게.
 */
import { TYPES, FORMS, FINAL, NEED, STATS, SPECIES_N, speciesOf, typeOf, newPet, advance, act, etaOf, rateOf, avgOf, traitOf, cleanPet } from './rules.js?v=4';
import { draw, drawForm, drawEgg, svg, pixelMode, setPixel } from './art.js?v=7';
import { serverNow, syncClock } from '../../js/clock.js';
import { initFriends } from './friends.js?v=3';
import { initWalk } from './walk.js?v=2';

const $ = s => document.querySelector(s);
const AUTH = 'raise.auth', LEGACY = 'raise', LEGACY_BOOK = 'raise.book';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let pet = null, pick = null, happyTill = 0, lastArt = '', bookPage = 0, sheetFor = null;
let auth = readAuth(), rev = 0, dirty = false, pushing = false, bookList = [];
let recShown = '', recNext = null;          // 한 번만 보여 주는 복구 코드와, 확인한 뒤 할 일
let FR = null, WK = null;                   // 친구 (friends.js) · 산책 · 스토어 (walk.js)
let bookTab = 'raised';

/* ─── 계정 · 저장 ─── */
function readAuth(){
  try { const a = JSON.parse(localStorage.getItem(AUTH)); return a && a.token && a.id ? a : null; } catch { return null; }
}
const readJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const cacheKey = () => 'raise:' + auth.id;
function fixBook(b){
  // 20가지가 생기기 전의 기록에는 sp 가 없다 — 빛깔(hue)로 하나를 정해 둔다
  return Array.isArray(b) ? b.filter(x => x && FORMS[x.type]).slice(0, 150)
    .map(x => ({ ...x, sp: Number.isFinite(+x.sp) ? Math.abs(+x.sp | 0) % SPECIES_N : Math.floor(+x.hue || 0) % SPECIES_N })) : [];
}
function writeCache(){
  if (!auth) return;
  try { localStorage.setItem(cacheKey(), JSON.stringify({ pet, book: bookList, rev, dirty })); } catch {}
}
/** 바뀐 것을 적는다. mark=false 면 이 기기 사본만 (흐른 시간은 서버로 보낼 것이 아니다). */
function save(mark = true){ if (mark) dirty = true; writeCache(); }
const book = () => bookList;
function addBook(p){
  bookList.unshift({ type: p.type, sp: p.sp, name: p.name, hue: p.hue, trait: traitOf(p), born: p.born, done: serverNow() });
  bookList = bookList.slice(0, 150);
}
async function api(path, body = {}, keepalive = false){
  try {
    const res = await fetch('/api/raise/' + path, { method: 'POST', cache: 'no-store', keepalive,
      headers: { 'Content-Type': 'application/json', 'X-Raise': auth ? auth.token : '' }, body: JSON.stringify(body) });
    let data = {};
    try { data = await res.json(); } catch {}
    return { status: res.status, data };
  } catch { return { status: 0, data: { error: '인터넷에 연결되지 않았어요' } }; }
}
/** 서버의 것을 받아들인다. */
function adopt(d){
  pet = cleanPet(d.pet);
  if (pet) advance(pet, serverNow());
  bookList = fixBook(d.book);
  rev = d.rev | 0; dirty = false;
  writeCache();
}
async function push(keepalive = false){
  if (!auth || !dirty || pushing) return;
  pushing = true; dirty = false;
  const r = await api('save', { pet, book: bookList, base: rev }, keepalive);
  pushing = false;
  if (r.status === 200){ rev = r.data.rev | 0; writeCache(); }
  else if (r.status === 409){ adopt(r.data); show(); say('다른 기기에서 키운 모습을 불러왔어요', 3000); }
  else if (r.status === 401) expired();
  else { dirty = true; writeCache(); }
}
/** 로그인 · 가입 · 복구로 받은 표와 계정. */
function enter(d){
  auth = { token: d.token, id: d.id };
  try { localStorage.setItem(AUTH, JSON.stringify(auth)); } catch {}
  const c = readJSON(cacheKey());
  if (d.pet || (d.rev | 0) > 0){
    adopt(d);
    // 이 기기에서 못 보낸 것이 있고 서버가 그 뒤로 바뀌지 않았으면 이 기기 것을 올린다
    if (c && c.dirty && (c.rev | 0) === (d.rev | 0)){ pet = cleanPet(c.pet); bookList = fixBook(c.book); save(); push(); }
  } else {
    // 서버가 비었다 — 계정이 생기기 전에 이 기기에서 키우던 아이가 있으면 계정으로 옮긴다
    const legacy = cleanPet(readJSON(LEGACY));
    pet = (c && cleanPet(c.pet)) || legacy;
    bookList = fixBook((c && c.book) || readJSON(LEGACY_BOOK) || []);
    if (pet) advance(pet, serverNow());
    rev = d.rev | 0;
    if (pet || bookList.length){ save(); push(); } else writeCache();
    if (legacy){ localStorage.removeItem(LEGACY); localStorage.removeItem(LEGACY_BOOK); }
  }
}
function forget(){
  if (auth) try { localStorage.removeItem(cacheKey()); } catch {}
  try { localStorage.removeItem(AUTH); } catch {}
  auth = null; pet = null; bookList = []; rev = 0; dirty = false;
  if (FR) FR.stop();
  if (WK && WK.walking()) WK.hide();
  tab = 'login';                       // 다시 보이는 첫 화면은 로그인 탭 ('비밀번호를 잊었어요' 가 보이게)
}
function expired(){ forget(); closeSheetNow(); show(); authMsg('다시 로그인해 주세요'); }

/* ─── 시간 글 ─── */
function dur(ms){
  const m = Math.ceil(ms / 60000);
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}시간 ${r}분` : `${h}시간`;
}
function dateOf(ms){
  const d = new Date(ms + 9 * 3600000);      // 한국 시간
  return `${d.getUTCFullYear()}.${d.getUTCMonth() + 1}.${d.getUTCDate()}`;
}

/* ─── 가입 · 로그인 ─── */
let tab = 'login', checkSeq = 0, checkTimer = 0, idFree = null;
const cleanIdIn = v => String(v || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 16);
function authMsg(t, bad = false){ const m = $('#authMsg'); m.textContent = t || ''; m.classList.toggle('bad', bad); }
function paintAuth(){
  const su = tab === 'signup';
  for (const b of document.querySelectorAll('#tabs button')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  $('#pw2Row').classList.toggle('off', !su);
  $('#pwIn').autocomplete = su ? 'new-password' : 'current-password';
  $('#pwIn').placeholder = su ? '비밀번호 (8자 이상)' : '비밀번호';
  $('#authBtn').textContent = su ? '가입하고 복구 코드 받기' : '로그인';
  $('#forgotBtn').hidden = su;
  paintIdMsg(); paintPwMsg();
  if (!$('#authArt').firstChild){
    const picks = TYPES.map(t => [t.key, Math.floor(Math.random() * SPECIES_N)]).sort(() => Math.random() - 0.5).slice(0, 3);
    $('#authArt').innerHTML = picks.map(([t, sp], i) => svg(drawForm(t, [7, 5, 3][i], sp, 'happy'))).join('');
  }
}
function paintIdMsg(){
  const m = $('#idMsg'), id = $('#idIn').value;
  m.className = 'hint';
  $('#mRow').hidden = true;
  if (tab !== 'signup' || !id){ m.textContent = tab === 'signup' ? '영문 대문자 · 숫자 · _ 로 3~16자' : ''; return; }
  if (idFree === null){ m.textContent = '확인하는 중…'; return; }
  m.textContent = idFree.ok ? (idFree.master ? '👑 마스터 아이디 — 마스터 코드가 있어야 해요' : '✓ 쓸 수 있는 아이디예요') : '✕ ' + idFree.why;
  $('#mRow').hidden = !(idFree.ok && idFree.master);
  m.classList.add(idFree.ok ? 'good' : 'bad');
}
function paintPwMsg(){
  const m = $('#pwMsg'), a = $('#pwIn').value, b = $('#pw2In').value;
  m.className = 'hint';
  if (tab !== 'signup'){ m.textContent = ''; return; }
  if (!a){ m.textContent = '8자 이상 · 아이디와 다르게'; return; }
  if (a.length < 8){ m.textContent = `✕ ${8 - a.length}자 더 적어 주세요`; m.classList.add('bad'); return; }
  if (!b){ m.textContent = '한 번 더 적어 주세요'; return; }
  m.textContent = a === b ? '✓ 일치해요' : '✕ 서로 달라요';
  m.classList.add(a === b ? 'good' : 'bad');
}
$('#tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  tab = b.dataset.tab; authMsg('');
  if (tab === 'signup') liveCheck();
  paintAuth();
});
function liveCheck(){
  clearTimeout(checkTimer); idFree = null;
  const id = $('#idIn').value;
  if (tab !== 'signup' || !id) return paintIdMsg();
  if (!/^[A-Z0-9_]{3,16}$/.test(id)){ idFree = { ok: false, why: '영문 대문자 · 숫자 · _ 로 3~16자예요' }; return paintIdMsg(); }
  paintIdMsg();
  const seq = ++checkSeq;
  checkTimer = setTimeout(async () => {
    const r = await api('check', { id });
    if (seq !== checkSeq) return;                 // 마지막에 물은 것의 답만 받는다
    idFree = r.status === 200 ? r.data : { ok: false, why: r.data.error || '확인하지 못했어요' };
    paintIdMsg();
  }, 400);
}
$('#idIn').addEventListener('input', e => {
  const v = cleanIdIn(e.target.value);
  if (v !== e.target.value) e.target.value = v;
  liveCheck();
});
$('#pwIn').addEventListener('input', paintPwMsg);
$('#pw2In').addEventListener('input', paintPwMsg);
document.addEventListener('click', e => {
  const b = e.target.closest('[data-eye]');
  if (!b) return;
  const i = document.getElementById(b.dataset.eye);
  i.type = i.type === 'password' ? 'text' : 'password';
  b.textContent = i.type === 'password' ? '보기' : '숨김';
});
$('#authForm').addEventListener('submit', async e => {
  e.preventDefault();
  const id = $('#idIn').value, pw = $('#pwIn').value;
  if (!id || !pw) return authMsg('아이디와 비밀번호를 적어 주세요', true);
  if (tab === 'signup'){
    if (!/^[A-Z0-9_]{3,16}$/.test(id)) return authMsg('아이디는 영문 대문자 · 숫자 · _ 로 3~16자예요', true);
    if (idFree && !idFree.ok) return authMsg(idFree.why, true);
    if (pw.length < 8) return authMsg('비밀번호는 8자 이상이에요', true);
    if (pw !== $('#pw2In').value) return authMsg('비밀번호가 서로 달라요', true);
  }
  const btn = $('#authBtn');
  btn.disabled = true; authMsg(tab === 'signup' ? '계정을 만드는 중…' : '들어가는 중…');
  const r = await api(tab, tab === 'signup' && id === 'MASTER' ? { id, pw, master: $('#mIn').value } : { id, pw });
  btn.disabled = false;
  if (r.status !== 200) return authMsg(r.data.error || '잠시 뒤에 다시 해 주세요', true);
  $('#pwIn').value = ''; $('#pw2In').value = ''; $('#mIn').value = ''; authMsg('');
  enter(r.data);
  if (tab === 'signup') showRecovery(r.data.recovery, `${r.data.id} 계정을 만들었어요. 이 코드를 꼭 적어 두세요.`, () => show());
  else show();
});

/* ─── 첫 화면 ─── */
function drawRandomEgg(){
  return `<ellipse cx="100" cy="176" rx="40" ry="7" fill="rgba(0,0,0,.14)"/>
    <defs><linearGradient id="re" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFC4B0"/><stop offset=".5" stop-color="#FFF0A8"/><stop offset="1" stop-color="#B8E3FF"/></linearGradient></defs>
    <path d="M100 60 C140 60 150 130 146 145 C140 170 120 178 100 178 C80 178 60 170 54 145 C50 130 60 60 100 60Z" fill="url(#re)" stroke="#C9A88E" stroke-width="2.5"/>
    <text x="100" y="140" text-anchor="middle" font-size="46" font-weight="700" fill="#8A6A55" font-family="sans-serif">?</text>`;
}
const EGGS = [...TYPES, { key: 'random', label: '랜덤' }];
const EGG_NOTE = { plant: '싹에서 꽃나무까지', dog: '꼬리 흔드는 친구', cat: '살금살금 냥이', animal: '숲속의 작은 짐승',
  bug: '꼬물이에서 날개까지', monster: '알쏭달쏭 괴물', random: '여섯 종류 중 하나' };
let eggAt = 0;
function eggKey(){ return EGGS[eggAt].key; }
function paintStart(){
  pick = eggKey();
  $('#eggs').innerHTML = `<div class="car" id="car">
      <button class="arr l" type="button" data-go="-1" aria-label="이전 알" ${eggAt ? '' : 'disabled'}>‹</button>
      <div class="track" id="track" style="transform:translateX(${-eggAt * 100}%)">${EGGS.map((t, i) =>
        `<div class="slide" aria-hidden="${i !== eggAt}">${svg(t.key === 'random' ? drawRandomEgg() : drawEgg(t.key))}<b>${t.label} 알</b><small>${EGG_NOTE[t.key]} · 20가지 중 하나</small></div>`).join('')}</div>
      <button class="arr r" type="button" data-go="1" aria-label="다음 알" ${eggAt < EGGS.length - 1 ? '' : 'disabled'}>›</button>
    </div>
    <div class="pips">${EGGS.map((t, i) => `<button type="button" data-at="${i}" aria-label="${t.label} 알" aria-current="${i === eggAt}"></button>`).join('')}</div>`;
  markEgg();
}
/* 고친 것만 바꾼다 — 통째로 다시 그리면 미끄러지는 움직임이 안 보인다 */
function markEgg(){
  pick = eggKey();
  $('#track').style.transform = `translateX(${-eggAt * 100}%)`;
  document.querySelectorAll('#track .slide').forEach((d, i) => d.setAttribute('aria-hidden', i !== eggAt));
  document.querySelectorAll('.pips button').forEach((d, i) => d.setAttribute('aria-current', i === eggAt));
  $('#car .arr.l').disabled = eggAt === 0;
  $('#car .arr.r').disabled = eggAt === EGGS.length - 1;
  $('#takeBtn').textContent = `${EGGS[eggAt].label} 알로 할래요 ›`;
}
function goEgg(i){
  eggAt = Math.max(0, Math.min(EGGS.length - 1, i));
  markEgg();
}
$('#eggs').addEventListener('click', e => {
  const g = e.target.closest('[data-go]'), at = e.target.closest('[data-at]');
  if (g) goEgg(eggAt + Number(g.dataset.go));
  else if (at) goEgg(Number(at.dataset.at));
});
/* 손가락으로 밀기 — 따라 움직이다가 폭의 1/5 넘게 또는 빠르게 밀면 넘어간다 */
let sw = null;
$('#eggs').addEventListener('pointerdown', e => {
  const car = e.target.closest('.car');
  if (!car || e.target.closest('.arr') || (e.pointerType === 'mouse' && e.button)) return;
  sw = { x: e.clientX, y: e.clientY, t: performance.now(), w: car.clientWidth, id: e.pointerId, on: false };
});
$('#eggs').addEventListener('pointermove', e => {
  if (!sw || e.pointerId !== sw.id) return;
  const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
  if (!sw.on) {
    if (Math.abs(dx) < 8) return;
    if (Math.abs(dy) > Math.abs(dx)) { sw = null; return; }
    sw.on = true;
    $('#car').setPointerCapture?.(e.pointerId);
    $('#track').classList.add('drag');
  }
  const edge = (eggAt === 0 && dx > 0) || (eggAt === EGGS.length - 1 && dx < 0);
  const off = edge ? dx / 3 : dx;
  $('#track').style.transform = `translateX(calc(${-eggAt * 100}% + ${off}px))`;
});
function endSwipe(e){
  if (!sw || e.pointerId !== sw.id) return;
  const s = sw; sw = null;
  if (!s.on) return;
  const tr = $('#track'); tr.classList.remove('drag');
  const dx = e.clientX - s.x, fast = Math.abs(dx) / Math.max(1, performance.now() - s.t) > 0.45;
  if (Math.abs(dx) > s.w / 5 || (fast && Math.abs(dx) > 24)) goEgg(eggAt + (dx < 0 ? 1 : -1));
  else goEgg(eggAt);
}
$('#eggs').addEventListener('pointerup', endSwipe);
$('#eggs').addEventListener('pointercancel', endSwipe);
document.addEventListener('keydown', e => {
  if ($('#start').hidden || !sheet.hidden || e.target.closest('input')) return;
  if (e.key === 'ArrowLeft') goEgg(eggAt - 1);
  if (e.key === 'ArrowRight') goEgg(eggAt + 1);
});
/* 알을 고른 다음 페이지에서 이름을 짓는다 */
let naming = false;
function paintNaming(){
  const t = EGGS[eggAt];
  $('#nameTitle').innerHTML = `<span class="title">${t.label} 알</span>`;
  $('#nameArt').innerHTML = svg(t.key === 'random' ? drawRandomEgg() : drawEgg(t.key));
  $('#nameHint').textContent = t.key === 'random' ? '비워 두면 깨어난 종류 이름으로 불러요' : `비워 두면 '${t.label}' 라고 불러요`;
}
$('#takeBtn').addEventListener('click', () => { naming = true; $('#nameIn').value = ''; show(); });
$('#backEgg').addEventListener('click', () => { naming = false; show(); });
$('#nameForm').addEventListener('submit', e => {
  e.preventDefault();
  $('#nameIn').blur();
  pick = eggKey();
  pet = newPet(pick, $('#nameIn').value, serverNow());
  $('#nameIn').value = '';
  naming = false;
  save();
  show();
  say(pick === 'random' ? `${typeOf(pet.type).label} 알이 왔어요!` : '알을 받았어요! 톡톡 두드려 주세요');
});

/* ─── 키우는 화면 ─── */
function moodOf(p){
  if (p.sick) return 'sick';
  if (p.asleep) return 'sleep';
  if (performance.now() < happyTill) return 'happy';
  const a = avgOf(p);
  if (p.stage > 0 && a < 35) return 'sad';
  return a >= 80 ? 'happy' : 'ok';
}
let sayTimer = 0;
function say(t, ms = 2200){
  const el = $('#say');
  if (!t){ el.classList.add('off'); return; }
  el.textContent = t; el.classList.remove('off');
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => el.classList.add('off'), ms);
}
function hop(cls = 'hop'){
  const s = $('#stage');
  s.classList.remove('hop', 'evolve'); void s.offsetWidth; s.classList.add(cls);
  setTimeout(() => s.classList.remove(cls), cls === 'evolve' ? 1300 : 600);
}

const ACTS = [
  { k: 'feed', icon: '🍚', label: '밥주기' },
  { k: 'play', icon: '🎾', label: '놀아주기' },
  { k: 'wash', icon: '🫧', label: '씻기기' },
  { k: 'sleep', icon: '🌙', label: '재우기' },
];

function paintHome(){
  const p = pet, f = FORMS[p.type];
  $('#petName').textContent = p.name;
  $('#petForm').textContent = p.stage === 0
    ? `${f[0]} · 깨어나기 전`
    : `${speciesOf(p.type, p.sp).name} · ${p.stage}/7${p.stage === FINAL ? ' · 최종 진화' : ''} · ${traitOf(p)}${FR && FR.soc() && FR.soc().bond ? ` · 💗${FR.soc().bond.lv}` : ''}`;
  $('#steps').innerHTML = Array.from({ length: 7 }, (_, i) =>
    `<i class="${i < p.stage ? 'on' : ''} ${i + 1 === p.stage ? 'now' : ''}"></i>`).join('');

  const st = $('#stage');
  st.classList.toggle('sleep', p.asleep);
  st.classList.toggle('sick', p.sick);
  $('#zzz').hidden = !p.asleep;
  const mood = moodOf(p);
  const crack = p.stage === 0 ? Math.min(1, p.grow / NEED[0]) : 0;
  // 함께 있기 — 친구의 아이가 곁에 선다 (사용자 요청: 서로 받아들이면 화면에 함께 보인다)
  const duo = FR && FR.duo(), dp = duo && duo.pet;
  const dk = duo ? `${duo.id}|${dp ? [dp.type, dp.stage, dp.sp, dp.asleep, dp.sick, dp.name, JSON.stringify(dp.look || {})].join(',') : '-'}` : '';
  const S = FR && FR.soc(), look = S && p.stage > 0 ? S.look : null;
  const key = `${p.type}|${p.stage}|${p.sp}|${mood}|${p.stage === 0 ? Math.floor(crack * 3) : ''}|${dk}|${JSON.stringify(look || {})}`;
  if (key !== lastArt){
    lastArt = key;
    st.classList.toggle('duo', !!duo);
    $('#petBox').innerHTML = svg(draw(p, mood, look), 'pet') + (duo ? `<button type="button" class="buddy" data-buddy="${esc(duo.id)}" aria-label="${esc(duo.id)}의 아이">${dp
      ? svg(dp.stage === 0 ? drawEgg(dp.type) : drawForm(dp.type, dp.stage, dp.sp, dp.sick ? 'sick' : dp.asleep ? 'sleep' : 'happy', dp.look)) : ''}<span><i class="${duo.on ? 'y' : ''}"></i>${esc(duo.id)}${dp ? ' · ' + esc(dp.name) : ' · 아이 없음'}</span></button>` : '');
  }

  // 자라는 줄
  const g = $('#grow');
  if (p.stage >= FINAL){
    if (!g.querySelector('#growBtn')) g.innerHTML = `<button class="btn primary" id="growBtn" type="button">🎉 최종 진화 완료 · 도감에 넣고 새 알 받기</button>`;
  } else {
    const eta = etaOf(p), pct = Math.min(100, p.grow / NEED[p.stage] * 100);
    const what = p.stage === 0 ? '깨어나기까지' : '다음 진화까지';
    const r = rateOf(p);
    const txt = eta == null
      ? (p.sick ? '<b>아파서 자라지 않아요</b> · 치료해 주세요' : '<b>돌봄이 모자라 멈췄어요</b>')
      : `${what} <b>약 ${dur(eta)}</b>${r < 1 ? ' · 느려요' : ''}`;
    g.innerHTML = `<div id="growTxt"><span>${txt}</span><span class="r">${Math.floor(pct)}%</span></div><div class="bar"><i style="width:${pct}%"></i></div>`;
  }

  // 상태
  $('#stats').innerHTML = STATS.map(s => {
    const v = p.stage === 0 ? 0 : Math.round(p[s.key]);
    const lv = p.stage === 0 ? '' : v < 25 ? 'low' : v < 55 ? 'mid' : 'ok';
    return `<div class="st ${lv}"><span>${s.icon} ${s.label}</span><div class="bar"><i style="width:${v}%"></i></div><em>${p.stage === 0 ? '–' : v}</em></div>`;
  }).join('');

  // 단추 — 아프면 '놀아주기' 자리가 '치료', 자면 '재우기' 가 '깨우기'
  $('#acts').innerHTML = ACTS.map(a => {
    let { k, icon, label } = a, cls = '';
    if (k === 'play' && p.sick){ k = 'heal'; icon = '💊'; label = '치료하기'; cls = 'warn'; }
    if (k === 'sleep' && p.asleep){ icon = '☀️'; label = '깨우기'; }
    const off = p.stage === 0 || (p.asleep && k !== 'sleep');
    return `<button type="button" data-act="${k}" class="${cls}" ${off ? 'disabled' : ''}><span>${icon}</span>${label}</button>`;
  }).join('');
}

$('#acts').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b || !pet) return;
  advance(pet, serverNow());
  const r = act(pet, b.dataset.act);
  if (r.ok){ happyTill = performance.now() + 1800; hop(); }
  say(r.say);
  save(); paintHome();
});
$('#grow').addEventListener('click', e => {
  if (e.target.closest('#growBtn')) openSheet('next');
});

// 그림을 톡 — 쓰다듬기 (알이면 따뜻하게)
let petAt = 0;
$('#stage').addEventListener('click', e => {
  const b = e.target.closest('[data-buddy]');
  if (b && FR) FR.view(b.dataset.buddy);
});
$('#stage').addEventListener('pointerdown', e => {
  if (e.target.closest('.buddy')) return;
  if (!pet || performance.now() - petAt < 350) return;
  petAt = performance.now();
  advance(pet, serverNow());
  if (pet.asleep){ say('쿨쿨…'); return; }
  const r = act(pet, 'pet');
  const rect = $('#stage').getBoundingClientRect();
  const h = document.createElement('span');
  h.className = 'heart'; h.textContent = pet.stage === 0 ? '✨' : '💗';
  h.style.left = (e.clientX - rect.left - 11) + 'px'; h.style.top = (e.clientY - rect.top - 14) + 'px';
  $('#stage').appendChild(h); setTimeout(() => h.remove(), 1000);
  happyTill = performance.now() + 1200; hop();
  if (r.say) say(r.say, 1200);
  save(); paintHome();
});

/* ─── 창 ─── */
const sheet = $('#sheet');
/* 잠긴 창 — 복구 코드를 보여 주는 동안은 '적어 두었어요' 를 눌러야만 닫힌다 (바깥 톡 · Esc · ✕ 안 됨) */
const LOCKED = new Set(['recovery']);
function openSheet(what){
  sheetFor = what; sheet.hidden = false;
  $('#sheetX').hidden = LOCKED.has(what);
  drawSheet();
  const f = sheet.querySelector('.body input:not([type=checkbox])');
  (f && !matchMedia('(hover:none)').matches ? f : $('#sheetX')).focus();
}
function closeSheetNow(){ sheetFor = null; sheet.hidden = true; }
function closeSheet(){
  if (LOCKED.has(sheetFor)) return;
  if (sheetFor === 'evolve' && pet){ pet.seen = pet.stage; save(); }
  sheetFor = null; sheet.hidden = true;
  if (pet) checkEvolve();
}
$('#sheetX').onclick = closeSheet;
sheet.addEventListener('click', async e => {
  if (e.target === sheet) return closeSheet();
  const b = e.target.closest('[data-do]');
  if (!b) return;
  const d = b.dataset.do;
  if (FR && await FR.click(d, b)) return;
  if (WK && await WK.click(d, b)) return;
  if (d === 'bkTab'){ bookTab = b.dataset.t; bookPage = 0; drawSheet(); return; }
  if (d === 'close') closeSheet();
  else if (d === 'prev'){ bookPage--; drawSheet(); }
  else if (d === 'next'){ bookPage++; drawSheet(); }
  else if (d === 'newEgg'){
    if (pet && pet.stage >= FINAL) addBook(pet);
    pet = null; save(); push(); sheetFor = null; sheet.hidden = true; show();
  }
  else if (d === 'release'){ openSheet('release'); }
  else if (d === 'copyRec'){
    navigator.clipboard?.writeText(recShown).then(() => { b.textContent = '복사했어요 ✓'; }, () => { b.textContent = '길게 눌러 복사해 주세요'; });
  }
  else if (d === 'recDone'){
    if (!$('#recOk').checked) return;
    recShown = ''; closeSheetNow();
    const n = recNext; recNext = null; if (n) n();
  }
  else if (d === 'recNew') openSheet('recNew');
  else if (d === 'stats'){
    const r = await api('stats');
    b.textContent = r.status === 200 ? `👑 가입한 계정 ${r.data.accounts}개` : (r.data.error || '불러오지 못했어요');
  }
  else if (d === 'del') openSheet('del');
  else if (d === 'logout' || d === 'logoutAll'){
    b.disabled = true;
    await push();
    if (d === 'logoutAll'){
      const r = await api('logout-all');
      if (r.status !== 200 && r.status !== 401){ b.disabled = false; const m = sheet.querySelector('.formMsg'); if (m) m.textContent = r.data.error || '잠시 뒤에 다시 해 주세요'; return; }
    }
    forget(); closeSheetNow(); show(); authMsg(d === 'logoutAll' ? '모든 기기에서 로그아웃했어요' : '로그아웃했어요');
  }
  else if (d === 'px'){
    setPixel(b.dataset.v === '1'); lastArt = ''; if (pet) paintHome(); drawSheet();
  }
  else if (d === 'rename'){
    const v = $('#renameIn').value.trim().slice(0, 10);
    if (v && pet){ pet.name = v; save(); paintHome(); }
    closeSheet();
  }
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
sheet.addEventListener('change', e => {
  if (e.target.id === 'recOk') $('#recGo').disabled = !e.target.checked;
  if (e.target.id === 'delOk') $('#delGo').disabled = !e.target.checked;
});
sheet.addEventListener('input', e => {
  if (e.target.id === 'fId') e.target.value = cleanIdIn(e.target.value);
  if (e.target.id === 'fCode') e.target.value = e.target.value.toUpperCase();
  if (e.target.id === 'frIdIn') e.target.value = cleanIdIn(e.target.value);
});
sheet.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, msg = sheet.querySelector('.formMsg'), btn = f.querySelector('button[type=submit]');
  if (FR && await FR.submit(f)) return;
  const say2 = t => { if (msg) msg.textContent = t; };
  const busy = on => { if (btn){ btn.disabled = on; } };
  if (f.id === 'forgotForm'){
    const id = $('#fId').value, code = $('#fCode').value, pw = $('#fPw').value, pw2 = $('#fPw2').value;
    if (!id || !code) return say2('아이디와 복구 코드를 적어 주세요');
    if (pw.length < 8) return say2('새 비밀번호는 8자 이상이에요');
    if (pw !== pw2) return say2('새 비밀번호가 서로 달라요');
    busy(true); say2('확인하는 중…');
    const r = await api('recover', { id, code, pw });
    busy(false);
    if (r.status !== 200) return say2(r.data.error || '잠시 뒤에 다시 해 주세요');
    enter(r.data);
    showRecovery(r.data.recovery, '새 복구 코드예요. 예전 코드는 이제 쓸 수 없어요.', () => show());
  } else if (f.id === 'recNewForm'){
    busy(true); say2('만드는 중…');
    const r = await api('recovery-new', { pw: $('#rPw').value });
    busy(false);
    if (r.status === 401 && !r.data.error) return expired();
    if (r.status !== 200) return say2(r.data.error || '잠시 뒤에 다시 해 주세요');
    showRecovery(r.data.recovery, '새 복구 코드예요. 예전 코드는 이제 쓸 수 없어요.', () => openSheet('account'));
  } else if (f.id === 'delForm'){
    busy(true); say2('지우는 중…');
    const r = await api('delete', { pw: $('#dPw').value });
    busy(false);
    if (r.status !== 200) return say2(r.data.error || '잠시 뒤에 다시 해 주세요');
    forget(); closeSheetNow(); show(); authMsg('계정을 지웠어요');
  }
});
function showRecovery(code, sub, next){
  recShown = code; recNext = next; recSub = sub;
  openSheet('recovery');
}
let recSub = '';
document.addEventListener('click', e => {
  if (e.target.closest('[data-fr]') && FR){ FR.open(); return; }
  const o = e.target.closest('[data-open]');
  if (o){ bookPage = 0; openSheet(o.dataset.open); }
});

const HOW = `<ol class="how">
  <li><b>알을 골라</b> 받아요 — 식물 · 강아지 · 고양이 · 동물 · 곤충 · 괴물, 랜덤도 있어요. 종류마다 <b>20가지 생명체</b> 중 하나가 깨어나요.</li>
  <li>알을 <b>톡톡</b> 두드리면 더 빨리 따뜻해져 깨어나요.</li>
  <li>깨어나면 <b>여섯 번 진화</b>해 <b>일곱 번째 모습</b>이 최종 진화예요. 모두 이틀쯤 걸려요.</li>
  <li><b>실제 시간</b>이 흘러요. 앱을 닫아도 배가 고파지고 졸려요. 하루 몇 번 들러 주세요.</li>
  <li>배부름 · 기분 · 청결 · 기운이 <b>넉넉하면 빨리</b>, 모자라면 느리게 자라요.</li>
  <li>밤에는 <b>재워 두세요</b> — 자는 동안은 배가 천천히 고파져요.</li>
  <li>하나라도 바닥나면 <b>아파요</b>. 아픈 동안은 자라지 않으니 💊 치료해 주세요.</li>
  <li>그림을 톡 하면 쓰다듬어요. 가장 많이 해 준 돌봄으로 <b>성격</b>이 정해져요.</li>
  <li>다 자라면 <b>도감</b>에 남기고 새 알을 받아요. 120가지를 모두 모아 보세요.</li>
  <li>아이와 도감은 <b>계정</b>에 저장돼요. 다른 폰에서도 로그인하면 이어서 키워요.</li>
  <li>가입할 때 받은 <b>복구 코드</b>로만 비밀번호를 되찾아요. 잃어버리면 새 계정을 만들어야 해요.</li>
</ol>`;

function drawSheet(refit = false){
  const T = $('#sheetTitle'), Sub = $('#sheetSub'), B = $('#sheetBody'), F = $('#sheetBtns');
  B.className = 'body';
  if (FR && FR.draw(sheetFor, T, Sub, B, F, refit)) return;
  if (WK && WK.draw(sheetFor, T, Sub, B, F, refit)) return;
  if (sheetFor === 'how'){
    T.textContent = '레이즈 안내';
    Sub.textContent = '알에서 깨어나 일곱 번째 모습까지 키우는 게임이에요.';
    B.innerHTML = HOW;
    F.innerHTML = `<button class="btn" data-do="close" type="button">닫기</button>`;
  } else if (sheetFor === 'evolve'){
    const p = pet, f = FORMS[p.type];
    const spn = speciesOf(p.type, p.sp).name;
    T.textContent = p.stage === 1 ? `${spn}(이)가 깨어났어요!` : p.stage === FINAL ? '최종 진화 완료!' : '진화했어요!';
    Sub.textContent = p.stage === 1 ? `${typeOf(p.type).label} ${SPECIES_N}가지 중 ${spn}(이)가 나왔어요.` : `${spn} · ${f[p.stage - 1]} → ${f[p.stage]}`;
    B.innerHTML = `<div class="big">${svg(drawForm(p.type, p.stage, p.sp, 'happy'))}<b>${p.stage === 1 ? esc(spn) : esc(f[p.stage])}</b><p>${p.stage}/7번째 모습${p.stage < FINAL ? ` · 다음 모습까지 잘 돌본 시간 ${dur(NEED[p.stage])}` : ' · 끝까지 키워 줘서 고마워요'}</p></div>`;
    F.innerHTML = `<button class="btn primary" data-do="close" type="button">좋아요</button>`;
  } else if (sheetFor === 'book'){
    const raised = book(), dex = (FR && FR.soc() && FR.soc().dex) || [], PER = innerHeight < 600 && innerWidth < innerHeight ? 3 : 6;
    const b = bookTab === 'caught' ? dex : raised;
    const pages = Math.max(1, Math.ceil(b.length / PER));
    bookPage = Math.max(0, Math.min(pages - 1, bookPage));
    // 모은 생명체 — 키운 아이와 잡은 아이를 함께 센다
    const got = t => new Set([...raised, ...dex].filter(x => x.type === t).map(x => x.sp)).size;
    T.textContent = '📖 도감';
    Sub.textContent = `키운 아이 ${raised.length} · 잡은 아이 ${dex.length} · 모은 생명체 ${TYPES.reduce((n, t) => n + got(t.key), 0)}/${TYPES.length * SPECIES_N}`;
    const items = b.slice(bookPage * PER, bookPage * PER + PER);
    let cells = bookTab === 'caught'
      ? items.map(x => `<div class="bk">${svg(drawForm(x.type, x.stage, x.sp, 'happy'))}<b>${speciesOf(x.type, x.sp).name}</b><small>${esc(FORMS[x.type][x.stage])} · ${x.stage}/7</small><small>${dateOf(x.at)} 산책</small></div>`)
      : items.map(x => `<div class="bk">${svg(drawForm(x.type, FINAL, x.sp, 'happy'))}<b>${esc(x.name)}</b><small>${speciesOf(x.type, x.sp).name} · ${esc(x.trait)}</small><small>${dateOf(x.done)}</small></div>`);
    while (cells.length < PER) cells.push(`<div class="bk none">${b.length ? '' : bookTab === 'caught' ? '산책하다 만난 아이를 잡으면 여기에 남아요' : '최종 진화까지 키우면 여기에 남아요'}</div>`);
    B.innerHTML = `<div class="tabs bktabs" role="tablist"><button type="button" role="tab" data-do="bkTab" data-t="raised" aria-selected="${bookTab !== 'caught'}">🌱 키운 아이</button><button type="button" role="tab" data-do="bkTab" data-t="caught" aria-selected="${bookTab === 'caught'}">🐾 잡은 아이</button></div>
      <div class="kinds">${TYPES.map(t => `<span class="${got(t.key) ? 'on' : ''}">${t.icon} ${got(t.key)}/${SPECIES_N}</span>`).join('')}</div>
      <div id="book">${cells.join('')}</div>
      ${pages > 1 ? `<div class="pager"><button class="btn" data-do="prev" ${bookPage ? '' : 'disabled'} type="button">‹</button>${bookPage + 1} / ${pages}<button class="btn" data-do="next" ${bookPage < pages - 1 ? '' : 'disabled'} type="button">›</button></div>` : ''}`;
    F.innerHTML = `<button class="btn" data-do="close" type="button">닫기</button>`;
  } else if (sheetFor === 'opt'){
    T.textContent = '⚙ 설정';
    Sub.textContent = pet ? `${pet.name} · ${dateOf(pet.born)}에 받은 알` : '';
    B.innerHTML = (pet ? `<div class="stack"><label for="renameIn" style="font-size:12px;color:var(--muted);font-weight:600">이름 바꾸기</label>
      <input id="renameIn" class="field" maxlength="10" value="${esc(pet.name)}"></div>` : '') +
      `<div class="optlbl">그림체</div><div class="tabs pxtabs" role="tablist"><button type="button" role="tab" data-do="px" data-v="1" aria-selected="${pixelMode()}">👾 픽셀</button><button type="button" role="tab" data-do="px" data-v="0" aria-selected="${!pixelMode()}">✨ 매끈하게</button></div>` +
      `<div class="optrow"><button class="btn" data-open="how" type="button">ⓘ 안내</button><button class="btn" data-open="account" type="button">👤 계정</button></div>`;
    F.innerHTML = `<button class="btn" data-do="release" type="button">새 알 받기…</button><button class="btn primary" data-do="rename" type="button">저장</button>`;
  } else if (sheetFor === 'recovery'){
    T.textContent = '🔑 복구 코드';
    Sub.textContent = recSub;
    B.innerHTML = `<div class="rec">${esc(recShown)}</div>
      <p class="warnTxt">지금 <b>한 번만</b> 보여 드려요. 비밀번호를 잊었을 때 계정을 되찾는 <b>유일한 열쇠</b>예요.
      잃어버리면 계정을 되찾을 수 없어 <b>새로 만들어야</b> 해요. 남에게 보여 주지 마세요.</p>
      <button class="btn" data-do="copyRec" type="button" style="width:100%;min-height:44px">📋 복사하기</button>
      <label class="chk"><input type="checkbox" id="recOk"> 안전한 곳에 적어 두었어요</label>`;
    F.innerHTML = `<button class="btn primary" id="recGo" data-do="recDone" type="button" disabled>다음</button>`;
  } else if (sheetFor === 'forgot'){
    T.textContent = '비밀번호 되찾기';
    Sub.textContent = '가입할 때 받은 복구 코드로 새 비밀번호를 정해요.';
    B.innerHTML = `<form id="forgotForm" class="sform" autocomplete="off">
      <input id="fId" class="field" placeholder="아이디" autocapitalize="characters" maxlength="16" value="${esc(cleanIdIn($('#idIn').value))}">
      <input id="fCode" class="field mono" placeholder="복구 코드 XXXX-XXXX-XXXX-XXXX" autocapitalize="characters" maxlength="24" spellcheck="false">
      <input id="fPw" class="field" type="password" placeholder="새 비밀번호 (8자 이상)" autocomplete="new-password" maxlength="72">
      <input id="fPw2" class="field" type="password" placeholder="새 비밀번호 한 번 더" autocomplete="new-password" maxlength="72">
      <p class="formMsg">복구 코드를 잃어버렸다면 계정을 새로 만들어야 해요.</p>
      <button class="btn primary" type="submit">새 비밀번호로 들어가기</button></form>`;
    F.innerHTML = '';
  } else if (sheetFor === 'account'){
    T.textContent = '👤 계정';
    const isM = auth && auth.id === 'MASTER';
    Sub.textContent = auth ? `${isM ? '👑 마스터 · ' : ''}아이디 ${auth.id} · 아이와 도감은 계정에 저장돼요` : '';
    B.innerHTML = `<div class="stack acc">${isM ? `<button class="btn" data-do="stats" type="button">👑 관리 · 가입한 계정 수</button>` : ''}
      <button class="btn" data-open="how" type="button">ⓘ 레이즈 안내</button>
      <button class="btn" data-do="recNew" type="button">🔑 복구 코드 새로 받기</button>
      <button class="btn" data-do="logoutAll" type="button">📱 모든 기기에서 로그아웃</button>
      <button class="btn" data-do="logout" type="button">🚪 로그아웃</button>
      ${isM ? '' : `<button class="btn danger" data-do="del" type="button">🗑 계정 삭제</button>`}
      <p class="formMsg"></p></div>`;
    F.innerHTML = `<button class="btn" data-do="close" type="button">닫기</button>`;
  } else if (sheetFor === 'recNew'){
    T.textContent = '복구 코드 새로 받기';
    Sub.textContent = '새 코드를 받으면 예전 코드는 쓸 수 없어요.';
    B.innerHTML = `<form id="recNewForm" class="sform"><input id="rPw" class="field" type="password" placeholder="지금 비밀번호" autocomplete="current-password" maxlength="72">
      <p class="formMsg"></p><button class="btn primary" type="submit">새 코드 받기</button></form>`;
    F.innerHTML = '';
  } else if (sheetFor === 'del'){
    T.textContent = '계정 삭제';
    Sub.textContent = '계정과 키우던 아이 · 도감이 모두 사라져요.';
    B.innerHTML = `<form id="delForm" class="sform"><input id="dPw" class="field" type="password" placeholder="지금 비밀번호" autocomplete="current-password" maxlength="72">
      <label class="chk"><input type="checkbox" id="delOk"> 되돌릴 수 없다는 것을 알아요</label>
      <p class="formMsg"></p><button class="btn danger" id="delGo" type="submit" disabled>계정 지우기</button></form>`;
    F.innerHTML = '';
  } else if (sheetFor === 'release'){
    const done = pet && pet.stage >= FINAL;
    T.textContent = '새 알 받기';
    Sub.textContent = done ? '도감에 남기고 새 알을 받아요.' : '키우던 아이와 헤어지고 새 알을 받아요.';
    B.innerHTML = done ? '' : `<p class="warnTxt">아직 최종 진화 전이라 도감에 남지 않아요. 되돌릴 수 없어요.</p>`;
    F.innerHTML = `<button class="btn" data-do="close" type="button">그만두기</button><button class="btn primary" data-do="newEgg" type="button">새 알 받기</button>`;
  } else if (sheetFor === 'next'){
    T.textContent = '최종 진화 완료!';
    Sub.textContent = `${pet.name}(을)를 도감에 남기고 새 알을 받을까요?`;
    B.innerHTML = `<div class="big">${svg(drawForm(pet.type, FINAL, pet.sp, 'happy'))}<b>${esc(FORMS[pet.type][FINAL])}</b><p>${speciesOf(pet.type, pet.sp).name} · ${traitOf(pet)} · ${dateOf(pet.born)}부터 키웠어요</p></div>`;
    F.innerHTML = `<button class="btn" data-do="close" type="button">조금 더 함께</button><button class="btn primary" data-do="newEgg" type="button">도감에 넣기</button>`;
  }
}

/* ─── 흐름 ─── */
function checkEvolve(){
  if (pet && pet.seen < pet.stage && sheet.hidden){ hop('evolve'); openSheet('evolve'); }
}
function show(){
  $('#auth').hidden = !!auth;
  if (!auth || pet) naming = false;
  $('#start').hidden = !auth || !!pet || naming;
  $('#naming').hidden = !auth || !!pet || !naming;
  $('#home').hidden = !auth || !pet;
  if (!auth){ paintAuth(); return; }
  document.querySelectorAll('.meId').forEach(e => { e.textContent = (auth.id === 'MASTER' ? '👑 ' : '') + auth.id; });
  lastArt = '';
  if (FR) FR.start();
  if (WK) WK.paint();
  if (pet){ paintHome(); checkEvolve(); }
  else if (naming) paintNaming();
  else paintStart();
}
function step(){
  if (!pet) return;
  const ev = advance(pet, serverNow());
  for (const e of ev){
    if (e.t === 'sick') say('아파요… 치료해 주세요', 3000);
    if (e.t === 'wake') say('잘 잤다!');
  }
  paintHome();
  if (ev.some(e => e.t === 'evolve')){ save(); push(); checkEvolve(); }
}

async function refresh(){
  if (!auth) return;
  const r = await api('me');
  if (r.status === 401) return expired();
  if (r.status !== 200) return;
  if ((r.data.rev | 0) > rev){ adopt(r.data); show(); }
  else if (dirty) push();
}

const cardOf = p => p ? { name: p.name, type: p.type, sp: p.sp, stage: p.stage, hue: p.hue } : null;
FR = initFriends({
  $, esc, api,
  auth: () => auth, pet: () => pet, petCard: () => cardOf(pet),
  sheetFor: () => sheetFor,
  openSheet: what => { bookPage = 0; openSheet(what); },
  closeSheet, closeSheetNow,
  redrawSheet: refit => { if (sheetFor) drawSheet(refit); },
  expired,
  duoChanged: () => { if (pet && !$('#home').hidden) paintHome(); },
  fightEnded: () => { if (pet){ lastArt = ''; paintHome(); } },
  socChanged: () => { if (WK) WK.socChanged(); if (pet && !$('#home').hidden) paintHome(); },
});
WK = initWalk({
  $, esc, api,
  auth: () => auth, pet: () => pet,
  soc: () => FR.soc(), merge: d => FR.merge(d),
  sheetFor: () => sheetFor,
  openSheet: what => openSheet(what),
  closeSheet, closeSheetNow,
  redrawSheet: refit => { if (sheetFor) drawSheet(refit); },
  expired,
  busy: () => FR.fighting(),
  lookChanged: () => { if (pet && !$('#home').hidden){ lastArt = ''; paintHome(); } },
});

(async () => {
  // 서버 시계에 맞춘 뒤에 흘린다 (못 닿으면 2.5초 뒤 폰 시계로)
  await Promise.race([syncClock(), new Promise(r => setTimeout(r, 2500))]);
  if (auth){
    const c = readJSON(cacheKey());
    if (c){ pet = cleanPet(c.pet); bookList = fixBook(c.book); rev = c.rev | 0; dirty = !!c.dirty; if (pet) advance(pet, serverNow()); }
  }
  show();
  refresh();
  setInterval(step, 1000);
  setInterval(() => save(false), 10000);
  setInterval(() => push(), 30000);
  addEventListener('pagehide', () => { save(false); push(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden){ save(false); push(true); } else { step(); refresh(); } });
})();
