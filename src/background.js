// background.js — Service worker, handles Anthropic API calls

const ANTHROPIC_API = 'https://api.anthropic.com/v1/messages';
const MODEL = 'claude-sonnet-5-5'; // update here when Anthropic releases a newer model
const SERPER_API = 'https://google.serper.dev/news';

// ─── Message Router ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'ANALYZE') {
    handleAnalyze(msg.payload, sendResponse);
    return true;
  }

  if (msg.type === 'GET_API_KEY') {
    chrome.storage.local.get('apiKey', (res) => sendResponse({ apiKey: res.apiKey || null }));
    return true;
  }

  if (msg.type === 'SET_API_KEY') {
    chrome.storage.local.set({ apiKey: msg.apiKey }, () => sendResponse({ success: true }));
    return true;
  }

  if (msg.type === 'GET_SERPER_KEY') {
    chrome.storage.local.get('serperKey', (res) => sendResponse({ serperKey: res.serperKey || null }));
    return true;
  }

  if (msg.type === 'SET_SERPER_KEY') {
    chrome.storage.local.set({ serperKey: msg.serperKey }, () => sendResponse({ success: true }));
    return true;
  }

  if (msg.type === 'OPEN_SIDEBAR') {
    // Get the active tab and inject sidebar
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        // Store analysis data temporarily
        chrome.storage.session.set({ pendingAnalysis: msg.analysisData }, () => {
          chrome.tabs.sendMessage(tabs[0].id, { type: 'INJECT_SIDEBAR' });
        });
      }
    });
    return true;
  }

  if (msg.type === 'CLOSE_SIDEBAR') {
    // Get active tab
    if (sender.tab?.id) {
      chrome.tabs.sendMessage(sender.tab.id, { type: 'REMOVE_SIDEBAR' });
    } else {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, { type: 'REMOVE_SIDEBAR' });
      });
    }
    return true;
  }

  if (msg.type === 'SIDEBAR_READY') {
    // Sidebar iframe is ready - deliver pending analysis
    chrome.storage.session.get('pendingAnalysis', (res) => {
      if (res.pendingAnalysis) {
        const tabId = sender.tab?.id;
        if (tabId) {
          chrome.tabs.sendMessage(tabId, {
            type: 'FORWARD_TO_SIDEBAR',
            data: res.pendingAnalysis
          });
        }
        chrome.storage.session.remove('pendingAnalysis');
      }
    });
    return true;
  }
});

// ─── Analysis ────────────────────────────────────────────────────────────────

async function handleAnalyze({ article, mode }, sendResponse) {
  try {
    const { apiKey } = await chrome.storage.local.get('apiKey');
    if (!apiKey) {
      sendResponse({ success: false, error: 'NO_API_KEY' });
      return;
    }

    const isDeep = mode === 'deep';

    // Deep mode needs a Serper key for live news search.
    let serperKey = null;
    if (isDeep) {
      ({ serperKey } = await chrome.storage.local.get('serperKey'));
      if (!serperKey) {
        sendResponse({ success: false, error: 'NO_SERPER_KEY' });
        return;
      }
    }

    const result = await runAnalysis(apiKey, serperKey, article, mode);
    sendResponse({ success: true, result });
  } catch (e) {
    sendResponse({ success: false, error: e.message });
  }
}

