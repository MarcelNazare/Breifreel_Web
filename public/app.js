const state = {
  registry: null,
  projects: [],
  activeSlug: null,
  project: null,
  stageScenes: [],
  duration: 0,
  currentTime: 0,
  playing: false,
  rafId: null,
  lastFrameMs: 0,
  themeOverride: '',
  seed: '',
  mode: 'custom',
  safeMarginPreset: 'default',
  pendingSnapshots: [],
  design: { palette: 'auto', bgMode: 'auto', capMode: 'auto', wipeMode: 'auto', fontPair: 'auto', cardStyle: 'auto', accent: '' },
};

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function showToast(message, isError = false) {
  const el = $('toast');
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add('hidden'), 4200);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
}

function sendRender(t) {
  const frame = $('stage-iframe');
  if (frame?.contentWindow) {
    frame.contentWindow.postMessage({ type: 'BR_RENDER', t }, '*');
  }
}

function formatSec(sec) {
  return `${Number(sec || 0).toFixed(1)}s`;
}

function stopPlayback() {
  state.playing = false;
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  const audio = $('mix-audio');
  audio.pause();
  $('btn-play').textContent = 'Play';
}

function updateActiveSceneHighlight(t) {
  const scenes = state.stageScenes || [];
  let activeIdx = 0;
  for (let i = 0; i < scenes.length; i += 1) {
    if (t >= scenes[i].start) activeIdx = i;
  }
  document.querySelectorAll('.scene-pill').forEach((el, i) => {
    el.classList.toggle('active', i === activeIdx);
  });
  document.querySelectorAll('.scene-card').forEach((el, i) => {
    el.classList.toggle('active', i === activeIdx);
  });
}

function seekTo(t) {
  const clamped = Math.max(0, Math.min(state.duration || 0, Number(t) || 0));
  state.currentTime = clamped;
  $('scrubber').value = String(clamped);
  $('time-readout').textContent = `${formatSec(clamped)} / ${formatSec(state.duration)}`;
  const audio = $('mix-audio');
  if (audio.src && Math.abs(audio.currentTime - clamped) > 0.25) {
    try { audio.currentTime = clamped; } catch { /* ignore seek before metadata */ }
  }
  sendRender(clamped);
  updateActiveSceneHighlight(clamped);
}

function startPlayback() {
  if (!state.duration) return;
  if (state.currentTime >= state.duration - 0.05) {
    seekTo(0);
  }
  state.playing = true;
  state.lastFrameMs = performance.now();
  $('btn-play').textContent = 'Pause';
  const audio = $('mix-audio');
  const hasAudio = Boolean(state.project?.mixUrl);
  if (hasAudio) {
    audio.currentTime = state.currentTime;
    audio.play().catch(() => {});
  }

  const tick = (now) => {
    if (!state.playing) return;
    let t;
    if (hasAudio && !audio.paused && !audio.ended) {
      t = audio.currentTime;
    } else {
      const dt = (now - state.lastFrameMs) / 1000;
      t = state.currentTime + dt;
    }
    state.lastFrameMs = now;
    if (t >= state.duration) {
      seekTo(state.duration);
      stopPlayback();
      return;
    }
    state.currentTime = t;
    $('scrubber').value = String(t);
    $('time-readout').textContent = `${formatSec(t)} / ${formatSec(state.duration)}`;
    sendRender(t);
    updateActiveSceneHighlight(t);
    state.rafId = requestAnimationFrame(tick);
  };
  state.rafId = requestAnimationFrame(tick);
}

function reloadStage({ randomize = false } = {}) {
  if (!state.activeSlug) return;
  stopPlayback();
  const params = new URLSearchParams();
  if (state.themeOverride) params.set('theme', state.themeOverride);
  if (state.seed) params.set('seed', state.seed);
  if (state.mode === 'template') params.set('mode', 'template');
  if (state.safeMarginPreset && state.safeMarginPreset !== 'default') params.set('safeMargins', state.safeMarginPreset);
  for (const [k, v] of Object.entries(state.design || {})) {
    if (v && v !== 'auto') params.set(k, v);
  }
  if (randomize) params.set('randomize', '1');
  params.set('_ts', String(Date.now()));
  $('stage-iframe').src = `/api/projects/${encodeURIComponent(state.activeSlug)}/stage?${params.toString()}`;
}

function readFilesAsSnapshots(fileList) {
  const files = [...(fileList || [])].filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
  return Promise.all(files.map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, dataUrl: reader.result });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  })));
}

function renderSnapshotPreviews() {
  const strip = $('snapshot-preview-strip');
  if (!strip) return;
  if (!state.pendingSnapshots.length) {
    strip.innerHTML = '';
    return;
  }
  strip.innerHTML = state.pendingSnapshots.map((s, i) => `
    <div class="snapshot-thumb">
      <img src="${esc(s.dataUrl)}" alt="${esc(s.name)}">
      <span>${esc(s.name)}</span>
      <button type="button" data-rm-snap="${i}" title="Remove">×</button>
    </div>
  `).join('');
  strip.querySelectorAll('[data-rm-snap]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.pendingSnapshots.splice(Number(btn.dataset.rmSnap), 1);
      renderSnapshotPreviews();
    });
  });
}

