/*
 * 레이즈 — 옷 · 효과 (사용자 요청: "각 캐릭터에 알맞는 옷 또는 효과를 스토어에서 선물", "캐릭터를 잡으면 옷 · 효과 · 메타코인").
 * 서버(raise.js — 값 · 맞는 종류)와 화면(art.js — 그리기)이 같이 쓴다. import 없음.
 *
 * 옷은 자리 셋(머리 · 눈 · 목)에 하나씩, 효과는 하나. 옷마다 맞는 종류(`t`, 없으면 모두)가 있다 — 스토어는 받을 아이에게
 * 맞는 것만 보이고, 서버도 맞지 않는 옷은 입히지 않는다. **번호 대신 열쇠(이름)로 저장하므로 새 물건은 아무 데나 더해도 된다.**
 * 그리는 자리는 그림의 얼굴(art.js 의 `face` 가 남긴 `anchor`)에 견준다 — 종류마다 머리 위 · 목 높이(`HAT` · `NECK`).
 */

export const SLOTS = { head: '머리', eyes: '눈', neck: '목', fx: '효과' };
export const ITEMS = {
  ribbon:  { n: '리본',        s: 'head', p: 30 },
  flower:  { n: '꽃 화관',      s: 'head', p: 50, t: ['plant', 'bug', 'animal', 'cat'] },
  leaf:    { n: '나뭇잎 모자',   s: 'head', p: 40, t: ['plant', 'bug', 'animal'] },
  cap:     { n: '야구 모자',     s: 'head', p: 50, t: ['dog', 'animal', 'monster'] },
  witch:   { n: '마녀 모자',     s: 'head', p: 70, t: ['cat', 'monster'] },
  crown:   { n: '작은 왕관',     s: 'head', p: 150 },
  glasses: { n: '동그란 안경',   s: 'eyes', p: 60, t: ['dog', 'cat', 'animal', 'monster', 'plant'] },
  shades:  { n: '선글라스',      s: 'eyes', p: 80, t: ['dog', 'cat', 'animal', 'monster'] },
  scarf:   { n: '목도리',        s: 'neck', p: 40, t: ['dog', 'cat', 'animal', 'monster'] },
  bowtie:  { n: '나비넥타이',    s: 'neck', p: 40, t: ['dog', 'cat', 'animal', 'bug'] },
  bell:    { n: '방울 목걸이',   s: 'neck', p: 35, t: ['cat', 'dog', 'animal'] },
  pearls:  { n: '진주 목걸이',   s: 'neck', p: 90 },
  sparkle: { n: '반짝반짝',      s: 'fx', p: 50 },
  hearts:  { n: '하트 뿅뿅',     s: 'fx', p: 50 },
  stars:   { n: '별가루',        s: 'fx', p: 70 },
  bubbles: { n: '비눗방울',      s: 'fx', p: 50 },
  petals:  { n: '꽃잎 바람',     s: 'fx', p: 70, t: ['plant', 'bug', 'animal', 'cat'] },
  snow:    { n: '눈송이',        s: 'fx', p: 60 },
  notes:   { n: '음표',          s: 'fx', p: 50 },
  fire:    { n: '불꽃 오라',     s: 'fx', p: 100, t: ['monster', 'dog', 'animal'] },
  halo:    { n: '무지개 후광',    s: 'fx', p: 150 },
};
export const ITEM_KEYS = Object.keys(ITEMS);

/**
 * 친밀도 — 산책(걷기 · 차로 가기)으로 함께 다닌 거리만큼 오른다 (사용자 요청: "경험치가 오르는 게 아니라 친밀도가 높아진다").
 * 자라는 것(진화)과는 상관없다. n단계 → n+1단계에 500m × n 더 (1단계 0m · 2단계 500m · 3단계 1.5km … 10단계 22.5km).
 */
export const BOND_MAX = 10;
const bondAt = lv => 250 * (lv - 1) * lv;          // 그 단계에 닿는 거리 (m)
export function bondOf(m){
  m = Math.max(0, +m || 0);
  let lv = 1;
  while (lv < BOND_MAX && m >= bondAt(lv + 1)) lv++;
  const a = bondAt(lv), b = bondAt(lv + 1);
  return lv >= BOND_MAX ? { lv, m: Math.round(m), next: 0, pct: 1 } : { lv, m: Math.round(m), next: Math.ceil(b - m), pct: (m - a) / (b - a) };
}
export const fits = (key, type) => { const it = ITEMS[key]; return !!it && (!it.t || !type || it.t.includes(type)); };
export const isFx = key => ITEMS[key] && ITEMS[key].s === 'fx';

