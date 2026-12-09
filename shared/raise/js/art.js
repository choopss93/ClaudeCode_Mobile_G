/*
 * 레이즈 — 그림 한 곳. 파일을 받지 않고 SVG 를 코드로 짓는다.
 * drawForm(type, stage, sp, mood) → 200×200 SVG 안쪽 글. 종류마다 함수 하나가 생명체(species.js 의 20가지) 값으로
 * 귀 · 뿔 · 무늬 · 날개 · 꽃을 바꿔 그리고, 모습 1~7 이 오를수록 하나씩 더한다. 바깥에서 0.6~1배로 줄인다. 0 은 알.
 * mood: happy · ok · sad · sleep · sick
 */
import { speciesOf } from './species.js?v=3';
import { drawWear, drawBack, drawFx } from './items.js?v=2';

const G = 176;                       // 땅 높이
const hsl = (h, s, l, a) => a == null ? `hsl(${h|0} ${s}% ${l}%)` : `hsl(${h|0} ${s}% ${l}% / ${a})`;
const ink = '#3B2F4F';                 // 짙은 자두빛 — 검정 대신 (세련되게)
// 발밑 그림자 — svg() 가 몸의 입체 효과 밖으로 꺼내 흐리게 깐다 (data-sh)
const shadow = (rx = 44) => `<ellipse data-sh="1" cx="100" cy="${G}" rx="${rx}" ry="7"/>`;

/* ─── 얼굴 ─── */
function eye(x, y, r, mood, iris){
  if (mood === 'sleep') return `<path d="M${x-r} ${y} q${r} ${r*0.9} ${r*2} 0" stroke="${ink}" stroke-width="${r*0.4}" fill="none" stroke-linecap="round"/>`;
  if (mood === 'happy') return `<path d="M${x-r} ${y+r*0.3} q${r} ${-r*1.4} ${r*2} 0" stroke="${ink}" stroke-width="${r*0.4}" fill="none" stroke-linecap="round"/>`;
  if (mood === 'sick') return `<path d="M${x-r*0.8} ${y-r*0.8} l${r*1.6} ${r*1.6} m0 ${-r*1.6} l${-r*1.6} ${r*1.6}" stroke="${ink}" stroke-width="${r*0.36}" stroke-linecap="round"/>`;
  // 반짝이는 눈 — 짙은 바탕 · 아래쪽 빛 고리(홍채) · 큰 빛 · 작은 빛
  const ir = iris || '#7C6BB8';
  return `<ellipse cx="${x}" cy="${y}" rx="${r*0.86}" ry="${r*1.08}" fill="${ink}"/>` +
    `<ellipse cx="${x}" cy="${y+r*0.42}" rx="${r*0.6}" ry="${r*0.46}" fill="${ir}" opacity="${iris ? .95 : .75}"/>` +
    `<ellipse cx="${x+r*0.24}" cy="${y-r*0.36}" rx="${r*0.34}" ry="${r*0.3}" fill="#fff"/>` +
    `<circle cx="${x-r*0.3}" cy="${y+r*0.42}" r="${r*0.14}" fill="#fff" opacity=".9"/>`;
}
function mouth(x, y, w, mood){
  if (mood === 'sad' || mood === 'sick') return `<path d="M${x-w} ${y+w*0.5} q${w} ${-w*0.9} ${w*2} 0" stroke="${ink}" stroke-width="${w*0.35}" fill="none" stroke-linecap="round"/>`;
  if (mood === 'sleep') return `<ellipse cx="${x}" cy="${y+w*0.2}" rx="${w*0.35}" ry="${w*0.3}" fill="${ink}"/>`;
  if (mood === 'happy') return `<path d="M${x-w} ${y-w*0.2} q${w} ${w*1.6} ${w*2} 0 z" fill="#B54A6E"/><path d="M${x-w*0.5} ${y+w*0.55} q${w*0.5} ${w*0.35} ${w} 0" fill="#F48FB1"/>`;
  return `<path d="M${x-w*0.8} ${y} q${w*0.8} ${w*0.8} ${w*1.6} 0" stroke="${ink}" stroke-width="${w*0.35}" fill="none" stroke-linecap="round"/>`;
}
let anchor = null;                   // 마지막으로 그린 얼굴 자리 — 옷을 입힐 자리 (items.js)
function face(x, y, s, mood, eyes = 2, mdy = 10, iris = null){
  anchor = { x, y, s, eyes };
  const r = 5 * s, gap = 13 * s;
  let o = '';
  if (eyes === 1) o += eye(x, y, r * 1.4, mood, iris);
  else if (eyes === 3) o += eye(x - gap * 1.1, y + 2*s, r, mood, iris) + eye(x, y - 6*s, r, mood, iris) + eye(x + gap * 1.1, y + 2*s, r, mood, iris);
  else o += eye(x - gap, y, r, mood, iris) + eye(x + gap, y, r, mood, iris);
  o += `<ellipse data-blush="1" cx="${x - gap*1.55}" cy="${y + 8*s}" rx="${6*s}" ry="${3.6*s}" fill="#FF9EBB" opacity=".5"/>`;
  o += `<ellipse data-blush="1" cx="${x + gap*1.55}" cy="${y + 8*s}" rx="${6*s}" ry="${3.6*s}" fill="#FF9EBB" opacity=".5"/>`;
  o += mouth(x, y + mdy*s, 4*s, mood);
  return o;
}
const sparkle = (x, y, r, c = '#FFE27A') =>
  `<path d="M${x} ${y-r} Q${x+r*0.2} ${y-r*0.2} ${x+r} ${y} Q${x+r*0.2} ${y+r*0.2} ${x} ${y+r} Q${x-r*0.2} ${y+r*0.2} ${x-r} ${y} Q${x-r*0.2} ${y-r*0.2} ${x} ${y-r}Z" fill="${c}"/>`;
const crown = (x, y, w, c = '#F5C542') =>
  `<path d="M${x-w} ${y} l0 ${-w*0.9} l${w*0.5} ${w*0.5} l${w*0.5} ${-w*0.8} l${w*0.5} ${w*0.8} l${w*0.5} ${-w*0.5} l0 ${w*0.9}z" fill="${c}" stroke="#B88A1C" stroke-width="1.5" stroke-linejoin="round"/>` +
  `<circle cx="${x}" cy="${y - w*0.35}" r="${w*0.16}" fill="#E5484D"/>`;
