/*
 * 레이즈 — 그림 한 곳. 파일을 받지 않고 SVG 를 코드로 짓는다.
 * draw(pet, mood) → 200×200 SVG 안쪽 글. 종류마다 모습 1~7 이 조금씩 더해지고,
 * 모습이 오를수록 커진다 (7 이 1배). 0 은 알.
 * mood: happy · ok · sad · sleep · sick
 */

const G = 176;                       // 땅 높이
const hsl = (h, s, l, a) => a == null ? `hsl(${h|0} ${s}% ${l}%)` : `hsl(${h|0} ${s}% ${l}% / ${a})`;
const ink = '#3A2E2A';

/* ─── 얼굴 ─── */
function eye(x, y, r, mood){
  if (mood === 'sleep') return `<path d="M${x-r} ${y} q${r} ${r*0.9} ${r*2} 0" stroke="${ink}" stroke-width="${r*0.45}" fill="none" stroke-linecap="round"/>`;
  if (mood === 'happy') return `<path d="M${x-r} ${y+r*0.3} q${r} ${-r*1.4} ${r*2} 0" stroke="${ink}" stroke-width="${r*0.45}" fill="none" stroke-linecap="round"/>`;
  if (mood === 'sick') return `<path d="M${x-r*0.8} ${y-r*0.8} l${r*1.6} ${r*1.6} m0 ${-r*1.6} l${-r*1.6} ${r*1.6}" stroke="${ink}" stroke-width="${r*0.4}" stroke-linecap="round"/>`;
  return `<ellipse cx="${x}" cy="${y}" rx="${r*0.8}" ry="${r}" fill="${ink}"/><circle cx="${x+r*0.25}" cy="${y-r*0.35}" r="${r*0.3}" fill="#fff"/>`;
}
function mouth(x, y, w, mood){
  if (mood === 'sad' || mood === 'sick') return `<path d="M${x-w} ${y+w*0.5} q${w} ${-w*0.9} ${w*2} 0" stroke="${ink}" stroke-width="${w*0.35}" fill="none" stroke-linecap="round"/>`;
  if (mood === 'sleep') return `<ellipse cx="${x}" cy="${y+w*0.2}" rx="${w*0.35}" ry="${w*0.3}" fill="${ink}"/>`;
  if (mood === 'happy') return `<path d="M${x-w} ${y-w*0.2} q${w} ${w*1.6} ${w*2} 0 z" fill="#C0485A"/>`;
  return `<path d="M${x-w*0.8} ${y} q${w*0.8} ${w*0.8} ${w*1.6} 0" stroke="${ink}" stroke-width="${w*0.35}" fill="none" stroke-linecap="round"/>`;
}
function face(x, y, s, mood, eyes = 2, mdy = 10){
  const r = 5 * s, gap = 13 * s;
  let o = '';
  if (eyes === 1) o += eye(x, y, r * 1.4, mood);
  else if (eyes === 3) o += eye(x - gap * 1.1, y + 2*s, r, mood) + eye(x, y - 6*s, r, mood) + eye(x + gap * 1.1, y + 2*s, r, mood);
  else o += eye(x - gap, y, r, mood) + eye(x + gap, y, r, mood);
  o += `<ellipse cx="${x - gap*1.55}" cy="${y + 8*s}" rx="${5*s}" ry="${3*s}" fill="#FF8FA3" opacity=".45"/>`;
  o += `<ellipse cx="${x + gap*1.55}" cy="${y + 8*s}" rx="${5*s}" ry="${3*s}" fill="#FF8FA3" opacity=".45"/>`;
  o += mouth(x, y + mdy*s, 4*s, mood);
  return o;
}
const sparkle = (x, y, r, c = '#FFE27A') =>
  `<path d="M${x} ${y-r} Q${x+r*0.2} ${y-r*0.2} ${x+r} ${y} Q${x+r*0.2} ${y+r*0.2} ${x} ${y+r} Q${x-r*0.2} ${y+r*0.2} ${x-r} ${y} Q${x-r*0.2} ${y-r*0.2} ${x} ${y-r}Z" fill="${c}"/>`;
