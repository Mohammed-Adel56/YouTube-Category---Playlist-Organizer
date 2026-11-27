import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  MSG,
  buildPlayUrl,
  extractVideoId
} from "../shared/constants.js";
import { escapeHtml, sendMsg } from "../shared/ui-helpers.js";

let appState = null;
let selectedCategoryId = "all";
let searchQuery = "";
let expandedPlaylists = new Set();
let createMode = null; // null | "category" | "playlist"
let newCatColor = CATEGORY_COLORS[0];
let newCatIcon = CATEGORY_ICONS[0];
let activeTabVideo = null;
let showQuickAssign = false;

const el = {
  librarySummary: document.getElementById("library-summary"),
  btnManager: document.getElementById("btn-manager"),
  btnOptions: document.getElementById("btn-options"),
  btnOpenMgrInline: document.getElementById("btn-open-mgr-inline"),
  cvSection: document.getElementById("current-video-section"),
  cvThumb: document.getElementById("cv-thumb"),
  cvTitle: document.getElementById("cv-title"),
  cvTogglePicker: document.getElementById("cv-toggle-picker"),
  cvQuickAssign: document.getElementById("cv-quick-assign"),
  searchInput: document.getElementById("search-input"),
  btnNewCat: document.getElementById("btn-new-cat"),
  btnNewPl: document.getElementById("btn-new-pl"),
  createDrawer: document.getElementById("create-drawer"),
  catPills: document.getElementById("cat-pills"),
  playlistList: document.getElementById("playlist-list"),
  statusBar: document.getElementById("status-bar")
};

let statusTimer = null;
function setStatus(text, isError = false) {
  el.statusBar.hidden = false;
  el.statusBar.textContent = text;
  el.statusBar.classList.toggle("error", isError);
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    el.statusBar.hidden = true;
  }, 3500);
}

