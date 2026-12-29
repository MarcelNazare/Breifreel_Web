window.BR.register('split_compare', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitWidth, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};
    const v = (ctx.variant || 0) % 2; // 0: vertical stack, 1: side-by-side columns
    ctx._v = v;

    const tStart = sc.start;
    const tLeft = wordTime(idx, cues.left, 0.16) - 0.08;
    const tVs = wordTime(idx, cues.vs, 0.42) - 0.08;
    const tRight = wordTime(idx, sc.cue || cues.right, 0.50) - 0.08;
    ctx._t = { tStart, tLeft, tVs, tRight };

    const headline = sc.headline || 'Side by side';
    const sub = sc.subheadline || '';
    const leftTitle = sc.left_title || 'Before';
    const rightTitle = sc.right_title || 'After';
    const vsLabel = sc.vs_label || 'VS';
    const leftItems = (sc.left_items && sc.left_items.length ? sc.left_items : [
      'Manual, slow setup',
      'Scattered tools and tabs',
      'Inconsistent output'
    ]).slice(0, 3);
    const rightItems = (sc.right_items && sc.right_items.length ? sc.right_items : [
      'Automated in seconds',
      'One clean workflow',
      'Ready to ship'
    ]).slice(0, 3);

    const headSize = fitWidth(headline, 920, 96, 50, 0.62);
    const subTop = 290;
    const bodyTop = sub ? 378 : 348;

    if (v === 1) {
      el.innerHTML = `
        <div class="big sc-h1" style="top:156px;font-size:${headSize}px">${esc(headline)}</div>
        ${sub ? `<div class="big sc-sub" style="top:${subTop}px;font-size:${fitWidth(sub, 860, 42, 36, 0.56)}px;font-weight:400;color:${colors.muted};letter-spacing:0">${esc(sub)}</div>` : ''}

        <div class="card sc-left" style="left:60px;top:${bodyTop}px;width:460px;height:960px;background:${colors.surfaceAlt};border-color:${colors.cardBorder};padding:48px 34px;display:flex;flex-direction:column;gap:34px">
          <div style="position:static;border-bottom:1.5px solid ${colors.cardBorder};padding-bottom:24px">
            <div style="position:static;font:600 36px/1.1 var(--font-body);color:${colors.muted};margin-bottom:10px">Before</div>
            <div style="position:static;font:700 ${fitSize(leftTitle, 44, 15, 36)}px/1.12 var(--font-display);letter-spacing:-0.02em;color:${colors.fg}">${esc(leftTitle)}</div>
          </div>
          ${leftItems.map(it => `
            <div style="position:static;display:flex;flex-direction:column;gap:8px">
              <div style="position:static;font:600 36px/1 var(--font-body);color:${colors.danger}">−</div>
              <div style="position:static;font:500 ${fitSize(it, 38, 22, 36)}px/1.28 var(--font-body);color:${colors.muted}">${esc(it)}</div>
            </div>
          `).join('')}
        </div>

        <div class="card sc-right" style="left:560px;top:${bodyTop}px;width:460px;height:960px;background:${colors.card};border-color:${alpha(colors.accent, 0.55)};padding:48px 34px;display:flex;flex-direction:column;gap:34px">
          <div style="position:static;border-bottom:1.5px solid ${alpha(colors.accent, 0.25)};padding-bottom:24px">
            <div style="position:static;font:600 36px/1.1 var(--font-body);color:${colors.accentText || colors.accent};margin-bottom:10px">After</div>
            <div style="position:static;font:700 ${fitSize(rightTitle, 44, 15, 36)}px/1.12 var(--font-display);letter-spacing:-0.02em;color:${colors.fg}">${esc(rightTitle)}</div>
          </div>
          ${rightItems.map(it => `
            <div style="position:static;display:flex;flex-direction:column;gap:8px">
              <div style="position:static;font:700 36px/1 var(--font-body);color:${colors.accentText || colors.accent}">✓</div>
              <div style="position:static;font:600 ${fitSize(it, 38, 22, 36)}px/1.28 var(--font-body);color:${colors.fg}">${esc(it)}</div>
            </div>
          `).join('')}
        </div>

        <div class="sc-vs" style="left:490px;top:${bodyTop + 426}px;width:100px;height:100px;border-radius:50%;background:${colors.bg};color:${colors.fg};border:1.5px solid ${colors.cardBorder};font:600 36px/96px var(--font-body);text-align:center;z-index:2">${esc(vsLabel)}</div>
      `;
    } else {
      el.innerHTML = `
        <div class="big sc-h1" style="top:156px;font-size:${headSize}px">${esc(headline)}</div>
        ${sub ? `<div class="big sc-sub" style="top:${subTop}px;font-size:${fitWidth(sub, 860, 42, 36, 0.56)}px;font-weight:400;color:${colors.muted};letter-spacing:0">${esc(sub)}</div>` : ''}

        <div class="card sc-left" style="left:80px;top:${bodyTop}px;width:920px;height:445px;background:${colors.surfaceAlt};border-color:${colors.cardBorder};padding:40px 48px">
          <div style="position:static;display:flex;align-items:baseline;justify-content:space-between;margin-bottom:26px;padding-bottom:18px;border-bottom:1.5px solid ${colors.cardBorder}">
            <span style="position:static;font:700 ${fitSize(leftTitle, 44, 22, 36)}px var(--font-display);letter-spacing:-0.02em;color:${colors.fg}">${esc(leftTitle)}</span>
            <span style="position:static;font:600 36px var(--font-body);color:${colors.muted}">Before</span>
          </div>
          ${leftItems.map(it => `
            <div style="position:static;display:flex;align-items:center;gap:22px;margin-bottom:22px">
              <span style="position:static;font:700 38px/1 var(--font-body);color:${colors.danger};flex-shrink:0;width:36px;text-align:center">−</span>
              <span style="position:static;font:500 ${fitSize(it, 38, 30, 36)}px/1.22 var(--font-body);color:${colors.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(it)}</span>
            </div>
          `).join('')}
        </div>

        <div class="sc-vs" style="left:480px;top:${bodyTop + 422}px;width:120px;height:68px;border-radius:999px;background:${colors.bg};color:${colors.muted};border:1.5px solid ${colors.cardBorder};font:600 36px/64px var(--font-body);text-align:center;z-index:2">${esc(vsLabel)}</div>

        <div class="card sc-right" style="left:80px;top:${bodyTop + 482}px;width:920px;height:465px;background:${colors.card};border-color:${alpha(colors.accent, 0.6)};padding:42px 48px">
          <div style="position:static;display:flex;align-items:baseline;justify-content:space-between;margin-bottom:26px;padding-bottom:18px;border-bottom:1.5px solid ${alpha(colors.accent, 0.25)}">
            <span style="position:static;font:700 ${fitSize(rightTitle, 44, 22, 36)}px var(--font-display);letter-spacing:-0.02em;color:${colors.fg}">${esc(rightTitle)}</span>
            <span style="position:static;font:600 36px var(--font-body);color:${colors.accentText || colors.accent}">After</span>
          </div>
          ${rightItems.map(it => `
            <div style="position:static;display:flex;align-items:center;gap:22px;margin-bottom:24px">
              <span style="position:static;font:700 38px/1 var(--font-body);color:${colors.accentText || colors.accent};flex-shrink:0;width:36px;text-align:center">✓</span>
              <span style="position:static;font:600 ${fitSize(it, 40, 30, 36)}px/1.22 var(--font-body);color:${colors.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(it)}</span>
            </div>
          `).join('')}
        </div>
      `;
    }

    return { flashTimes: [] };
  },

  render(T, _localT, ctx) {
    const { el } = ctx;
    const { pr, quint, lerp, set } = window.BR;
    const { tStart, tLeft, tVs, tRight } = ctx._t;

    const pH1 = quint(pr(T, tStart + 0.06, 0.44));
    set(el.querySelector('.sc-h1'), {
      opacity: pH1,
      transform: `translateY(${(1 - pH1) * 24}px)`
    });

    const pL = quint(pr(T, tLeft, 0.48));
    set(el.querySelector('.sc-left'), {
      opacity: pL,
      transform: `translateY(${(1 - pL) * 32}px)`
    });

    const pV = quint(pr(T, tVs, 0.36));
    set(el.querySelector('.sc-vs'), {
      opacity: pV,
      transform: `scale(${lerp(0.86, 1, pV)})`
    });

    const pR = quint(pr(T, tRight, 0.52));
    set(el.querySelector('.sc-right'), {
      opacity: pR,
      transform: `translateY(${(1 - pR) * 34}px)`
    });
  }
});
