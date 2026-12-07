/*
 * 레이즈 — 파이트 규칙 한 곳. 서버(뿌리의 raise.js)와 화면이 함께 쓴다 (사용자 요청: "각 캐릭터에는 능력이 있고
 * 턴으로 포켓몬 게임처럼 파이트, 이기면 능력치를 얻고 지면 능력치가 깎이며 휴식이 필요하다").
 *
 * 능력치 = 종류(TYPE_MUL) × 모습(stage) × 생명체마다의 작은 차이 + 파이트로 얻은 점수(pts).
 * 한 턴에 둘이 **동시에** 기술을 고르고, 빠른 쪽(먼저 공격 기술은 늘 먼저)부터 차례로 낸다.
 * 상성은 두 세모 — 식물 › 동물 › 곤충 › 식물, 강아지 › 고양이 › 괴물 › 강아지 (센 쪽 ×1.12, 약한 쪽 ×0.9).
 * 이기면 점수 +2 (무작위 능력치), 지면 −1 · 30분 휴식. 아무것도 가져오지 않는다 — import 없이 노드 · 워커 · 화면 모두.
 */

export const TURN_MS = 30000;          // 한 턴 고르는 시간
export const REST_MS = 30 * 60000;     // 지면 쉬는 시간
export const MAX_TURNS = 30;
export const PTS_CAP = 30;             // 모은 점수 합의 끝
export const ASK_MS = 60000;           // 파이트 신청이 살아 있는 시간
export const STAT_KEYS = ['hp', 'atk', 'def', 'spd'];
export const STAT_LABEL = { hp: '체력', atk: '공격', def: '방어', spd: '속도' };

const MUL = {
  plant:   { hp: 1.12, atk: 1,    def: 1.1,  spd: .9 },
  dog:     { hp: 1.02, atk: 1.02, def: .98,  spd: 1 },
  cat:     { hp: .98,  atk: 1.08, def: .95,  spd: 1.3 },
  animal:  { hp: 1.12, atk: 1.04, def: 1.1,  spd: .92 },
  bug:     { hp: .98,  atk: .98,  def: 1.02, spd: 1.1 },
  monster: { hp: 1.05, atk: 1.2,  def: .95,  spd: .95 },
};
export const BEATS = { plant: 'animal', animal: 'bug', bug: 'plant', dog: 'cat', cat: 'monster', monster: 'dog' };

/** 기술 — k: hit 공격 · big 센 공격(빗나갈 수 있음) · fast 먼저 공격 · heal 회복 · guard 방어↑ · up 공격↑ · down 상대 공격↓ */
export const MOVES = {
  plant:   [{ n: '덩굴 채찍', k: 'hit', p: 40 }, { n: '꽃잎 폭풍', k: 'big', p: 68, acc: .8 }, { n: '씨앗 폭탄', k: 'fast', p: 34 }, { n: '광합성', k: 'heal' }],
  dog:     [{ n: '몸통 박치기', k: 'hit', p: 40 }, { n: '물어뜯기', k: 'big', p: 68, acc: .8 }, { n: '멍멍 함성', k: 'down' }, { n: '신난 꼬리', k: 'up' }],
  cat:     [{ n: '할퀴기', k: 'hit', p: 40 }, { n: '날쌘 발톱', k: 'fast', p: 34 }, { n: '냥냥 펀치', k: 'big', p: 68, acc: .8 }, { n: '그루밍', k: 'heal' }],
  animal:  [{ n: '들이받기', k: 'hit', p: 40 }, { n: '뿔 돌진', k: 'big', p: 68, acc: .8 }, { n: '웅크리기', k: 'guard' }, { n: '숲의 포효', k: 'up' }],
  bug:     [{ n: '날개 치기', k: 'hit', p: 40 }, { n: '독침', k: 'fast', p: 34 }, { n: '실 감기', k: 'down' }, { n: '큰턱 물기', k: 'big', p: 68, acc: .8 }],
  monster: [{ n: '그림자 펀치', k: 'hit', p: 40 }, { n: '대폭발', k: 'big', p: 68, acc: .8 }, { n: '괴성', k: 'down' }, { n: '어둠 장막', k: 'guard' }],
};
export const KIND = { hit: '공격', big: '센 공격 · 빗나갈 수 있어요', fast: '먼저 공격', heal: '체력 회복', guard: '방어 ↑', up: '공격 ↑', down: '상대 공격 ↓' };

