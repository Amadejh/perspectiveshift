// popup.js

let currentArticle = null;
let currentMode = 'quick';
let hasApiKey = false;
let hasSerperKey = false;

const $ = id => document.getElementById(id);

// ─── Init ────────────────────────────────────────────────────────────────────

async function init() {
  // Check API key
  const { apiKey } = await new Promise(res =>
    chrome.runtime.sendMessage({ type: 'GET_API_KEY' }, res)
  );

  // Check Serper key (used for Deep mode)
  const { serperKey } = await new Promise(res =>
    chrome.runtime.sendMessage({ type: 'GET_SERPER_KEY' }, res)
  );

  hasApiKey = !!apiKey;
  hasSerperKey = !!serperKey;

  if (!hasApiKey) {
    showSetup();
  } else {
    showMain();
    await loadArticle();
    updateSessionCount();
  }

  updateSerperStatus();
}

function updateSerperStatus() {
  const el = $('serperKeyStatusDisplay');
  if (!el) return;
  if (hasSerperKey) {
    el.textContent = 'Connected';
    el.classList.add('key-status');
    el.style.color = '';
  } else {
    el.textContent = 'Not set';
    el.classList.remove('key-status');
    el.style.color = 'var(--text-muted)';
  }
}

function showSetup() {
  $('setupSection').classList.add('visible');
  $('analyzeBtn').style.display = 'none';
  $('modeSection') && ($('modeSection').style.display = 'none');
  $('articlePreview').style.display = 'none';
}

function showMain() {
  $('setupSection').classList.remove('visible');
  $('analyzeBtn').style.display = 'flex';
}

// ─── Article Loading ──────────────────────────────────────────────────────────

async function loadArticle() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    const response = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_ARTICLE' });

    if (response?.success && response.data) {
      currentArticle = response.data;
      $('articleSource').textContent = response.data.siteName || 'Unknown source';
      $('articleTitle').textContent = response.data.title || 'No title detected';
      $('articleTitle').classList.remove('loading');
    } else {
      $('articleSource').textContent = 'Page';
      $('articleTitle').textContent = 'Could not detect article title';
    }
  } catch (e) {
    $('articleSource').textContent = 'Page';
    $('articleTitle').textContent = 'Navigate to a news article first';
  }
}

// ─── Mode Toggle ─────────────────────────────────────────────────────────────

$('modeQuick').addEventListener('click', () => setMode('quick'));
$('modeDeep').addEventListener('click', () => setMode('deep'));

function setMode(mode) {
  currentMode = mode;
  $('modeQuick').classList.toggle('active', mode === 'quick');
  $('modeDeep').classList.toggle('active', mode === 'deep');
}

// ─── Analyze ─────────────────────────────────────────────────────────────────

$('analyzeBtn').addEventListener('click', async () => {
  if (!currentArticle) {
    showError('No article detected. Please navigate to a news article.');
    return;
  }

  hideError();
  setLoading(true);

  try {
    // Send analysis request to background
    const response = await new Promise(res =>
      chrome.runtime.sendMessage({
        type: 'ANALYZE',
        payload: { article: currentArticle, mode: currentMode }
      }, res)
    );

    if (!response.success) {
      if (response.error === 'NO_API_KEY') {
        showSetup();
        return;
      }
      if (response.error === 'NO_SERPER_KEY') {
        showError('Deep mode needs a Serper API key. Add one in Settings, or use Quick mode.');
        $('settingsPanel').classList.add('visible');
        setLoading(false);
        return;
      }
      throw new Error(response.error);
    }

    // Increment session count
    incrementSessionCount();

    // Open sidebar with result
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    chrome.runtime.sendMessage({
      type: 'OPEN_SIDEBAR',
      analysisData: { result: response.result, article: currentArticle, mode: currentMode }
    });

    // Close popup
    window.close();

  } catch (e) {
    showError(e.message || 'Analysis failed. Please try again.');
    setLoading(false);
  }
});

// ─── Settings ────────────────────────────────────────────────────────────────

$('settingsToggle').addEventListener('click', () => {
  const panel = $('settingsPanel');
  panel.classList.toggle('visible');
});

$('changeKeyBtn').addEventListener('click', () => {
  $('settingsPanel').classList.remove('visible');
  $('setupSection').classList.add('visible');
  $('apiKeyInput').value = '';
  $('apiKeyInput').focus();
});

$('saveKeyBtn').addEventListener('click', async () => {
  const key = $('apiKeyInput').value.trim();
  if (!key || !key.startsWith('sk-ant-')) {
    showError('Please enter a valid Anthropic API key (starts with sk-ant-)');
    return;
  }

  await new Promise(res =>
    chrome.runtime.sendMessage({ type: 'SET_API_KEY', apiKey: key }, res)
  );

  // Optionally save the Serper key entered during setup.
  const serperKey = $('serperKeyInput')?.value.trim();
  if (serperKey) {
    await new Promise(res =>
      chrome.runtime.sendMessage({ type: 'SET_SERPER_KEY', serperKey }, res)
    );
    hasSerperKey = true;
    updateSerperStatus();
  }

  hasApiKey = true;
  $('setupSection').classList.remove('visible');
  $('analyzeBtn').style.display = 'flex';
  hideError();
  await loadArticle();
  $('articlePreview').style.display = '';
});

// ─── Serper key (settings) ───────────────────────────────────────────────────

$('changeSerperKeyBtn').addEventListener('click', async () => {
  const input = $('serperKeySettingsInput');
  const btn = $('changeSerperKeyBtn');

  // First click reveals the input; second click (Save) stores the value.
  if (input.style.display === 'none') {
    input.style.display = 'block';
    input.value = '';
    input.focus();
    btn.textContent = 'Save Serper key';
    return;
  }

  const serperKey = input.value.trim();
  if (!serperKey) {
    input.style.display = 'none';
    btn.textContent = 'Change Serper key';
    return;
  }

  await new Promise(res =>
    chrome.runtime.sendMessage({ type: 'SET_SERPER_KEY', serperKey }, res)
  );

  hasSerperKey = true;
  updateSerperStatus();
  input.style.display = 'none';
  input.value = '';
  btn.textContent = 'Change Serper key';
});

// ─── Helpers ─────────────────────────────────────────────────────────────────

function setLoading(on) {
  $('analyzeBtn').classList.toggle('loading', on);
  $('analyzeBtn').disabled = on;
}

function showError(msg) {
  const el = $('errorMsg');
  el.textContent = msg;
  el.style.display = 'block';
}

function hideError() {
  $('errorMsg').style.display = 'none';
}

async function updateSessionCount() {
  const { sessions } = await chrome.storage.local.get('sessions');
  const count = sessions || 0;
  if (count > 0) $('sessionCount').textContent = `${count} analyses`;
}

async function incrementSessionCount() {
  const { sessions } = await chrome.storage.local.get('sessions');
  const count = (sessions || 0) + 1;
  await chrome.storage.local.set({ sessions: count });
}

// ─── Start ───────────────────────────────────────────────────────────────────
init();
