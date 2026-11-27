import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  MSG,
  buildPlayUrl,
  extractVideoId
} from "../shared/constants.js";
import {
  downloadJsonFile,
  escapeHtml,
  readJsonFile,
  sendMsg
} from "../shared/ui-helpers.js";

let appState = null;
let selectedCategoryId = "all";
let selectedPlaylistId = null;
let searchQuery = "";
let formState = null; // null | { mode: "new-cat" | "edit-cat" | "new-pl", categoryId?: string }

const el = {
  librarySub: document.getElementById("mgr-library-sub"),
  sidebarCats: document.getElementById("sidebar-cats"),
  btnAddCat: document.getElementById("btn-add-cat"),
  btnNewPl: document.getElementById("btn-new-pl"),
  btnExport: document.getElementById("btn-export"),
  importFile: document.getElementById("import-file"),
  btnOpenOptions: document.getElementById("btn-open-options"),
  search: document.getElementById("mgr-search"),
  banner: document.getElementById("banner-msg"),
  modalSlot: document.getElementById("modal-slot"),
  playlistsTitle: document.getElementById("playlists-pane-title"),
  playlistsGrid: document.getElementById("playlists-grid"),
  detailPane: document.getElementById("detail-pane")
};

function showBanner(text, kind = "success") {
  el.banner.hidden = false;
  el.banner.textContent = text;
  el.banner.className = `banner ${kind}`;
}

function renderSidebar() {
  const categories = appState?.categories || [];
  const playlists = appState?.playlists || [];
  el.librarySub.textContent = `${categories.length} categories • ${playlists.length} playlists`;

  const allBtn = `
    <button type="button" class="cat-item ${selectedCategoryId === "all" ? "active" : ""}" data-select-cat="all">
      <span>🗂️</span>
      <span class="cat-name">All Playlists</span>
      <span style="font-size:12px;color:var(--fg-muted)">${playlists.length}</span>
    </button>
  `;

  const catItems = categories
    .map((cat) => {
      const count = playlists.filter((p) => p.categoryId === cat.id).length;
      return `
        <div class="cat-item ${selectedCategoryId === cat.id ? "active" : ""}" data-select-cat="${escapeHtml(cat.id)}">
          <span class="cat-dot" style="background:${escapeHtml(cat.color)}"></span>
          <span>${escapeHtml(cat.icon || "📁")}</span>
          <span class="cat-name">${escapeHtml(cat.name)}</span>
          <span style="font-size:12px;color:var(--fg-muted)">${count}</span>
          <span class="cat-actions">
            <button type="button" class="mini-icon-btn" data-edit-cat="${escapeHtml(cat.id)}" title="Edit category">✏️</button>
            <button type="button" class="mini-icon-btn" data-del-cat="${escapeHtml(cat.id)}" title="Delete category">🗑️</button>
          </span>
        </div>
      `;
    })
    .join("");

  el.sidebarCats.innerHTML = allBtn + catItems;

  el.sidebarCats.querySelectorAll("[data-select-cat]").forEach((node) => {
    node.addEventListener("click", (e) => {
      if (e.target.closest("button[data-edit-cat], button[data-del-cat]")) return;
      selectedCategoryId = node.dataset.selectCat;
      renderAll();
    });
  });

  el.sidebarCats.querySelectorAll("[data-edit-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = categories.find((c) => c.id === btn.dataset.editCat);
      if (!cat) return;
      formState = {
        mode: "edit-cat",
        categoryId: cat.id,
        name: cat.name,
        color: cat.color,
        icon: cat.icon
      };
      renderInlinePanel();
    });
  });

  el.sidebarCats.querySelectorAll("[data-del-cat]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const cat = categories.find((c) => c.id === btn.dataset.delCat);
      if (!cat) return;
      const count = playlists.filter((p) => p.categoryId === cat.id).length;
      const msg =
        count > 0
          ? `Delete category "${cat.name}"? Its ${count} playlist(s) will be reassigned to another category.`
          : `Delete empty category "${cat.name}"?`;
      if (!confirm(msg)) return;
      const res = await sendMsg(MSG.DELETE_CATEGORY, {
        categoryId: cat.id,
        options: { deletePlaylists: false }
      });
      if (!res.ok) return showBanner(res.error, "error");
      appState = res.state;
      if (selectedCategoryId === cat.id) selectedCategoryId = "all";
      renderAll();
      showBanner(`Deleted category "${cat.name}".`);
    });
  });
}

