window.BR.register('hook', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitWidth, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};

    const tTag = cues.tag ? wordTime(idx, cues.tag, 0.04) - 0.1 : sc.start + 0.05;
    const tMeh = wordTime(idx, cues.pain || sc.cue, 0.36) - 0.12;
    const tBill = wordTime(idx, cues.bills, 0.62) - 0.08;
    const tForever = wordTime(idx, cues.forever, 0.78) - 0.08;
    const tTwist = wordTime(idx, cues.twist, 0.87) - 0.05;
    ctx._t = { tTag, tMeh, tBill, tForever, tTwist };

    const tagText = sc.tag || sc.subheadline || 'The old way';
    const headline = sc.headline || 'Still waiting?';
    const headSize = fitWidth(headline, 920, 118, 56, 0.62);
    const counterSub = sc.counter_sub || 'still waiting...';
    const painBig = sc.pain_big || '3 MEH';
    const painParts = painBig.split(' ');
    const painLead = painParts[0] || '3';
    const painRest = painParts.slice(1).join(' ') || 'CLIPS';
    const painLine2 = sc.counter_label || 'CLIPS.';
    const painItems = (sc.pain_items && sc.pain_items.length ? sc.pain_items : ['—', '—', '—']).slice(0, 3);
    const billCount = Math.min(5, Math.max(2, sc.bill_count || 5));
    const billLabel = sc.bill_label || 'Month';
    const billStatus = sc.bill_status || 'CHARGED';
    const foreverWord = sc.pain_peak || 'FOREVER?';
    const twistLead = sc.twist_lead || "That's";
    const twistWord = sc.twist_word || 'backwards.';
    const twistSize = fitWidth(twistWord, 840, 128, 60, 0.62);

    const rowH = 128;
    const rowGap = 24;
    const billStartY = 500;
    ctx._billLayout = { billStartY, rowH, rowGap };

    el.innerHTML = `
      <div class="hk-a1" style="left:0;top:0;width:1080px;height:1920px">
        <div class="kicker hk-tag" style="top:190px;color:${colors.muted}">${esc(tagText)}</div>
        <div class="rule hk-rule" style="left:490px;top:256px;width:100px;background:${colors.accent}"></div>
        <div class="big hk-h1" style="top:310px;font-size:${headSize}px;line-height:1.05">${esc(headline)}</div>

        <div class="card hk-meter" style="left:80px;top:520px;width:920px;height:690px;padding:72px 64px">
          <div class="big num hk-pct" style="left:0;width:920px;top:120px;font-size:290px;letter-spacing:-0.05em;color:${colors.fg};line-height:1">0%</div>
          <div style="left:72px;top:465px;width:776px;height:16px;border-radius:999px;background:${colors.surfaceAlt};overflow:hidden">
            <div class="hk-bar" style="left:0;top:0;height:16px;width:0px;border-radius:999px;background:${colors.danger}"></div>
          </div>
          <div class="hk-eta" style="left:64px;width:792px;top:520px;text-align:center;font:500 40px/1.25 var(--font-body);color:${colors.muted}">${esc(counterSub)}</div>
        </div>
      </div>

      <div class="hk-a2" style="left:0;top:0;width:1080px;height:1920px">
        <div class="kicker" style="top:190px;color:${colors.muted}">${esc(tagText)}</div>
        <div class="big" style="top:280px;font-size:${fitWidth(painBig + ' ' + painLine2, 920, 128, 60, 0.6)}px;line-height:1.06">
          <span style="position:static;color:${colors.fg}">${esc(painLead)}</span>
          <span style="position:static;color:${colors.muted};font-weight:500"> ${esc(painRest)}</span>
        </div>
        <div class="big" style="top:420px;font-size:${fitWidth(painLine2, 920, 118, 56, 0.6)}px;color:${colors.accentText || colors.accent}">${esc(painLine2)}</div>

        ${painItems.map((item, i) => {
          const isEmoji = item.length <= 2;
          return `
            <div class="card hk-meh" style="left:80px;top:${640 + i * 228}px;width:920px;height:196px;padding:0 48px;display:flex;align-items:center;gap:36px">
              <div style="position:static;flex-shrink:0;width:112px;height:112px;border-radius:24px;background:${colors.surfaceAlt};display:flex;align-items:center;justify-content:center;font:700 ${isEmoji ? 58 : 42}px/1 var(--font-display);color:${colors.muted}">${esc(isEmoji ? item : `0${i + 1}`)}</div>
              <div style="position:static;flex:1;min-width:0;font:600 ${fitSize(item, 44, 26, 36)}px/1.2 var(--font-body);color:${colors.fg};overflow:hidden;text-overflow:ellipsis">${esc(isEmoji ? `${painRest} 0${i + 1}` : item)}</div>
              <div class="num" style="position:static;flex-shrink:0;font:600 36px/1 var(--font-body);color:${colors.muted}">0${i + 1}</div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="hk-a3" style="left:0;top:0;width:1080px;height:1920px">
        <div class="big hk-fv" style="top:250px;font-size:${fitWidth(foreverWord, 920, 128, 60, 0.62)}px;color:${colors.danger}">${esc(foreverWord)}</div>
        <div class="rule" style="left:460px;top:418px;width:160px;background:${alpha(colors.danger, 0.5)}"></div>
        ${Array.from({ length: billCount }, (_, i) => `
          <div class="card hk-bill" style="left:80px;top:${billStartY + i * (rowH + rowGap)}px;width:920px;height:${rowH}px;padding:0 44px;display:flex;align-items:center;justify-content:space-between;border-color:${alpha(colors.danger, 0.35)}">
            <span class="num" style="position:static;font:600 42px/1 var(--font-body);color:${colors.fg}">${esc(billLabel)} ${i + 1}</span>
            <span style="position:static;font:600 36px/1 var(--font-body);letter-spacing:0.04em;color:${colors.danger}">${esc(billStatus)}</span>
          </div>
        `).join('')}
      </div>

      <div class="hk-a4" style="left:0;top:0;width:1080px;height:1920px">
        <div class="hk-tw-wrap" style="left:70px;top:470px;width:940px;height:560px;border-radius:var(--card-radius);background:${colors.accent};color:${colors.onAccent};padding:72px 56px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;box-shadow:0 32px 80px ${alpha(colors.accent, 0.25)}">
          <div class="hk-tw1" style="position:static;text-align:center;font:500 ${fitWidth(twistLead, 820, 68, 42, 0.58)}px/1.1 var(--font-body);opacity:0.86">${esc(twistLead)}</div>
          <div class="hk-tw2" style="position:static;text-align:center;font:700 ${twistSize}px/1.02 var(--font-display);letter-spacing:-0.03em">${esc(twistWord)}</div>
        </div>
      </div>
    `;

    return { flashTimes: [tTwist - 0.15] };
  },

  render(T, localT, ctx) {
    const { el } = ctx;
    const { pr, out, quint, lerp, set, vis } = window.BR;
    const { tTag, tMeh, tBill, tForever, tTwist } = ctx._t;

    const a1 = el.querySelector('.hk-a1');
    const a2 = el.querySelector('.hk-a2');
    const a3 = el.querySelector('.hk-a3');
    const a4 = el.querySelector('.hk-a4');

    vis(a1, T < tMeh);
    vis(a2, T >= tMeh && T < tBill);
    vis(a3, T >= tBill && T < tTwist);
    vis(a4, T >= tTwist);

    const pIntro = quint(pr(T, tTag, 0.24));
    set(el.querySelector('.hk-tag'), { opacity: Math.max(0.85, pIntro), transform: `translateY(${(1 - pIntro) * 14}px)` });
    set(el.querySelector('.hk-rule'), { opacity: Math.max(0.85, pIntro), transform: `scaleX(${Math.max(0.5, pIntro)})` });
    set(el.querySelector('.hk-h1'), {
      opacity: Math.max(0.9, pr(T, tTag, 0.22)),
      transform: `translateY(${(1 - quint(pr(T, tTag, 0.34))) * 22}px)`
    });
    const pMeter = quint(pr(T, tTag + 0.04, 0.36));
    set(el.querySelector('.hk-meter'), {
      opacity: Math.max(0.92, pMeter),
      transform: `translateY(${(1 - pMeter) * 24}px) scale(${lerp(0.98, 1, pMeter)})`
    });
    const pct = Math.min(99, Math.floor(8 + Math.max(0, localT) * 16));
    el.querySelector('.hk-pct').textContent = pct + '%';
    set(el.querySelector('.hk-bar'), { width: Math.min(776, (pct / 100) * 776) + 'px' });
    set(el.querySelector('.hk-eta'), { opacity: 0.72 + 0.28 * Math.sin(T * 3.2) });

    el.querySelectorAll('.hk-meh').forEach((e, i) => {
      const p = quint(pr(T, tMeh + 0.06 + i * 0.12, 0.48));
      set(e, {
        opacity: p,
        transform: `translateY(${(1 - p) * 44}px)`
      });
    });

    const pFv = quint(pr(T, tForever, 0.45));
    set(el.querySelector('.hk-fv'), {
      opacity: Math.max(0.35, pFv),
      transform: `translateY(${(1 - pFv) * 20}px) scale(${lerp(0.96, 1, pFv)})`
    });
    el.querySelectorAll('.hk-bill').forEach((e, i) => {
      const p = quint(pr(T, tBill + i * 0.1, 0.42));
      set(e, {
        opacity: p,
        transform: `translateY(${(1 - p) * 28}px)`
      });
    });

    const q = quint(pr(T, tTwist, 0.55));
    set(el.querySelector('.hk-tw-wrap'), {
      opacity: q,
      transform: `translateY(${(1 - q) * 48}px) scale(${lerp(0.94, 1, q) + Math.max(0, T - tTwist) * 0.012})`
    });
  }
});
