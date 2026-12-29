window.BR.register('quote_card', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};
    const v = (ctx.variant || 0) % 2; // 0: centered editorial card, 1: open gallery pull-quote
    ctx._v = v;

    const tStart = sc.start;
    const tQuote = wordTime(idx, sc.cue || cues.quote, 0.2) - 0.08;
    const tAuthor = wordTime(idx, cues.author, 0.62) - 0.08;
    ctx._t = { tStart, tQuote, tAuthor };

    const tag = sc.tag || 'Customer voice';
    const quote = sc.quote || sc.headline || 'This changed how our entire team ships.';
    const author = sc.author || (ctx.brand.name || 'Customer');
    const role = sc.author_role || sc.subheadline || 'Verified user';
    const badge = sc.badge || '5.0 / 5';
    const initials = author.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();

    if (v === 1) {
      el.innerHTML = `
        <div class="kicker-left qc-tag" style="top:180px">${esc(tag)}</div>
        <div class="qc-box" style="left:70px;top:300px;width:940px">
          <div class="qc-mark" style="position:static;font:600 180px/0.75 var(--font-display);color:${colors.accentText || colors.accent};margin-bottom:16px">“</div>
          <div class="qc-text" style="position:static;font:600 ${fitSize(quote, 68, 76, 44)}px/1.24 var(--font-display);letter-spacing:-0.025em;color:${colors.fg}">${esc(quote)}</div>
          <div class="qc-bar" style="position:static;margin-top:58px;height:1.5px;width:0px;background:${colors.accent}"></div>
          <div class="qc-auth" style="position:static;margin-top:44px;display:flex;align-items:center;justify-content:space-between;gap:24px">
            <div style="position:static">
              <div style="position:static;font:700 42px/1.15 var(--font-body);color:${colors.fg}">${esc(author)}</div>
              <div style="position:static;margin-top:6px;font:400 36px/1.25 var(--font-body);color:${colors.muted}">${esc(role)}</div>
            </div>
            <div class="num" style="position:static;font:600 36px var(--font-body);color:${colors.accentText || colors.accent};white-space:nowrap">${esc(badge)}</div>
          </div>
        </div>
      `;
    } else {
      el.innerHTML = `
        <div class="kicker qc-tag" style="top:164px">${esc(tag)}</div>

        <div class="card qc-box" style="left:80px;top:290px;width:920px;min-height:920px;padding:84px 72px;display:flex;flex-direction:column;justify-content:space-between">
          <div style="position:static">
            <div class="qc-mark" style="position:static;font:600 156px/0.72 var(--font-display);color:${colors.accentText || colors.accent};margin-bottom:24px">“</div>
            <div class="qc-text" style="position:static;font:600 ${fitSize(quote, 60, 82, 42)}px/1.28 var(--font-display);letter-spacing:-0.02em;color:${colors.fg}">${esc(quote)}</div>
          </div>

          <div style="position:static;margin-top:56px">
            <div class="qc-bar" style="position:static;height:1.5px;width:0px;background:${colors.cardBorder};margin-bottom:44px"></div>
            <div class="qc-auth" style="position:static;display:flex;align-items:center;justify-content:space-between;gap:24px">
              <div style="position:static;display:flex;align-items:center;gap:24px;min-width:0">
                <div style="position:static;flex-shrink:0;width:88px;height:88px;border-radius:50%;background:${alpha(colors.accent, 0.14)};border:1.5px solid ${alpha(colors.accent, 0.35)};color:${colors.accentText || colors.accent};font:700 36px/84px var(--font-body);text-align:center">${esc(initials)}</div>
                <div style="position:static;min-width:0">
                  <div style="position:static;font:700 38px/1.15 var(--font-body);color:${colors.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(author)}</div>
                  <div style="position:static;margin-top:4px;font:400 36px/1.2 var(--font-body);color:${colors.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(role)}</div>
                </div>
              </div>
              <div class="num" style="position:static;font:600 36px var(--font-body);color:${colors.accentText || colors.accent};white-space:nowrap">${esc(badge)}</div>
            </div>
          </div>
        </div>
      `;
    }
    return {};
  },

  render(T, _localT, ctx) {
    const { el } = ctx;
    const { pr, quint, set } = window.BR;
    const { tStart, tQuote, tAuthor } = ctx._t;
    const v = ctx._v || 0;

    set(el.querySelector('.qc-tag'), { opacity: quint(pr(T, tStart + 0.05, 0.32)) });

    const pBox = quint(pr(T, tStart + 0.12, 0.52));
    set(el.querySelector('.qc-box'), {
      opacity: pBox,
      transform: `translateY(${(1 - pBox) * 32}px)`
    });

    set(el.querySelector('.qc-text'), {
      opacity: quint(pr(T, tQuote, 0.5))
    });

    set(el.querySelector('.qc-bar'), {
      width: ((v === 1 ? 240 : 776) * quint(pr(T, tQuote + 0.2, 0.55))) + 'px'
    });

    const pA = quint(pr(T, tAuthor, 0.48));
    set(el.querySelector('.qc-auth'), {
      opacity: pA,
      transform: `translateY(${(1 - pA) * 20}px)`
    });
  }
});
