import { MSG } from "../shared/constants.js";
import { downloadJsonFile, readJsonFile, sendMsg } from "../shared/ui-helpers.js";

let appState = null;

const el = {
  banner: document.getElementById("status-banner"),
  optWatchBtn: document.getElementById("opt-watch-btn"),
  optCardBtn: document.getElementById("opt-card-btn"),
  optExport: document.getElementById("opt-export"),
  optImport: document.getElementById("opt-import"),
  btnOpenManager: document.getElementById("btn-open-manager")
};

function showBanner(text, kind = "success") {
  el.banner.hidden = false;
  el.banner.textContent = text;
  el.banner.className = `banner ${kind}`;
}

function render() {
  if (!appState) return;
  const settings = appState.settings || {};
  el.optWatchBtn.checked = settings.showWatchButton !== false;
  el.optCardBtn.checked = settings.showCardButton !== false;
}

async function saveSettingsPatch(patch) {
  const res = await sendMsg(MSG.UPDATE_SETTINGS, patch);
  if (!res.ok) return showBanner(res.error, "error");
  appState = res.state;
  render();
  showBanner("Settings saved.");
}

el.optWatchBtn.addEventListener("change", () =>
  saveSettingsPatch({ showWatchButton: el.optWatchBtn.checked })
);
el.optCardBtn.addEventListener("change", () =>
  saveSettingsPatch({ showCardButton: el.optCardBtn.checked })
);

el.optExport.addEventListener("click", async () => {
  const res = await sendMsg(MSG.EXPORT_LIBRARY);
  if (!res.ok) return showBanner(res.error, "error");
  downloadJsonFile(`yt-categories-backup-${new Date().toISOString().slice(0, 10)}.json`, res.data);
  showBanner("Exported JSON backup.");
});

el.optImport.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const data = await readJsonFile(file);
    const res = await sendMsg(MSG.IMPORT_LIBRARY, { data, merge: true });
    if (!res.ok) return showBanner(res.error, "error");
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
