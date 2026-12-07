import * as THREE from 'three';
import { createWorld, resolve, START } from '#world';
import { createActor, createPet, TRICKS, HAND_SPOT } from '#actor';
import { KINDS, COATS, PAINTS, PARTS, SPRAY_MAX, sprayRadius,
         resolvePet, paintFromCoat, fixPaint, fixSprays } from '#pets';
import { createPaintEditor } from '#paint';
import { makeCode, readCodes } from '#petcode';
import { CAPACITY, PUBLIC, makeChannel, readChannel, showChannel,
         channelFromHash, writeChannelToHash, inviteLink } from '#channel';
import { lookNow, createStars, createSun, applyLook } from '#daylight';
import { createControls } from '#controls';
import { createLocalNet } from '#net';
import { readAccount, refresh } from '../../../js/account.js?v=s6';
import { trackPresence } from '../../../js/presence.js?v=p2';
/* 접속 알림 (마스터의 '접속자') — 정원에 들어선 뒤가 게임 중 */
let walking = false;
const pres = trackPresence(() => ({ state: walking ? 'game' : 'wait', place: '무지개 정원' }));
import { cleanChar, colorsOf, longOf, packChar, unpackChar } from '../../../js/character.js?v=c10';
import { createLiveNet } from '#live';
import { SKY, colorFor, hairFor, wind, toon } from '#look';

const SPEED = 3.1;           // 전속력으로 걸을 때 초당 거리
const JUMP_V = 4.3;          // 뛰어오르는 빠르기 (m/s) — 0.75m 쯤 뜬다
const GRAVITY = 12.5;        // 내려오는 힘 (m/s²)
const TURN = 11;             // 몸이 방향을 따라 도는 빠르기
// 거니는 빠르기는 품종마다 다르다 (pets.js 의 walkSpeed). 사람보다 늘 느리다.
const GREET_RANGE = 4.2;     // 주인이 이만큼 가까워지면 알아본다
                             // (좁게 잡으면 스쳐 지나가느라 좀처럼 못 알아본다)
const FOLLOW_GO = 2.4;       // 만난 뒤 — 이만큼 떨어지면 따라나선다
const FOLLOW_STOP = 1.5;     // 이만큼 가까우면 멈춰 선다
const FOLLOW_LOSE = 24;      // 이만큼 벌어지면 놓친 것으로 보고 다시 거닌다
const FOLLOW_TROT = 1.75;    // 따라올 때는 종종걸음. 그래도 사람보다 느리다.
const FOLLOW_MAX = 2.9;      // 사람(3.1)을 앞지르지 않도록 여기서 막는다
const GREET_CHANCE = 0.85;   // 알아봤을 때 반가워할 확률
const GREET_AGAIN = 9;       // 한 번 반긴 뒤 다시 반기기까지 (초)
const MEET_CHANCE = 0.8;     // 다음 갈 곳을 바로 내 근처로 잡을 확률
const MEET_NEAR = 12;        // 그 "내 근처" 의 넓이
const MEET_FAR = 26;         // 멀리 갈 때도 이 안에서만 — 넓은 들판 끝까지
                             // 보내면 느린 걸음으로 30초씩 걸려 안 보인다
const BUBBLE_MS = 6500;
const LABEL_FAR = 42;
const STORE = 'rainbowGarden.names';

const $ = id => document.getElementById(id);
const TOUCH = matchMedia('(hover:none) and (pointer:coarse)').matches;

const canvas  = $('scene');
const layer   = $('labels');
const startEl = $('start');
const startForm = $('startForm');
const nameIn  = $('nameInput');
const dogIn   = $('dogInput');
const chatForm = $('chat');
const chatIn  = $('chatInput');
const countEl = $('count');
const whoEl   = $('who');
const whenEl  = $('when');
const whereEl = $('where');
const themeMeta = document.querySelector('meta[name="theme-color"]');

/* ── 폰: 소프트 키보드가 가리는 높이를 재어 UI 를 올린다 ──
   100dvh 만으로는 키보드를 알 수 없다. visualViewport 가 알려준다.
   아이폰 사파리는 입력칸을 보이게 하려고 **화면 전체를 위로 밀어 올린다** (visualViewport.offsetTop) — 게임까지 함께 올라가
   보였다 (사용자 지적). 민 만큼 몸(body)을 도로 내려 뒤의 게임은 제자리에 두고, 대화창 · 점프 단추만 키보드 위(--kb)로 올린다.
   그래서 키보드가 열린 동안 --kb 는 '키보드 높이 전부'(줄지 않는 높이 − 보이는 높이) 다. */
if (window.visualViewport){
  const vv = window.visualViewport;
  /* 아이폰은 키보드가 열리면 innerHeight 도 같이 줄어든다 — 그것과 견주면 키보드가 0 으로 읽힌다 (한 번 그렇게 만들었다).
     키보드에 줄지 않는 높이(문서 높이 · 입력 전의 가장 큰 높이 `full`)와 견준다. 화면을 돌리면 입력 중이 아닐 때 다시 잰다 */
  let full = Math.max(innerHeight, document.documentElement.clientHeight);
  const sync = () => {
    const typing = !!document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (!typing) full = Math.max(innerHeight, document.documentElement.clientHeight);
    const H = Math.max(full, document.documentElement.clientHeight);
    const kb = Math.max(0, H - vv.height);
    const open = typing && kb > 80;
    // 입력이 끝나면 곧바로 0 — 키보드가 내려가는 동안 보이는 높이가 아직 작아서, 그 값을 쓰면 대화창이 한참 떠 있다가 뚝 떨어졌다 (사용자 지적)
    document.documentElement.style.setProperty('--kb', (open ? kb : 0) + 'px');
    document.body.classList.toggle('kb', open);
    document.body.style.transform = open && vv.offsetTop > 0 ? `translateY(${Math.round(vv.offsetTop)}px)` : '';
    if (scrollY) scrollTo(0, 0);              // 문서 자체가 밀렸으면 되돌린다
  };
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);
  addEventListener('scroll', sync);
  const later = () => { sync(); setTimeout(sync, 60); setTimeout(sync, 320); };   // 키보드가 오르내리는 동안 몇 번 더 잰다
  addEventListener('focusin', later);
  addEventListener('focusout', later);
  sync();
  /* 사파리는 초점을 받은 입력칸이 키보드에 가릴 자리면 화면 전체를 밀어 올린다 — 그 순간 대화창이 위로 튀었다 (사용자 지적).
     초점을 받는 그 한순간만 입력칸을 화면 밖으로 빼 두면 사파리가 밀 까닭이 없다. 바로 제자리로 돌리고, 자리는 위 sync 가 정한다 */
  document.querySelectorAll('#chatInput').forEach(el => el.addEventListener('focus', () => {
    el.style.transform = 'translateY(-10000px)';
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transform = ''; }));
  }));
}
// 캔버스를 길게 눌렀을 때 뜨는 메뉴가 조작을 끊지 않게
$('scene').addEventListener('contextmenu', e => e.preventDefault());

/* ── 이름과 반려동물 고르기 ── */

/* 지금까지 지낸 아이들. 들어갈 때마다 한 마리씩 앞에 쌓아 둔다.
   서버가 없으므로 이 기기에만 남는다 — 다른 폰에서는 코드로 불러온다. */
const PETS = 'rainbowGarden.pets';
const MAX_KEPT = 12;

const sprayKey = c => (c.sprays || [])
  .map(s => [s.x.toFixed(3), s.y.toFixed(3), s.z.toFixed(3), s.ci, s.sz].join()).join(';');

const cardKey = c =>
  [c.kind, c.breed, c.mix ?? '', c.coat, (c.paint || []).join(''),
   sprayKey(c), c.name].join('|');

function savedPets(){
  try {
    const list = JSON.parse(localStorage.getItem(PETS) || '[]');
    if (!Array.isArray(list)) return [];
    return list.filter(c => c && KINDS[c.kind] && Number.isInteger(c.breed) &&
                            typeof c.name === 'string' && c.name)
               .map(c => ({ ...c, paint: fixPaint(c.paint),
                            sprays: fixSprays(c.sprays) }))
               .slice(0, MAX_KEPT);
  } catch (_){ return []; }
}

/** 지낸 아이를 기억해 둔다. 같은 아이면 앞으로 끌어올린다. */
function rememberPet(card){
  if (!card || !card.name) return;
  try {
    const list = savedPets().filter(c => cardKey(c) !== cardKey(card));
    list.unshift({ kind: card.kind, breed: card.breed, mix: card.mix ?? null,
                   coat: card.coat, paint: card.paint || null,
                   sprays: card.sprays || null, name: card.name });
    localStorage.setItem(PETS, JSON.stringify(list.slice(0, MAX_KEPT)));
  } catch (_){}
}

const choice = { look: 'short', kind: 'dog', breed: 3, mix: null,
                 coat: 'white', paint: null, sprays: null };

/* Metaversal Studio 계정 — 로그인돼 있으면 거기서 꾸민 캐릭터로 들어간다.
   이름 · 머리 모양 · 색을 다시 묻지 않는다. 반려동물만 여기서 고른다.
   로그인하지 않았어도(초대 링크로 바로 온 사람) 예전처럼 들어올 수 있다. */
const ACCOUNT = readAccount();
// 캐릭터 이름은 늘 로그인 아이디 (사용자 요청) — 예전에 따로 지은 이름이 남아 있어도 아이디로 쓴다
const MY_CHAR = (c => c ? { ...c, nick: ACCOUNT.user.id } : null)(ACCOUNT && cleanChar(ACCOUNT.user.char));   // 예전 판(v3 아님)은 없는 것으로 — Studio 에서 새로 만든다
// 로그인했는데 캐릭터가 아직 없으면 — 정원에 들어가기 직전에 만들게 돼 있다 — 만들러 보낸다
if (ACCOUNT && !MY_CHAR) location.replace('../../#make');

/* 아이를 정하는 세 가지 길 — 새로 만들기 · 불러오기 · 코드 입력.
   어느 길로 왔든 마지막에는 카드 하나(`kind·breed·mix·coat·name`)가 되고,
   그 뒤는 똑같다. */
let petMode = 'new';
let pickedPet = 0;
let myPets = savedPets();

try {
  const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
  if (saved){
    nameIn.value = saved.name || '';
    dogIn.value = saved.dog || '';
    if (saved.look === 'short' || saved.look === 'long') choice.look = saved.look;
    if (KINDS[saved.kind]) choice.kind = saved.kind;
    if (Number.isInteger(saved.breed)) choice.breed = saved.breed;
    choice.mix = Number.isInteger(saved.mix) ? saved.mix : null;
    if (COATS.some(c => c.key === saved.coat)) choice.coat = saved.coat;
    choice.paint = fixPaint(saved.paint);     // 옛 여섯 자리면 펴 준다
    choice.sprays = fixSprays(saved.sprays);
    if (['new','load','code'].includes(saved.petMode)) petMode = saved.petMode;
  }
} catch (_){}
if (petMode === 'load' && !myPets.length) petMode = 'new';

/* ── 채널 ──
   열린 정원 / 내 채널 만들기 / 코드로 들어가기. 링크에 코드가 들어 있으면
   그대로 그 채널로 들어간다. */
let channel = channelFromHash() || PUBLIC;
let chMode = channel === PUBLIC ? 'open' : 'join';

const chCodeEl = $('chCode');
const chNameEl = $('chName');
const chHintEl = $('chHint');

const CH_HINT = {
  open: '누구나 들어오는 정원이에요. 한 채널에 서른 명까지.',
  mine: '나만의 채널이에요. 코드를 보내면 친구가 들어옵니다.',
  join: '받은 코드를 적으면 그 채널로 들어갑니다.'
};

function paintChannel(){
  for (const b of $('chPick').querySelectorAll('button[data-ch]')){
    b.classList.toggle('on', b.dataset.ch === chMode);
  }
  chCodeEl.hidden = chMode !== 'join';
  chHintEl.textContent = CH_HINT[chMode];
  chNameEl.textContent =
    chMode === 'open' ? '열린 정원'
    : chMode === 'mine' ? showChannel(channel)
    : '코드 입력';
}

for (const btn of $('chPick').querySelectorAll('button[data-ch]')){
  btn.addEventListener('click', () => {
    chMode = btn.dataset.ch;
    if (chMode === 'open') channel = PUBLIC;
    else if (chMode === 'mine') channel = makeChannel();
    paintChannel();
    if (chMode === 'join') chCodeEl.focus();
  });
}
if (chMode === 'join') chCodeEl.value = showChannel(channel);
paintChannel();

const breedsEl = $('breeds');
const mixesEl = $('mixes');
const mixNameEl = $('mixName');
const coatsEl = $('coats');
const coatNameEl = $('coatName');

function paintBreeds(){
  const list = KINDS[choice.kind].breeds;
  if (choice.breed >= list.length) choice.breed = 0;
  breedsEl.replaceChildren();
  list.forEach((b, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = b.name;
    btn.className = i === choice.breed ? 'on' : '';
    btn.setAttribute('aria-pressed', i === choice.breed ? 'true' : 'false');
    btn.addEventListener('click', () => {
      choice.breed = i;
      if (choice.mix === i) choice.mix = null;   // 같은 품종끼리는 못 섞는다
      paintBreeds();
    });
    breedsEl.appendChild(btn);
  });
  paintMixes();
}