const aura = (x, y, r, c) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity=".2"/><circle cx="${x}" cy="${y}" r="${r*0.78}" fill="${c}" opacity=".18"/>`;
const stroke = '#00000033';

/* ─── 알 ─── */
const EGG = {
  plant:   { base: [100, 45, 82], spot: [110, 45, 60] },
  dog:     { base: [35, 70, 85],  spot: [25, 50, 60] },
  cat:     { base: [20, 80, 86],  spot: [20, 60, 70] },
  animal:  { base: [28, 45, 80],  spot: [30, 30, 95] },
  bug:     { base: [70, 60, 80],  spot: [140, 45, 55] },
  monster: { base: [280, 50, 80], spot: [300, 60, 60] },
};
const leafPath = (x, y, len, ang, c, shape = 'point') => {
  const w = shape === 'round' ? 0.6 : shape === 'grass' ? 0.18 : shape === 'big' ? 0.7 : 0.45;
  if (shape === 'heart') return `<g transform="rotate(${ang} ${x} ${y})"><path d="M${x} ${y} C${x - len*0.6} ${y - len*0.5} ${x - len*0.5} ${y - len*1.1} ${x} ${y - len*0.8} C${x + len*0.5} ${y - len*1.1} ${x + len*0.6} ${y - len*0.5} ${x} ${y}Z" fill="${c}" stroke="${stroke}" stroke-width="1"/></g>`;
  return `<path transform="rotate(${ang} ${x} ${y})" d="M${x} ${y} q${len*w} ${-len*0.35} 0 ${-len} q${-len*w} ${len*0.35} 0 ${len}z" fill="${c}" stroke="${stroke}" stroke-width="1"/>`;
};
export function drawEgg(type, crack = 0, mood = 'ok'){
  const e = EGG[type] || EGG.plant;
  let o = shadow(40);
  o += `<path d="M100 60 C140 60 150 130 146 145 C140 170 120 178 100 178 C80 178 60 170 54 145 C50 130 60 60 100 60Z" fill="${hsl(...e.base)}" stroke="${hsl(e.base[0], e.base[1], e.base[2] - 22)}" stroke-width="2.5"/>`;
  const sp = hsl(...e.spot);
  if (type === 'plant') o += leafPath(86, 112, 22, -30, sp) + leafPath(114, 140, 18, 40, sp);
  else if (type === 'dog') o += `<circle cx="80" cy="105" r="9" fill="${sp}"/><circle cx="120" cy="138" r="12" fill="${sp}"/><circle cx="96" cy="155" r="6" fill="${sp}"/>`;
  else if (type === 'cat') o += `<path d="M64 120 q36 -14 72 0 M60 142 q40 -14 80 0" stroke="${sp}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
  else if (type === 'animal') o += `<circle cx="84" cy="100" r="5" fill="${sp}"/><circle cx="112" cy="116" r="6" fill="${sp}"/><circle cx="88" cy="140" r="7" fill="${sp}"/><circle cx="120" cy="155" r="5" fill="${sp}"/>`;
  else if (type === 'bug') o += `<path d="M60 118 h80 M58 138 h84 M64 158 h72" stroke="${sp}" stroke-width="5" stroke-dasharray="7 6" stroke-linecap="round"/>`;
  else o += `<path d="M70 118 l10 -12 l10 12 l10 -12 l10 12 l10 -12 l10 12" stroke="${sp}" stroke-width="5" fill="none" stroke-linejoin="round"/><circle cx="100" cy="148" r="10" fill="${sp}"/>`;
  if (crack > 0.35) o += `<path d="M78 98 l10 8 l-4 9 l12 6" stroke="${ink}" stroke-width="2.4" fill="none" stroke-linejoin="round"/>`;
  if (crack > 0.7) o += `<path d="M124 90 l-8 10 l7 6 l-6 10" stroke="${ink}" stroke-width="2.4" fill="none" stroke-linejoin="round"/>`;
  if (mood === 'happy') o += sparkle(150, 70, 7) + sparkle(50, 92, 5);
  return o;
}

/* ─── 식물 ─── */
function bloom(kind, x, y, r, petal, center){
  if (kind === 'tulip') return `<path d="M${x-r} ${y-r*0.2} L${x-r*0.9} ${y-r*1.3} L${x-r*0.35} ${y-r*0.7} L${x} ${y-r*1.5} L${x+r*0.35} ${y-r*0.7} L${x+r*0.9} ${y-r*1.3} L${x+r} ${y-r*0.2} Q${x+r} ${y+r*0.9} ${x} ${y+r*0.9} Q${x-r} ${y+r*0.9} ${x-r} ${y-r*0.2}Z" fill="${petal}" stroke="${stroke}" stroke-width="1.2"/>`;
  if (kind === 'rose') return `<circle cx="${x}" cy="${y}" r="${r*1.1}" fill="${petal}" stroke="${stroke}"/><path d="M${x-r*0.7} ${y} a${r*0.7} ${r*0.7} 0 1 1 ${r*1.2} ${r*0.3} M${x-r*0.3} ${y+r*0.1} a${r*0.35} ${r*0.35} 0 1 1 ${r*0.5} 0" stroke="${center}" stroke-width="${r*0.22}" fill="none" stroke-linecap="round"/>`;
  if (kind === 'bell'){ let o = ''; for (let i = -1; i <= 1; i++) o += `<path d="M${x + i*r*1.3 - r*0.55} ${y + Math.abs(i)*r*0.6} q0 ${-r*0.9} ${r*0.55} ${-r*0.9} q${r*0.55} 0 ${r*0.55} ${r*0.9} l${-r*0.2} ${-r*0.15} l${-r*0.17} ${r*0.15} l${-r*0.18} ${-r*0.15} l${-r*0.18} ${r*0.15}z" fill="${petal}" stroke="${center}" stroke-width="1.2"/>`; return o; }
  if (kind === 'lotus'){ let o = ''; for (const a of [-50, -25, 0, 25, 50]) o += `<path transform="rotate(${a} ${x} ${y + r*0.6})" d="M${x} ${y + r*0.6} q${r*0.55} ${-r*0.9} 0 ${-r*1.8} q${-r*0.55} ${r*0.9} 0 ${r*1.8}z" fill="${petal}" stroke="${stroke}"/>`; return o + `<circle cx="${x}" cy="${y + r*0.3}" r="${r*0.35}" fill="${center}"/>`; }
  const n = kind === 'sun' ? 12 : 5, pr = kind === 'sun' ? r*0.45 : r*0.75, d = kind === 'sun' ? r*1.15 : r;
  let o = '';
  for (let i = 0; i < n; i++){ const a = i * (360 / n) * Math.PI / 180; o += `<ellipse cx="${x + Math.cos(a)*d}" cy="${y + Math.sin(a)*d}" rx="${pr}" ry="${kind === 'sun' ? pr*0.6 : pr}" transform="rotate(${i*360/n} ${x + Math.cos(a)*d} ${y + Math.sin(a)*d})" fill="${petal}" stroke="${stroke}" stroke-width=".8"/>`; }
  return o + `<circle cx="${x}" cy="${y}" r="${kind === 'sun' ? r*0.8 : r*0.6}" fill="${center}"/>`;
}
function plant(s, P, mood){
  const dark = '#3E7E46';
  let o = '';
  if (s >= 7) o += aura(100, 70, 72, P.petal);
  const top = s >= 3 ? 62 - (s - 3) * 4 : 82;
  if (P.flower === 'cactus'){
    // 선인장 · 다육이 — 줄기 대신 통통한 기둥, 가지가 는다
    const h = 18 + s * 7, c = P.leafC;
    if (s >= 3) o += `<path d="M84 ${104 - h*0.5} h-12 a7 7 0 0 1 -7 -7 v-${8 + s*2} a6 6 0 0 1 12 0 v${6 + s}" fill="${c}" stroke="${dark}" stroke-width="2"/>`;
    if (s >= 5) o += `<path d="M116 ${104 - h*0.65} h12 a7 7 0 0 0 7 -7 v-${6 + s*2} a6 6 0 0 0 -12 0 v${5 + s}" fill="${c}" stroke="${dark}" stroke-width="2"/>`;
    o += `<rect x="82" y="${104 - h}" width="36" height="${h + 4}" rx="18" fill="${c}" stroke="${dark}" stroke-width="2.2"/>`;
    for (let i = 0; i < 2 + s; i++) o += `<path d="M${88 + (i % 3) * 12} ${104 - h + 10 + (i * 9) % (h - 6)} l-3 -3 m3 3 l3 -3" stroke="#F8F4E0" stroke-width="1.4"/>`;
    if (s >= 4) o += bloom('daisy', 100, 104 - h - 2, 5 + (s - 4) * 1.6, P.petal, P.center);
    if (s >= 7) o += bloom('daisy', 71, 104 - h*0.5 - 18 - s*2, 5, P.petal, P.center);
  } else {
    if (s >= 3) o += `<path d="M100 100 C96 ${top+20} 104 ${top+10} 100 ${top}" stroke="${dark}" stroke-width="${3 + s*0.6}" fill="none" stroke-linecap="round"/>`;
    const L = (x, y, len, a, k) => leafPath(x, y, len, a, k, P.leaf);
    const lc = P.leafC;
    o += L(100, 96, 26 + s*3, -35, lc) + L(100, 96, 26 + s*3, 35, lc);
    if (P.leaf === 'grass' && s >= 2) o += L(100, 96, 30 + s*3, -12, lc) + L(100, 96, 30 + s*3, 14, lc);
    if (s >= 2) o += L(100, top + 18, 22, -70, lc) + L(100, top + 18, 22, 70, lc);
    if (s >= 6) o += L(100, top + 8, 20, -110, lc) + L(100, top + 8, 20, 110, lc);
    if (s === 4) o += `<path d="M100 ${top-22} C112 ${top-12} 110 ${top} 100 ${top} C90 ${top} 88 ${top-12} 100 ${top-22}Z" fill="${P.petal}" stroke="${dark}" stroke-width="1.5"/>`;
    if (s >= 5){
      if (P.flower === 'berry'){
        o += bloom('daisy', 100, top - 6, 7, P.petal, '#FFD447');
        for (const [x, y] of [[74, top + 26], [126, top + 26], [88, top + 40]].slice(0, s - 4)) o += `<circle cx="${x}" cy="${y}" r="7" fill="${P.center}" stroke="${stroke}"/><path d="M${x-3} ${y-6} l3 2 l3 -2" stroke="${dark}" stroke-width="2" fill="none"/>`;
      } else o += bloom(P.flower, 100, top - 6, 8 + (s - 5) * 2.2, P.petal, P.center);
    }
    if (s >= 6 && P.flower !== 'berry') o += `<circle cx="66" cy="${top+30}" r="5" fill="${P.petal}" stroke="${stroke}"/><circle cx="134" cy="${top+30}" r="5" fill="${P.petal}" stroke="${stroke}"/>`;
    if (s >= 7) o += bloom(P.flower === 'berry' ? 'daisy' : P.flower, 60, top + 6, 7, P.petal, P.center) + bloom(P.flower === 'berry' ? 'daisy' : P.flower, 140, top + 6, 7, P.petal, P.center);
  }
  if (s >= 7) o += sparkle(46, 52, 7) + sparkle(156, 40, 6) + sparkle(150, 90, 4);
  o += shadow(44);
  o += `<path d="M62 104 h76 l-8 70 h-60z" fill="${P.pot}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>`;
  o += `<rect x="58" y="98" width="84" height="14" rx="6" fill="${P.pot}" stroke="${stroke}" stroke-width="2.5"/>`;
  o += `<rect x="58" y="98" width="84" height="14" rx="6" fill="#fff" opacity=".18"/>`;
  o += `<ellipse cx="100" cy="101" rx="36" ry="5" fill="#8A6A4A"/>`;
  if (s >= 4) o += `<path d="M70 158 h60" stroke="${P.petal}" stroke-width="5" stroke-linecap="round"/>`;
  o += face(100, 134, 1, mood);
  return o;
}

