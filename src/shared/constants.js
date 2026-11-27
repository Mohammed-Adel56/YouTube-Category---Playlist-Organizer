/**
 * Shared constants, defaults, and URL helpers for YT Categories extension.
 */

export const STORAGE_KEY = "ytcat_state_v1";
export const SCHEMA_VERSION = 1;

export const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
export const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube";

export const CATEGORY_COLORS = [
  "#ef4444",
  "#f97316",
  "#f59e0b",
  "#10b981",
  "#06b6d4",
  "#3b82f6",
  "#6366f1",
  "#a855f7",
  "#ec4899"
];

export const CATEGORY_ICONS = [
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

export const PRIVACY_OPTIONS = ["private", "unlisted", "public"];

export const MSG = {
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
  SYNC_YOUTUBE: "YTCAT_SYNC_YOUTUBE",
  PUSH_PLAYLIST_TO_YOUTUBE: "YTCAT_PUSH_PLAYLIST_TO_YOUTUBE",
  AUTH_CONNECT: "YTCAT_AUTH_CONNECT",
  AUTH_DISCONNECT: "YTCAT_AUTH_DISCONNECT",
  AUTH_SAVE_CONFIG: "YTCAT_AUTH_SAVE_CONFIG",
  UPDATE_SETTINGS: "YTCAT_UPDATE_SETTINGS",
  EXPORT_LIBRARY: "YTCAT_EXPORT_LIBRARY",
  IMPORT_LIBRARY: "YTCAT_IMPORT_LIBRARY",
  OPEN_MANAGER: "YTCAT_OPEN_MANAGER",
  OPEN_OPTIONS: "YTCAT_OPEN_OPTIONS",
  STATE_UPDATED: "YTCAT_STATE_UPDATED"
};

/**
 * Generates a compact random ID with a semantic prefix.
 * @param {string} prefix
 * @returns {string}
 */
export function generateId(prefix = "id") {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

/**
 * Creates a fresh default state seeded with one starter category and playlist.
 * @returns {object}
 */
export function createDefaultState() {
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
        privacyStatus: "private",
        youtubePlaylistId: null,
        thumbnailUrl: "",
        videoIds: [],
        playlistItemMap: {},
        createdAt: now,
        updatedAt: now
      }
    ],
    videos: {},
    auth: {
      clientId: "",
      clientSecret: "",
      authMode: "auto",
      accessToken: "",
      refreshToken: "",
      expiresAt: 0,
      channel: null
    },
    settings: {
      showWatchButton: true,
      showCardButton: true,
      autoSyncOnSave: true,
      defaultPrivacy: "private",
      lastSyncAt: 0
    }
  };
}

/**
 * Extracts a canonical 11-char or valid YouTube video ID from any YouTube URL.
 * @param {string} inputUrl
 * @returns {string|null}
 */
export function extractVideoId(inputUrl) {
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
 * Checks if a string resembles a YouTube video ID.
 * @param {string|null|undefined} id
 * @returns {boolean}
 */
export function isValidVideoId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(id);
}

/**
 * Builds canonical watch and thumbnail URLs for a YouTube video.
 * @param {object} video
 * @returns {object}
 */
export function normalizeVideo(video) {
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
 * Builds a YouTube URL to play an entire playlist (synced or local queue).
 * @param {object} playlist
 * @returns {string|null}
 */
export function buildPlayUrl(playlist) {
  if (!playlist) return null;
  if (playlist.youtubePlaylistId) {
    return `https://www.youtube.com/playlist?list=${encodeURIComponent(playlist.youtubePlaylistId)}`;
  }
  const ids = Array.isArray(playlist.videoIds) ? playlist.videoIds.filter(isValidVideoId) : [];
  if (ids.length === 0) return null;
  if (ids.length === 1) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(ids[0])}`;
  }
  return `https://www.youtube.com/watch_videos?video_ids=${ids.slice(0, 50).map(encodeURIComponent).join(",")}`;
}