/* 섞을 품종. 안 고르면 순종이다. 고른 품종 자신은 목록에서 뺀다 —
   같은 것끼리 섞어 봐야 그대로라 고를 이유가 없다. */
function paintMixes(){
  const list = KINDS[choice.kind].breeds;
  if (choice.mix !== null && (choice.mix >= list.length || choice.mix === choice.breed)){
    choice.mix = null;
  }
  mixesEl.replaceChildren();

  const none = document.createElement('button');
  none.type = 'button';
  none.textContent = '안 섞어요';
  none.className = choice.mix === null ? 'on' : '';
  none.setAttribute('aria-pressed', choice.mix === null ? 'true' : 'false');
  none.addEventListener('click', () => { choice.mix = null; paintMixes(); });
  mixesEl.appendChild(none);

  list.forEach((b, i) => {
    if (i === choice.breed) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = b.name;
    btn.className = i === choice.mix ? 'on' : '';
    btn.setAttribute('aria-pressed', i === choice.mix ? 'true' : 'false');
    btn.addEventListener('click', () => { choice.mix = i; paintMixes(); });
    mixesEl.appendChild(btn);
  });

  mixNameEl.textContent = choice.mix === null
    ? '안 섞어요'
    : list[choice.breed].name + ' × ' + list[choice.mix].name;
}

function paintCoats(){
  coatsEl.replaceChildren();
  COATS.forEach(c => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = c.key === choice.coat ? 'on' : '';
    btn.setAttribute('aria-label', c.label);
    btn.setAttribute('aria-pressed', c.key === choice.coat ? 'true' : 'false');

    if (c.random){
      btn.innerHTML = '<span class="fill" style="background:' +
        'conic-gradient(#FFF6EC 0 25%, #5E5866 0 50%, #C0906A 0 75%, #FFD9A0 0)"></span>' +
        '<span class="dice">?</span>';
    } else {
      const hex = '#' + c.base.toString(16).padStart(6, '0');
      let html = '<span class="fill" style="background:' + hex + '"></span>';
      if (c.accent){
        // 화이트블랙은 반반으로 보여 준다
        html += '<span class="half" style="background:#' +
          c.accent.toString(16).padStart(6, '0') + '"></span>';
      }
      btn.innerHTML = html;
    }
    btn.addEventListener('click', () => {
      choice.coat = c.key;
      // 털빛을 고르면 직접 칠한 것도 뿌린 것도 지운다
      choice.paint = null;
      choice.sprays = null;
      paintCoats();
    });
    coatsEl.appendChild(btn);
  });

  /* 직접 칠하기 — 모델을 돌려 가며 부위마다 색을 찍는다 */
  const brush = document.createElement('button');
  brush.type = 'button';
  const mine = !!(choice.paint || choice.sprays);
  brush.className = mine ? 'on' : '';
  brush.setAttribute('aria-label', '직접 칠하기');
  brush.setAttribute('aria-pressed', mine ? 'true' : 'false');
  brush.innerHTML =
    '<span class="fill" style="background:conic-gradient(' +
    '#FFF6EC 0 16%, #F6CBA6 0 33%, #DCA771 0 50%, ' +
    '#A9D4EC 0 66%, #C9BCE8 0 83%, #F7BCC4 0)"></span>' +
    '<span class="dice">✎</span>';
  brush.addEventListener('click', openPaint);
  coatsEl.appendChild(brush);

  const cur = COATS.find(c => c.key === choice.coat);
  coatNameEl.textContent = mine ? '직접 칠함' : (cur ? cur.label : '');
}

/* ── 직접 칠하기 창 ──
   작은 장면을 따로 돌리므로 **열 때 만들고 정원에 들어갈 때 닫는다.**
   WebGL 화면 둘을 계속 열어 두면 폰이 버겁다. */
let editor = null;

/* 받침에 따라 토씨를 고른다 — "몸을" · "다리를", "숯으로" · "복숭아로". */
function jong(word){
  const c = String(word).charCodeAt(String(word).length - 1) - 0xAC00;
  return (c >= 0 && c < 11172) ? c % 28 : 0;
}
const eulReul = w => w + (jong(w) ? '을' : '를');
const euro = w => w + (jong(w) === 0 || jong(w) === 8 ? '로' : '으로');

function paintSwatches(){
  const box = $('paintColors');
  box.replaceChildren();
  PAINTS.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.style.background = '#' + c.hex.toString(16).padStart(6, '0');
    b.title = c.label;
    b.setAttribute('aria-label', c.label);
    b.className = i === editor.getColor() ? 'on' : '';
    b.setAttribute('aria-pressed', i === editor.getColor() ? 'true' : 'false');
    b.addEventListener('click', () => { editor.setColor(i); paintSwatches(); showSize(); });
    box.appendChild(b);
  });
}

/* 뿌리기일 때만 쓰는 줄(크기 · 되돌리기)을 켜고 끈다 */
function paintMode(){
  const m = editor ? editor.getMode() : 'spray';
  for (const b of $('paintMode').querySelectorAll('button[data-paint]')){
    b.classList.toggle('on', b.dataset.paint === m);
  }
  $('sprayRow').hidden = m !== 'spray';
  $('sprayTools').hidden = m !== 'spray';
  if (editor) $('sizeInput').value = editor.getSize();
  showSize();
}

/* 고른 크기를 동그라미로 보여 준다. 반지름을 그대로 재서 그리므로
   미는 만큼 커지는 것이 눈에 보인다 (1.1cm ~ 7.5cm). */
function showSize(){
  const r = sprayRadius(+$('sizeInput').value);
  const px = 10 + (r - 0.011) / (0.075 - 0.011) * 32;
  const dot = $('sizeDot');
  dot.style.width = px.toFixed(1) + 'px';
  dot.style.height = px.toFixed(1) + 'px';
  // 고른 빛깔로 보여 준다 — 크기와 색을 한자리에서 본다
  if (editor) dot.style.background =
    '#' + PAINTS[editor.getColor()].hex.toString(16).padStart(6, '0');
}

function openPaint(){
  $('paintPanel').hidden = false;
  if (!editor){
    editor = createPaintEditor({
      canvas: $('paintView'),
      onPaint(part, color){
        $('paintSaid').textContent =
          eulReul(PARTS[part].label) + ' ' + euro(PAINTS[color].label) + ' 칠했어요.';
      },
      onSpray(color, many, why){
        $('paintSaid').textContent =
          why === 'eye' ? '눈과 코에는 칠하지 않아요.'
          : why === 'full' ? '자국은 ' + SPRAY_MAX + '개까지예요. 지우고 다시 뿌려 주세요.'
          : euro(PAINTS[color].label) + ' 뿌렸어요 (' + many + '/' + SPRAY_MAX + ').';
      }
    });
  }
  // 품종이 바뀌었을 수 있으니 열 때마다 다시 짓는다
  editor.setSpec(resolvePet({ kind: choice.kind, breed: choice.breed,
                              mix: choice.mix, coat: choice.coat }),
                 choice.paint || paintFromCoat(choice.coat),
                 choice.sprays,
                 !!choice.paint);
  paintSwatches();
  paintMode();
  $('paintSaid').textContent = '색을 고르고 아이를 콕 찍어 보세요.';
}

for (const b of document.querySelectorAll('#paintMode button[data-paint]')){
  b.addEventListener('click', () => {
    if (editor) editor.setMode(b.dataset.paint);
    paintMode();
    $('paintSaid').textContent = b.dataset.paint === 'spray'
      ? '아무 데나 콕 찍으면 둥글게 뿌려져요.'
      : '누른 자리의 **부위**가 통째로 칠해져요.'.replace(/\*\*/g, '');
  });
}
$('sizeInput').addEventListener('input', () => {
  if (editor) editor.setSize(+$('sizeInput').value);
  showSize();
});
$('paintUndo').addEventListener('click', () => {
  if (!editor) return;
  $('paintSaid').textContent = editor.undo()
    ? '방금 뿌린 것을 지웠어요.' : '지울 자국이 없어요.';
});

$('paintDone').addEventListener('click', () => {
  if (editor){
    /* 부위를 안 칠했으면 고른 털빛을 그대로 둔다. 창을 열었다는 것만으로
       "직접 칠함" 이 되면, 뿌리기만 하고 나왔는데 화이트블랙의 등무늬가
       사라진다. */
    choice.paint = editor.usedPart() ? editor.getPaint() : null;
    choice.sprays = fixSprays(editor.getSprays());
  }
  $('paintPanel').hidden = true;
  paintCoats();
});
$('paintCancel').addEventListener('click', () => { $('paintPanel').hidden = true; });

for (const btn of $('gender').querySelectorAll('button[data-look]')){
  btn.addEventListener('click', () => {
    choice.look = btn.dataset.look;
    for (const o of $('gender').querySelectorAll('button[data-look]')){
      o.classList.toggle('on', o.dataset.look === choice.look);
    }
  });
  btn.classList.toggle('on', btn.dataset.look === choice.look);
}

for (const btn of $('kind').querySelectorAll('button[data-kind]')){
  btn.addEventListener('click', () => {
    choice.kind = btn.dataset.kind;
    choice.breed = 0;
    choice.mix = null;
    choice.paint = null;      // 종이 바뀌면 칠한 것도 뿌린 것도 지운다
    choice.sprays = null;
    for (const b of $('kind').querySelectorAll('button[data-kind]')){
      b.classList.toggle('on', b.dataset.kind === choice.kind);
    }
    paintBreeds();
  });
  btn.classList.toggle('on', btn.dataset.kind === choice.kind);
}

/* ── 아이를 정하는 세 가지 길 ── */
const savedEl = $('saved');
// 코드를 잘못 넣으면 안내문 자리에 까닭을 적는다. 길을 바꾸면 되돌린다.
const CODE_NOTE = $('codeNote').innerHTML;
const savedNameEl = $('savedName');
const savedHintEl = $('savedHint');

function paintSaved(){
  savedEl.replaceChildren();
  if (!myPets.length){
    savedNameEl.textContent = '없음';
    savedHintEl.textContent = '아직 기억해 둔 아이가 없어요. 새로 만들어 주세요.';
    return;
  }
  if (pickedPet >= myPets.length) pickedPet = 0;
  myPets.forEach((c, i) => {
    const spec = resolvePet(c);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = c.name;
    btn.title = spec.breedName + ' · ' + spec.coatName;
    btn.className = i === pickedPet ? 'on' : '';
    btn.setAttribute('aria-pressed', i === pickedPet ? 'true' : 'false');
    btn.addEventListener('click', () => { pickedPet = i; paintSaved(); });
    savedEl.appendChild(btn);
  });
  const cur = resolvePet(myPets[pickedPet]);
  savedNameEl.textContent = myPets[pickedPet].name + ' · ' + cur.breedName;
  savedHintEl.textContent = '들어갈 때마다 한 마리씩 기억해 둡니다.';
}

function paintPetMode(){
  for (const b of $('petMode').querySelectorAll('button[data-pm]')){
    b.classList.toggle('on', b.dataset.pm === petMode);
  }
  $('petNew').hidden = petMode !== 'new';
  $('petLoad').hidden = petMode !== 'load';
  $('petCode').hidden = petMode !== 'code';
  if (petMode === 'code') $('codeNote').innerHTML = CODE_NOTE;
  /* 숨긴 칸에 `required` 가 남아 있으면 폼이 아예 제출되지 않는다 —
     브라우저가 보이지 않는 칸으로 커서를 옮기려다 막힌다. */
  dogIn.required = false;   // 아이 이름 칸은 창 안에 있다 — 들어갈 때 직접 따진다 (startForm)
}

for (const btn of $('petMode').querySelectorAll('button[data-pm]')){
  btn.addEventListener('click', () => {
    petMode = btn.dataset.pm;
    paintPetMode();
    if (petMode === 'code') $('friendCodes').focus();
  });
}

paintBreeds();
paintCoats();
paintSaved();
paintPetMode();

if (MY_CHAR){
  nameIn.value = MY_CHAR.nick;
  choice.look = longOf(MY_CHAR) ? 'long' : 'short';
  nameIn.required = false;                 // 숨긴 칸에 required 를 남기면 폼이 막힌다
  const gender = $('gender');
  for (const el of [nameIn.previousElementSibling, nameIn, gender.previousElementSibling, gender]) el.hidden = true;
  const note = document.createElement('p');
  note.className = 'lead';
  note.textContent = `Metaversal Studio 캐릭터 「${MY_CHAR.nick}」 로 들어가요.`;
  nameIn.parentNode.insertBefore(note, nameIn.previousElementSibling);
}

/* ── 시작 화면의 창 ──
   시작 화면은 한 화면에 들어가야 한다 (스크롤 없음). 고를 거리가 많은 반려동물과
   채널은 요약 한 줄만 두고, 누르면 아래에서 창이 올라온다. */
