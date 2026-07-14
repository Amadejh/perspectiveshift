// sidebar.js — Overlay panel with tabs

const LEAN_POSITIONS = {
  'far-left':     4,
  'left':         18,
  'center-left':  33,
  'center':       50,
  'center-right': 67,
  'right':        82,
  'far-right':    96,
  'international':50
};

const LEAN_COLORS = {
  'far-left':     '#5b9cf6',
  'left':         '#7ab8f5',
  'center-left':  '#a8d1f5',
  'center':       '#e8c547',
  'center-right': '#f5b87a',
  'right':        '#f58b5b',
  'far-right':    '#e85c47',
  'international':'#9b7df5'
};

const LEAN_LABELS = {
  'far-left':     'Far Left',
  'left':         'Left',
  'center-left':  'Center-Left',
  'center':       'Center',
  'center-right': 'Center-Right',
  'right':        'Right',
  'far-right':    'Far Right',
  'international':'International'
};

const $ = id => document.getElementById(id);

// ─── Loading animation ────────────────────────────────────────────────────────

const loadingMessages = [
  'Gathering sources across the web...',
  'Analyzing political perspectives...',
  'Comparing international coverage...',
  'Identifying contested claims...',
  'Mapping the media landscape...',
  'Synthesizing the full picture...'
];

const fakeSourceNames = [
  'Reuters','BBC','AP News','Al Jazeera','The Guardian',
  'Fox News','The Times','Der Spiegel','Le Monde','NYT',
  'NPR','Politico','DW News','France 24','Axios','RTE'
];

let loadingInterval = null;
let loadingProgress = 0;

function startLoadingAnimation() {
  let msgIdx = 0, srcIdx = 0;
  loadingInterval = setInterval(() => {
    if (msgIdx < loadingMessages.length) $('loadingStatus').textContent = loadingMessages[msgIdx++];
    loadingProgress = Math.min(loadingProgress + Math.random() * 10 + 5, 90);
    $('loadingFill').style.width = loadingProgress + '%';
    if (srcIdx < fakeSourceNames.length) {
      const chip = document.createElement('div');
      chip.className = 'loading-source-chip';
      chip.textContent = fakeSourceNames[srcIdx++];
      $('loadingSources').appendChild(chip);
    }
  }, 1800);
}

function stopLoadingAnimation() {
  clearInterval(loadingInterval);
  $('loadingFill').style.width = '100%';
}

// ─── Tab switching ────────────────────────────────────────────────────────────

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + tab).classList.add('active');
  });
});

// Esc to close
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') chrome.runtime.sendMessage({ type: 'CLOSE_SIDEBAR' });
});

// ─── Render ───────────────────────────────────────────────────────────────────

let currentData = null;
let currentArticle = null;
let currentMode = 'quick';

function renderResults(data, article, mode) {
  stopLoadingAnimation();

  // Save for export
  currentData = data;
  currentArticle = article;
  currentMode = mode;

  // Topbar
  $('modeBadge').textContent = mode === 'deep' ? 'Deep' : 'Quick';
  $('topbarSource').textContent = article?.siteName || '';
  $('topbarTopic').textContent = data.topic || article?.title || '';
  $('topbarTime').textContent = formatTime(data.searchedAt);

  // ── Overview tab ──

  // TLDR
  $('tldrText').textContent = data.tldr || '';

  // Summary (left column)
  const summEl = $('summaryText');
  summEl.innerHTML = (data.summary || '')
    .split(/\n\n+/).filter(Boolean)
    .map(p => `<p>${esc(p)}</p>`).join('');

  // Analysis tab (same summary, larger font, more breathing room)
  $('analysisSummaryFull').innerHTML = summEl.innerHTML;

  // Key Facts (right column)
  const fl = $('factsList');
  fl.innerHTML = '';
  if (data.keyFacts?.length) {
    data.keyFacts.forEach(f => {
      const conf = f.confidence || 'unclear';
      const d = document.createElement('div');
      d.className = 'fact-item';
      d.innerHTML = `
        <div class="fact-confidence ${conf}"></div>
        <div class="fact-text">${esc(f.fact)}</div>
        <div class="fact-tag ${conf}">${conf}</div>
      `;
      fl.appendChild(d);
    });
  } else {
    $('factsBlock').style.display = 'none';
  }

  // Contested (right column)
  const cl = $('contestedList');
  cl.innerHTML = '';
  if (data.contestedPoints?.length) {
    data.contestedPoints.forEach(cp => {
      const d = document.createElement('div');
      d.className = 'contested-item';
      d.innerHTML = `
        <div class="contested-point">${esc(cp.point)}</div>
        <div class="contested-sides">
          <div class="side"><span class="side-label">Side A</span><div class="side-text">${esc(cp.sideA)}</div></div>
          <div class="side"><span class="side-label">Side B</span><div class="side-text">${esc(cp.sideB)}</div></div>
        </div>
      `;
      cl.appendChild(d);
    });
  } else {
    $('contestedBlock').style.display = 'none';
  }

  // ── Bias tab ──
  renderBiasTab(data.sources || []);
  $('biasNote').textContent = data.biasNote || '';

  // ── Sources tab ──
  renderSourcesTab(data.sources || []);

  // Show results
  $('loadingScreen').classList.add('hidden');
  $('results').classList.remove('hidden');
}

