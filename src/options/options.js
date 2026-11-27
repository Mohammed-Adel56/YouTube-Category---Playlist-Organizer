import { MSG } from "../shared/constants.js";

let appState = null;

const el = {
  banner: document.getElementById("status-banner"),
  connPill: document.getElementById("conn-pill"),
  connectedBox: document.getElementById("connected-box"),
  chAvatar: document.getElementById("ch-avatar"),
  chName: document.getElementById("ch-name"),
  chMeta: document.getElementById("ch-meta"),
  btnSyncNow: document.getElementById("btn-sync-now"),
  btnDisconnect: document.getElementById("btn-disconnect"),
  redirectCode: document.getElementById("redirect-uri-code"),
  extIdCode: document.getElementById("ext-id-code"),
  copyRedirectBtn: document.getElementById("copy-redirect-btn"),
  inputClientId: document.getElementById("input-client-id"),
  inputClientSecret: document.getElementById("input-client-secret"),
  btnSaveConfig: document.getElementById("btn-save-config"),
  oauthForm: document.getElementById("oauth-form"),
  optWatchBtn: document.getElementById("opt-watch-btn"),
  optCardBtn: document.getElementById("opt-card-btn"),
  optAutoSync: document.getElementById("opt-auto-sync"),
  optPrivacy: document.getElementById("opt-privacy"),
  optExport: document.getElementById("opt-export"),
  optImport: document.getElementById("opt-import"),
  btnOpenManager: document.getElementById("btn-open-manager")
};

function sendMsg(type, payload = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, payload }, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: "No response" });
    });
  });
}

function showBanner(text, kind = "success") {
  el.banner.hidden = false;
  el.banner.textContent = text;
  el.banner.className = `banner ${kind}`;
}

function render() {
  if (!appState) return;
  const auth = appState.authSummary || {};
  const settings = appState.settings || {};

  el.redirectCode.textContent = auth.redirectUri || chrome.identity?.getRedirectURL?.() || "Unavailable";
  el.extIdCode.textContent = auth.extensionId || chrome.runtime.id;
  el.inputClientId.value = auth.clientId || "";

  if (auth.isConnected) {
    el.connPill.textContent = "● Connected";
    el.connPill.classList.add("connected");
    el.connectedBox.hidden = false;
    el.chName.textContent = auth.channel?.title || "YouTube Channel";
    el.chAvatar.src = auth.channel?.avatarUrl || "../../icons/icon48.png";
    const lastSync = settings.lastSyncAt
      ? `Last synced ${new Date(settings.lastSyncAt).toLocaleString()}`
      : "Ready to sync playlists";
    el.chMeta.textContent = `${auth.hasManifestOAuth ? "Chrome OAuth" : "Web OAuth"} • ${lastSync}`;
  } else {
    el.connPill.textContent = "Not Connected";
    el.connPill.classList.remove("connected");
    el.connectedBox.hidden = true;
  }

  el.optWatchBtn.checked = settings.showWatchButton !== false;
  el.optCardBtn.checked = settings.showCardButton !== false;
  el.optAutoSync.checked = settings.autoSyncOnSave !== false;
  el.optPrivacy.value = settings.defaultPrivacy || "private";
}

el.copyRedirectBtn.addEventListener("click", async () => {
  const uri = el.redirectCode.textContent;
  await navigator.clipboard.writeText(uri);
  showBanner(`Copied redirect URI: ${uri}`);
});

el.btnSaveConfig.addEventListener("click", async () => {
  const res = await sendMsg(MSG.AUTH_SAVE_CONFIG, {
    clientId: el.inputClientId.value.trim(),
    clientSecret: el.inputClientSecret.value.trim()
  });
  if (!res.ok) {
    showBanner(res.error, "error");
    return;
  }
  appState = res.state;
  render();
  showBanner("OAuth credentials saved.");
});

el.oauthForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!appState?.authSummary?.hasManifestOAuth) {
    const clientId = el.inputClientId.value.trim();
    if (!clientId) {
      showBanner("Please enter your Google OAuth Client ID first.", "error");
      return;
    }
    const saveRes = await sendMsg(MSG.AUTH_SAVE_CONFIG, {
      clientId,
      clientSecret: el.inputClientSecret.value.trim()
    });
    if (!saveRes.ok) {
      showBanner(saveRes.error, "error");
      return;
    }
    appState = saveRes.state;
  }

  showBanner("Opening Google sign-in...");
  const res = await sendMsg(MSG.AUTH_CONNECT, { syncAfterConnect: true });
  if (!res.ok) {
    showBanner(res.error || "Authorization failed.", "error");
    return;
  }
  appState = res.state;
  render();
  showBanner(`Connected YouTube account: ${res.result.channel?.title || "Success"}`);
});

el.btnSyncNow.addEventListener("click", async () => {
  showBanner("Syncing playlists from YouTube...");
  const res = await sendMsg(MSG.SYNC_YOUTUBE, { interactive: true });
  if (!res.ok) {
    showBanner(res.error, "error");
    return;
  }
  appState = res.state;
  render();
  showBanner(
    `Synced ${res.result.totalYouTubePlaylists} YouTube playlists (${res.result.importedCount} imported, ${res.result.updatedCount} updated).`
  );
});

el.btnDisconnect.addEventListener("click", async () => {
  const res = await sendMsg(MSG.AUTH_DISCONNECT);
  if (!res.ok) {
    showBanner(res.error, "error");
    return;
  }
  appState = res.state;
  render();
  showBanner("Disconnected YouTube account. Local categories and playlists remain intact.");
});

async function saveSettingsPatch(patch) {
  const res = await sendMsg(MSG.UPDATE_SETTINGS, patch);
  if (!res.ok) {
    showBanner(res.error, "error");
    return;
  }
  appState = res.state;
  render();
  showBanner("Settings saved.");
}

el.optWatchBtn.addEventListener("change", () => saveSettingsPatch({ showWatchButton: el.optWatchBtn.checked }));
el.optCardBtn.addEventListener("change", () => saveSettingsPatch({ showCardButton: el.optCardBtn.checked }));
el.optAutoSync.addEventListener("change", () => saveSettingsPatch({ autoSyncOnSave: el.optAutoSync.checked }));
el.optPrivacy.addEventListener("change", () => saveSettingsPatch({ defaultPrivacy: el.optPrivacy.value }));

el.optExport.addEventListener("click", async () => {
  const res = await sendMsg(MSG.EXPORT_LIBRARY);
  if (!res.ok) {
    showBanner(res.error, "error");
    return;
  }
  const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `yt-categories-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showBanner("Exported JSON backup.");
});

el.optImport.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const res = await sendMsg(MSG.IMPORT_LIBRARY, { data, merge: true });
    if (!res.ok) {
      showBanner(res.error, "error");
      return;
    }
    appState = res.state;
    render();
    showBanner(`Imported ${res.result.categoriesCount} categories and ${res.result.playlistsCount} playlists.`);
  } catch (err) {
    showBanner(`Import failed: ${err.message}`, "error");
  } finally {
    e.target.value = "";
  }
});

el.btnOpenManager.addEventListener("click", () => sendMsg(MSG.OPEN_MANAGER));

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === MSG.STATE_UPDATED && message.state) {
    appState = message.state;
    render();
  }
});

async function init() {
  const res = await sendMsg(MSG.GET_STATE);
  if (res.ok) {
    appState = res.state;
    render();
  }
}

init();