const crown = (x, y, w, c = '#F5C542') =>
  `<path d="M${x-w} ${y} l0 ${-w*0.9} l${w*0.5} ${w*0.5} l${w*0.5} ${-w*0.8} l${w*0.5} ${w*0.8} l${w*0.5} ${-w*0.5} l0 ${w*0.9}z" fill="${c}" stroke="#B88A1C" stroke-width="1.5" stroke-linejoin="round"/>` +
  `<circle cx="${x}" cy="${y - w*0.35}" r="${w*0.16}" fill="#E5484D"/>`;
const aura = (x, y, r, h) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${hsl(h, 90, 75, 0.22)}"/><circle cx="${x}" cy="${y}" r="${r*0.78}" fill="${hsl(h, 90, 80, 0.2)}"/>`;
const leaf = (x, y, len, ang, c) =>
  `<path transform="rotate(${ang} ${x} ${y})" d="M${x} ${y} q${len*0.45} ${-len*0.35} 0 ${-len} q${-len*0.45} ${len*0.35} 0 ${len}z" fill="${c}" stroke="${hsl(120, 40, 28, 0.5)}" stroke-width="1"/>`;
function flower(x, y, r, h){
  let o = '';
  for (let i = 0; i < 5; i++){ const a = i * 72 * Math.PI / 180; o += `<circle cx="${x + Math.cos(a)*r}" cy="${y + Math.sin(a)*r}" r="${r*0.75}" fill="${hsl(h, 80, 78)}"/>`; }
  return o + `<circle cx="${x}" cy="${y}" r="${r*0.6}" fill="#FFD447"/>`;
}