function renderProjectList() {
  const container = $('project-list');
  container.innerHTML = state.projects.map((p) => `
    <button class="project-item ${p.slug === state.activeSlug ? 'active' : ''}" data-slug="${esc(p.slug)}" type="button">
      <div class="project-item-main">
        <span class="swatch" style="background:${esc(p.accent)}"></span>
        <div style="min-width:0">
          <div class="project-item-name">${esc(p.name)}</div>
          <div class="project-item-meta">${esc(p.sceneCount)} scenes${p.duration ? ` · ${formatSec(p.duration)}` : ''}</div>
        </div>
      </div>
      ${p.hasVideo ? '<span class="badge-count">MP4</span>' : ''}
    </button>
  `).join('');

  container.querySelectorAll('.project-item').forEach((btn) => {
    btn.addEventListener('click', () => selectProject(btn.dataset.slug));
  });
}

function renderValidation(errors) {
  const box = $('validation-box');
  if (!errors || errors.length === 0) {
    box.className = 'alert-box ok';
    box.textContent = 'Deterministic storyboard checks passed.';
    box.classList.remove('hidden');
    return;
  }
  box.className = 'alert-box error';
  box.innerHTML = `<strong>${errors.length} validation issue(s):</strong><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`;
  box.classList.remove('hidden');
}

function renderFactCheck(fc) {
  const box = $('factcheck-box');
  if (!fc) {
    box.classList.add('hidden');
    return;
  }
  const issues = fc.issues || [];
  if (issues.length === 0) {
    box.className = 'alert-box ok';
    box.textContent = 'Fact-check passed — all claims supported by facts.md.';
    box.classList.remove('hidden');
    return;
  }
  box.className = 'alert-box error';
  box.innerHTML = `<strong>Fact-check flagged ${issues.length} item(s):</strong><ul>${
    issues.map((i) => `<li>Scene ${esc(i.scene)} (${esc(i.field)}): "${esc(i.claim)}" — ${esc(i.reason)}</li>`).join('')
  }</ul>`;
  box.classList.remove('hidden');
}

