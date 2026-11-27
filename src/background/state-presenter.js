/**
 * Formats client-facing state and broadcasts live updates across extension
 * views and open YouTube tabs (Chrome + Safari compatible).
 */

import { getExtensionApi } from "../shared/browser-api.js";
import { MSG } from "../shared/constants.js";

/**
 * Returns a clean state snapshot for extension UI and content scripts.
 * @param {object} state
 * @returns {object}
 */
export function sanitizeStateForClient(state) {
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
export async function broadcastStateUpdate(state) {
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
