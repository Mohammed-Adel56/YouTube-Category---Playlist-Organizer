/**
 * Isolated Shadow DOM Quick-Picker popover, inline Category/Playlist creator,
 * and toast notifications rendered on YouTube pages.
 */

(() => {
  const ns = (globalThis.YTCat = globalThis.YTCat || {});

  const POPOVER_CSS = `
    :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 14px; }
    * { box-sizing: border-box; }
    .backdrop { position: fixed; inset: 0; pointer-events: auto; background: transparent; display: none; }
    .backdrop.open { display: block; }
    .popover {
      position: fixed; width: 368px; max-width: calc(100vw - 24px); max-height: min(560px, calc(100vh - 24px));
      display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; pointer-events: auto;
      background: var(--bg); color: var(--fg); border: 1px solid var(--border);
      box-shadow: 0 18px 48px rgba(8, 98, 136, 0.28), 0 2px 8px rgba(0, 0, 0, 0.16);
      animation: popIn 0.14s ease-out;
    }
    .popover.light {
      --bg: #086288;
      --bg-soft: #064D6B;
      --bg-row: #4D8DBA;
      --bg-hover: #3B7BA7;
      --fg: #ffffff;
      --fg-muted: rgba(255, 255, 255, 0.88);
      --border: #97D7FF;
      --accent: #4D8DBA;
      --accent-mid: #FFEFC4;
      --accent-soft: rgba(151, 215, 255, 0.34);
      --input-bg: #05445E;
      --btn-fg: #ffffff;
    }
    .popover.dark {
      --bg: #1B365D;
      --bg-soft: #142A4A;
      --bg-row: #005A9C;
      --bg-hover: #0B6BB3;
      --fg: #ffffff;
      --fg-muted: rgba(255, 255, 255, 0.88);
      --border: #60C1E5;
      --accent: #005A9C;
      --accent-mid: #A0E0EF;
      --accent-soft: rgba(96, 193, 229, 0.34);
      --input-bg: #132846;
      --btn-fg: #ffffff;
    }
    @keyframes popIn { from { opacity:0; transform:translateY(4px) scale(0.98); } to { opacity:1; transform:translateY(0) scale(1); } }
    .header { display:flex; align-items:center; gap:10px; padding:12px 14px; border-bottom:1px solid var(--border); background:var(--bg-soft); }
    .video-thumb { width:64px; height:36px; border-radius:6px; object-fit:cover; flex-shrink:0; background:#1B365D; border:1px solid var(--border); }
    .video-meta { min-width:0; flex:1; }
    .video-title { font-size:13px; font-weight:700; line-height:1.3; color:var(--fg); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .video-sub { display:flex; align-items:center; gap:6px; margin-top:3px; font-size:11px; color:var(--fg-muted); }
    .close-btn { width:28px; height:28px; border-radius:8px; border:none; background:transparent; color:var(--fg); font-size:18px; cursor:pointer; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
    .close-btn:hover { background:var(--bg-hover); color:var(--fg); }
    .search-bar { padding:10px 14px 8px; border-bottom:1px solid var(--border); display:flex; gap:8px; }
    .input { width:100%; height:32px; padding:0 10px; border-radius:8px; border:1px solid var(--border); background:var(--input-bg); color:var(--fg); font-size:13px; outline:none; }
    .input::placeholder { color:rgba(255,255,255,0.72); }
    .input:focus { border-color:var(--accent-mid); }
    .select { height:32px; padding:0 8px; border-radius:8px; border:1px solid var(--border); background:var(--input-bg); color:var(--fg); font-size:12px; outline:none; }
    .body { flex:1; overflow-y:auto; padding:10px 14px; }
    .cat-group { margin-bottom:12px; }
    .cat-header { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:4px 2px 6px; }
    .cat-title { display:flex; align-items:center; gap:7px; font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.03em; color:var(--fg); min-width:0; }
    .cat-dot { width:8px; height:8px; border-radius:50%; flex-shrink:0; border:1px solid var(--border); }
    .cat-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .quick-add-btn { border:1px solid var(--border); background:var(--bg-row); color:var(--fg); font-size:11px; font-weight:600; padding:3px 8px; border-radius:6px; cursor:pointer; flex-shrink:0; }
    .quick-add-btn:hover { border-color:var(--accent-mid); background:var(--bg-hover); color:var(--btn-fg); }
    .pl-list { display:flex; flex-direction:column; gap:4px; }
    .pl-row { display:flex; align-items:center; gap:10px; padding:8px 10px; border-radius:9px; border:1px solid transparent; background:var(--bg-row); cursor:pointer; text-align:left; width:100%; color:var(--fg); font-size:13px; transition:background-color 0.12s ease, border-color 0.12s ease; }
    .pl-row:hover { background:var(--bg-hover); }
    .pl-row.checked { background:var(--accent-soft); border-color:var(--accent-mid); }
    .checkbox { width:18px; height:18px; border-radius:5px; border:1.5px solid var(--fg); display:flex; align-items:center; justify-content:center; flex-shrink:0; font-size:12px; font-weight:700; color:var(--btn-fg); }
    .pl-row.checked .checkbox { background:var(--accent); border-color:var(--accent-mid); }
    .pl-info { flex:1; min-width:0; }
    .pl-name { font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .pl-meta { font-size:11px; color:var(--fg-muted); margin-top:1px; }
    .empty-note { font-size:12px; color:var(--fg-muted); padding:6px 8px; border-radius:8px; background:var(--bg-row); }
    .inline-creator { padding:10px 14px; border-top:1px solid var(--border); background:var(--bg-soft); }
    .creator-tabs { display:flex; gap:6px; }
    .creator-tab-btn { flex:1; height:30px; border-radius:8px; border:1px solid var(--border); background:var(--input-bg); color:var(--fg); font-size:12px; font-weight:600; cursor:pointer; }
    .creator-tab-btn:hover { border-color:var(--accent-mid); background:var(--accent); color:var(--btn-fg); }
    .creator-form { display:flex; flex-direction:column; gap:8px; }
    .creator-row { display:flex; gap:6px; align-items:center; }
    .chip-row { display:flex; gap:5px; flex-wrap:wrap; }
    .color-dot { width:18px; height:18px; border-radius:50%; border:2px solid transparent; cursor:pointer; padding:0; }
    .color-dot.active { border-color:#ffffff; transform:scale(1.12); }
    .icon-chip { width:26px; height:26px; border-radius:6px; border:1px solid var(--border); background:var(--input-bg); color:#ffffff; cursor:pointer; font-size:13px; display:flex; align-items:center; justify-content:center; padding:0; }
    .icon-chip.active { border-color:var(--accent-mid); background:var(--accent-soft); }
    .btn-primary { height:32px; padding:0 12px; border:1px solid var(--accent-mid); border-radius:8px; background:var(--accent); color:var(--btn-fg); font-size:12px; font-weight:600; cursor:pointer; }
    .btn-primary:hover { filter:brightness(1.1); }
    .btn-ghost { height:32px; padding:0 10px; border:1px solid var(--border); border-radius:8px; background:transparent; color:var(--fg); font-size:12px; font-weight:500; cursor:pointer; }
    .footer { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 14px; border-top:1px solid var(--border); font-size:12px; }
    .link-btn { border:none; background:transparent; color:var(--fg); font-size:12px; font-weight:600; cursor:pointer; padding:4px 6px; border-radius:6px; }
    .link-btn:hover { background:var(--bg-hover); color:var(--fg); }
    .toast { position:fixed; bottom:24px; right:24px; max-width:360px; padding:10px 14px; border-radius:10px; background:#005A9C; color:#ffffff; border:1px solid #60C1E5; box-shadow:0 10px 30px rgba(27,54,93,0.45); font-size:13px; font-weight:600; pointer-events:none; opacity:0; transform:translateY(8px); transition:opacity 0.18s ease, transform 0.18s ease; }
    .toast.show { opacity:1; transform:translateY(0); }
    .toast.warn { border-color:#A0E0EF; }
  `;

  let shadowHost = null;
  let shadowRoot = null;
  let activeVideo = null;
  let lastAnchorEl = null;
  let isOpen = false;
  let searchQuery = "";
  let inlineMode = null; // null | "category" | "playlist"
  let selectedColor = ns.CATEGORY_COLORS[0];
  let selectedIcon = ns.CATEGORY_ICONS[0];
  let toastTimer = null;

  function ensureShadowHost() {
    if (shadowHost && shadowRoot) return;
    shadowHost = document.createElement("div");
    shadowHost.id = "ytcat-shadow-host";
    shadowHost.style.cssText =
      "position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;";
    shadowRoot = shadowHost.attachShadow({ mode: "open" });
    shadowRoot.innerHTML = `
      <style>${POPOVER_CSS}</style>
      <div class="backdrop" id="backdrop"></div>
      <div id="popover-slot"></div>
      <div class="toast" id="toast"></div>
    `;
    shadowRoot.getElementById("backdrop").addEventListener("click", closePicker);
    document.documentElement.appendChild(shadowHost);
  }

  function showToast(message, isWarn = false) {
    ensureShadowHost();
    const toast = shadowRoot.getElementById("toast");
    toast.textContent = message;
    toast.classList.toggle("warn", Boolean(isWarn));
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function computePopoverPosition(anchorEl) {
    const popW = 368;
    const popH = 480;
    const pad = 12;
    if (!anchorEl?.getBoundingClientRect) {
      return {
        left: Math.max(pad, Math.round((window.innerWidth - popW) / 2)),
        top: Math.max(pad, Math.round((window.innerHeight - popH) / 2))
      };
    }
    const r = anchorEl.getBoundingClientRect();
    const left = Math.min(Math.max(pad, r.left), window.innerWidth - popW - pad);
    let top = r.bottom + 8;
    if (top + popH > window.innerHeight - pad) {
      const above = r.top - popH - 8;
      top = above >= pad ? above : Math.max(pad, window.innerHeight - popH - pad);
    }
    return { left: Math.round(left), top: Math.round(top) };
  }

  function renderCategoryGroups(state) {
    const { escapeHtml } = ns;
    const categories = state?.categories || [];
    const playlists = state?.playlists || [];
    const query = searchQuery.trim().toLowerCase();

    return categories
      .map((cat) => {
        const catPlaylists = playlists.filter((p) => p.categoryId === cat.id);
        const matchesCat = !query || cat.name.toLowerCase().includes(query);
        const visiblePlaylists = matchesCat
          ? catPlaylists
          : catPlaylists.filter((p) => p.title.toLowerCase().includes(query));

        if (query && !matchesCat && visiblePlaylists.length === 0) return "";

        const plHtml =
          visiblePlaylists.length > 0
            ? visiblePlaylists
                .map((pl) => {
                  const checked = Array.isArray(pl.videoIds) && pl.videoIds.includes(activeVideo.id);
                  const count = pl.videoIds?.length || 0;
                  return `
                    <button type="button" class="pl-row ${checked ? "checked" : ""}" data-pl-id="${escapeHtml(pl.id)}">
                      <span class="checkbox">${checked ? "✓" : ""}</span>
                      <span class="pl-info">
                        <span class="pl-name">${escapeHtml(pl.title)}</span>
                        <span class="pl-meta">${count} video${count === 1 ? "" : "s"}</span>
                      </span>
                    </button>
                  `;
                })
                .join("")
            : `<div class="empty-note">No playlists yet — click "+ Add here" to create one &amp; save.</div>`;

        return `
          <div class="cat-group">
            <div class="cat-header">
              <div class="cat-title">
                <span class="cat-dot" style="background:${escapeHtml(cat.color || "#086288")}"></span>
                <span>${escapeHtml(cat.icon || "📁")}</span>
                <span class="cat-name">${escapeHtml(cat.name)}</span>
              </div>
              <button type="button" class="quick-add-btn" data-quick-cat-id="${escapeHtml(cat.id)}">+ Add here</button>
            </div>
            <div class="pl-list">${plHtml}</div>
          </div>
        `;
      })
      .join("");
  }

  function renderInlineCreator(state) {
    const { escapeHtml, CATEGORY_COLORS, CATEGORY_ICONS } = ns;
    if (inlineMode === "category") {
      return `
        <form class="creator-form" id="new-cat-form">
          <input class="input" id="new-cat-name" type="text" placeholder="Category name (e.g. Coding, Music)" required />
          <div class="chip-row">
            ${CATEGORY_COLORS.map((c) => `<button type="button" class="color-dot ${selectedColor === c ? "active" : ""}" data-color="${c}" style="background:${c}"></button>`).join("")}
          </div>
          <div class="chip-row">
            ${CATEGORY_ICONS.map((ic) => `<button type="button" class="icon-chip ${selectedIcon === ic ? "active" : ""}" data-icon="${ic}">${ic}</button>`).join("")}
          </div>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--fg-muted);cursor:pointer;">
            <input type="checkbox" id="new-cat-auto-pl" checked />
            Create default playlist &amp; save this video into it
          </label>
          <div class="creator-row" style="justify-content:flex-end;">
            <button type="button" class="btn-ghost" id="cancel-inline">Cancel</button>
            <button type="submit" class="btn-primary">Create Category</button>
          </div>
        </form>
      `;
    }

    if (inlineMode === "playlist") {
      const catOptions = (state?.categories || [])
        .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.icon || "📁")} ${escapeHtml(c.name)}</option>`)
        .join("");
      return `
        <form class="creator-form" id="new-pl-form">
          <input class="input" id="new-pl-title" type="text" placeholder="Playlist title" required />
          <select class="select" id="new-pl-cat">${catOptions}</select>
          <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--fg-muted);cursor:pointer;">
            <input type="checkbox" id="new-pl-save-now" checked />
            Add current video immediately
          </label>
          <div class="creator-row" style="justify-content:flex-end;">
            <button type="button" class="btn-ghost" id="cancel-inline">Cancel</button>
            <button type="submit" class="btn-primary">Create Playlist</button>
          </div>
        </form>
      `;
    }

    return `
      <div class="creator-tabs">
        <button type="button" class="creator-tab-btn" id="open-new-cat">+ New Category</button>
        <button type="button" class="creator-tab-btn" id="open-new-pl">+ New Playlist</button>
      </div>
    `;
  }

  function applyStateUpdate(res) {
    ns.setState(res.state);
    ns.injector?.refreshAllInjectedButtons();
    renderPicker();
  }

  function bindPickerEvents(slot) {
    const { MSG, sendMsg } = ns;

    slot.querySelector("#close-picker")?.addEventListener("click", closePicker);

    slot.querySelector("#picker-search")?.addEventListener("input", (e) => {
      searchQuery = e.target.value;
      renderPicker();
      const input = shadowRoot.getElementById("popover-slot")?.querySelector("#picker-search");
      if (input) {
        input.focus();
        input.setSelectionRange(searchQuery.length, searchQuery.length);
      }
    });

    slot.querySelectorAll("[data-pl-id]").forEach((row) => {
      row.addEventListener("click", async () => {
        const playlistId = row.dataset.plId;
        const res = await sendMsg(MSG.TOGGLE_VIDEO_PLAYLIST, { playlistId, video: activeVideo });
        if (!res.ok) return showToast(res.error || "Failed to update playlist.", true);
        applyStateUpdate(res);
        const pl = res.state.playlists.find((p) => p.id === playlistId);
        showToast(res.added ? `Added to "${pl?.title || "playlist"}"` : `Removed from "${pl?.title || "playlist"}"`);
      });
    });

    slot.querySelectorAll("[data-quick-cat-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const res = await sendMsg(MSG.QUICK_ADD_TO_CATEGORY, {
          categoryId: btn.dataset.quickCatId,
          video: activeVideo
        });
        if (!res.ok) return showToast(res.error || "Failed to add to category.", true);
        applyStateUpdate(res);
        showToast(res.alreadyIn ? `Already in "${res.playlistTitle}"` : `Saved to "${res.playlistTitle}"`);
      });
    });

    slot.querySelector("#open-new-cat")?.addEventListener("click", () => {
      inlineMode = "category";
      renderPicker();
      shadowRoot.getElementById("popover-slot")?.querySelector("#new-cat-name")?.focus();
    });

    slot.querySelector("#open-new-pl")?.addEventListener("click", () => {
      inlineMode = "playlist";
      renderPicker();
      shadowRoot.getElementById("popover-slot")?.querySelector("#new-pl-title")?.focus();
    });

    slot.querySelector("#cancel-inline")?.addEventListener("click", () => {
      inlineMode = null;
      renderPicker();
    });

    slot.querySelectorAll("[data-color]").forEach((dot) => {
      dot.addEventListener("click", () => {
        selectedColor = dot.dataset.color;
        renderPicker();
      });
    });

    slot.querySelectorAll("[data-icon]").forEach((chip) => {
      chip.addEventListener("click", () => {
        selectedIcon = chip.dataset.icon;
        renderPicker();
      });
    });

    slot.querySelector("#new-cat-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = slot.querySelector("#new-cat-name")?.value?.trim();
      const createDefault = Boolean(slot.querySelector("#new-cat-auto-pl")?.checked);
      if (!name) return;

      const res = await sendMsg(MSG.CREATE_CATEGORY, {
        name,
        color: selectedColor,
        icon: selectedIcon,
        createDefaultPlaylist: createDefault,
        defaultPlaylistTitle: name
      });
      if (!res.ok) return showToast(res.error || "Could not create category.", true);

      let latestState = res.state;
      if (createDefault && res.result?.playlist?.id) {
        const toggleRes = await sendMsg(MSG.TOGGLE_VIDEO_PLAYLIST, {
          playlistId: res.result.playlist.id,
          video: activeVideo
        });
        if (toggleRes.ok) latestState = toggleRes.state;
      }
      inlineMode = null;
      applyStateUpdate({ state: latestState });
      showToast(`Created category "${name}"${createDefault ? " & saved video" : ""}`);
    });

    slot.querySelector("#new-pl-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = slot.querySelector("#new-pl-title")?.value?.trim();
      const categoryId = slot.querySelector("#new-pl-cat")?.value;
      const saveNow = Boolean(slot.querySelector("#new-pl-save-now")?.checked);
      if (!title) return;

      const res = await sendMsg(MSG.CREATE_PLAYLIST, { categoryId, title });
      if (!res.ok) return showToast(res.error || "Could not create playlist.", true);

      let latestState = res.state;
      if (saveNow && res.result?.id) {
        const toggleRes = await sendMsg(MSG.TOGGLE_VIDEO_PLAYLIST, {
          playlistId: res.result.id,
          video: activeVideo
        });
        if (toggleRes.ok) latestState = toggleRes.state;
      }
      inlineMode = null;
      applyStateUpdate({ state: latestState });
      showToast(`Created playlist "${title}"${saveNow ? " & saved video" : ""}`);
    });

    slot.querySelector("#open-manager-btn")?.addEventListener("click", () => {
      sendMsg(MSG.OPEN_MANAGER);
      closePicker();
    });

    slot.querySelector("#open-options-btn")?.addEventListener("click", () => {
      sendMsg(MSG.OPEN_OPTIONS);
      closePicker();
    });
  }

  function renderPicker() {
    if (!isOpen || !activeVideo || !shadowRoot) return;
    const state = ns.getState();
    const { escapeHtml, dom } = ns;

    shadowRoot.getElementById("backdrop").classList.add("open");
    const slot = shadowRoot.getElementById("popover-slot");
    const pos = computePopoverPosition(lastAnchorEl);
    const themeClass = dom.isDarkTheme() ? "dark" : "light";
    const groupsHtml = renderCategoryGroups(state);

    slot.innerHTML = `
      <div class="popover ${themeClass}" style="left:${pos.left}px;top:${pos.top}px;" role="dialog" aria-label="Save video to category">
        <div class="header">
          <img class="video-thumb" src="${escapeHtml(activeVideo.thumbnailUrl)}" alt="" />
          <div class="video-meta">
            <div class="video-title" title="${escapeHtml(activeVideo.title)}">${escapeHtml(activeVideo.title)}</div>
            <div class="video-sub">${escapeHtml(activeVideo.channelTitle || "YouTube Video")}</div>
          </div>
          <button type="button" class="close-btn" id="close-picker" title="Close">✕</button>
        </div>
        <div class="search-bar">
          <input class="input" id="picker-search" type="search" placeholder="Search categories or playlists..." value="${escapeHtml(searchQuery)}" />
        </div>
        <div class="body">
          ${groupsHtml || `<div class="empty-note">No matching categories or playlists.</div>`}
        </div>
        <div class="inline-creator">${renderInlineCreator(state)}</div>
        <div class="footer">
          <button type="button" class="link-btn" id="open-manager-btn">📂 Open Full Manager</button>
          <button type="button" class="link-btn" id="open-options-btn">⚙️ Settings</button>
        </div>
      </div>
    `;

    bindPickerEvents(slot);
  }

  async function openPicker(videoInfo, anchorEl) {
    activeVideo = videoInfo;
    lastAnchorEl = anchorEl;
    isOpen = true;
    inlineMode = null;
    searchQuery = "";

    ensureShadowHost();
    if (!ns.getState()) {
      const res = await ns.sendMsg(ns.MSG.GET_STATE);
      if (res.ok) ns.setState(res.state);
    }
    renderPicker();
  }

  function closePicker() {
    isOpen = false;
    inlineMode = null;
    if (!shadowRoot) return;
    shadowRoot.getElementById("backdrop").classList.remove("open");
    shadowRoot.getElementById("popover-slot").innerHTML = "";
  }

  ns.picker = {
    openPicker,
    closePicker,
    showToast,
    isPickerOpen: () => isOpen,
    refreshIfOpen: () => {
      if (isOpen) renderPicker();
    }
  };
})();