// ─── Bias tab ─────────────────────────────────────────────────────────────────

function renderBiasTab(sources) {
  $('sourceCountBadge').textContent = `${sources.length} sources`;

  const track = $('biasMeterTrack');
  track.innerHTML = '';

  // Group by lean to stack overlapping dots
  const byLean = {};
  sources.forEach(src => {
    const lean = src.lean || 'center';
    (byLean[lean] = byLean[lean] || []).push(src);
  });

  Object.entries(byLean).forEach(([lean, srcs]) => {
    const pos = LEAN_POSITIONS[lean] ?? 50;
    const color = LEAN_COLORS[lean] || '#e8c547';
    srcs.forEach((src, i) => {
      const dot = document.createElement('div');
      dot.className = 'bias-dot';
      // Offset dots horizontally by ±2% if stacked
      const offsetX = srcs.length > 1 ? (i - (srcs.length - 1) / 2) * 2.5 : 0;
      dot.style.left = `${Math.min(Math.max(pos + offsetX, 2), 98)}%`;
      dot.innerHTML = `
        <div class="bias-dot-circle" style="background:${color}"></div>
        <div class="bias-dot-label">${esc(src.name)}</div>
      `;
      track.appendChild(dot);
    });
  });

  // Source columns grouped by lean
  const cols = $('biasSourceColumns');
  cols.innerHTML = '';
  const leanOrder = ['far-left','left','center-left','center','center-right','right','far-right','international'];
  leanOrder.forEach(lean => {
    if (!byLean[lean]) return;
    const color = LEAN_COLORS[lean];
    const label = LEAN_LABELS[lean];
    const col = document.createElement('div');
    col.className = 'bias-col';
    col.innerHTML = `
      <div class="bias-col-header">
        <div class="bias-col-dot" style="background:${color}"></div>
        <span style="color:${color}">${label}</span>
      </div>
      <div class="bias-col-sources">
        ${byLean[lean].map(s => `
          <div class="bias-col-source">
            ${s.url ? `<a href="${escAttr(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>` : esc(s.name)}
          </div>
        `).join('')}
      </div>
    `;
    cols.appendChild(col);
  });
}

// ─── Sources tab ──────────────────────────────────────────────────────────────

