/**
 * Content-script namespace, message constants, state holder,
 * and background communication bridge.
 */

(() => {
  const ns = (globalThis.YTCat = globalThis.YTCat || {});

  ns.MSG = {
    GET_STATE: "YTCAT_GET_STATE",
    CREATE_CATEGORY: "YTCAT_CREATE_CATEGORY",
    CREATE_PLAYLIST: "YTCAT_CREATE_PLAYLIST",
    TOGGLE_VIDEO_PLAYLIST: "YTCAT_TOGGLE_VIDEO_PLAYLIST",
    QUICK_ADD_TO_CATEGORY: "YTCAT_QUICK_ADD_TO_CATEGORY",
    OPEN_MANAGER: "YTCAT_OPEN_MANAGER",
    OPEN_OPTIONS: "YTCAT_OPEN_OPTIONS",
    STATE_UPDATED: "YTCAT_STATE_UPDATED"
  };

  ns.CATEGORY_COLORS = [
    "#60C1E5",
    "#A0E0EF",
    "#005A9C",
    "#1B365D",
    "#086288",
    "#4D8DBA",
    "#97D7FF",
    "#FFEFC4"
  ];

  ns.CATEGORY_ICONS = ["📁", "🎵", "💻", "🎓", "🎬", "🎮", "📚", "🏋️", "🍳", "✈️", "💡", "⭐"];

  ns.CARD_SELECTORS = [
    "ytd-rich-item-renderer",
    "ytd-video-renderer",
    "ytd-compact-video-renderer",
    "ytd-grid-video-renderer",
    "ytd-playlist-video-renderer",
    "yt-lockup-view-model",
    "ytm-shorts-lockup-view-model",
    "ytd-reel-item-renderer",
    "ytm-video-with-context-renderer",
    "ytm-compact-video-renderer",
    "ytm-rich-item-renderer"
  ].join(",");

  let currentState = null;

  ns.getApi = () => globalThis.browser ?? globalThis.chrome;
  ns.getState = () => currentState;
  ns.setState = (nextState) => {
    currentState = nextState;
  };

  ns.getSavedPlaylistCount = (videoId) => {
    if (!currentState || !videoId) return 0;
    let count = 0;
    for (const pl of currentState.playlists || []) {
      if (Array.isArray(pl.videoIds) && pl.videoIds.includes(videoId)) {
        count++;
      }
    }
    return count;
  };

  ns.sendMsg = (type, payload = {}) => {
    const api = ns.getApi();
    if (!api?.runtime?.sendMessage) {
      return Promise.resolve({ ok: false, error: "Extension runtime unavailable." });
    }
    if (globalThis.browser?.runtime?.sendMessage) {
      return api.runtime.sendMessage({ type, payload }).catch((err) => ({
        ok: false,
        error: err?.message || "Extension context invalidated. Reload page."
      }));
    }
    return new Promise((resolve) => {
      try {
        api.runtime.sendMessage({ type, payload }, (res) => {
          if (api.runtime.lastError) {
            resolve({ ok: false, error: api.runtime.lastError.message });
            return;
          }
          resolve(res || { ok: false, error: "Empty response from extension." });
        });
      } catch (err) {
        resolve({
          ok: false,
          error: err?.message || "Extension context invalidated. Reload page."
        });
      }
    });
  };

  ns.escapeHtml = (str) =>
    String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  ns.folderPlusSvg = () =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>
      <line x1="12" y1="10" x2="12" y2="16"/>
      <line x1="9" y1="13" x2="15" y2="13"/>
    </svg>`;
})();