export const cleanPts = o => {
  const p = {};
  let sum = 0;
  for (const k of STAT_KEYS){ p[k] = Math.max(0, Math.min(PTS_CAP, Math.floor(+(o && o[k]) || 0))); sum += p[k]; }
  while (sum > PTS_CAP){ for (const k of STAT_KEYS) if (p[k] && sum > PTS_CAP){ p[k]--; sum--; } }
  return p;
};

/** 능력치. pet 은 {type, stage, sp}. 알(0)은 싸우지 못하지만 값은 1단계로 센다. */
export function statsOf(pet, pts){
  const m = MUL[pet && pet.type] || MUL.dog, s = Math.max(1, Math.min(7, (pet && pet.stage) | 0));
  const sp = Math.abs((pet && pet.sp) | 0) % 20, P = cleanPts(pts);
  const tweak = k => 1 + (STAT_KEYS.indexOf(k) === sp % 4 ? 0.08 : STAT_KEYS.indexOf(k) === (sp + 2) % 4 ? -0.05 : 0);
  const o = {};
  o.hp = Math.round((60 + 6 * s) * m.hp * tweak('hp')) + P.hp * 2;
  for (const k of ['atk', 'def', 'spd']) o[k] = Math.round((20 + 4 * s) * m[k] * tweak(k)) + P[k];
  return o;
}

/** 싸울 수 있는가 — 깨어났고 아프지 않고 쉬는 중이 아닐 것. 안 되면 까닭. */
export function whyNot(pet, rest, now){
  if (!pet) return '키우는 아이가 없어요';
  if (!(pet.stage > 0)) return '아직 알이에요';
  if (pet.sick) return '아파서 싸울 수 없어요';
  if (pet.asleep) return '자는 중이에요';
  if (rest > now) return `쉬는 중이에요 (${Math.ceil((rest - now) / 60000)}분)`;
  return '';
}

export const advOf = (a, d) => BEATS[a] === d ? 1.12 : BEATS[d] === a ? 0.9 : 1;

/** 한 쪽 — 판에 넣을 모습. */
export function side(id, pet, pts){
  const st = statsOf(pet, pts);
  return { id, name: String(pet.name || '').slice(0, 10), type: pet.type, sp: pet.sp | 0, stage: pet.stage | 0, hue: pet.hue | 0,
    st, hp: st.hp, au: 0, du: 0, pick: -1, miss: 0 };
}
export function newFight(fid, a, b, now){
  return { fid, a, b, turn: 1, dl: now + TURN_MS, log: [], over: false, win: null, why: '', at: now, paid: false };
}

const nm = s => s.name || s.id;