function renderStoryboardTab(project) {
  const fcBadge = $('factcheck-badge');
  const fcStatus = project.factCheckStatus || 'missing';
  fcBadge.textContent = `Fact-check: ${fcStatus}`;
  fcBadge.className = fcStatus === 'passed' ? 'pill ok-pill' : (fcStatus === 'failed' || fcStatus === 'stale' ? 'pill err-pill' : 'pill muted-pill');

  const badge = $('approval-badge');
  if (project.isApproved) {
    badge.textContent = 'Approved';
    badge.className = 'pill ok-pill';
  } else if (project.approvalStatus === 'stale') {
    badge.textContent = 'Approval stale';
    badge.className = 'pill err-pill';
  } else if (project.validationErrors?.length) {
    badge.textContent = `${project.validationErrors.length} issues`;
    badge.className = 'pill err-pill';
  } else {
    badge.textContent = project.storyboard ? 'Unapproved' : 'No storyboard';
    badge.className = 'pill muted-pill';
  }

  $('bundle-hash-line').textContent = project.bundleHash
    ? `bundle hash: ${project.bundleHash.slice(0, 16)}… · custom scenes: ${project.customSceneFiles?.length || 0}`
    : '';

  if (project.storyboard) {
    renderValidation(project.validationErrors || []);
  } else {
    $('validation-box').classList.add('hidden');
  }
  renderFactCheck(project.factCheck);

  const sqBox = $('scene-qa-box');
  if (project.sceneQa?.scenes?.length) {
    const items = project.sceneQa.scenes.map((s) =>
      `<li>S${esc(s.scene)} (${esc(s.template)}): <strong>${esc(s.source)}</strong> (${esc(s.attempts)} attempt${s.attempts === 1 ? '' : 's'})${s.reason ? ` — ${esc(s.reason)}` : ''}</li>`
    ).join('');
    sqBox.className = project.sceneQa.ok ? 'alert-box ok' : 'alert-box error';
    sqBox.innerHTML = `<strong>Scene generation report (${esc(project.sceneQaStatus || 'done')}):</strong><ul>${items}</ul>`;
    sqBox.classList.remove('hidden');
  } else {
    sqBox.classList.add('hidden');
  }

  const scenes = project.storyboard?.scenes || [];
  const list = $('scenes-view');
  if (!scenes.length) {
    list.innerHTML = '<div class="card-block muted">No storyboard.json yet. Edit raw JSON below or generate one with Gemini.</div>';
  } else {
    list.innerHTML = scenes.map((sc, i) => `
      <article class="scene-card" data-scene-idx="${i}">
        <div class="scene-card-head">
          <span class="scene-num">S${i + 1}</span>
          <span class="scene-tpl">${esc(sc.template)}</span>
        </div>
        <div class="scene-headline">${esc(sc.headline || '')}</div>
        <div class="scene-vo">${esc(sc.voiceover || '')}</div>
        <div class="scene-tags">
          ${sc.cue ? `<span class="tag-chip">cue: ${esc(sc.cue)}</span>` : ''}
          ${sc.asset ? `<span class="tag-chip">asset: ${esc(sc.asset)}</span>` : ''}
          ${Array.isArray(sc.items) ? `<span class="tag-chip">${sc.items.length} items</span>` : ''}
        </div>
        <div class="scene-feedback-row" data-no-seek="1">
          <input type="text" class="scene-fb-input" data-fb-idx="${i}" placeholder="Feedback for S${i + 1} (e.g. headline too small)">
          <button type="button" class="btn btn-ghost scene-fb-btn" data-fb-send="${i}">Regenerate S${i + 1}</button>
        </div>
      </article>
    `).join('');

    list.querySelectorAll('.scene-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-no-seek]')) return;
        const idx = Number(card.dataset.sceneIdx);
        const scene = state.stageScenes[idx];
        if (scene) seekTo(scene.start + 0.35);
      });
    });

    list.querySelectorAll('[data-fb-send]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.fbSend);
        const input = list.querySelector(`[data-fb-idx="${idx}"]`);
        const feedback = (input?.value || '').trim();
        if (!feedback) return showToast('Enter feedback for this scene first.', true);
        try {
          showToast(`Regenerating & rechecking Scene ${idx + 1}…`);
          const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/scenes/${idx}/feedback`, {
            method: 'POST',
            body: JSON.stringify({ feedback, safeMarginPreset: state.safeMarginPreset }),
          });
          await selectProject(state.activeSlug);
          const sceneResult = res.report?.scenes?.find((s) => s.index === idx);
          showToast(sceneResult?.source === 'custom'
            ? `Scene ${idx + 1} updated and passed QA.`
            : `Scene ${idx + 1} fell back to template — check QA report.`, sceneResult?.source !== 'custom');
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  $('sb-json-editor').value = project.storyboard ? JSON.stringify(project.storyboard, null, 2) : '{\n  "title": "",\n  "scenes": []\n}';
}

function renderDocsTab(project) {
  $('brief-editor').value = project.brief || '';
  if ($('snapshot-brief-input')) $('snapshot-brief-input').value = project.brief || '';
  $('facts-editor').value = project.facts || '';
  const grid = $('assets-grid');
  if (!project.assets?.length) {
    grid.innerHTML = '<div class="muted">No image/video assets in assets/.</div>';
  } else {
    grid.innerHTML = project.assets.map((a) => `
      <div class="asset-card">
        <img src="${esc(a.url)}" alt="${esc(a.name)}" loading="lazy">
        <div class="asset-card-label">${esc(a.name)}</div>
      </div>
    `).join('');
  }
}

function renderPreviewsTab(project) {
  const sheetBox = $('sheet-container');
  sheetBox.innerHTML = project.sheetUrl
    ? `<img src="${esc(project.sheetUrl)}" alt="Preview contact sheet">`
    : '<div class="card-block muted">No preview contact sheet generated for this project.</div>';

  const stillsGrid = $('stills-grid');
  stillsGrid.innerHTML = (project.previews || []).map((st) => `
    <a class="still-card" href="${esc(st.url)}" target="_blank" rel="noreferrer">
      <img src="${esc(st.url)}" alt="${esc(st.name)}" loading="lazy">
      <span>${esc(st.name.replace(/^still_\d+_/, '').replace(/\.png$/, ''))}</span>
    </a>
  `).join('');
}

function renderExportTab(project) {
  const blockBox = $('export-blockers-box');
  if (!project.canExport && project.exportBlockers?.length) {
    blockBox.className = 'alert-box error';
    blockBox.innerHTML = `<strong>Export blocked until resolved:</strong><ul>${project.exportBlockers.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`;
    blockBox.classList.remove('hidden');
  } else {
    blockBox.className = 'alert-box ok';
    blockBox.textContent = 'All validation, fact-check, and approval checks passed. Ready to export.';
    blockBox.classList.remove('hidden');
  }

  $('export-video-box').innerHTML = project.videoUrl
    ? `<h3>Exported 9:16 Video</h3>
       <video src="${esc(project.videoUrl)}" controls playsinline></video>
       <div><a class="btn btn-primary" href="${esc(project.videoUrl)}" download="${esc(project.slug)}.mp4">Download MP4</a></div>`
    : '<h3>Exported 9:16 Video</h3><p class="muted">No exported MP4 yet. Use the live stage preview on the left to play the full animation synchronized with mix.wav.</p>';

  $('export-caption-box').innerHTML = project.caption
    ? `<h3>Social Caption</h3><pre class="caption-pre">${esc(project.caption)}</pre>`
    : '<h3>Social Caption</h3><p class="muted">No caption.txt saved yet.</p>';

  const voHtml = (project.voiceFiles || []).map((v) => `
    <div class="vo-row">
      <span class="mono muted">${esc(v.name)}</span>
      <audio src="${esc(v.url)}" controls preload="none"></audio>
    </div>
  `).join('');

  $('export-audio-box').innerHTML = `
    <h3>Audio Mix &amp; Voiceovers</h3>
    ${project.mixUrl ? `<audio src="${esc(project.mixUrl)}" controls preload="metadata"></audio>` : '<p class="muted">No mix.wav found.</p>'}
    ${voHtml ? `<div class="vo-list">${voHtml}</div>` : ''}
  `;

  api('/api/usage').then((u) => {
    const box = $('usage-log-box');
    if (!box) return;
    if (!u.items?.length) {
      box.innerHTML = '<h3>Step Log (Tokens / Cost / Time)</h3><p class="muted">No steps recorded in this server session yet.</p>';
      return;
    }
    const rows = u.items.slice(-8).reverse().map((it) =>
      `<li><span class="mono">${esc(it.step)}</span> · ${esc(it.model)} · ${it.durationMs}ms${it.totalTokens ? ` · ${it.totalTokens} tok ($${it.costUsd.toFixed(5)})` : ''}</li>`
    ).join('');
    box.innerHTML = `<h3>Step Log (Tokens / Cost / Time)</h3><p class="muted mono" style="font-size:12px">Total: ${u.totals.totalTokens} tok · est $${u.totals.costUsd.toFixed(5)} · ${(u.totals.durationMs / 1000).toFixed(2)}s</p><ul class="usage-list">${rows}</ul>`;
  }).catch(() => {});
}

function populateThemeSelects(registry) {
  const themes = Object.keys(registry.themes || {});
  const optionsHtml = ['<option value="auto">auto (procedural)</option>']
    .concat(themes.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`))
    .join('');
  $('theme-select').innerHTML = optionsHtml;
  $('np-theme').innerHTML = optionsHtml;

  const types = Object.keys(registry.video_types || {});
  $('np-type').innerHTML = types.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
  $('registry-count').textContent = String(Object.keys(registry.templates || {}).length);

  const regContent = $('registry-content');
  regContent.innerHTML = `
    <div>
      <h3 style="margin-bottom:8px">Scene Templates</h3>
      <div class="reg-grid">
        ${Object.entries(registry.templates || {}).map(([name, spec]) => `
          <div class="reg-card">
            <strong>${esc(name)}</strong>
            <p>${esc(spec.description)}</p>
          </div>
        `).join('')}
      </div>
    </div>
    <div>
      <h3 style="margin-bottom:8px">Video Types</h3>
      <div class="reg-grid">
        ${Object.entries(registry.video_types || {}).map(([name, spec]) => `
          <div class="reg-card">
            <strong>${esc(name)}</strong>
            <p>${esc(spec.description)}</p>
          </div>
        `).join('')}
      </div>
    </div>
    <div>
      <h3 style="margin-bottom:8px">Themes</h3>
      <div class="reg-grid">
        ${Object.entries(registry.themes || {}).map(([name, desc]) => `
          <div class="reg-card">
            <strong>${esc(name)}</strong>
            <p>${esc(desc)}</p>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function populateDesignControls(registry) {
  const opts = registry.designOptions || {};
  const fillSelect = (id, list) => {
    const el = $(id);
    if (!el) return;
    el.innerHTML = ['<option value="auto">auto (procedural)</option>']
      .concat((list || []).map((v) => {
        const val = typeof v === 'string' ? v : v.name;
        return `<option value="${esc(val)}">${esc(val.replace(/_/g, ' '))}</option>`;
      }))
      .join('');
  };
  fillSelect('design-bg', opts.bgModes);
  fillSelect('design-cap', opts.capModes);
  fillSelect('design-wipe', opts.wipeModes);
  fillSelect('design-font', opts.fontPairs);
  fillSelect('design-card', opts.cardStyles);

  const grid = $('palette-grid');
  if (grid) {
    grid.innerHTML = (opts.palettes || []).map((p) => `
      <button type="button" class="palette-card" data-palette="${esc(p.name)}">
        <div class="palette-swatches">
          <span style="background:${esc(p.bg)};border:1px solid rgba(128,128,128,0.35)"></span>
          <span style="background:${esc(p.accent)}"></span>
          <span style="background:${esc(p.secondary)}"></span>
        </div>
        <div class="palette-label">${esc(p.name.replace(/_/g, ' '))}</div>
        <div class="palette-meta">${esc(p.polarity)}</div>
      </button>
    `).join('');
    grid.querySelectorAll('.palette-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.design.palette = btn.dataset.palette;
        state.design.accent = '';
        state.themeOverride = 'auto';
        $('theme-select').value = 'auto';
        syncDesignControlValues();
        reloadStage();
      });
    });
  }
}

