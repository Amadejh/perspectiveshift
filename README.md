# PerspectiveShift

Chrome extension that analyzes any news article across the political spectrum. One click gives you a balanced summary, key facts with confidence ratings, contested points, and how outlets from left to right (plus international media) frame the same story.

Built with Claude (Anthropic API) — analysis renders in an injected sidebar on the page you're reading.

## How it works

- **Quick mode** — Claude analyzes the article using training knowledge and maps typical framing across ~5–8 representative outlets. (~$0.01–0.03 per analysis)
- **Deep mode** — generates targeted search queries, pulls live coverage via the Serper news API, deduplicates by domain, and synthesizes real sources with links and political-lean labels. (~$0.08–0.15 per analysis)

Output includes: TL;DR, balanced narrative summary, key facts (established / disputed / unclear), contested points with both sides, source list with lean + country, and a bias note.

## Install (unpacked)

1. Clone this repo
2. Open `chrome://extensions`, enable **Developer mode**
3. **Load unpacked** → select the project folder
4. Click the extension icon and add your keys in settings:
   - [Anthropic API key](https://console.anthropic.com/) — required
   - [Serper API key](https://serper.dev/) — only for Deep mode

Keys are stored locally in `chrome.storage` and are only sent to the respective APIs. Bring your own keys — nothing is proxied through a third-party server.

## Stack

Manifest V3 · vanilla JS service worker · content script + injected sidebar (iframe) · Anthropic Messages API · Serper.dev news search

## Status

v1.0 — working prototype. Built with Claude Code.