function renderSourcesTab(sources) {
  $('sourcesTotal').textContent = `${sources.length} sources consulted`;

  // Filter buttons by lean
  const filter = $('sourcesFilter');
  filter.innerHTML = '';
  const leansPresent = [...new Set(sources.map(s => s.lean || 'center'))];
  const allBtn = document.createElement('button');
  allBtn.className = 'filter-btn active';
  allBtn.textContent = 'All';
  allBtn.dataset.filter = 'all';
  filter.appendChild(allBtn);
  leansPresent.forEach(lean => {
    const btn = document.createElement('button');
    btn.className = 'filter-btn';
    btn.textContent = LEAN_LABELS[lean] || lean;
    btn.dataset.filter = lean;
    btn.style.setProperty('--dot-color', LEAN_COLORS[lean] || '#888');
    filter.appendChild(btn);
  });

  filter.addEventListener('click', e => {
    const btn = e.target.closest('.filter-btn');
    if (!btn) return;
    filter.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const f = btn.dataset.filter;
    document.querySelectorAll('.source-card').forEach(card => {
      card.style.display = (f === 'all' || card.dataset.lean === f) ? '' : 'none';
    });
  });

  // Grid
  const grid = $('sourcesGrid');
  grid.innerHTML = '';
  sources.forEach(src => {
    const lean = src.lean || 'center';
    const color = LEAN_COLORS[lean] || '#e8c547';
    const label = LEAN_LABELS[lean] || lean;
    const card = document.createElement('div');
    card.className = 'source-card';
    card.dataset.lean = lean;
    card.innerHTML = `
      <div class="source-card-dot" style="background:${color}"></div>
      <div class="source-card-info">
        <div class="source-card-name">
          ${src.url
            ? `<a href="${escAttr(src.url)}" target="_blank" rel="noopener">${esc(src.name)}</a>`
            : esc(src.name)
          }
          <span class="source-lean-badge" style="color:${color};border-color:${color}33">${label}</span>
          ${src.country ? `<span class="source-country-badge">${esc(src.country)}</span>` : ''}
        </div>
        ${src.snippet ? `<div class="source-card-snippet">${esc(src.snippet)}</div>` : ''}
      </div>
    `;
    grid.appendChild(card);
  });
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function esc(s) {
  return String(s || '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function escAttr(s) { return esc(s); }

function formatTime(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }); }
  catch { return ''; }
}

function showError(msg) {
  stopLoadingAnimation();
  $('loadingScreen').classList.add('hidden');
  $('errorScreen').classList.remove('hidden');
  $('errorMessage').textContent = msg || 'Analysis failed. Please try again.';
}

// ─── Messages ─────────────────────────────────────────────────────────────────

window.addEventListener('message', e => {
  if (e.data?.type === 'PERSPECTIVESHIFT_DATA') handleData(e.data.payload);
});

if (typeof chrome !== 'undefined' && chrome.runtime) {
  chrome.runtime.onMessage.addListener(msg => {
    if (msg.type === 'ANALYSIS_DATA') handleData(msg.data);
  });
  chrome.runtime.sendMessage({ type: 'SIDEBAR_READY' });
}

function handleData(payload) {
  if (!payload) return;
  if (payload.error) { showError(payload.error); return; }
  if (payload.result) renderResults(payload.result, payload.article, payload.mode);
}

$('closeBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'CLOSE_SIDEBAR' });
});

// ─── Export to PDF ──────────────────────────────────────────────────────────────

