/* 키보드가 열려도 화면이 바뀌지 않게 — 안드로이드 (사용자 요청)
 *
 * 아이폰은 키보드가 화면 위에 덮일 뿐 페이지 크기가 그대로다. 안드로이드(크롬 · 카카오톡 같은 앱 안 브라우저)는
 * 키보드만큼 페이지 높이를 줄여 버려서, 세로 화면이 '키 낮은 폰' · '가로 화면' 으로 읽혀 모양이 통째로 바뀌었다.
 *
 * 여기서는 입력칸에 커서가 있고 높이가 크게 줄면 키보드로 보고:
 *   - <html> 에 kb 를 달고, body 를 키보드 열기 전 높이(--fullh)로 붙들고,
 *   - 커서가 있는 칸이 키보드에 가리면 그만큼만 body 를 위로 민다 (아이폰과 같은 모습).
 * 높이로 갈리는 CSS(@media (max-height:N))는 :where(:root:not(.kb),:root.hN) 로 묶여 있어서,
 * 키보드가 열린 동안에는 키보드 열기 전 높이(hN = 그 높이가 N 이하)로 따진다.
 * 레이즈의 '길쭉한 폰' 모양(tall)도 여기서 정한다. */
(() => {
  const root = document.documentElement;
  const STEPS = [520, 560, 600, 620, 640, 660, 700];
  let full = 0, fullW = 0, kb = false, blurAt = 0, shift = 0, timer = 0;

  const isText = el => !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable ||
    (el.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i.test(el.type)));

  function classes() {
    for (const n of STEPS) root.classList.toggle('h' + n, full <= n);
    root.classList.toggle('tall', full >= 720 && fullW < full && fullW / full <= 10 / 18);
  }

  function place() {
    const b = document.body;
    if (!b) return;
    if (!kb) { if (shift) { shift = 0; b.style.transform = ''; } return; }
    const el = document.activeElement;
    const h = innerHeight;
    let need = 0;
    if (isText(el)) {
      const r = el.getBoundingClientRect();
      let bottom = r.bottom + shift;              // 밀기 전 자리
      // 같은 폼의 확인 단추까지 함께 보이면 더 좋다 (들어가면)
      const go = el.form && (el.form.querySelector('button[type=submit]') || [...el.form.querySelectorAll('button:not([type])')].pop());
      if (go && go.getClientRects().length) {
        const g = go.getBoundingClientRect();
        if (g.bottom > r.bottom && g.bottom - r.top < h - 16) bottom = g.bottom + shift;
      }
      need = Math.max(0, Math.min(full - h, bottom + 14 - h));
      // 칸이 위로 벗어나지는 않게
      need = Math.min(need, Math.max(0, r.top + shift - 8));
    }
    if (Math.abs(need - shift) > 0.5) {
      shift = need;
      b.style.transform = shift ? `translateY(${-shift}px)` : '';
    }
  }

  function measure() {
    const w = innerWidth, h = innerHeight;
    const typing = isText(document.activeElement);
    if (w !== fullW) { fullW = w; full = h; kb = false; }
    else if (h > full) full = h;
    const small = h < full - 110;
    if (typing && small) kb = true;
    else if (!small) { kb = false; if (!typing) full = h; }
    else if (!typing) {
      // 칸을 떠났는데 키보드가 아직 내려가는 중 — 잠깐 붙든다
      if (performance.now() - blurAt < 900) { clearTimeout(timer); timer = setTimeout(measure, 120); }
      else { kb = false; full = h; }
    }
    root.classList.toggle('kb', kb);
    root.style.setProperty('--fullh', full + 'px');
    classes();
    place();
    if (kb && (scrollY || document.body?.scrollTop)) { scrollTo(0, 0); if (document.body) document.body.scrollTop = 0; }
  }

  const later = () => { measure(); setTimeout(measure, 60); setTimeout(measure, 320); };
  addEventListener('resize', measure);
  window.visualViewport?.addEventListener('resize', measure);
  addEventListener('focusin', later);
  addEventListener('focusout', () => { blurAt = performance.now(); later(); });
  addEventListener('scroll', () => { if (kb && scrollY) scrollTo(0, 0); }, { passive: true });
  addEventListener('input', place, true);
  measure();
  if (!document.body) addEventListener('DOMContentLoaded', measure, { once: true });
})();