function renderInlinePanel() {
  if (!formState) {
    el.modalSlot.hidden = true;
    el.modalSlot.innerHTML = "";
    return;
  }
  el.modalSlot.hidden = false;

  if (formState.mode === "new-cat" || formState.mode === "edit-cat") {
    const isEdit = formState.mode === "edit-cat";
    const curColor = formState.color || CATEGORY_COLORS[0];
    const curIcon = formState.icon || CATEGORY_ICONS[0];
    el.modalSlot.innerHTML = `
      <form id="mgr-cat-form" style="display:flex;flex-direction:column;gap:10px;">
        <strong>${isEdit ? "Edit Category" : "Create New Category"}</strong>
        <input class="input" id="mgr-cat-name" value="${escapeHtml(formState.name || "")}" placeholder="Category name" required />
        <div class="chip-row">
          ${CATEGORY_COLORS.map((c) => `<button type="button" class="color-dot ${curColor === c ? "active" : ""}" data-color="${c}" style="background:${c}"></button>`).join("")}
        </div>
        <div class="chip-row">
          ${CATEGORY_ICONS.map((ic) => `<button type="button" class="icon-chip ${curIcon === ic ? "active" : ""}" data-icon="${ic}">${ic}</button>`).join("")}
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button type="button" class="btn btn-soft btn-sm" id="mgr-cancel-panel">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">${isEdit ? "Save Changes" : "Create Category"}</button>
        </div>
      </form>
    `;
    el.modalSlot.querySelectorAll("[data-color]").forEach((b) =>
      b.addEventListener("click", () => {
        formState.color = b.dataset.color;
        renderInlinePanel();
      })
    );
    el.modalSlot.querySelectorAll("[data-icon]").forEach((b) =>
      b.addEventListener("click", () => {
        formState.icon = b.dataset.icon;
        renderInlinePanel();
      })
    );
    el.modalSlot.querySelector("#mgr-cancel-panel").addEventListener("click", () => {
      formState = null;
      renderInlinePanel();
    });
    el.modalSlot.querySelector("#mgr-cat-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = el.modalSlot.querySelector("#mgr-cat-name").value.trim();
      const res = isEdit
        ? await sendMsg(MSG.UPDATE_CATEGORY, {
            categoryId: formState.categoryId,
            patch: { name, color: curColor, icon: curIcon }
          })
        : await sendMsg(MSG.CREATE_CATEGORY, { name, color: curColor, icon: curIcon });
      if (!res.ok) return showBanner(res.error, "error");
      appState = res.state;
      formState = null;
      renderAll();
      showBanner(isEdit ? `Updated "${name}"` : `Created category "${name}"`);
    });
  } else if (formState.mode === "new-pl") {
    const categories = appState?.categories || [];
    el.modalSlot.innerHTML = `
      <form id="mgr-pl-form" style="display:flex;flex-direction:column;gap:10px;">
        <strong>Create New Playlist</strong>
        <div style="display:grid;grid-template-columns:1.5fr 1fr;gap:8px;">
          <input class="input" id="mgr-pl-title" placeholder="Playlist title" required />
          <select class="select" id="mgr-pl-cat">
            ${categories.map((c) => `<option value="${escapeHtml(c.id)}" ${selectedCategoryId === c.id ? "selected" : ""}>${escapeHtml(c.icon)} ${escapeHtml(c.name)}</option>`).join("")}
          </select>
        </div>
        <input class="input" id="mgr-pl-desc" placeholder="Optional description" />
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button type="button" class="btn btn-soft btn-sm" id="mgr-cancel-panel">Cancel</button>
          <button type="submit" class="btn btn-primary btn-sm">Create Playlist</button>
        </div>
      </form>
    `;
    el.modalSlot.querySelector("#mgr-cancel-panel").addEventListener("click", () => {
      formState = null;
      renderInlinePanel();
    });
    el.modalSlot.querySelector("#mgr-pl-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = el.modalSlot.querySelector("#mgr-pl-title").value.trim();
      const categoryId = el.modalSlot.querySelector("#mgr-pl-cat").value;
      const description = el.modalSlot.querySelector("#mgr-pl-desc").value.trim();
      const res = await sendMsg(MSG.CREATE_PLAYLIST, { title, categoryId, description });
      if (!res.ok) return showBanner(res.error, "error");
      appState = res.state;
      selectedPlaylistId = res.result.id;
      formState = null;
      renderAll();
      showBanner(`Created playlist "${title}"`);
    });
  }
}

