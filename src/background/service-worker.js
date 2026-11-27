/**
 * Manifest V3 Background Service Worker.
 * Handles state management, YouTube Data API v3 sync, OAuth authentication,
 * and cross-tab live state updates.
 */

import { MSG } from "../shared/constants.js";
import { createStore } from "../shared/storage.js";
import { createYouTubeService, hasValidManifestOAuth } from "../shared/youtube-api.js";

const store = createStore();
const yt = createYouTubeService({ store });

function sanitizeStateForClient(state) {
  const manifest = chrome.runtime.getManifest();
  const hasManifestClient = hasValidManifestOAuth(manifest);
  const isConnected = Boolean(state.auth?.channel || state.auth?.accessToken || state.auth?.refreshToken);
  return {
    version: state.version,
    categories: state.categories,
    playlists: state.playlists,
    videos: state.videos,
    settings: state.settings,
    authSummary: {
      isConnected,
      hasManifestOAuth: hasManifestClient,
      hasClientId: hasManifestClient || Boolean(state.auth?.clientId),
      hasClientSecret: Boolean(state.auth?.clientSecret),
      clientId: state.auth?.clientId || "",
      authMode: hasManifestClient ? "chrome_oauth" : state.auth?.authMode || "web_oauth",
      channel: state.auth?.channel || null,
      redirectUri: chrome.identity?.getRedirectURL ? chrome.identity.getRedirectURL() : "",
      extensionId: chrome.runtime.id
    }
  };
}

async function broadcastStateUpdate(state) {
  const payload = {
    type: MSG.STATE_UPDATED,
    state: sanitizeStateForClient(state)
  };
  try {
    await chrome.runtime.sendMessage(payload);
  } catch {
    // No open popup/manager listening
  }
  try {
    const tabs = await chrome.tabs.query({ url: ["https://www.youtube.com/*", "https://m.youtube.com/*"] });
    for (const tab of tabs) {
      if (tab.id) {
        chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
      }
    }
  } catch {
    // Ignore tab query errors
  }
}

async function trySyncAddVideo({ playlistId, video }) {
  const current = await store.getState();
  const playlist = current.playlists.find((p) => p.id === playlistId);
  if (!playlist || !current.settings.autoSyncOnSave) {
    return { synced: false, warning: null };
  }
  const { token } = await yt.getValidAccessToken({ interactive: false });
  if (!token) {
    return { synced: false, warning: null };
  }

  try {
    let ytId = playlist.youtubePlaylistId;
    if (!ytId) {
      const created = await yt.createYouTubePlaylist(
        {
          title: playlist.title,
          description: playlist.description || "",
          privacyStatus: playlist.privacyStatus || "private"
        },
        token
      );
      ytId = created.id;
      await store.updatePlaylist(playlistId, { youtubePlaylistId: ytId });
    }
    const item = await yt.addVideoToYouTubePlaylist(ytId, video.id, token);
    if (item?.id) {
      await store.setVideoPlaylistItemId(playlistId, video.id, item.id);
    }
    return { synced: true, warning: null };
  } catch (err) {
    return { synced: false, warning: err.message || "YouTube sync failed." };
  }
}

async function trySyncRemoveVideo({ youtubePlaylistId, videoId, playlistItemId }) {
  if (!youtubePlaylistId) return { synced: false, warning: null };
  const current = await store.getState();
  if (!current.settings.autoSyncOnSave) return { synced: false, warning: null };
  const { token } = await yt.getValidAccessToken({ interactive: false });
  if (!token) return { synced: false, warning: null };

  try {
    await yt.removeVideoFromYouTubePlaylist(
      { youtubePlaylistId, videoId, playlistItemId },
      token
    );
    return { synced: true, warning: null };
  } catch (err) {
    return { synced: false, warning: err.message || "YouTube delete sync failed." };
  }
}

