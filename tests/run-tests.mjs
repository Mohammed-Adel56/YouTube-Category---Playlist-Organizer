import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import {
  CATEGORY_COLORS,
  MSG,
  THEME_COLORS,
  buildPlayUrl,
  extractVideoId,
  isValidVideoId,
  normalizeVideo
} from "../src/shared/constants.js";
import {
  openOptionsSafe,
  registerRuntimeMessageListener,
  sendRuntimeMessage
} from "../src/shared/browser-api.js";
import { createStore } from "../src/shared/storage.js";
import { createMessageRouter } from "../src/background/handlers.js";
import { sanitizeStateForClient } from "../src/background/state-presenter.js";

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

test("manifest.json is valid MV3 without OAuth permissions and all referenced files exist", () => {
  const manifestPath = path.join(ROOT, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.permissions.includes("activeTab"));
  assert.equal(manifest.permissions.includes("identity"), false);
  assert.equal("oauth2" in manifest, false);
  assert.deepEqual(manifest.host_permissions, [
    "https://www.youtube.com/*",
    "https://m.youtube.com/*"
  ]);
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

test("palette constants include the requested light and dark hex colors", () => {
  assert.equal(THEME_COLORS.cream, "#FFEFC4");
  assert.equal(THEME_COLORS.sky, "#97D7FF");
  assert.equal(THEME_COLORS.cerulean, "#4D8DBA");
  assert.equal(THEME_COLORS.ocean, "#086288");
  assert.equal(THEME_COLORS.darkCyan, "#60C1E5");
  assert.equal(THEME_COLORS.darkAqua, "#A0E0EF");
  assert.equal(THEME_COLORS.darkCobalt, "#005A9C");
  assert.equal(THEME_COLORS.darkNavy, "#1B365D");
  assert.deepEqual(CATEGORY_COLORS, [
    "#60C1E5",
    "#A0E0EF",
    "#005A9C",
    "#1B365D",
    "#086288",
    "#4D8DBA",
    "#97D7FF",
    "#FFEFC4"
  ]);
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

test("buildPlayUrl builds YouTube watch and queue URLs from local playlists", () => {
  assert.equal(
    buildPlayUrl({ videoIds: ["dQw4w9WgXcQ"] }),
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  );
  assert.equal(
    buildPlayUrl({ videoIds: ["vid1111", "vid2222"] }),
    "https://www.youtube.com/watch_videos?video_ids=vid1111,vid2222"
  );
  assert.equal(buildPlayUrl({ videoIds: [] }), null);
});

test("storage CRUD manages categories, playlists, videos, concurrency, and backup safely", async () => {
  const store = createStore(createMemoryAdapter());
  const initial = await store.getState();
  assert.equal(initial.categories.length, 1);
  assert.equal(initial.playlists.length, 1);
  assert.equal("auth" in initial, false);

  const { result: createdCat } = await store.createCategory({
    name: "Coding",
    color: "#086288",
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

  await Promise.all([
    store.addVideoToPlaylist(createdCat.playlist.id, { id: "vidAAAA1", title: "Video 1" }),
    store.addVideoToPlaylist(createdCat.playlist.id, { id: "vidBBBB2", title: "Video 2" }),
    store.addVideoToPlaylist(createdCat.playlist.id, { id: "vidCCCC3", title: "Video 3" })
  ]);

  let state = await store.getState();
  const pl = state.playlists.find((p) => p.id === createdCat.playlist.id);
  assert.deepEqual(pl.videoIds, ["vidAAAA1", "vidBBBB2", "vidCCCC3"]);

  await store.deleteCategory(createdCat.category.id, { deletePlaylists: false });
  state = await store.getState();
  const reassignedPl = state.playlists.find((p) => p.id === createdCat.playlist.id);
  assert.equal(reassignedPl.categoryId, initial.categories[0].id);

  const exported = await store.exportLibrary();
  exported.videos["bad"] = { id: "bad", url: "javascript:alert(1)" };
  const store2 = createStore(createMemoryAdapter());
  await store2.importLibrary(exported, { merge: false });
  const importedState = await store2.getState();
  assert.equal(importedState.videos["bad"], undefined);
  assert.equal(importedState.videos["vidAAAA1"].title, "Video 1");
});

test("background message router handles CRUD, toggle, quick-add, and settings cleanly", async () => {
  const store = createStore(createMemoryAdapter());
  const broadcasts = [];

  const handleMessage = createMessageRouter({
    store,
    presentState: sanitizeStateForClient,
    notifyAll: async (s) => {
      broadcasts.push(s);
    }
  });

  const initialRes = await handleMessage({ type: MSG.GET_STATE });
  assert.equal(initialRes.ok, true);
  assert.equal("authSummary" in initialRes.state, false);

  const catRes = await handleMessage({
    type: MSG.CREATE_CATEGORY,
    payload: { name: "Music", icon: "🎵", color: "#4D8DBA" }
  });
  assert.equal(catRes.ok, true);
  assert.equal(broadcasts.length, 1);

  const quickRes = await handleMessage({
    type: MSG.QUICK_ADD_TO_CATEGORY,
    payload: {
      categoryId: catRes.result.category.id,
      video: { id: "musicVid99", title: "Chill Beats" }
    }
  });
  assert.equal(quickRes.ok, true);
  assert.equal(quickRes.playlistTitle, "Music");
  assert.equal(quickRes.state.videos["musicVid99"].title, "Chill Beats");

  const toggleOff = await handleMessage({
    type: MSG.TOGGLE_VIDEO_PLAYLIST,
    payload: {
      playlistId: quickRes.playlistId,
      video: { id: "musicVid99", title: "Chill Beats" }
    }
  });
  assert.equal(toggleOff.added, false);

  await assert.rejects(
    () => handleMessage({ type: "UNKNOWN_ACTION" }),
    /Unknown message type/
  );
});

test("cross-browser Safari (browser.*) and Chrome (chrome.*) runtime messaging & options fallback work", async () => {
  const prevBrowser = globalThis.browser;
  const prevChrome = globalThis.chrome;

  try {
    // 1. Simulate Safari's Promise-based globalThis.browser
    let registeredSafariListener = null;
    const safariTabsCreated = [];
    globalThis.browser = {
      runtime: {
        getURL: (p) => `safari-web-extension://ext-id/${p}`,
        sendMessage: async (msg) => registeredSafariListener(msg, {}),
        onMessage: {
          addListener: (fn) => {
            registeredSafariListener = fn;
          }
        },
        openOptionsPage: async () => {
          throw new Error("Unsupported on iOS Safari");
        }
      },
      tabs: {
        create: async (opts) => {
          safariTabsCreated.push(opts);
        }
      }
    };

    registerRuntimeMessageListener(async (msg) => ({ ok: true, echo: msg.type }), globalThis.browser);
    const safariRes = await sendRuntimeMessage({ type: MSG.GET_STATE }, globalThis.browser);
    assert.deepEqual(safariRes, { ok: true, echo: MSG.GET_STATE });

    await openOptionsSafe("src/options/options.html", globalThis.browser);
    assert.equal(safariTabsCreated.length, 1);
    assert.equal(safariTabsCreated[0].url, "safari-web-extension://ext-id/src/options/options.html");

    // 2. Simulate Chrome's callback-based chrome.runtime (no globalThis.browser)
    delete globalThis.browser;
    let registeredChromeListener = null;
    const mockChrome = {
      runtime: {
        lastError: null,
        sendMessage: (msg, cb) => {
          const keepOpen = registeredChromeListener(msg, {}, cb);
          assert.equal(keepOpen, true);
        },
        onMessage: {
          addListener: (fn) => {
            registeredChromeListener = fn;
          }
        }
      }
    };

    registerRuntimeMessageListener(async (msg) => ({ ok: true, mode: "chrome", type: msg.type }), mockChrome);
    const chromeRes = await sendRuntimeMessage({ type: MSG.CREATE_CATEGORY }, mockChrome);
    assert.deepEqual(chromeRes, { ok: true, mode: "chrome", type: MSG.CREATE_CATEGORY });
  } finally {
    if (prevBrowser === undefined) delete globalThis.browser;
    else globalThis.browser = prevBrowser;
    if (prevChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = prevChrome;
  }
});

test("Safari service-worker bundle executes cleanly under browser.* runtime", async () => {
  const safariManifestPath = path.join(
    ROOT,
    "safari/YT Categories/Shared (Extension)/Resources/manifest.json"
  );
  const safariSwPath = path.join(
    ROOT,
    "safari/YT Categories/Shared (Extension)/Resources/src/background/service-worker.js"
  );

  assert.ok(fs.existsSync(safariManifestPath), "Safari manifest.json must exist");
  assert.ok(fs.existsSync(safariSwPath), "Safari bundled service-worker.js must exist");

  const safariManifest = JSON.parse(fs.readFileSync(safariManifestPath, "utf8"));
  assert.equal("type" in safariManifest.background, false);
  assert.equal("open_in_tab" in safariManifest.options_ui, false);

  const swCode = fs.readFileSync(safariSwPath, "utf8");
  assert.equal(/^\s*(import|export)\s/m.test(swCode), false);

  const mem = new Map();
  let onMessageListener = null;
  const mockBrowser = {
    storage: {
      local: {
        get: async (k) => (mem.has(k) ? { [k]: structuredClone(mem.get(k)) } : {}),
        set: async (obj) => {
          for (const [k, v] of Object.entries(obj)) mem.set(k, structuredClone(v));
        }
      }
    },
    runtime: {
      onInstalled: { addListener: () => {} },
      onMessage: {
        addListener: (fn) => {
          onMessageListener = fn;
        }
      },
      sendMessage: async () => {}
    },
    tabs: {
      query: async () => []
    }
  };

  const sandbox = {
    browser: mockBrowser,
    structuredClone,
    URL,
    Date,
    Math,
    Promise,
    Set,
    Map,
    Object,
    Array,
    Error,
    Number,
    String,
    Boolean,
    console
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(swCode, sandbox);

  assert.equal(typeof onMessageListener, "function");
  const stateRes = await onMessageListener({ type: MSG.GET_STATE }, {});
  assert.equal(stateRes.ok, true);
  assert.equal(stateRes.state.categories.length, 1);

  const catRes = await onMessageListener(
    { type: MSG.CREATE_CATEGORY, payload: { name: "Safari Picks" } },
    {}
  );
  assert.equal(catRes.ok, true);
  assert.equal(catRes.state.categories.some((c) => c.name === "Safari Picks"), true);
});
