/**
 * Formats client-facing state and broadcasts live updates across extension
 * views and open YouTube tabs.
 */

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
  const payload = {
    type: MSG.STATE_UPDATED,
    state: sanitizeStateForClient(state)
  };

  try {
    await chrome.runtime.sendMessage(payload);
  } catch {
    // No popup, manager, or options page open
  }

  try {
    const tabs = await chrome.tabs.query({
      url: ["https://www.youtube.com/*", "https://m.youtube.com/*"]
    });
    for (const tab of tabs) {
      if (tab.id) {
        chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
      }
    }
  } catch {
    // Ignore tab query errors
  }
}
