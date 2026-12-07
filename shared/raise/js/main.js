/*
 * 레이즈 — 화면. 규칙은 rules.js, 그림은 art.js.
 * 키우는 아이는 이 기기(localStorage `raise`)에만 산다. 계정은 쓰지 않는다 (사용자 요청).
 * 시간은 서버 시계(serverNow) — 폰 시계를 돌려 빨리 키울 수 없게.
 */
import { TYPES, FORMS, FINAL, NEED, STATS, typeOf, newPet, advance, act, etaOf, rateOf, avgOf, traitOf, cleanPet } from './rules.js?v=1';
import { draw, drawForm, drawEgg, svg } from './art.js?v=1';
import { serverNow, syncClock } from '../../js/clock.js';

const $ = s => document.querySelector(s);
const KEY = 'raise', BOOK = 'raise.book';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let pet = null, pick = null, happyTill = 0, lastArt = '', bookPage = 0, sheetFor = null;

/* ─── 저장 ─── */
function load(){
  try { return cleanPet(JSON.parse(localStorage.getItem(KEY))); } catch { return null; }
}
function save(){ try { pet ? localStorage.setItem(KEY, JSON.stringify(pet)) : localStorage.removeItem(KEY); } catch {} }
function book(){
  try { const b = JSON.parse(localStorage.getItem(BOOK)); return Array.isArray(b) ? b.filter(x => x && FORMS[x.type]) : []; } catch { return []; }
}
function addBook(p){
  const b = book();
  b.unshift({ type: p.type, name: p.name, hue: p.hue, trait: traitOf(p), born: p.born, done: serverNow() });
  try { localStorage.setItem(BOOK, JSON.stringify(b.slice(0, 120))); } catch {}
}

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

