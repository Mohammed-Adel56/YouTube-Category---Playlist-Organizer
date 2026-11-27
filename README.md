# YouTube Category & Playlist Organizer (Chrome Extension — Manifest V3)

Organize your YouTube videos into **Categories → Playlists → Videos**, save videos right from YouTube with injected **"Add to Category"** icons, and play saved queues anytime — stored locally in Chrome with zero OAuth or account setup required.

## Features

- **In-Page YouTube Icons & Buttons**:
  - **Video Card Icon**: Always-visible icon badge on video thumbnails across Home, Search, Subscriptions, Channel pages, Shorts cards, and Watch Sidebar.
  - **Watch Page & Shorts Button**: Adds an `Add to Category` / `Saved (N)` button below the player next to Like/Share/Save (with a floating fallback pill if hidden).
  - **Quick-Picker Popover**: Isolated Shadow DOM popover styled in `#086288`, `#4D8DBA`, `#97D7FF`, and `#FFEFC4` to check playlists, 1-click `+ Add here` into a category, or create new Categories and Playlists inline.
- **Extension Popup (`src/popup/popup.html`)**:
  - Quick-save the active YouTube tab's video, filter by Category, search playlists/videos, create Categories/Playlists, and launch playlists on YouTube (`▶`).
- **Full Library Manager (`src/manager/manager.html`)**:
  - Manage categories (colors, icons, rename, delete with safe playlist reassignment), move playlists between categories, add videos by URL, and Export/Import JSON backups.
- **Settings & Backup (`src/options/options.html`)**:
  - Toggle watch/card buttons and export or import your local library as JSON.

---

## Architecture

```
src/
├── shared/               # Pure domain logic, storage, and shared UI utilities
│   ├── constants.js      # Message names, storage key, and helper re-exports
│   ├── video-utils.js    # YouTube URL parsing, video normalization, play URLs, palette & defaults
│   ├── storage.js        # Serialized chrome.storage.local repository & backup import/export
│   └── ui-helpers.js     # Shared sendMsg, HTML escaping, and JSON file helpers
├── background/           # Manifest V3 Service Worker layer
│   ├── state-presenter.js# Formats state snapshots & broadcasts live updates across tabs
│   ├── handlers.js       # Declarative action router for all MSG.* operations
│   └── service-worker.js # Thin MV3 lifecycle & message entry point
├── content/              # YouTube page injection layer (ordered in manifest.json)
│   ├── content.css       # Scoped styles for watch bar, thumbnail card icon, and fallback pill
│   ├── bridge.js         # Content namespace, state holder, and background messaging
│   ├── youtube-dom.js    # Watch/Shorts/Card metadata extractors & DOM host selectors
│   ├── picker-ui.js      # Shadow DOM quick-picker popover, inline creators & toasts
│   ├── button-injector.js# Watch, Shorts, and card icon injection & SPA badge updates
│   └── main.js           # Entry point observing YouTube SPA navigation & DOM changes
├── popup/                # Toolbar extension popup (popup.html / popup.css / popup.js)
├── manager/              # Full-tab library manager (manager.html / manager.css / manager.js)
└── options/              # Settings & JSON backup page (options.html / options.css / options.js)
```

---

## Install in Chrome (Load Unpacked)

1. Open Chrome and navigate to `chrome://extensions`.
2. Toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select `/Users/mohamedadel/Projects/exension`.
4. Pin **YT Categories** to your Chrome toolbar and visit `https://www.youtube.com`.

---

## Install in Safari (macOS & iOS via Xcode)

This repository includes cross-browser `browser.*` / `chrome.*` support (`src/shared/browser-api.js`) and a pre-generated Xcode Safari Web Extension project under `safari/YT Categories/`.

1. Open `/Users/mohamedadel/Projects/exension/safari/YT Categories/YT Categories.xcodeproj` in **Xcode**.
2. Select the **YT Categories (macOS)** (or **iOS**) scheme and click **Run (⌘R)**.
3. In Safari → **Settings → Extensions**, enable **YT Categories**, and grant access to `youtube.com`.
4. Whenever you edit files in `src/` or `icons/`, re-sync the Safari Xcode resources with:

```bash
./scripts/build-safari.sh
```

---

## Run Tests

```bash
node --test tests/run-tests.mjs
```
