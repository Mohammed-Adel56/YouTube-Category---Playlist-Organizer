/**
 * YouTube Data API v3 client and dual-mode Google OAuth 2.0 manager.
 *
 * Supports:
 * 1. Native Chrome Extension OAuth (`chrome.identity.getAuthToken`) when `oauth2.client_id`
 *    is configured in manifest.json.
 * 2. Web Application OAuth (`chrome.identity.launchWebAuthFlow`) using a Client ID
 *    (with optional Client Secret for Authorization Code + PKCE refresh tokens)
 *    entered in the Extension Settings page without editing manifest.json.
 */

import {
  CATEGORY_COLORS,
  GOOGLE_AUTH_ENDPOINT,
  GOOGLE_TOKEN_ENDPOINT,
  YOUTUBE_API_BASE,
  YOUTUBE_SCOPE,
  generateId
} from "./constants.js";

function base64UrlEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Generates a PKCE code verifier and SHA-256 S256 challenge.
 * @returns {Promise<{ verifier: string, challenge: string }>}
 */
export async function createPkcePair() {
  const random = new Uint8Array(48);
  crypto.getRandomValues(random);
  const verifier = base64UrlEncode(random);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));
  return { verifier, challenge };
}

/**
 * Checks whether manifest.json has a non-placeholder oauth2 client_id.
 * @param {object} manifest
 * @returns {boolean}
 */
export function hasValidManifestOAuth(manifest) {
  const id = manifest?.oauth2?.client_id;
  return typeof id === "string" && id.trim().length > 10 && !id.includes("YOUR_");
}

/**
 * Builds the Google OAuth 2.0 authorization URL.
 * @param {object} opts
 * @returns {string}
 */