/* ─── 강아지 ─── */
function dog(s, D, mood){
  const { fur, dark, belly } = D;
  let o = '';
  if (s >= 7) o += aura(100, 110, 80, '#FFD447');
  if (s >= 6) o += `<path d="M58 118 C20 100 18 150 54 146" fill="#CFE6FF" stroke="#8AB0DD" stroke-width="2"/><path d="M142 118 C180 100 182 150 146 146" fill="#CFE6FF" stroke="#8AB0DD" stroke-width="2"/>`;
  if (s >= 3){
    if (D.tail === 'curl') o += `<path d="M134 140 q26 -2 18 -24 q-10 -8 -16 4" stroke="${fur}" stroke-width="${9 + s}" fill="none" stroke-linecap="round"/>`;
    else if (D.tail === 'fluff') o += `<ellipse cx="146" cy="${130 - s}" rx="${10 + s}" ry="${16 + s*1.5}" transform="rotate(30 146 130)" fill="${fur}" stroke="${dark}" stroke-width="2"/>`;
    else o += `<path d="M138 150 q24 -6 20 -${18 + s*2}" stroke="${fur}" stroke-width="${8 + s}" fill="none" stroke-linecap="round"/>`;
  }
  o += shadow(46);
  if (s >= 2) for (const x of [72, 88, 112, 128]) o += `<rect x="${x-7}" y="150" width="14" height="26" rx="7" fill="${fur}" stroke="${dark}" stroke-width="2"/>`;
  o += `<ellipse cx="100" cy="${s >= 2 ? 145 : 150}" rx="${s >= 2 ? 44 : 48}" ry="${s >= 2 ? 26 : 28}" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  if (D.pattern === 3) o += `<path d="M66 136 q34 -22 68 0 q-34 -8 -68 0z" fill="${dark}" opacity=".8"/>`;
  o += `<ellipse cx="100" cy="152" rx="22" ry="14" fill="${belly}"/>`;
  if (D.pattern === 1) o += `<circle cx="132" cy="138" r="7" fill="${dark}" opacity=".7"/><circle cx="74" cy="148" r="5" fill="${dark}" opacity=".7"/><circle cx="122" cy="156" r="4" fill="${dark}" opacity=".7"/>`;
  // 귀 (머리 뒤)
  if (D.ears === 'point') o += `<path d="M66 92 L70 ${58 - s} L92 76Z M134 92 L130 ${58 - s} L108 76Z" fill="${fur}" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/><path d="M72 84 L73 ${66 - s} L86 78Z M128 84 L127 ${66 - s} L114 78Z" fill="#FFB3C1"/>`;
  if (D.ears === 'round') o += `<circle cx="70" cy="76" r="${12 + s*0.6}" fill="${dark}"/><circle cx="130" cy="76" r="${12 + s*0.6}" fill="${dark}"/>`;
  o += `<circle cx="100" cy="104" r="38" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  if (D.pattern === 2) o += `<ellipse cx="86" cy="98" rx="13" ry="12" fill="${dark}" opacity=".75"/>`;
  if (D.pattern === 1 && s >= 3) o += `<circle cx="118" cy="84" r="5" fill="${dark}" opacity=".7"/>`;
  if (D.ears === 'flop' || D.ears === 'long'){
    const ear = (D.ears === 'long' ? 30 : 20) + s * 2.5, w = D.ears === 'long' ? 12 : 16;
    o += `<path d="M68 86 C${68 - w} 88 ${66 - w} ${92 + ear} 62 ${96 + ear*0.8} C70 ${96 + ear*0.6} 74 100 72 88Z" fill="${dark}"/>`;
    o += `<path d="M132 86 C${132 + w} 88 ${134 + w} ${92 + ear} 138 ${96 + ear*0.8} C130 ${96 + ear*0.6} 126 100 128 88Z" fill="${dark}"/>`;
  }
  o += `<ellipse cx="100" cy="117" rx="15" ry="11" fill="${belly}"/><ellipse cx="100" cy="110" rx="5" ry="4" fill="${ink}"/>`;
  o += face(100, 98, 0.95, mood, 2, 18);
  if (s >= 4) o += `<path d="M70 132 q30 14 60 0" stroke="${D.scarf}" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="100" cy="140" r="5" fill="#F5C542"/>`;
  if (s >= 7) o += crown(100, 68, 18) + sparkle(40, 70, 7) + sparkle(162, 80, 6);
  return o;
}