async function detectActiveTabVideo() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url) return;
    const videoId = extractVideoId(tab.url);
    if (!videoId) return;
    const cleanTitle =
      (tab.title || "").replace(/\s*-\s*YouTube$/, "").trim() || `YouTube Video (${videoId})`;
    activeTabVideo = {
      id: videoId,
      title: cleanTitle,
      channelTitle: "",
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`
    };
  } catch {
    activeTabVideo = null;
  }
}

function renderHeader() {
  const catCount = appState?.categories?.length || 0;
  const plCount = appState?.playlists?.length || 0;
  const vidCount = Object.keys(appState?.videos || {}).length;
  el.librarySummary.textContent = `${catCount} categories • ${plCount} playlists • ${vidCount} videos`;
}

function renderActiveVideoCard() {
  if (!activeTabVideo) {
    el.cvSection.hidden = true;
    return;
  }
  el.cvSection.hidden = false;
  el.cvThumb.src = activeTabVideo.thumbnailUrl;
  el.cvTitle.textContent = activeTabVideo.title;

  const savedCount = (appState?.playlists || []).filter((p) =>
    p.videoIds.includes(activeTabVideo.id)
  ).length;
  el.cvTogglePicker.textContent = savedCount > 0 ? `Saved (${savedCount})` : "+ Save";

  el.cvQuickAssign.hidden = !showQuickAssign;
  if (!showQuickAssign) return;

  const catMap = new Map((appState?.categories || []).map((c) => [c.id, c]));
  const playlists = appState?.playlists || [];
  if (playlists.length === 0) {
    el.cvQuickAssign.innerHTML = `<div style="font-size:12px;color:var(--fg-muted)">Create a playlist first using "+ New Playlist".</div>`;
    return;
  }

  el.cvQuickAssign.innerHTML = playlists
    .map((pl) => {
      const cat = catMap.get(pl.categoryId);
      const checked = pl.videoIds.includes(activeTabVideo.id);
      return `
        <button type="button" class="cv-pl-toggle ${checked ? "active" : ""}" data-cv-pl="${escapeHtml(pl.id)}">
          <span>${checked ? "✅" : "⬜"}</span>
          <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            ${escapeHtml(cat?.icon || "📁")} ${escapeHtml(cat?.name || "Library")} → <strong>${escapeHtml(pl.title)}</strong>
          </span>
        </button>
      `;
    })
    .join("");

  el.cvQuickAssign.querySelectorAll("[data-cv-pl]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const res = await sendMsg(MSG.TOGGLE_VIDEO_PLAYLIST, {
        playlistId: btn.dataset.cvPl,
        video: activeTabVideo
      });
      if (!res.ok) return setStatus(res.error || "Failed to save video.", true);
      appState = res.state;
      renderAll();
      setStatus(res.added ? "Saved video to playlist." : "Removed video from playlist.");
    });
  });
}

function renderCreateDrawer() {
  if (!createMode) {
    el.createDrawer.hidden = true;
    el.createDrawer.innerHTML = "";
    return;
  }
  el.createDrawer.hidden = false;

  if (createMode === "category") {
    el.createDrawer.innerHTML = `
      <form id="popup-cat-form" style="display:flex;flex-direction:column;gap:8px;">
        <input class="input" id="popup-cat-name" placeholder="Category name (e.g. Coding, Music)" required />
        <div class="chip-row">
          ${CATEGORY_COLORS.map((c) => `<button type="button" class="color-dot ${newCatColor === c ? "active" : ""}" data-c="${c}" style="background:${c}"></button>`).join("")}
        </div>
        <div class="chip-row">
          ${CATEGORY_ICONS.map((ic) => `<button type="button" class="icon-chip ${newCatIcon === ic ? "active" : ""}" data-ic="${ic}">${ic}</button>`).join("")}
        </div>
        <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;color:var(--fg-muted);">
          <input type="checkbox" id="popup-cat-pl" checked /> Also create starter playlist
        </label>
        <div style="display:flex;gap:6px;justify-content:flex-end;">
          <button type="button" class="btn btn-soft btn-sm" id="popup-cancel-create">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Create Category</button>
        </div>
      </form>
    `;
    el.createDrawer.querySelectorAll("[data-c]").forEach((b) =>
      b.addEventListener("click", () => {
        newCatColor = b.dataset.c;
        renderCreateDrawer();
      })
    );
    el.createDrawer.querySelectorAll("[data-ic]").forEach((b) =>
      b.addEventListener("click", () => {
        newCatIcon = b.dataset.ic;
        renderCreateDrawer();
      })
    );
    el.createDrawer.querySelector("#popup-cancel-create").addEventListener("click", () => {
      createMode = null;
      renderCreateDrawer();
    });
    el.createDrawer.querySelector("#popup-cat-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = el.createDrawer.querySelector("#popup-cat-name").value.trim();
      const createDefaultPlaylist = el.createDrawer.querySelector("#popup-cat-pl").checked;
      const res = await sendMsg(MSG.CREATE_CATEGORY, {
        name,
        color: newCatColor,
        icon: newCatIcon,
        createDefaultPlaylist,
        defaultPlaylistTitle: name
      });
      if (!res.ok) return setStatus(res.error, true);
      appState = res.state;
      selectedCategoryId = res.result.category.id;
      createMode = null;
      renderAll();
      setStatus(`Created category "${name}"`);
    });
    el.createDrawer.querySelector("#popup-cat-name").focus();
  } else if (createMode === "playlist") {
    const categories = appState?.categories || [];
    el.createDrawer.innerHTML = `
      <form id="popup-pl-form" style="display:flex;flex-direction:column;gap:8px;">
        <input class="input" id="popup-pl-title" placeholder="Playlist title" required />
        <select class="select" id="popup-pl-cat">
          ${categories
            .map(
              (c) =>
                `<option value="${escapeHtml(c.id)}" ${selectedCategoryId === c.id ? "selected" : ""}>${escapeHtml(c.icon)} ${escapeHtml(c.name)}</option>`
            )
            .join("")}
        </select>
        <div style="display:flex;gap:6px;justify-content:flex-end;">
          <button type="button" class="btn btn-soft btn-sm" id="popup-cancel-create">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Create Playlist</button>
        </div>
      </form>
    `;
    el.createDrawer.querySelector("#popup-cancel-create").addEventListener("click", () => {
      createMode = null;
      renderCreateDrawer();
    });
    el.createDrawer.querySelector("#popup-pl-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = el.createDrawer.querySelector("#popup-pl-title").value.trim();
      const categoryId = el.createDrawer.querySelector("#popup-pl-cat").value;
      const res = await sendMsg(MSG.CREATE_PLAYLIST, { title, categoryId });
      if (!res.ok) return setStatus(res.error, true);
      appState = res.state;
      createMode = null;
      expandedPlaylists.add(res.result.id);
      renderAll();
      setStatus(`Created playlist "${title}"`);
    });
    el.createDrawer.querySelector("#popup-pl-title").focus();
  }
}

function renderCategories() {
  const categories = appState?.categories || [];
  const pills = [
    `<button type="button" class="cat-pill ${selectedCategoryId === "all" ? "active" : ""}" data-cat="all">All (${(appState?.playlists || []).length})</button>`
  ];
  for (const cat of categories) {
    const count = (appState?.playlists || []).filter((p) => p.categoryId === cat.id).length;
    pills.push(`
      <button type="button" class="cat-pill ${selectedCategoryId === cat.id ? "active" : ""}" data-cat="${escapeHtml(cat.id)}">
        <span class="cat-dot" style="background:${escapeHtml(cat.color)}"></span>
        <span>${escapeHtml(cat.icon || "📁")}</span>
        <span>${escapeHtml(cat.name)}</span>
        <span>(${count})</span>
      </button>
    `);
  }
  el.catPills.innerHTML = pills.join("");
  el.catPills.querySelectorAll("[data-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedCategoryId = btn.dataset.cat;
      renderCategories();
      renderPlaylists();
    });
  });
}

function renderPlaylists() {
  const categories = appState?.categories || [];
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const videos = appState?.videos || {};
  const q = searchQuery.trim().toLowerCase();

  const filtered = (appState?.playlists || []).filter((pl) => {
    if (selectedCategoryId !== "all" && pl.categoryId !== selectedCategoryId) return false;
    if (!q) return true;
    const cat = catMap.get(pl.categoryId);
    if (pl.title.toLowerCase().includes(q) || cat?.name?.toLowerCase().includes(q)) return true;
    return pl.videoIds.some((vid) => videos[vid]?.title?.toLowerCase().includes(q));
  });

  if (filtered.length === 0) {
    el.playlistList.innerHTML = `
      <div class="empty-state">
        No playlists found here.<br />
        Click <strong>+ New Playlist</strong> above or click the extension icon on any YouTube video!
      </div>
    `;
    return;
  }

  el.playlistList.innerHTML = filtered
    .map((pl) => {
      const cat = catMap.get(pl.categoryId);
      const isExpanded = expandedPlaylists.has(pl.id);
      const playUrl = buildPlayUrl(pl);
      const thumbHtml = pl.thumbnailUrl
        ? `<img class="pl-thumb" src="${escapeHtml(pl.thumbnailUrl)}" alt="" />`
        : `<div class="pl-thumb">${escapeHtml(cat?.icon || "🎬")}</div>`;

      let videosHtml = "";
      if (isExpanded) {
        videosHtml =
          pl.videoIds.length === 0
            ? `<div class="pl-videos"><div style="font-size:12px;color:var(--fg-muted);padding:4px 2px;">No videos saved in this playlist yet.</div></div>`
            : `
            <div class="pl-videos">
              ${pl.videoIds
                .map((vid) => {
                  const v = videos[vid] || {
                    id: vid,
                    title: `Video (${vid})`,
                    channelTitle: "",
                    thumbnailUrl: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
                    url: `https://www.youtube.com/watch?v=${vid}`
                  };
                  return `
                    <div class="video-row">
                      <img class="video-row-thumb" src="${escapeHtml(v.thumbnailUrl)}" alt="" />
                      <div class="video-row-meta" data-open-video="${escapeHtml(v.url)}">
                        <div class="video-row-title" title="${escapeHtml(v.title)}">${escapeHtml(v.title)}</div>
                        <div class="video-row-ch">${escapeHtml(v.channelTitle || "Watch on YouTube")}</div>
                      </div>
                      <button type="button" class="icon-btn" style="width:24px;height:24px;font-size:11px;" data-remove-vid="${escapeHtml(vid)}" data-from-pl="${escapeHtml(pl.id)}" title="Remove video">✕</button>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `;
      }

      return `
        <div class="pl-card">
          <div class="pl-header" data-toggle-pl="${escapeHtml(pl.id)}">
            ${thumbHtml}
            <div class="pl-info">
              <div class="pl-title">${escapeHtml(pl.title)}</div>
              <div class="pl-sub">
                <span>${escapeHtml(cat?.icon || "📁")} ${escapeHtml(cat?.name || "Library")}</span>
                <span>• ${pl.videoIds.length} video${pl.videoIds.length === 1 ? "" : "s"}</span>
              </div>
            </div>
            <div class="pl-actions">
              ${
                playUrl
                  ? `<button type="button" class="btn btn-primary btn-sm" data-play-url="${escapeHtml(playUrl)}" title="Play playlist on YouTube">▶</button>`
                  : ""
              }
            </div>
          </div>
          ${videosHtml}
        </div>
      `;
    })
    .join("");

  el.playlistList.querySelectorAll("[data-toggle-pl]").forEach((hdr) => {
    hdr.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      const id = hdr.dataset.togglePl;
      if (expandedPlaylists.has(id)) expandedPlaylists.delete(id);
      else expandedPlaylists.add(id);
      renderPlaylists();
    });
  });

  el.playlistList.querySelectorAll("[data-play-url]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      chrome.tabs.create({ url: btn.dataset.playUrl });
    });
  });

  el.playlistList.querySelectorAll("[data-open-video]").forEach((row) => {
    row.addEventListener("click", () => chrome.tabs.create({ url: row.dataset.openVideo }));
  });

  el.playlistList.querySelectorAll("[data-remove-vid]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const res = await sendMsg(MSG.REMOVE_VIDEO_PLAYLIST, {
        playlistId: btn.dataset.fromPl,
        videoId: btn.dataset.removeVid
      });
      if (!res.ok) return setStatus(res.error, true);
      appState = res.state;
      renderAll();
      setStatus("Video removed.");
    });
  });
}