function populateVoiceControls(registry) {
  const opts = registry.voiceOptions || {};
  const personaEl = $('voice-persona');
  const modelEl = $('voice-model');
  const styleEl = $('voice-style-preset');
  if (personaEl) {
    personaEl.innerHTML = (opts.voices || [])
      .map((v) => `<option value="${esc(v.id)}">${esc(v.label)} — ${esc(v.description)}</option>`)
      .join('');
  }
  if (modelEl) {
    modelEl.innerHTML = (opts.models || [])
      .map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`)
      .join('');
  }
  if (styleEl) {
    styleEl.innerHTML = (opts.stylePresets || [])
      .map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`)
      .join('');
  }
}

function syncVoiceControlValues(brandVoice = {}) {
  const opts = state.registry?.voiceOptions || {};
  if ($('voice-persona')) $('voice-persona').value = brandVoice.voice || opts.defaultVoice || 'Kore';
  if ($('voice-model')) $('voice-model').value = brandVoice.model || opts.defaultModel || 'gemini-3.8-flash-lite-tts';
  if ($('voice-style-preset')) $('voice-style-preset').value = brandVoice.stylePreset || opts.defaultStylePreset || 'conversational';
  if ($('voice-custom-style')) $('voice-custom-style').value = brandVoice.style || '';
}