/* ─── 고양이 ─── */
function cat(s, C, mood){
  const { fur, dark, belly } = C;
  const pt = C.pattern;
  const patchA = pt === 2 ? '#F2A04A' : dark;
  let o = '';
  if (s >= 6) o += `<path d="M160 30 a18 18 0 1 0 14 30 a14 14 0 1 1 -14 -30z" fill="#FFE9A0" stroke="#E0B94A" stroke-width="1.5"/>`;
  if (s >= 7) o += aura(100, 110, 80, '#B48CF0');
  const tails = s >= 7 ? 3 : s >= 5 ? 2 : s >= 2 ? 1 : 0;
  const tailC = pt === 4 ? dark : fur;
  for (let i = 0; i < tails; i++){
    const dx = (i - (tails - 1) / 2) * 18;
    const d = `M132 152 C160 150 ${160 + dx} 120 ${150 + dx} ${96 - i*4}`;
    o += `<path d="${d}" stroke="${dark}" stroke-width="12" fill="none" stroke-linecap="round"/><path d="${d}" stroke="${tailC}" stroke-width="8" fill="none" stroke-linecap="round"/>`;
    if (pt === 1) o += `<path d="${d}" stroke="${dark}" stroke-width="8" fill="none" stroke-dasharray="5 9" opacity=".7"/>`;
  }
  o += shadow(44);
  if (s >= 2) for (const x of [76, 92, 108, 124]) o += `<rect x="${x-6}" y="154" width="12" height="22" rx="6" fill="${pt === 3 || pt === 4 ? (pt === 3 ? belly : dark) : fur}" stroke="${dark}" stroke-width="2"/>`;
  o += `<ellipse cx="100" cy="148" rx="40" ry="26" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  if (pt === 1) o += `<path d="M76 132 q4 10 0 20 M92 126 q4 10 0 22 M110 126 q-4 10 0 22 M124 132 q-4 10 0 20" stroke="${dark}" stroke-width="4" fill="none" stroke-linecap="round" opacity=".7"/>`;
  if (pt === 2) o += `<ellipse cx="80" cy="140" rx="12" ry="9" fill="${patchA}"/><ellipse cx="122" cy="150" rx="11" ry="9" fill="#3A3A42"/>`;
  o += `<ellipse cx="100" cy="154" rx="${pt === 3 ? 26 : 20}" ry="${pt === 3 ? 18 : 14}" fill="${belly}"/>`;
  // 귀
  const earC = pt === 4 ? dark : fur;
  if (C.ears === 'fold') o += `<path d="M66 82 q4 -18 22 -10 q-8 4 -10 14z M134 82 q-4 -18 -22 -10 q8 4 10 14z" fill="${earC}" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/>`;
  else {
    const t = C.ears === 'short' ? 64 : 56 - s;
    o += `<path d="M66 92 L70 ${t} L90 74Z" fill="${earC}" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/><path d="M134 92 L130 ${t} L110 74Z" fill="${earC}" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/>`;
    o += `<path d="M71 82 L72 ${t + 8} L84 76Z" fill="#FFB3C1"/><path d="M129 82 L128 ${t + 8} L116 76Z" fill="#FFB3C1"/>`;
  }
  o += `<ellipse cx="100" cy="104" rx="40" ry="34" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  if (pt === 2) o += `<path d="M64 100 q4 -26 26 -30 q-6 18 -26 30z" fill="${patchA}"/><path d="M136 96 q-6 -20 -20 -24 q2 14 20 24z" fill="#3A3A42"/>`;
  if (pt === 3) o += `<path d="M84 112 q16 -14 32 0 q4 14 -16 18 q-20 -4 -16 -18z" fill="${belly}"/>`;
  if (pt === 4) o += `<ellipse cx="100" cy="110" rx="20" ry="15" fill="${dark}" opacity=".75"/>`;
  if (pt === 1 || s >= 3) o += `<path d="M92 72 l2 10 M100 71 l0 11 M108 72 l-2 10" stroke="${dark}" stroke-width="3" stroke-linecap="round"/>`;
  o += `<path d="M60 108 h-14 M60 114 l-13 4 M140 108 h14 M140 114 l13 4" stroke="${dark}" stroke-width="1.6" stroke-linecap="round"/>`;
  o += `<path d="M96 110 h8 l-4 4z" fill="#FF8FA3"/>`;
  o += face(100, 100, 0.95, mood, 2, 16, C.iris);
  if (s >= 3) o += `<circle cx="100" cy="134" r="6" fill="#F5C542" stroke="#B88A1C" stroke-width="1.5"/>`;
  if (s >= 4) o += `<path d="M118 76 l14 -10 l2 16z M118 76 l-2 -16 l14 6z" fill="#FF8FA3" stroke="#D86A84" stroke-width="1.2"/>`;
  if (s >= 7) o += crown(82, 72, 13, '#E8EEFF') + sparkle(40, 60, 7, '#DDE6FF') + sparkle(30, 110, 5, '#DDE6FF');
  return o;
}

