window.BR.register('product_drop', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitWidth, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};

    const tStart = sc.start;
    const tDrop = wordTime(idx, sc.cue || cues.drop, 0.34);
    const tLock = wordTime(idx, cues.badge || cues.lock, 0.64) - 0.1;
    ctx._t = { tStart, tDrop, tLock };

    const headline = sc.headline || (ctx.brand.name || 'PRODUCT');
    const headSize = fitWidth(headline, 920, 108, 52, 0.64);
    const sub = sc.subheadline || 'built for clarity';
    const subSize = fitWidth(sub, 880, 48, 36, 0.56);
    const winTitle = sc.window_title || `${ctx.brand.name || 'Studio'} — Workspace`;
    const winLine1 = sc.window_line1 || 'One input in.';
    const winLine2 = sc.window_line2 || 'Ready to ship.';
    const dropPrompt = sc.drop_prompt || 'Drop your file here';
    const dropDone = sc.drop_done || 'Loaded & ready';
    const fileChip = sc.file_chip || 'recording.mp4';
    const badge1 = sc.badge_line1 || 'Local first';
    const badge2 = sc.badge_line2 || 'Private by default';
    const hasAsset = Boolean(sc.asset_uri);

    ctx._dropPrompt = dropPrompt;
    ctx._dropDone = dropDone;

    const isLight = ctx.theme && ctx.theme.polarity === 'light';
    const winBg = isLight ? colors.card : '#111317';
    const winHeaderBg = isLight ? colors.surfaceAlt : '#191c22';
    const dotCol = isLight ? 'rgba(18,18,22,0.18)' : 'rgba(255,255,255,0.18)';
    const dropBg = alpha(colors.accent, 0.05);

    const screenBody = hasAsset
      ? `<img src="${esc(sc.asset_uri)}" style="left:0;top:76px;width:920px;height:524px;object-fit:cover;display:block">`
      : `
        <div style="left:0;top:148px;width:920px;text-align:center;font:600 50px/1.22 var(--font-display);letter-spacing:-0.02em;color:${colors.fg}">
          ${esc(winLine1)}<br><span style="position:static;color:${colors.accent}">${esc(winLine2)}</span>
        </div>
        <div class="pd-drop" style="left:90px;top:312px;width:740px;height:212px;border:2px dashed ${colors.cardBorder};background:${dropBg};border-radius:22px;text-align:center;font:500 38px/208px var(--font-body);color:${colors.muted}">${esc(dropPrompt)}</div>
      `;

    el.innerHTML = `
      <div class="kicker pd-k" style="top:148px">${esc(sc.tag || ctx.brand.name || 'Product')}</div>
      <div class="big pd-h1" style="top:214px;font-size:${headSize}px;line-height:1.04">${esc(headline)}</div>
      <div class="big pd-h2" style="top:${headSize > 86 ? 338 : 318}px;font-size:${subSize}px;font-weight:500;letter-spacing:-0.01em;color:${colors.muted}">${esc(sub)}</div>

      <div class="pd-lap" style="left:80px;top:470px;width:920px;height:600px;transform-origin:50% 50%">
        <div style="left:0;top:0;width:920px;height:600px;border-radius:28px;background:${winBg};border:1.5px solid ${colors.cardBorder};box-shadow:0 36px 90px ${isLight ? 'rgba(18,18,22,0.12)' : 'rgba(0,0,0,0.45)'};overflow:hidden">
          <div style="left:0;top:0;width:920px;height:76px;background:${winHeaderBg};border-bottom:1.5px solid ${colors.cardBorder};display:flex;align-items:center;padding:0 30px;gap:22px">
            <div style="position:static;display:flex;gap:10px;flex-shrink:0">
              <div style="position:static;width:14px;height:14px;border-radius:50%;background:${dotCol}"></div>
              <div style="position:static;width:14px;height:14px;border-radius:50%;background:${dotCol}"></div>
              <div style="position:static;width:14px;height:14px;border-radius:50%;background:${dotCol}"></div>
            </div>
            <div style="position:static;flex:1;min-width:0;text-align:left;font:500 36px/1 var(--font-body);color:${colors.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(winTitle)}</div>
          </div>
          ${screenBody}
        </div>
      </div>

      ${!hasAsset ? `
        <div class="pd-ring" style="width:240px;height:240px;border-radius:50%;border:3px solid ${colors.accent};left:420px;top:700px"></div>
        <div class="chip pd-file" style="left:50%;transform:translateX(-50%);background:${colors.accent};color:${colors.onAccent};font-size:38px;padding:18px 36px;box-shadow:0 18px 44px ${alpha(colors.accent, 0.28)}">${esc(fileChip)}</div>
      ` : ''}

      <div class="card pd-lock" style="left:80px;top:1148px;width:920px;height:208px;padding:0 48px;display:flex;align-items:center;gap:36px">
        <div style="position:static;flex-shrink:0;width:104px;height:104px;border-radius:24px;background:${alpha(colors.accent, 0.14)};border:1.5px solid ${alpha(colors.accent, 0.35)};display:flex;align-items:center;justify-content:center">
          <svg style="position:static" width="48" height="54" viewBox="0 0 26 30">
            <path d="M6 13V8a7 7 0 0 1 14 0v5" fill="none" stroke="${colors.accentText || colors.accent}" stroke-width="2.5" stroke-linecap="round"/>
            <rect x="2" y="13" width="22" height="15" rx="4" fill="none" stroke="${colors.accentText || colors.accent}" stroke-width="2.5"/>
            <circle cx="13" cy="20.5" r="2.2" fill="${colors.accentText || colors.accent}"/>
          </svg>
        </div>
        <div style="position:static;flex:1;min-width:0">
          <div style="position:static;font:700 ${fitSize(badge1, 46, 22, 36)}px/1.15 var(--font-display);letter-spacing:-0.02em;color:${colors.fg}">${esc(badge1)}</div>
          <div style="position:static;margin-top:6px;font:500 ${fitSize(badge2, 38, 28, 36)}px/1.2 var(--font-body);color:${colors.muted}">${esc(badge2)}</div>
        </div>
      </div>
    `;

    return {};
  },

  render(T, _localT, ctx) {
    const { el, colors } = ctx;
    const { pr, quint, io, lerp, set, alpha } = window.BR;
    const { tStart, tDrop, tLock } = ctx._t;

    set(el.querySelector('.pd-k'), { opacity: quint(pr(T, tStart + 0.04, 0.35)) });
    const pH1 = quint(pr(T, tStart + 0.1, 0.5));
    set(el.querySelector('.pd-h1'), {
      opacity: pH1,
      transform: `translateY(${(1 - pH1) * 28}px)`
    });
    const pH2 = quint(pr(T, tStart + 0.25, 0.48));
    set(el.querySelector('.pd-h2'), {
      opacity: pH2,
      transform: `translateY(${(1 - pH2) * 20}px)`
    });

    const l = quint(pr(T, tStart + 0.18, 0.95));
    set(el.querySelector('.pd-lap'), {
      opacity: l,
      transform: `perspective(2000px) rotateY(${lerp(-10, -1.5, l) + Math.sin(T * 0.65) * 1.2}deg) rotateX(${lerp(8, 1.5, l)}deg) scale(${lerp(0.92, 1, l)}) translateY(${(1 - l) * 64}px)`
    });

    const fileEl = el.querySelector('.pd-file');
    if (fileEl) {
      const f = io(pr(T, tDrop, 0.68));
      set(fileEl, {
        top: lerp(420, 800, f) + 'px',
        opacity: pr(T, tDrop - 0.04, 0.16) * (1 - pr(T, tDrop + 0.72, 0.22)),
        transform: `translateX(-50%) scale(${lerp(1.06, 0.92, f)})`
      });
    }
    const ringEl = el.querySelector('.pd-ring');
    if (ringEl) {
      const r = pr(T, tDrop + 0.66, 0.58);
      set(ringEl, {
        opacity: r > 0 ? (1 - r) * 0.65 : 0,
        transform: `scale(${0.4 + r * 1.9})`
      });
    }

    const dropEl = el.querySelector('.pd-drop');
    if (dropEl) {
      const got = T > tDrop + 0.68;
      set(dropEl, {
        borderColor: got ? colors.accent : colors.cardBorder,
        background: got ? alpha(colors.accent, 0.10) : alpha(colors.accent, 0.04),
        color: got ? (colors.accentText || colors.accent) : colors.muted
      });
      dropEl.textContent = got ? ctx._dropDone : ctx._dropPrompt;
    }

    const pLock = quint(pr(T, tLock, 0.55));
    set(el.querySelector('.pd-lock'), {
      opacity: pLock,
      transform: `translateY(${(1 - pLock) * 44}px)`
    });
  }
});
