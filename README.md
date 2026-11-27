# YouTube Category & Playlist Organizer (Chrome Extension — Manifest V3)

Organize your YouTube videos into **Categories → Playlists → Videos**, save videos right from YouTube with injected **"+ Category"** buttons, and sync your playlists with your YouTube account via **YouTube Data API v3**.

## Features

- **In-Page YouTube Buttons**:
  - **Watch Page Button**: Adds a `+ Category` / `Saved (N)` pill button right next to Like/Share/Save below YouTube videos (and on YouTube Shorts).
  - **Video Card Hover Button**: Hover over any video thumbnail on Home, Search, Subscriptions, Channel pages, or the Watch Sidebar to save videos without opening them.
  - **Quick-Picker Popover**: Isolated Shadow DOM menu (matches YouTube Light & Dark themes) to toggle playlists, 1-click `+ Add here` on a category, or create new Categories and Playlists inline.
- **Extension Popup (`src/popup/popup.html`)**:
  - Quick-save the currently open YouTube tab's video, filter by Category, search playlists/videos, expand playlists, or hit **▶ Play** to launch a playlist directly on YouTube.
- **Full Library Manager (`src/manager/manager.html`)**:
  - Manage categories (colors, icons, rename, delete with safe reassignment), move playlists between categories, paste video URLs directly, push local playlists to YouTube, and Export/Import JSON backups.
- **YouTube Data API v3 Sync (OAuth)**:
  - Works immediately in **Local Mode** out of the box.
  - Connect your Google/YouTube account in **Settings** (`src/options/options.html`) to import your YouTube playlists, auto-create playlists on YouTube, and insert/remove videos on YouTube automatically.

---

## Install in Chrome (Load Unpacked)

1. Open Chrome and navigate to `chrome://extensions`.
2. Toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select this folder (`/Users/mohamedadel/Projects/exension`).
4. Pin **YT Categories** to your Chrome toolbar and visit `https://www.youtube.com`.

---

## Connect YouTube Data API v3 (OAuth Setup)

1. Click the extension icon → click **⚙️ Settings** (or **Setup YouTube**).
2. Open [Google Cloud Console](https://console.cloud.google.com/apis/library/youtube.googleapis.com), create/select a project, and enable **YouTube Data API v3**.
3. Configure **OAuth Consent Screen** (External) and add your Google email under **Test users** while the app is in Testing mode.
4. Go to **Credentials → Create Credentials → OAuth client ID** → select **Web application**.
5. Under **Authorized redirect URIs**, paste the exact **Redirect URI** shown in the extension Settings page (`https://<your-extension-id>.chromiumapp.org/`).
6. Copy the **Client ID** (and optionally **Client Secret** to enable offline refresh tokens via PKCE) into the extension Settings page and click **Save & Connect YouTube**.

*(Optional alternative: If you create a **Chrome Extension** OAuth Client ID instead, add `"oauth2": { "client_id": "YOUR_CLIENT_ID.apps.googleusercontent.com", "scopes": ["https://www.googleapis.com/auth/youtube"] }` to `manifest.json` and the extension will automatically use `chrome.identity.getAuthToken`.)*

---

## Run Tests

```bash
node --test tests/run-tests.mjs
```