function renderPlaylists() {
  const categories = appState?.categories || [];
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const videos = appState?.videos || {};
  const q = searchQuery.trim().toLowerCase();

  const activeCat = catMap.get(selectedCategoryId);
  el.playlistsTitle.textContent = activeCat ? `${activeCat.icon} ${activeCat.name}` : "All Playlists";

  const filtered = (appState?.playlists || []).filter((pl) => {
    if (selectedCategoryId !== "all" && pl.categoryId !== selectedCategoryId) return false;
    if (!q) return true;
    const cat = catMap.get(pl.categoryId);
    if (pl.title.toLowerCase().includes(q) || cat?.name?.toLowerCase().includes(q)) return true;
    return pl.videoIds.some((vid) => videos[vid]?.title?.toLowerCase().includes(q));
  });

  if (filtered.length === 0) {
    el.playlistsGrid.innerHTML = `<div class="empty-detail">No playlists match this view.</div>`;
    return;
  }

  el.playlistsGrid.innerHTML = filtered
    .map((pl) => {
      const cat = catMap.get(pl.categoryId);
      const isSelected = selectedPlaylistId === pl.id;
      const cover = pl.thumbnailUrl
        ? `<img class="pl-cover" src="${escapeHtml(pl.thumbnailUrl)}" alt="" />`
        : `<div class="pl-cover">${escapeHtml(cat?.icon || "🎬")}</div>`;

      return `
        <div class="pl-card ${isSelected ? "active" : ""}" data-select-pl="${escapeHtml(pl.id)}">
          <div class="pl-card-top">
            ${cover}
            <div class="pl-meta">
              <div class="pl-name">${escapeHtml(pl.title)}</div>
              <div class="pl-sub">${pl.videoIds.length} video${pl.videoIds.length === 1 ? "" : "s"}</div>
            </div>
          </div>
          <div class="pl-card-controls">
            <select class="select" style="height:28px;font-size:12px;" data-move-pl="${escapeHtml(pl.id)}" title="Move to category">
              ${categories.map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === pl.categoryId ? "selected" : ""}>${escapeHtml(c.icon)} ${escapeHtml(c.name)}</option>`).join("")}
            </select>
            <button type="button" class="btn btn-danger btn-xs" data-del-pl="${escapeHtml(pl.id)}">Delete</button>
          </div>
        </div>
      `;
    })
    .join("");

  el.playlistsGrid.querySelectorAll("[data-select-pl]").forEach((card) => {
    card.addEventListener("click", (e) => {
      if (e.target.closest("select, button")) return;
      selectedPlaylistId = card.dataset.selectPl;
      renderPlaylists();
      renderDetail();
    });
  });

  el.playlistsGrid.querySelectorAll("[data-move-pl]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      const res = await sendMsg(MSG.UPDATE_PLAYLIST, {
        playlistId: sel.dataset.movePl,
        patch: { categoryId: sel.value }
      });
      if (!res.ok) return showBanner(res.error, "error");
      appState = res.state;
      renderAll();
      showBanner("Playlist moved to category.");
    });
  });

  el.playlistsGrid.querySelectorAll("[data-del-pl]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pl = (appState?.playlists || []).find((p) => p.id === btn.dataset.delPl);
      if (!pl || !confirm(`Delete playlist "${pl.title}"?`)) return;
      const res = await sendMsg(MSG.DELETE_PLAYLIST, { playlistId: pl.id });
      if (!res.ok) return showBanner(res.error, "error");
      appState = res.state;
      if (selectedPlaylistId === pl.id) selectedPlaylistId = null;
      renderAll();
      showBanner(`Deleted playlist "${pl.title}".`);
    });
  });
}

function renderDetail() {
  const pl = (appState?.playlists || []).find((p) => p.id === selectedPlaylistId);
  if (!pl) {
    el.detailPane.innerHTML = `<div class="empty-detail">Select a playlist on the left to inspect its videos, play all on YouTube, or add videos by URL.</div>`;
    return;
  }

  const videos = appState?.videos || {};
  const playUrl = buildPlayUrl(pl);
  const cat = (appState?.categories || []).find((c) => c.id === pl.categoryId);

  el.detailPane.innerHTML = `
    <div class="detail-header">
      <div>
        <div style="font-size:12px;color:var(--fg-muted);">${escapeHtml(cat?.icon || "📁")} ${escapeHtml(cat?.name || "Library")}</div>
        <h2 style="margin:4px 0 2px;font-size:18px;">${escapeHtml(pl.title)}</h2>
        <div style="font-size:12px;color:var(--fg-muted);">${pl.videoIds.length} video${pl.videoIds.length === 1 ? "" : "s"}</div>
      </div>
      <div>
        ${
          playUrl
            ? `<button type="button" class="btn btn-primary btn-sm" id="detail-play-all">▶ Play on YouTube</button>`
            : ""
        }
      </div>
    </div>

    <form id="detail-add-url-form" style="display:flex;gap:8px;">
      <input class="input" id="detail-url-input" style="flex:1;" placeholder="Paste YouTube video URL to add directly..." />
      <button type="submit" class="btn btn-soft btn-sm">+ Add URL</button>
    </form>

    <div class="video-list">
      ${
        pl.videoIds.length === 0
          ? `<div class="empty-detail">No videos in this playlist yet.</div>`
          : pl.videoIds
              .map((vid) => {
                const v = videos[vid] || {
                  id: vid,
                  title: `Video (${vid})`,
                  channelTitle: "",
                  thumbnailUrl: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
                  url: `https://www.youtube.com/watch?v=${vid}`
                };
                return `
                  <div class="video-item">
                    <img src="${escapeHtml(v.thumbnailUrl)}" alt="" />
                    <div class="video-item-info">
                      <div class="video-item-title">${escapeHtml(v.title)}</div>
                      <div class="video-item-ch">${escapeHtml(v.channelTitle || v.url)}</div>
                    </div>
                    <button type="button" class="btn btn-soft btn-xs" data-open-url="${escapeHtml(v.url)}">Watch</button>
                    <button type="button" class="btn btn-danger btn-xs" data-rm-vid="${escapeHtml(vid)}">Remove</button>
                  </div>
                `;
              })
              .join("")
      }
    </div>
  `;

  el.detailPane.querySelector("#detail-play-all")?.addEventListener("click", () => {
    if (playUrl) chrome.tabs.create({ url: playUrl });
  });

  el.detailPane.querySelector("#detail-add-url-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = el.detailPane.querySelector("#detail-url-input").value.trim();
    const videoId = extractVideoId(raw);
    if (!videoId) return showBanner("Invalid YouTube video URL.", "error");
    const res = await sendMsg(MSG.TOGGLE_VIDEO_PLAYLIST, {
      playlistId: pl.id,
      video: {
        id: videoId,
        title: `YouTube Video (${videoId})`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`
      }
    });
    if (!res.ok) return showBanner(res.error, "error");
    appState = res.state;
    renderAll();
    showBanner("Video added to playlist.");
  });

  el.detailPane.querySelectorAll("[data-open-url]").forEach((btn) => {
    btn.addEventListener("click", () => chrome.tabs.create({ url: btn.dataset.openUrl }));
  });

  el.detailPane.querySelectorAll("[data-rm-vid]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const res = await sendMsg(MSG.REMOVE_VIDEO_PLAYLIST, {
        playlistId: pl.id,
        videoId: btn.dataset.rmVid
      });
      if (!res.ok) return showBanner(res.error, "error");
      appState = res.state;
      renderAll();
      showBanner("Video removed from playlist.");
    });
  });
}