$('exportBtn').addEventListener('click', () => {
  if (!currentData) return;
  const html = buildReportHTML(currentData, currentArticle, currentMode);
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, '_blank');
  if (!win) {
    // Popup blocked — fall back to a download.
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slugify(currentData.topic || currentArticle?.title || 'perspectiveshift')}.html`;
    a.click();
  }
  // Revoke later so the new tab has time to load.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
});

function slugify(s) {
  return String(s || 'report')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'report';
}

function buildReportHTML(data, article, mode) {
  const topic = esc(data.topic || article?.title || 'News Analysis');
  const source = esc(article?.siteName || '');
  const url = article?.url ? escAttr(article.url) : '';
  const dateStr = data.searchedAt
    ? new Date(data.searchedAt).toLocaleString([], { dateStyle: 'long', timeStyle: 'short' })
    : new Date().toLocaleString([], { dateStyle: 'long', timeStyle: 'short' });
  const modeLabel = mode === 'deep' ? 'Deep — live news search' : 'Quick — model knowledge';

  // Summary paragraphs
  const summaryHTML = (data.summary || '')
    .split(/\n\n+/).filter(Boolean)
    .map(p => `<p>${esc(p)}</p>`).join('');

  // TL;DR
  const tldrHTML = data.tldr
    ? `<div class="tldr"><span class="tldr-label">TL;DR</span><p>${esc(data.tldr)}</p></div>`
    : '';

  // Key facts
  const factsHTML = (data.keyFacts?.length)
    ? `<section><h2>Key Facts</h2><ul class="facts">${data.keyFacts.map(f => {
        const conf = (f.confidence || 'unclear').toLowerCase();
        return `<li><span class="fact-dot ${conf}"></span><span class="fact-text">${esc(f.fact)}</span><span class="conf-tag ${conf}">${esc(conf)}</span></li>`;
      }).join('')}</ul></section>`
    : '';

  // Contested points
  const contestedHTML = (data.contestedPoints?.length)
    ? `<section><h2>Contested Points <small>Where sources disagree</small></h2>${data.contestedPoints.map(cp => `
        <div class="contested">
          <div class="contested-point">${esc(cp.point)}</div>
          <div class="contested-sides">
            <div class="side"><span class="side-label">Side A</span><p>${esc(cp.sideA)}</p></div>
            <div class="side"><span class="side-label">Side B</span><p>${esc(cp.sideB)}</p></div>
          </div>
        </div>`).join('')}</section>`
    : '';

  // Media landscape spectrum
  const sources = data.sources || [];
  const byLean = {};
  sources.forEach(s => {
    const lean = s.lean || 'center';
    (byLean[lean] = byLean[lean] || []).push(s);
  });

  const markersHTML = Object.entries(byLean).map(([lean, srcs]) => {
    const pos = LEAN_POSITIONS[lean] ?? 50;
    const color = LEAN_COLORS[lean] || '#caa83a';
    return srcs.map((src, i) => {
      const offsetX = srcs.length > 1 ? (i - (srcs.length - 1) / 2) * 2.5 : 0;
      const left = Math.min(Math.max(pos + offsetX, 2), 98);
      return `<div class="marker" style="left:${left}%">
        <span class="marker-dot" style="background:${color}"></span>
        <span class="marker-label">${esc(src.name)}</span>
      </div>`;
    }).join('');
  }).join('');

  const biasNoteHTML = data.biasNote ? `<p class="bias-note">${esc(data.biasNote)}</p>` : '';

  const spectrumHTML = sources.length ? `
    <section class="landscape">
      <h2>Media Landscape <small>${sources.length} sources</small></h2>
      <div class="spectrum">
        <div class="spectrum-labels">
          <span>Far Left</span><span>Left</span><span>Center-Left</span><span>Center</span><span>Center-Right</span><span>Right</span><span>Far Right</span>
        </div>
        <div class="spectrum-track">
          <div class="spectrum-bar"></div>
          ${markersHTML}
        </div>
      </div>
      ${biasNoteHTML}
    </section>` : '';

  // Sources grouped by lean
  const leanOrder = ['far-left','left','center-left','center','center-right','right','far-right','international'];
  const sourcesHTML = sources.length ? `
    <section>
      <h2>Sources <small>${sources.length} consulted</small></h2>
      ${leanOrder.filter(l => byLean[l]).map(lean => {
        const color = LEAN_COLORS[lean] || '#caa83a';
        const label = LEAN_LABELS[lean] || lean;
        return `<div class="src-group">
          <div class="src-group-head"><span class="src-group-dot" style="background:${color}"></span><span style="color:${color}">${label}</span></div>
          ${byLean[lean].map(s => `
            <div class="src-card">
              <div class="src-name">
                ${s.url ? `<a href="${escAttr(s.url)}">${esc(s.name)}</a>` : esc(s.name)}
                ${s.country ? `<span class="src-country">${esc(s.country)}</span>` : ''}
              </div>
              ${s.snippet ? `<div class="src-snippet">${esc(s.snippet)}</div>` : ''}
              ${s.url ? `<div class="src-url">${esc(s.url)}</div>` : ''}
            </div>`).join('')}
        </div>`;
      }).join('')}
    </section>` : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${topic} — PerspectiveShift</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&family=DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500;9..40,600;9..40,700&display=swap" rel="stylesheet">
<style>
  :root {
    --ink: #1c1a17;
    --muted: #6b6862;
    --faint: #97938c;
    --line: #e6e2da;
    --accent: #b8902a;
    --accent-soft: #fbf4dd;
    --paper: #ffffff;
    --bg: #f4f1ea;
    --far-left:#3f78c9; --left:#5b9cf6; --center-left:#7fb0e0;
    --center:#caa83a; --center-right:#e09a5a; --right:#e07a4a; --far-right:#cf4a36;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    font-family: 'DM Sans', system-ui, sans-serif;
    color: var(--ink); background: var(--bg);
    line-height: 1.6; font-size: 15px;
    padding: 40px 20px;
  }
  .page {
    max-width: 800px; margin: 0 auto;
    background: var(--paper);
    padding: 56px 60px 64px;
    box-shadow: 0 4px 30px rgba(0,0,0,0.08);
    border-radius: 4px;
  }

  /* Toolbar (screen only) */
  .toolbar {
    max-width: 800px; margin: 0 auto 20px;
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
  }
  .toolbar .hint { color: var(--muted); font-size: 13px; }
  .print-btn {
    display: inline-flex; align-items: center; gap: 8px;
    background: var(--accent); color: #fff; border: none;
    padding: 10px 18px; border-radius: 8px;
    font-family: inherit; font-size: 14px; font-weight: 600; cursor: pointer;
  }
  .print-btn:hover { background: #a37e22; }
  @media print {
    body { background: #fff; padding: 0; }
    .toolbar { display: none; }
    .page { box-shadow: none; max-width: none; padding: 0; border-radius: 0; }
    section { break-inside: avoid; }
    .contested, .src-card { break-inside: avoid; }
  }

  /* Masthead */
  .masthead {
    display: flex; align-items: center; gap: 10px;
    padding-bottom: 14px; margin-bottom: 26px;
    border-bottom: 2px solid var(--ink);
  }
  .masthead .logo {
    width: 26px; height: 26px; border-radius: 6px;
    background: var(--accent); display: flex; align-items: center; justify-content: center;
  }
  .masthead .brand {
    font-family: 'DM Serif Display', serif; font-size: 18px; letter-spacing: -0.2px;
  }
  .masthead .tagline { color: var(--faint); font-size: 12px; margin-left: 2px; }
  .masthead .mode {
    margin-left: auto; font-size: 11px; font-weight: 600;
    text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--accent); background: var(--accent-soft);
    padding: 4px 10px; border-radius: 20px;
  }

  .eyebrow {
    font-size: 11px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase;
    color: var(--accent); margin-bottom: 8px;
  }
  h1 {
    font-family: 'DM Serif Display', serif; font-weight: 400;
    font-size: 34px; line-height: 1.15; letter-spacing: -0.5px; margin-bottom: 12px;
  }
  .meta {
    font-size: 13px; color: var(--muted); margin-bottom: 30px;
    padding-bottom: 22px; border-bottom: 1px solid var(--line);
  }
  .meta a { color: var(--muted); }

  .tldr {
    background: var(--accent-soft); border-left: 3px solid var(--accent);
    padding: 16px 20px; border-radius: 0 8px 8px 0; margin-bottom: 30px;
  }
  .tldr-label {
    display: block; font-size: 11px; font-weight: 700; letter-spacing: 0.1em;
    text-transform: uppercase; color: var(--accent); margin-bottom: 6px;
  }
  .tldr p { font-size: 16px; }

  section { margin-bottom: 34px; }
  h2 {
    font-family: 'DM Serif Display', serif; font-weight: 400; font-size: 21px;
    margin-bottom: 16px; padding-bottom: 8px; border-bottom: 1px solid var(--line);
  }
  h2 small { font-family: 'DM Sans', sans-serif; font-size: 12px; color: var(--faint); font-weight: 400; letter-spacing: 0.02em; }
  .summary p { margin-bottom: 14px; }

  /* Facts */
  ul.facts { list-style: none; }
  ul.facts li {
    display: flex; align-items: flex-start; gap: 10px;
    padding: 11px 0; border-bottom: 1px solid var(--line);
  }
  ul.facts li:last-child { border-bottom: none; }
  .fact-dot { width: 8px; height: 8px; border-radius: 50%; margin-top: 7px; flex-shrink: 0; background: var(--faint); }
  .fact-dot.established { background: #4cae7a; }
  .fact-dot.disputed { background: #e07a4a; }
  .fact-dot.unclear { background: #b9b3a8; }
  .fact-text { flex: 1; }
  .conf-tag {
    font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em;
    padding: 2px 8px; border-radius: 20px; align-self: center; white-space: nowrap;
  }
  .conf-tag.established { background: #e4f3ea; color: #2f7d52; }
  .conf-tag.disputed { background: #fbe9df; color: #b85a2c; }
  .conf-tag.unclear { background: #efece6; color: #837d72; }

  /* Contested */
  .contested { border: 1px solid var(--line); border-radius: 10px; padding: 16px 18px; margin-bottom: 14px; }
  .contested-point { font-weight: 600; margin-bottom: 12px; }
  .contested-sides { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .side-label { display: block; font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); margin-bottom: 4px; }
  .side p { font-size: 14px; color: var(--ink); }

  /* Spectrum */
  .spectrum { margin: 8px 0 18px; }
  .spectrum-labels { display: flex; justify-content: space-between; font-size: 10px; color: var(--faint); margin-bottom: 6px; }
  .spectrum-track { position: relative; height: 110px; }
  .spectrum-bar {
    position: absolute; top: 0; left: 0; right: 0; height: 8px; border-radius: 4px;
    background: linear-gradient(to right, var(--far-left), var(--left), var(--center-left), var(--center), var(--center-right), var(--right), var(--far-right));
  }
  .marker { position: absolute; top: 0; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; }
  .marker-dot { width: 11px; height: 11px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,0.15); margin-top: 2px; }
  .marker-label {
    font-size: 9.5px; color: var(--muted); margin-top: 4px; max-width: 70px; text-align: center;
    white-space: nowrap; transform: rotate(35deg); transform-origin: left top; line-height: 1.2;
  }
  .bias-note { font-size: 14px; color: var(--muted); font-style: italic; padding: 12px 16px; background: #faf8f3; border-radius: 8px; }

  /* Sources */
  .src-group { margin-bottom: 18px; }
  .src-group-head { display: flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 8px; }
  .src-group-dot { width: 9px; height: 9px; border-radius: 50%; }
  .src-card { padding: 9px 0 9px 16px; border-left: 2px solid var(--line); margin-bottom: 8px; }
  .src-name { font-weight: 600; font-size: 14px; }
  .src-name a { color: var(--ink); text-decoration: none; }
  .src-country { font-size: 10px; font-weight: 500; color: var(--faint); border: 1px solid var(--line); padding: 1px 6px; border-radius: 20px; margin-left: 6px; }
  .src-snippet { font-size: 13.5px; color: var(--muted); margin-top: 3px; }
  .src-url { font-size: 11px; color: var(--accent); margin-top: 3px; word-break: break-all; }

  .footer {
    margin-top: 40px; padding-top: 18px; border-top: 1px solid var(--line);
    font-size: 11px; color: var(--faint); display: flex; justify-content: space-between;
  }
</style>
</head>
<body>
  <div class="toolbar">
    <span class="hint">Use your browser's print dialog and choose "Save as PDF".</span>
    <button class="print-btn" onclick="window.print()">
      <svg width="15" height="15" viewBox="0 0 15 15" fill="none"><path d="M4 6V2h7v4M4 11H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1M4 9h7v4H4z" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      Save as PDF
    </button>
  </div>

  <div class="page">
    <div class="masthead">
      <div class="logo">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="3" fill="#fff"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3.05 3.05l1.41 1.41M11.54 11.54l1.41 1.41M11.54 4.46l1.41-1.41M3.05 12.95l1.41-1.41" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/></svg>
      </div>
      <span class="brand">PerspectiveShift</span>
      <span class="tagline">See the full picture</span>
      <span class="mode">${esc(modeLabel)}</span>
    </div>

    ${source ? `<div class="eyebrow">${source}</div>` : ''}
    <h1>${topic}</h1>
    <div class="meta">Analysis generated ${esc(dateStr)}${url ? ` &middot; <a href="${url}">Original article</a>` : ''}</div>

    ${tldrHTML}

    <section class="summary"><h2>Full Summary</h2>${summaryHTML}</section>
    ${factsHTML}
    ${contestedHTML}
    ${spectrumHTML}
    ${sourcesHTML}

    <div class="footer">
      <span>Generated by PerspectiveShift</span>
      <span>${esc(dateStr)}</span>
    </div>
  </div>
</body>
</html>`;
}

$('retryBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'CLOSE_SIDEBAR' });
});

// Start loading
startLoadingAnimation();

// Timeout fallback
setTimeout(() => {
  if ($('loadingScreen') && !$('loadingScreen').classList.contains('hidden')) {
    showError('Analysis timed out. Please close and try again.');
  }
}, 120000);
