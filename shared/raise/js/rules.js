/*
 * 레이즈 — 규칙 한 곳 (화면과 따로, 노드에서 바로 돌려 볼 수 있다).
 *
 * 알을 받아 깨어나면 1번째 모습, 여섯 번 진화해 7번째 모습이 최종 진화다.
 * 시간은 실제 시간 — 앱을 닫아도 배고픔 · 기분 · 청결 · 기운이 흐르고, 돌아오면
 * 그동안의 일을 1분씩 끊어 따라 잡는다 (`advance`).
 *
 * 자라는 것은 '잘 돌본 시간' 이다. 아프면 멈추고, 돌봄이 모자라면 느려진다.
 * 죽지는 않는다 — 다 떨어지면 아플 뿐이고, 치료하면 낫는다.
 */

export const TYPES = [
  { key: 'plant',   label: '식물',   icon: '🌱' },
  { key: 'dog',     label: '강아지', icon: '🐶' },
  { key: 'cat',     label: '고양이', icon: '🐱' },
  { key: 'animal',  label: '동물',   icon: '🦌' },
  { key: 'bug',     label: '곤충',   icon: '🐛' },
  { key: 'monster', label: '괴물',   icon: '👾' },
];
export const typeOf = key => TYPES.find(t => t.key === key) || TYPES[0];

/** 모습마다의 이름 — [0] 은 알, [1]~[7] 이 깨어난 뒤. 7 이 최종 진화. */
export const FORMS = {
  plant:   ['씨앗 알', '새싹이', '떡잎이', '줄기리', '봉오리', '꽃피움', '열매꽃', '세계수'],
  dog:     ['강아지 알', '꼬물멍', '아장멍', '뭉치멍', '산책멍', '든든멍', '바람견', '수호견'],
  cat:     ['고양이 알', '꼬물냥', '아장냥', '방울냥', '리본냥', '두꼬리냥', '달빛냥', '세꼬리 달냥'],
  animal:  ['동물 알', '아기 사슴', '점박이', '뿔새싹', '두갈래뿔', '숲사슴', '꽃뿔사슴', '숲의 왕'],
  bug:     ['곤충 알', '꼬물이', '마디꼬물', '더듬이', '고치', '날개싹', '어른벌레', '곤충의 왕'],
  monster: ['괴물 알', '말랑이', '뿔말랑', '세눈이', '가시몬', '날개몬', '불꽃몬', '마왕몬'],
};

/** 다음 모습까지 '잘 돌본 시간' (밀리초). 알은 그냥 시간이다. 모두 약 46시간. */
export const NEED = [3, 20, 60, 180, 360, 720, 1440].map(m => m * 60000);
export const FINAL = 7;
export { SPECIES_N, speciesOf } from './species.js?v=3';
import { SPECIES_N } from './species.js?v=3';

/** 한 시간에 줄어드는 양 (깨어 있을 때). 잘 때는 기운이 차오르고 배고픔은 반만 준다. */
const DECAY = { full: 12, joy: 9, clean: 6, energy: 8 };
const SLEEP_GAIN = 30;
const STEP = 60000;          // 따라 잡을 때 한 번에 1분
const CATCHUP_MAX = 7 * 24 * 3600000;   // 일주일 넘게 비운 것은 일주일로 본다

export const STATS = [
  { key: 'full',   label: '배부름', icon: '🍚' },
  { key: 'joy',    label: '기분',   icon: '💗' },
  { key: 'clean',  label: '청결',   icon: '🫧' },
  { key: 'energy', label: '기운',   icon: '⚡' },
];

const clamp = v => Math.max(0, Math.min(100, v));

export function newPet(type, name, now, rnd = Math.random){
  const t = type === 'random' ? TYPES[Math.floor(rnd() * TYPES.length)].key : type;
  return {
    v: 1, type: t, name: String(name || '').trim().slice(0, 10) || typeOf(t).label,
    hue: Math.floor(rnd() * 360),
    sp: Math.floor(rnd() * SPECIES_N),  // 20가지 중 하나 — 알 속에 숨어 있다가 깨어날 때 드러난다 (사용자 요청)
    born: now, last: now, stage: 0, grow: 0,
    full: 80, joy: 80, clean: 100, energy: 90,
    asleep: false, sick: false,
    care: { feed: 0, play: 0, wash: 0, sleep: 0, pet: 0 },
    evolvedAt: now, seen: 0,          // seen: 화면이 '진화했어요' 를 보여 준 모습
  };
}

export const avgOf = p => (p.full + p.joy + p.clean + p.energy) / 4;

/** 지금 자라는 빠르기 (0 · 0.5 · 1). */
export function rateOf(p){
  if (p.stage === 0) return 1;
  if (p.stage >= FINAL || p.sick) return 0;
  const a = avgOf(p);
  return a >= 55 ? 1 : a >= 25 ? 0.5 : 0;
}

