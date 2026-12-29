window.BR.register('end_card', {
  build(ctx) {
    const { el, sc, idx, colors, brand } = ctx;
    const { esc, wordTime, fitWidth, fitSize, alpha } = window.BR;
    const cues = sc.cues || {};
    const v = (ctx.variant || 0) % 2; // 0: serene halo wordmark, 1: gallery poster card
    ctx._v = v;

    const tStart = sc.start;
    const tCta = wordTime(idx, sc.cue || cues.cta, 0.42) - 0.05;
    ctx._t = { tStart, tCta };

    const productName = sc.product_name || brand.name || 'BriefReel';
    const logoText = sc.logo_text || brand.logo_text || productName.charAt(0).toUpperCase();
    const cta = sc.cta || sc.headline || 'Try it now.';
    const sub = sc.subheadline || brand.tagline || '';

    const hasBrandLogo = Boolean(brand.logo_uri);
    const logoUri = hasBrandLogo ? brand.logo_uri : '';
    const hasPreviewImg = Boolean(sc.asset_uri && sc.asset_uri !== brand.logo_uri);
    const logoInner = logoUri
      ? `<img src="${esc(logoUri)}" style="width:100%;height:100%;object-fit:cover;display:block;border-radius:42px">`
      : esc(logoText);

    if (v === 1) {
      el.innerHTML = `
        <div class="ec-poster" style="left:80px;top:240px;width:920px;height:1080px;border-radius:var(--card-radius);background:${colors.accent};color:${colors.onAccent};padding:84px 72px;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 36px 90px ${alpha(colors.accent, 0.24)}">
          <div style="position:static;display:flex;align-items:center;gap:28px">
            <div class="ec-logo" style="position:static;flex-shrink:0;width:116px;height:116px;border-radius:28px;background:${colors.onAccent};color:${colors.accent};font:700 64px/116px var(--font-display);text-align:center;overflow:hidden">${logoInner}</div>
            <div class="ec-nm" style="position:static;font:700 ${fitWidth(productName, 600, 66, 40, 0.6)}px/1.05 var(--font-display);letter-spacing:-0.03em">${esc(productName)}</div>
          </div>
          <div class="ec-bo" style="position:static;font:700 ${fitWidth(cta, 770, 128, 56, 0.6)}px/1.02 var(--font-display);letter-spacing:-0.035em">${esc(cta)}</div>
          <div style="position:static">
            <div style="position:static;height:1.5px;width:120px;background:${colors.onAccent};opacity:0.35;margin-bottom:28px"></div>
            <div class="ec-kp" style="position:static;font:500 ${fitSize(sub, 40, 34, 36)}px/1.3 var(--font-body);opacity:0.9">${esc(sub)}</div>
          </div>
        </div>
      `;
    } else if (hasPreviewImg) {
      el.innerHTML = `
        <div class="ec-logo" style="left:450px;top:172px;width:180px;height:180px;border-radius:42px;background:${colors.accent};color:${colors.onAccent};font:700 100px/180px var(--font-display);text-align:center;box-shadow:0 24px 70px ${alpha(colors.accent, 0.25)};overflow:hidden">${logoInner}</div>
        <div class="big ec-nm" style="top:405px;font-size:${fitWidth(productName, 920, 114, 54, 0.62)}px;letter-spacing:-0.035em;color:${colors.fg}">${esc(productName)}</div>
        <div class="big lm ec-bo" style="top:545px;font-size:${fitWidth(cta, 920, 74, 42, 0.6)}px;font-weight:600;letter-spacing:-0.02em">${esc(cta)}</div>
        <div class="card ec-preview" style="left:110px;top:675px;width:860px;height:460px;border-radius:26px;overflow:hidden;box-shadow:0 30px 76px rgba(0,0,0,0.18)">
          <img src="${esc(sc.asset_uri)}" style="width:100%;height:100%;object-fit:cover;display:block">
        </div>
        <div class="rule ec-rule" style="left:460px;top:1182px;width:160px;background:${colors.cardBorder}"></div>
        <div class="big ec-kp" style="top:1218px;font-size:${fitSize(sub, 40, 34, 36)}px;font-weight:400;letter-spacing:0;color:${colors.muted};line-height:1.3">${esc(sub)}</div>
      `;
    } else {
      el.innerHTML = `
        <svg class="ec-orb" style="left:290px;top:255px" width="500" height="500" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="47" fill="none" stroke="${alpha(colors.accent, 0.22)}" stroke-width="0.6"/>
          <circle cx="50" cy="50" r="37" fill="none" stroke="${alpha(colors.accent, 0.35)}" stroke-width="0.6" stroke-dasharray="14 8"/>
        </svg>
        <div class="ec-logo" style="left:430px;top:395px;width:220px;height:220px;border-radius:52px;background:${colors.accent};color:${colors.onAccent};font:700 124px/220px var(--font-display);text-align:center;box-shadow:0 28px 90px ${alpha(colors.accent, 0.28)};overflow:hidden">${logoInner}</div>
        <div class="big ec-nm" style="top:730px;font-size:${fitWidth(productName, 920, 128, 58, 0.62)}px;letter-spacing:-0.035em;color:${colors.fg}">${esc(productName)}</div>
        <div class="big lm ec-bo" style="top:935px;font-size:${fitWidth(cta, 920, 100, 48, 0.6)}px;font-weight:600;letter-spacing:-0.025em">${esc(cta)}</div>
        <div class="rule ec-rule" style="left:460px;top:1110px;width:160px;background:${colors.cardBorder}"></div>
        <div class="big ec-kp" style="top:1158px;font-size:${fitSize(sub, 44, 32, 36)}px;font-weight:400;letter-spacing:0;color:${colors.muted};line-height:1.3">${esc(sub)}</div>
      `;
    }

    return { flashTimes: [] };
  },

  render(T, _localT, ctx) {
    const { el } = ctx;
    const { pr, quint, lerp, set } = window.BR;
    const { tStart, tCta } = ctx._t;
    const v = ctx._v || 0;

    if (v === 1) {
      const pCard = quint(pr(T, tStart + 0.06, 0.55));
      set(el.querySelector('.ec-poster'), {
        opacity: pCard,
        transform: `translateY(${(1 - pCard) * 32}px) scale(${lerp(0.96, 1, pCard)})`
      });
      set(el.querySelector('.ec-logo'), { opacity: quint(pr(T, tStart + 0.14, 0.45)) });
      const pCta = quint(pr(T, tCta, 0.5));
      set(el.querySelector('.ec-bo'), {
        opacity: pCta,
        transform: `translateY(${(1 - pCta) * 28}px)`
      });
      set(el.querySelector('.ec-kp'), { opacity: quint(pr(T, tCta + 0.35, 0.45)) });
      return;
    }

    const pLogo = quint(pr(T, tStart + 0.1, 0.58));
    set(el.querySelector('.ec-logo'), {
      opacity: pLogo,
      transform: `scale(${lerp(0.88, 1, pLogo)})`
    });
    const orbEl = el.querySelector('.ec-orb');
    if (orbEl) {
      set(orbEl, {
        transform: `rotate(${T * 14}deg)`,
        opacity: quint(pr(T, tStart + 0.25, 0.6))
      });
    }
    const prevEl = el.querySelector('.ec-preview');
    if (prevEl) {
      const pPrev = quint(pr(T, tStart + 0.22, 0.56));
      set(prevEl, {
        opacity: pPrev,
        transform: `translateY(${(1 - pPrev) * 28}px) scale(${lerp(0.96, 1, pPrev)})`
      });
    }
    const pNm = quint(pr(T, tStart + 0.24, 0.52));
    set(el.querySelector('.ec-nm'), {
      opacity: pNm,
      transform: `translateY(${(1 - pNm) * 28}px)`
    });
    const pBo = quint(pr(T, tCta, 0.5));
    set(el.querySelector('.ec-bo'), {
      opacity: pBo,
      transform: `translateY(${(1 - pBo) * 22}px)`
    });
    set(el.querySelector('.ec-rule'), {
      opacity: pBo,
      transform: `scaleX(${pBo})`
    });
    set(el.querySelector('.ec-kp'), {
      opacity: quint(pr(T, tCta + 0.35, 0.45)),
      transform: `translateY(${(1 - quint(pr(T, tCta + 0.35, 0.45))) * 16}px)`
    });
  }
});