function renderAll() {
  renderHeader();
  renderActiveVideoCard();
  renderCreateDrawer();
  renderCategories();
  renderPlaylists();
}

el.cvTogglePicker.addEventListener("click", () => {
  showQuickAssign = !showQuickAssign;
  renderActiveVideoCard();
});

el.searchInput.addEventListener("input", (e) => {
  searchQuery = e.target.value;
  renderPlaylists();
});

el.btnNewCat.addEventListener("click", () => {
  createMode = createMode === "category" ? null : "category";
  renderCreateDrawer();
});

el.btnNewPl.addEventListener("click", () => {
  createMode = createMode === "playlist" ? null : "playlist";
  renderCreateDrawer();
});

el.btnManager.addEventListener("click", () => sendMsg(MSG.OPEN_MANAGER));
el.btnOpenMgrInline.addEventListener("click", () => sendMsg(MSG.OPEN_MANAGER));
el.btnOptions.addEventListener("click", () => sendMsg(MSG.OPEN_OPTIONS));

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === MSG.STATE_UPDATED && message.state) {
    appState = message.state;
    renderAll();
  }
});

async function init() {
  await detectActiveTabVideo();
  const res = await sendMsg(MSG.GET_STATE);
  if (res.ok) {
    appState = res.state;
    renderAll();
  } else {
    setStatus(res.error || "Failed to load extension state.", true);
  }
}

init();