/* ─── 동물 ─── */
function animal(s, A, mood){
  const { fur, dark, belly } = A, horn = '#E8D2B0';
  let o = '';
  if (s >= 7) o += aura(100, 90, 82, '#9CE07A');
  const legH = s >= 2 ? 14 + s * 2 : 0;
  const by = G - legH - 22, hy = by - 38;
  // 꼬리
  if (A.tail === 'fox') o += `<path d="M132 ${by} q34 -4 30 -${24 + s*2} q-10 18 -30 14z" fill="${fur}" stroke="${dark}" stroke-width="2"/><path d="M158 ${by - 20 - s*2} q4 -4 4 -10 q-6 6 -10 6z" fill="#FFFFFF"/>`;
  if (A.tail === 'squirrel') o += `<path d="M128 ${by + 6} C170 ${by} 170 ${by - 60} 140 ${by - 64} C150 ${by - 40} 140 ${by - 18} 126 ${by - 8}Z" fill="${fur}" stroke="${dark}" stroke-width="2"/>`;
  // 뿔
  const antler = side => {
    const x = 100 + side * 20, k = side;
    let a = `<path d="M${x} ${hy - 14} l${k*6} -${10 + s*4}" stroke="${horn}" stroke-width="5" stroke-linecap="round"/>`;
    if (s >= 4) a += `<path d="M${x + k*3} ${hy - 22} l${k*12} -8" stroke="${horn}" stroke-width="4" stroke-linecap="round"/>`;
    if (s >= 5) a += `<path d="M${x + k*5} ${hy - 28 - s*2} l${k*14} -10" stroke="${horn}" stroke-width="4" stroke-linecap="round"/>`;
    if (s >= 6) a += `<circle cx="${x + k*20}" cy="${hy - 32 - s*2}" r="4.5" fill="#FF9AC0"/>`;
    return a;
  };
  if (A.horn === 'antler' && s >= 3) o += antler(-1) + antler(1);
  // 귀 (머리 뒤)
  const e = A.ears;
  if (e === 'bunny') for (const k of [-1, 1]) o += `<ellipse cx="${100 + k*14}" cy="${hy - 30 - s*2}" rx="10" ry="${24 + s*2}" transform="rotate(${k*10} ${100 + k*14} ${hy - 10})" fill="${fur}" stroke="${dark}" stroke-width="2"/><ellipse cx="${100 + k*14}" cy="${hy - 28 - s*2}" rx="5" ry="${17 + s*2}" transform="rotate(${k*10} ${100 + k*14} ${hy - 10})" fill="#FFC4D4"/>`;
  if (e === 'bear' || e === 'panda') for (const k of [-1, 1]) o += `<circle cx="${100 + k*24}" cy="${hy - 22}" r="11" fill="${e === 'panda' ? dark : fur}" stroke="${dark}" stroke-width="2"/>`;
  if (e === 'koala' || e === 'mouse') for (const k of [-1, 1]) o += `<circle cx="${100 + k*30}" cy="${hy - 14}" r="${e === 'koala' ? 17 : 15}" fill="${fur}" stroke="${dark}" stroke-width="2"/><circle cx="${100 + k*30}" cy="${hy - 14}" r="${e === 'koala' ? 9 : 9}" fill="${e === 'koala' ? '#F2F2F4' : '#FFC4D4'}"/>`;
  if (e === 'fox') for (const k of [-1, 1]) o += `<path d="M${100 + k*30} ${hy - 4} L${100 + k*28} ${hy - 40 - s} L${100 + k*8} ${hy - 22}Z" fill="${fur}" stroke="${dark}" stroke-width="2" stroke-linejoin="round"/><path d="M${100 + k*26} ${hy - 10} L${100 + k*26} ${hy - 32 - s} L${100 + k*13} ${hy - 20}Z" fill="${dark}" opacity=".6"/>`;
  if (e === 'deer' || e === 'sheep') for (const k of [-1, 1]) o += `<ellipse cx="${100 + k*30}" cy="${hy - 6}" rx="16" ry="8" transform="rotate(${k*25} ${100 + k*30} ${hy - 6})" fill="${e === 'sheep' ? dark : fur}" stroke="${dark}" stroke-width="2"/>`;
  if (A.horn === 'goat' && s >= 2) for (const k of [-1, 1]) o += `<path d="M${100 + k*12} ${hy - 20} q${k*20} -${12 + s*2} ${k*24} ${2 + s}" stroke="${horn}" stroke-width="${5 + s*0.6}" fill="none" stroke-linecap="round"/>`;
  if (A.horn === 'small' && s >= 2) for (const k of [-1, 1]) o += `<path d="M${100 + k*14} ${hy - 22} l${k*3} -${6 + s}" stroke="${horn}" stroke-width="6" stroke-linecap="round"/>`;
  if (A.horn === 'uni' && s >= 2) o += `<path d="M94 ${hy - 22} L100 ${hy - 40 - s*5} L106 ${hy - 22}Z" fill="#FFE27A" stroke="#D8A83A" stroke-width="1.5"/><path d="M96 ${hy - 28} l8 -3 M97 ${hy - 36} l6 -2" stroke="#D8A83A" stroke-width="1.2"/>`;
  o += shadow(44);
  if (legH) for (const x of [76, 90, 110, 124]) o += `<rect x="${x-5}" y="${G - legH - 2}" width="10" height="${legH + 2}" rx="5" fill="${e === 'panda' ? dark : fur}" stroke="${dark}" stroke-width="2"/><rect x="${x-5}" y="${G-6}" width="10" height="6" rx="2" fill="${dark}"/>`;
  if (e === 'sheep'){
    for (const [x, y, r] of [[72, -6, 16], [92, -14, 18], [114, -12, 18], [130, -2, 15], [80, 10, 16], [104, 10, 18], [126, 12, 14]]) o += `<circle cx="${x}" cy="${by + y}" r="${r}" fill="${fur}" stroke="${dark}" stroke-width="1.5"/>`;
  } else o += `<ellipse cx="100" cy="${by}" rx="38" ry="24" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  if (e === 'panda') o += `<path d="M70 ${by - 10} q30 -16 60 0 l0 8 q-30 -12 -60 0z" fill="${dark}"/>`;
  if (A.tail === 'puff') o += `<circle cx="138" cy="${by - 6}" r="7" fill="${belly}" stroke="${dark}" stroke-width="1.5"/>`;
  if (A.spots) for (const [x, y] of [[84, -8], [100, -12], [116, -6], [92, 4], [112, 6]].slice(0, s >= 5 ? 5 : 3)) o += `<circle cx="${x}" cy="${by + y}" r="4.5" fill="${A.fur === '#FFFFFF' ? dark : belly}"/>`;
  if (A.name === '황금사자' && s >= 3) o += `<circle cx="100" cy="${hy + 4}" r="${40 + s}" fill="#C8842E"/>`;
  if (e === 'sheep') o += `<ellipse cx="100" cy="${hy + 4}" rx="27" ry="26" fill="${dark}" stroke="${dark}" stroke-width="2.5"/><circle cx="100" cy="${hy - 22}" r="12" fill="${fur}"/>`;
  else o += `<ellipse cx="100" cy="${hy + 4}" rx="32" ry="30" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  if (A.mask) o += e === 'panda'
    ? `<ellipse cx="86" cy="${hy + 2}" rx="9" ry="11" transform="rotate(20 86 ${hy})" fill="${dark}"/><ellipse cx="114" cy="${hy + 2}" rx="9" ry="11" transform="rotate(-20 114 ${hy})" fill="${dark}"/>`
    : `<path d="M70 ${hy} q30 -12 60 0 q-6 12 -16 10 q-14 -8 -28 0 q-10 2 -16 -10z" fill="${dark}"/>`;
  if (e !== 'sheep') o += `<ellipse cx="100" cy="${hy + 20}" rx="16" ry="10" fill="${belly}"/>`;
  o += A.name === '분홍돼지'
    ? `<ellipse cx="100" cy="${hy + 18}" rx="11" ry="8" fill="#F4A0B2" stroke="${dark}" stroke-width="1.5"/><circle cx="96" cy="${hy + 18}" r="2" fill="${ink}"/><circle cx="104" cy="${hy + 18}" r="2" fill="${ink}"/>`
    : `<ellipse cx="100" cy="${hy + 15}" rx="5" ry="3.5" fill="${ink}"/>`;
  o += face(100, hy + 2, 0.85, mood, 2, 22, e === 'panda' || A.mask ? null : null);
  if (A.mask) o = o.replace(/fill="#3A2E2A"\/><circle cx="(\d+\.?\d*)" cy="(-?\d+\.?\d*)" r="([\d.]+)" fill="#fff"/g, 'fill="#FFFFFF"/><circle cx="$1" cy="$2" r="$3" fill="#3A2E2A"');
  if (s >= 7) o += crown(100, hy - 24, 14) + sparkle(36, 90, 7, '#CFF5B8') + sparkle(166, 104, 6, '#CFF5B8');
  return o;
}

