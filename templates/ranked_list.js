window.BR.register('ranked_list', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitWidth, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};

    const tStart = sc.start;
    const tAI = wordTime(idx, cues.scan, 0.24);
    const tRank = wordTime(idx, cues.list, 0.37) - 0.1;
    const tBadges = wordTime(idx, cues.badges, 0.64) - 0.1;
    const tHero = wordTime(idx, sc.cue || cues.hero, 0.80) - 0.05;
    ctx._t = { tStart, tAI, tRank, tBadges, tHero };

    const headline = sc.headline || 'Your best';
    const subheadline = sc.subheadline || 'moments';
    const scanTitle = sc.scan_title || 'Transcribed';
    const scanSub = sc.scan_sub || 'on your laptop';
    const scanBadge = sc.scan_badge || 'Scoring moments';
    const lines = (sc.scan_lines && sc.scan_lines.length ? sc.scan_lines : [
      'Most teams report numbers and stop there.',
      'Context changes how people decide.',
      'Here is the framework that works:',
      'compare, explain, then take action.',
      'One tweak shifts the whole story.'
    ]).slice(0, 5);

    const items = (sc.items && sc.items.length ? sc.items : [
      'Why Volume Context Matters',
      'Building Dynamic Metrics',
      'Turning Visuals Into Filters',
      'Data Modeling That Flexes',
      'Handling Long-Tail Categories'
    ]).slice(0, 5);
    const scores = sc.scores && sc.scores.length ? sc.scores : items.map((_, i) => 94 - i);
    ctx._scores = scores;

    const defaultBadges = [
      { label: 'Contrarian takes', color: colors.tertiary || colors.accent },
      { label: 'Frameworks', color: colors.secondary || colors.accent },
      { label: 'Proof points', color: colors.accent }
    ];
    const badges = (sc.badges && sc.badges.length ? sc.badges : defaultBadges).slice(0, 3).map((b, i) => {
      if (typeof b === 'string') return { ...defaultBadges[i % 3], label: b };
      return {
        label: b.label,
        color: b.color || defaultBadges[i % 3].color
      };
    });
    ctx._badgeTimes = badges.map((_, i) => wordTime(idx, (cues.badge_words && cues.badge_words[i]) || null, 0.65 + i * 0.05) - 0.08);
    for (let i = 0; i < ctx._badgeTimes.length; i++) {
      ctx._badgeTimes[i] = Math.max(tBadges + i * 0.22, ctx._badgeTimes[i]);
    }

    const heroTitle = sc.hero_title || 'Ranked by';
    const heroSub = sc.hero_sub || 'impact score';
    const heroScore = sc.hero_score || scores[0] || 94;
    const heroCaption = sc.hero_caption || `#1 · ${items[0]}`;
    ctx._heroScore = heroScore;

    el.innerHTML = `
      <div class="rl-t1" style="left:0;top:0;width:1080px;height:1920px">
        <div class="kicker" style="top:148px">${esc(scanBadge)}</div>
        <div class="big" style="top:214px;font-size:${fitWidth(scanTitle, 920, 108, 52, 0.62)}px">${esc(scanTitle)}</div>
        <div class="big lm" style="top:338px;font-size:${fitWidth(scanSub, 880, 52, 36, 0.58)}px;font-weight:500">${esc(scanSub)}</div>

        <div style="left:80px;top:465px;width:920px;height:170px">
          ${Array.from({ length: 46 }, (_, i) => `<div class="rl-wb" style="left:${i * 20}px;width:8px;border-radius:4px;background:${alpha(colors.accent, 0.85)}"></div>`).join('')}
        </div>

        <div style="left:80px;top:690px;width:920px">
          ${lines.map((l, i) => `<div class="card rl-ln" style="left:0;top:${i * 114}px;width:920px;height:96px;border-radius:18px;font:500 36px/94px var(--font-body);padding:0 34px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:${colors.fg}">${esc(l)}</div>`).join('')}
        </div>
        <div class="rl-scan" style="left:80px;width:920px;height:3px;background:${colors.accent};box-shadow:0 0 28px 6px ${alpha(colors.accent, 0.45)}"></div>
      </div>

      <div class="rl-t2" style="left:0;top:0;width:1080px;height:1920px">
        <div class="big" style="top:156px;font-size:${fitWidth(headline, 920, 96, 50, 0.62)}px">${esc(headline)}</div>
        <div class="big lm" style="top:268px;font-size:${fitWidth(subheadline, 920, 72, 42, 0.6)}px;font-weight:500">${esc(subheadline)}</div>
        ${items.map((item, i) => `
          <div class="card rl-rk" style="left:80px;top:${418 + i * 184}px;width:920px;height:156px;padding:0 38px;display:flex;align-items:center;gap:30px">
            <div class="num" style="position:static;flex-shrink:0;font:600 44px/1 var(--font-display);color:${colors.muted};width:68px">0${i + 1}</div>
            <div style="position:static;flex:1;min-width:0;font:600 ${fitSize(item, 38, 28, 36)}px/1.2 var(--font-body);color:${colors.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(item)}</div>
            <div class="num rl-sv" style="position:static;flex-shrink:0;width:108px;height:76px;border-radius:16px;background:${i === 0 ? colors.accent : colors.surfaceAlt};color:${i === 0 ? colors.onAccent : colors.fg};font:700 40px/76px var(--font-body);text-align:center"></div>
          </div>
        `).join('')}
      </div>

      <div class="rl-t3" style="left:0;top:0;width:1080px;height:1920px">
        ${badges.map((b, i) => `
          <div class="card rl-bd" style="left:110px;top:${505 + i * 218}px;width:860px;height:178px;border-color:${alpha(b.color, 0.55)};padding:0 48px;display:flex;align-items:center;justify-content:space-between;background:${colors.card}">
            <span style="position:static;font:700 ${fitWidth(b.label, 620, 56, 38, 0.6)}px/1.1 var(--font-display);color:${colors.fg}">${esc(b.label)}</span>
            <span class="num" style="position:static;font:600 36px/1 var(--font-body);color:${b.color}">0${i + 1}</span>
          </div>
        `).join('')}
      </div>

      <div class="rl-t4" style="left:0;top:0;width:1080px;height:1920px">
        <div class="kicker" style="top:164px">${esc(heroSub)}</div>
        <div class="big" style="top:230px;font-size:${fitWidth(heroTitle, 920, 102, 52, 0.62)}px">${esc(heroTitle)}</div>
        <svg style="left:230px;top:430px" width="620" height="620" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="43" fill="none" stroke="${colors.surfaceAlt}" stroke-width="4.5"/>
          <circle class="rl-arc" cx="50" cy="50" r="43" fill="none" stroke="${colors.accent}" stroke-width="4.5" stroke-linecap="round" transform="rotate(-90 50 50)" stroke-dasharray="270.18"/>
        </svg>
        <div class="big num rl-num" style="top:610px;font-size:210px;letter-spacing:-0.05em;color:${colors.fg}">0</div>
        <div class="big" style="top:1110px;font-size:${fitSize(heroCaption, 46, 34, 36)}px;font-weight:500;letter-spacing:-0.01em;color:${colors.muted}">${esc(heroCaption)}</div>
      </div>
    `;
    return {};
  },

  render(T, _localT, ctx) {
    const { el, colors } = ctx;
    const { pr, out, quint, lerp, set, vis, alpha } = window.BR;
    const { tStart, tAI, tRank, tBadges, tHero } = ctx._t;

    const t1 = el.querySelector('.rl-t1');
    const t2 = el.querySelector('.rl-t2');
    const t3 = el.querySelector('.rl-t3');
    const t4 = el.querySelector('.rl-t4');

    vis(t1, T < tRank);
    vis(t2, T >= tRank && T < tHero);
    vis(t3, T >= tBadges && T < tHero);
    vis(t4, T >= tHero);

    el.querySelectorAll('.rl-wb').forEach((e, i) => {
      const h = 22 + 128 * Math.abs(Math.sin(i * 0.65 + T * 6.5) * Math.sin(i * 0.21 - T * 2.2));
      set(e, { height: h + 'px', top: (85 - h / 2) + 'px' });
    });

    el.querySelectorAll('.rl-ln').forEach((e, i) => {
      const s = tStart + 0.35 + i * 0.28;
      const p = quint(pr(T, s, 0.42));
      const hot = T > s && T < s + 0.38;
      set(e, {
        opacity: p,
        transform: `translateY(${(1 - p) * 24}px)`,
        background: hot ? alpha(colors.accent, 0.14) : colors.card,
        borderColor: hot ? colors.accent : colors.cardBorder,
        color: colors.fg
      });
    });

    set(el.querySelector('.rl-scan'), {
      display: T > tAI ? 'block' : 'none',
      top: (690 + ((Math.max(0, T - tAI) * 520) % 550)) + 'px'
    });

    el.querySelectorAll('.rl-rk').forEach((e, i) => {
      const s = tRank + 0.08 + i * 0.14;
      const p = quint(pr(T, s, 0.46));
      set(e, {
        opacity: p * (T > tBadges ? 0.18 : 1),
        transform: `translateY(${(1 - p) * 28}px)`,
        borderColor: i === 0 ? alpha(colors.accent, 0.65) : colors.cardBorder
      });
      e.querySelector('.rl-sv').textContent = Math.round((ctx._scores[i] || 90) * out(pr(T, s, 0.85)));
    });

    el.querySelectorAll('.rl-bd').forEach((e, i) => {
      const s = ctx._badgeTimes[i] || (tBadges + i * 0.28);
      const p = quint(pr(T, s, 0.42));
      set(e, {
        opacity: p,
        transform: `translateY(${(1 - p) * 32}px) scale(${lerp(0.96, 1, p)})`
      });
    });

    const h = out(pr(T, tHero, 1.1));
    const hs = ctx._heroScore;
    el.querySelector('.rl-num').textContent = Math.round(hs * h);
    el.querySelector('.rl-arc').style.strokeDashoffset = 270.18 * (1 - (hs / 100) * h);
    const pHero = quint(pr(T, tHero, 0.55));
    set(t4, {
      transformOrigin: '540px 740px',
      opacity: pHero,
      transform: `scale(${lerp(0.95, 1, pHero)})`
    });
  }
});