export function buildGoogleAuthUrl({
  clientId,
  redirectUri,
  scope = YOUTUBE_SCOPE,
  responseType = "token",
  codeChallenge = "",
  state = "",
  prompt = "consent"
}) {
  const params = new URLSearchParams({
    client_id: clientId.trim(),
    redirect_uri: redirectUri,
    response_type: responseType,
    scope,
    include_granted_scopes: "true"
  });

  if (responseType === "code") {
    params.set("access_type", "offline");
    params.set("prompt", prompt || "consent");
    if (codeChallenge) {
      params.set("code_challenge", codeChallenge);
      params.set("code_challenge_method", "S256");
    }
  } else if (prompt) {
    params.set("prompt", prompt);
  }

  if (state) {
    params.set("state", state);
  }

  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

/**
 * Parses either `#access_token=...` or `?code=...` from a ChromiumApp redirect URL.
 * @param {string} redirectUrl
 * @returns {{ accessToken?: string, expiresIn?: number, code?: string, error?: string }}
 */
export function parseOAuthRedirectUrl(redirectUrl) {
  const parsed = new URL(redirectUrl);
  const hashRaw = parsed.hash ? parsed.hash.replace(/^#/, "") : "";
  const hashParams = new URLSearchParams(hashRaw);
  const queryParams = parsed.searchParams;

  const error = hashParams.get("error") || queryParams.get("error");
  if (error) {
    return { error: hashParams.get("error_description") || queryParams.get("error_description") || error };
  }

  const code = queryParams.get("code");
  if (code) {
    return { code, state: queryParams.get("state") || "" };
  }

  const accessToken = hashParams.get("access_token");
  if (accessToken) {
    const expiresIn = Number(hashParams.get("expires_in") || 3600);
    return { accessToken, expiresIn: Number.isFinite(expiresIn) ? expiresIn : 3600 };
  }

  return { error: "No authorization code or access token found in redirect URL." };
}

/**
 * Formats YouTube API errors cleanly for user feedback.
 * @param {number} status
 * @param {any} body
 * @returns {Error & { status?: number, code?: string }}
 */
export function makeApiError(status, body) {
  const apiMessage = body?.error?.message || body?.error_description || `YouTube API error (${status})`;
  const reason =
    body?.error?.errors?.[0]?.reason ||
    (typeof body?.error === "string" ? body.error : "");
  const err = new Error(reason ? `${apiMessage} [${reason}]` : apiMessage);
  err.status = status;
  err.reason = reason;
  return err;
}

/**
 * Creates the YouTube Data API v3 + OAuth service.
 * @param {object} deps
 */
export function createYouTubeService({
  store,
  fetchFn = globalThis.fetch.bind(globalThis),
  identityApi = globalThis.chrome?.identity,
  manifestProvider = () => globalThis.chrome?.runtime?.getManifest?.() || {}
}) {
  function getRedirectUri() {
    if (!identityApi?.getRedirectURL) return "";
    return identityApi.getRedirectURL();
  }

  async function exchangeCodeForTokens({ clientId, clientSecret, code, codeVerifier, redirectUri }) {
    const body = new URLSearchParams({
      client_id: clientId.trim(),
      client_secret: clientSecret.trim(),
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
      grant_type: "authorization_code"
    });
    const res = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw makeApiError(res.status, data);
    }
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || "",
      expiresIn: Number(data.expires_in || 3600)
    };
  }

  async function refreshAccessToken({ clientId, clientSecret, refreshToken }) {
    const body = new URLSearchParams({
      client_id: clientId.trim(),
      client_secret: clientSecret.trim(),
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    });
    const res = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw makeApiError(res.status, data);
    }
    return {
      accessToken: data.access_token,
      expiresIn: Number(data.expires_in || 3600)
    };
  }

  async function getChromeNativeToken(interactive) {
    if (!identityApi?.getAuthToken) {
      throw new Error("Chrome identity.getAuthToken is unavailable.");
    }
    const result = await identityApi.getAuthToken({ interactive });
    const token = typeof result === "string" ? result : result?.token;
    if (!token) {
      throw new Error("Failed to acquire Chrome OAuth token.");
    }
    return token;
  }

  async function runWebAuthFlow({ clientId, clientSecret, interactive }) {
    if (!identityApi?.launchWebAuthFlow) {
      throw new Error("Chrome identity.launchWebAuthFlow is unavailable.");
    }
    if (!clientId || !clientId.trim()) {
      throw new Error("Google OAuth Client ID is not configured. Open Settings to add it.");
    }

    const redirectUri = getRedirectUri();
    const useCodeFlow = Boolean(clientSecret && clientSecret.trim());
    let pkce = null;
    if (useCodeFlow) {
      pkce = await createPkcePair();
    }

    const authUrl = buildGoogleAuthUrl({
      clientId,
      redirectUri,
      responseType: useCodeFlow ? "code" : "token",
      codeChallenge: pkce?.challenge || "",
      prompt: interactive ? "consent" : "none"
    });

    const responseUrl = await identityApi.launchWebAuthFlow({
      url: authUrl,
      interactive
    });
    if (!responseUrl) {
      throw new Error("Sign-in window was closed before completing authorization.");
    }

    const parsed = parseOAuthRedirectUrl(responseUrl);
    if (parsed.error) {
      throw new Error(`Google OAuth error: ${parsed.error}`);
    }

    if (useCodeFlow && parsed.code) {
      return exchangeCodeForTokens({
        clientId,
        clientSecret,
        code: parsed.code,
        codeVerifier: pkce.verifier,
        redirectUri
      });
    }

    return {
      accessToken: parsed.accessToken,
      refreshToken: "",
      expiresIn: parsed.expiresIn || 3600
    };
  }

  async function getValidAccessToken({ interactive = false, forceRefresh = false } = {}) {
    const manifest = manifestProvider();
    if (hasValidManifestOAuth(manifest)) {
      try {
        const token = await getChromeNativeToken(interactive);
        return { token, mode: "chrome_oauth" };
      } catch (err) {
        if (!interactive) return { token: null, mode: "chrome_oauth" };
        throw err;
      }
    }

    const state = await store.getState();
    const auth = state.auth || {};

    if (!forceRefresh && auth.accessToken && auth.expiresAt && Date.now() < auth.expiresAt - 60_000) {
      return { token: auth.accessToken, mode: "web_oauth" };
    }

    if (auth.refreshToken && auth.clientId && auth.clientSecret) {
      try {
        const refreshed = await refreshAccessToken({
          clientId: auth.clientId,
          clientSecret: auth.clientSecret,
          refreshToken: auth.refreshToken
        });
        await store.updateAuth({
          accessToken: refreshed.accessToken,
          expiresAt: Date.now() + refreshed.expiresIn * 1000,
          authMode: "web_oauth"
        });
        return { token: refreshed.accessToken, mode: "web_oauth" };
      } catch {
        // Fall through to interactive or silent web flow if refresh fails
      }
    }

    if (!auth.clientId) {
      if (!interactive) return { token: null, mode: "none" };
      throw new Error("Google OAuth Client ID is not configured. Open Settings to set it up.");
    }

    if (!interactive) {
      // Only try silent re-auth if user previously connected
      if (!auth.channel && !auth.accessToken) {
        return { token: null, mode: "web_oauth" };
      }
      try {
        const silent = await runWebAuthFlow({
          clientId: auth.clientId,
          clientSecret: auth.clientSecret,
          interactive: false
        });
        await store.updateAuth({
          accessToken: silent.accessToken,
          refreshToken: silent.refreshToken || auth.refreshToken || "",
          expiresAt: Date.now() + silent.expiresIn * 1000,
          authMode: "web_oauth"
        });
        return { token: silent.accessToken, mode: "web_oauth" };
      } catch {
        return { token: null, mode: "web_oauth" };
      }
    }

    const tokens = await runWebAuthFlow({
      clientId: auth.clientId,
      clientSecret: auth.clientSecret,
      interactive: true
    });
    await store.updateAuth({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken || auth.refreshToken || "",
      expiresAt: Date.now() + tokens.expiresIn * 1000,
      authMode: "web_oauth"
    });
    return { token: tokens.accessToken, mode: "web_oauth" };
  }

  async function apiRequest(path, { method = "GET", query = {}, body = null, token, interactive = false } = {}) {
    let activeToken = token;
    let mode = "web_oauth";
    if (!activeToken) {
      const authRes = await getValidAccessToken({ interactive });
      activeToken = authRes.token;
      mode = authRes.mode;
      if (!activeToken) {
        throw new Error("Not signed in to YouTube.");
      }
    }

    const execute = async (bearer) => {
      const url = new URL(`${YOUTUBE_API_BASE}/${path.replace(/^\//, "")}`);
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== "") {
          url.searchParams.set(k, String(v));
        }
      }
      const headers = {
        Authorization: `Bearer ${bearer}`
      };
      const options = { method, headers };
      if (body !== null && body !== undefined) {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
      }
      const res = await fetchFn(url.toString(), options);
      if (res.status === 204) {
        return { ok: true, status: 204, data: null };
      }
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, data };
    };

    let response = await execute(activeToken);
    if (response.status === 401 && !token) {
      if (mode === "chrome_oauth" && identityApi?.removeCachedAuthToken) {
        await identityApi.removeCachedAuthToken({ token: activeToken }).catch(() => {});
      }
      const refreshed = await getValidAccessToken({ interactive, forceRefresh: true });
      if (refreshed.token) {
        response = await execute(refreshed.token);
      }
    }

    if (!response.ok) {
      throw makeApiError(response.status, response.data);
    }
    return response.data;
  }

  async function getMyChannel(token) {
    const data = await apiRequest("channels", {
      query: { part: "snippet", mine: "true" },
      token
    });
    const ch = data?.items?.[0];
    if (!ch) return null;
    return {
      id: ch.id,
      title: ch.snippet?.title || "YouTube Channel",
      avatarUrl: ch.snippet?.thumbnails?.default?.url || ""
    };
  }

  async function connectAccount() {
    const manifest = manifestProvider();
    let token;
    let mode;

    if (hasValidManifestOAuth(manifest)) {
      token = await getChromeNativeToken(true);
      mode = "chrome_oauth";
      await store.updateAuth({ authMode: mode, accessToken: token, expiresAt: Date.now() + 3500_000 });
    } else {
      const state = await store.getState();
      const tokens = await runWebAuthFlow({
        clientId: state.auth.clientId,
        clientSecret: state.auth.clientSecret,
        interactive: true
      });
      token = tokens.accessToken;
      mode = "web_oauth";
      await store.updateAuth({
        authMode: mode,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken || state.auth.refreshToken || "",
        expiresAt: Date.now() + tokens.expiresIn * 1000
      });
    }

    const channel = await getMyChannel(token);
    await store.updateAuth({ channel });
    return { channel, mode };
  }

  async function disconnectAccount() {
    const state = await store.getState();
    const token = state.auth?.accessToken;
    const manifest = manifestProvider();
    if (token && hasValidManifestOAuth(manifest) && identityApi?.removeCachedAuthToken) {
      await identityApi.removeCachedAuthToken({ token }).catch(() => {});
    }
    if (token) {
      await fetchFn(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: "POST"
      }).catch(() => {});
    }
    await store.clearAuth({ keepClientConfig: true });
    return true;
  }

  async function listAllMyPlaylists(token) {
    const items = [];
    let pageToken = "";
    for (let page = 0; page < 20; page++) {
      const data = await apiRequest("playlists", {
        query: {
          part: "snippet,contentDetails,status",
          mine: "true",
          maxResults: 50,
          pageToken
        },
        token
      });
      if (Array.isArray(data?.items)) {
        items.push(...data.items);
      }
      if (!data?.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return items;
  }

  async function listAllPlaylistItems(youtubePlaylistId, token) {
    const items = [];
    let pageToken = "";
    for (let page = 0; page < 20; page++) {
      const data = await apiRequest("playlistItems", {
        query: {
          part: "snippet,contentDetails",
          playlistId: youtubePlaylistId,
          maxResults: 50,
          pageToken
        },
        token
      });
      if (Array.isArray(data?.items)) {
        items.push(...data.items);
      }
      if (!data?.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return items;
  }

  async function createYouTubePlaylist({ title, description = "", privacyStatus = "private" }, token) {
    const data = await apiRequest("playlists", {
      method: "POST",
      query: { part: "snippet,status" },
      body: {
        snippet: {
          title,
          description
        },
        status: {
          privacyStatus
        }
      },
      token
    });
    return data;
  }

  async function updateYouTubePlaylist(youtubePlaylistId, { title, description = "", privacyStatus = "private" }, token) {
    const data = await apiRequest("playlists", {
      method: "PUT",
      query: { part: "snippet,status" },
      body: {
        id: youtubePlaylistId,
        snippet: {
          title,
          description
        },
        status: {
          privacyStatus
        }
      },
      token
    });
    return data;
  }

  async function deleteYouTubePlaylist(youtubePlaylistId, token) {
    await apiRequest("playlists", {
      method: "DELETE",
      query: { id: youtubePlaylistId },
      token
    });
    return true;
  }

  async function addVideoToYouTubePlaylist(youtubePlaylistId, videoId, token) {
    const data = await apiRequest("playlistItems", {
      method: "POST",
      query: { part: "snippet" },
      body: {
        snippet: {
          playlistId: youtubePlaylistId,
          resourceId: {
            kind: "youtube#video",
            videoId
          }
        }
      },
      token
    });
    return data;
  }

  async function findPlaylistItemId(youtubePlaylistId, videoId, token) {
    const data = await apiRequest("playlistItems", {
      query: {
        part: "id",
        playlistId: youtubePlaylistId,
        videoId,
        maxResults: 5
      },
      token
    });
    return data?.items?.[0]?.id || null;
  }

  async function removeVideoFromYouTubePlaylist({ youtubePlaylistId, videoId, playlistItemId }, token) {
    let targetItemId = playlistItemId;
    if (!targetItemId && youtubePlaylistId && videoId) {
      targetItemId = await findPlaylistItemId(youtubePlaylistId, videoId, token);
    }
    if (!targetItemId) {
      return false;
    }
    await apiRequest("playlistItems", {
      method: "DELETE",
      query: { id: targetItemId },
      token
    });
    return true;
  }

  async function pushLocalPlaylistToYouTube(playlistId, { interactive = true } = {}) {
    const { token } = await getValidAccessToken({ interactive });
    if (!token) {
      throw new Error("Connect your YouTube account in Settings first.");
    }
    const state = await store.getState();
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) throw new Error("Playlist not found.");

    let ytId = pl.youtubePlaylistId;
    if (!ytId) {
      const created = await createYouTubePlaylist({
        title: pl.title,
        description: pl.description || "",
        privacyStatus: pl.privacyStatus || "private"
      });
      ytId = created.id;
      await store.updatePlaylist(pl.id, { youtubePlaylistId: ytId });
    }

    const existingItems = await listAllPlaylistItems(ytId);
    const existingVideoMap = {};
    for (const item of existingItems) {
      const vid = item?.snippet?.resourceId?.videoId || item?.contentDetails?.videoId;
      if (vid) existingVideoMap[vid] = item.id;
    }

    let pushedCount = 0;
    for (const vid of pl.videoIds) {
      if (existingVideoMap[vid]) {
        await store.setVideoPlaylistItemId(pl.id, vid, existingVideoMap[vid]);
        continue;
      }
      const inserted = await addVideoToYouTubePlaylist(ytId, vid);
      if (inserted?.id) {
        await store.setVideoPlaylistItemId(pl.id, vid, inserted.id);
        pushedCount++;
      }
    }

    return { youtubePlaylistId: ytId, pushedCount };
  }

  async function syncLibraryFromYouTube({ interactive = true } = {}) {
    const { token } = await getValidAccessToken({ interactive });
    if (!token) {
      throw new Error("Not signed in to YouTube.");
    }

    const channel = await getMyChannel();
    if (channel) {
      await store.updateAuth({ channel });
    }

    const ytPlaylists = await listAllMyPlaylists();

    // Fetch items for each YouTube playlist before entering state mutation
    const hydratedPlaylists = [];
    for (const ytp of ytPlaylists) {
      let items = [];
      try {
        items = await listAllPlaylistItems(ytp.id);
      } catch {
        items = [];
      }
      hydratedPlaylists.push({ ytp, items });
    }

    const { result } = await store.updateState((state) => {
      let importedCategory = state.categories.find((c) => c.id === "cat_youtube_imported");
      let importedCount = 0;
      let updatedCount = 0;

      const ensureImportedCategory = () => {
        if (importedCategory) return importedCategory.id;
        if (state.categories.length > 0 && state.categories.some((c) => c.name === "YouTube Playlists")) {
          importedCategory = state.categories.find((c) => c.name === "YouTube Playlists");
          return importedCategory.id;
        }
        importedCategory = {
          id: "cat_youtube_imported",
          name: "YouTube Playlists",
          color: CATEGORY_COLORS[5],
          icon: "🎬",
          createdAt: Date.now(),
          order: state.categories.length
        };
        state.categories.push(importedCategory);
        return importedCategory.id;
      };

      for (const { ytp, items } of hydratedPlaylists) {
        let localPl = state.playlists.find((p) => p.youtubePlaylistId === ytp.id);
        const now = Date.now();
        if (!localPl) {
          localPl = {
            id: generateId("pl"),
            categoryId: ensureImportedCategory(),
            title: ytp.snippet?.title || "Untitled YouTube Playlist",
            description: ytp.snippet?.description || "",
            privacyStatus: ytp.status?.privacyStatus || "private",
            youtubePlaylistId: ytp.id,
            thumbnailUrl: ytp.snippet?.thumbnails?.medium?.url || ytp.snippet?.thumbnails?.default?.url || "",
            videoIds: [],
            playlistItemMap: {},
            createdAt: now,
            updatedAt: now
          };
          state.playlists.push(localPl);
          importedCount++;
        } else {
          localPl.title = ytp.snippet?.title || localPl.title;
          localPl.description = ytp.snippet?.description ?? localPl.description;
          localPl.privacyStatus = ytp.status?.privacyStatus || localPl.privacyStatus;
          localPl.updatedAt = now;
          updatedCount++;
        }

        const nextVideoIds = [];
        const nextItemMap = {};
        for (const item of items) {
          const vid = item?.snippet?.resourceId?.videoId || item?.contentDetails?.videoId;
          if (!vid) continue;
          // Skip deleted/private placeholders if title says Deleted video and no thumbnails, or keep cleanly
          const title = item.snippet?.title || `YouTube Video (${vid})`;
          const thumb =
            item.snippet?.thumbnails?.medium?.url ||
            item.snippet?.thumbnails?.default?.url ||
            `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`;
          const channelTitle = item.snippet?.videoOwnerChannelTitle || "";

          state.videos[vid] = {
            id: vid,
            title,
            channelTitle: channelTitle || state.videos[vid]?.channelTitle || "",
            thumbnailUrl: thumb,
            url: `https://www.youtube.com/watch?v=${vid}`,
            addedAt: state.videos[vid]?.addedAt || Date.parse(item.snippet?.publishedAt || "") || now
          };
          if (!nextVideoIds.includes(vid)) {
            nextVideoIds.push(vid);
          }
          if (item.id) {
            nextItemMap[vid] = item.id;
          }
        }

        localPl.videoIds = nextVideoIds;
        localPl.playlistItemMap = nextItemMap;
        if (!localPl.thumbnailUrl && nextVideoIds.length > 0 && state.videos[nextVideoIds[0]]) {
          localPl.thumbnailUrl = state.videos[nextVideoIds[0]].thumbnailUrl;
        }
      }

      state.settings.lastSyncAt = Date.now();
      return {
        totalYouTubePlaylists: ytPlaylists.length,
        importedCount,
        updatedCount
      };
    });

    return result;
  }

  return {
    getRedirectUri,
    getValidAccessToken,
    getMyChannel,
    connectAccount,
    disconnectAccount,
    listAllMyPlaylists,
    listAllPlaylistItems,
    createYouTubePlaylist,
    updateYouTubePlaylist,
    deleteYouTubePlaylist,
    addVideoToYouTubePlaylist,
    removeVideoFromYouTubePlaylist,
    pushLocalPlaylistToYouTube,
    syncLibraryFromYouTube
  };
}
