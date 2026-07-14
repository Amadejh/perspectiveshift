// content.js — Extracts article content from the current page

function extractArticleContent() {
  const url = window.location.href;
  const hostname = window.location.hostname;

  let title = document.title || '';
  let body = '';
  let siteName = hostname.replace('www.', '');

  // Try OpenGraph / meta tags first
  const ogTitle = document.querySelector('meta[property="og:title"]');
  const ogDescription = document.querySelector('meta[property="og:description"]');
  const ogSiteName = document.querySelector('meta[property="og:site_name"]');

  if (ogTitle) title = ogTitle.getAttribute('content') || title;
  if (ogSiteName) siteName = ogSiteName.getAttribute('content') || siteName;

  // Priority selectors per known site patterns
  const articleSelectors = [
    'article',
    '[role="main"]',
    '.article-body',
    '.article__body',
    '.story-body',
    '.post-content',
    '.entry-content',
    '.content-body',
    '#article-body',
    '.ArticleBody',
    '.article-content',
    '.post-body',
    '.field-items',                 // Drupal
    '.ssrcss-11r1m41-RichTextComponentWrapper', // BBC
    '.dcr-',                         // Guardian (partial)
    'main',
  ];

  let articleEl = null;
  for (const sel of articleSelectors) {
    articleEl = document.querySelector(sel);
    if (articleEl && articleEl.innerText.length > 300) break;
  }

  // Reddit-specific
  if (hostname.includes('reddit.com')) {
    const postTitle = document.querySelector('h1');
    if (postTitle) title = postTitle.innerText;
    const postBody = document.querySelector('[data-test-id="post-content"]') ||
                     document.querySelector('.Post') ||
                     document.querySelector('[slot="text-body"]');
    if (postBody) body = postBody.innerText;

    // Also grab top comments for context
    const comments = [...document.querySelectorAll('[data-testid="comment"]')].slice(0, 5);
    if (comments.length) {
      body += '\n\nTop comments:\n' + comments.map(c => c.innerText.slice(0, 200)).join('\n---\n');
    }
  }

  if (!body && articleEl) {
    // Strip nav, ads, footers
    const cloned = articleEl.cloneNode(true);
    ['nav', 'footer', 'aside', 'script', 'style', '.ad', '.advertisement', '.related', '.sidebar'].forEach(sel => {
      cloned.querySelectorAll(sel).forEach(el => el.remove());
    });
    body = cloned.innerText;
  }

  // Fallback: largest text block on page
  if (!body || body.length < 200) {
    const paragraphs = [...document.querySelectorAll('p')];
    body = paragraphs.map(p => p.innerText).filter(t => t.length > 50).join('\n');
  }

  // Add meta description as fallback
  if (!body && ogDescription) {
    body = ogDescription.getAttribute('content') || '';
  }

  // Trim to ~4000 chars to keep tokens manageable
  body = body.slice(0, 4000).trim();

  return {
    url,
    siteName,
    title: title.slice(0, 300),
    body,
    timestamp: Date.now()
  };
}

// Listen for extraction requests from popup/background
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'EXTRACT_ARTICLE') {
    try {
      const data = extractArticleContent();
      sendResponse({ success: true, data });
    } catch (e) {
      sendResponse({ success: false, error: e.message });
    }
  }

  if (msg.type === 'INJECT_SIDEBAR') {
    injectSidebar();
    sendResponse({ success: true });
  }

  if (msg.type === 'REMOVE_SIDEBAR') {
    removeSidebar();
    sendResponse({ success: true });
  }

  if (msg.type === 'FORWARD_TO_SIDEBAR') {
    // Forward data into the iframe
    const iframe = document.getElementById('perspectiveshift-iframe');
    if (iframe?.contentWindow) {
      iframe.contentWindow.postMessage({
        type: 'PERSPECTIVESHIFT_DATA',
        payload: msg.data
      }, '*');
    } else {
      // Iframe not ready yet - retry shortly
      setTimeout(() => {
        const iframeRetry = document.getElementById('perspectiveshift-iframe');
        if (iframeRetry?.contentWindow) {
          iframeRetry.contentWindow.postMessage({
            type: 'PERSPECTIVESHIFT_DATA',
            payload: msg.data
          }, '*');
        }
      }, 800);
    }
    sendResponse({ success: true });
  }

  return true;
});

// ─── Sidebar Injection ──────────────────────────────────────────────────────

function injectSidebar() {
  if (document.getElementById('perspectiveshift-sidebar-host')) return;

  // Full blur backdrop
  const overlay = document.createElement('div');
  overlay.id = 'perspectiveshift-overlay';
  overlay.style.cssText = `
    position: fixed;
    inset: 0;
    background: rgba(0,0,0,0.55);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    z-index: 2147483644;
    pointer-events: auto;
    opacity: 0;
    transition: opacity 0.3s ease;
  `;
  overlay.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'CLOSE_SIDEBAR' });
  });

  // Centered overlay panel — 82vw wide, 88vh tall
  const host = document.createElement('div');
  host.id = 'perspectiveshift-sidebar-host';
  host.style.cssText = `
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -48%) scale(0.97);
    width: 82vw;
    max-width: 1300px;
    height: 88vh;
    z-index: 2147483647;
    border: none;
    border-radius: 16px;
    overflow: hidden;
    box-shadow: 0 32px 80px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.06);
    opacity: 0;
    transition: transform 0.35s cubic-bezier(0.34,1.56,0.64,1), opacity 0.3s ease;
  `;

  const iframe = document.createElement('iframe');
  iframe.src = chrome.runtime.getURL('src/sidebar.html');
  iframe.style.cssText = 'width:100%;height:100%;border:none;display:block;';
  iframe.id = 'perspectiveshift-iframe';

  host.appendChild(iframe);
  document.body.appendChild(overlay);
  document.body.appendChild(host);

  // Animate in
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      overlay.style.opacity = '1';
      host.style.opacity = '1';
      host.style.transform = 'translate(-50%, -50%) scale(1)';
    });
  });
}

function removeSidebar() {
  const host = document.getElementById('perspectiveshift-sidebar-host');
  const overlay = document.getElementById('perspectiveshift-overlay');

  if (host) {
    host.style.opacity = '0';
    host.style.transform = 'translate(-50%, -48%) scale(0.97)';
    setTimeout(() => host.remove(), 320);
  }
  if (overlay) {
    overlay.style.opacity = '0';
    setTimeout(() => overlay.remove(), 320);
  }
}
