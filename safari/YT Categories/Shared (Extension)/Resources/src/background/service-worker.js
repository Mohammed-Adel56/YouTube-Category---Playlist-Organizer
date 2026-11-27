/**
 * Safari classic MV3 Service Worker bundle (auto-generated from src/shared & src/background).
 */
(() => {
"use strict";

// ---- src/shared/video-utils.js ----
/**
 * Pure YouTube URL parsers, ID generators, video normalization helpers,
 * palette defaults, and initial library state factory.
 */

const SCHEMA_VERSION = 1;

const THEME_COLORS = {
  cream: "#FFEFC4",
  sky: "#97D7FF",
  cerulean: "#4D8DBA",
  ocean: "#086288",
  darkCyan: "#60C1E5",
  darkAqua: "#A0E0EF",
  darkCobalt: "#005A9C",
  darkNavy: "#1B365D"
};

const CATEGORY_COLORS = [
  "#60C1E5",
  "#A0E0EF",
  "#005A9C",
  "#1B365D",
  "#086288",
  "#4D8DBA",
  "#97D7FF",
  "#FFEFC4"
];

const CATEGORY_ICONS = [
  "📁",
  "🎵",
  "💻",
  "🎓",
  "🎬",
  "🎮",
  "📚",
  "🏋️",
  "🍳",
  "✈️",
  "💡",
  "⭐"
];

/**
 * Generates a compact unique ID with a semantic prefix.
 * @param {string} prefix
 * @returns {string}
 */
function generateId(prefix = "id") {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

/**
 * Checks whether a string looks like a valid YouTube video ID.
 * @param {string|null|undefined} id
 * @returns {boolean}
 */
function isValidVideoId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(id);
}

/**
 * Extracts a canonical YouTube video ID from watch, shorts, live, embed, or youtu.be URLs.
 * @param {string} inputUrl
 * @returns {string|null}
 */
function extractVideoId(inputUrl) {
  if (!inputUrl || typeof inputUrl !== "string") return null;
  try {
    const url = new URL(inputUrl, "https://www.youtube.com");
    const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return isValidVideoId(id) ? id : null;
    }
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      const vParam = url.searchParams.get("v");
      if (isValidVideoId(vParam)) return vParam;
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length >= 2 && ["shorts", "live", "embed", "v"].includes(parts[0])) {
        return isValidVideoId(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Normalizes a video payload into canonical safe fields.
 * @param {object} video
 * @returns {object}
 */
function normalizeVideo(video) {
  const id = video?.id || extractVideoId(video?.url || "");
  if (!isValidVideoId(id)) {
    throw new Error("Valid YouTube video ID is required.");
  }
  const safeThumb =
    typeof video.thumbnailUrl === "string" && /^https?:\/\//i.test(video.thumbnailUrl)
      ? video.thumbnailUrl
      : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  return {
    id,
    title: (video.title || "").trim() || `YouTube Video (${id})`,
    channelTitle: (video.channelTitle || "").trim(),
    thumbnailUrl: safeThumb,
    url: `https://www.youtube.com/watch?v=${id}`,
    addedAt: video.addedAt || Date.now()
  };
}

/**
 * Builds a YouTube URL to play all videos in a playlist sequentially.
 * @param {object} playlist
 * @returns {string|null}
 */
function buildPlayUrl(playlist) {
  if (!playlist) return null;
  const ids = Array.isArray(playlist.videoIds) ? playlist.videoIds.filter(isValidVideoId) : [];
  if (ids.length === 0) return null;
  if (ids.length === 1) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(ids[0])}`;
  }
  return `https://www.youtube.com/watch_videos?video_ids=${ids.slice(0, 50).map(encodeURIComponent).join(",")}`;
}

/**
 * Creates a fresh default state seeded with one starter category and playlist.
 * @returns {object}
 */
function createDefaultState() {
  const now = Date.now();
  const catId = "cat_default_library";
  const plId = "pl_default_queue";
  return {
    version: SCHEMA_VERSION,
    categories: [
      {
        id: catId,
        name: "My Library",
        color: CATEGORY_COLORS[0],
        icon: "📁",
        createdAt: now,
        order: 0
      }
    ],
    playlists: [
      {
        id: plId,
        categoryId: catId,
        title: "Watch Queue",
        description: "Quickly saved YouTube videos",
        thumbnailUrl: "",
        videoIds: [],
        createdAt: now,
        updatedAt: now
      }
    ],
    videos: {},
    settings: {
      showWatchButton: true,
      showCardButton: true
    }
  };
}

// ---- src/shared/constants.js ----
/**
 * Extension-wide storage key, message names, and helper re-exports.
 */

const STORAGE_KEY = "ytcat_state_v1";

const MSG = {
  GET_STATE: "YTCAT_GET_STATE",
  CREATE_CATEGORY: "YTCAT_CREATE_CATEGORY",
  UPDATE_CATEGORY: "YTCAT_UPDATE_CATEGORY",
  DELETE_CATEGORY: "YTCAT_DELETE_CATEGORY",
  CREATE_PLAYLIST: "YTCAT_CREATE_PLAYLIST",
  UPDATE_PLAYLIST: "YTCAT_UPDATE_PLAYLIST",
  DELETE_PLAYLIST: "YTCAT_DELETE_PLAYLIST",
  TOGGLE_VIDEO_PLAYLIST: "YTCAT_TOGGLE_VIDEO_PLAYLIST",
  QUICK_ADD_TO_CATEGORY: "YTCAT_QUICK_ADD_TO_CATEGORY",
  REMOVE_VIDEO_PLAYLIST: "YTCAT_REMOVE_VIDEO_PLAYLIST",
  UPDATE_SETTINGS: "YTCAT_UPDATE_SETTINGS",
  EXPORT_LIBRARY: "YTCAT_EXPORT_LIBRARY",
  IMPORT_LIBRARY: "YTCAT_IMPORT_LIBRARY",
  OPEN_MANAGER: "YTCAT_OPEN_MANAGER",
  OPEN_OPTIONS: "YTCAT_OPEN_OPTIONS",
  STATE_UPDATED: "YTCAT_STATE_UPDATED"
};

// ---- src/shared/browser-api.js ----
/**
 * Cross-browser WebExtension API wrapper supporting both Safari/Firefox (`browser.*`)
 * and Chrome/Chromium (`chrome.*`) without external polyfills.
 */

function getExtensionApi() {
  return globalThis.browser ?? globalThis.chrome;
}

function isPromiseBasedRuntime() {
  return Boolean(globalThis.browser?.runtime?.sendMessage);
}

/**
 * Sends a runtime message safely across Safari (`browser.*`) and Chrome (`chrome.*`).
 * @param {object} message
 * @param {object} [api]
 * @returns {Promise<any>}
 */
function sendRuntimeMessage(message, api = getExtensionApi()) {
  if (!api?.runtime?.sendMessage) {
    return Promise.resolve({ ok: false, error: "Extension runtime unavailable." });
  }
  if (globalThis.browser?.runtime?.sendMessage) {
    return api.runtime.sendMessage(message).catch((err) => ({
      ok: false,
      error: err?.message || "Failed to reach extension background."
    }));
  }
  return new Promise((resolve) => {
    try {
      api.runtime.sendMessage(message, (res) => {
        if (api.runtime.lastError) {
          resolve({ ok: false, error: api.runtime.lastError.message });
          return;
        }
        resolve(res || { ok: false, error: "No response from extension background." });
      });
    } catch (err) {
      resolve({ ok: false, error: err?.message || "Extension context invalidated." });
    }
  });
}

/**
 * Registers an async background message listener using native Promise return on Safari/Firefox
 * and `return true; sendResponse(...)` on Chrome.
 * @param {Function} asyncHandler
 * @param {object} [api]
 */
function registerRuntimeMessageListener(asyncHandler, api = getExtensionApi()) {
  if (!api?.runtime?.onMessage) return;

  if (globalThis.browser?.runtime?.onMessage) {
    api.runtime.onMessage.addListener((message, sender) =>
      Promise.resolve(asyncHandler(message, sender)).catch((err) => ({
        ok: false,
        error: err?.message || "Unexpected extension error."
      }))
    );
    return;
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    Promise.resolve(asyncHandler(message, sender))
      .then((res) => sendResponse(res))
      .catch((err) => {
        sendResponse({
          ok: false,
          error: err?.message || "Unexpected extension error."
        });
      });
    return true;
  });
}

/**
 * Opens the extension options page, falling back to a new tab if Safari/iOS omits openOptionsPage.
 * @param {string} [fallbackPage]
 * @param {object} [api]
 */
async function openOptionsSafe(fallbackPage = "src/options/options.html", api = getExtensionApi()) {
  try {
    if (api?.runtime?.openOptionsPage) {
      await api.runtime.openOptionsPage();
      return;
    }
  } catch {
    // Fallback below for Safari/iOS when embedded options UI is unavailable
  }
  await api.tabs.create({ url: api.runtime.getURL(fallbackPage) });
}

// ---- src/shared/storage.js ----
/**
 * Serialized local storage repository for Categories, Playlists, Videos, and Settings.
 */



/**
 * Creates a cross-browser storage adapter backed by browser.storage.local / chrome.storage.local.
 * @returns {{ get: Function, set: Function }}
 */
function createChromeStorageAdapter() {
  return {
    async get(key) {
      const api = getExtensionApi();
      const result = await api.storage.local.get(key);
      return result?.[key] ?? null;
    },
    async set(key, value) {
      const api = getExtensionApi();
      await api.storage.local.set({ [key]: value });
    }
  };
}

/**
 * Creates an isolated storage store with serialized writes to avoid race conditions.
 * @param {{ get: Function, set: Function }} [adapter]
 */
function createStore(adapter = createChromeStorageAdapter()) {
  let writeChain = Promise.resolve();

  function runSerialized(task) {
    const next = writeChain.then(task, task);
    writeChain = next.catch(() => {});
    return next;
  }

  function hydrateState(raw) {
    const base = createDefaultState();
    if (!raw || typeof raw !== "object") {
      return base;
    }
    return {
      version: SCHEMA_VERSION,
      categories: Array.isArray(raw.categories) ? raw.categories : base.categories,
      playlists: Array.isArray(raw.playlists) ? raw.playlists : base.playlists,
      videos: raw.videos && typeof raw.videos === "object" ? raw.videos : {},
      settings: {
        showWatchButton: raw.settings?.showWatchButton !== false,
        showCardButton: raw.settings?.showCardButton !== false
      }
    };
  }

  async function getState() {
    const raw = await adapter.get(STORAGE_KEY);
    if (!raw) {
      const initial = createDefaultState();
      await adapter.set(STORAGE_KEY, initial);
      return initial;
    }
    return hydrateState(raw);
  }

  async function updateState(mutator) {
    return runSerialized(async () => {
      const state = await getState();
      const cloned = structuredClone(state);
      const result = await mutator(cloned);
      await adapter.set(STORAGE_KEY, cloned);
      return { state: cloned, result };
    });
  }

  async function createCategory({ name, color, icon, createDefaultPlaylist = false, defaultPlaylistTitle } = {}) {
    const cleanName = (name || "").trim();
    if (!cleanName) {
      throw new Error("Category name is required.");
    }
    return updateState((state) => {
      const exists = state.categories.some(
        (c) => c.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (exists) {
        throw new Error(`Category "${cleanName}" already exists.`);
      }
      const now = Date.now();
      const category = {
        id: generateId("cat"),
        name: cleanName,
        color: CATEGORY_COLORS.includes(color)
          ? color
          : CATEGORY_COLORS[state.categories.length % CATEGORY_COLORS.length],
        icon: icon || CATEGORY_ICONS[state.categories.length % CATEGORY_ICONS.length],
        createdAt: now,
        order: state.categories.length
      };
      state.categories.push(category);

      let playlist = null;
      if (createDefaultPlaylist) {
        playlist = {
          id: generateId("pl"),
          categoryId: category.id,
          title: (defaultPlaylistTitle || cleanName).trim(),
          description: "",
          thumbnailUrl: "",
          videoIds: [],
          createdAt: now,
          updatedAt: now
        };
        state.playlists.push(playlist);
      }

      return { category, playlist };
    });
  }

  async function updateCategory(categoryId, patch = {}) {
    return updateState((state) => {
      const cat = state.categories.find((c) => c.id === categoryId);
      if (!cat) throw new Error("Category not found.");

      if (typeof patch.name === "string") {
        const clean = patch.name.trim();
        if (!clean) throw new Error("Category name cannot be empty.");
        const duplicate = state.categories.some(
          (c) => c.id !== categoryId && c.name.toLowerCase() === clean.toLowerCase()
        );
        if (duplicate) throw new Error(`Category "${clean}" already exists.`);
        cat.name = clean;
      }
      if (typeof patch.color === "string" && patch.color.trim()) {
        cat.color = patch.color.trim();
      }
      if (typeof patch.icon === "string" && patch.icon.trim()) {
        cat.icon = patch.icon.trim();
      }
      if (typeof patch.order === "number") {
        cat.order = patch.order;
      }
      return cat;
    });
  }

  async function deleteCategory(categoryId, { deletePlaylists = false, reassignToCategoryId = null } = {}) {
    return updateState((state) => {
      const idx = state.categories.findIndex((c) => c.id === categoryId);
      if (idx === -1) throw new Error("Category not found.");

      state.categories.splice(idx, 1);

      if (deletePlaylists) {
        state.playlists = state.playlists.filter((p) => p.categoryId !== categoryId);
      } else {
        let targetId = reassignToCategoryId;
        if (!targetId || !state.categories.some((c) => c.id === targetId)) {
          if (state.categories.length > 0) {
            targetId = state.categories[0].id;
          } else {
            const fallback = {
              id: generateId("cat"),
              name: "Uncategorized",
              color: CATEGORY_COLORS[0],
              icon: "📁",
              createdAt: Date.now(),
              order: 0
            };
            state.categories.push(fallback);
            targetId = fallback.id;
          }
        }
        for (const pl of state.playlists) {
          if (pl.categoryId === categoryId) {
            pl.categoryId = targetId;
            pl.updatedAt = Date.now();
          }
        }
      }
      return { deletedCategoryId: categoryId };
    });
  }

  async function createPlaylist({ categoryId, title, description = "" } = {}) {
    const cleanTitle = (title || "").trim();
    if (!cleanTitle) {
      throw new Error("Playlist title is required.");
    }
    return updateState((state) => {
      let targetCatId = categoryId;
      if (!targetCatId || !state.categories.some((c) => c.id === targetCatId)) {
        if (state.categories.length === 0) {
          const fallback = {
            id: generateId("cat"),
            name: "My Library",
            color: CATEGORY_COLORS[0],
            icon: "📁",
            createdAt: Date.now(),
            order: 0
          };
          state.categories.push(fallback);
        }
        targetCatId = state.categories[0].id;
      }
      const now = Date.now();
      const playlist = {
        id: generateId("pl"),
        categoryId: targetCatId,
        title: cleanTitle,
        description: (description || "").trim(),
        thumbnailUrl: "",
        videoIds: [],
        createdAt: now,
        updatedAt: now
      };
      state.playlists.push(playlist);
      return playlist;
    });
  }

  async function updatePlaylist(playlistId, patch = {}) {
    return updateState((state) => {
      const pl = state.playlists.find((p) => p.id === playlistId);
      if (!pl) throw new Error("Playlist not found.");

      if (typeof patch.title === "string") {
        const clean = patch.title.trim();
        if (!clean) throw new Error("Playlist title cannot be empty.");
        pl.title = clean;
      }
      if (typeof patch.description === "string") {
        pl.description = patch.description.trim();
      }
      if (typeof patch.categoryId === "string") {
        if (!state.categories.some((c) => c.id === patch.categoryId)) {
          throw new Error("Target category not found.");
        }
        pl.categoryId = patch.categoryId;
      }
      if (typeof patch.thumbnailUrl === "string") {
        pl.thumbnailUrl = patch.thumbnailUrl;
      }
      pl.updatedAt = Date.now();
      return pl;
    });
  }

  async function deletePlaylist(playlistId) {
    return updateState((state) => {
      const idx = state.playlists.findIndex((p) => p.id === playlistId);
      if (idx === -1) throw new Error("Playlist not found.");
      const [removed] = state.playlists.splice(idx, 1);
      return removed;
    });
  }

  async function addVideoToPlaylist(playlistId, rawVideo) {
    const video = normalizeVideo(rawVideo);
    return updateState((state) => {
      const pl = state.playlists.find((p) => p.id === playlistId);
      if (!pl) throw new Error("Playlist not found.");

      const existing = state.videos[video.id];
      state.videos[video.id] = {
        ...existing,
        ...video,
        title: video.title.startsWith("YouTube Video (") && existing?.title ? existing.title : video.title,
        channelTitle: video.channelTitle || existing?.channelTitle || "",
        addedAt: existing?.addedAt || video.addedAt
      };
      if (!pl.videoIds.includes(video.id)) {
        pl.videoIds.push(video.id);
      }
      if (!pl.thumbnailUrl) {
        pl.thumbnailUrl = state.videos[video.id].thumbnailUrl;
      }
      pl.updatedAt = Date.now();
      return { playlist: pl, video: state.videos[video.id], added: true };
    });
  }

  async function removeVideoFromPlaylist(playlistId, videoId) {
    return updateState((state) => {
      const pl = state.playlists.find((p) => p.id === playlistId);
      if (!pl) throw new Error("Playlist not found.");

      pl.videoIds = pl.videoIds.filter((id) => id !== videoId);
      if (pl.videoIds.length > 0 && state.videos[pl.videoIds[0]]) {
        pl.thumbnailUrl = state.videos[pl.videoIds[0]].thumbnailUrl;
      } else if (pl.videoIds.length === 0) {
        pl.thumbnailUrl = "";
      }
      pl.updatedAt = Date.now();
      return { playlist: pl, videoId };
    });
  }

  async function updateSettings(patch = {}) {
    return updateState((state) => {
      state.settings = { ...state.settings, ...patch };
      return state.settings;
    });
  }

  async function exportLibrary() {
    const state = await getState();
    return {
      exportedAt: new Date().toISOString(),
      version: SCHEMA_VERSION,
      categories: state.categories,
      playlists: state.playlists,
      videos: state.videos,
      settings: state.settings
    };
  }

  function mergeSafeVideos(targetMap, incomingMap, { overwriteExisting = false } = {}) {
    if (!incomingMap || typeof incomingMap !== "object") return;
    for (const [vid, videoObj] of Object.entries(incomingMap)) {
      if (!videoObj) continue;
      if (!overwriteExisting && targetMap[vid]) continue;
      try {
        targetMap[vid] = normalizeVideo({ ...videoObj, id: vid });
      } catch {
        // Skip invalid or unsafe video entries
      }
    }
  }

  async function importLibrary(payload, { merge = true } = {}) {
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.categories) || !Array.isArray(payload.playlists)) {
      throw new Error("Invalid backup file format. Expected categories and playlists arrays.");
    }
    return updateState((state) => {
      if (!merge) {
        state.categories = structuredClone(payload.categories);
        state.playlists = structuredClone(payload.playlists);
        state.videos = {};
        mergeSafeVideos(state.videos, payload.videos, { overwriteExisting: true });
        if (payload.settings) {
          state.settings = { ...state.settings, ...payload.settings };
        }
        return { categoriesCount: state.categories.length, playlistsCount: state.playlists.length };
      }

      const existingCatIds = new Set(state.categories.map((c) => c.id));
      for (const cat of payload.categories) {
        if (cat?.id && cat?.name && !existingCatIds.has(cat.id)) {
          state.categories.push(structuredClone(cat));
          existingCatIds.add(cat.id);
        }
      }

      const existingPlIds = new Set(state.playlists.map((p) => p.id));
      for (const pl of payload.playlists) {
        if (!pl?.id || !pl?.title) continue;
        if (!existingPlIds.has(pl.id)) {
          state.playlists.push(structuredClone(pl));
          existingPlIds.add(pl.id);
        } else {
          const target = state.playlists.find((p) => p.id === pl.id);
          if (target && Array.isArray(pl.videoIds)) {
            for (const vid of pl.videoIds) {
              if (!target.videoIds.includes(vid)) target.videoIds.push(vid);
            }
          }
        }
      }

      mergeSafeVideos(state.videos, payload.videos, { overwriteExisting: false });

      return { categoriesCount: state.categories.length, playlistsCount: state.playlists.length };
    });
  }

  return {
    getState,
    updateState,
    createCategory,
    updateCategory,
    deleteCategory,
    createPlaylist,
    updatePlaylist,
    deletePlaylist,
    addVideoToPlaylist,
    removeVideoFromPlaylist,
    updateSettings,
    exportLibrary,
    importLibrary
  };
}

// ---- src/background/state-presenter.js ----
/**
 * Formats client-facing state and broadcasts live updates across extension
 * views and open YouTube tabs (Chrome + Safari compatible).
 */



/**
 * Returns a clean state snapshot for extension UI and content scripts.
 * @param {object} state
 * @returns {object}
 */
function sanitizeStateForClient(state) {
  return {
    version: state.version,
    categories: state.categories,
    playlists: state.playlists,
    videos: state.videos,
    settings: state.settings
  };
}

/**
 * Broadcasts updated state to open extension views and YouTube tabs.
 * @param {object} state
 */
async function broadcastStateUpdate(state) {
  const api = getExtensionApi();
  const payload = {
    type: MSG.STATE_UPDATED,
    state: sanitizeStateForClient(state)
  };

  try {
    await Promise.resolve(api.runtime.sendMessage(payload));
  } catch {
    // No popup, manager, or options page open
  }

  try {
    const tabs = await api.tabs.query({
      url: ["https://www.youtube.com/*", "https://m.youtube.com/*"]
    });
    for (const tab of tabs) {
      if (tab.id) {
        Promise.resolve(api.tabs.sendMessage(tab.id, payload)).catch(() => {});
      }
    }
  } catch {
    // Ignore tab query errors
  }
}

// ---- src/background/handlers.js ----
/**
 * Declarative message router for local Categories, Playlists, Videos, Settings, and Backup.
 */




/**
 * Creates a background message handler backed by local storage.
 * @param {object} deps
 */
function createMessageRouter({
  store,
  presentState = sanitizeStateForClient,
  notifyAll = broadcastStateUpdate,
  extApi = getExtensionApi()
}) {
  async function publishState(extra = {}) {
    const fresh = await store.getState();
    await notifyAll(fresh);
    return { ok: true, ...extra, state: presentState(fresh) };
  }

  const routes = {
    async [MSG.GET_STATE]() {
      const state = await store.getState();
      return { ok: true, state: presentState(state) };
    },

    async [MSG.CREATE_CATEGORY](payload) {
      const { result } = await store.createCategory(payload);
      return publishState({ result });
    },

    async [MSG.UPDATE_CATEGORY](payload) {
      const { result } = await store.updateCategory(payload.categoryId, payload.patch);
      return publishState({ result });
    },

    async [MSG.DELETE_CATEGORY](payload) {
      const { result } = await store.deleteCategory(payload.categoryId, payload.options);
      return publishState({ result });
    },

    async [MSG.CREATE_PLAYLIST](payload) {
      const { result } = await store.createPlaylist(payload);
      return publishState({ result });
    },

    async [MSG.UPDATE_PLAYLIST](payload) {
      const { result } = await store.updatePlaylist(payload.playlistId, payload.patch);
      return publishState({ result });
    },

    async [MSG.DELETE_PLAYLIST](payload) {
      const { result } = await store.deletePlaylist(payload.playlistId);
      return publishState({ result });
    },

    async [MSG.TOGGLE_VIDEO_PLAYLIST](payload) {
      const { playlistId, video } = payload;
      const before = await store.getState();
      const pl = before.playlists.find((p) => p.id === playlistId);
      if (!pl) throw new Error("Playlist not found.");

      const alreadyIn = pl.videoIds.includes(video.id);
      if (alreadyIn) {
        await store.removeVideoFromPlaylist(playlistId, video.id);
      } else {
        await store.addVideoToPlaylist(playlistId, video);
      }

      return publishState({ added: !alreadyIn });
    },

    async [MSG.QUICK_ADD_TO_CATEGORY](payload) {
      const { categoryId, video } = payload;
      const before = await store.getState();
      const category = before.categories.find((c) => c.id === categoryId);
      if (!category) throw new Error("Category not found.");

      let targetPlaylist = before.playlists.find((p) => p.categoryId === categoryId);
      if (!targetPlaylist) {
        const created = await store.createPlaylist({
          categoryId,
          title: category.name
        });
        targetPlaylist = created.result;
      }

      const alreadyIn = targetPlaylist.videoIds.includes(video.id);
      if (!alreadyIn) {
        await store.addVideoToPlaylist(targetPlaylist.id, video);
      }

      return publishState({
        playlistId: targetPlaylist.id,
        playlistTitle: targetPlaylist.title,
        alreadyIn
      });
    },

    async [MSG.REMOVE_VIDEO_PLAYLIST](payload) {
      const { playlistId, videoId } = payload;
      await store.removeVideoFromPlaylist(playlistId, videoId);
      return publishState();
    },

    async [MSG.UPDATE_SETTINGS](payload) {
      const { result } = await store.updateSettings(payload);
      return publishState({ result });
    },

    async [MSG.EXPORT_LIBRARY]() {
      const data = await store.exportLibrary();
      return { ok: true, data };
    },

    async [MSG.IMPORT_LIBRARY](payload) {
      const { result } = await store.importLibrary(payload.data, { merge: payload.merge ?? true });
      return publishState({ result });
    },

    async [MSG.OPEN_MANAGER]() {
      await extApi.tabs.create({ url: extApi.runtime.getURL("src/manager/manager.html") });
      return { ok: true };
    },

    async [MSG.OPEN_OPTIONS]() {
      await openOptionsSafe("src/options/options.html", extApi);
      return { ok: true };
    }
  };

  return async function handleMessage(message) {
    const { type, payload = {} } = message || {};
    const handler = routes[type];
    if (!handler) {
      throw new Error(`Unknown message type: ${type}`);
    }
    return handler(payload);
  };
}

// ---- src/background/service-worker.js ----
/**
 * Manifest V3 Background Service Worker Entry Point (Chrome + Safari).
 */




const api = getExtensionApi();
const store = createStore();
const handleMessage = createMessageRouter({ store });

api?.runtime?.onInstalled?.addListener(async () => {
  await store.getState();
});

registerRuntimeMessageListener(handleMessage, api);
})();