function readVoiceControls() {
  return {
    voice: $('voice-persona')?.value || 'Kore',
    model: $('voice-model')?.value || 'gemini-3.8-flash-lite-tts',
    stylePreset: $('voice-style-preset')?.value || 'conversational',
    style: ($('voice-custom-style')?.value || '').trim(),
  };
}

function syncDesignControlValues() {
  const d = state.design || {};
  if ($('design-bg')) $('design-bg').value = d.bgMode || 'auto';
  if ($('design-cap')) $('design-cap').value = d.capMode || 'auto';
  if ($('design-wipe')) $('design-wipe').value = d.wipeMode || 'auto';
  if ($('design-font')) $('design-font').value = d.fontPair || 'auto';
  if ($('design-card')) $('design-card').value = d.cardStyle || 'auto';
  if ($('design-accent') && d.accent) $('design-accent').value = d.accent;
  document.querySelectorAll('.palette-card').forEach((card) => {
    card.classList.toggle('active', card.dataset.palette === d.palette);
  });
}

async function selectProject(slug) {
  stopPlayback();
  state.activeSlug = slug;
  state.seed = '';
  $('seed-input').value = '';
  renderProjectList();

  const project = await api(`/api/projects/${encodeURIComponent(slug)}`);
  state.project = project;
  state.themeOverride = project.brand?.theme || 'auto';
  $('theme-select').value = state.themeOverride;
  state.safeMarginPreset = project.brand?.safe_margin_preset || 'default';
  if ($('margin-select')) $('margin-select').value = state.safeMarginPreset;

  const savedDesign = project.brand?.design || {};
  state.design = {
    palette: savedDesign.palette || 'auto',
    bgMode: savedDesign.bgMode || 'auto',
    capMode: savedDesign.capMode || 'auto',
    wipeMode: savedDesign.wipeMode || 'auto',
    fontPair: savedDesign.fontPair || 'auto',
    cardStyle: savedDesign.cardStyle || 'auto',
    accent: savedDesign.accent || '',
  };
  if (project.brand?._design_seed) {
    state.seed = String(project.brand._design_seed);
    $('seed-input').value = state.seed;
  }
  syncDesignControlValues();
  syncVoiceControlValues(project.brand?.voice || {});

  $('project-title').textContent = project.name;
  $('project-tagline').textContent = project.tagline || `${project.slug} · ${project.videoType}`;

  const audio = $('mix-audio');
  if (project.mixUrl) {
    audio.src = project.mixUrl;
    audio.load();
  } else {
    audio.removeAttribute('src');
    audio.load();
  }

  renderStoryboardTab(project);
  renderDocsTab(project);
  renderPreviewsTab(project);
  renderExportTab(project);
  reloadStage();
}

async function refreshProjects() {
  const { projects } = await api('/api/projects');
  state.projects = projects;
  renderProjectList();
  return projects;
}

window.addEventListener('message', (ev) => {
  const data = ev.data || {};
  if (data.type !== 'BR_STAGE_READY') return;
  state.duration = Number(data.duration || 0);
  state.stageScenes = data.scenes || [];
  state.currentTime = 0;

  const scrubber = $('scrubber');
  scrubber.max = String(Math.max(1, state.duration));
  scrubber.value = '0';
  $('time-readout').textContent = `0.0s / ${formatSec(state.duration)}`;

  const d = data.design || {};
  $('design-meta').textContent = d.mode === 'procedural'
    ? `design: ${d.palette_name} · bg:${d.bgMode} · cap:${d.capMode} · wipe:${d.wipeMode} · seed:${d.seed}`
    : `design: theme=${d.theme || 'kinetic_dark'} · seed:${d.seed ?? '-'}`;

  const pills = $('scene-pills');
  pills.innerHTML = state.stageScenes.map((sc, i) => `
    <button class="scene-pill ${i === 0 ? 'active' : ''}" data-t="${esc(sc.start)}" type="button">
      S${i + 1} ${esc(sc.template)}
    </button>
  `).join('');
  pills.querySelectorAll('.scene-pill').forEach((btn) => {
    btn.addEventListener('click', () => seekTo(Number(btn.dataset.t) + 0.25));
  });
});

