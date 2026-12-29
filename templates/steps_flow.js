window.BR.register('steps_flow', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitWidth, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};
    const v = (ctx.variant || 0) % 3; // 0: vertical timeline, 1: staggered cards, 2: minimal editorial rows
    ctx._v = v;

    const tStart = sc.start;
    const items = (sc.items && sc.items.length ? sc.items : [
      'Connect your source',
      'Pick your format and tone',
      'Export ready to share'
    ]).slice(0, 4);
    const descs = (sc.step_descs && sc.step_descs.length ? sc.step_descs : []).slice(0, 4);

    const stepWords = cues.step_words || [];
    const stepTimes = items.map((_, i) => {
      const frac = 0.2 + (i * 0.56) / Math.max(1, items.length - 1);
      return wordTime(idx, stepWords[i] || (i === 0 ? sc.cue : null), frac) - 0.08;
    });
    for (let i = 1; i < stepTimes.length; i++) {
      stepTimes[i] = Math.max(stepTimes[i - 1] + 0.35, stepTimes[i]);
    }
    ctx._t = { tStart, stepTimes };
    ctx._count = items.length;

    const tag = sc.tag || 'How it works';
    const headline = sc.headline || 'Three simple steps';
    const sub = sc.subheadline || '';
    const headSize = fitWidth(headline, 920, 96, 50, 0.62);

    const topY = sub ? 458 : 408;
    const rowH = items.length <= 3 ? 250 : 206;
    const gap = items.length <= 3 ? 40 : 26;
    ctx._layout = { topY, rowH, gap };

    if (v === 2) {
      el.innerHTML = `
        <div class="kicker-left sf-tag" style="top:154px">${esc(tag)}</div>
        <div class="sf-h1" style="left:70px;top:220px;width:940px;font:700 ${headSize}px/1.06 var(--font-display);letter-spacing:-0.03em;color:${colors.fg}">${esc(headline)}</div>
        ${items.map((title, i) => {
          const y = 415 + i * (rowH + gap);
          const desc = descs[i] || '';
          return `
            <div class="sf-step" style="left:70px;top:${y}px;width:940px;height:${rowH}px;border-bottom:1.5px solid ${colors.cardBorder};display:flex;align-items:center;gap:42px;padding:18px 8px">
              <div class="sf-num num" style="position:static;flex-shrink:0;font:600 72px/1 var(--font-display);color:${colors.muted};width:110px">0${i + 1}</div>
              <div style="position:static;flex:1;min-width:0">
                <div style="position:static;font:700 ${fitSize(title, 44, 24, 36)}px/1.18 var(--font-display);letter-spacing:-0.015em;color:${colors.fg}">${esc(title)}</div>
                ${desc ? `<div style="position:static;margin-top:10px;font:400 36px/1.28 var(--font-body);color:${colors.muted}">${esc(desc)}</div>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      `;
    } else {
      el.innerHTML = `
        <div class="kicker sf-tag" style="top:152px">${esc(tag)}</div>
        <div class="big sf-h1" style="top:218px;font-size:${headSize}px">${esc(headline)}</div>
        ${sub ? `<div class="big sf-sub" style="top:340px;font-size:${fitWidth(sub, 860, 42, 36, 0.56)}px;font-weight:400;color:${colors.muted};letter-spacing:0">${esc(sub)}</div>` : ''}

        ${v === 0 ? `<div class="sf-line-track" style="left:164px;top:${topY + rowH / 2}px;width:2px;height:${(items.length - 1) * (rowH + gap)}px;background:${colors.cardBorder}"></div>` : ''}
        ${v === 0 ? `<div class="sf-line" style="left:164px;top:${topY + rowH / 2}px;width:2px;height:0px;background:${colors.accent}"></div>` : ''}

        ${items.map((title, i) => {
          const y = topY + i * (rowH + gap);
          const desc = descs[i] || '';
          const leftOffset = v === 1 ? (i % 2 ? 104 : 60) : 80;
          const cardW = v === 1 ? 916 : 920;
          return `
            <div class="card sf-step" style="left:${leftOffset}px;top:${y}px;width:${cardW}px;height:${rowH}px;padding:28px 40px;display:flex;align-items:center;gap:34px">
              <div class="sf-num num" style="position:static;flex-shrink:0;width:88px;height:88px;border-radius:50%;background:${colors.surfaceAlt};border:1.5px solid ${colors.cardBorder};color:${colors.fg};font:600 36px/84px var(--font-body);text-align:center">0${i + 1}</div>
              <div style="position:static;flex:1;min-width:0">
                <div style="position:static;font:700 ${fitSize(title, 42, 24, 36)}px/1.18 var(--font-display);letter-spacing:-0.015em;color:${colors.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(title)}</div>
                ${desc ? `<div style="position:static;margin-top:8px;font:400 36px/1.25 var(--font-body);color:${colors.muted};overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical">${esc(desc)}</div>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      `;
    }
    return {};
  },

  render(T, _localT, ctx) {
    const { el, colors } = ctx;
    const { pr, out, quint, set, alpha } = window.BR;
    const { tStart, stepTimes } = ctx._t;
    const { rowH, gap } = ctx._layout;
    const v = ctx._v || 0;

    set(el.querySelector('.sf-tag'), { opacity: quint(pr(T, tStart + 0.04, 0.3)) });
    const pH1 = quint(pr(T, tStart + 0.1, 0.48));
    set(el.querySelector('.sf-h1'), {
      opacity: pH1,
      transform: `translateY(${(1 - pH1) * 26}px)`
    });

    const lineEl = el.querySelector('.sf-line');
    if (lineEl) {
      const maxLineH = Math.max(0, (ctx._count - 1) * (rowH + gap));
      const lineP = out(pr(T, stepTimes[0], Math.max(0.7, stepTimes[ctx._count - 1] - stepTimes[0] + 0.25)));
      set(lineEl, { height: (maxLineH * lineP) + 'px' });
    }

    const steps = el.querySelectorAll('.sf-step');
    const nums = el.querySelectorAll('.sf-num');

    let activeIdx = -1;
    for (let i = 0; i < stepTimes.length; i++) {
      if (T >= stepTimes[i]) activeIdx = i;
    }

    steps.forEach((cardEl, i) => {
      const p = quint(pr(T, stepTimes[i], 0.46));
      const isActive = i === activeIdx;
      const isDone = i < activeIdx;
      if (v === 2) {
        set(cardEl, {
          opacity: p,
          transform: `translateY(${(1 - p) * 24}px)`,
          borderBottomColor: isActive ? colors.accent : colors.cardBorder
        });
        set(nums[i], { color: isActive ? (colors.accentText || colors.accent) : (isDone ? colors.fg : colors.muted) });
      } else {
        set(cardEl, {
          opacity: p,
          transform: `translateY(${(1 - p) * 30}px)`,
          borderColor: isActive ? alpha(colors.accent, 0.65) : colors.cardBorder
        });
        set(nums[i], {
          background: isActive ? colors.accent : (isDone ? alpha(colors.accent, 0.14) : colors.surfaceAlt),
          borderColor: (isActive || isDone) ? colors.accent : colors.cardBorder,
          color: isActive ? colors.onAccent : (isDone ? (colors.accentText || colors.accent) : colors.fg)
        });
      }
    });
  }
});
