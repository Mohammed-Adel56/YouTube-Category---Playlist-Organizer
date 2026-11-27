/**
 * Pure YouTube URL parsers, ID generators, video normalization helpers,
 * palette defaults, and initial library state factory.
 */

export const SCHEMA_VERSION = 1;

export const THEME_COLORS = {
  cream: "#FFEFC4",
  sky: "#97D7FF",
  cerulean: "#4D8DBA",
  ocean: "#086288",
  darkCyan: "#60C1E5",
  darkAqua: "#A0E0EF",
  darkCobalt: "#005A9C",
  darkNavy: "#1B365D"
};

export const CATEGORY_COLORS = [
  "#60C1E5",
  "#A0E0EF",
  "#005A9C",
  "#1B365D",
  "#086288",
  "#4D8DBA",
  "#97D7FF",
  "#FFEFC4"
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

/**
 * Generates a compact unique ID with a semantic prefix.
 * @param {string} prefix
 * @returns {string}
 */
export function generateId(prefix = "id") {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

/**
 * Checks whether a string looks like a valid YouTube video ID.
 * @param {string|null|undefined} id
 * @returns {boolean}
 */
export function isValidVideoId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_-]{6,20}$/.test(id);
}

/**
 * Extracts a canonical YouTube video ID from watch, shorts, live, embed, or youtu.be URLs.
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
 * Normalizes a video payload into canonical safe fields.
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
 * Builds a YouTube URL to play all videos in a playlist sequentially.
 * @param {object} playlist
 * @returns {string|null}
 */
export function buildPlayUrl(playlist) {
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
