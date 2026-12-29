window.BR.register('reframe', {
  build(ctx) {
    const { el, sc, idx, colors } = ctx;
    const { esc, wordTime, fitWidth, speakerSVG, alpha } = window.BR;
    const cues = sc.cues || {};

    const tReframe = wordTime(idx, sc.cue || cues.reframe, 0.04);
    const tBurn = wordTime(idx, cues.caption, 0.22);
    const tExport = wordTime(idx, cues.export, 0.38) - 0.1;
    const tNo1 = wordTime(idx, cues.no1, 0.62) - 0.1;
    const tNo2 = wordTime(idx, cues.no2, 0.80) - 0.2;
    ctx._t = { tReframe, tBurn, tExport, tNo1, tNo2 };

    const titles = sc.phase_titles && sc.phase_titles.length >= 3
      ? sc.phase_titles
      : [sc.headline || 'Reframe', 'Caption', 'Export'];
    ctx._titles = titles;

    const capWords = sc.caption_words && sc.caption_words.length >= 3
      ? sc.caption_words
      : ['Context', 'beats', 'volume'];
    ctx._capWords = capWords;

    const clipCount = Math.min(9, Math.max(3, sc.clip_count || 9));
    const clipPrefix = sc.clip_prefix || 'Clip';
    const noItems = (sc.no_items && sc.no_items.length ? sc.no_items : [
      ['No upload', 'queues'],
      ['No per-minute', 'credits']
    ]).slice(0, 2);
    const footnote = sc.footnote || (sc.asset_uri ? '' : 'Illustrative clips');

    const mediaHTML = sc.asset_uri
      ? `<img src="${esc(sc.asset_uri)}" style="width:100%;height:100%;object-fit:cover;display:block">`
      : speakerSVG(1600, 900, 'rf' + idx, colors.accent);

    const gridMedia = (i) => sc.asset_uri
      ? `<img src="${esc(sc.asset_uri)}" style="width:280px;height:316px;object-fit:cover;display:block">`
      : speakerSVG(280, 316, `rfm${idx}_${i}`, colors.accent);

    const selBorder = alpha(colors.fg, 0.65);

    el.innerHTML = `
      <div class="big rf-h4" style="top:160px;font-size:${fitWidth(titles[0], 920, 108, 52, 0.62)}px">${esc(titles[0])}</div>
      <div class="rf-frame" style="overflow:hidden;border:2px solid ${alpha(colors.accent, 0.85)};box-shadow:0 32px 80px rgba(0,0,0,0.32)">
        <div class="rf-fin" style="top:0">${mediaHTML}</div>
        <div class="rf-pc" style="left:48px;right:48px;text-align:center;font:700 48px/1.24 var(--font-display);color:#f8f9fa;background:rgba(12,13,16,0.82);border:1.5px solid rgba(255,255,255,0.16);border-radius:20px;padding:18px 28px;box-shadow:0 16px 40px rgba(0,0,0,0.35)"></div>
      </div>
      <div class="rf-sel" style="border:3px dashed ${selBorder};border-radius:20px"></div>
      <div class="rf-gridp" style="left:0;top:0;width:1080px;height:1920px">
        ${Array.from({ length: clipCount }, (_, i) => `
          <div class="rf-mp" style="width:280px;height:316px;border-radius:24px;overflow:hidden;border:1.5px solid ${colors.cardBorder};background:${colors.card}">
            ${gridMedia(i)}
            <div style="left:16px;bottom:16px;right:16px;text-align:center;font:600 36px/1.15 var(--font-body);color:#f8f9fa;background:rgba(12,13,16,0.78);border-radius:12px;padding:8px 12px">${esc(clipPrefix)} ${i + 1}</div>
          </div>
        `).join('')}
      </div>
      <div class="rf-shade" style="left:0;top:0;width:1080px;height:1920px;background:${colors.bg}"></div>
      ${noItems.map((pair, i) => `
        <div class="card rf-no" style="left:80px;top:${i === 0 ? 410 : 810}px;width:920px;height:330px;padding:56px 52px;display:flex;flex-direction:column;justify-content:center;gap:10px">
          <div style="position:static;font:500 ${fitWidth(pair[0], 800, 56, 38, 0.58)}px/1.1 var(--font-body);color:${colors.muted}">${esc(pair[0])}</div>
          <div style="position:static;font:700 ${fitWidth(pair[1], 800, 108, 52, 0.62)}px/1.02 var(--font-display);color:${colors.fg};letter-spacing:-0.03em">${esc(pair[1])}</div>
          <div class="rf-stk" style="left:52px;top:172px;height:8px;width:0px;background:${colors.danger};border-radius:999px"></div>
        </div>
      `).join('')}
      ${footnote ? `<div class="rf-ill" style="left:80px;top:1388px;width:920px;text-align:center;font:500 36px/1 var(--font-body);color:${colors.muted}">${esc(footnote)}</div>` : ''}
    `;
    return {};
  },

  render(T, _localT, ctx) {
    const { el, colors } = ctx;
    const { pr, out, quint, io, lerp, set, vis, esc, fitWidth } = window.BR;
    const { tReframe, tBurn, tExport, tNo1, tNo2 } = ctx._t;

    const m = io(pr(T, tReframe + 0.55, 0.72));
    const x = lerp(80, 210, m);
    const y = lerp(520, 340, m);
    const w = lerp(920, 660, m);
    const h = lerp(518, 980, m);

    const frame = el.querySelector('.rf-frame');
    set(frame, {
      left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px',
      borderRadius: lerp(24, 38, m) + 'px', display: T < tExport ? 'block' : 'none'
    });
    const fin = el.querySelector('.rf-fin');
    const scRatio = h / 900;
    const sv = fin.firstElementChild;
    if (sv && sv.tagName.toLowerCase() === 'svg') {
      set(fin, { width: 1600 * scRatio + 'px', height: h + 'px', left: (w - 1600 * scRatio) / 2 + 'px' });
      sv.setAttribute('width', 1600 * scRatio);
      sv.setAttribute('height', h);
    } else {
      set(fin, { width: w + 'px', height: h + 'px', left: '0px' });
    }

    const s = out(pr(T, tReframe, 0.5));
    set(el.querySelector('.rf-sel'), {
      display: T > tReframe - 0.08 && T < tReframe + 1.15 ? 'block' : 'none',
      left: lerp(80, 394, s) + 'px', top: '520px',
      width: lerp(920, 292, s) + 'px', height: '518px',
      opacity: 1 - pr(T, tReframe + 0.85, 0.25)
    });

    const h4 = el.querySelector('.rf-h4');
    const activeTitle = T < tBurn - 0.1 ? ctx._titles[0] : (T < tExport ? ctx._titles[1] : ctx._titles[2]);
    h4.textContent = activeTitle;
    h4.style.fontSize = fitWidth(activeTitle, 920, 108, 52, 0.62) + 'px';
    set(h4, { opacity: T < tNo1 ? 1 : 0 });

    const [cw0, cw1, cw2] = ctx._capWords;
    const k = T < tBurn + 0.3 ? tBurn : (T < tBurn + 0.75 ? tBurn + 0.3 : tBurn + 0.75);
    const pc = el.querySelector('.rf-pc');
    set(pc, {
      display: T >= tBurn ? 'block' : 'none',
      top: '680px',
      transform: `scale(${lerp(0.95, 1, quint(pr(T, k, 0.28)))})`
    });
    pc.innerHTML = T < tBurn + 0.3
      ? esc(cw0)
      : (T < tBurn + 0.75
        ? `<span style="position:static;color:${colors.accent}">${esc(cw1)}</span>`
        : `${esc(cw0)} ${esc(cw1)}<br><span style="position:static;color:${colors.accent}">${esc(cw2)}</span>`);

    const gp = el.querySelector('.rf-gridp');
    vis(gp, T >= tExport);
    el.querySelectorAll('.rf-mp').forEach((e, i) => {
      const p = quint(pr(T, tExport + i * 0.06, 0.48));
      const tx = 86 + (i % 3) * 314;
      const ty = 340 + Math.floor(i / 3) * 340;
      set(e, {
        left: lerp(400, tx, p) + 'px', top: lerp(620, ty, p) + 'px',
        opacity: p,
        transform: `scale(${lerp(0.85, 1, p)})`
      });
    });

    set(el.querySelector('.rf-shade'), {
      opacity: 0.94 * pr(T, tNo1, 0.28),
      display: T > tNo1 ? 'block' : 'none'
    });

    el.querySelectorAll('.rf-no').forEach((e, i) => {
      const st = i ? tNo2 : tNo1;
      const p = quint(pr(T, st, 0.44));
      set(e, {
        opacity: p,
        transform: `translateY(${(1 - p) * 32}px)`
      });
      e.querySelector('.rf-stk').style.width = (816 * out(pr(T, st + 0.3, 0.35))) + 'px';
    });

    const ill = el.querySelector('.rf-ill');
    if (ill) vis(ill, T < tNo1);
  }
});