async function runAnalysis(apiKey, serperKey, article, mode) {
  const isDeep = mode === 'deep';

  // ── QUICK: no web search, uses Claude's training knowledge only.
  //    Cost: ~$0.01 per call (output tokens only, no search overhead)
  // ── DEEP: Serper.dev news search + Claude synthesis.
  //    Cost: ~$0.03 per call (a few cheap Serper queries + one Claude call)

  const systemPromptQuick = `You are PerspectiveShift, an AI that gives users a balanced multi-perspective summary of news topics.

Using your training knowledge, analyze the article and provide perspectives from across the political spectrum.
Identify left-leaning, centrist, and right-leaning viewpoints that would typically be expressed about this topic.
Also consider international perspectives where relevant.

Respond ONLY with a valid JSON object — no markdown fences, no text outside JSON:
{
  "topic": "clean topic title",
  "tldr": "2-3 sentence plain-English summary",
  "summary": "3-4 paragraph balanced narrative. Use double newlines between paragraphs.",
  "keyFacts": [
    { "fact": "...", "confidence": "established|disputed|unclear" }
  ],
  "contestedPoints": [
    { "point": "...", "sideA": "...", "sideB": "..." }
  ],
  "sources": [
    {
      "name": "e.g. Reuters, Fox News, BBC, Al Jazeera — name well-known outlets that would cover this",
      "lean": "far-left|left|center-left|center|center-right|right|far-right|international",
      "snippet": "how this outlet would typically frame this story",
      "country": "US|UK|EU|International|etc"
    }
  ],
  "biasNote": "1-2 sentences on how this story is typically framed across the spectrum",
  "searchedAt": "${new Date().toISOString()}"
}

List 5-8 representative outlets in sources. Be honest that this is based on training knowledge, not live search.`;

  const systemPromptDeep = `You are PerspectiveShift, an AI that synthesizes news coverage across diverse sources.

You will be given the article plus a set of REAL, pre-fetched news search results (title, snippet, source, url).
Base your analysis on those provided results — do NOT rely on training knowledge for the sources, and do NOT claim to have searched yourself.
Cover the topic from different political perspectives: left-leaning outlets, centrist/wire services, right-leaning outlets, and international coverage.
Use the actual source names and urls from the provided results in your "sources" array.

Respond ONLY with a valid JSON object — no markdown fences, no text outside JSON:
{
  "topic": "clean topic title",
  "tldr": "2-3 sentence plain-English summary",
  "summary": "4-5 paragraph balanced narrative. Use double newlines between paragraphs.",
  "keyFacts": [
    { "fact": "...", "confidence": "established|disputed|unclear" }
  ],
  "contestedPoints": [
    { "point": "...", "sideA": "...", "sideB": "..." }
  ],
  "sources": [
    {
      "name": "Source name (from the provided results)",
      "url": "url from the provided results",
      "lean": "far-left|left|center-left|center|center-right|right|far-right|international",
      "snippet": "one sentence on what this source says",
      "country": "US|UK|EU|International|etc"
    }
  ],
  "biasNote": "1-2 sentences on the overall media framing",
  "searchedAt": "${new Date().toISOString()}"
}

Do not include any text outside the JSON object.`;

  let userPrompt = `Article from ${article.siteName}:
Title: ${article.title}
URL: ${article.url}

${article.body ? `Content:\n${article.body}` : '(No body text — use the title and URL)'}`;

  // ── DEEP: fetch live news via Serper, then hand the snippets to Claude.
  if (isDeep) {
    const queries = await buildSearchQueries(apiKey, article);
    const results = await searchSerper(serperKey, queries);

    if (!results.length) {
      throw new Error('No news results found for this topic. Try Quick mode.');
    }

    const formatted = results
      .map((r, i) => `${i + 1}. [${r.source || 'Unknown'}] ${r.title}\n   ${r.snippet || ''}\n   ${r.link}`)
      .join('\n\n');

    userPrompt += `\n\nLive news search results (use these as your sources):\n${formatted}\n\nPlease analyze this topic and return the JSON.`;
  } else {
    userPrompt += `\n\nPlease analyze this topic and return the JSON.`;
  }

  const requestBody = {
    model: MODEL,
    max_tokens: isDeep ? 3000 : 2000,
    system: isDeep ? systemPromptDeep : systemPromptQuick,
    messages: [{ role: 'user', content: userPrompt }]
  };

  const rawText = await callAnthropic(apiKey, requestBody);

  // Robust JSON parser — handles fences, trailing commas, truncation
  return parseJSON(rawText);
}

// ─── Serper Deep Mode Helpers ──────────────────────────────────────────────────

