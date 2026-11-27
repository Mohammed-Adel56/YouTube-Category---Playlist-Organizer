import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildPlayUrl,
  extractVideoId,
  isValidVideoId,
  normalizeVideo
} from "../src/shared/constants.js";
import { createStore } from "../src/shared/storage.js";
import {
  buildGoogleAuthUrl,
  createPkcePair,
  createYouTubeService,
  hasValidManifestOAuth,
  parseOAuthRedirectUrl
} from "../src/shared/youtube-api.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function createMemoryAdapter() {
  const map = new Map();
  return {
    async get(key) {
      return map.has(key) ? structuredClone(map.get(key)) : null;
    },
    async set(key, value) {
      map.set(key, structuredClone(value));
    }
  };
}

test("manifest.json is valid MV3 and all referenced files exist", () => {
  const manifestPath = path.join(ROOT, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.permissions.includes("identity"));
  assert.equal(manifest.background.type, "module");

  const filesToCheck = [
    ...Object.values(manifest.icons),
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_ui.page,
    "src/manager/manager.html",
    "src/manager/manager.js",
    "src/manager/manager.css",
    ...manifest.content_scripts.flatMap((cs) => [...cs.js, ...cs.css])
  ];

  for (const rel of filesToCheck) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Expected file to exist: ${rel}`);
  }
});

test("extractVideoId and normalizeVideo handle YouTube URL formats", () => {
  assert.equal(extractVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(extractVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"), "dQw4w9WgXcQ");
  assert.equal(extractVideoId("https://youtu.be/dQw4w9WgXcQ?si=abc"), "dQw4w9WgXcQ");
  assert.equal(extractVideoId("https://www.youtube.com/shorts/AbCdEf12345"), "AbCdEf12345");
  assert.equal(extractVideoId("https://www.youtube.com/live/LiveId_1234"), "LiveId_1234");
  assert.equal(extractVideoId("https://www.youtube.com/playlist?list=PL123456"), null);
  assert.equal(extractVideoId("https://example.com/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(isValidVideoId("bad"), false);

  const normalized = normalizeVideo({ url: "https://youtu.be/dQw4w9WgXcQ", title: "  Song  " });
  assert.equal(normalized.id, "dQw4w9WgXcQ");
  assert.equal(normalized.title, "Song");
  assert.equal(normalized.thumbnailUrl, "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg");
});

test("buildPlayUrl handles synced YouTube playlists and local queues", () => {
  assert.equal(
    buildPlayUrl({ youtubePlaylistId: "PLabc123", videoIds: ["dQw4w9WgXcQ"] }),
    "https://www.youtube.com/playlist?list=PLabc123"
  );
  assert.equal(
    buildPlayUrl({ youtubePlaylistId: null, videoIds: ["dQw4w9WgXcQ"] }),
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  );
  assert.equal(
    buildPlayUrl({ youtubePlaylistId: null, videoIds: ["vid1111", "vid2222"] }),
    "https://www.youtube.com/watch_videos?video_ids=vid1111,vid2222"
  );
  assert.equal(buildPlayUrl({ youtubePlaylistId: null, videoIds: [] }), null);
});

test("storage CRUD manages categories, playlists, videos, concurrency, and backup safely", async () => {
  const store = createStore(createMemoryAdapter());
  const initial = await store.getState();
  assert.equal(initial.categories.length, 1);
  assert.equal(initial.playlists.length, 1);

  const { result: createdCat } = await store.createCategory({
    name: "Coding",
    color: "#3b82f6",
    icon: "💻",
    createDefaultPlaylist: true,
    defaultPlaylistTitle: "JS Tutorials"
  });
  assert.equal(createdCat.category.name, "Coding");
  assert.equal(createdCat.playlist.title, "JS Tutorials");

  await assert.rejects(
    () => store.createCategory({ name: "coding" }),
    /already exists/
  );

  // Concurrent video additions should not overwrite each other
  await Promise.all([
    store.addVideoToPlaylist(createdCat.playlist.id, { id: "vidAAAA1", title: "Video 1" }),
    store.addVideoToPlaylist(createdCat.playlist.id, { id: "vidBBBB2", title: "Video 2" }),
    store.addVideoToPlaylist(createdCat.playlist.id, { id: "vidCCCC3", title: "Video 3" })
  ]);

  let state = await store.getState();
  const pl = state.playlists.find((p) => p.id === createdCat.playlist.id);
  assert.deepEqual(pl.videoIds, ["vidAAAA1", "vidBBBB2", "vidCCCC3"]);

  // Reassign playlists when deleting category
  await store.deleteCategory(createdCat.category.id, { deletePlaylists: false });
  state = await store.getState();
  const reassignedPl = state.playlists.find((p) => p.id === createdCat.playlist.id);
  assert.equal(reassignedPl.categoryId, initial.categories[0].id);

  // Export strips auth tokens/secrets
  await store.updateAuth({ clientId: "secret-cid", accessToken: "top-secret-token" });
  const exported = await store.exportLibrary();
  assert.equal("auth" in exported, false);

  // Import into a clean store and verify invalid videos are ignored
  exported.videos["bad"] = { id: "bad", url: "javascript:alert(1)" };
  const store2 = createStore(createMemoryAdapter());
  await store2.importLibrary(exported, { merge: false });
  const importedState = await store2.getState();
  assert.equal(importedState.videos["bad"], undefined);
  assert.equal(importedState.videos["vidAAAA1"].title, "Video 1");
});

test("OAuth URL builder, PKCE generator, and redirect parser work properly", async () => {
  const pkce = await createPkcePair();
  assert.ok(pkce.verifier.length > 40);
  assert.ok(pkce.challenge.length > 40);
  assert.notEqual(pkce.verifier, pkce.challenge);

  const authUrl = buildGoogleAuthUrl({
    clientId: "123.apps.googleusercontent.com",
    redirectUri: "https://ext123.chromiumapp.org/",
    responseType: "code",
    codeChallenge: pkce.challenge
  });
  const parsed = new URL(authUrl);
  assert.equal(parsed.searchParams.get("response_type"), "code");
  assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
  assert.equal(parsed.searchParams.get("access_type"), "offline");

  const tokenRedirect = parseOAuthRedirectUrl(
    "https://ext123.chromiumapp.org/#access_token=tok_abc&expires_in=3600"
  );
  assert.equal(tokenRedirect.accessToken, "tok_abc");
  assert.equal(tokenRedirect.expiresIn, 3600);

  const codeRedirect = parseOAuthRedirectUrl(
    "https://ext123.chromiumapp.org/?code=code_xyz&state=s1"
  );
  assert.equal(codeRedirect.code, "code_xyz");

  assert.equal(hasValidManifestOAuth({}), false);
  assert.equal(hasValidManifestOAuth({ oauth2: { client_id: "YOUR_CLIENT_ID" } }), false);
  assert.equal(hasValidManifestOAuth({ oauth2: { client_id: "1234567890-abc.apps.googleusercontent.com" } }), true);
});

test("YouTube service connects via PKCE, syncs playlists, pushes local playlists, and refreshes 401", async () => {
  const store = createStore(createMemoryAdapter());
  await store.updateAuth({
    clientId: "client-id-123.apps.googleusercontent.com",
    clientSecret: "secret-456"
  });

  const apiCalls = [];
  let tokenVersion = 1;

  const mockFetch = async (url, options = {}) => {
    apiCalls.push({ url: String(url), method: options.method || "GET", headers: options.headers, body: options.body });

    if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
      const bodyStr = String(options.body || "");
      if (bodyStr.includes("grant_type=authorization_code")) {
        return new Response(
          JSON.stringify({ access_token: "token_v1", refresh_token: "ref_1", expires_in: 3600 }),
          { status: 200 }
        );
      }
      if (bodyStr.includes("grant_type=refresh_token")) {
        tokenVersion = 2;
        return new Response(
          JSON.stringify({ access_token: "token_v2", expires_in: 3600 }),
          { status: 200 }
        );
      }
    }

    if (String(url).includes("/channels?")) {
      return new Response(
        JSON.stringify({
          items: [{ id: "UC123", snippet: { title: "Mohamed Channel", thumbnails: { default: { url: "https://img/a.jpg" } } } }]
        }),
        { status: 200 }
      );
    }

    if (String(url).includes("/playlists?") && (options.method || "GET") === "GET") {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "PL_YT_1",
              snippet: { title: "Saved Coding", description: "Dev videos", thumbnails: { medium: { url: "https://img/p.jpg" } } },
              status: { privacyStatus: "private" }
            }
          ]
        }),
        { status: 200 }
      );
    }

    if (String(url).includes("/playlistItems?") && (options.method || "GET") === "GET") {
      // Simulate 401 once when using token_v1 during a subsequent push test if requested
      if (String(url).includes("playlistId=PL_NEW_1") && options.headers?.Authorization === "Bearer token_v1") {
        return new Response(JSON.stringify({ error: { message: "Expired" } }), { status: 401 });
      }
      if (String(url).includes("playlistId=PL_NEW_1")) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: "PLI_1",
              snippet: {
                title: "Learn Chrome MV3",
                videoOwnerChannelTitle: "Chrome Devs",
                resourceId: { videoId: "mv3vid123" },
                thumbnails: { medium: { url: "https://img/v1.jpg" } }
              }
            }
          ]
        }),
        { status: 200 }
      );
    }

    if (String(url).includes("/playlists?") && options.method === "POST") {
      return new Response(JSON.stringify({ id: "PL_NEW_1" }), { status: 200 });
    }

    if (String(url).includes("/playlistItems?") && options.method === "POST") {
      return new Response(JSON.stringify({ id: "PLI_NEW_99" }), { status: 200 });
    }

    if (String(url).includes("/playlistItems?") && options.method === "DELETE") {
      return new Response(null, { status: 204 });
    }

    return new Response(JSON.stringify({}), { status: 404 });
  };

  const mockIdentity = {
    getRedirectURL: () => "https://fakeext.chromiumapp.org/",
    launchWebAuthFlow: async () => "https://fakeext.chromiumapp.org/?code=auth_code_999"
  };

  const yt = createYouTubeService({
    store,
    fetchFn: mockFetch,
    identityApi: mockIdentity,
    manifestProvider: () => ({})
  });

  const conn = await yt.connectAccount();
  assert.equal(conn.channel.title, "Mohamed Channel");

  const syncRes = await yt.syncLibraryFromYouTube({ interactive: false });
  assert.equal(syncRes.importedCount, 1);

  let state = await store.getState();
  const ytPl = state.playlists.find((p) => p.youtubePlaylistId === "PL_YT_1");
  assert.ok(ytPl);
  assert.deepEqual(ytPl.videoIds, ["mv3vid123"]);
  assert.equal(ytPl.playlistItemMap["mv3vid123"], "PLI_1");

  // Create local playlist, add video, and push to YouTube (also exercises 401 refresh -> token_v2)
  const { result: localPl } = await store.createPlaylist({
    categoryId: state.categories[0].id,
    title: "My Local List"
  });
  await store.addVideoToPlaylist(localPl.id, { id: "vidLOCAL99", title: "Local Vid" });

  const pushRes = await yt.pushLocalPlaylistToYouTube(localPl.id, { interactive: false });
  assert.equal(pushRes.youtubePlaylistId, "PL_NEW_1");
  assert.equal(pushRes.pushedCount, 1);
  assert.equal(tokenVersion, 2);

  state = await store.getState();
  const updatedLocal = state.playlists.find((p) => p.id === localPl.id);
  assert.equal(updatedLocal.playlistItemMap["vidLOCAL99"], "PLI_NEW_99");

  // Remove item from YouTube
  const removed = await yt.removeVideoFromYouTubePlaylist({
    youtubePlaylistId: "PL_NEW_1",
    videoId: "vidLOCAL99",
    playlistItemId: "PLI_NEW_99"
  });
  assert.equal(removed, true);
});
