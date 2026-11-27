/**
 * Declarative message router for local Categories, Playlists, Videos, Settings, and Backup.
 */

import { getExtensionApi, openOptionsSafe } from "../shared/browser-api.js";
import { MSG } from "../shared/constants.js";
import { broadcastStateUpdate, sanitizeStateForClient } from "./state-presenter.js";

/**
 * Creates a background message handler backed by local storage.
 * @param {object} deps
 */
export function createMessageRouter({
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