/* ─── 곤충 ─── */
function bug(s, B, mood){
  const body = B.larva, dark = B.stripe;
  let o = '';
  if (s >= 7) o += aura(100, 100, 84, B.c1);
  o += shadow(46);
  if (s === 4){
    o += `<path d="M100 60 C136 64 140 130 130 160 C120 178 80 178 70 160 C60 130 64 64 100 60Z" fill="${hsl(45, 45, 80)}" stroke="${hsl(40, 35, 55)}" stroke-width="2.5"/>`;
    o += `<path d="M72 100 q28 10 56 0 M68 128 q32 10 64 0 M74 154 q26 8 52 0" stroke="${body}" stroke-width="4" fill="none"/>`;
    return o + face(100, 92, 0.9, mood === 'happy' ? 'sleep' : mood);
  }
  if (s <= 3){
    const n = s + 2;
    for (let i = n - 1; i >= 1; i--){
      const x = 100 + i * 22 - (n - 1) * 8, y = 152 - (i % 2) * 4;
      o += `<circle cx="${x}" cy="${y}" r="${20 - i}" fill="${body}" stroke="${dark}" stroke-width="2.2"/>`;
      o += `<path d="M${x - 8} ${y - 12} q8 -4 16 0" stroke="${dark}" stroke-width="3" fill="none" opacity=".6"/>`;
      o += `<rect x="${x-3}" y="${y + 14 - i}" width="6" height="8" rx="3" fill="${dark}"/>`;
    }
    const hx = 100 - (n - 1) * 8;
    if (s >= 3) o += `<path d="M${hx-10} 112 q-8 -16 -16 -18 M${hx+10} 112 q8 -16 16 -18" stroke="${dark}" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="${hx-26}" cy="94" r="4" fill="${B.c1}"/><circle cx="${hx+26}" cy="94" r="4" fill="${B.c1}"/>`;
    o += `<circle cx="${hx}" cy="134" r="28" fill="${body}" stroke="${dark}" stroke-width="2.5"/>`;
    return o + face(hx, 132, 0.85, mood);
  }
  // 어른 (5~7) — 갈래마다 다른 몸
  const k = s === 5 ? 0.6 : s === 6 ? 0.9 : 1.05;
  const ad = B.adult;
  const ant = (fluffy) => `<path d="M92 72 q-12 -24 -24 -26 M108 72 q12 -24 24 -26" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>` +
    (fluffy ? `<path d="M80 56 l-6 -4 M76 52 l-4 2 M120 56 l6 -4 M124 52 l4 2" stroke="${ink}" stroke-width="2"/>` : `<circle cx="68" cy="46" r="5" fill="${B.c1}"/><circle cx="132" cy="46" r="5" fill="${B.c1}"/>`);
  const head = (c) => `<circle cx="100" cy="88" r="22" fill="${c}" stroke="${ink}" stroke-width="2.5"/>` + face(100, 86, 0.75, mood);
  if (ad === 'butterfly' || ad === 'moth'){
    const rainbow = s >= 7;
    if (rainbow) o += `<defs><linearGradient id="rb${B.c1.slice(1)}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${B.c1}"/><stop offset=".5" stop-color="#FFFFFF"/><stop offset="1" stop-color="${B.c1}"/></linearGradient></defs>`;
    const wc = rainbow ? `url(#rb${B.c1.slice(1)})` : B.c1, moth = ad === 'moth';
    for (const q of [-1, 1]){
      o += `<ellipse cx="${100 + q*44*k}" cy="${100 - 18*k}" rx="${40*k}" ry="${(moth ? 26 : 30)*k}" transform="rotate(${q*-20} ${100 + q*44*k} ${100 - 18*k})" fill="${wc}" stroke="${ink}" stroke-width="2"/>`;
      o += `<ellipse cx="${100 + q*36*k}" cy="${100 + 22*k}" rx="${(moth ? 30 : 26)*k}" ry="${20*k}" transform="rotate(${q*25} ${100 + q*36*k} ${100 + 22*k})" fill="${wc}" stroke="${ink}" stroke-width="2"/>`;
      o += `<circle cx="${100 + q*50*k}" cy="${100 - 22*k}" r="${9*k}" fill="${B.c2}"/><circle cx="${100 + q*38*k}" cy="${100 + 26*k}" r="${6*k}" fill="${B.c2}"/>`;
    }
    o += `<ellipse cx="100" cy="128" rx="${moth ? 18 : 13}" ry="40" fill="${moth ? '#F4F0E6' : '#4A3E5A'}" stroke="${ink}" stroke-width="2"/>`;
    o += ant(moth) + head(moth ? '#FFFFFF' : '#8E7AA8');
  } else if (ad === 'bee'){
    for (const q of [-1, 1]) o += `<ellipse cx="${100 + q*30*k}" cy="${86 - 8*k}" rx="${26*k}" ry="${16*k}" transform="rotate(${q*-30} ${100 + q*30*k} ${86})" fill="#E8F6FF" opacity=".85" stroke="#9AB8D0" stroke-width="2"/>`;
    o += `<ellipse cx="100" cy="134" rx="36" ry="34" fill="${B.c1}" stroke="${ink}" stroke-width="2.5"/>`;
    o += `<path d="M66 124 h68 M64 142 h72" stroke="${B.c2}" stroke-width="9"/><path d="M96 167 l4 10 l4 -10z" fill="${ink}"/>`;
    o += ant(false) + head(B.c1);
  } else if (ad === 'dragonfly'){
    for (const [y, a] of [[100, -8], [116, 8]]) for (const q of [-1, 1]) o += `<ellipse cx="${100 + q*48*k}" cy="${y}" rx="${46*k}" ry="${10*k}" transform="rotate(${q*a} 100 ${y})" fill="#EAF6FF" opacity=".85" stroke="#9AB8D0" stroke-width="1.5"/>`;
    o += `<rect x="92" y="104" width="16" height="70" rx="8" fill="${B.c1}" stroke="${ink}" stroke-width="2"/>`;
    for (let i = 0; i < 5; i++) o += `<path d="M92 ${118 + i*11} h16" stroke="${ink}" stroke-width="1.4" opacity=".5"/>`;
    o += `<circle cx="100" cy="88" r="22" fill="${B.c1}" stroke="${ink}" stroke-width="2.5"/><circle cx="84" cy="78" r="9" fill="#4AB8E8"/><circle cx="116" cy="78" r="9" fill="#4AB8E8"/>` + face(100, 90, 0.7, mood);
  } else {
    // 딱정벌레 무리 — 둥근 등껍질
    const shell = B.c1;
    if (s >= 6) for (const q of [-1, 1]) o += `<ellipse cx="${100 + q*40}" cy="118" rx="${22*k}" ry="${32*k}" transform="rotate(${q*30} ${100 + q*40} 118)" fill="#EAF6FF" opacity=".75" stroke="#9AB8D0" stroke-width="1.5"/>`;
    for (const q of [-1, 1]) for (const y of [128, 146, 162]) o += `<path d="M${100 + q*30} ${y} l${q*16} 6" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
    if (ad === 'jewel') o += `<defs><linearGradient id="jw${B.c1.slice(1)}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${B.c1}"/><stop offset="1" stop-color="${B.c2}"/></linearGradient></defs>`;
    o += `<path d="M62 140 C62 104 138 104 138 140 C138 172 62 172 62 140Z" fill="${ad === 'jewel' ? `url(#jw${B.c1.slice(1)})` : shell}" stroke="${ink}" stroke-width="2.5"/><path d="M100 110 v58" stroke="${ink}" stroke-width="2"/>`;
    o += `<ellipse cx="82" cy="124" rx="8" ry="5" fill="#fff" opacity=".35"/>`;
    if (ad === 'ladybug') for (const [x, y] of [[82, 134], [118, 134], [86, 154], [114, 154], [100, 122]].slice(0, s - 1)) o += `<circle cx="${x}" cy="${y}" r="6" fill="${B.c2}"/>`;
    if (ad === 'firefly') o += `<ellipse cx="100" cy="170" rx="${16 + s*2}" ry="${8 + s}" fill="${B.c2}" opacity=".9"/><circle cx="100" cy="170" r="${26 + s*3}" fill="${B.c2}" opacity=".25"/>`;
    if (ad === 'beetle') o += `<path d="M100 72 q4 -${18 + s*3} ${14 + s} -${24 + s*3}" stroke="${B.c2}" stroke-width="${7 + s*0.5}" fill="none" stroke-linecap="round"/>`;
    if (ad === 'stag') for (const q of [-1, 1]) o += `<path d="M${100 + q*14} 72 q${q*16} -14 ${q*6} -${26 + s*3} l${-q*4} 8" stroke="${B.c2}" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    if (ad !== 'beetle' && ad !== 'stag') o += ant(false);
    o += head(ad === 'ladybug' ? '#2E2E30' : B.c2 === '#E86A2E' ? '#B8902E' : '#3A3A40').replace(/fill="#3A2E2A"/g, 'fill="#FFFFFF"').replace(/r="([\d.]+)" fill="#fff"/g, 'r="$1" fill="#3A2E2A"');
  }
  if (s >= 7) o += crown(100, 66, 12) + sparkle(30, 60, 6) + sparkle(172, 140, 6);
  return o;
}