/* ─── 첫 화면 ─── */
function drawRandomEgg(){
  return `<ellipse cx="100" cy="176" rx="40" ry="7" fill="rgba(0,0,0,.14)"/>
    <defs><linearGradient id="re" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFC4B0"/><stop offset=".5" stop-color="#FFF0A8"/><stop offset="1" stop-color="#B8E3FF"/></linearGradient></defs>
    <path d="M100 60 C140 60 150 130 146 145 C140 170 120 178 100 178 C80 178 60 170 54 145 C50 130 60 60 100 60Z" fill="url(#re)" stroke="#C9A88E" stroke-width="2.5"/>
    <text x="100" y="140" text-anchor="middle" font-size="46" font-weight="700" fill="#8A6A55" font-family="sans-serif">?</text>`;
}
function paintStart(){
  const list = [...TYPES, { key: 'random', label: '랜덤' }];
  $('#eggs').innerHTML = list.map(t =>
    `<button class="egg" type="button" role="radio" data-type="${t.key}" aria-pressed="${pick === t.key}" aria-checked="${pick === t.key}">
      ${svg(t.key === 'random' ? drawRandomEgg() : drawEgg(t.key))}<b>${t.label}</b></button>`).join('')
    + `<button class="egg" type="button" data-open="book" aria-label="도감">${svg(`<text x="100" y="125" text-anchor="middle" font-size="64">📖</text>`)}<b>도감</b></button>`;
  const b = $('#takeBtn');
  b.disabled = !pick;
  b.textContent = pick ? `${pick === 'random' ? '랜덤' : typeOf(pick).label} 알 받기` : '알을 골라 주세요';
}
$('#eggs').addEventListener('click', e => {
  const b = e.target.closest('.egg[data-type]');
  if (!b) return;
  pick = b.dataset.type;
  paintStart();
});
$('#startForm').addEventListener('submit', e => {
  e.preventDefault();
  if (!pick) return;
  pet = newPet(pick, $('#nameIn').value, serverNow());
  $('#nameIn').value = '';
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
    : `${f[p.stage]} · ${p.stage}/7번째 모습 · ${traitOf(p)}${p.stage === FINAL ? ' · 최종 진화' : ''}`;
  $('#steps').innerHTML = Array.from({ length: 7 }, (_, i) =>
    `<i class="${i < p.stage ? 'on' : ''} ${i + 1 === p.stage ? 'now' : ''}"></i>`).join('');

  const st = $('#stage');
  st.classList.toggle('sleep', p.asleep);
  st.classList.toggle('sick', p.sick);
  $('#zzz').hidden = !p.asleep;
  const mood = moodOf(p);
  const crack = p.stage === 0 ? Math.min(1, p.grow / NEED[0]) : 0;
  const key = `${p.type}|${p.stage}|${p.hue}|${mood}|${p.stage === 0 ? Math.floor(crack * 3) : ''}`;
  if (key !== lastArt){ lastArt = key; $('#petBox').innerHTML = svg(draw(p, mood), 'pet'); }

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
$('#stage').addEventListener('pointerdown', e => {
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
function openSheet(what){ sheetFor = what; sheet.hidden = false; drawSheet(); $('#sheetX').focus(); }
function closeSheet(){
  if (sheetFor === 'evolve' && pet){ pet.seen = pet.stage; save(); }
  sheetFor = null; sheet.hidden = true;
  if (pet) checkEvolve();
}
$('#sheetX').onclick = closeSheet;
sheet.addEventListener('click', e => {
  if (e.target === sheet) return closeSheet();
  const b = e.target.closest('[data-do]');
  if (!b) return;
  const d = b.dataset.do;
  if (d === 'close') closeSheet();
  else if (d === 'prev'){ bookPage--; drawSheet(); }
  else if (d === 'next'){ bookPage++; drawSheet(); }
  else if (d === 'newEgg'){
    if (pet && pet.stage >= FINAL) addBook(pet);
    pet = null; save(); pick = null; sheetFor = null; sheet.hidden = true; show();
  }
  else if (d === 'release'){ openSheet('release'); }
  else if (d === 'rename'){
    const v = $('#renameIn').value.trim().slice(0, 10);
    if (v && pet){ pet.name = v; save(); paintHome(); }
    closeSheet();
  }
});
addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
document.addEventListener('click', e => {
  const o = e.target.closest('[data-open]');
  if (o){ bookPage = 0; openSheet(o.dataset.open); }
});

const HOW = `<ol class="how">
  <li><b>알을 골라</b> 받아요 — 식물 · 강아지 · 고양이 · 동물 · 곤충 · 괴물, 랜덤도 있어요.</li>
  <li>알을 <b>톡톡</b> 두드리면 더 빨리 따뜻해져 깨어나요.</li>
  <li>깨어나면 <b>여섯 번 진화</b>해 <b>일곱 번째 모습</b>이 최종 진화예요. 모두 이틀쯤 걸려요.</li>
  <li><b>실제 시간</b>이 흘러요. 앱을 닫아도 배가 고파지고 졸려요. 하루 몇 번 들러 주세요.</li>
  <li>배부름 · 기분 · 청결 · 기운이 <b>넉넉하면 빨리</b>, 모자라면 느리게 자라요.</li>
  <li>밤에는 <b>재워 두세요</b> — 자는 동안은 배가 천천히 고파져요.</li>
  <li>하나라도 바닥나면 <b>아파요</b>. 아픈 동안은 자라지 않으니 💊 치료해 주세요.</li>
  <li>그림을 톡 하면 쓰다듬어요. 가장 많이 해 준 돌봄으로 <b>성격</b>이 정해져요.</li>
  <li>다 자라면 <b>도감</b>에 남기고 새 알을 받아요. 아이는 이 기기에만 살아요.</li>
</ol>`;

function drawSheet(){
  const T = $('#sheetTitle'), Sub = $('#sheetSub'), B = $('#sheetBody'), F = $('#sheetBtns');
  B.className = 'body';
  if (sheetFor === 'how'){
    T.textContent = '레이즈 안내';
    Sub.textContent = '알에서 깨어나 일곱 번째 모습까지 키우는 게임이에요.';
    B.innerHTML = HOW;
    F.innerHTML = `<button class="btn" data-do="close" type="button">닫기</button>`;
  } else if (sheetFor === 'evolve'){
    const p = pet, f = FORMS[p.type];
    T.textContent = p.stage === 1 ? '알에서 깨어났어요!' : p.stage === FINAL ? '최종 진화 완료!' : '진화했어요!';
    Sub.textContent = p.stage === 1 ? `${p.name}(이)가 세상에 나왔어요.` : `${f[p.stage - 1]} → ${f[p.stage]}`;
    B.innerHTML = `<div class="big">${svg(drawForm(p.type, p.stage, p.hue, 'happy'))}<b>${esc(f[p.stage])}</b><p>${p.stage}/7번째 모습${p.stage < FINAL ? ` · 다음 모습까지 잘 돌본 시간 ${dur(NEED[p.stage])}` : ' · 끝까지 키워 줘서 고마워요'}</p></div>`;
    F.innerHTML = `<button class="btn primary" data-do="close" type="button">좋아요</button>`;
  } else if (sheetFor === 'book'){
    const b = book(), PER = innerHeight < 600 && innerWidth < innerHeight ? 3 : 6;
    const pages = Math.max(1, Math.ceil(b.length / PER));
    bookPage = Math.max(0, Math.min(pages - 1, bookPage));
    const have = new Set(b.map(x => x.type));
    T.textContent = '📖 도감';
    Sub.textContent = b.length ? `최종 진화까지 키운 아이 ${b.length}마리` : '최종 진화까지 키운 아이가 여기에 남아요.';
    const items = b.slice(bookPage * PER, bookPage * PER + PER);
    let cells = items.map(x => `<div class="bk">${svg(drawForm(x.type, FINAL, x.hue, 'happy'))}<b>${esc(x.name)}</b><small>${FORMS[x.type][FINAL]} · ${esc(x.trait)}</small><small>${dateOf(x.done)}</small></div>`);
    while (cells.length < PER) cells.push(`<div class="bk none">${b.length ? '' : '아직 비어 있어요'}</div>`);
    B.innerHTML = `<div class="kinds">${TYPES.map(t => `<span class="${have.has(t.key) ? 'on' : ''}">${t.icon} ${t.label}</span>`).join('')}</div>
      <div id="book">${cells.join('')}</div>
      ${pages > 1 ? `<div class="pager"><button class="btn" data-do="prev" ${bookPage ? '' : 'disabled'} type="button">‹</button>${bookPage + 1} / ${pages}<button class="btn" data-do="next" ${bookPage < pages - 1 ? '' : 'disabled'} type="button">›</button></div>` : ''}`;
    F.innerHTML = `<button class="btn" data-do="close" type="button">닫기</button>`;
  } else if (sheetFor === 'opt'){
    T.textContent = '⚙ 설정';
    Sub.textContent = pet ? `${pet.name} · ${dateOf(pet.born)}에 받은 알` : '';
    B.innerHTML = pet ? `<div class="stack"><label for="renameIn" style="font-size:12px;color:var(--muted);font-weight:600">이름 바꾸기</label>
      <input id="renameIn" class="field" maxlength="10" value="${esc(pet.name)}"></div>` : '';
    F.innerHTML = `<button class="btn" data-do="release" type="button">새 알 받기…</button><button class="btn primary" data-do="rename" type="button">저장</button>`;
  } else if (sheetFor === 'release'){
    const done = pet && pet.stage >= FINAL;
    T.textContent = '새 알 받기';
    Sub.textContent = done ? '도감에 남기고 새 알을 받아요.' : '키우던 아이와 헤어지고 새 알을 받아요.';
    B.innerHTML = done ? '' : `<p class="warnTxt">아직 최종 진화 전이라 도감에 남지 않아요. 되돌릴 수 없어요.</p>`;
    F.innerHTML = `<button class="btn" data-do="close" type="button">그만두기</button><button class="btn primary" data-do="newEgg" type="button">새 알 받기</button>`;
  } else if (sheetFor === 'next'){
    T.textContent = '최종 진화 완료!';
    Sub.textContent = `${pet.name}(을)를 도감에 남기고 새 알을 받을까요?`;
    B.innerHTML = `<div class="big">${svg(drawForm(pet.type, FINAL, pet.hue, 'happy'))}<b>${esc(FORMS[pet.type][FINAL])}</b><p>${traitOf(pet)} · ${dateOf(pet.born)}부터 키웠어요</p></div>`;
    F.innerHTML = `<button class="btn" data-do="close" type="button">조금 더 함께</button><button class="btn primary" data-do="newEgg" type="button">도감에 넣기</button>`;
  }
}

/* ─── 흐름 ─── */
function checkEvolve(){
  if (pet && pet.seen < pet.stage && sheet.hidden){ hop('evolve'); openSheet('evolve'); }
}
function show(){
  $('#start').hidden = !!pet;
  $('#home').hidden = !pet;
  lastArt = '';
  if (pet){ paintHome(); checkEvolve(); }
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
  if (ev.some(e => e.t === 'evolve')){ save(); checkEvolve(); }
}

(async () => {
  // 서버 시계에 맞춘 뒤에 흘린다 (못 닿으면 2.5초 뒤 폰 시계로)
  await Promise.race([syncClock(), new Promise(r => setTimeout(r, 2500))]);
  pet = load();
  if (pet) advance(pet, serverNow());
  save();
  show();
  setInterval(step, 1000);
  setInterval(save, 10000);
  addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); else step(); });
})();
