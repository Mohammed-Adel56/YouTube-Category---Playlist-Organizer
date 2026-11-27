/**
 * Content script for YouTube (https://www.youtube.com/*).
 * - Injects "+ Category" button on Watch pages, Shorts, and Video Cards
 * - Handles YouTube SPA navigation & recycled card DOM nodes cleanly
 * - Renders an isolated Shadow DOM Quick-Picker popover & inline category/playlist builder
 */

(() => {
  if (window.__ytcatInjected) return;
  window.__ytcatInjected = true;

  const MSG = {
    GET_STATE: "YTCAT_GET_STATE",
    CREATE_CATEGORY: "YTCAT_CREATE_CATEGORY",
    CREATE_PLAYLIST: "YTCAT_CREATE_PLAYLIST",
    TOGGLE_VIDEO_PLAYLIST: "YTCAT_TOGGLE_VIDEO_PLAYLIST",
    QUICK_ADD_TO_CATEGORY: "YTCAT_QUICK_ADD_TO_CATEGORY",
    SYNC_YOUTUBE: "YTCAT_SYNC_YOUTUBE",
    OPEN_MANAGER: "YTCAT_OPEN_MANAGER",
    OPEN_OPTIONS: "YTCAT_OPEN_OPTIONS",
    STATE_UPDATED: "YTCAT_STATE_UPDATED"
  };

  const CATEGORY_COLORS = [
    "#ef4444", "#f97316", "#f59e0b", "#10b981", "#06b6d4", "#3b82f6", "#6366f1", "#a855f7", "#ec4899"
  ];
  const CATEGORY_ICONS = ["📁", "🎵", "💻", "🎓", "🎬", "🎮", "📚", "🏋️", "🍳", "✈️", "💡", "⭐"];

  const CARD_SELECTORS = [
    "ytd-rich-item-renderer",
    "ytd-video-renderer",
    "ytd-compact-video-renderer",
    "ytd-grid-video-renderer",
    "ytd-playlist-video-renderer",
    "yt-lockup-view-model",
    "ytm-shorts-lockup-view-model",
    "ytd-reel-item-renderer"
  ].join(",");

  let appState = null;
  let shadowRoot = null;
  let shadowHost = null;
  let activeVideo = null;
  let isPickerOpen = false;
  let pickerSearchQuery = "";
  let inlineMode = null; // null | "category" | "playlist"
  let selectedNewCatColor = CATEGORY_COLORS[0];
  let selectedNewCatIcon = CATEGORY_ICONS[0];
  let scanScheduled = false;
  let lastUrl = location.href;
  let toastTimer = null;

  function sendMsg(type, payload = {}) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type, payload }, (res) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(res || { ok: false, error: "Empty response from extension." });
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || "Extension context invalidated. Reload page." });
      }
    });
  }

  function extractVideoId(inputUrl) {
    if (!inputUrl || typeof inputUrl !== "string") return null;
    try {
      const url = new URL(inputUrl, "https://www.youtube.com");
      const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
      if (host === "youtu.be") {
        const id = url.pathname.split("/").filter(Boolean)[0];
        return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
      }
      if (host === "youtube.com" || host === "youtube-nocookie.com") {
        const v = url.searchParams.get("v");
        if (v && /^[A-Za-z0-9_-]{6,20}$/.test(v)) return v;
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts.length >= 2 && ["shorts", "live", "embed", "v"].includes(parts[0])) {
          return /^[A-Za-z0-9_-]{6,20}$/.test(parts[1]) ? parts[1] : null;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function isDarkTheme() {
    return (
      document.documentElement.hasAttribute("dark") ||
      document.body?.hasAttribute("dark") ||
      false
    );
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function folderPlusSvg() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>
      <line x1="12" y1="10" x2="12" y2="16"/>
      <line x1="9" y1="13" x2="15" y2="13"/>
    </svg>`;
  }

  function getSavedPlaylistCount(videoId) {
    if (!appState || !videoId) return 0;
    let count = 0;
    for (const pl of appState.playlists || []) {
      if (Array.isArray(pl.videoIds) && pl.videoIds.includes(videoId)) {
        count++;
      }
    }
    return count;
  }

  function getWatchPageVideoInfo() {
    const videoId = extractVideoId(location.href);
    if (!videoId) return null;

    const titleEl =
      document.querySelector("ytd-watch-metadata h1 yt-formatted-string") ||
      document.querySelector("ytd-watch-metadata #title h1") ||
      document.querySelector("ytd-reel-video-renderer[is-active] h2") ||
      document.querySelector("h1.title");
    const channelEl =
      document.querySelector("ytd-watch-metadata ytd-channel-name a") ||
      document.querySelector("ytd-watch-metadata #channel-name a") ||
      document.querySelector("ytd-reel-video-renderer[is-active] ytd-channel-name a");

    const title =
      titleEl?.textContent?.trim() ||
      document.title.replace(/\s*-\s*YouTube$/, "").trim() ||
      `YouTube Video (${videoId})`;
    const channelTitle = channelEl?.textContent?.trim() || "";

    return {
      id: videoId,
      title,
      channelTitle,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`
    };
  }

  function extractCardVideoInfo(card) {
    const link =
      card.querySelector('a#thumbnail[href]') ||
      card.querySelector('a.yt-lockup-view-model__content-image[href]') ||
      card.querySelector('a[href*="/watch?v="]') ||
      card.querySelector('a[href*="/shorts/"]');
    if (!link) return null;
    const videoId = extractVideoId(link.getAttribute("href") || link.href);
    if (!videoId) return null;

    const titleEl =
      card.querySelector("#video-title") ||
      card.querySelector(".yt-lockup-metadata-view-model__title") ||
      card.querySelector("a#video-title-link") ||
      card.querySelector("h3 a");
    const channelEl =
      card.querySelector("ytd-channel-name a") ||
      card.querySelector("#channel-name #text") ||
      card.querySelector(".yt-content-metadata-view-model__metadata-text");

    const title =
      titleEl?.getAttribute("title")?.trim() ||
      titleEl?.textContent?.trim() ||
      `YouTube Video (${videoId})`;
    const channelTitle = channelEl?.textContent?.trim() || "";

    return {
      id: videoId,
      title,
      channelTitle,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`
    };
  }

  function isElementVisible(node) {
    return Boolean(node && (node.offsetWidth > 0 || node.offsetHeight > 0 || node.getClientRects().length > 0));
  }

  function findFirstVisible(selectors) {
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (isElementVisible(node)) return node;
      }
    }
    return null;
  }

  function findCardThumbnailHost(card) {
    const ytdThumb = card.querySelector("ytd-thumbnail");
    if (ytdThumb) return ytdThumb;

    const lockup = card.matches("yt-lockup-view-model, ytm-shorts-lockup-view-model")
      ? card
      : card.querySelector("yt-lockup-view-model, ytm-shorts-lockup-view-model");
    if (lockup) return lockup;

    const nonAnchorThumb = card.querySelector("yt-thumbnail-view-model");
    if (nonAnchorThumb && !nonAnchorThumb.closest("a")) {
      return nonAnchorThumb;
    }

    return card.querySelector("#thumbnail") || card.querySelector("yt-thumbnail-view-model");
  }

  function updateWatchButtonAppearance(btn, videoId) {
    if (!btn) return;
    const count = getSavedPlaylistCount(videoId);
    btn.dataset.ytcatVideoId = videoId || "";
    btn.classList.toggle("ytcat-is-saved", count > 0);
    const labelSpan = btn.querySelector(".ytcat-watch-label");
    const badgeSpan = btn.querySelector(".ytcat-watch-badge");
    if (count > 0) {
      if (labelSpan) labelSpan.textContent = "Saved";
      if (badgeSpan) {
        badgeSpan.textContent = String(count);
        badgeSpan.style.display = "inline-flex";
      }
    } else {
      if (labelSpan) labelSpan.textContent = "Add to Category";
      if (badgeSpan) {
        badgeSpan.style.display = "none";
      }
    }
  }

  function updateCardButtonAppearance(btn, videoId) {
    if (!btn) return;
    const count = getSavedPlaylistCount(videoId);
    btn.dataset.ytcatVideoId = videoId;
    btn.classList.toggle("ytcat-is-saved", count > 0);
    const label = btn.querySelector(".ytcat-card-label");
    if (label) {
      label.textContent = count > 0 ? `Saved (${count})` : "Add to Category";
    }
    btn.title = count > 0 ? `Saved in ${count} playlist(s) — click to edit` : "Add video to category or playlist";
  }

  function removeWatchButtons() {
    document.getElementById("ytcat-watch-action-btn")?.remove();
    document.getElementById("ytcat-floating-watch-btn")?.remove();
    document.getElementById("ytcat-shorts-action-btn")?.remove();
  }

  function injectWatchButton() {
    const showWatch = appState?.settings?.showWatchButton !== false;

    if (!showWatch) {
      removeWatchButtons();
      return;
    }

    const isWatchPage = location.pathname === "/watch";
    const isShortsPage = location.pathname.startsWith("/shorts/");
    const existing = document.getElementById("ytcat-watch-action-btn");
    const existingFloating = document.getElementById("ytcat-floating-watch-btn");

    if (isWatchPage) {
      const videoInfo = getWatchPageVideoInfo();
      if (!videoInfo) return;

      const menuRenderer = findFirstVisible([
        "ytd-watch-metadata #actions ytd-menu-renderer",
        "#above-the-fold #actions ytd-menu-renderer",
        "ytd-watch-metadata #actions-inner",
        "ytd-watch-metadata #actions",
        "#above-the-fold #actions",
        "ytd-video-primary-info-renderer #menu-container",
        "ytm-slim-video-action-bar-renderer"
      ]);

      if (menuRenderer) {
        if (existingFloating) existingFloating.remove();

        const rawAnchor =
          menuRenderer.querySelector("#top-level-buttons-computed") ||
          menuRenderer.querySelector("#flexible-item-buttons");
        const anchorTarget = isElementVisible(rawAnchor) ? rawAnchor : null;

        let btn = existing;
        if (!btn) {
          btn = document.createElement("button");
          btn.id = "ytcat-watch-action-btn";
          btn.type = "button";
          btn.className = "ytcat-watch-btn";
          btn.innerHTML = `${folderPlusSvg()}<span class="ytcat-watch-label">Add to Category</span><span class="ytcat-watch-badge" style="display:none">0</span>`;
          btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const currentInfo = getWatchPageVideoInfo();
            if (currentInfo) {
              openPicker(currentInfo, btn);
            }
          });
        }

        if (anchorTarget && anchorTarget.parentNode) {
          if (btn.parentNode !== anchorTarget.parentNode || btn.previousElementSibling !== anchorTarget) {
            anchorTarget.parentNode.insertBefore(btn, anchorTarget.nextSibling);
          }
        } else if (!menuRenderer.contains(btn)) {
          menuRenderer.appendChild(btn);
        }

        updateWatchButtonAppearance(btn, videoInfo.id);
      } else {
        if (existing) existing.remove();
        let fBtn = existingFloating;
        if (!fBtn) {
          fBtn = document.createElement("button");
          fBtn.id = "ytcat-floating-watch-btn";
          fBtn.type = "button";
          fBtn.className = "ytcat-floating-watch-btn";
          fBtn.innerHTML = `${folderPlusSvg()}<span class="ytcat-watch-label">Add to Category</span><span class="ytcat-watch-badge" style="display:none">0</span>`;
          fBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const currentInfo = getWatchPageVideoInfo();
            if (currentInfo) openPicker(currentInfo, fBtn);
          });
          document.body?.appendChild(fBtn);
        }
        updateWatchButtonAppearance(fBtn, videoInfo.id);
      }
    } else {
      if (existing) existing.remove();
      if (existingFloating) existingFloating.remove();
    }

    // Shorts button
    const existingShorts = document.getElementById("ytcat-shorts-action-btn");
    if (isShortsPage) {
      const videoInfo = getWatchPageVideoInfo();
      const shortsActions = findFirstVisible([
        "ytd-reel-video-renderer[is-active] #actions",
        "reel-action-bar-view-model",
        "#shorts-player #actions"
      ]);
      if (videoInfo && shortsActions) {
        let sBtn = existingShorts;
        if (!sBtn || !shortsActions.contains(sBtn)) {
          if (existingShorts) existingShorts.remove();
          sBtn = document.createElement("button");
          sBtn.id = "ytcat-shorts-action-btn";
          sBtn.type = "button";
          sBtn.className = "ytcat-shorts-btn";
          sBtn.innerHTML = `<div class="ytcat-shorts-circle">${folderPlusSvg()}</div><span class="ytcat-shorts-label">Category</span>`;
          sBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const currentInfo = getWatchPageVideoInfo();
            if (currentInfo) openPicker(currentInfo, sBtn);
          });
          shortsActions.appendChild(sBtn);
        }
        const count = getSavedPlaylistCount(videoInfo.id);
        sBtn.classList.toggle("ytcat-is-saved", count > 0);
        const lbl = sBtn.querySelector(".ytcat-shorts-label");
        if (lbl) lbl.textContent = count > 0 ? `Saved (${count})` : "Category";
      }
    } else if (existingShorts) {
      existingShorts.remove();
    }
  }

  function injectCardButtons() {
    const showCard = appState?.settings?.showCardButton !== false;
    if (!showCard) {
      document.querySelectorAll(".ytcat-card-btn").forEach((b) => b.remove());
      return;
    }

    const cards = document.querySelectorAll(CARD_SELECTORS);
    for (const card of cards) {
      // Avoid double-injecting when a card container wraps another matched selector
      if (card.parentElement && card.parentElement.closest(CARD_SELECTORS)) {
        continue;
      }

      const info = extractCardVideoInfo(card);
      const thumbHost = findCardThumbnailHost(card);
      if (!info || !thumbHost) {
        const staleBtn = card.querySelector(".ytcat-card-btn");
        if (staleBtn) staleBtn.remove();
        continue;
      }

      // Skip tiny/non-video thumbnails or avatar links
      const rect = thumbHost.getBoundingClientRect();
      if (rect.width > 0 && rect.width < 90) continue;

      if (!thumbHost.classList.contains("ytcat-thumb-anchor")) {
        thumbHost.classList.add("ytcat-thumb-anchor");
      }

      let btn = thumbHost.querySelector(":scope > .ytcat-card-btn");
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ytcat-card-btn";
        btn.innerHTML = `${folderPlusSvg()}<span class="ytcat-card-label">Add to Category</span>`;

        const stopOnly = (e) => {
          e.preventDefault();
          e.stopPropagation();
        };
        btn.addEventListener("pointerdown", stopOnly);
        btn.addEventListener("mousedown", stopOnly);
        btn.addEventListener("mouseup", stopOnly);
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          const freshInfo = extractCardVideoInfo(card) || info;
          openPicker(freshInfo, btn);
        });

        thumbHost.appendChild(btn);
      }

      updateCardButtonAppearance(btn, info.id);
    }
  }

  function refreshAllInjectedButtons() {
    injectWatchButton();
    injectCardButtons();
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(() => {
      scanScheduled = false;
      refreshAllInjectedButtons();
    });
  }

  // ---------------- Shadow DOM Quick Picker & Toast ----------------

  function ensureShadowHost() {
    if (shadowHost && shadowRoot) return;
    shadowHost = document.createElement("div");
    shadowHost.id = "ytcat-shadow-host";
    shadowHost.style.cssText =
      "position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
    shadowRoot = shadowHost.attachShadow({ mode: "open" });
    shadowRoot.innerHTML = `
      <style>
        :host {
          all: initial;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
          font-size: 14px;
        }
        * {
          box-sizing: border-box;
        }
        .backdrop {
          position: fixed;
          inset: 0;
          pointer-events: auto;
          background: transparent;
          display: none;
        }
        .backdrop.open {
          display: block;
        }
        .popover {
          position: fixed;
          width: 368px;
          max-width: calc(100vw - 24px);
          max-height: min(560px, calc(100vh - 24px));
          display: flex;
          flex-direction: column;
          border-radius: 14px;
          overflow: hidden;
          pointer-events: auto;
          background: var(--bg);
          color: var(--fg);
          border: 1px solid var(--border);
          box-shadow: 0 18px 48px rgba(0, 0, 0, 0.32), 0 2px 8px rgba(0, 0, 0, 0.16);
          animation: popIn 0.14s ease-out;
        }
        .popover.light {
          --bg: #ffffff;
          --bg-soft: #f6f7f9;
          --bg-hover: #eef1f5;
          --fg: #0f172a;
          --fg-muted: #64748b;
          --border: #e2e8f0;
          --accent: #ef4444;
          --accent-soft: rgba(239, 68, 68, 0.1);
          --input-bg: #ffffff;
        }
        .popover.dark {
          --bg: #18181b;
          --bg-soft: #222226;
          --bg-hover: #2c2c32;
          --fg: #f4f4f5;
          --fg-muted: #a1a1aa;
          --border: #32323a;
          --accent: #ef4444;
          --accent-soft: rgba(239, 68, 68, 0.18);
          --input-bg: #111114;
        }
        @keyframes popIn {
          from { opacity: 0; transform: translateY(4px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .header {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px 14px;
          border-bottom: 1px solid var(--border);
          background: var(--bg-soft);
        }
        .video-thumb {
          width: 64px;
          height: 36px;
          border-radius: 6px;
          object-fit: cover;
          flex-shrink: 0;
          background: #000;
        }
        .video-meta {
          min-width: 0;
          flex: 1;
        }
        .video-title {
          font-size: 13px;
          font-weight: 600;
          line-height: 1.3;
          color: var(--fg);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .video-sub {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-top: 3px;
          font-size: 11px;
          color: var(--fg-muted);
        }
        .sync-pill {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 1px 6px;
          border-radius: 999px;
          font-size: 10px;
          font-weight: 600;
        }
        .sync-pill.connected {
          background: rgba(16, 185, 129, 0.16);
          color: #10b981;
        }
        .sync-pill.local {
          background: rgba(148, 163, 184, 0.2);
          color: var(--fg-muted);
        }
        .close-btn {
          width: 28px;
          height: 28px;
          border-radius: 8px;
          border: none;
          background: transparent;
          color: var(--fg-muted);
          font-size: 18px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .close-btn:hover {
          background: var(--bg-hover);
          color: var(--fg);
        }
        .search-bar {
          padding: 10px 14px 8px;
          border-bottom: 1px solid var(--border);
          display: flex;
          gap: 8px;
        }
        .input {
          width: 100%;
          height: 32px;
          padding: 0 10px;
          border-radius: 8px;
          border: 1px solid var(--border);
          background: var(--input-bg);
          color: var(--fg);
          font-size: 13px;
          outline: none;
        }
        .input:focus {
          border-color: var(--accent);
        }
        .select {
          height: 32px;
          padding: 0 8px;
          border-radius: 8px;
          border: 1px solid var(--border);
          background: var(--input-bg);
          color: var(--fg);
          font-size: 12px;
          outline: none;
        }
        .body {
          flex: 1;
          overflow-y: auto;
          padding: 10px 14px;
        }
        .cat-group {
          margin-bottom: 12px;
        }
        .cat-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 4px 2px 6px;
        }
        .cat-title {
          display: flex;
          align-items: center;
          gap: 7px;
          font-size: 12px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          color: var(--fg-muted);
          min-width: 0;
        }
        .cat-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .cat-name {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .quick-add-btn {
          border: 1px solid var(--border);
          background: var(--bg-soft);
          color: var(--fg);
          font-size: 11px;
          font-weight: 600;
          padding: 3px 8px;
          border-radius: 6px;
          cursor: pointer;
          flex-shrink: 0;
        }
        .quick-add-btn:hover {
          border-color: var(--accent);
          color: var(--accent);
        }
        .pl-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .pl-row {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 9px;
          border: 1px solid transparent;
          background: var(--bg-soft);
          cursor: pointer;
          text-align: left;
          width: 100%;
          color: var(--fg);
          font-size: 13px;
          transition: background-color 0.12s ease, border-color 0.12s ease;
        }
        .pl-row:hover {
          background: var(--bg-hover);
        }
        .pl-row.checked {
          background: var(--accent-soft);
          border-color: rgba(239, 68, 68, 0.38);
        }
        .checkbox {
          width: 18px;
          height: 18px;
          border-radius: 5px;
          border: 1.5px solid var(--fg-muted);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          font-size: 12px;
          font-weight: 700;
          color: #ffffff;
        }
        .pl-row.checked .checkbox {
          background: var(--accent);
          border-color: var(--accent);
        }
        .pl-info {
          flex: 1;
          min-width: 0;
        }
        .pl-name {
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .pl-meta {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 11px;
          color: var(--fg-muted);
          margin-top: 1px;
        }
        .yt-tag {
          padding: 0 5px;
          border-radius: 4px;
          background: rgba(239, 68, 68, 0.14);
          color: #ef4444;
          font-size: 10px;
          font-weight: 700;
        }
        .empty-note {
          font-size: 12px;
          color: var(--fg-muted);
          padding: 6px 8px;
          border-radius: 8px;
          background: var(--bg-soft);
        }
        .inline-creator {
          padding: 10px 14px;
          border-top: 1px solid var(--border);
          background: var(--bg-soft);
        }
        .creator-tabs {
          display: flex;
          gap: 6px;
        }
        .creator-tab-btn {
          flex: 1;
          height: 30px;
          border-radius: 8px;
          border: 1px solid var(--border);
          background: var(--bg);
          color: var(--fg);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .creator-tab-btn:hover {
          border-color: var(--accent);
          color: var(--accent);
        }
        .creator-form {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .creator-row {
          display: flex;
          gap: 6px;
          align-items: center;
        }
        .chip-row {
          display: flex;
          gap: 5px;
          flex-wrap: wrap;
        }
        .color-dot {
          width: 18px;
          height: 18px;
          border-radius: 50%;
          border: 2px solid transparent;
          cursor: pointer;
          padding: 0;
        }
        .color-dot.active {
          border-color: var(--fg);
          transform: scale(1.12);
        }
        .icon-chip {
          width: 26px;
          height: 26px;
          border-radius: 6px;
          border: 1px solid var(--border);
          background: var(--bg);
          cursor: pointer;
          font-size: 13px;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
        }
        .icon-chip.active {
          border-color: var(--accent);
          background: var(--accent-soft);
        }
        .btn-primary {
          height: 32px;
          padding: 0 12px;
          border: none;
          border-radius: 8px;
          background: var(--accent);
          color: #ffffff;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-primary:hover {
          filter: brightness(1.08);
        }
        .btn-ghost {
          height: 32px;
          padding: 0 10px;
          border: 1px solid var(--border);
          border-radius: 8px;
          background: transparent;
          color: var(--fg-muted);
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
        }
        .footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 8px 14px;
          border-top: 1px solid var(--border);
          font-size: 12px;
        }
        .link-btn {
          border: none;
          background: transparent;
          color: var(--fg-muted);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          padding: 4px 6px;
          border-radius: 6px;
        }
        .link-btn:hover {
          background: var(--bg-hover);
          color: var(--fg);
        }
        .toast {
          position: fixed;
          bottom: 24px;
          right: 24px;
          max-width: 360px;
          padding: 10px 14px;
          border-radius: 10px;
          background: #18181b;
          color: #ffffff;
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
          font-size: 13px;
          font-weight: 500;
          pointer-events: none;
          opacity: 0;
          transform: translateY(8px);
          transition: opacity 0.18s ease, transform 0.18s ease;
        }
        .toast.show {
          opacity: 1;
          transform: translateY(0);
        }
        .toast.warn {
          border-color: rgba(245, 158, 11, 0.6);
        }
      </style>
      <div class="backdrop" id="backdrop"></div>
      <div id="popover-slot"></div>
      <div class="toast" id="toast"></div>
    `;

    shadowRoot.getElementById("backdrop").addEventListener("click", closePicker);
    document.documentElement.appendChild(shadowHost);
  }

  function showToast(message, isWarn = false) {
    ensureShadowHost();
    const toast = shadowRoot.getElementById("toast");
    toast.textContent = message;
    toast.classList.toggle("warn", Boolean(isWarn));
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
    }, 3200);
  }

  function computePopoverPosition(anchorEl) {
    const popW = 368;
    const popH = 480;
    const pad = 12;
    if (!anchorEl || !anchorEl.getBoundingClientRect) {
      return {
        left: Math.max(pad, Math.round((window.innerWidth - popW) / 2)),
        top: Math.max(pad, Math.round((window.innerHeight - popH) / 2))
      };
    }
    const r = anchorEl.getBoundingClientRect();
    let left = r.left;
    let top = r.bottom + 8;

    if (left + popW > window.innerWidth - pad) {
      left = window.innerWidth - popW - pad;
    }
    if (left < pad) left = pad;

    if (top + popH > window.innerHeight - pad) {
      const above = r.top - popH - 8;
      if (above >= pad) {
        top = above;
      } else {
        top = Math.max(pad, window.innerHeight - popH - pad);
      }
    }
    return { left: Math.round(left), top: Math.round(top) };
  }

  let lastAnchorEl = null;

  async function openPicker(videoInfo, anchorEl) {
    activeVideo = videoInfo;
    lastAnchorEl = anchorEl;
    isPickerOpen = true;
    inlineMode = null;
    pickerSearchQuery = "";

    ensureShadowHost();
    if (!appState) {
      const res = await sendMsg(MSG.GET_STATE);
      if (res.ok) appState = res.state;
    }
    renderPicker();
  }

  function closePicker() {
    isPickerOpen = false;
    inlineMode = null;
    if (!shadowRoot) return;
    shadowRoot.getElementById("backdrop").classList.remove("open");
    shadowRoot.getElementById("popover-slot").innerHTML = "";
  }

  function renderPicker() {
    if (!isPickerOpen || !activeVideo || !shadowRoot) return;

    const backdrop = shadowRoot.getElementById("backdrop");
    const slot = shadowRoot.getElementById("popover-slot");
    backdrop.classList.add("open");

    const pos = computePopoverPosition(lastAnchorEl);
    const themeClass = isDarkTheme() ? "dark" : "light";
    const categories = appState?.categories || [];
    const playlists = appState?.playlists || [];
    const connected = Boolean(appState?.authSummary?.isConnected);
    const query = pickerSearchQuery.trim().toLowerCase();

    const groupsHtml = categories
      .map((cat) => {
        const catPlaylists = playlists.filter((p) => p.categoryId === cat.id);
        const matchesCategory = !query || cat.name.toLowerCase().includes(query);
        const visiblePlaylists = matchesCategory
          ? catPlaylists
          : catPlaylists.filter((p) => p.title.toLowerCase().includes(query));

        if (query && !matchesCategory && visiblePlaylists.length === 0) {
          return "";
        }

        const plHtml =
          visiblePlaylists.length > 0
            ? visiblePlaylists
                .map((pl) => {
                  const checked = Array.isArray(pl.videoIds) && pl.videoIds.includes(activeVideo.id);
                  const count = pl.videoIds?.length || 0;
                  const ytTag = pl.youtubePlaylistId ? `<span class="yt-tag">YouTube</span>` : "";
                  const privacyIcon =
                    pl.privacyStatus === "public" ? "🌐" : pl.privacyStatus === "unlisted" ? "🔗" : "🔒";
                  return `
                    <button type="button" class="pl-row ${checked ? "checked" : ""}" data-pl-id="${escapeHtml(pl.id)}">
                      <span class="checkbox">${checked ? "✓" : ""}</span>
                      <span class="pl-info">
                        <span class="pl-name">${escapeHtml(pl.title)}</span>
                        <span class="pl-meta">${privacyIcon} ${count} video${count === 1 ? "" : "s"} ${ytTag}</span>
                      </span>
                    </button>
                  `;
                })
                .join("")
            : `<div class="empty-note">No playlists yet — click "+ Add here" to create one &amp; save.</div>`;

        return `
          <div class="cat-group">
            <div class="cat-header">
              <div class="cat-title">
                <span class="cat-dot" style="background:${escapeHtml(cat.color || "#ef4444")}"></span>
                <span>${escapeHtml(cat.icon || "📁")}</span>
                <span class="cat-name">${escapeHtml(cat.name)}</span>
              </div>
              <button type="button" class="quick-add-btn" data-quick-cat-id="${escapeHtml(cat.id)}">+ Add here</button>
            </div>
            <div class="pl-list">${plHtml}</div>
          </div>
        `;
      })
      .join("");

    let creatorHtml = "";
    if (inlineMode === "category") {
      const colorChips = CATEGORY_COLORS.map(
        (c) =>
          `<button type="button" class="color-dot ${selectedNewCatColor === c ? "active" : ""}" data-color="${c}" style="background:${c}"></button>`
      ).join("");
      const iconChips = CATEGORY_ICONS.map(
        (ic) =>
          `<button type="button" class="icon-chip ${selectedNewCatIcon === ic ? "active" : ""}" data-icon="${ic}">${ic}</button>`
      ).join("");
      creatorHtml = `
        <form class="creator-form" id="new-cat-form">
          <div class="creator-row">
            <input class="input" id="new-cat-name" type="text" placeholder="Category name (e.g. Coding, Music)" required />
          </div>
          <div class="chip-row">${colorChips}</div>
          <div class="chip-row">${iconChips}</div>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--fg-muted);cursor:pointer;">
            <input type="checkbox" id="new-cat-auto-pl" checked />
            Create default playlist &amp; save this video into it
          </label>
          <div class="creator-row" style="justify-content:flex-end;">
            <button type="button" class="btn-ghost" id="cancel-inline">Cancel</button>
            <button type="submit" class="btn-primary">Create Category</button>
          </div>
        </form>
      `;
    } else if (inlineMode === "playlist") {
      const catOptions = categories
        .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.icon || "📁")} ${escapeHtml(c.name)}</option>`)
        .join("");
      creatorHtml = `
        <form class="creator-form" id="new-pl-form">
          <input class="input" id="new-pl-title" type="text" placeholder="Playlist title" required />
          <div class="creator-row">
            <select class="select" id="new-pl-cat" style="flex:1">${catOptions}</select>
            <select class="select" id="new-pl-privacy">
              <option value="private">🔒 Private</option>
              <option value="unlisted">🔗 Unlisted</option>
              <option value="public">🌐 Public</option>
            </select>
          </div>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--fg-muted);cursor:pointer;">
            <input type="checkbox" id="new-pl-save-now" checked />
            Add current video immediately
          </label>
          <div class="creator-row" style="justify-content:flex-end;">
            <button type="button" class="btn-ghost" id="cancel-inline">Cancel</button>
            <button type="submit" class="btn-primary">Create Playlist</button>
          </div>
        </form>
      `;
    } else {
      creatorHtml = `
        <div class="creator-tabs">
          <button type="button" class="creator-tab-btn" id="open-new-cat">+ New Category</button>
          <button type="button" class="creator-tab-btn" id="open-new-pl">+ New Playlist</button>
        </div>
      `;
    }

    slot.innerHTML = `
      <div class="popover ${themeClass}" style="left:${pos.left}px;top:${pos.top}px;" role="dialog" aria-label="Save video to category">
        <div class="header">
          <img class="video-thumb" src="${escapeHtml(activeVideo.thumbnailUrl)}" alt="" />
          <div class="video-meta">
            <div class="video-title" title="${escapeHtml(activeVideo.title)}">${escapeHtml(activeVideo.title)}</div>
            <div class="video-sub">
              <span>${escapeHtml(activeVideo.channelTitle || "YouTube")}</span>
              <span class="sync-pill ${connected ? "connected" : "local"}">
                ${connected ? "● YT Synced" : "Local Mode"}
              </span>
            </div>
          </div>
          <button type="button" class="close-btn" id="close-picker" title="Close">✕</button>
        </div>
        <div class="search-bar">
          <input class="input" id="picker-search" type="search" placeholder="Search categories or playlists..." value="${escapeHtml(pickerSearchQuery)}" />
        </div>
        <div class="body">
          ${groupsHtml || `<div class="empty-note">No matching categories or playlists.</div>`}
        </div>
        <div class="inline-creator">${creatorHtml}</div>
        <div class="footer">
          <button type="button" class="link-btn" id="open-manager-btn">📂 Open Full Manager</button>
          <button type="button" class="link-btn" id="yt-action-btn">
            ${connected ? "🔄 Sync YouTube" : "⚙️ Connect YouTube"}
          </button>
        </div>
      </div>
    `;

    // Wire events inside Shadow DOM
    slot.querySelector("#close-picker")?.addEventListener("click", closePicker);

    const searchInput = slot.querySelector("#picker-search");
    searchInput?.addEventListener("input", (e) => {
      pickerSearchQuery = e.target.value;
      renderPicker();
      const refocused = shadowRoot.getElementById("popover-slot")?.querySelector("#picker-search");
      if (refocused) {
        refocused.focus();
        refocused.setSelectionRange(pickerSearchQuery.length, pickerSearchQuery.length);
      }
    });

    slot.querySelectorAll("[data-pl-id]").forEach((row) => {
      row.addEventListener("click", async () => {
        const playlistId = row.dataset.plId;
        const res = await sendMsg(MSG.TOGGLE_VIDEO_PLAYLIST, {
          playlistId,
          video: activeVideo
        });
        if (!res.ok) {
          showToast(res.error || "Failed to update playlist.", true);
          return;
        }
        appState = res.state;
        refreshAllInjectedButtons();
        renderPicker();
        const pl = appState.playlists.find((p) => p.id === playlistId);
        if (res.syncWarning) {
          showToast(`Saved locally — YouTube sync warning: ${res.syncWarning}`, true);
        } else if (res.added) {
          showToast(`Added to "${pl?.title || "playlist"}"${res.syncedToYouTube ? " (Synced to YouTube)" : ""}`);
        } else {
          showToast(`Removed from "${pl?.title || "playlist"}"`);
        }
      });
    });

    slot.querySelectorAll("[data-quick-cat-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const categoryId = btn.dataset.quickCatId;
        const res = await sendMsg(MSG.QUICK_ADD_TO_CATEGORY, {
          categoryId,
          video: activeVideo
        });
        if (!res.ok) {
          showToast(res.error || "Failed to add to category.", true);
          return;
        }
        appState = res.state;
        refreshAllInjectedButtons();
        renderPicker();
        if (res.syncWarning) {
          showToast(`Saved to "${res.playlistTitle}" locally — YT warning: ${res.syncWarning}`, true);
        } else if (res.alreadyIn) {
          showToast(`Already in "${res.playlistTitle}"`);
        } else {
          showToast(`Saved to "${res.playlistTitle}"${res.syncedToYouTube ? " (Synced to YouTube)" : ""}`);
        }
      });
    });

    slot.querySelector("#open-new-cat")?.addEventListener("click", () => {
      inlineMode = "category";
      renderPicker();
      shadowRoot.getElementById("popover-slot")?.querySelector("#new-cat-name")?.focus();
    });

    slot.querySelector("#open-new-pl")?.addEventListener("click", () => {
      inlineMode = "playlist";
      renderPicker();
      shadowRoot.getElementById("popover-slot")?.querySelector("#new-pl-title")?.focus();
    });

    slot.querySelector("#cancel-inline")?.addEventListener("click", () => {
      inlineMode = null;
      renderPicker();
    });

    slot.querySelectorAll("[data-color]").forEach((dot) => {
      dot.addEventListener("click", () => {
        selectedNewCatColor = dot.dataset.color;
        renderPicker();
      });
    });

    slot.querySelectorAll("[data-icon]").forEach((chip) => {
      chip.addEventListener("click", () => {
        selectedNewCatIcon = chip.dataset.icon;
        renderPicker();
      });
    });

    slot.querySelector("#new-cat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = slot.querySelector("#new-cat-name")?.value?.trim();
      const createDefault = Boolean(slot.querySelector("#new-cat-auto-pl")?.checked);
      if (!name) return;

      const res = await sendMsg(MSG.CREATE_CATEGORY, {
        name,
        color: selectedNewCatColor,
        icon: selectedNewCatIcon,
        createDefaultPlaylist: createDefault,
        defaultPlaylistTitle: name
      });
      if (!res.ok) {
        showToast(res.error || "Could not create category.", true);
        return;
      }
      appState = res.state;
      if (createDefault && res.result?.playlist?.id) {
        const toggleRes = await sendMsg(MSG.TOGGLE_VIDEO_PLAYLIST, {
          playlistId: res.result.playlist.id,
          video: activeVideo
        });
        if (toggleRes.ok) appState = toggleRes.state;
      }
      inlineMode = null;
      refreshAllInjectedButtons();
      renderPicker();
      showToast(`Created category "${name}"${createDefault ? " & saved video" : ""}`);
    });

    slot.querySelector("#new-pl-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = slot.querySelector("#new-pl-title")?.value?.trim();
      const categoryId = slot.querySelector("#new-pl-cat")?.value;
      const privacyStatus = slot.querySelector("#new-pl-privacy")?.value || "private";
      const saveNow = Boolean(slot.querySelector("#new-pl-save-now")?.checked);
      if (!title) return;

      const res = await sendMsg(MSG.CREATE_PLAYLIST, {
        categoryId,
        title,
        privacyStatus
      });
      if (!res.ok) {
        showToast(res.error || "Could not create playlist.", true);
        return;
      }
      appState = res.state;
      if (saveNow && res.result?.id) {
        const toggleRes = await sendMsg(MSG.TOGGLE_VIDEO_PLAYLIST, {
          playlistId: res.result.id,
          video: activeVideo
        });
        if (toggleRes.ok) appState = toggleRes.state;
      }
      inlineMode = null;
      refreshAllInjectedButtons();
      renderPicker();
      showToast(`Created playlist "${title}"${saveNow ? " & saved video" : ""}`);
    });

    slot.querySelector("#open-manager-btn")?.addEventListener("click", () => {
      sendMsg(MSG.OPEN_MANAGER);
      closePicker();
    });

    slot.querySelector("#yt-action-btn")?.addEventListener("click", async () => {
      if (!connected) {
        sendMsg(MSG.OPEN_OPTIONS);
        closePicker();
        return;
      }
      showToast("Syncing playlists from YouTube...");
      const res = await sendMsg(MSG.SYNC_YOUTUBE, { interactive: true });
      if (!res.ok) {
        showToast(res.error || "Sync failed.", true);
        return;
      }
      appState = res.state;
      refreshAllInjectedButtons();
      renderPicker();
      showToast(`Synced ${res.result.totalYouTubePlaylists} YouTube playlists`);
    });
  }

  // ---------------- Lifecycle & Event Listeners ----------------

  async function init() {
    const res = await sendMsg(MSG.GET_STATE);
    if (res.ok) {
      appState = res.state;
    }
    refreshAllInjectedButtons();
    setTimeout(scheduleScan, 600);
    setTimeout(scheduleScan, 1600);

    // Watch YouTube SPA navigation & DOM updates
    const observer = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        closePicker();
      }
      scheduleScan();
    });
    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });

    window.addEventListener("yt-navigate-finish", () => {
      closePicker();
      scheduleScan();
      setTimeout(scheduleScan, 400);
      setTimeout(scheduleScan, 1200);
    });

    window.addEventListener("yt-page-data-updated", scheduleScan);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isPickerOpen) {
        closePicker();
      }
    });

    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === MSG.STATE_UPDATED && message.state) {
        appState = message.state;
        refreshAllInjectedButtons();
        if (isPickerOpen) {
          renderPicker();
        }
      }
    });
  }

  init();
})();