/* ─── 괴물 ─── */
function monster(s, M, mood){
  const { body, dark } = M;
  let o = '';
  if (s >= 6) o += aura(100, 110, 84, M.extra === 'ice' ? '#9AD8FF' : M.extra === 'moss' ? '#9CE07A' : '#FF9A6A');
  if (s >= 5 && M.wings !== 'none'){
    const lift = (s - 5) * 10;
    for (const k of [-1, 1]){
      if (M.wings === 'bat') o += `<path d="M${100 + k*30} 112 L${100 + k*86} ${80 - lift} L${100 + k*76} 120 L${100 + k*62} 112 L${100 + k*56} 134Z" fill="${dark}" stroke="${ink}" stroke-width="2" stroke-linejoin="round" opacity=".9"/>`;
      if (M.wings === 'feather') for (let i = 0; i < 3; i++) o += `<ellipse cx="${100 + k*(50 + i*12)}" cy="${112 - i*8 - lift*0.5}" rx="${22 - i*3}" ry="8" transform="rotate(${k*(-20 - i*14)} ${100 + k*(50 + i*12)} ${112 - i*8})" fill="#FFFFFF" stroke="#C8D0E8" stroke-width="1.5"/>`;
      if (M.wings === 'fin') o += `<path d="M${100 + k*40} 120 q${k*40} -${20 + lift} ${k*44} 10 q${-k*20} -4 ${-k*44} 14z" fill="${dark}" opacity=".8"/>`;
    }
  }
  if (s >= 6 && M.extra === 'flame') o += `<path d="M74 172 q-6 -24 6 -36 q2 14 10 16 q-2 -18 12 -30 q2 22 14 26 q0 -12 8 -18 q8 20 2 42z" fill="#FF9A3C" opacity=".8"/>`;
  o += shadow(50);
  if (s >= 4 && M.shape !== 'round') o += `<path d="M138 156 q30 4 30 -22 l8 6 l-6 -14 l-10 6" stroke="${dark}" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  // 몸
  let top = 70;
  if (M.shape === 'round'){ o += `<circle cx="100" cy="128" r="48" fill="${body}" stroke="${dark}" stroke-width="2.5"/>`; top = 80; }
  else if (M.shape === 'tall'){ o += `<path d="M64 174 V86 a36 36 0 0 1 72 0 V174 l-12 -8 l-12 8 l-12 -8 l-12 8 l-12 -8z" fill="${body}" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/>`; top = 50; }
  else { const r = 46; o += `<path d="M${100 - r} 170 C${100 - r} 90 ${100 - r*0.6} 70 100 70 C${100 + r*0.6} 70 ${100 + r} 90 ${100 + r} 170 Q${100 + r*0.5} 180 100 174 Q${100 - r*0.5} 180 ${100 - r} 170Z" fill="${body}" stroke="${dark}" stroke-width="2.5"/>`; }
  o += `<ellipse cx="80" cy="${top + 26}" rx="10" ry="6" fill="#fff" opacity=".45"/>`;
  if (M.extra === 'spots') for (const [x, y, r] of [[70, 140, 7], [128, 120, 9], [118, 158, 6], [84, 104, 5]]) o += `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" opacity=".6"/>`;
  if (M.extra === 'moss') o += `<path d="M${60} ${top + 30} q20 -16 40 -4 q20 -14 40 4 q-40 -2 -80 0z" fill="#5DAE5A"/>`;
  if (M.extra === 'ice' && s >= 3) o += `<path d="M84 ${top + 4} l6 -14 l6 14 M104 ${top + 2} l6 -18 l6 18" fill="#E8F6FF" stroke="#9AC8E8" stroke-width="1.5"/>`;
  if (M.extra === 'star' && s >= 3) o += sparkle(130, top + 40, 7, '#FFF4A0') + sparkle(70, 150, 5, '#FFF4A0');
  // 뿔
  if (s >= 2){
    const hl = 12 + s * 3, y = top + 14;
    const hc = '#FFF2C8';
    if (M.horn === 'curve') o += `<path d="M74 ${y} q-8 ${-hl*0.6} -2 ${-hl} q10 ${hl*0.5} 14 ${hl*0.8}z M126 ${y} q8 ${-hl*0.6} 2 ${-hl} q-10 ${hl*0.5} -14 ${hl*0.8}z" fill="${hc}" stroke="${dark}" stroke-width="2"/>`;
    if (M.horn === 'straight') o += `<path d="M76 ${y} l4 ${-hl} l8 ${hl - 2}z M124 ${y} l-4 ${-hl} l-8 ${hl - 2}z" fill="${hc}" stroke="${dark}" stroke-width="2"/>`;
    if (M.horn === 'one') o += `<path d="M92 ${y - 10} l8 ${-hl - 4} l8 ${hl + 4}z" fill="${hc}" stroke="${dark}" stroke-width="2"/>`;
    if (M.horn === 'antenna') o += `<path d="M88 ${y - 10} q-6 ${-hl*0.7} -14 ${-hl} M112 ${y - 10} q6 ${-hl*0.7} 14 ${-hl}" stroke="${dark}" stroke-width="3" fill="none"/><circle cx="74" cy="${y - 10 - hl}" r="6" fill="#FFE27A"/><circle cx="126" cy="${y - 10 - hl}" r="6" fill="#FFE27A"/>`;
    if (M.horn === 'ears') o += `<circle cx="70" cy="${y}" r="${8 + s}" fill="${body}" stroke="${dark}" stroke-width="2"/><circle cx="130" cy="${y}" r="${8 + s}" fill="${body}" stroke="${dark}" stroke-width="2"/>`;
  }
  if (s >= 4 && M.shape !== 'round') for (const y of [110, 132, 154]) o += `<path d="M${M.shape === 'tall' ? 135 : 144} ${y} l12 6 l-12 6z" fill="${dark}"/><path d="M${M.shape === 'tall' ? 65 : 56} ${y} l-12 6 l12 6z" fill="${dark}"/>`;
  const eyes = Math.min(M.eyes, s >= 3 ? 3 : s >= 2 ? 2 : M.eyes === 1 ? 1 : 2);
  const fy = M.shape === 'tall' ? 100 : M.shape === 'round' ? 124 : 122;
  o += face(100, fy, 1.05, mood, eyes);
  if (s >= 3) o += `<path d="M91 ${fy + 16} l3 6 l3 -6z M103 ${fy + 16} l3 6 l3 -6z" fill="#fff"/>`;
  if (s >= 7) o += crown(100, top + 2, 18, '#9B6CFF') + sparkle(30, 50, 7, '#FFB36B') + sparkle(170, 46, 6, '#FFB36B');
  return o;
}

const BODY = { plant, dog, cat, animal, bug, monster };