/* ─── 알 ─── */
const EGG = {
  plant:   { base: [100, 45, 82], spot: [110, 45, 60] },
  dog:     { base: [35, 70, 85],  spot: [25, 50, 60] },
  cat:     { base: [20, 80, 86],  spot: [20, 60, 70] },
  animal:  { base: [28, 45, 80],  spot: [30, 30, 95] },
  bug:     { base: [70, 60, 80],  spot: [140, 45, 55] },
  monster: { base: [280, 50, 80], spot: [300, 60, 60] },
};
export function drawEgg(type, crack = 0, mood = 'ok'){
  const e = EGG[type] || EGG.plant;
  let o = `<ellipse cx="100" cy="${G}" rx="40" ry="7" fill="rgba(0,0,0,.14)"/>`;
  o += `<path d="M100 60 C140 60 150 130 146 145 C140 170 120 178 100 178 C80 178 60 170 54 145 C50 130 60 60 100 60Z" fill="${hsl(...e.base)}" stroke="${hsl(e.base[0], e.base[1], e.base[2] - 22)}" stroke-width="2.5"/>`;
  const sp = hsl(...e.spot);
  if (type === 'plant') o += leaf(86, 112, 22, -30, sp) + leaf(114, 140, 18, 40, sp);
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

/* ─── 종류별 몸 — 모두 '다 자란 크기' 로 그리고 바깥에서 줄인다 ─── */

function plant(s, h, mood){
  const pot = hsl(18, 55, 60), body = hsl(95, 50, 72), dark = hsl(110, 45, 45);
  let o = '';
  if (s >= 7) o += aura(100, 70, 72, h);
  // 줄기와 잎 — 모습마다 더한다
  const top = s >= 3 ? 62 - (s - 3) * 4 : 82;
  if (s >= 3) o += `<path d="M100 100 C96 ${top+20} 104 ${top+10} 100 ${top}" stroke="${dark}" stroke-width="${3 + s*0.6}" fill="none" stroke-linecap="round"/>`;
  o += leaf(100, 96, 26 + s*3, -35, hsl(105, 55, 62)) + leaf(100, 96, 26 + s*3, 35, hsl(100, 55, 58));
  if (s >= 2) o += leaf(100, top + 18, 22, -70, hsl(110, 50, 60)) + leaf(100, top + 18, 22, 70, hsl(110, 50, 55));
  if (s >= 6) o += leaf(100, top + 8, 20, -110, hsl(110, 50, 58)) + leaf(100, top + 8, 20, 110, hsl(110, 50, 52));
  if (s === 4) o += `<path d="M100 ${top-22} C112 ${top-12} 110 ${top} 100 ${top} C90 ${top} 88 ${top-12} 100 ${top-22}Z" fill="${hsl(h, 70, 75)}" stroke="${dark}" stroke-width="1.5"/>`;
  if (s >= 5) o += flower(100, top - 6, 8 + (s - 5) * 2, h);
  if (s >= 6) o += `<circle cx="66" cy="${top+30}" r="6" fill="#F06A6A"/><circle cx="134" cy="${top+30}" r="6" fill="#F06A6A"/>`;
  if (s >= 7) o += flower(60, top + 6, 8, h + 40) + flower(140, top + 6, 8, h - 40) + sparkle(46, 52, 7) + sparkle(156, 40, 6) + sparkle(150, 90, 4);
  // 화분 몸통 (얼굴이 있는 자리)
  o += `<ellipse cx="100" cy="${G}" rx="${44}" ry="7" fill="rgba(0,0,0,.14)"/>`;
  o += `<path d="M62 104 h76 l-8 70 h-60z" fill="${pot}" stroke="${hsl(18, 45, 42)}" stroke-width="2.5" stroke-linejoin="round"/>`;
  o += `<rect x="58" y="98" width="84" height="14" rx="6" fill="${hsl(18, 55, 66)}" stroke="${hsl(18, 45, 42)}" stroke-width="2.5"/>`;
  o += `<ellipse cx="100" cy="101" rx="36" ry="5" fill="${body}"/>`;
  if (s >= 4) o += `<path d="M70 158 h60" stroke="${hsl(h, 60, 70)}" stroke-width="5" stroke-linecap="round"/>`;
  o += face(100, 134, 1, mood);
  return o;
}

function dog(s, h, mood){
  const fur = hsl(28 + (h % 20), 55 + (h % 15), 72), dark = hsl(24, 45, 48), belly = hsl(40, 70, 92);
  let o = '';
  if (s >= 7) o += aura(100, 110, 80, 45);
  if (s >= 6) o += `<path d="M58 118 C20 100 18 150 54 146" fill="${hsl(200, 70, 80)}" stroke="${hsl(200, 50, 60)}" stroke-width="2"/><path d="M142 118 C180 100 182 150 146 146" fill="${hsl(200, 70, 80)}" stroke="${hsl(200, 50, 60)}" stroke-width="2"/>`;
  // 꼬리
  if (s >= 3) o += `<path d="M138 150 q24 -6 20 -${18 + s*2}" stroke="${fur}" stroke-width="${8 + s}" fill="none" stroke-linecap="round"/>`;
  o += `<ellipse cx="100" cy="${G}" rx="46" ry="7" fill="rgba(0,0,0,.14)"/>`;
  // 다리
  if (s >= 2) for (const x of [72, 88, 112, 128]) o += `<rect x="${x-7}" y="150" width="14" height="26" rx="7" fill="${fur}" stroke="${dark}" stroke-width="2"/>`;
  // 몸 · 머리
  o += `<ellipse cx="100" cy="${s >= 2 ? 145 : 150}" rx="${s >= 2 ? 44 : 48}" ry="${s >= 2 ? 26 : 28}" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  o += `<ellipse cx="100" cy="152" rx="22" ry="14" fill="${belly}"/>`;
  if (s >= 5) o += `<circle cx="132" cy="138" r="9" fill="${dark}" opacity=".55"/><circle cx="74" cy="148" r="6" fill="${dark}" opacity=".55"/>`;
  o += `<circle cx="100" cy="104" r="38" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  // 귀 — 처진 귀가 자랄수록 길다
  const ear = 20 + s * 2.5;
  o += `<path d="M68 86 C52 88 50 ${92 + ear} 62 ${96 + ear*0.8} C70 ${96 + ear*0.6} 74 100 72 88Z" fill="${dark}"/>`;
  o += `<path d="M132 86 C148 88 150 ${92 + ear} 138 ${96 + ear*0.8} C130 ${96 + ear*0.6} 126 100 128 88Z" fill="${dark}"/>`;
  o += `<ellipse cx="100" cy="117" rx="15" ry="11" fill="${belly}"/><ellipse cx="100" cy="110" rx="5" ry="4" fill="${ink}"/>`;
  o += face(100, 98, 0.95, mood, 2, 18);
  if (s >= 4) o += `<path d="M70 132 q30 14 60 0" stroke="#E5484D" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="100" cy="140" r="5" fill="#F5C542"/>`;
  if (s >= 7) o += crown(100, 68, 18) + sparkle(40, 70, 7) + sparkle(162, 80, 6);
  return o;
}

function cat(s, h, mood){
  const base = [[30, 80, 74], [0, 0, 78], [35, 50, 88], [25, 20, 55]][h % 4];
  const fur = hsl(...base), dark = hsl(base[0], base[1], base[2] - 22), belly = hsl(30, 60, 94);
  let o = '';
  if (s >= 6) o += `<path d="M160 30 a18 18 0 1 0 14 30 a14 14 0 1 1 -14 -30z" fill="#FFE9A0" stroke="#E0B94A" stroke-width="1.5"/>`;
  if (s >= 7) o += aura(100, 110, 80, 260);
  const tails = s >= 7 ? 3 : s >= 5 ? 2 : s >= 2 ? 1 : 0;
  for (let i = 0; i < tails; i++){
    const dx = (i - (tails - 1) / 2) * 18;
    o += `<path d="M132 152 C160 150 ${160 + dx} 120 ${150 + dx} ${96 - i*4}" stroke="${fur}" stroke-width="10" fill="none" stroke-linecap="round"/>`;
    o += `<path d="M132 152 C160 150 ${160 + dx} 120 ${150 + dx} ${96 - i*4}" stroke="${dark}" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="0 ${30 + i*6} 8 200" opacity=".6"/>`;
  }
  o += `<ellipse cx="100" cy="${G}" rx="44" ry="7" fill="rgba(0,0,0,.14)"/>`;
  if (s >= 2) for (const x of [76, 92, 108, 124]) o += `<rect x="${x-6}" y="154" width="12" height="22" rx="6" fill="${fur}" stroke="${dark}" stroke-width="2"/>`;
  o += `<ellipse cx="100" cy="148" rx="40" ry="26" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  o += `<ellipse cx="100" cy="154" rx="20" ry="14" fill="${belly}"/>`;
  // 머리 · 뾰족 귀
  o += `<path d="M66 92 L70 ${56 - s} L90 74Z" fill="${fur}" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/><path d="M134 92 L130 ${56 - s} L110 74Z" fill="${fur}" stroke="${dark}" stroke-width="2.5" stroke-linejoin="round"/>`;
  o += `<path d="M71 82 L72 ${64 - s} L84 76Z" fill="#FFB3C1"/><path d="M129 82 L128 ${64 - s} L116 76Z" fill="#FFB3C1"/>`;
  o += `<ellipse cx="100" cy="104" rx="40" ry="34" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  if (s >= 3) o += `<path d="M92 72 l2 10 M100 71 l0 11 M108 72 l-2 10" stroke="${dark}" stroke-width="3" stroke-linecap="round"/>`;
  o += `<path d="M60 108 h-14 M60 114 l-13 4 M140 108 h14 M140 114 l13 4" stroke="${dark}" stroke-width="1.6" stroke-linecap="round"/>`;
  o += `<path d="M96 110 h8 l-4 4z" fill="#FF8FA3"/>`;
  o += face(100, 100, 0.95, mood, 2, 16);
  if (s >= 3) o += `<circle cx="100" cy="134" r="6" fill="#F5C542" stroke="#B88A1C" stroke-width="1.5"/>`;
  if (s >= 4) o += `<path d="M118 76 l14 -10 l2 16z M118 76 l-2 -16 l14 6z" fill="${hsl(h, 75, 70)}" stroke="${hsl(h, 50, 50)}" stroke-width="1.2"/>`;
  if (s >= 7) o += crown(82, 72, 13, '#E8EEFF') + sparkle(40, 60, 7, '#DDE6FF') + sparkle(30, 110, 5, '#DDE6FF');
  return o;
}

function animal(s, h, mood){
  const fur = hsl(26, 50, 62), dark = hsl(24, 40, 40), belly = hsl(35, 60, 90), horn = hsl(32, 35, 72);
  let o = '';
  if (s >= 7) o += aura(100, 90, 82, 110);
  // 뿔 — 3부터 돋아 갈래가 늘어난다
  const antler = (side) => {
    const x = 100 + side * 20, k = side;
    let a = `<path d="M${x} 74 l${k*6} -${10 + s*4}" stroke="${horn}" stroke-width="5" stroke-linecap="round"/>`;
    if (s >= 4) a += `<path d="M${x + k*3} 66 l${k*12} -8" stroke="${horn}" stroke-width="4" stroke-linecap="round"/>`;
    if (s >= 5) a += `<path d="M${x + k*5} ${60 - s*2} l${k*14} -10" stroke="${horn}" stroke-width="4" stroke-linecap="round"/>`;
    if (s >= 6) a += `<path d="M${x + k*6} ${54 - s*2} l${-k*6} -12" stroke="${horn}" stroke-width="3.5" stroke-linecap="round"/>`;
    if (s >= 6) a += flower(x + k*20, 56 - s*2, 4.5, h);
    if (s >= 7) a += `<path d="M${x+k*6} ${74 - 10 - s*4} l${k*8} -10" stroke="${horn}" stroke-width="3" stroke-linecap="round"/>` + flower(x + k*8, 46 - s*4, 4, h + 50);
    return a;
  };
  if (s >= 3) o += antler(-1) + antler(1);
  o += `<ellipse cx="100" cy="${G}" rx="44" ry="7" fill="rgba(0,0,0,.14)"/>`;
  const legH = s >= 2 ? 14 + s * 2 : 0;
  if (legH) for (const x of [76, 90, 110, 124]) o += `<rect x="${x-5}" y="${G - legH - 2}" width="10" height="${legH + 2}" rx="5" fill="${fur}" stroke="${dark}" stroke-width="2"/><rect x="${x-5}" y="${G-6}" width="10" height="6" rx="2" fill="${dark}"/>`;
  const by = G - legH - 22;
  o += `<ellipse cx="100" cy="${by}" rx="38" ry="24" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  o += `<path d="M134 ${by - 8} q10 -6 8 -14" stroke="${belly}" stroke-width="9" stroke-linecap="round" fill="none"/>`;
  if (s >= 1) for (const [x, y] of [[84, -8], [100, -12], [116, -6], [92, 4], [112, 6]].slice(0, s >= 5 ? 5 : 3)) o += `<circle cx="${x}" cy="${by + y}" r="4" fill="${belly}"/>`;
  const hy = by - 38;
  o += `<ellipse cx="70" cy="${hy - 6}" rx="16" ry="8" transform="rotate(-25 70 ${hy - 6})" fill="${fur}" stroke="${dark}" stroke-width="2"/>`;
  o += `<ellipse cx="130" cy="${hy - 6}" rx="16" ry="8" transform="rotate(25 130 ${hy - 6})" fill="${fur}" stroke="${dark}" stroke-width="2"/>`;
  o += `<ellipse cx="100" cy="${hy + 4}" rx="32" ry="30" fill="${fur}" stroke="${dark}" stroke-width="2.5"/>`;
  o += `<ellipse cx="100" cy="${hy + 20}" rx="16" ry="10" fill="${belly}"/><ellipse cx="100" cy="${hy + 15}" rx="5" ry="3.5" fill="${ink}"/>`;
  // 얼굴 (높이가 다리 따라 바뀐다)
  o += face(100, hy + 2, 0.85, mood, 2, 22);
  if (s >= 7) o += sparkle(36, 90, 7, '#CFF5B8') + sparkle(166, 104, 6, '#CFF5B8');
  return o;
}

function bug(s, h, mood){
  const body = hsl(90 + (h % 60), 55, 68), dark = hsl(100 + (h % 60), 40, 40);
  let o = '';
  if (s >= 7) o += aura(100, 100, 84, h);
  // 날개 (5~7)
  if (s >= 5){
    const big = s === 5 ? 0.55 : s === 6 ? 0.9 : 1.05;
    const wc = s >= 7 ? `url(#rb)` : hsl(h, 80, 80);
    if (s >= 7) o += `<defs><linearGradient id="rb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF9AA2"/><stop offset=".3" stop-color="#FFDAA1"/><stop offset=".55" stop-color="#C7F2A4"/><stop offset=".8" stop-color="#A0D8FF"/><stop offset="1" stop-color="#D4B5FF"/></linearGradient></defs>`;
    for (const k of [-1, 1]){
      o += `<ellipse cx="${100 + k*44*big}" cy="${100 - 18*big}" rx="${40*big}" ry="${30*big}" transform="rotate(${k*-20} ${100 + k*44*big} ${100 - 18*big})" fill="${wc}" stroke="${hsl(h, 50, 55)}" stroke-width="2"/>`;
      o += `<ellipse cx="${100 + k*36*big}" cy="${100 + 22*big}" rx="${26*big}" ry="${20*big}" transform="rotate(${k*25} ${100 + k*36*big} ${100 + 22*big})" fill="${wc}" stroke="${hsl(h, 50, 55)}" stroke-width="2"/>`;
      if (s >= 6) o += `<circle cx="${100 + k*50*big}" cy="${100 - 22*big}" r="${9*big}" fill="${hsl(h + 60, 70, 65)}"/>`;
    }
  }
  o += `<ellipse cx="100" cy="${G}" rx="46" ry="7" fill="rgba(0,0,0,.14)"/>`;
  if (s === 4){
    // 고치
    o += `<path d="M100 60 C136 64 140 130 130 160 C120 178 80 178 70 160 C60 130 64 64 100 60Z" fill="${hsl(45, 45, 80)}" stroke="${hsl(40, 35, 55)}" stroke-width="2.5"/>`;
    o += `<path d="M72 100 q28 10 56 0 M68 128 q32 10 64 0 M74 154 q26 8 52 0" stroke="${hsl(40, 35, 62)}" stroke-width="3" fill="none"/>`;
    return o + face(100, 92, 0.9, mood === 'happy' ? 'sleep' : mood);
  }
  if (s <= 3){
    // 애벌레 — 마디가 는다
    const n = s + 2;
    for (let i = n - 1; i >= 1; i--){
      const x = 100 + i * 22 - (n - 1) * 8, y = 152 - (i % 2) * 4;
      o += `<circle cx="${x}" cy="${y}" r="${20 - i}" fill="${i % 2 ? body : hsl(90 + (h % 60), 50, 62)}" stroke="${dark}" stroke-width="2.2"/>`;
      o += `<rect x="${x-3}" y="${y + 14 - i}" width="6" height="8" rx="3" fill="${dark}"/>`;
    }
    const hx = 100 - (n - 1) * 8;
    if (s >= 3) o += `<path d="M${hx-10} 112 q-8 -16 -16 -18 M${hx+10} 112 q8 -16 16 -18" stroke="${dark}" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="${hx-26}" cy="94" r="4" fill="${hsl(h, 70, 65)}"/><circle cx="${hx+26}" cy="94" r="4" fill="${hsl(h, 70, 65)}"/>`;
    o += `<circle cx="${hx}" cy="134" r="28" fill="${body}" stroke="${dark}" stroke-width="2.5"/>`;
    return o + face(hx, 132, 0.85, mood);
  }
  // 나비 몸 (5~7)
  o += `<ellipse cx="100" cy="128" rx="14" ry="40" fill="${hsl(270, 25, 40)}"/>`;
  for (let i = 0; i < 4; i++) o += `<path d="M88 ${118 + i*12} h24" stroke="${hsl(270, 20, 55)}" stroke-width="2"/>`;
  o += `<path d="M92 72 q-12 -24 -24 -26 M108 72 q12 -24 24 -26" stroke="${hsl(270, 25, 40)}" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="68" cy="46" r="5" fill="${hsl(h, 70, 65)}"/><circle cx="132" cy="46" r="5" fill="${hsl(h, 70, 65)}"/>`;
  o += `<circle cx="100" cy="88" r="22" fill="${hsl(270, 30, 60)}" stroke="${hsl(270, 25, 40)}" stroke-width="2.5"/>`;
  o += face(100, 86, 0.75, mood);
  if (s >= 7) o += crown(100, 66, 12) + sparkle(30, 60, 6) + sparkle(172, 140, 6);
  return o;
}

function monster(s, h, mood){
  const body = hsl(h, 55, 72), dark = hsl(h, 40, 45);
  let o = '';
  if (s >= 6) o += aura(100, 110, 84, 15);
  if (s >= 5){
    // 박쥐 날개
    for (const k of [-1, 1]) o += `<path d="M${100 + k*30} 112 L${100 + k*86} ${80 - (s - 5)*10} L${100 + k*76} 120 L${100 + k*62} 112 L${100 + k*56} 134Z" fill="${hsl(h + 20, 45, 52)}" stroke="${dark}" stroke-width="2.2" stroke-linejoin="round"/>`;
  }
  if (s >= 6) o += `<path d="M74 172 q-6 -24 6 -36 q2 14 10 16 q-2 -18 12 -30 q2 22 14 26 q0 -12 8 -18 q8 20 2 42z" fill="#FF9A3C" opacity=".8"/>`;
  o += `<ellipse cx="100" cy="${G}" rx="50" ry="7" fill="rgba(0,0,0,.14)"/>`;
  // 꼬리 (4~)
  if (s >= 4) o += `<path d="M138 156 q30 4 30 -22 l8 6 l-6 -14 l-10 6" stroke="${dark}" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  // 말랑 몸 — 아래가 퍼진 방울
  const r = 46;
  o += `<path d="M${100 - r} 170 C${100 - r} 90 ${100 - r*0.6} 70 100 70 C${100 + r*0.6} 70 ${100 + r} 90 ${100 + r} 170 Q${100 + r*0.5} 180 100 174 Q${100 - r*0.5} 180 ${100 - r} 170Z" fill="${body}" stroke="${dark}" stroke-width="2.5"/>`;
  o += `<ellipse cx="80" cy="96" rx="10" ry="6" fill="#fff" opacity=".45"/>`;
  // 뿔 (2~)
  if (s >= 2){
    const hl = 12 + s * 3;
    o += `<path d="M74 84 q-8 ${-hl*0.6} -2 ${-hl} q10 ${hl*0.5} 14 ${hl*0.8}z" fill="${hsl(45, 70, 88)}" stroke="${dark}" stroke-width="2"/>`;
    o += `<path d="M126 84 q8 ${-hl*0.6} 2 ${-hl} q-10 ${hl*0.5} -14 ${hl*0.8}z" fill="${hsl(45, 70, 88)}" stroke="${dark}" stroke-width="2"/>`;
  }
  // 가시 (4~)
  if (s >= 4) for (const y of [110, 132, 154]) o += `<path d="M${100 + r - 2} ${y} l12 6 l-12 6z" fill="${dark}"/><path d="M${100 - r + 2} ${y} l-12 6 l12 6z" fill="${dark}"/>`;
  const eyes = s >= 3 ? 3 : s >= 2 ? 2 : 1;
  o += face(100, 122, 1.05, mood, eyes);
  if (s >= 3) o += `<path d="M90 140 l3 6 l3 -6 M104 140 l3 6 l3 -6" fill="#fff" stroke="none"/>`;
  if (s >= 7) o += crown(100, 70, 18, '#9B6CFF') + sparkle(30, 50, 7, '#FFB36B') + sparkle(170, 46, 6, '#FFB36B');
  return o;
}

const BODY = { plant, dog, cat, animal, bug, monster };

/** 지금 모습을 SVG 안쪽 글로. */
export function draw(p, mood = 'ok'){
  if (!p) return '';
  if (p.stage === 0) return drawEgg(p.type, Math.min(1, p.grow / (3 * 60000)), mood);
  return drawForm(p.type, p.stage, p.hue, mood);
}
export function drawForm(type, stage, hue = 0, mood = 'ok'){
  const k = (0.6 + 0.4 * (stage - 1) / 6).toFixed(3);
  const body = (BODY[type] || plant)(stage, hue, mood);
  return `<g transform="translate(100 ${G}) scale(${k}) translate(-100 -${G})">${body}</g>`;
}
export const svg = (inner, cls = '') => `<svg class="${cls}" viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${inner}</svg>`;