async function handleMessage(message) {
  const { type, payload = {} } = message || {};

  switch (type) {
    case MSG.GET_STATE: {
      const state = await store.getState();
      return { ok: true, state: sanitizeStateForClient(state) };
    }

    case MSG.CREATE_CATEGORY: {
      const { state, result } = await store.createCategory(payload);
      await broadcastStateUpdate(state);
      return { ok: true, result, state: sanitizeStateForClient(state) };
    }

    case MSG.UPDATE_CATEGORY: {
      const { state, result } = await store.updateCategory(payload.categoryId, payload.patch);
      await broadcastStateUpdate(state);
      return { ok: true, result, state: sanitizeStateForClient(state) };
    }

    case MSG.DELETE_CATEGORY: {
      const { state, result } = await store.deleteCategory(payload.categoryId, payload.options);
      await broadcastStateUpdate(state);
      return { ok: true, result, state: sanitizeStateForClient(state) };
    }

    case MSG.CREATE_PLAYLIST: {
      const { state, result: playlist } = await store.createPlaylist(payload);
      let syncWarning = null;
      let syncedToYouTube = false;

      if (payload.createOnYouTube !== false && state.settings.autoSyncOnSave) {
        const { token } = await yt.getValidAccessToken({ interactive: false });
        if (token) {
          try {
            const created = await yt.createYouTubePlaylist(
              {
                title: playlist.title,
                description: playlist.description || "",
                privacyStatus: playlist.privacyStatus || "private"
              },
              token
            );
            await store.updatePlaylist(playlist.id, { youtubePlaylistId: created.id });
            syncedToYouTube = true;
          } catch (err) {
            syncWarning = err.message;
          }
        }
      }

      const fresh = await store.getState();
      await broadcastStateUpdate(fresh);
      return {
        ok: true,
        result: fresh.playlists.find((p) => p.id === playlist.id) || playlist,
        syncedToYouTube,
        syncWarning,
        state: sanitizeStateForClient(fresh)
      };
    }

    case MSG.UPDATE_PLAYLIST: {
      const { state, result: playlist } = await store.updatePlaylist(payload.playlistId, payload.patch);
      let syncWarning = null;
      if (playlist.youtubePlaylistId && (payload.patch?.title || payload.patch?.description !== undefined || payload.patch?.privacyStatus)) {
        const { token } = await yt.getValidAccessToken({ interactive: false });
        if (token) {
          try {
            await yt.updateYouTubePlaylist(
              playlist.youtubePlaylistId,
              {
                title: playlist.title,
                description: playlist.description || "",
                privacyStatus: playlist.privacyStatus || "private"
              },
              token
            );
          } catch (err) {
            syncWarning = err.message;
          }
        }
      }
      await broadcastStateUpdate(state);
      return { ok: true, result: playlist, syncWarning, state: sanitizeStateForClient(state) };
    }

    case MSG.DELETE_PLAYLIST: {
      const before = await store.getState();
      const target = before.playlists.find((p) => p.id === payload.playlistId);
      const { state, result } = await store.deletePlaylist(payload.playlistId);
      let syncWarning = null;
      if (payload.alsoDeleteOnYouTube && target?.youtubePlaylistId) {
        const { token } = await yt.getValidAccessToken({ interactive: false });
        if (token) {
          try {
            await yt.deleteYouTubePlaylist(target.youtubePlaylistId, token);
          } catch (err) {
            syncWarning = err.message;
          }
        }
      }
      await broadcastStateUpdate(state);
      return { ok: true, result, syncWarning, state: sanitizeStateForClient(state) };
    }

    case MSG.TOGGLE_VIDEO_PLAYLIST: {
      const { playlistId, video } = payload;
      const before = await store.getState();
      const pl = before.playlists.find((p) => p.id === playlistId);
      if (!pl) throw new Error("Playlist not found.");

      const alreadyIn = pl.videoIds.includes(video.id);
      let added = false;
      let syncRes = { synced: false, warning: null };

      if (alreadyIn) {
        const ytId = pl.youtubePlaylistId;
        const { result: removed } = await store.removeVideoFromPlaylist(playlistId, video.id);
        syncRes = await trySyncRemoveVideo({
          youtubePlaylistId: ytId,
          videoId: video.id,
          playlistItemId: removed.removedItemId
        });
      } else {
        await store.addVideoToPlaylist(playlistId, video);
        added = true;
        syncRes = await trySyncAddVideo({ playlistId, video });
      }

      const fresh = await store.getState();
      await broadcastStateUpdate(fresh);
      return {
        ok: true,
        added,
        syncedToYouTube: syncRes.synced,
        syncWarning: syncRes.warning,
        state: sanitizeStateForClient(fresh)
      };
    }

    case MSG.QUICK_ADD_TO_CATEGORY: {
      const { categoryId, video } = payload;
      const before = await store.getState();
      const category = before.categories.find((c) => c.id === categoryId);
      if (!category) throw new Error("Category not found.");

      let targetPlaylist = before.playlists.find((p) => p.categoryId === categoryId);
      if (!targetPlaylist) {
        const created = await store.createPlaylist({
          categoryId,
          title: category.name,
          privacyStatus: before.settings.defaultPrivacy || "private"
        });
        targetPlaylist = created.result;
      }

      const alreadyIn = targetPlaylist.videoIds.includes(video.id);
      let syncRes = { synced: false, warning: null };
      if (!alreadyIn) {
        await store.addVideoToPlaylist(targetPlaylist.id, video);
        syncRes = await trySyncAddVideo({ playlistId: targetPlaylist.id, video });
      }

      const fresh = await store.getState();
      await broadcastStateUpdate(fresh);
      return {
        ok: true,
        playlistId: targetPlaylist.id,
        playlistTitle: targetPlaylist.title,
        alreadyIn,
        syncedToYouTube: syncRes.synced,
        syncWarning: syncRes.warning,
        state: sanitizeStateForClient(fresh)
      };
    }

    case MSG.REMOVE_VIDEO_PLAYLIST: {
      const { playlistId, videoId } = payload;
      const before = await store.getState();
      const pl = before.playlists.find((p) => p.id === playlistId);
      if (!pl) throw new Error("Playlist not found.");
      const ytId = pl.youtubePlaylistId;
      const { result: removed } = await store.removeVideoFromPlaylist(playlistId, videoId);
      const syncRes = await trySyncRemoveVideo({
        youtubePlaylistId: ytId,
        videoId,
        playlistItemId: removed.removedItemId
      });
      const fresh = await store.getState();
      await broadcastStateUpdate(fresh);
      return {
        ok: true,
        syncedToYouTube: syncRes.synced,
        syncWarning: syncRes.warning,
        state: sanitizeStateForClient(fresh)
      };
    }

    case MSG.PUSH_PLAYLIST_TO_YOUTUBE: {
      const res = await yt.pushLocalPlaylistToYouTube(payload.playlistId, { interactive: true });
      const fresh = await store.getState();
      await broadcastStateUpdate(fresh);
      return { ok: true, result: res, state: sanitizeStateForClient(fresh) };
    }

    case MSG.SYNC_YOUTUBE: {
      const res = await yt.syncLibraryFromYouTube({ interactive: payload.interactive ?? true });
      const fresh = await store.getState();
      await broadcastStateUpdate(fresh);
      return { ok: true, result: res, state: sanitizeStateForClient(fresh) };
    }

    case MSG.AUTH_SAVE_CONFIG: {
      const { state } = await store.updateAuth({
        clientId: (payload.clientId || "").trim(),
        clientSecret: (payload.clientSecret || "").trim()
      });
      await broadcastStateUpdate(state);
      return { ok: true, state: sanitizeStateForClient(state) };
    }

    case MSG.AUTH_CONNECT: {
      const res = await yt.connectAccount();
      let syncRes = null;
      if (payload.syncAfterConnect !== false) {
        try {
          syncRes = await yt.syncLibraryFromYouTube({ interactive: false });
        } catch {
          // Allow sign-in to succeed even if initial sync encounters an issue
        }
      }
      const fresh = await store.getState();
      await broadcastStateUpdate(fresh);
      return { ok: true, result: { ...res, syncRes }, state: sanitizeStateForClient(fresh) };
    }

    case MSG.AUTH_DISCONNECT: {
      await yt.disconnectAccount();
      const fresh = await store.getState();
      await broadcastStateUpdate(fresh);
      return { ok: true, state: sanitizeStateForClient(fresh) };
    }

    case MSG.UPDATE_SETTINGS: {
      const { state, result } = await store.updateSettings(payload);
      await broadcastStateUpdate(state);
      return { ok: true, result, state: sanitizeStateForClient(state) };
    }

    case MSG.EXPORT_LIBRARY: {
      const data = await store.exportLibrary();
      return { ok: true, data };
    }

    case MSG.IMPORT_LIBRARY: {
      const { state, result } = await store.importLibrary(payload.data, { merge: payload.merge ?? true });
      await broadcastStateUpdate(state);
      return { ok: true, result, state: sanitizeStateForClient(state) };
    }

    case MSG.OPEN_MANAGER: {
      await chrome.tabs.create({ url: chrome.runtime.getURL("src/manager/manager.html") });
      return { ok: true };
    }

    case MSG.OPEN_OPTIONS: {
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    }

    default:
      throw new Error(`Unknown message type: ${type}`);
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await store.getState();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((res) => sendResponse(res))
    .catch((err) => {
      sendResponse({
        ok: false,
        error: err?.message || "Unexpected extension error."
      });
    });
  return true;
});
