window.BR.register('feature_grid', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitWidth, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};

    const tStart = sc.start;
    const tGrid = wordTime(idx, sc.cue || cues.grid, 0.2) - 0.08;
    ctx._t = { tStart, tGrid };

    const tag = sc.tag || 'Built for clarity';
    const headline = sc.headline || 'What you get';
    const headSize = fitWidth(headline, 920, 96, 50, 0.62);
    const items = (sc.items && sc.items.length ? sc.items : [
      'Fast setup',
      'Zero lock-in',
      'Clean exports',
      'Full control'
    ]).slice(0, 4);
    const descs = (sc.feature_descs && sc.feature_descs.length ? sc.feature_descs : []);
    const hasAsset = Boolean(sc.asset_uri);

    const gridTop = hasAsset ? 720 : 400;
    const isTwoCol = items.length === 4 && !hasAsset;

    el.innerHTML = `
      <div class="kicker fg-tag" style="top:152px">${esc(tag)}</div>
      <div class="big fg-h1" style="top:218px;font-size:${headSize}px">${esc(headline)}</div>

      ${hasAsset ? `
        <div class="card fg-img" style="left:80px;top:368px;width:920px;height:316px;overflow:hidden;border-radius:26px">
          <img src="${esc(sc.asset_uri)}" style="width:100%;height:100%;object-fit:cover;display:block">
        </div>
      ` : ''}

      ${items.map((title, i) => {
        const desc = descs[i] || '';
        if (isTwoCol) {
          const col = i % 2;
          const row = Math.floor(i / 2);
          return `
            <div class="card fg-card" style="left:${80 + col * 474}px;top:${gridTop + row * 470}px;width:446px;height:440px;padding:44px 38px;display:flex;flex-direction:column;justify-content:space-between">
              <div class="num" style="position:static;font:600 36px/1 var(--font-body);color:${colors.accentText || colors.accent}">0${i + 1}</div>
              <div style="position:static">
                <div style="position:static;font:700 ${fitSize(title, 44, 15, 36)}px/1.15 var(--font-display);letter-spacing:-0.02em;color:${colors.fg}">${esc(title)}</div>
                ${desc ? `<div style="position:static;margin-top:14px;font:400 36px/1.28 var(--font-body);color:${colors.muted};overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical">${esc(desc)}</div>` : ''}
              </div>
            </div>
          `;
        }
        const rowH = hasAsset ? 204 : 230;
        const gap = 24;
        return `
          <div class="card fg-card" style="left:80px;top:${gridTop + i * (rowH + gap)}px;width:920px;height:${rowH}px;padding:30px 42px;display:flex;align-items:center;gap:36px">
            <div class="num" style="position:static;flex-shrink:0;width:88px;height:88px;border-radius:20px;background:${alpha(colors.accent, 0.12)};border:1.5px solid ${alpha(colors.accent, 0.28)};color:${colors.accentText || colors.accent};font:600 38px/84px var(--font-body);text-align:center">0${i + 1}</div>
            <div style="position:static;flex:1;min-width:0">
              <div style="position:static;font:700 ${fitSize(title, 42, 24, 36)}px/1.18 var(--font-display);letter-spacing:-0.015em;color:${colors.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(title)}</div>
              ${desc ? `<div style="position:static;margin-top:8px;font:400 36px/1.25 var(--font-body);color:${colors.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(desc)}</div>` : ''}
            </div>
          </div>
        `;
      }).join('')}
    `;
    return {};
  },

  render(T, _localT, ctx) {
    const { el } = ctx;
    const { pr, quint, lerp, set } = window.BR;
    const { tStart, tGrid } = ctx._t;

    set(el.querySelector('.fg-tag'), { opacity: quint(pr(T, tStart + 0.04, 0.3)) });
    const pH1 = quint(pr(T, tStart + 0.1, 0.48));
    set(el.querySelector('.fg-h1'), {
      opacity: pH1,
      transform: `translateY(${(1 - pH1) * 26}px)`
    });

    const imgEl = el.querySelector('.fg-img');
    if (imgEl) {
      const pImg = quint(pr(T, tStart + 0.18, 0.52));
      set(imgEl, {
        opacity: pImg,
        transform: `scale(${lerp(0.96, 1, pImg)})`
      });
    }

    el.querySelectorAll('.fg-card').forEach((c, i) => {
      const p = quint(pr(T, tGrid + i * 0.12, 0.48));
      set(c, {
        opacity: p,
        transform: `translateY(${(1 - p) * 34}px)`
      });
    });
  }
});
