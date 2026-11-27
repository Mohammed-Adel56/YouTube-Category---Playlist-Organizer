/**
 * Serialized state storage and CRUD operations for categories, playlists,
 * saved videos, auth metadata, and extension settings.
 */

import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  PRIVACY_OPTIONS,
  SCHEMA_VERSION,
  STORAGE_KEY,
  createDefaultState,
  generateId,
  normalizeVideo
} from "./constants.js";

/**
 * Creates a Chrome storage adapter backed by chrome.storage.local.
 * @returns {{ get: Function, set: Function }}
 */
export function createChromeStorageAdapter() {
  return {
    async get(key) {
      const result = await chrome.storage.local.get(key);
      return result?.[key] ?? null;
    },
    async set(key, value) {
      await chrome.storage.local.set({ [key]: value });
    }
  };
}

/**
 * Creates an isolated storage store with serialized writes to avoid race conditions.
 * @param {{ get: Function, set: Function }} [adapter]
 */
export function createStore(adapter = createChromeStorageAdapter()) {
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
      auth: { ...base.auth, ...(raw.auth || {}) },
      settings: { ...base.settings, ...(raw.settings || {}) }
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
        color: CATEGORY_COLORS.includes(color) ? color : CATEGORY_COLORS[state.categories.length % CATEGORY_COLORS.length],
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
          title: (defaultPlaylistTitle || `${cleanName} Playlist`).trim(),
          description: "",
          privacyStatus: state.settings.defaultPrivacy || "private",
          youtubePlaylistId: null,
          thumbnailUrl: "",
          videoIds: [],
          playlistItemMap: {},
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
      if (!cat) {
        throw new Error("Category not found.");
      }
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
      if (idx === -1) {
        throw new Error("Category not found.");
      }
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

  async function createPlaylist({ categoryId, title, description = "", privacyStatus, youtubePlaylistId = null } = {}) {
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
      const privacy = PRIVACY_OPTIONS.includes(privacyStatus)
        ? privacyStatus
        : state.settings.defaultPrivacy || "private";
      const now = Date.now();
      const playlist = {
        id: generateId("pl"),
        categoryId: targetCatId,
        title: cleanTitle,
        description: (description || "").trim(),
        privacyStatus: privacy,
        youtubePlaylistId: youtubePlaylistId || null,
        thumbnailUrl: "",
        videoIds: [],
        playlistItemMap: {},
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
      if (!pl) {
        throw new Error("Playlist not found.");
      }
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
      if (PRIVACY_OPTIONS.includes(patch.privacyStatus)) {
        pl.privacyStatus = patch.privacyStatus;
      }
      if (patch.youtubePlaylistId !== undefined) {
        pl.youtubePlaylistId = patch.youtubePlaylistId;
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
      if (idx === -1) {
        throw new Error("Playlist not found.");
      }
      const [removed] = state.playlists.splice(idx, 1);
      return removed;
    });
  }

  async function addVideoToPlaylist(playlistId, rawVideo, youtubePlaylistItemId = null) {
    const video = normalizeVideo(rawVideo);
    return updateState((state) => {
      const pl = state.playlists.find((p) => p.id === playlistId);
      if (!pl) {
        throw new Error("Playlist not found.");
      }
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
      if (youtubePlaylistItemId) {
        pl.playlistItemMap = pl.playlistItemMap || {};
        pl.playlistItemMap[video.id] = youtubePlaylistItemId;
      }
      if (!pl.thumbnailUrl) {
        pl.thumbnailUrl = state.videos[video.id].thumbnailUrl;
      }
      pl.updatedAt = Date.now();
      return { playlist: pl, video: state.videos[video.id], added: true };
    });
  }

  async function setVideoPlaylistItemId(playlistId, videoId, youtubePlaylistItemId) {
    return updateState((state) => {
      const pl = state.playlists.find((p) => p.id === playlistId);
      if (!pl) return null;
      pl.playlistItemMap = pl.playlistItemMap || {};
      if (youtubePlaylistItemId) {
        pl.playlistItemMap[videoId] = youtubePlaylistItemId;
      } else {
        delete pl.playlistItemMap[videoId];
      }
      pl.updatedAt = Date.now();
      return pl;
    });
  }

  async function removeVideoFromPlaylist(playlistId, videoId) {
    return updateState((state) => {
      const pl = state.playlists.find((p) => p.id === playlistId);
      if (!pl) {
        throw new Error("Playlist not found.");
      }
      const removedItemId = pl.playlistItemMap?.[videoId] || null;
      pl.videoIds = pl.videoIds.filter((id) => id !== videoId);
      if (pl.playlistItemMap) {
        delete pl.playlistItemMap[videoId];
      }
      if (pl.videoIds.length > 0 && state.videos[pl.videoIds[0]]) {
        pl.thumbnailUrl = state.videos[pl.videoIds[0]].thumbnailUrl;
      } else if (pl.videoIds.length === 0) {
        pl.thumbnailUrl = "";
      }
      pl.updatedAt = Date.now();
      return { playlist: pl, removedItemId, videoId };
    });
  }

  async function updateAuth(patch = {}) {
    return updateState((state) => {
      state.auth = { ...state.auth, ...patch };
      return state.auth;
    });
  }

  async function clearAuth({ keepClientConfig = true } = {}) {
    return updateState((state) => {
      const defaults = createDefaultState().auth;
      state.auth = keepClientConfig
        ? {
            ...defaults,
            clientId: state.auth.clientId || "",
            clientSecret: state.auth.clientSecret || "",
            authMode: state.auth.authMode || "auto"
          }
        : defaults;
      return state.auth;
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

  async function importLibrary(payload, { merge = true } = {}) {
    if (!payload || typeof payload !== "object" || !Array.isArray(payload.categories) || !Array.isArray(payload.playlists)) {
      throw new Error("Invalid backup file format. Expected categories and playlists arrays.");
    }
    return updateState((state) => {
      if (!merge) {
        state.categories = structuredClone(payload.categories);
        state.playlists = structuredClone(payload.playlists);
        state.videos = {};
        if (payload.videos && typeof payload.videos === "object") {
          for (const [vid, videoObj] of Object.entries(payload.videos)) {
            if (videoObj) {
              try {
                state.videos[vid] = normalizeVideo({ ...videoObj, id: vid });
              } catch {
                // Skip invalid video entries in imported JSON
              }
            }
          }
        }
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
            target.playlistItemMap = { ...(pl.playlistItemMap || {}), ...(target.playlistItemMap || {}) };
          }
        }
      }

      if (payload.videos && typeof payload.videos === "object") {
        for (const [vid, videoObj] of Object.entries(payload.videos)) {
          if (!state.videos[vid] && videoObj) {
            try {
              state.videos[vid] = normalizeVideo({ ...videoObj, id: vid });
            } catch {
              // Skip invalid video entries in imported JSON
            }
          }
        }
      }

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
    setVideoPlaylistItemId,
    removeVideoFromPlaylist,
    updateAuth,
    clearAuth,
    updateSettings,
    exportLibrary,
    importLibrary
  };
}
