window.BR.register('big_stat', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitWidth, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};
    const v = (ctx.variant || 0) % 3; // 0: hero card, 1: radial ring, 2: poster split
    ctx._v = v;

    const tStart = sc.start;
    const tStat = wordTime(idx, sc.cue || cues.stat, 0.22) - 0.1;
    const tBar = wordTime(idx, cues.bar, 0.48) - 0.08;
    const tPills = wordTime(idx, cues.items, 0.64) - 0.08;
    ctx._t = { tStart, tStat, tBar, tPills };

    const tag = sc.tag || 'Key metric';
    const headline = sc.headline || 'The numbers';
    const statRaw = String(sc.stat_value || '10x');
    const statLabel = sc.stat_label || sc.subheadline || 'Faster than before';
    const barPct = Math.max(5, Math.min(100, Number(sc.bar_pct ?? 84)));
    const barLabel = sc.bar_label || `${barPct}% impact`;
    const items = (sc.items && sc.items.length ? sc.items : []).slice(0, 3);

    const m = statRaw.match(/^([^0-9.-]*)([0-9]+(?:\.[0-9]+)?)(.*)$/);
    ctx._statParse = m
      ? { prefix: m[1], target: parseFloat(m[2]), decimals: (m[2].split('.')[1] || '').length, suffix: m[3] }
      : null;
    ctx._statRaw = statRaw;
    ctx._barPct = barPct;

    const headSize = fitWidth(headline, 920, 96, 50, 0.62);
    const numSize = fitWidth(statRaw, 780, 230, 108, 0.62);

    if (v === 1) {
      el.innerHTML = `
        <div class="kicker bs-tag" style="top:152px">${esc(tag)}</div>
        <div class="big bs-h1" style="top:216px;font-size:${headSize}px">${esc(headline)}</div>

        <svg class="bs-card" style="left:250px;top:375px" width="580" height="580" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="43" fill="none" stroke="${colors.surfaceAlt}" stroke-width="5"/>
          <circle class="bs-arc" cx="50" cy="50" r="43" fill="none" stroke="${colors.accent}" stroke-width="5" stroke-linecap="round" transform="rotate(-90 50 50)" stroke-dasharray="270.18" stroke-dashoffset="270.18"/>
        </svg>
        <div class="big num bs-num" style="top:545px;font-size:${fitWidth(statRaw, 420, 180, 88, 0.62)}px;color:${colors.fg};letter-spacing:-0.05em">${esc(statRaw)}</div>
        <div class="big bs-lbl" style="left:90px;width:900px;top:985px;font-size:${fitSize(statLabel, 46, 30, 36)}px;font-weight:500;line-height:1.25;letter-spacing:-0.01em;color:${colors.muted}">${esc(statLabel)}</div>

        ${items.length ? `
          <div style="left:80px;top:1145px;width:920px;display:flex;flex-direction:column;gap:18px">
            ${items.map((item, i) => `
              <div class="card bs-pill" style="position:static;width:920px;padding:24px 36px;display:flex;align-items:center;justify-content:space-between">
                <span style="position:static;font:600 ${fitSize(item, 38, 30, 36)}px/1.2 var(--font-body);color:${colors.fg}">${esc(item)}</span>
                <span class="num" style="position:static;font:500 36px/1 var(--font-body);color:${colors.accentText || colors.accent}">0${i + 1}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      `;
    } else if (v === 2) {
      el.innerHTML = `
        <div class="kicker-left bs-tag" style="top:156px">${esc(tag)}</div>
        <div class="bs-h1" style="left:70px;top:222px;width:940px;font:700 ${headSize}px/1.06 var(--font-display);letter-spacing:-0.03em;color:${colors.fg}">${esc(headline)}</div>

        <div class="bs-card" style="left:70px;top:405px;width:940px;height:430px;background:${colors.accent};color:${colors.onAccent};border-radius:var(--card-radius);padding:56px 60px;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 28px 70px ${alpha(colors.accent, 0.22)}">
          <div class="bs-num num" style="position:static;font:700 ${numSize}px/0.95 var(--font-display);letter-spacing:-0.05em">${esc(statRaw)}</div>
          <div class="bs-lbl" style="position:static;font:500 ${fitSize(statLabel, 44, 34, 36)}px/1.2 var(--font-body);opacity:0.9">${esc(statLabel)}</div>
        </div>

        <div style="left:70px;top:882px;width:940px;height:14px;border-radius:999px;background:${colors.surfaceAlt};overflow:hidden">
          <div class="bs-bar" style="left:0;top:0;height:14px;width:0px;border-radius:999px;background:${colors.accent}"></div>
        </div>
        <div style="left:70px;top:918px;width:940px;text-align:right;font:500 36px/1 var(--font-body);color:${colors.muted}">${esc(barLabel)}</div>

        ${items.length ? `
          <div style="left:70px;top:994px;width:940px">
            ${items.map((item, i) => `
              <div class="bs-pill" style="left:0;top:${i * 124}px;width:940px;height:106px;border-bottom:1.5px solid ${colors.cardBorder};display:flex;align-items:center;justify-content:space-between;padding:0 8px">
                <span style="position:static;font:600 ${fitSize(item, 40, 30, 36)}px/1.2 var(--font-body);color:${colors.fg}">${esc(item)}</span>
                <span style="position:static;color:${colors.accentText || colors.accent};font:600 38px var(--font-display)">→</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      `;
    } else {
      el.innerHTML = `
        <div class="kicker bs-tag" style="top:156px">${esc(tag)}</div>
        <div class="big bs-h1" style="top:222px;font-size:${headSize}px">${esc(headline)}</div>

        <div class="card bs-card" style="left:80px;top:395px;width:920px;height:${items.length ? 595 : 700}px;padding:64px 64px">
          <div class="big num bs-num" style="left:0;width:920px;top:${items.length ? 58 : 112}px;font-size:${numSize}px;color:${colors.accentText || colors.accent};letter-spacing:-0.05em;line-height:1">${esc(statRaw)}</div>
          <div class="big bs-lbl" style="left:56px;width:808px;top:${items.length ? 305 : 378}px;font-size:${fitSize(statLabel, 46, 32, 36)}px;font-weight:500;letter-spacing:-0.01em;line-height:1.25;color:${colors.fg}">${esc(statLabel)}</div>
          <div style="left:64px;top:${items.length ? 462 : 532}px;width:792px;height:16px;border-radius:999px;background:${colors.surfaceAlt};overflow:hidden">
            <div class="bs-bar" style="left:0;top:0;height:16px;width:0px;border-radius:999px;background:${colors.accent}"></div>
          </div>
          <div style="left:64px;top:${items.length ? 502 : 572}px;width:792px;text-align:right;font:500 36px/1 var(--font-body);color:${colors.muted}">${esc(barLabel)}</div>
        </div>

        ${items.length ? `
          <div style="left:80px;top:1032px;width:920px">
            ${items.map((item, i) => `
              <div class="card bs-pill" style="left:0;top:${i * 124}px;width:920px;height:104px;padding:0 40px;display:flex;align-items:center;justify-content:space-between">
                <span style="position:static;font:600 ${fitSize(item, 38, 32, 36)}px/1.2 var(--font-body);color:${colors.fg}">${esc(item)}</span>
                <span class="num" style="position:static;color:${colors.accentText || colors.accent};font:600 36px var(--font-body)">0${i + 1}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      `;
    }

    return { flashTimes: [] };
  },

  render(T, _localT, ctx) {
    const { el } = ctx;
    const { pr, out, quint, lerp, set } = window.BR;
    const { tStart, tStat, tBar, tPills } = ctx._t;
    const v = ctx._v || 0;

    set(el.querySelector('.bs-tag'), { opacity: quint(pr(T, tStart + 0.04, 0.32)) });
    const pH1 = quint(pr(T, tStart + 0.1, 0.48));
    set(el.querySelector('.bs-h1'), {
      opacity: pH1,
      transform: `translateY(${(1 - pH1) * 26}px)`
    });
    const pCard = quint(pr(T, tStart + 0.18, 0.56));
    set(el.querySelector('.bs-card'), {
      opacity: pCard,
      transform: `translateY(${(1 - pCard) * 32}px) scale(${lerp(0.96, 1, pCard)})`
    });

    const pStat = out(pr(T, tStat, 0.72));
    const numEl = el.querySelector('.bs-num');
    if (ctx._statParse) {
      const { prefix, target, decimals, suffix } = ctx._statParse;
      const val = (target * pStat).toFixed(decimals);
      numEl.textContent = `${prefix}${val}${suffix}`;
    }
    set(numEl, { opacity: pr(T, tStat - 0.05, 0.28) });

    const pBar = quint(pr(T, tBar, 0.72));
    const arcEl = el.querySelector('.bs-arc');
    if (arcEl) {
      arcEl.setAttribute('stroke-dashoffset', String(270.18 * (1 - (ctx._barPct / 100) * pBar)));
    }
    const barEl = el.querySelector('.bs-bar');
    if (barEl) {
      const maxW = v === 2 ? 940 : 792;
      set(barEl, { width: (maxW * (ctx._barPct / 100) * pBar) + 'px' });
    }

    el.querySelectorAll('.bs-pill').forEach((e, i) => {
      const p = quint(pr(T, tPills + i * 0.12, 0.45));
      set(e, {
        opacity: p,
        transform: `translateY(${(1 - p) * 28}px)`
      });
    });
  }
});