function tick(p, ms, events){
  const h = ms / 3600000;
  if (p.stage > 0){
    if (p.asleep){
      p.energy = clamp(p.energy + SLEEP_GAIN * h);
      p.full = clamp(p.full - DECAY.full * h / 2);
      p.clean = clamp(p.clean - DECAY.clean * h / 2);
      if (p.energy >= 100){ p.asleep = false; events.push({ t: 'wake' }); }
    } else {
      for (const k in DECAY) p[k] = clamp(p[k] - DECAY[k] * h);
    }
    if (!p.sick && (p.full <= 0 || p.joy <= 0 || p.clean <= 0 || p.energy <= 0)){
      p.sick = true; events.push({ t: 'sick' });
    }
  }
  if (p.stage < FINAL){
    p.grow += ms * rateOf(p);
    if (p.grow >= NEED[p.stage]){
      p.grow = 0; p.stage += 1; p.evolvedAt = p.last + ms;
      events.push({ t: 'evolve', stage: p.stage });
    }
  }
}

/** now 까지 시간을 흘린다. 일어난 일(진화 · 아픔 · 깸)을 돌려준다. */
export function advance(p, now){
  const events = [];
  let left = Math.min(now - p.last, CATCHUP_MAX);
  if (!(left > 0)){ if (now > p.last) p.last = now; return events; }
  const start = now - left;
  p.last = start;
  while (left > 0){
    const ms = Math.min(STEP, left);
    tick(p, ms, events);
    p.last += ms; left -= ms;
  }
  p.last = now;
  return events;
}

/** 돌보기 — 되면 { ok:true, say }, 안 되면 { ok:false, say }. */
export function act(p, what){
  if (p.stage === 0){
    if (what === 'pet'){ p.grow = Math.min(NEED[0] - 1000, p.grow + 4000); return { ok: true, say: '알이 따뜻해졌어요' }; }
    return { ok: false, say: '아직 알이에요. 톡톡 두드려 따뜻하게 해 주세요' };
  }
  if (p.asleep && what !== 'sleep') return { ok: false, say: '쿨쿨 자는 중이에요' };
  switch (what){
    case 'feed':
      if (p.full >= 95) return { ok: false, say: '배불러요!' };
      p.full = clamp(p.full + 35); p.clean = clamp(p.clean - 4); p.care.feed++;
      return { ok: true, say: '냠냠, 맛있어요' };
    case 'play':
      if (p.sick) return { ok: false, say: '아파서 놀 수 없어요' };
      if (p.energy < 15) return { ok: false, say: '너무 졸려요…' };
      if (p.full < 10) return { ok: false, say: '배고파서 못 놀아요' };
      p.joy = clamp(p.joy + 30); p.energy = clamp(p.energy - 12); p.full = clamp(p.full - 6);
      p.clean = clamp(p.clean - 8); p.care.play++;
      return { ok: true, say: '신나요!' };
    case 'wash':
      if (p.clean >= 95) return { ok: false, say: '이미 깨끗해요' };
      p.clean = 100; p.joy = clamp(p.joy + 4); p.care.wash++;
      return { ok: true, say: '뽀득뽀득' };
    case 'sleep':
      if (p.asleep){ p.asleep = false; return { ok: true, say: '잘 잤다!' }; }
      if (p.energy >= 90) return { ok: false, say: '아직 안 졸려요' };
      p.asleep = true; p.care.sleep++;
      return { ok: true, say: '잘 자요…' };
    case 'heal':
      if (!p.sick) return { ok: false, say: '아프지 않아요' };
      p.sick = false;
      for (const k of ['full', 'joy', 'clean', 'energy']) p[k] = Math.max(p[k], 40);
      return { ok: true, say: '다 나았어요!' };
    case 'pet':
      p.joy = clamp(p.joy + 2); p.care.pet++;
      return { ok: true, say: '' };
  }
  return { ok: false, say: '' };
}

/** 다음 진화까지 남은 시간 (지금 빠르기로, 밀리초). 멈춰 있으면 null. */
export function etaOf(p){
  if (p.stage >= FINAL) return 0;
  const r = rateOf(p);
  return r > 0 ? (NEED[p.stage] - p.grow) / r : null;
}

/** 돌본 버릇 — 가장 많이 한 돌봄으로 성격을 붙인다. */
export function traitOf(p){
  const c = p.care, list = [['feed', '먹보'], ['play', '개구쟁이'], ['wash', '깔끔이'], ['sleep', '잠꾸러기'], ['pet', '어리광쟁이']];
  let best = null, n = 0;
  for (const [k, name] of list) if (c[k] > n){ n = c[k]; best = name; }
  return best || '새침데기';
}

/** 저장된 것을 믿지 않고 고쳐 읽는다. */
export function cleanPet(o){
  if (!o || typeof o !== 'object' || o.v !== 1 || !FORMS[o.type]) return null;
  const n = x => Number.isFinite(+x) ? +x : 0;
  const p = newPet(o.type, o.name, n(o.born));
  Object.assign(p, {
    hue: n(o.hue) % 360, sp: Number.isFinite(+o.sp) ? Math.abs(Math.floor(+o.sp)) % SPECIES_N : Math.floor(n(o.hue)) % SPECIES_N, last: n(o.last), stage: Math.max(0, Math.min(FINAL, Math.floor(n(o.stage)))),
    grow: Math.max(0, n(o.grow)), asleep: !!o.asleep, sick: !!o.sick,
    evolvedAt: n(o.evolvedAt), seen: Math.max(0, Math.min(FINAL, Math.floor(n(o.seen)))),
  });
  for (const k of ['full', 'joy', 'clean', 'energy']) p[k] = clamp(n(o[k]));
  if (o.care) for (const k in p.care) p.care[k] = Math.max(0, Math.floor(n(o.care[k])));
  return p;
}