const KIND_ICON = { dog: '🐶', cat: '🐱' };
function paintPetSum(){
  let ico = KIND_ICON[choice.kind] || '🐾', txt;
  if (petMode === 'code'){
    const c = readCodes($('friendCodes').value)[0];
    ico = c ? (KIND_ICON[c.kind] || '🐾') : '🔑';
    txt = c ? `${c.name} · ${resolvePet(c).breedName} · 코드로` : '코드로 부르기 · 코드를 넣어 주세요';
  } else if (petMode === 'load' && myPets[pickedPet]){
    const c = myPets[pickedPet];
    ico = KIND_ICON[c.kind] || '🐾';
    txt = `${c.name} · ${resolvePet(c).breedName}`;
  } else {
    const breed = KINDS[choice.kind].breeds[choice.breed];
    const mix = choice.mix != null && KINDS[choice.kind].breeds[choice.mix];
    txt = `${dogIn.value.trim() || '이름을 지어 주세요'} · ${breed ? breed.name : ''}${mix ? ' × ' + mix.name : ''} · ${coatNameEl.textContent}`;
  }
  $('petIco').textContent = ico;
  $('petSum').textContent = txt;
  $('chSum').textContent = chMode === 'open' ? '열린 정원' : chMode === 'mine' ? `내 채널 · ${showChannel(channel)}` : `코드로 · ${chCodeEl.value.trim() || '코드를 적어 주세요'}`;
}
let popFrom = null;
function openPop(id, focus){
  popFrom = document.activeElement;
  $(id).hidden = false;
  if (focus) focus.focus(); else $(id).querySelector('[data-close]').focus();
}
function closePop(pop){
  if (pop.hidden) return;
  pop.hidden = true;
  paintPetSum();
  if (popFrom && popFrom.focus) popFrom.focus();
}
for (const pop of document.querySelectorAll('.pop')){
  pop.addEventListener('click', e => {
    if (e.target === pop || e.target.closest('[data-close]')) closePop(pop);
  });
}
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || $('paintPanel') && !$('paintPanel').hidden) return;
  for (const pop of document.querySelectorAll('.pop:not([hidden])')) closePop(pop);
});
$('petBtn').addEventListener('click', () => openPop('petPop'));
$('chBtn').addEventListener('click', () => openPop('chPop'));
/* 품종 · 섞기 · 털빛 — 한 번에 하나만 보여 줘야 창 안에 들어간다 */
for (const t of $('petTab').querySelectorAll('button[data-tab]')){
  t.addEventListener('click', () => {
    for (const b of $('petTab').querySelectorAll('button[data-tab]')) b.classList.toggle('on', b === t);
    for (const p of $('petNew').querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== t.dataset.tab;
  });
}
paintPetSum();

startForm.addEventListener('submit', e => {
  e.preventDefault();
  const name = nameIn.value.trim().slice(0, 12);
  if (!name){ nameIn.focus(); return; }

  /* 어느 길로 왔든 카드 하나로 모은다. 그 뒤는 세 길이 똑같다. */
  let card = null;
  if (petMode === 'code'){
    card = readCodes($('friendCodes').value)[0] || null;
    if (!card){
      $('codeNote').textContent = '코드를 읽지 못했어요. 다시 확인해 주세요.';
      openPop('petPop', $('friendCodes'));
      return;
    }
  } else if (petMode === 'load'){
    card = myPets[pickedPet] || null;
    if (!card){
      savedHintEl.textContent = '기억해 둔 아이가 없어요. 새로 만들어 주세요.';
      openPop('petPop');
      return;
    }
  } else {
    const dog = dogIn.value.trim().slice(0, 12);
    if (!dog){ openPop('petPop', dogIn); return; }
    /* 털빛이 '랜덤' 이면 여기서 **한 번만** 뽑아 카드에 박는다. 카드에
       '랜덤' 을 그대로 두면 코드를 받은 사람 화면에서 다른 털빛이 된다. */
    card = { kind: choice.kind, breed: choice.breed, mix: choice.mix,
             coat: resolvePet(choice).coatKey, paint: choice.paint,
             sprays: choice.sprays, name: dog };
  }

  try {
    localStorage.setItem(STORE, JSON.stringify({
      name, dog: card.name, look: choice.look, petMode,
      kind: choice.kind, breed: choice.breed, mix: choice.mix,
      coat: choice.coat, paint: choice.paint, sprays: choice.sprays
    }));
  } catch (_){}
  rememberPet(card);

  if (chMode === 'join'){
    const got = readChannel(chCodeEl.value);
    if (!got){
      chHintEl.textContent = '채널 코드를 읽지 못했어요. 다시 확인해 주세요.';
      openPop('chPop', chCodeEl);
      return;
    }
    channel = got;
  } else if (chMode === 'open'){
    channel = PUBLIC;
  }
  writeChannelToHash(channel);

  startEl.hidden = true;
  if (editor){ editor.dispose(); editor = null; }   // 작은 장면을 닫는다
  begin(name, card.name, resolvePet(card), [card], choice.look);
});
if (!TOUCH) nameIn.focus();   // 폰에서는 키보드가 시작 화면을 가린다

/* ── 게임 ── */
function begin(myName, petName, petSpec, friends, myLook){
  walking = true; pres.update();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1.75 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 38, 104);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);   // 안개가 지우는 거리보다 조금 멀리까지만

  // 밝기와 색은 시간대(daylight.js)가 정한다. 여기서는 자리만 만든다.
  const hemi = new THREE.HemisphereLight(0xFFFFFF, 0xD6F5C4, 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xFFFBF0, 1.0);
  scene.add(sun);
  scene.add(sun.target);

  const stars = createStars(170);
  const sunDisc = createSun(150);   // 하늘에 보이는 해
  scene.add(sunDisc);
  scene.add(stars);

  const world = createWorld();
  scene.add(world.group);

  // 시간대 — 손에 드는 것도 여기에 따른다. handlers 보다 먼저 있어야 한다.
  let look = lookNow();
  let skyWait = 0;
  whenEl.textContent = look.label;

  /* ── 이름표와 말풍선 ── */
  function makeLabel(name, kind){
    const el = document.createElement('div');
    el.className = 'label' + (kind ? ' ' + kind : '');
    const bub = document.createElement('div');
    bub.className = 'bubble';
    bub.hidden = true;
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = name;
    el.append(bub, tag);
    layer.appendChild(el);

    let timer = null;
    return {
      el,
      say(text, ms){
        bub.textContent = text;
        bub.hidden = false;
        bub.classList.remove('fade');
        clearTimeout(timer);
        timer = setTimeout(() => {
          bub.classList.add('fade');
          timer = setTimeout(() => { bub.hidden = true; }, 420);
        }, ms || BUBBLE_MS);
      },
      remove(){ clearTimeout(timer); el.remove(); }
    };
  }

  /* ── 나와 내 강아지 ── */
  // 등불 빛은 내 캐릭터에만 단다 (actor.js 의 lamp 설명 참고)
  const me = createActor(MY_CHAR ? { lamp: true, style: MY_CHAR }
                          : { lamp: true, color: colorFor(myName), hair: hairFor(myName), long: myLook === 'long' });
  // 들판 섬의 +Z 쪽에서 한가운데를 보고 시작한다 (다리 · 작은 섬은 걷어냈다).
  me.group.position.set(START.x, 0, START.z);
  me.group.rotation.y = Math.PI;
  scene.add(me.group);
  me.setHand(look.dark > 0.5);
  let myLabel = makeLabel(myName);

  // 이름표는 아래에서 다시 쓴다 — 코드를 넣었으면 그 아이의 이름이라야 한다

  /* ── 반려동물 ──
     따라다니지 않는다. 저마다 정원을 거닐되, 다음 갈 곳을 열에 일곱쯤은
     내 근처로 잡아 자주 마주치게 한다. */
  const pets = [];

  /* 아이들이 가운데 삼을 자리. 내가 들판 안에 있으면 나를, 다리 위에
     있으면 들판 한가운데를 삼는다. 안 그러면 내가 다리에 서 있는 동안
     모두 입구에만 몰린다 — 건너가 보면 들판에서 놀고 있어야 한다. */
  const middle = { x: 0, z: 0 };
  function around(){
    const p = me.group.position;
    return Math.hypot(p.x, p.z) < world.radius - 6 ? p : middle;
  }

  function wander(e){
    const a = Math.random() * Math.PI * 2;
    // 멀리 가든 가까이 오든 늘 그 가운데를 삼는다. 그래야 다시 만난다.
    // 때로는 바로 코앞을 목적지로 삼는다 — 그래야 주인을 알아볼 일이 생긴다
    const roll = Math.random();
    const d = roll < 0.3 ? 1 + Math.random() * 2.5
            : roll < MEET_CHANCE ? 3.5 + Math.random() * (MEET_NEAR - 3.5)
            : MEET_NEAR + Math.random() * (MEET_FAR - MEET_NEAR);
    const c = around();
    const at = inGarden(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d);
    e.tx = at.x; e.tz = at.z;
  }

  /* 반려동물은 들판에서 논다. 다리 위로 보내지 않는다. */
  function inGarden(x, z){
    const keep = world.radius - 5;
    const d = Math.hypot(x, z);
    if (d > keep){ x = (x / d) * keep; z = (z / d) * keep; }
    return resolve(world, x, z);
  }

  /* 걷게 하면서 그 빠르기를 적어 둔다. 내 아이의 걸음은 남의 화면에서
     다리를 움직이는 값이 되므로, 흘려버리면 미끄러져 보인다. */
  function step(e, dt, speed){
    e.lastSpeed = speed;
    e.actor.update(dt, speed);
  }

  function addPet(spec, name, owner, remote){
    const actor = createPet(spec);
    // 들어서자마자 곁에 있으면 찾아다닐 일이 없다. 들판 어딘가 멀찍이 둔다 —
    // 다리를 건너가 만나거나, 이름을 부르면 된다.
    const a = Math.random() * Math.PI * 2;
    const d = 10 + Math.random() * (world.radius - 14);
    const c = around();
    const at = inGarden(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d);
    actor.group.position.set(at.x, 0, at.z);
    scene.add(actor.group);

    // 반기는 것은 가족 모두에게, 따라다니는 것은 제 주인에게만.
    const family = [me.group];
    if (owner && owner !== me.group) family.push(owner);

    const e = { actor, name, spec, label: makeLabel(name, 'pet'), tx: at.x, tz: at.z,
                // 몸집만큼 자리를 차지한다 — 서로 통과하지 않게
                r: 0.2 * spec.scale * spec.body[0] + 0.1,
                speed: spec.speed,
                trot: Math.min(spec.speed * FOLLOW_TROT, FOLLOW_MAX),
                rest: Math.random() * 1.5,
                family,
                owner: owner || null,   // 따라다니는 상대는 이 사람뿐이다
                remote: !!remote,       // 주인의 기기에서 사는 아이 — 여기서는 놓기만 한다
                lastSpeed: 0,
                greetWait: 2,
                follows: null,          // 만나 반긴 뒤 제 주인을 따라나선다
                called: false,          // 이름을 부르면 곧장 달려온다
                order: null };          // 시킨 재주 — 와서 하고 간다
    wander(e);
    pets.push(e);
    return e;
  }

  /** 정원에서 아이 하나를 치운다. */
  function dropPet(e){
    if (!e) return;
    const i = pets.indexOf(e);
    if (i >= 0) pets.splice(i, 1);
    scene.remove(e.actor.group);
    e.actor.dispose();
    e.label.remove();
  }

  /* 남이 보내 준 아이의 자리. 받아서 놓기만 한다 — 그 아이는 저쪽
     기기에서 살아 있다. 여기서 따로 거닐게 하면 화면마다 다른 데 있게
     된다. */
  function putPet(e, d){
    e.rx = d.x; e.rz = d.z; e.rry = d.ry;
    e.rsp = d.speed; e.rgreet = d.greet; e.rtrick = d.trick;
    if (!e.rStarted){
      e.rStarted = true;
      e.actor.group.position.set(d.x, 0, d.z);
      e.actor.group.rotation.y = d.ry;
    }
  }

  /* **서로의 아이가 보인다.** 나와 다른 아이를 데려온 사람의 아이는 그
     사람 것으로 따로 그린다. 같은 아이(같은 코드)면 한 마리를 함께 보는
     것이므로 따로 만들지 않는다 — `pickDriver` 가 맡을 사람을 정한다.

     같은 아이를 데려온 사람이 둘이면 **id 가 작은 쪽의 것만** 그린다.
     안 그러면 같은 아이가 둘로 보인다. 아이를 맡는 규칙과 같은 잣대다. */
  function syncPeerPets(){
    for (const p of peers.values()){
      let want = !!(p.card && p.petKey !== myKey);
      if (want){
        for (const q of peers.values()){
          if (q !== p && q.petKey === p.petKey && q.id < p.id){ want = false; break; }
        }
      }
      // 데려온 아이가 바뀌었으면 옛 아이를 치우고 새로 짓는다
      if (want && p.pet && p.pet.key !== p.petKey){ dropPet(p.pet); p.pet = null; }
      if (want === !!p.pet) continue;
      if (!want){ dropPet(p.pet); p.pet = null; continue; }
      p.pet = addPet(resolvePet(p.card), p.card.name, p.actor.group, true);
      p.pet.key = p.petKey;
      p.pet.rStarted = false;
    }
  }

  /* 내 아이는 **한 마리**다.
     코드를 넣었으면 그 아이가 내 아이가 된다 — 고른 이름과 품종은 쓰지
     않는다. 둘 다 두면 정원에 아이가 둘이 되어 버린다. */
  const given = (friends && friends[0]) || null;
  let mySpec = given ? resolvePet(given) : petSpec;
  let myName2 = given ? given.name : petName;
  let myCard = given
    ? { kind: given.kind, breed: given.breed, mix: given.mix ?? null,
        coat: given.coat, paint: given.paint ?? null,
        sprays: given.sprays ?? null, name: given.name }
    : { kind: petSpec.kind, breed: choice.breed, mix: choice.mix,
        coat: petSpec.coatKey, paint: choice.paint,
        sprays: choice.sprays, name: petName };

  let myPet = addPet(mySpec, myName2, me.group);     // 이 아이의 주인은 나다

  /* 어떤 아이인지 한 줄로. 같은 채널에 같은 아이를 가진 사람이 있으면
     한쪽만 움직여야 두 화면에서 같은 자리에 있다. */
  /* 섞은 품종까지 봐야 한다. 안 보면 말티즈와 "말티즈 × 푸들" 이 같은
     아이로 묶여, 서로 다른 아이를 한 마리로 함께 보게 된다. */
  const keyOf = c => c
    ? [c.kind, c.breed, c.mix ?? '', c.coat, (c.paint || []).join(''),
       (c.sprays || []).map(s => [s.x, s.y, s.z, s.ci, s.sz].join()).join(';'),
       c.name].join('|') : '';
  let myKey = keyOf(myCard);

  /* 같은 아이를 맡은 사람. id 가 가장 작은 사람이 움직이고 나머지는
     받아서 놓기만 한다. 양쪽이 같은 규칙으로 따지므로 의논할 필요가 없다.
     id 는 net 보다 먼저 있어야 해서 여기서 미리 뽑는다 — net 을 들여다보면
     손님이 들어올 때 아직 만들어지지 않아 터진다. */
  const myId = 'rb' + Math.random().toString(36).slice(2, 10);
  let driver = null;

  /* 공도 맡은 사람이 혼자 움직인다. 그래서 공 목록은 `pickDriver` 보다
     먼저 있어야 한다 — 손님이 들어올 때 벌써 불리기 때문이다. */
  const BALL_R = 0.06;       // 공 반지름 — 지름 12cm (사용자 요청, 예전엔 24cm 라 작은 아이 머리만 했다)
  const mouthV = new THREE.Vector3();      // 아이 입 자리를 받아 둘 그릇
  const BALL_MODES = ['none', 'fly', 'rest', 'held'];
  const balls = [];

  function pickDriver(){
    let small = null;
    for (const [id, p] of peers){
      if (p.petKey !== myKey) continue;
      if (small === null || id < small) small = id;
    }
    const next = (small !== null && small < myId) ? small : null;
    if (next === driver) return;
    driver = next;
    myPet.remote = !!driver;
    myPet.rStarted = false;
    if (!driver){                                      // 내가 다시 맡는다
      /* 받아서 놓기만 하던 공들은 날아가던 속도를 모른다. 바닥에
         내려놓고 멈춘다 — 공중에 멈춰 선 공이 남으면 안 된다. */
      for (const b of balls){
        if (b.mode === 'fly'){ b.mode = 'rest'; b.mesh.position.y = b.ry; }
        b.v.set(0, 0, 0);
      }
      myPet.rest = 0.4;
      wander(myPet);
    }
  }

  /* ── 다른 사람들 ── */
  const peers = new Map();

  /* 모습 바꾸기 — 바깥 그릇(`a.group`)은 그대로 두고 안의 몸만 갈아 끼운다.
     그릇은 자리 · 방향 · 서로 밀어내기(`bodies`) · 반려동물의 가족 목록이
     붙잡고 있어서, 통째로 바꾸면 그 줄이 모두 끊긴다. 새 몸은 그릇 안
     제자리(0,0,0)에 두고, 움직이는 법(update · toss …)도 새 몸의 것으로 바꾼다. */
  function restyle(a, fresh){
    a.dispose();
    for (const c of [...a.group.children]) a.group.remove(c);
    a.group.add(fresh.group);
    const { group, ...ways } = fresh;
    Object.assign(a, ways);
    a.setHand(look.dark > 0.5);
  }
  const peerLook = info => info.pack && unpackChar(info.pack) ? { style: unpackChar(info.pack) }
    : Array.isArray(info.colors)
    ? { color: info.colors[0], hair: info.colors[1], skin: info.colors[2], long: info.look === 'long' }
    : { color: colorFor(info.name), hair: hairFor(info.name), long: info.look === 'long' };
  /* 사진으로 만든 모델은 처음 볼 때 서버에서 받아 온다 (blocky.js 의 modelOf) — 받고 나면 그 모델을 입은 사람을 다시 입힌다 */
  let myStyle = MY_CHAR;
  addEventListener('blocky-model', e => {
    const id = e.detail;
    if (myStyle && myStyle.mid === id) restyle(me, createActor({ lamp: true, style: myStyle }));
    for (const p of peers.values()){
      const l = p.info && peerLook(p.info);
      if (l && l.style && l.style.mid === id) restyle(p.actor, createActor(l));
    }
  });

  const handlers = {
    onJoin(id, info){
      // Metaversal Studio 캐릭터면 그 사람이 고른 색, 아니면 예전처럼 이름에서 뽑는다
      const actor = createActor(peerLook(info));
      scene.add(actor.group);
      actor.setHand(look.dark > 0.5);
      /* 그 사람이 데려온 아이도 함께 보인다 (`peerPet`). 다만
         **나와 같은 아이**(같은 코드)라면 한 마리를 함께 보는 것이므로
         따로 만들지 않고, 둘 중 하나만 움직인다 — 누가 움직일지는 id 가
         작은 쪽으로 정한다. 양쪽이 같은 답을 내므로 의논이 필요 없다. */
      const card = info.pet
        ? { mix: null, ...info.pet, paint: fixPaint(info.pet.paint),
            sprays: fixSprays(info.pet.sprays), name: info.dog }
        : null;
      const entry = { id, actor, info, label: makeLabel(info.name),
                      s: { x:0, y:0, z:0, ry:0, speed:0 },
                      started: false,
                      tossSeen: 0,
                      card,
                      pet: null,
                      petKey: card ? keyOf(card) : '' };
      peers.set(id, entry);
      pickDriver();
      syncPeerPets();
      updateCount();
    },
    onState(id, s){
      const p = peers.get(id);
      if (!p) return;
      p.s = s;
      /* 던지는 동작은 한 번만 보여야 한다. 꾸러미마다 다시 걸면 팔이
         계속 되감겨 뚝뚝 끊긴다 — 그래서 횟수를 세어 보낸다. */
      if (s.tossSeq && s.tossSeq !== p.tossSeen){
        p.tossSeen = s.tossSeq;
        p.actor.toss();
      }
      if (s.reach) p.actor.reach(0.6);
      if (!p.started){
        p.actor.group.position.set(s.x, 0, s.z);
        p.started = true;
      }

      // 맡은 사람이 알려 주는 공들
      if (s.balls && id === driver) syncBalls(s.balls);
      // 그릇은 **없다는 것도 소식**이라 null 까지 그대로 따른다
      if (id === driver && s.bowl !== undefined) syncBowl(s.bowl);

      // 같은 아이를 맡은 사람이 보내 주는 자리
      if (s.pet && id === driver) putPet(myPet, s.pet);
      // 그 사람이 따로 데려온 제 아이의 자리
      if (s.pet && p.pet) putPet(p.pet, s.pet);
    },
    /* 맡지 않은 사람이 공을 던졌다. 공은 맡은 사람이 띄워야 모두에게
       같은 자리로 퍼진다. 던지는 모습은 `tossSeq` 가 따로 알려 준다. */
    onToss(id, req){
      if (!driver) spawnBall(req);
    },
    /* 맡지 않은 사람이 밥을 줬다. 그릇도 맡은 사람이 놓아야 모두에게
       같은 자리로 퍼진다. */
    onFeed(id, x, z){
      if (!driver) putBowl(x, z);
    },
    /* 그 사람의 아이가 바뀌었다 — 코드를 넣은 것이다. 옛 아이를 치우고
       새 아이를 들인다. 내 아이와 같아졌으면 한 마리를 함께 본다. */
    onPet(id, info){
      const p = peers.get(id);
      if (!p) return;
      p.card = info.pet
        ? { mix: null, ...info.pet, paint: fixPaint(info.pet.paint),
            sprays: fixSprays(info.pet.sprays), name: info.dog }
        : null;
      p.petKey = p.card ? keyOf(p.card) : '';
      pickDriver();
      syncPeerPets();
    },
    onSay(id, text){
      const p = peers.get(id);
      if (p) p.label.say(text);
    },
    /* 그 사람이 이름이나 캐릭터를 바꿨다 — 바로 새 모습으로 (다시 들어올 때까지 기다리지 않는다) */
    onLook(id, info){
      const p = peers.get(id);
      if (!p) return;
      p.info = info;
      restyle(p.actor, createActor(peerLook(info)));
      p.label.remove();
      p.label = makeLabel(info.name);
    },
    onLeave(id){
      const p = peers.get(id);
      if (!p) return;
      scene.remove(p.actor.group); p.actor.dispose(); p.label.remove();
      /* 사람이 나가면 그 아이도 함께 보낸다. 두고 가면 자리를 보내 줄
         사람이 없어 정원에 멈춰 선 채로 남는다. */
      dropPet(p.pet);
      peers.delete(id);
      pickDriver();          // 맡고 있던 사람이면 내가 다시 움직인다
      syncPeerPets();        // 같은 아이를 가진 사람이 남아 있으면 그쪽이 맡는다
      updateCount();
    }
  };

  // net 보다 먼저 불린다 (손님이 들어올 때). net 을 들여다보지 말 것.
  function updateCount(){ paintCount(); }

  function paintCount(){
    const n = peers.size + 1;
    countEl.textContent = n + ' / ' + CAPACITY;
    const where = n >= CAPACITY ? '자리가 찼어요' : '';
    countEl.title = where ? where + ' · ' + netSaid : netSaid;
    const hint = $('chHow');
    if (hint) hint.textContent = netSaid;
  }

  // 접속 상태. strollers 가 손님을 넣을 때 updateCount 가 이것을
  // 들여다보므로 반드시 먼저 만들어 둔다 (안 그러면 TDZ 오류가 난다).
  let netSaid = '잇는 중';

  // 거니는 손님들. 열린 정원에만 있고 내가 판 채널은 조용하다.
  // 손님은 서버 시각으로만 자리가 정해져 모두의 화면에서 같은 자리에 있다 (net.js).
  // 그래서 손님은 밀리지 않고, 내가 비켜선다.
  const strollers = createLocalNet({ world, handlers, channel });

  // 같은 채널에 들어온 실제 사람들. 못 붙어도 정원은 그대로 거닐 수 있다.
  const net = createLiveNet({
    handlers, channel,
    id: myId,
    me: { name: myName, look: myLook, dog: myCard.name,
          colors: MY_CHAR ? colorsOf(MY_CHAR) : null,
          style: null,                                   // 옛 판 캐릭터 자리 — 이제 비운다
          pack: MY_CHAR ? packChar(MY_CHAR) : null,
          // '랜덤' 을 그대로 보내면 받는 쪽에서 다른 털빛이 된다.
          // 이미 뽑힌 값을 보내야 같은 아이가 된다.
          pet: { kind: myCard.kind, breed: myCard.breed, coat: myCard.coat,
                 mix: myCard.mix, paint: myCard.paint,
                 sprays: myCard.sprays } },
    onStatus(s){ netSaid = s; paintCount(); }
  });
  updateCount();

  /* 내 캐릭터가 Studio 에서 바뀌었으면 (다른 기기 · 다른 탭에서 고쳤을 수 있다)
     내 화면도 바로 바꾸고 남들에게도 알린다. 30초마다, 그리고 화면으로 돌아올 때 본다. */
  if (MY_CHAR){
    let mySig = JSON.stringify(MY_CHAR);
    const checkMine = async () => {
      const a = await refresh();
      const c = (x => x ? { ...x, nick: a.user.id } : null)(a && cleanChar(a.user.char));
      if (!c || JSON.stringify(c) === mySig) return;
      mySig = JSON.stringify(c);
      myStyle = c;
      restyle(me, createActor({ lamp: true, style: c }));
      myLabel.remove();
      myLabel = makeLabel(c.nick);
      net.setMe({ name: c.nick, look: longOf(c) ? 'long' : 'short', colors: colorsOf(c), style: null, pack: packChar(c) });
    };
    setInterval(checkMine, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkMine(); });
  }

  /* ── 조작 ── */
  const controls = createControls(canvas, { stick: $('stick'), knob: $('knob') });
  let lastYaw = 0;              // 카메라가 보는 쪽 — 밥그릇을 이쪽 앞에 놓는다 (공은 캐릭터가 바라보는 쪽으로)

  /* ── 공 ──
     여러 개를 던질 수 있고, 던질 때마다 빛깔이 다르다. 공을 움직이는 일은
     **아이를 맡은 사람**이 혼자 한다 (pickDriver) — 아이와 같은 규칙이다.
     맡지 않은 사람이 던지면 맡은 사람에게 부탁하고(net.toss → onToss),
     그쪽에서 공이 생겨 모두에게 퍼진다. 그래서 누구나 던질 수 있고 모두가
     같은 공을 본다. 둘이 같이 움직이면 서로 밀친다. */
  // 밀키한 무지개빛. 던질 때마다 하나 뽑는다.
  const BALL_COLORS = [0xFF8FA3, 0xFFB987, 0xFFE59A, 0xA8E6A3,
                       0x8FD7F0, 0xAEB6FF, 0xE3AEF5];
  const MAX_BALLS = 6;         // 넘으면 오래된 것이 사라진다
  const ballGeo = new THREE.SphereGeometry(BALL_R, 14, 10);
  let tossSeq = 0;             // 던진 횟수. 남의 화면에서 동작을 한 번만 보이게.
  let tossWait = 0;            // 연달아 누르는 것을 막는다
  let lastCi = -1;             // 바로 앞과 같은 빛깔은 피한다

  /* 모양 (사용자 요청) — 대개 동그란 공, 가끔 뼈다귀 · 별. 모양은 빛깔 번호에 함께 접어 보낸다 (ci + 16 × 모양) —
     꾸러미를 늘리지 않아도 되고, 옛 판은 빛깔만 읽어 동그란 공으로 본다. 바닥에 닿는 높이(ry)가 모양마다 다르다. */
  const SHAPE_RY = [BALL_R, 0.022, 0.014];
  const boneParts = [
    [new THREE.CylinderGeometry(0.016, 0.016, 0.1, 10), 0, 0, Math.PI / 2],
    ...[[-0.05, -0.014], [-0.05, 0.014], [0.05, -0.014], [0.05, 0.014]].map(([x, y]) => [new THREE.SphereGeometry(0.022, 10, 8), x, y, 0])
  ];
  const starGeo = (() => {
    const sh = new THREE.Shape();
    for (let i = 0; i < 10; i++){
      const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.028 : 0.066;
      i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    g.translate(0, 0, -0.01);
    return g;
  })();
  const shapeOf = code => (code >> 4) % 3;
  function nextShape(){ const r = Math.random(); return r < 0.7 ? 0 : r < 0.85 ? 1 : 2; }
  function makeBall(ci){
    // 재질은 toon() 이 빛깔마다 하나씩 나눠 쓴다. 그래서 버리지 않는다.
    const mat = toon(BALL_COLORS[(ci & 15) % BALL_COLORS.length]), sh = shapeOf(ci);
    let mesh;
    if (sh === 1){ mesh = new THREE.Group(); for (const [g, x, y, rz] of boneParts){ const m = new THREE.Mesh(g, mat); m.position.set(x, 0, y); m.rotation.z = rz; mesh.add(m); } }   // 혹은 옆(z)으로 — 바닥에 납작하게 눕는다
    else if (sh === 2){ mesh = new THREE.Group(); const m = new THREE.Mesh(starGeo, mat); m.rotation.x = -Math.PI / 2; mesh.add(m); }
    else mesh = new THREE.Mesh(ballGeo, mat);
    scene.add(mesh);
    return { mesh, ci, sh, ry: SHAPE_RY[sh], mode: 'rest', v: new THREE.Vector3(), done: false };
  }

  function removeBall(b){
    scene.remove(b.mesh);
    for (const e of pets) if (e.ball === b){ e.ball = null; e.fetch = null; }
  }

  /* 아이가 다음에 물어 올 공 — 아직 가져다주지 않은 것 중 가장 가까운 것 */
  function pickBall(e){
    let best = null, bd = Infinity;
    const at = e.actor.group.position;
    for (const b of balls){
      if (b.done || b.mode === 'held') continue;
      const d = Math.hypot(b.mesh.position.x - at.x, b.mesh.position.z - at.z);
      if (d < bd){ bd = d; best = b; }
    }
    return best;
  }

  /* 공 하나를 띄운다. 맡은 사람만 부른다 — 내가 던졌든 부탁을 받았든. */
  function spawnBall(req){
    const b = makeBall(req.ci);
    b.mesh.position.set(req.x, req.y, req.z);
    b.v.set(req.vx, req.vy, req.vz);
    b.mode = 'fly';
    balls.push(b);
    while (balls.length > MAX_BALLS) removeBall(balls.shift());

    if (!myPet) return;
    // 물어오는 중이면 그것부터 마치고 차례로 온다
    if (!myPet.fetch || !myPet.ball){
      myPet.ball = b;
      myPet.fetch = 'go';
      myPet.order = null;
      myPet.called = false;
      myPet.follows = null;
      myPet.rest = 0;
      myPet.actor.stopTrick();
      myPet.label.say('!', 1400);
    }
  }

  /* 던질 때마다 빛깔을 하나 뽑는다. 바로 앞과 같은 것이 나오면 옆으로
     한 칸 민다 — 같은 색 둘이 연달아 나오면 여러 개인 티가 안 난다. */
  function nextCi(){
    let ci = Math.floor(Math.random() * BALL_COLORS.length);
    if (ci === lastCi) ci = (ci + 1) % BALL_COLORS.length;
    lastCi = ci;
    return ci;
  }

  /* 오래 누를수록 멀리 (사용자 요청) — 누른 시간 0~1.2초를 힘 0~1 로. 힘 0 이 가까이(약 2m), 1 이 멀리.
     세게 던질수록 위로 높이 포물선을 그린다 (사용자 요청 — 최대 두 배 멀리 → 다시 조금 낮게 · 두 배 세게): 힘 1 은 꼭대기 3.8m · 첫 바닥 37m */
  const CHARGE_MS = 1200;
  function throwBall(power = 0.4){
    if (tossWait > 0) return;
    const from = me.group.position;
    /* 다리나 작은 섬에서 던지면 아이가 가져다줄 수가 없다 — 아이는
       들판을 벗어나지 않는다. 건너와서 던지라고 알려 준다. */
    if (Math.hypot(from.x, from.z) > world.radius - 2){
      myLabel.say('들판에서 던져요', 1900);
      return;
    }
    tossWait = 0.4;
    // 캐릭터가 바라보는 쪽 앞으로 (사용자 요청 — 예전엔 카메라가 보는 쪽이었다). 걸을 때 rotation.y = atan2(x, z)
    const ry = me.group.rotation.y, dx = Math.sin(ry), dz = Math.cos(ry);
    const req = { x: from.x + dx * 0.35, y: 0.78 + from.y, z: from.z + dz * 0.35,
                  vx: dx * (3 + 26 * power), vy: 3.6 + 6.6 * power, vz: dz * (3 + 26 * power),
                  ci: nextCi() + 16 * nextShape() };
    me.toss();                   // 던지는 동작이 보인다
    tossSeq++;                   // 남의 화면에서도 보이게
    if (driver) net.toss(req);   // 맡은 사람이 띄운다
    else spawnBall(req);
  }

  /* 날아가고 튀는 일. 맡은 사람만 부른다. */
  function stepBall(b, dt){
    const p = b.mesh.position;
    if (b.mode === 'fly'){
      b.v.y -= 17 * dt;
      p.x += b.v.x * dt; p.y += b.v.y * dt; p.z += b.v.z * dt;
      // 들판 밖으로는 안 나간다 — 구름 위로 날아가 버리면 못 찾는다
      const at = inGarden(p.x, p.z);
      if (Math.hypot(at.x - p.x, at.z - p.z) > 0.01){
        p.x = at.x; p.z = at.z;
        b.v.x *= -0.4; b.v.z *= -0.4;
      }
      // 물체에 맞으면 튕긴다 (사용자 요청) — 막는 것들(나무 · 덤불 · 버섯 · 등불). 연못(아주 큰 동그라미)은 물이라 빼고, 높이 날면 넘어간다
      if (p.y < 1.6) for (const c of world.colliders){
        if (c.r > 2) continue;
        const ox = p.x - c.x, oz = p.z - c.z, d = Math.hypot(ox, oz), lim = c.r + BALL_R;
        if (d >= lim || d < 1e-4) continue;
        const nx = ox / d, nz = oz / d, vn = b.v.x * nx + b.v.z * nz;
        p.x = c.x + nx * lim; p.z = c.z + nz * lim;
        if (vn < 0){ b.v.x -= 1.6 * vn * nx; b.v.z -= 1.6 * vn * nz; }
      }
      if (b.sh) b.mesh.rotation.x += dt * 9;                 // 뼈다귀 · 별은 날며 돈다
      if (p.y <= b.ry){
        p.y = b.ry;
        if (Math.abs(b.v.y) < 1.4){ b.mode = 'rest'; b.v.set(0, 0, 0); b.mesh.rotation.x = 0; }
        else { b.v.y = -b.v.y * 0.5; b.v.x *= 0.75; b.v.z *= 0.75; }   // 바닥에 맞고 튀어 오른다
      }
    } else if (b.mode === 'held' && myPet){
      // 입에 물고 있다 — 주둥이 앞쪽에 붙인다
      // 입 자리에서 공 반지름만큼 앞으로 — 얼굴 속에 박히지 않게 (품종마다 입 자리가 다르다)
      const g = myPet.actor.group, m = myPet.actor.mouthAt(mouthV);
      p.set(m.x + Math.sin(g.rotation.y) * BALL_R * 0.85,
            Math.max(b.ry, m.y - BALL_R * 0.25),
            m.z + Math.cos(g.rotation.y) * BALL_R * 0.85);
      if (b.sh) b.mesh.rotation.set(0, g.rotation.y + Math.PI / 2, 0);   // 뼈다귀 · 별은 입에 가로로 문다
    }
  }

  /* 맡은 사람이 보내 준 공들. 받아서 놓기만 한다. */
  function syncBalls(list){
    while (balls.length > list.length) removeBall(balls.pop());
    for (let i = 0; i < list.length; i++){
      const d = list[i];
      if (!balls[i] || balls[i].ci !== d.ci){
        if (balls[i]) removeBall(balls[i]);
        /* 받은 공은 가져다준 것으로 둔다. 맡은 쪽이 바뀌어 내가 이어받을 때
           정원에 뒹구는 공을 다시 주워 오지 않게 하는 것이다. */
        balls[i] = makeBall(d.ci);
        balls[i].done = true;
      }
      balls[i].mesh.position.set(d.x, d.y, d.z);
      balls[i].mode = BALL_MODES[d.mode] || 'rest';
    }
  }

  /* ── 밥그릇 ──
     단추를 누르면 내 앞에 그릇을 놓는다. 아이가 와서 먹고, 다 먹으면
     그릇이 사라진다. 공과 같은 규칙이다 — **맡은 사람 한 명만** 움직이고,
     맡지 않은 사람이 놓으면 맡은 사람에게 부탁한다 (`net.feed` → `onFeed`).
     한 정원에 그릇은 하나다. 다시 주면 그 자리에 새로 놓인다. */
  const EAT_TIME = 7;          // 다 먹는 데 걸리는 (게임 안) 시간
  let bowl = null;
  let feedWait = 0;            // 연달아 누르는 것을 막는다

  function makeBowl(x, z){
    const g = new THREE.Group();
    const dish = new THREE.Mesh(
      new THREE.CylinderGeometry(0.23, 0.17, 0.1, 16), toon(0xFFB9C8));
    dish.position.y = 0.05;
    g.add(dish);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.225, 0.028, 8, 20), toon(0xFF9FB4));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.1;
    g.add(rim);
    const food = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), toon(0xC89A62));
    g.add(food);
    g.position.set(x, 0, z);
    scene.add(g);
    return { group: g, food, amount: 1 };
  }

  /* 남은 밥을 눈에 보이게. 줄어들수록 납작하게 가라앉는다. */
  function showFood(b){
    const a = Math.max(0, Math.min(1, b.amount));
    b.food.visible = a > 0.02;
    b.food.scale.set(0.6 + a * 0.4, 0.3 + a * 0.5, 0.6 + a * 0.4);
    b.food.position.y = 0.06 + a * 0.045;
  }

  function clearBowl(){
    if (!bowl) return;
    scene.remove(bowl.group);
    bowl = null;
  }

  /* 그릇을 놓는다. 맡은 사람만 부른다 — 내가 눌렀든 부탁을 받았든. */
  function putBowl(x, z){
    clearBowl();
    bowl = makeBowl(x, z);
    showFood(bowl);
    if (!myPet) return;
    myPet.feed = 'go';
    myPet.order = null;
    myPet.called = false;
    myPet.follows = null;
    myPet.fetch = null;        // 물어오던 것보다 밥이 먼저다
    myPet.ball = null;
    myPet.rest = 0;
    myPet.actor.stopTrick();
    myPet.label.say('밥!', 1500);
  }

  function feedPet(){
    if (feedWait > 0) return;
    const from = me.group.position;
    /* 다리나 작은 섬에 두면 아이가 먹으러 올 수가 없다 — 아이는 들판을
       벗어나지 않는다. */
    if (Math.hypot(from.x, from.z) > world.radius - 2){
      myLabel.say('들판에서 주세요', 1900);
      return;
    }
    feedWait = 0.5;
    /* 보는 쪽 앞에, 조금 **왼쪽으로 비껴** 놓는다. 똑바로 앞에 두면
       기본 카메라가 뒤에 있어서 큰 머리에 그릇도 아이도 통째로 가린다.
       (한 번 그렇게 만들어 아무것도 안 보였다.) */
    const dx = -Math.sin(lastYaw), dz = -Math.cos(lastYaw);
    const lx = -Math.cos(lastYaw), lz = Math.sin(lastYaw);    // 왼쪽
    const at = inGarden(from.x + dx * 1.25 + lx * 0.95,
                        from.z + dz * 1.25 + lz * 0.95);
    if (driver) net.feed(at.x, at.z);   // 맡은 사람이 놓는다
    else putBowl(at.x, at.z);
  }

  /* 맡은 사람이 보내 준 그릇. 받아서 놓기만 한다. */
  function syncBowl(d){
    if (!d){ clearBowl(); return; }
    if (!bowl) bowl = makeBowl(d.x, d.z);
    else bowl.group.position.set(d.x, 0, d.z);
    bowl.amount = d.amount;
    showFood(bowl);
  }

  /* 오른쪽 단추 넷 */
  $('actFeed').addEventListener('click', feedPet);
  $('jumpBtn').addEventListener('pointerdown', e => { e.preventDefault(); jump.want = true; });
  // 말하는 중에 점프를 눌러도 입력칸이 닫히지 않게 (터치가 초점을 가져가지 못하게 막는다)
  $('jumpBtn').addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  $('jumpBtn').addEventListener('mousedown', e => e.preventDefault());
  /* 공 던지기 단추 — 누르는 동안 힘이 찬다 (단추에 차오르는 색으로 보인다), 떼면 던진다 */
  {
    const btn = $('actBall');
    let t0 = 0, raf = 0;
    const fill = () => { const k = Math.min(1, (performance.now() - t0) / CHARGE_MS); btn.style.setProperty('--charge', (k * 100).toFixed(0) + '%'); raf = requestAnimationFrame(fill); };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; t0 = 0; btn.style.setProperty('--charge', '0%'); btn.classList.remove('charging'); };
    btn.addEventListener('pointerdown', e => { e.preventDefault(); t0 = performance.now(); btn.classList.add('charging'); btn.setPointerCapture(e.pointerId); fill(); });
    btn.addEventListener('pointerup', () => { if (!t0) return; const k = Math.min(1, (performance.now() - t0) / CHARGE_MS); stop(); throwBall(k); });
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('contextmenu', e => e.preventDefault());    // 오래 누르면 뜨는 메뉴 막기
  }
  $('actSit').addEventListener('click', () => orderKind('sit'));
  $('actPaw').addEventListener('click', () => orderKind('paw'));

  /* ── 반려동물 코드 ── */
  let myCode = makeCode(myCard);
  $('myCode').textContent = myCode;
  $('myPetName').textContent = myCard.name;
  whoEl.textContent = myName + ' · ' + myCard.name;
  whoEl.title = mySpec.breedName + ' · ' + mySpec.coatName;

  /* 아이를 갈아 끼운다. 한 정원에 아이는 하나뿐이라 더하는 것이 아니라
     바꾸는 것이다. */
  function swapPet(card){
    dropPet(myPet);
    rememberPet(card);     // 코드로 데려온 아이도 다음에 불러올 수 있게

    myCard = card;
    myKey = keyOf(card);
    mySpec = resolvePet(card);
    myPet = addPet(mySpec, card.name, me.group);
    myCode = makeCode(card);
    $('myCode').textContent = myCode;
    $('myPetName').textContent = card.name;
    whoEl.textContent = myName + ' · ' + card.name;
    whoEl.title = mySpec.breedName + ' · ' + mySpec.coatName;
    driver = null;
    pickDriver();
    /* 아이가 바뀌면 남의 아이도 다시 따져야 한다. 같은 아이가 되었으면
       따로 그리던 것을 치우고, 달라졌으면 그 사람 것을 새로 만든다. */
    syncPeerPets();
    // 남들도 알아야 그쪽 화면에서 같은 일이 일어난다
    net.setPet(card.name, { kind: card.kind, breed: card.breed, coat: card.coat,
                            mix: card.mix, paint: card.paint,
                            sprays: card.sprays });
  }

  const chLabel = showChannel(channel);
  whereEl.textContent = chLabel;
  $('chWho').textContent = chLabel;
  $('chShown').textContent = channel === PUBLIC ? '열린 정원 — 코드가 없어요' : chLabel;

  $('copyCh').addEventListener('click', async () => {
    const link = inviteLink(channel);
    try {
      await navigator.clipboard.writeText(link);
      tell('초대 링크를 복사했어요. 이 링크로 들어오면 같은 채널이에요.');
    } catch (_){
      window.prompt('이 링크를 복사해 보내세요', link);
    }
  });

  const panel = $('codePanel');
  const said = $('codeSaid');

  function tell(text, bad){
    said.textContent = text;
    said.classList.toggle('no', !!bad);
  }

  $('codeOpen').addEventListener('click', () => { tell(''); panel.hidden = false; });
  $('closeCode').addEventListener('click', () => { panel.hidden = true; });
  panel.addEventListener('click', e => { if (e.target === panel) panel.hidden = true; });

  $('copyCode').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(myCode);
      tell('코드를 복사했어요. 친구에게 보내세요.');
    } catch (_){
      // 복사가 막힌 곳에서는 직접 고를 수 있게 띄워 준다
      window.prompt('이 코드를 복사해 보내세요', myCode);
    }
  });

  $('addCodeBtn').addEventListener('click', () => {
    const found = readCodes($('addCode').value);
    if (!found.length){
      tell('코드를 읽지 못했어요. 다시 확인해 주세요.', true);
      return;
    }
    // 한 마리뿐이므로 더하는 것이 아니라 **바꾼다**
    const f = found[0];
    swapPet({ kind: f.kind, breed: f.breed, mix: f.mix ?? null,
              coat: f.coat, paint: f.paint ?? null,
              sprays: f.sprays ?? null, name: f.name });
    $('addCode').value = '';
    tell(f.name + ' 로 바뀌었어요. 정원에 아이는 한 마리예요.');
  });

  /* ── 대화 ── */
  /** 적은 말 안에 이름이 들어 있으면 그 아이가 달려온다. */
  function callByName(text){
    const came = [];
    for (const e of pets){
      if (!e.name || !text.includes(e.name)) continue;
      /* 남의 아이는 그 사람 기기에서 움직인다. 여기서 불러 봐야 아무 일도
         일어나지 않으므로, 이름이 같아도 건드리지 않는다. */
      if (e.remote) continue;
      e.called = true;
      e.follows = null;      // 부름이 먼저다
      e.rest = 0;
      e.label.say('!', 1800);
      came.push(e.name);
    }
    return came;
  }

  /* 재주 시키기.
     "코" 와 "손" 은 한 글자라 다른 말 안에 쉽게 끼어든다 (코드 · 손님).
     앞뒤가 글자가 아닐 때만 그 말로 본다. */
  const SAYS = [
    ['sit',  /앉아|앉자|앉어|앉으/],
    ['down', /엎드|엎디/],
    ['nose', /(^|[^가-힣A-Za-z])코([^가-힣A-Za-z]|$)/],
    ['paw',  /(^|[^가-힣A-Za-z])손([^가-힣A-Za-z]|$)/]
  ];

  function readTrick(text){
    for (const [kind, re] of SAYS) if (re.test(text)) return kind;
    return null;
  }

  /* 누구에게 시키는가 — 이름을 부르면 그 아이, 아니면 내 아이.
     남의 아이에게도 이름을 부르면 시킬 수 있다. */
  /* 종류를 바로 시킨다. 대화창에서도, 오른쪽 단추에서도 여기로 온다. */
  function orderKind(kind, named){
    const who = (named && named.length)
      ? named : pets.filter(e => e.owner === me.group && !e.remote);
    if (!who.length) return false;
    for (const e of who){
      e.order = kind;
      e.called = false;      // 부름이 아니라 시킴이다
      e.follows = null;
      e.fetch = null;        // 물어오던 것도 그만둔다
      e.ball = null;
      e.rest = 0;
      /* 말을 따라하지 않는다. 시킨 말은 내가 이미 대화창에 적었고,
         단추로 시켰을 때는 아무 말도 한 적이 없다. 재주는 몸으로 보인다. */
    }
    return true;
  }

  function order(text){
    const kind = readTrick(text);
    if (!kind) return false;
    // 남의 아이에게는 시킬 수 없다 — 그 사람 기기에서 움직이기 때문이다
    return orderKind(kind, pets.filter(e => e.name && !e.remote && text.includes(e.name)));
  }

  chatForm.addEventListener('submit', e => {
    e.preventDefault();
    const text = chatIn.value.trim().slice(0, 60);
    chatIn.value = '';
    chatIn.blur();
    if (!text) return;
    myLabel.say(text);
    net.say(text);
    // 재주가 먼저다. "콩이야 앉아" 면 부르는 대신 와서 앉는다.
    if (!order(text)) callByName(text);
  });
  /* 키보드가 열린 채 '말하기' 를 누르면 손가락이 닿는 순간 입력칸이 초점을 잃어 키보드가 내려가고, 단추가 따라 내려가
     그 톡은 빈 데 떨어졌다 — 두 번 눌러야 말이 나갔다 (사용자 지적). 점프 단추처럼 누르는 순간 초점을 지키고, 손을 뗄 때 보낸다 */
  const sayBtn = chatForm.querySelector('button[type=submit]');
  sayBtn.addEventListener('mousedown', e => e.preventDefault());
  sayBtn.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  sayBtn.addEventListener('touchend', e => { e.preventDefault(); chatForm.requestSubmit(); }, { passive: false });
  // 폰에는 Enter 키가 없으니 키보드 단축키는 마우스 쪽에서만 쓴다
  addEventListener('keydown', e => {
    if (e.code === 'Space' && document.activeElement !== chatIn && !e.repeat){ e.preventDefault(); jump.want = true; return; }
    if (e.key === 'Enter' && document.activeElement !== chatIn){
      e.preventDefault(); chatIn.focus();
    } else if (e.key === 'Escape' && document.activeElement === chatIn){
      chatIn.blur();
    }
  });

  /* ── 걷기 ──
     한 걸음 옮기고, 덤불을 피해 자리를 바로잡고, 몸을 가는 쪽으로 돌린다.
     실제로 옮겨진 거리를 돌려주므로 벽에 막히면 걸음 동작도 멎는다. */
  /* ── 서로 통과하지 않기 ──
     나무 · 덤불 · 버섯 · 연못은 `world.colliders` 가 막는다 (`resolve`).
     사람과 아이끼리는 그 목록에 없으므로 여기서 따로 밀어낸다.
     들꽃과 풀포기는 막지 않는다 — 헤치고 지나가야 들판답다.

     밀려나는 것은 **움직이는 쪽만**이다. 다른 사람과 그 아이는 저쪽
     기기가 자리를 정하므로 여기서 옮기면 서로 밀치며 떨린다. */
  const PERSON_R = 0.3;
  const bodies = [];                 // {obj, r}
  const bodyR = new Map();

  function rebuildBodies(){
    bodies.length = 0;
    bodies.push({ obj: me.group, r: PERSON_R });
    for (const p of peers.values()) bodies.push({ obj: p.actor.group, r: PERSON_R });
    for (const e of pets) bodies.push({ obj: e.actor.group, r: e.r });
    bodyR.clear();
    for (const b of bodies) bodyR.set(b.obj, b.r);
  }

  function keepApart(obj, x, z, r){
    for (const b of bodies){
      if (b.obj === obj) continue;
      const dx = x - b.obj.position.x, dz = z - b.obj.position.z;
      const min = r + b.r;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-9){
        const d = Math.sqrt(d2);
        x = b.obj.position.x + (dx / d) * min;
        z = b.obj.position.z + (dz / d) * min;
      }
    }
    return { x, z };
  }

  /* `close` 는 **몸끼리 밀어내기를 잠시 푸는 것**이다. 코·손은 서로
     닿아야 하는 재주인데, `keepApart` 가 사람과 아이를 0.5m 밖으로
     밀어내서 아무리 와도 닿을 수가 없다. 팔다리를 고무처럼 늘여 맞추는
     것보다 그동안만 겹치게 두는 쪽이 자연스럽다. */
  function walk(obj, dirX, dirZ, speed, dt, close){
    const from = obj.position;
    const r = bodyR.get(obj) || PERSON_R;
    let p = resolve(world, from.x + dirX * speed * dt, from.z + dirZ * speed * dt);
    // 밀려난 자리가 또 덤불 속이거나 들판 밖일 수 있어 한 번 더 다듬는다
    if (!close) p = keepApart(obj, p.x, p.z, r);
    p = resolve(world, p.x, p.z);
    const moved = Math.hypot(p.x - from.x, p.z - from.z);
    from.x = p.x;
    from.z = p.z;

    // 한 번에 꺾지 않고 짧은 쪽으로 돌린다
    let diff = Math.atan2(dirX, dirZ) - obj.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    obj.rotation.y += diff * Math.min(1, dt * TURN);

    return moved / Math.max(dt, 1e-4);
  }

  /* ── 이름표를 머리 위 화면 좌표로 ── */
  const probe = new THREE.Vector3();
  function place(label, headTop, obj){
    obj.getWorldPosition(probe);
    probe.y += headTop;
    const dist = camera.position.distanceTo(probe);
    probe.project(camera);
    if (probe.z > 1 || dist > LABEL_FAR){
      label.el.style.visibility = 'hidden';
      return;
    }
    label.el.style.visibility = 'visible';
    label.el.style.opacity = dist > LABEL_FAR * 0.75 ? '0.4' : '1';
    // 화면 크기는 캔버스에서 잰 것을 쓴다 — innerWidth 로 하면 어긋난다
    label.el.style.transform =
      `translate(${(probe.x * 0.5 + 0.5) * vw}px, ${(-probe.y * 0.5 + 0.5) * vh}px) translate(-50%, -100%)`;
  }

  /* ── 화면 ──
     innerHeight 로 재면 안 된다. 아이폰 사파리는 주소창이 접히고 펴지는
     동안 innerHeight 와 캔버스가 실제로 차지한 높이가 어긋나는데, 그만큼
     화면이 늘어나 보인다. 캔버스가 실제로 몇 픽셀인지 직접 재서 쓴다. */
  let vw = 0, vh = 0;
  function resize(){
    const w = canvas.clientWidth  || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    if (w === vw && h === vh) return;
    vw = w; vh = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // 세로로 길면 좌우가 좁아진다. 시야를 넓혀 앞을 보게 한다.
    camera.fov = camera.aspect < 1 ? 62 : 50;
    camera.updateProjectionMatrix();
  }
  resize();

  // 주소창이 움직이는 것은 resize 로 안 오는 때가 있다. 캔버스를 직접 지켜본다.
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
  addEventListener('resize', resize);
  addEventListener('orientationchange', resize);
  if (window.visualViewport) visualViewport.addEventListener('resize', resize);

  /* ── 루프 ── */
  const camWant = new THREE.Vector3();
  const camAim = new THREE.Vector3();
  let last = performance.now();
  let first = true;

  const jump = { want: false, air: false, y: 0, vy: 0, carry: null };   // 내 점프
  /* 손 내밀기 (쪼그려 앉아) — 곁에서 '손' 을 하는 아이가 있으면 그 앞발로, '코' 면 그 코로 팔을 뻗는다.
     아이 쪽 자리가 매 순간 바뀌므로 내미는 동안 매 프레임 겨눈다 */
  function aimHand(actor){
    if (!actor.reaching || !actor.reaching()) return;
    const at = actor.group.position;
    for (const e of pets){
      const tk = e.actor.trickNow && e.actor.trickNow();
      if (tk !== 'paw' && tk !== 'nose') continue;
      const g = e.actor.group.position;
      if (Math.hypot(g.x - at.x, g.z - at.z) > 1.3) continue;
      const v = actor._aim || (actor._aim = new THREE.Vector3());
      if (tk === 'paw') e.actor.pawAt(v); else e.actor.mouthAt(v);
      actor.reach(0.01, v);
      return;
    }
  }

  /* ── 작은 전체 지도 (사용자 요청) ──
     들판 섬 · 연못 · 나무 같은 막는 것들은 처음 한 번만 그려 두고, 나 · 내 아이 · 다른 사람만 다시 그린다.
     위가 -Z (들어설 때 보는 쪽). 0.2초마다 — 매 프레임 그릴 일이 아니다. */
  const mini = $('minimap'), bigMap = $('mapCanvas'), mapPanel = $('mapPanel');
  let miniAt = 0;
  const tagOf = label => (label && label.el && label.el.querySelector('.tag') || {}).textContent || '';
  /* 지도 한 장 그리기 — 작은 지도 · 큰 지도가 같이 쓴다. 바탕은 크기마다 한 번만 지어 둔다 (cv._bg) */
  function paintMap(cv, big){
    const px = Math.round(cv.clientWidth * Math.min(2, devicePixelRatio || 1));
    if (!px) return;
    const R = world.radius + 3, sc = px / 2 / R, c = px / 2;
    const X = x => c + x * sc, Y = z => c + z * sc;
    if (px !== cv._px){
      cv._px = px; cv.width = cv.height = px;
      const bg = cv._bg = document.createElement('canvas'); bg.width = bg.height = px;
      const g = bg.getContext('2d');
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill();   // 구름
      g.fillStyle = '#A9D98E'; g.beginPath(); g.arc(c, c, world.radius * sc, 0, Math.PI * 2); g.fill();  // 들판
      g.strokeStyle = '#6FB862'; g.lineWidth = Math.max(1, px / 60); g.stroke();                         // 산울타리
      for (const k of world.colliders){
        g.fillStyle = k.r > 2 ? '#8EDCF0' : '#5E9E58';
        g.beginPath(); g.arc(X(k.x), Y(k.z), Math.max(k.r * sc, px / 90), 0, Math.PI * 2); g.fill();
      }
    }
    const x = cv.getContext('2d');
    x.clearRect(0, 0, px, px);
    x.drawImage(cv._bg, 0, 0);
    const marks = [];
    const dot = (o, col, r, name) => {
      x.fillStyle = col; x.beginPath(); x.arc(X(o.x), Y(o.z), r, 0, Math.PI * 2); x.fill();
      if (big){ x.strokeStyle = '#fff'; x.lineWidth = px / 300; x.stroke(); if (name) marks.push([name, X(o.x), Y(o.z) - r - px / 120, col]); }
    };
    const k = big ? 0.55 : 1;
    for (const p of peers.values()) dot(p.actor.group.position, '#7A8CF0', px / 28 * k, tagOf(p.label));
    if (myPet) dot(myPet.actor.group.position, '#F0A04B', px / 30 * k, myPet.name);
    // 나 — 보는 쪽을 가리키는 삼각형
    const m = me.group.position, a = me.group.rotation.y, s = px / 11 * k;
    x.save(); x.translate(X(m.x), Y(m.z));
    x.rotate(Math.atan2(Math.cos(a), Math.sin(a)) - Math.PI / 2);
    x.fillStyle = '#E8445A'; x.strokeStyle = '#fff'; x.lineWidth = Math.max(1, px / 70 * k);
    x.beginPath(); x.moveTo(0, s * 1.2); x.lineTo(s * 0.8, -s * 0.7); x.lineTo(-s * 0.8, -s * 0.7); x.closePath();
    x.fill(); x.stroke(); x.restore();
    if (big){
      marks.push(['나', X(m.x), Y(m.z) - s * 1.3, '#E8445A']);
      x.font = `700 ${Math.round(px / 30)}px system-ui, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'bottom';
      x.lineJoin = 'round'; x.lineWidth = px / 120; x.strokeStyle = 'rgba(255,255,255,.95)';
      for (const [t, tx, ty, col] of marks){ x.strokeText(t, tx, ty); x.fillStyle = col === '#E8445A' ? col : '#3E4A5C'; x.fillText(t, tx, ty); }
    }
  }
  function drawMinimap(now){
    if (now - miniAt < 200) return;
    miniAt = now;
    paintMap(mini, false);
    if (!mapPanel.hidden) paintMap(bigMap, true);
  }
  // 작은 지도를 누르면 크게 (사용자 요청). 바깥이나 닫기를 누르면 닫는다
  mini.addEventListener('click', () => { mapPanel.hidden = false; miniAt = 0; });
  $('closeMap').addEventListener('click', () => { mapPanel.hidden = true; });
  mapPanel.addEventListener('click', e => { if (e.target === mapPanel) mapPanel.hidden = true; });

  /* 머리 단추줄 밑에 둔다. 단추줄이 두 줄로 접혀 둘째 줄 오른쪽이 비어 있으면 그 자리(둘째 줄 높이)에 —
     낮은 폰에서 밑으로 내리면 재주 단추와 겹친다 */
  function placeMinimap(){
    const b = $('hud').getBoundingClientRect(), last = $('codeOpen').getBoundingClientRect(), w = mini.getBoundingClientRect();
    const wrapped = last.top > $('when').getBoundingClientRect().bottom - 2;
    mini.style.top = Math.round(wrapped && last.right + 10 < w.left ? $('count').getBoundingClientRect().top : b.bottom + 8) + 'px';
  }
  placeMinimap();
  addEventListener('resize', placeMinimap);
  new ResizeObserver(placeMinimap).observe($('hud'));

  function frame(now){
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const cam = controls.update();   // 눌린 키와 조이스틱을 여기서 읽는다
    rebuildBodies();                 // 서로 통과하지 않게, 지금 있는 몸들
    lastYaw = cam.yaw;
    if (tossWait > 0) tossWait -= dt;
    if (feedWait > 0) feedWait -= dt;
    // 공은 아이를 맡은 사람이 움직인다. 남은 받아서 놓기만 한다.
    if (!driver) for (const b of balls) stepBall(b, dt);

    // 바람은 그래픽카드가 흔든다. 여기서는 시간만 올려 준다.
    wind.time.value += dt;

    /* 나 — 조이스틱을 민 방향으로, 민 만큼 빠르게 */
    let mySpeed = 0;
    const push = Math.hypot(cam.move.x, cam.move.z);
    if (push > 0.001){
      // 카메라가 보는 방향을 앞으로 삼는다
      const sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
      const dx = cos * cam.move.x - sin * cam.move.z;
      const dz = -sin * cam.move.x - cos * cam.move.z;
      const len = Math.hypot(dx, dz);
      const sp = SPEED * Math.min(1, push);
      mySpeed = walk(me.group, dx / len, dz / len, sp, dt);
      if (jump.air) jump.carry = { x: dx / len, z: dz / len, s: sp };     // 공중에서도 민 쪽으로
    } else if (jump.air && jump.carry){
      // 손을 떼도 뛰던 쪽으로 날아간다
      walk(me.group, jump.carry.x, jump.carry.z, jump.carry.s, dt);
    }
    /* 점프 (사용자 요청) — 뛰는 순간 걷던 방향과 빠르기를 그대로 안고 날아간다 */
    if (jump.want){
      jump.want = false;
      if (!jump.air){ jump.air = true; jump.vy = JUMP_V; jump.carry = push > 0.001 ? jump.carry : null; }
    }
    if (jump.air){
      jump.vy -= GRAVITY * dt;
      jump.y += jump.vy * dt;
      if (jump.y <= 0){ jump.y = 0; jump.vy = 0; jump.air = false; jump.carry = null; }
    }
    me.group.position.y = jump.y;
    aimHand(me);
    me.update(dt, jump.air ? 0 : mySpeed);

    /* 반려동물 — 저마다 거닐다, 주인을 만나면 반가워한다 */
    for (const e of pets){
      /* 남의 아이는 주인의 기기에서 살아 있다. 여기서는 보내온 자리로
         옮기기만 한다 — 따로 거닐게 하면 화면마다 다른 데 있게 된다. */
      if (e.remote){
        const g = e.actor.group;
        if (!e.rStarted){ e.actor.update(dt, 0); continue; }
        const k = Math.min(1, dt * 14);
        g.position.x += (e.rx - g.position.x) * k;
        g.position.z += (e.rz - g.position.z) * k;
        let turn = e.rry - g.rotation.y;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        g.rotation.y += turn * Math.min(1, dt * TURN);
        // 반기는 것도 주인이 알려 준다. 한 번 시작하면 끝까지 두고,
        // 주인이 그만둘 때까지는 다시 걸지 않는다.
        /* 주인이 보내 준 재주. 꾸러미가 올 때마다 짧게 다시 걸어서,
           주인 쪽 소식이 끊기면 저절로 풀리게 한다. */
        if (e.rtrick){
          e.actor.doTrick(e.rtrick, 0.6);   // 말은 따라하지 않는다
        } else {
          e.trickSeen = null;
          if (e.rgreet){
            if (!e.greetSeen){
              e.greetSeen = true;
              e.actor.startGreet();
              e.label.say('♥', 2600);
            }
          } else e.greetSeen = false;
        }
        e.actor.update(dt, e.rsp || 0);
        continue;
      }

      /* 재주를 부리는 동안에는 걸음을 멈춘다 */
      if (e.actor.trickNow()){
        step(e, dt, 0);
        continue;
      }

      /* 밥그릇으로 가서 먹는다. 공을 물어오는 것보다 밥이 먼저다. */
      if (e === myPet && e.feed){
        if (!bowl){ e.feed = null; e.actor.stopEat(); step(e, dt, 0); continue; }
        const at = e.actor.group.position;
        const to = inGarden(bowl.group.position.x, bowl.group.position.z);
        const gap = Math.hypot(to.x - at.x, to.z - at.z);
        if (gap > 0.46){
          step(e, dt, walk(e.actor.group, (to.x - at.x) / gap,
                           (to.z - at.z) / gap, e.trot, dt));
          continue;
        }
        // 그릇을 보고 서서 먹는다. 짧게 다시 걸어 두면 자리를 뜰 때 풀린다.
        e.actor.group.rotation.y = Math.atan2(to.x - at.x, to.z - at.z);
        e.actor.startEat(0.5);
        bowl.amount -= dt / EAT_TIME;
        showFood(bowl);
        if (bowl.amount <= 0){
          clearBowl();
          e.feed = null;
          e.actor.stopEat();
          e.greetWait = 0;        // 다 먹고 반긴다
          e.follows = e.owner;
        }
        step(e, dt, 0);
        continue;
      }

      /* 던진 공을 물어온다. 가서 물고, 나에게 가져와 내려놓는다. */
      if (e === myPet && e.fetch){
        if (!e.ball){ e.fetch = null; step(e, dt, 0); continue; }
        const at = e.actor.group.position;
        const toBall = e.fetch === 'go';
        const want = toBall ? 0.42 : 1.15;
        const aim = toBall ? e.ball.mesh.position : me.group.position;
        const to = inGarden(aim.x, aim.z);
        const gap = Math.hypot(to.x - at.x, to.z - at.z);
        if (gap > want){
          step(e, dt, walk(e.actor.group, (to.x - at.x) / gap,
                           (to.z - at.z) / gap, e.trot, dt));
          continue;
        }
        if (toBall){
          // 아직 날아가는 중이면 곁에서 기다린다
          if (e.ball.mode !== 'fly'){ e.ball.mode = 'held'; e.fetch = 'back'; }
        } else {
          e.ball.mode = 'rest';
          e.ball.mesh.position.y = e.ball.ry;
          e.ball.done = true;              // 이 공은 가져다주었다
          e.actor.group.rotation.y =
            Math.atan2(me.group.position.x - at.x, me.group.position.z - at.z);
          /* 여러 개를 던졌으면 하나씩 차례로 가져온다. */
          const next = pickBall(e);
          e.ball = next;
          e.fetch = next ? 'go' : null;
          if (!next){
            e.greetWait = 0;       // 다 가져다주고 반긴다
            e.follows = e.owner;
          }
        }
        step(e, dt, 0);
        continue;
      }

      /* 시킨 재주 — 와서 한다.
         "앉아 · 엎드려" 는 두어 걸음 앞까지, "코 · 손" 은 닿을 만큼
         바짝 와야 한다. 제자리에서 하게 두면 저 멀리서 앉아 버려
         보이지도 않는다. */
      if (e.order){
        const spec = TRICKS[e.order];
        const mine = me.group.position;
        let tx = mine.x, tz = mine.z;
        if (spec.hand){
          // 내민 손 곁으로. 캐릭터가 바라보는 쪽을 기준으로 왼앞이다.
          const a = me.group.rotation.y;
          const cos = Math.cos(a), sin = Math.sin(a);
          tx += HAND_SPOT.x * cos + HAND_SPOT.z * sin;
          tz += -HAND_SPOT.x * sin + HAND_SPOT.z * cos;
        }
        const at = e.actor.group.position;
        const gap = Math.hypot(tx - at.x, tz - at.z);
        if (gap > spec.near){
          /* 아이는 들판을 벗어나지 않는다. 그냥 나를 향해 걸리면
             `resolve` 가 다리도 작은 섬도 걸을 수 있는 자리로 봐서,
             다리를 건너 작은 섬까지 따라온다. */
          const to = inGarden(tx, tz);
          const toGap = Math.hypot(to.x - at.x, to.z - at.z);
          // 갈 자리가 들판 밖으로 밀렸다면 내가 다리나 작은 섬에 있는 것이다
          const out = Math.hypot(to.x - tx, to.z - tz) > 0.6;
          if (out && toGap < 0.6){
            e.order = null;       // 들판 끝까지 왔는데도 못 닿는다
            e.rest = 0.8;
            wander(e);
            step(e, dt, 0);
            continue;
          }
          /* 포기하는 거리를 코·손이 닿아야 할 거리(0.3m)보다 넓게 잡으면
             거의 다 와서 그만둔다. 밀렸는지로만 판단해야 한다. */
          step(e, dt, walk(e.actor.group, (to.x - at.x) / toGap,
                           (to.z - at.z) / toGap, e.trot, dt, spec.hand));
          continue;
        }
        // 자리에 왔으면 나를 바라본다
        e.actor.group.rotation.y = Math.atan2(mine.x - at.x, mine.z - at.z);
        e.actor.doTrick(e.order);
        // 코와 손은 받아 주는 쪽이 있어야 한다
        if (spec.hand) me.reach(spec.hold);
        e.order = null;
        e.greetWait = GREET_AGAIN;      // 재주 끝에 곧바로 반기면 겹친다
        e.follows = e.owner;
        step(e, dt, 0);
        continue;
      }

      if (e.greetWait > 0) e.greetWait -= dt;

      // 가족이 곁에 오면 알아본다. 한 번 반긴 뒤에는 잠시 쉬었다 다시.
      if (e.greetWait <= 0 && !e.actor.greeting()){
        for (const who of e.family){
          const ox = who.position.x - e.actor.group.position.x;
          const oz = who.position.z - e.actor.group.position.z;
          if (Math.hypot(ox, oz) >= GREET_RANGE) continue;
          e.greetWait = GREET_AGAIN;
          e.called = false;              // 불러서 왔든 아니든, 다 왔다
          // 반가워하는 것과 따라다니는 것은 다르다. 남의 아이는 나를 보고
          // 반겨 주지만, 그러고 나면 제 주인에게로 간다. 주인이 정원에
          // 없으면 다시 혼자 거닌다.
          e.follows = e.owner;
          if (Math.random() < GREET_CHANCE){
            e.actor.startGreet();
            e.actor.group.rotation.y = Math.atan2(ox, oz);   // 그 사람을 바라본다
            e.label.say('♥', 2600);
          }
          break;
        }
      }

      // 반가워하는 동안에는 걸음을 멈춘다
      if (e.actor.greeting()){
        step(e, dt, 0);
        continue;
      }

      /* 이름을 들었으면 아무리 멀어도 곧장 달려온다. */
      if (e.called){
        const at = e.actor.group.position;
        const dx = me.group.position.x - at.x;
        const dz = me.group.position.z - at.z;
        const gap = Math.hypot(dx, dz);
        if (gap > GREET_RANGE){
          // 부름도 들판 안까지다 (시킴과 같은 까닭)
          const to = inGarden(me.group.position.x, me.group.position.z);
          const near = Math.hypot(to.x - at.x, to.z - at.z);
          if (near > 0.45){
            step(e, dt, walk(e.actor.group, (to.x - at.x) / near,
                             (to.z - at.z) / near, e.trot, dt));
            continue;
          }
          e.called = false;      // 들판 끝까지 왔는데도 멀다 — 내가 밖에 있다
          e.rest = 0.8;
          wander(e);
          step(e, dt, 0);
          continue;
        }
        // 다 왔다. 쉬는 참이었어도 바로 반기도록 기다림을 지운다.
        // (반기기가 먼저 걸리는 경우에는 위 반기기 쪽에서 이미 지웠다.)
        e.called = false;
        e.greetWait = 0;
      }

      /* 만난 사람을 따라다닌다. 사람이 빨라 멀찍이 벌어지면 놓친 것으로
         보고 다시 정원을 거닌다 — 그러면 또 만날 일이 생긴다. */
      if (e.follows){
        const at = e.actor.group.position;
        const dx = e.follows.position.x - at.x;
        const dz = e.follows.position.z - at.z;
        const gap = Math.hypot(dx, dz);

        if (gap > FOLLOW_LOSE){
          e.follows = null;
          e.rest = 0.5;
          wander(e);
        } else if (gap > FOLLOW_GO){
          // 멈출 자리를 지나치지 않을 만큼만. 도우미 step 과 이름이
          // 겹치면 안 된다 — 지역 변수가 가려서 그 자리에서 터진다.
          const pace = Math.min(e.trot, (gap - FOLLOW_STOP) / Math.max(dt, 1e-4));
          step(e, dt, walk(e.actor.group, dx / gap, dz / gap, pace, dt));
          continue;
        } else {
          step(e, dt, 0);
          continue;
        }
      }

      if (e.rest > 0){
        e.rest -= dt;
        step(e, dt, 0);
        continue;
      }
      const at = e.actor.group.position;
      const dx = e.tx - at.x, dz = e.tz - at.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.5){
        // 내 곁이면 좀 더 머물다 간다
        const near = Math.hypot(me.group.position.x - at.x, me.group.position.z - at.z) < 3.2;
        e.rest = near ? 2.5 + Math.random() * 4 : 0.6 + Math.random() * 2.4;
        wander(e);
        step(e, dt, 0);
      } else {
        step(e, dt, walk(e.actor.group, dx / d, dz / d, e.speed, dt));
      }
    }

    /* 다른 사람들 */
    strollers.update(dt);       // 거니는 손님
    net.update(dt);             // 접속한 사람

    /* 내 모습과 내 아이의 자리를 알린다. 아이는 주인인 내 기기에서만
       살아 있으므로, 내가 보내지 않으면 남의 화면에서는 멈춰 있다. */
    net.sendState(
      { x: me.group.position.x, z: me.group.position.z,
        ry: me.group.rotation.y, speed: mySpeed, y: jump.y },
      // 남이 맡고 있으면 보내지 않는다 — 둘이 같이 보내면 서로 밀친다
      (myPet && !myPet.remote) ? { x: myPet.actor.group.position.x,
                z: myPet.actor.group.position.z,
                ry: myPet.actor.group.rotation.y,
                speed: myPet.lastSpeed,
                greet: myPet.actor.greeting(),
                trick: myPet.actor.trickNow() } : null,
      me.reaching(), tossSeq,
      // 공도 맡은 사람만 보낸다. 둘이 같이 보내면 자리가 엉킨다.
      driver ? null : balls.map(b => ({ x: b.mesh.position.x,
                                        y: b.mesh.position.y,
                                        z: b.mesh.position.z,
                                        mode: BALL_MODES.indexOf(b.mode),
                                        ci: b.ci })),
      // 그릇도 맡은 사람만 보낸다. 없으면 null 이고, 그것도 소식이다.
      driver ? undefined
             : (bowl ? { x: bowl.group.position.x, z: bowl.group.position.z,
                         amount: bowl.amount } : null));
    for (const p of peers.values()){
      const k = Math.min(1, dt * 14);
      const g = p.actor.group;
      g.position.x += (p.s.x - g.position.x) * k;
      g.position.z += (p.s.z - g.position.z) * k;
      g.position.y += ((p.s.y || 0) - g.position.y) * Math.min(1, dt * 18);   // 점프한 높이
      aimHand(p.actor);

      /* 여기서는 밀어내지 않는다. 거니는 손님은 서버 시각이 자리를 정하고
         (모두의 화면에서 같은 자리), 접속한 사람은 저쪽 기기가 자리를 정한다.
         양쪽에서 밀면 서로 밀치며 떨린다. */

      let d = p.s.ry - g.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      g.rotation.y += d * k;
      p.actor.update(dt, p.s.speed || 0);

    }

    /* 카메라 */
    const t = me.group.position;
    camAim.set(t.x, 0.9, t.z);
    camWant.set(
      t.x + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.dist,
      0.9 + Math.sin(cam.pitch) * cam.dist,
      t.z + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.dist
    );
    if (camWant.y < 1) camWant.y = 1;
    camera.position.lerp(camWant, first ? 1 : Math.min(1, dt * 7));
    camera.lookAt(camAim);

    /* 시간대 — 새벽 · 아침 · 낮 · 노을 · 밤.
       빛은 천천히 바뀌므로 몇 초에 한 번만 다시 재면 충분하다. */
    skyWait -= dt;
    if (skyWait <= 0){
      skyWait = 2;
      look = lookNow();
      if (look.label !== whenEl.textContent) whenEl.textContent = look.label;
      // 어두우면 등불, 밝으면 바람개비
      const dark = look.dark > 0.5;
      me.setHand(dark);
      for (const p of peers.values()) p.actor.setHand(dark);
      if (themeMeta){
        themeMeta.setAttribute('content', '#' + look.sky.toString(16).padStart(6, '0'));
      }
    }
    applyLook(look, { scene, hemi, sun, stars, disc: sunDisc, follow: t });
    sun.target.position.copy(t);
    sun.target.updateMatrixWorld();

    renderer.render(scene, camera);

    place(myLabel, me.headTop, me.group);
    for (const e of pets) place(e.label, e.actor.headTop, e.actor.group);
    for (const p of peers.values()){
      place(p.label, p.actor.headTop, p.actor.group);
    }

    drawMinimap(now);
    if (first){ first = false; $('loading').hidden = true; }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