function wireEvents() {
  // Tabs
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // Playback
  $('btn-play').addEventListener('click', () => {
    if (state.playing) stopPlayback();
    else startPlayback();
  });
  $('scrubber').addEventListener('input', (e) => seekTo(Number(e.target.value)));

  // Mode / Theme / Seed / Shuffle
  $('mode-select').addEventListener('change', (e) => {
    state.mode = e.target.value;
    reloadStage();
  });
  $('theme-select').addEventListener('change', (e) => {
    state.themeOverride = e.target.value;
    reloadStage();
  });
  $('margin-select').addEventListener('change', (e) => {
    state.safeMarginPreset = e.target.value;
    reloadStage();
  });
  $('seed-input').addEventListener('change', (e) => {
    state.seed = e.target.value.trim();
    reloadStage();
  });
  $('btn-shuffle-design').addEventListener('click', () => {
    const randomSeed = String(Math.floor(Math.random() * 1_000_000));
    state.seed = randomSeed;
    state.themeOverride = 'auto';
    state.design = { palette: 'auto', bgMode: 'auto', capMode: 'auto', wipeMode: 'auto', fontPair: 'auto', cardStyle: 'auto', accent: '' };
    $('theme-select').value = 'auto';
    $('seed-input').value = randomSeed;
    syncDesignControlValues();
    reloadStage({ randomize: false });
  });

  // Design tab controls
  for (const [id, key] of [
    ['design-bg', 'bgMode'],
    ['design-cap', 'capMode'],
    ['design-wipe', 'wipeMode'],
    ['design-font', 'fontPair'],
    ['design-card', 'cardStyle'],
  ]) {
    if ($(id)) {
      $(id).addEventListener('change', (e) => {
        state.design[key] = e.target.value;
        state.themeOverride = 'auto';
        $('theme-select').value = 'auto';
        reloadStage();
      });
    }
  }
  if ($('design-accent')) {
    $('design-accent').addEventListener('input', (e) => {
      state.design.accent = e.target.value;
      state.themeOverride = 'auto';
      $('theme-select').value = 'auto';
      reloadStage();
    });
  }
  if ($('btn-clear-accent')) {
    $('btn-clear-accent').addEventListener('click', () => {
      state.design.accent = '';
      reloadStage();
    });
  }
  if ($('btn-randomize-look')) {
    $('btn-randomize-look').addEventListener('click', () => {
      const randomSeed = String(Math.floor(Math.random() * 1_000_000));
      state.seed = randomSeed;
      state.themeOverride = 'auto';
      state.design = { palette: 'auto', bgMode: 'auto', capMode: 'auto', wipeMode: 'auto', fontPair: 'auto', cardStyle: 'auto', accent: '' };
      $('theme-select').value = 'auto';
      $('seed-input').value = randomSeed;
      syncDesignControlValues();
      reloadStage({ randomize: false });
    });
  }
  if ($('btn-reset-look')) {
    $('btn-reset-look').addEventListener('click', () => {
      state.seed = '';
      state.themeOverride = 'auto';
      state.design = { palette: 'auto', bgMode: 'auto', capMode: 'auto', wipeMode: 'auto', fontPair: 'auto', cardStyle: 'auto', accent: '' };
      $('theme-select').value = 'auto';
      $('seed-input').value = '';
      syncDesignControlValues();
      reloadStage();
    });
  }
  if ($('btn-save-look')) {
    $('btn-save-look').addEventListener('click', async () => {
      try {
        const cleanDesign = {};
        for (const [k, v] of Object.entries(state.design || {})) {
          if (v && v !== 'auto') cleanDesign[k] = v;
        }
        const nextBrand = {
          ...(state.project?.brand || {}),
          theme: state.themeOverride || 'auto',
          safe_margin_preset: state.safeMarginPreset || 'default',
          design: cleanDesign,
          ...(state.seed ? { _design_seed: state.seed } : {}),
        };
        if (!state.seed) delete nextBrand._design_seed;
        await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/brand`, {
          method: 'PUT',
          body: JSON.stringify(nextBrand),
        });
        await selectProject(state.activeSlug);
        showToast('Saved look to brand.json (re-approve before export).');
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  // Storyboard actions
  $('btn-save-sb').addEventListener('click', async () => {
    try {
      const sb = JSON.parse($('sb-json-editor').value);
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/storyboard`, {
        method: 'PUT',
        body: JSON.stringify({ storyboard: sb }),
      });
      await selectProject(state.activeSlug);
      showToast(res.valid ? 'Storyboard saved and validated.' : `Saved with ${res.errors.length} validation issue(s).`, !res.valid);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-approve-sb').addEventListener('click', async () => {
    try {
      await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/approve`, { method: 'POST' });
      await selectProject(state.activeSlug);
      showToast('Storyboard & bundle approved.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-gen-sb').addEventListener('click', async () => {
    try {
      showToast('Generating storyboard with Gemini…');
      await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/storyboard/generate`, { method: 'POST' });
      await selectProject(state.activeSlug);
      showToast('New storyboard generated and validated.');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-fact-check').addEventListener('click', async () => {
    try {
      showToast('Running fact-check on all viewer-facing text…');
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/storyboard/fact-check`, { method: 'POST' });
      await selectProject(state.activeSlug);
      showToast(res.ok ? 'Fact-check passed.' : `Flagged ${res.issues?.length || 1} issue(s).`, !res.ok);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-gen-scenes').addEventListener('click', async () => {
    try {
      showToast('Generating custom scenes & running QA retry loop…');
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/scenes/generate`, {
        method: 'POST',
        body: JSON.stringify({ safeMarginPreset: state.safeMarginPreset }),
      });
      await selectProject(state.activeSlug);
      showToast(res.report?.ok ? 'Custom scenes passed QA.' : 'Some scenes fell back to templates — check report.', !res.report?.ok);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Previews / QA actions
  $('btn-render-stills').addEventListener('click', async () => {
    try {
      showToast('Rendering preview stills at start, cue, mid & end…');
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/render`, {
        method: 'POST',
        body: JSON.stringify({ mode: state.mode, theme: state.themeOverride, seed: state.seed }),
      });
      await selectProject(state.activeSlug);
      showToast(`Rendered ${res.stillsCount} preview stills.`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-run-qa').addEventListener('click', async () => {
    try {
      showToast('Running automated overflow, contrast & caption QA…');
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/qa`, {
        method: 'POST',
        body: JSON.stringify({ mode: state.mode, safeMarginPreset: state.safeMarginPreset }),
      });
      const box = $('qa-results-box');
      if (res.ok) {
        box.className = 'alert-box ok';
        box.textContent = `Automated QA passed across ${res.stillsCount} rendered frames.`;
      } else {
        box.className = 'alert-box error';
        box.innerHTML = `<strong>${res.issues.length} QA issue(s):</strong><ul>${res.issues.slice(0, 20).map((i) => `<li>S${esc(i.sceneIdx + 1)} (${esc(i.label)} @ ${i.t.toFixed(2)}s): ${esc(i.problem)}</li>`).join('')}</ul>`;
      }
      box.classList.remove('hidden');
      showToast(res.ok ? 'QA passed.' : `${res.issues.length} QA issue(s) found.`, !res.ok);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Audio / Voice / Timing / Export actions
  async function runVoiceGeneration(force = false) {
    try {
      const voiceCfg = readVoiceControls();
      const saved = state.project?.brand?.voice || {};
      const changed =
        force ||
        (saved.voice || 'Kore') !== voiceCfg.voice ||
        (saved.model || 'gemini-3.8-flash-lite-tts') !== voiceCfg.model ||
        (saved.stylePreset || 'conversational') !== voiceCfg.stylePreset ||
        (saved.style || '') !== voiceCfg.style;

      showToast(force ? 'Regenerating studio-mastered voiceover WAVs…' : 'Synthesizing/checking voiceover WAVs…');
      if (changed) {
        await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/brand`, {
          method: 'PUT',
          body: JSON.stringify({ voice: voiceCfg }),
        });
      }
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/voice`, {
        method: 'POST',
        body: JSON.stringify({ ...voiceCfg, force }),
      });
      await selectProject(state.activeSlug);
      const first = res.voices[0];
      const who = first?.voice && first.voice !== 'default' ? ` (${first.voice})` : '';
      showToast(`${res.voices.length} voice track(s) ready${who}.`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  $('btn-run-voice').addEventListener('click', () => runVoiceGeneration(false));
  if ($('btn-regen-voice')) {
    $('btn-regen-voice').addEventListener('click', () => runVoiceGeneration(true));
  }
  if ($('btn-save-voice')) {
    $('btn-save-voice').addEventListener('click', async () => {
      try {
        const voiceCfg = readVoiceControls();
        await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/brand`, {
          method: 'PUT',
          body: JSON.stringify({ voice: voiceCfg }),
        });
        await selectProject(state.activeSlug);
        showToast(`Saved voice settings (${voiceCfg.voice}, ${voiceCfg.stylePreset}).`);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  $('btn-run-timing').addEventListener('click', async () => {
    try {
      showToast('Aligning script words & validating cues…');
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/timing`, { method: 'POST' });
      await selectProject(state.activeSlug);
      showToast(`Aligned ${res.wordsCount} words (${res.timeline.total_duration}s).`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-run-audio').addEventListener('click', async () => {
    try {
      showToast('Mixing music bed, SFX, and ducked voice…');
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/audio`, { method: 'POST' });
      await selectProject(state.activeSlug);
      showToast(`mix.wav updated (${res.duration}s, ${res.bpm} BPM, peak ${res.peakDb} dB).`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-run-export').addEventListener('click', async () => {
    try {
      showToast('Exporting 1080×1920 @ 30fps MP4 (per-scene parts + concat)…');
      const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/export`, {
        method: 'POST',
        body: JSON.stringify({
          mode: state.mode,
          theme: state.themeOverride,
          seed: state.seed,
          safeMarginPreset: state.safeMarginPreset,
        }),
      });
      await selectProject(state.activeSlug);
      showToast(`Exported ${res.outputFilename} (${Math.round(res.bytes / 1024)} KB · rendered ${res.renderedScenes?.length || 0}, cached ${res.cachedScenes?.length || 0}).`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Tool snapshot uploader (Brief & Facts tab)
  const snapInput = $('snapshot-file-input');
  const snapDrop = $('snapshot-drop');
  if (snapInput) {
    snapInput.addEventListener('change', async (e) => {
      try {
        const added = await readFilesAsSnapshots(e.target.files);
        state.pendingSnapshots.push(...added);
        renderSnapshotPreviews();
        e.target.value = '';
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }
  if (snapDrop) {
    snapDrop.addEventListener('dragover', (e) => { e.preventDefault(); snapDrop.classList.add('dragover'); });
    snapDrop.addEventListener('dragleave', () => snapDrop.classList.remove('dragover'));
    snapDrop.addEventListener('drop', async (e) => {
      e.preventDefault();
      snapDrop.classList.remove('dragover');
      try {
        const added = await readFilesAsSnapshots(e.dataTransfer?.files);
        state.pendingSnapshots.push(...added);
        renderSnapshotPreviews();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }
  if ($('btn-upload-snapshots')) {
    $('btn-upload-snapshots').addEventListener('click', async () => {
      try {
        const description = ($('snapshot-brief-input')?.value || '').trim();
        if (!state.pendingSnapshots.length && !description) {
          return showToast('Add at least one tool screenshot or a brief description.', true);
        }
        const res = await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/snapshots`, {
          method: 'POST',
          body: JSON.stringify({ description, snapshots: state.pendingSnapshots }),
        });
        state.pendingSnapshots = [];
        renderSnapshotPreviews();
        await selectProject(state.activeSlug);
        showToast(`Saved ${res.saved.length} snapshot(s) and brief description.`);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }

  // Save brief/facts
  $('btn-save-docs').addEventListener('click', async () => {
    try {
      await api(`/api/projects/${encodeURIComponent(state.activeSlug)}/docs`, {
        method: 'PUT',
        body: JSON.stringify({ brief: $('brief-editor').value, facts: $('facts-editor').value }),
      });
      await selectProject(state.activeSlug);
      showToast('Saved brief.md and facts.md (approval reset if changed).');
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Modals
  const closeNew = () => $('new-project-modal').classList.add('hidden');
  $('btn-new-project').addEventListener('click', () => $('new-project-modal').classList.remove('hidden'));
  $('btn-close-modal').addEventListener('click', closeNew);
  $('btn-cancel-modal').addEventListener('click', closeNew);
  $('new-project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const briefText = ($('np-brief')?.value || '').trim();
      const { project } = await api('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          slug: $('np-slug').value,
          name: $('np-name').value,
          theme: $('np-theme').value,
          videoType: $('np-type').value,
          tagline: $('np-tagline').value,
          ...(briefText ? { brief: briefText } : {}),
        }),
      });
      const files = $('np-snapshots')?.files;
      if (files && files.length > 0) {
        const snapshots = await readFilesAsSnapshots(files);
        await api(`/api/projects/${encodeURIComponent(project.slug)}/snapshots`, {
          method: 'POST',
          body: JSON.stringify({ description: briefText, snapshots }),
        });
      }
      closeNew();
      e.target.reset();
      await refreshProjects();
      await selectProject(project.slug);
      showToast(`Created project "${project.name}".`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  $('btn-open-registry').addEventListener('click', () => $('registry-modal').classList.remove('hidden'));
  $('btn-close-reg').addEventListener('click', () => $('registry-modal').classList.add('hidden'));
}

async function boot() {
  wireEvents();
  try {
    const registry = await api('/api/registry');
    state.registry = registry;
    populateThemeSelects(registry);
    populateDesignControls(registry);
    populateVoiceControls(registry);
    const projects = await refreshProjects();
    if (projects.length > 0) {
      const preferred = projects.find((p) => p.slug === 'focusflow-explainer') || projects[0];
      await selectProject(preferred.slug);
    } else {
      $('project-title').textContent = 'No projects yet';
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

boot();