/** 지금 모습을 SVG 안쪽 글로. */
export function draw(p, mood = 'ok', look = null){
  if (!p) return '';
  if (p.stage === 0) return drawEgg(p.type, Math.min(1, p.grow / (3 * 60000)), mood);
  return drawForm(p.type, p.stage, p.sp, mood, look);
}
/** look = 입은 것 {head, eyes, neck, fx} (items.js) — 알에는 입히지 않는다 */
export function drawForm(type, stage, sp = 0, mood = 'ok', look = null){
  const k = (0.6 + 0.4 * (stage - 1) / 6).toFixed(3);
  anchor = null;
  const body = (BODY[type] || plant)(stage, speciesOf(type, sp), mood);
  const wear = look && anchor ? drawWear(look, { ...anchor, type }) : '';
  return (look ? drawBack(look) : '') + `<g transform="translate(100 ${G}) scale(${k}) translate(-100 -${G})">${body}${wear}</g>` + (look ? drawFx(look) : '');
}
/*
 * 마무리 한 곳 (사용자 요청 — "좀 더 세련되게") — 모든 그림이 여기를 지난다.
 *  · 굵은 테두리를 가늘고 옅게 (2px 안팎의 선만 — 꼬리처럼 선으로 그린 몸은 그대로)
 *  · 몸 전체에 말랑한 입체(점토 · 비닐 장난감 결): 위 왼쪽 빛 · 아래 오른쪽 그늘 · 가장자리 빛줄
 *  · 발밑 그림자는 입체 밖에서 흐리게
 * 한 페이지에 그림이 여럿이라 필터 id 는 그림마다 새로 (같은 id 를 숨긴 그림이 쥐고 있으면 사파리가 못 찾는다).
 */
let uid = 0;
function polish(inner){
  const id = 'rz' + (++uid).toString(36);
  const sh = [];
  inner = inner.replace(/<ellipse data-sh="1" cx="([\d.]+)" cy="([\d.]+)" rx="([\d.]+)" ry="([\d.]+)"\/>/g, (m, cx, cy, rx, ry) => {
    sh.push(`<ellipse cx="${cx}" cy="${+cy + 1}" rx="${rx}" ry="${ry}" fill="#5B4C8A" opacity=".22" filter="url(#${id}b)"/>`); return ''; });
  inner = inner.replace(/stroke-width="([\d.]+)"/g, (m, w) => +w <= 3 ? `stroke-width="${(+w * 0.62).toFixed(2)}" stroke-opacity=".55"` : m);
  const defs = `<defs>` +
    `<filter id="${id}b" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="3.2"/></filter>` +
    `<filter id="${id}" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">` +
      `<feGaussianBlur in="SourceAlpha" stdDeviation="4" result="bl"/>` +
      `<feSpecularLighting in="bl" surfaceScale="4" specularConstant=".8" specularExponent="22" lighting-color="#ffffff" result="sp"><feDistantLight azimuth="225" elevation="48"/></feSpecularLighting>` +
      `<feComposite in="sp" in2="SourceAlpha" operator="in" result="spi"/>` +
      `<feOffset in="SourceAlpha" dx="-5" dy="-6" result="off"/><feGaussianBlur in="off" stdDeviation="5" result="offb"/>` +
      `<feComposite in="SourceAlpha" in2="offb" operator="out" result="rim"/>` +
      `<feFlood flood-color="#4A3A80" flood-opacity=".22"/><feComposite in2="rim" operator="in" result="shade"/>` +
      `<feComposite in="SourceGraphic" in2="spi" operator="arithmetic" k1="0" k2="1" k3=".5" k4="0" result="lit"/>` +
      `<feMerge><feMergeNode in="lit"/><feMergeNode in="shade"/></feMerge>` +
    `</filter></defs>`;
  return defs + sh.join('') + `<g filter="url(#${id})">${inner}</g>`;
}
/*
 * 픽셀 그림 (사용자 요청 — "캐릭터는 픽셀화") — 다 지은 그림을 작은 캔버스(PX × PX)에 한 번 그려
 * 칸마다 색을 몇 단계로 묶고(posterize) · 반투명 가장자리를 칼같이 자르고 · 바깥에 짙은 테두리 한 칸을 두른 뒤,
 * 그 그림을 같은 200 × 200 자리에 `image-rendering:pixelated` 로 키워 보인다. 그래서 크기 · 자리 · 움직임은 예전과 같다.
 * 그림을 그리는 일은 기다려야(Image) 하므로, 처음 보는 그림은 투명하게 두었다가 다 되면 그 자리에 끼운다 (`data-px`).
 * 같은 그림은 기억해 둔다 (`PXC`). 설정에서 끌 수 있다 (`raise.px` = '0' 이면 매끈한 그림).
 */
const PX = 52;
let pixelOn = true;
try { pixelOn = localStorage.getItem('raise.px') !== '0'; } catch {}
export const pixelMode = () => pixelOn;
export function setPixel(on){ pixelOn = !!on; try { localStorage.setItem('raise.px', on ? '1' : '0'); } catch {} }
const PXC = new Map();
const hashOf = t => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return (h >>> 0).toString(36) + t.length.toString(36); };
const imgTag = url => `<image href="${url}" x="0" y="0" width="200" height="200" preserveAspectRatio="none" style="image-rendering:crisp-edges;image-rendering:pixelated"/>`;
function pixelate(full, key){
  const im = new Image();
  im.onload = () => {
    let url = 'x';
    try {
      const c = document.createElement('canvas'); c.width = c.height = PX;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingEnabled = true; g.drawImage(im, 0, 0, PX, PX);
      const d = g.getImageData(0, 0, PX, PX), a = d.data, solid = new Uint8Array(PX * PX);
      const q = v => Math.min(255, Math.round(v / 24) * 24 + 8);
      for (let i = 0; i < PX * PX; i++){
        const k = i * 4, al = a[k + 3];
        if (al >= 140){ solid[i] = 1; const f = 255 / al; a[k] = q(a[k] * f); a[k + 1] = q(a[k + 1] * f); a[k + 2] = q(a[k + 2] * f); a[k + 3] = 255; }
        else if (al >= 14){ const f = 255 / al; a[k] = q(a[k] * f); a[k + 1] = q(a[k + 1] * f); a[k + 2] = q(a[k + 2] * f); a[k + 3] = al < 50 ? 40 : al < 95 ? 80 : 120; } // 그림자 · 빛무리는 제 색 그대로 투명도만 세 단계
        else a[k + 3] = 0;
      }
      // 바깥 테두리 — 몸에 닿은 빈칸을 그 옆 색을 짙게 한 색으로
      const src = new Uint8ClampedArray(a);
      for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++){
        const i = y * PX + x; if (solid[i]) continue;
        let n = -1;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]){ const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < PX && Y < PX && solid[Y * PX + X]){ n = Y * PX + X; break; } }
        if (n < 0) continue;
        const k = i * 4, m = n * 4;
        a[k] = src[m] * 0.38 + 22; a[k + 1] = src[m + 1] * 0.32 + 14; a[k + 2] = src[m + 2] * 0.4 + 40; a[k + 3] = 255;
      }
      g.putImageData(d, 0, 0); url = c.toDataURL('image/png');
    } catch {}
    done(key, url);
  };
  im.onerror = () => done(key, 'x');
  im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(full);
}
function done(key, url){
  if (PXC.size > 600) PXC.clear();
  PXC.set(key, url);
  for (const el of document.querySelectorAll(`svg[data-px="${key}"]`)){
    if (url !== 'x') el.innerHTML = imgTag(url);
    el.removeAttribute('data-px'); el.style.opacity = '';
  }
}
export const svg = (inner, cls = '') => {
  const head = `<svg class="${cls}" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"`;
  if (!pixelOn || typeof document === 'undefined') return `${head}>${polish(inner)}</svg>`;
  const key = hashOf(inner), got = PXC.get(key);
  if (got && got !== 'x' && got !== 'w') return `${head}>${imgTag(got)}</svg>`;
  const body = polish(inner);
  if (got === 'x') return `${head}>${body}</svg>`;
  if (!got){ PXC.set(key, 'w'); pixelate(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="${PX * 4}" height="${PX * 4}">${body}</svg>`, key); }
  return `${head} data-px="${key}" style="opacity:0">${body}</svg>`;
};