function renderAll() {
  renderSidebar();
  renderInlinePanel();
  renderPlaylists();
  renderDetail();
}

el.btnAddCat.addEventListener("click", () => {
  formState = { mode: "new-cat", color: CATEGORY_COLORS[0], icon: CATEGORY_ICONS[0] };
  renderInlinePanel();
});

el.btnNewPl.addEventListener("click", () => {
  formState = { mode: "new-pl" };
  renderInlinePanel();
});

el.btnOpenOptions.addEventListener("click", () => sendMsg(MSG.OPEN_OPTIONS));

el.search.addEventListener("input", (e) => {
  searchQuery = e.target.value;
  renderPlaylists();
});

el.btnExport.addEventListener("click", async () => {
  const res = await sendMsg(MSG.EXPORT_LIBRARY);
  if (!res.ok) return showBanner(res.error, "error");
  downloadJsonFile(`yt-categories-backup-${new Date().toISOString().slice(0, 10)}.json`, res.data);
  showBanner("Exported JSON backup.");
});

el.importFile.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = await readJsonFile(file);
    const res = await sendMsg(MSG.IMPORT_LIBRARY, { data: parsed, merge: true });
    if (!res.ok) return showBanner(res.error, "error");
    appState = res.state;
    renderAll();
    showBanner(`Imported ${res.result.categoriesCount} categories and ${res.result.playlistsCount} playlists.`);
  } catch (err) {
    showBanner(`Import failed: ${err.message}`, "error");
  } finally {
    e.target.value = "";
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === MSG.STATE_UPDATED && message.state) {
    appState = message.state;
    renderAll();
  }
});

async function init() {
  const res = await sendMsg(MSG.GET_STATE);
  if (res.ok) {
    appState = res.state;
    renderAll();
  }
}

init();