/** 둘 다 골랐으면(또는 시간이 지났으면) 한 턴을 낸다. 바뀌었으면 true. */
export function settle(f, now, rnd = Math.random){
  if (f.over) return false;
  const both = f.a.pick >= 0 && f.b.pick >= 0;
  if (!both && now < f.dl) return false;
  // 시간이 지났는데 안 고른 쪽 — 첫 기술을 대신 낸다. 세 턴 내리 안 고르면 진다
  for (const k of ['a', 'b']){
    const s = f[k];
    if (s.pick < 0){ s.pick = 0; s.miss++; } else s.miss = 0;
  }
  if (f.a.miss >= 3 || f.b.miss >= 3){
    const lose = f.a.miss >= 3 && f.b.miss >= 3 ? (f.a.hp / f.a.st.hp <= f.b.hp / f.b.st.hp ? 'a' : 'b') : f.a.miss >= 3 ? 'a' : 'b';
    return end(f, lose === 'a' ? 'b' : 'a', `${nm(f[lose])}(이)가 자리를 비워 졌어요`);
  }
  const log = [];
  const mv = s => (MOVES[s.type] || MOVES.dog)[s.pick] || MOVES.dog[0];
  const first = (() => {
    const fa = mv(f.a).k === 'fast', fb = mv(f.b).k === 'fast';
    if (fa !== fb) return fa ? 'a' : 'b';
    if (f.a.st.spd !== f.b.st.spd) return f.a.st.spd > f.b.st.spd ? 'a' : 'b';
    return rnd() < 0.5 ? 'a' : 'b';
  })();
  for (const k of first === 'a' ? ['a', 'b'] : ['b', 'a']){
    const me = f[k], you = f[k === 'a' ? 'b' : 'a'], m = mv(me);
    if (me.hp <= 0 || you.hp <= 0) break;
    let t = `${nm(me)}의 ${m.n}!`;
    if (m.k === 'hit' || m.k === 'big' || m.k === 'fast'){
      if (m.acc && rnd() > m.acc) t += ' 빗나갔어요';
      else {
        const atk = me.st.atk * (1 + 0.25 * me.au), def = you.st.def * (1 + 0.25 * you.du);
        const adv = advOf(me.type, you.type), crit = rnd() < 1 / 16 ? 1.5 : 1;
        const dmg = Math.max(1, Math.round(m.p * 0.42 * atk / def * adv * crit * (0.85 + rnd() * 0.15)));
        you.hp = Math.max(0, you.hp - dmg);
        t += ` ${dmg} 피해${crit > 1 ? ' · 급소!' : ''}${adv > 1 ? ' · 효과 굉장!' : adv < 1 ? ' · 효과 별로' : ''}`;
      }
    } else if (m.k === 'heal'){
      const h = Math.min(me.st.hp - me.hp, Math.round(me.st.hp * 0.2));
      me.hp += h; t += ` 체력 +${h}`;
    } else if (m.k === 'guard'){
      if (me.du < 3){ me.du++; t += ' 방어가 올랐어요'; } else t += ' 더 오르지 않아요';
    } else if (m.k === 'up'){
      if (me.au < 3){ me.au++; t += ' 공격이 올랐어요'; } else t += ' 더 오르지 않아요';
    } else if (m.k === 'down'){
      if (you.au > -3){ you.au--; t += ` ${nm(you)}의 공격이 내려갔어요`; } else t += ' 더 내려가지 않아요';
    }
    log.push(t);
  }
  f.log = log;
  f.a.last = f.a.pick; f.b.last = f.b.pick;
  f.a.pick = -1; f.b.pick = -1;
  if (f.a.hp <= 0 || f.b.hp <= 0) return end(f, f.a.hp > 0 ? 'a' : 'b', '');
  f.turn++;
  if (f.turn > MAX_TURNS) return end(f, f.a.hp / f.a.st.hp >= f.b.hp / f.b.st.hp ? 'a' : 'b', '30턴이 지나 체력이 많은 쪽이 이겼어요');
  f.dl = now + TURN_MS;
  return true;
}
export function end(f, winKey, why){
  f.over = true; f.win = f[winKey].id; f.why = why || ''; f.dl = 0;
  f.a.pick = -1; f.b.pick = -1;
  return true;
}

/** 이긴 쪽 · 진 쪽의 점수를 바꾼다 (bt = {w, l, pts, rest}). 어느 능력치가 바뀌었는지 돌려준다. */
export function reward(bt, won, now, rnd = Math.random){
  bt.pts = cleanPts(bt.pts);
  const got = [];
  if (won){
    bt.w = (bt.w | 0) + 1;
    for (let i = 0; i < 2; i++){
      const sum = STAT_KEYS.reduce((n, k) => n + bt.pts[k], 0);
      if (sum >= PTS_CAP) break;
      const k = STAT_KEYS[Math.floor(rnd() * 4)];
      bt.pts[k]++; got.push('+' + k);
    }
  } else {
    bt.l = (bt.l | 0) + 1;
    const have = STAT_KEYS.filter(k => bt.pts[k] > 0);
    if (have.length){ const k = have[Math.floor(rnd() * have.length)]; bt.pts[k]--; got.push('-' + k); }
    bt.rest = now + REST_MS;
  }
  return got;
}