/** 입은 것을 고쳐 읽는다 — {head, eyes, neck, fx} 에 맞는 자리의 물건만 */
export function cleanLook(o, type){
  const out = {};
  if (o && typeof o === 'object') for (const s of Object.keys(SLOTS)){
    const k = o[s];
    if (typeof k === 'string' && ITEMS[k] && ITEMS[k].s === s && fits(k, type)) out[s] = k;
  }
  return out;
}

/* ─── 그리기 ─── */
const HAT = { plant: -30, dog: -34, cat: -33, animal: -34, bug: -28, monster: -34 };
const NECK = { plant: 22, dog: 36, cat: 36, animal: 37, bug: 30, monster: 30 };
const ink = '#3A2E2A';

/** 몸 뒤에 그릴 것 (후광 · 불꽃) */
export function drawBack(look){
  const f = look && look.fx;
  if (f === 'halo') return `<g opacity=".55">${['#FF8A8A', '#FFC56B', '#FFF07A', '#8EE08E', '#7CC7FF', '#B79BFF'].map((c, i) =>
    `<path d="M${30 + i * 6} 150 A${70 - i * 6} ${70 - i * 6} 0 0 1 ${170 - i * 6} 150" stroke="${c}" stroke-width="6" fill="none"/>`).join('')}</g>`;
  if (f === 'fire') return `<g opacity=".8"><path d="M50 176 C40 130 62 120 58 92 C76 110 74 78 92 60 C92 84 108 86 104 56 C126 78 124 98 132 92 C134 112 156 118 150 176Z" fill="#FF9A3C" opacity=".55"><animate attributeName="opacity" values=".45;.7;.45" dur="1.2s" repeatCount="indefinite"/></path>
    <path d="M64 176 C58 140 76 132 74 112 C88 124 86 104 100 92 C102 110 114 112 112 96 C128 114 128 128 136 124 C138 144 144 150 138 176Z" fill="#FFD25A" opacity=".55"/></g>`;
  return '';
}
/** 몸 위에 그릴 것 — 옷 (얼굴 자리 a = {x, y, s, eyes, type}) */
export function drawWear(look, a){
  if (!look || !a) return '';
  const { x, y, s, type } = a;
  let o = '';
  const n = look.neck, ny = y + (NECK[type] || 32) * s, w = 34 * s;
  if (n === 'scarf') o += `<path d="M${x - w} ${ny - 4 * s} q${w} ${14 * s} ${w * 2} 0 l0 ${9 * s} q${-w} ${14 * s} ${-w * 2} 0z" fill="#E5484D" stroke="${ink}" stroke-width="1.5"/>
    <path d="M${x + w * 0.45} ${ny + 6 * s} l${4 * s} ${22 * s} l${10 * s} ${-2 * s} l${-4 * s} ${-22 * s}z" fill="#E5484D" stroke="${ink}" stroke-width="1.5"/>
    <path d="M${x - w * 0.6} ${ny + 2 * s} l${w * 1.2} 0" stroke="#fff" stroke-width="${2.5 * s}" stroke-dasharray="${4 * s} ${4 * s}" opacity=".8"/>`;
  if (n === 'bowtie') o += `<path d="M${x} ${ny} l${-16 * s} ${-9 * s} l0 ${18 * s}z M${x} ${ny} l${16 * s} ${-9 * s} l0 ${18 * s}z" fill="#7C5CFF" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="${x}" cy="${ny}" r="${4.5 * s}" fill="#5B3FE0" stroke="${ink}" stroke-width="1.4"/>`;
  if (n === 'bell') o += `<path d="M${x - w * 0.8} ${ny - 6 * s} q${w * 0.8} ${12 * s} ${w * 1.6} 0" stroke="#E5484D" stroke-width="${4 * s}" fill="none" stroke-linecap="round"/><circle cx="${x}" cy="${ny + 6 * s}" r="${7 * s}" fill="#F5C542" stroke="#B88A1C" stroke-width="1.5"/><path d="M${x - 3 * s} ${ny + 8 * s} h${6 * s}" stroke="#8A6A1C" stroke-width="1.5"/>`;
  if (n === 'pearls') o += Array.from({ length: 9 }, (_, i) => { const t = i / 8, px = x - w * 0.85 + w * 1.7 * t, py = ny - 7 * s + 16 * s * 2 * t * (1 - t);
      return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${3.6 * s}" fill="#FFF8EC" stroke="#C9B79A" stroke-width="1"/>`; }).join('');

  const e = look.eyes, gap = 13 * s, r = 8.5 * s;
  if (e === 'glasses') o += `<circle cx="${x - gap}" cy="${y}" r="${r}" fill="#BFE6FF" fill-opacity=".25" stroke="${ink}" stroke-width="${2.2 * s}"/><circle cx="${x + gap}" cy="${y}" r="${r}" fill="#BFE6FF" fill-opacity=".25" stroke="${ink}" stroke-width="${2.2 * s}"/><path d="M${x - gap + r} ${y} q${gap - r} ${-4 * s} ${(gap - r) * 2} 0" stroke="${ink}" stroke-width="${2 * s}" fill="none"/>`;
  if (e === 'shades') o += `<path d="M${x - gap - r - 2 * s} ${y - 5 * s} h${(gap + r + 2 * s) * 2} l${-2 * s} ${5 * s} q${-2 * s} ${8 * s} ${-9 * s} ${8 * s} h${-4 * s} q${-6 * s} 0 ${-7 * s} ${-7 * s} h${-2 * s} q${-1 * s} ${7 * s} ${-7 * s} ${7 * s} h${-4 * s} q${-7 * s} 0 ${-9 * s} ${-8 * s}z" fill="#2B2B3A" stroke="${ink}" stroke-width="1.2"/><path d="M${x - gap - 2 * s} ${y - 2 * s} l${4 * s} ${-1.5 * s}" stroke="#fff" stroke-width="${1.5 * s}" opacity=".6"/>`;

  const h = look.head, hy = y + (HAT[type] || -32) * s;
  if (h === 'ribbon') o += `<g transform="translate(${x + 16 * s} ${hy + 4 * s}) scale(${s})"><path d="M0 0 l-14 -9 l0 18z M0 0 l14 -9 l0 18z" fill="#FF7EB3" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round"/><circle r="4.5" fill="#F25596" stroke="${ink}" stroke-width="1.4"/></g>`;
  if (h === 'crown') o += `<g transform="translate(${x} ${hy + 3 * s}) scale(${s})"><path d="M-17 0 l0 -15 l8.5 8 l8.5 -13 l8.5 13 l8.5 -8 l0 15z" fill="#F5C542" stroke="#B88A1C" stroke-width="1.6" stroke-linejoin="round"/><circle cy="-6" r="2.8" fill="#E5484D"/></g>`;
  if (h === 'flower') o += `<g transform="translate(${x} ${hy + 4 * s}) scale(${s})">${[-24, -12, 0, 12, 24].map((dx, i) => `<g transform="translate(${dx} ${Math.abs(dx) * 0.22})">${[0, 72, 144, 216, 288].map(a => `<circle cx="${(4 * Math.cos(a * Math.PI / 180)).toFixed(1)}" cy="${(4 * Math.sin(a * Math.PI / 180)).toFixed(1)}" r="3.6" fill="${['#FF9EC4', '#FFD45A', '#B9A2FF', '#FFD45A', '#FF9EC4'][i]}"/>`).join('')}<circle r="2.4" fill="#fff"/></g>`).join('')}</g>`;
  if (h === 'leaf') o += `<g transform="translate(${x} ${hy + 4 * s}) scale(${s})"><path d="M-22 0 q22 -30 44 0z" fill="#6CC26B" stroke="${ink}" stroke-width="1.6"/><path d="M0 -12 q2 -10 10 -14" stroke="#4E8F3A" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M-22 0 h44" stroke="#4E8F3A" stroke-width="3" stroke-linecap="round"/></g>`;
  if (h === 'cap') o += `<g transform="translate(${x} ${hy + 6 * s}) scale(${s})"><path d="M-24 0 q0 -26 24 -26 q24 0 24 26z" fill="#3E7BFA" stroke="${ink}" stroke-width="1.6"/><path d="M4 0 q22 -4 34 4 q-14 4 -34 0z" fill="#2E62D6" stroke="${ink}" stroke-width="1.6"/><circle cy="-26" r="3" fill="#fff" stroke="${ink}" stroke-width="1"/></g>`;
  if (h === 'witch') o += `<g transform="translate(${x} ${hy + 6 * s}) scale(${s})"><path d="M-30 0 q30 -8 60 0 q-30 8 -60 0z" fill="#5B3FA0" stroke="${ink}" stroke-width="1.6"/><path d="M-16 -2 l12 -40 q6 -6 12 2 l-4 6 l12 32z" fill="#6E4FC0" stroke="${ink}" stroke-width="1.6" stroke-linejoin="round"/><path d="M-15 -6 h31" stroke="#F5C542" stroke-width="4"/></g>`;
  return o;
}
/** 맨 위에 그릴 것 — 둘레의 효과 (SVG 움직임으로 살짝 반짝인다) */
export function drawFx(look){
  const f = look && look.fx;
  if (!f) return '';
  const tw = (d, i) => `<animate attributeName="opacity" values="1;.25;1" dur="${d}s" begin="${(i * 0.37).toFixed(2)}s" repeatCount="indefinite"/>`;
  const rise = (i, dy = 26) => `<animateTransform attributeName="transform" type="translate" values="0 0;0 -${dy}" dur="${2.4 + (i % 3) * 0.5}s" begin="${(i * 0.4).toFixed(1)}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;0" dur="${2.4 + (i % 3) * 0.5}s" begin="${(i * 0.4).toFixed(1)}s" repeatCount="indefinite"/>`;
  const spots = [[34, 70], [162, 62], [24, 128], [176, 120], [60, 34], [140, 30], [46, 160], [158, 158]];
  if (f === 'sparkle') return spots.map(([x, y], i) => `<path d="M${x} ${y - 7} Q${x + 1.4} ${y - 1.4} ${x + 7} ${y} Q${x + 1.4} ${y + 1.4} ${x} ${y + 7} Q${x - 1.4} ${y + 1.4} ${x - 7} ${y} Q${x - 1.4} ${y - 1.4} ${x} ${y - 7}Z" fill="#FFE27A">${tw(1.4, i)}</path>`).join('');
  if (f === 'stars') return spots.map(([x, y], i) => `<path transform="translate(${x} ${y}) scale(${0.5 + (i % 3) * 0.2})" d="M0 -10 L2.9 -4 L9.5 -3.1 L4.7 1.5 L5.9 8.1 L0 5 L-5.9 8.1 L-4.7 1.5 L-9.5 -3.1 L-2.9 -4Z" fill="${['#FFD45A', '#FFB36B', '#B9A2FF'][i % 3]}">${tw(1.8, i)}</path>`).join('');
  if (f === 'hearts') return spots.slice(0, 6).map(([x, y], i) => `<g><path transform="translate(${x} ${y + 20}) scale(.9)" d="M0 4 C-10 -4 -6 -12 0 -7 C6 -12 10 -4 0 4Z" fill="#FF6F91"/>${rise(i)}</g>`).join('');
  if (f === 'bubbles') return spots.map(([x, y], i) => `<g><circle cx="${x}" cy="${y + 20}" r="${4 + (i % 3) * 2}" fill="#BFE6FF" fill-opacity=".35" stroke="#7CC7FF" stroke-width="1.4"/><circle cx="${x - 1.5}" cy="${y + 18}" r="1.4" fill="#fff"/>${rise(i, 34)}</g>`).join('');
  if (f === 'petals') return spots.map(([x, y], i) => `<g><path transform="translate(${x} ${y}) rotate(${i * 47})" d="M0 0 q5 -5 10 0 q-5 5 -10 0z" fill="${['#FF9EC4', '#FFC2D9'][i % 2]}"/><animateTransform attributeName="transform" type="translate" values="0 0;10 18" dur="${2.6 + (i % 3) * 0.4}s" begin="${(i * 0.3).toFixed(1)}s" repeatCount="indefinite"/></g>`).join('');
  if (f === 'snow') return spots.map(([x, y], i) => `<g><g transform="translate(${x} ${y - 12})" stroke="#9CD3FF" stroke-width="1.6" stroke-linecap="round"><path d="M0 -5 V5 M-4.3 -2.5 L4.3 2.5 M-4.3 2.5 L4.3 -2.5"/></g><animateTransform attributeName="transform" type="translate" values="0 0;0 22" dur="${3 + (i % 3) * 0.5}s" begin="${(i * 0.35).toFixed(1)}s" repeatCount="indefinite"/></g>`).join('');
  if (f === 'notes') return spots.slice(0, 6).map(([x, y], i) => `<g><g transform="translate(${x} ${y + 16})" fill="#7C5CFF"><ellipse cx="0" cy="6" rx="4" ry="3"/><path d="M3.5 6 V-8 l7 3" stroke="#7C5CFF" stroke-width="1.8" fill="none"/></g>${rise(i)}</g>`).join('');
  if (f === 'fire') return [[40, 150], [160, 146], [70, 50], [132, 48]].map(([x, y], i) => `<g><circle cx="${x}" cy="${y}" r="3" fill="#FFB347"/>${rise(i, 30)}</g>`).join('');
  if (f === 'halo') return [[50, 60], [150, 58]].map(([x, y], i) => `<path d="M${x} ${y - 6} Q${x + 1} ${y - 1} ${x + 6} ${y} Q${x + 1} ${y + 1} ${x} ${y + 6} Q${x - 1} ${y + 1} ${x - 6} ${y} Q${x - 1} ${y - 1} ${x} ${y - 6}Z" fill="#fff">${tw(1.6, i)}</path>`).join('');
  return '';
}