// Ask Claude for 2-3 targeted news search queries derived from the article.
async function buildSearchQueries(apiKey, article) {
  const system = `You generate news search queries. Given an article, output 2-3 concise Google News search queries that would surface diverse coverage of the same story.
Make the FIRST query a plain topic query (e.g. "Gaza ceasefire 2025").
Make at least one query use site filters across the political spectrum, e.g. "Gaza ceasefire site:bbc.com OR site:foxnews.com OR site:aljazeera.net".
Respond ONLY with a JSON array of strings, nothing else. Example: ["query one", "query two", "query three"]`;

  const userPrompt = `Title: ${article.title}
URL: ${article.url}
${article.body ? `\nContent excerpt:\n${article.body.slice(0, 1500)}` : ''}`;

  try {
    const rawText = await callAnthropic(apiKey, {
      model: MODEL,
      max_tokens: 300,
      system,
      messages: [{ role: 'user', content: userPrompt }]
    });

    const start = rawText.indexOf('[');
    const end = rawText.lastIndexOf(']');
    if (start !== -1 && end !== -1) {
      const arr = JSON.parse(rawText.slice(start, end + 1));
      const queries = arr.filter(q => typeof q === 'string' && q.trim()).slice(0, 3);
      if (queries.length) return queries;
    }
  } catch (_) {
    // fall through to fallback
  }

  // Fallback: just search the article title.
  return [article.title];
}

// Run each query against Serper news, collect, dedupe by domain, keep top results.
async function searchSerper(serperKey, queries) {
  const settled = await Promise.allSettled(
    queries.map(q =>
      fetch(SERPER_API, {
        method: 'POST',
        headers: { 'X-API-KEY': serperKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: query_(q), num: 10 })
      }).then(async r => {
        if (!r.ok) throw new Error(`Serper error ${r.status}`);
        return r.json();
      })
    )
  );

  const all = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && Array.isArray(s.value?.news)) {
      for (const n of s.value.news) {
        all.push({
          title: n.title,
          snippet: n.snippet,
          link: n.link,
          source: n.source
        });
      }
    }
  }

  // Deduplicate by domain, keep top 12-15.
  const seen = new Set();
  const deduped = [];
  for (const item of all) {
    if (!item.link) continue;
    const domain = domainOf(item.link);
    if (seen.has(domain)) continue;
    seen.add(domain);
    deduped.push(item);
    if (deduped.length >= 15) break;
  }

  return deduped;
}

function query_(q) {
  return typeof q === 'string' ? q : String(q);
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch (_) {
    return url;
  }
}

// Single Anthropic Messages call (no tools). Returns last text block.
async function callAnthropic(apiKey, requestBody) {
  const response = await fetch(ANTHROPIC_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify(requestBody)
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `API error ${response.status}`);
  }

  const data = await response.json();
  const textBlocks = data.content.filter(b => b.type === 'text');
  if (!textBlocks.length) throw new Error('No text response from API');
  return textBlocks[textBlocks.length - 1].text;
}

function parseJSON(raw) {
  // 1. Strip markdown fences
  let text = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();

  // 2. Extract outermost { ... }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1) throw new Error('No JSON object found in response.');

  // If truncated (no closing brace), attempt recovery
  let jsonStr = end !== -1 ? text.slice(start, end + 1) : text.slice(start);

  // 3. Try direct parse first
  try {
    return JSON.parse(jsonStr);
  } catch (_) {}

  // 4. Fix common issues: trailing commas before } or ]
  jsonStr = jsonStr
    .replace(/,\s*([}\]])/g, '$1')   // trailing commas
    .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":'); // unquoted keys

  try {
    return JSON.parse(jsonStr);
  } catch (_) {}

  // 5. Truncation recovery — close any open arrays/objects
  jsonStr = closeTruncatedJSON(jsonStr);
  try {
    return JSON.parse(jsonStr);
  } catch (e) {
    throw new Error('Could not parse analysis response. Please try again.');
  }
}

function closeTruncatedJSON(str) {
  const stack = [];
  let inString = false;
  let escape = false;

  for (const ch of str) {
    if (escape) { escape = false; continue; }
    if (ch === '\\' && inString) { escape = true; continue; }
    if (ch === '"') { inString = !inString; continue; }
    if (inString) continue;
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') stack.pop();
  }

  // Remove trailing comma before we close
  let result = str.trimEnd().replace(/,\s*$/, '');
  // Close all open structures
  while (stack.length) result += stack.pop();
  return result;
}
