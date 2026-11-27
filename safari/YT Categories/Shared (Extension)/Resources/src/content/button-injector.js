/**
 * Injects and updates Category/Playlist save buttons on YouTube Watch pages,
 * Shorts, and video thumbnail cards across feeds and search results.
 */

(() => {
  const ns = (globalThis.YTCat = globalThis.YTCat || {});

  let scanScheduled = false;

  const WATCH_ACTION_BAR_SELECTORS = [
    "ytd-watch-metadata #actions ytd-menu-renderer",
    "#above-the-fold #actions ytd-menu-renderer",
    "ytd-watch-metadata #actions-inner",
    "ytd-watch-metadata #actions",
    "#above-the-fold #actions",
    "ytd-video-primary-info-renderer #menu-container",
    "ytm-slim-video-action-bar-renderer"
  ];

  const SHORTS_ACTION_BAR_SELECTORS = [
    "ytd-reel-video-renderer[is-active] #actions",
    "reel-action-bar-view-model",
    "#shorts-player #actions"
  ];

  function updateWatchButtonAppearance(btn, videoId) {
    if (!btn) return;
    const count = ns.getSavedPlaylistCount(videoId);
    btn.dataset.ytcatVideoId = videoId || "";
    btn.classList.toggle("ytcat-is-saved", count > 0);
    const labelSpan = btn.querySelector(".ytcat-watch-label");
    const badgeSpan = btn.querySelector(".ytcat-watch-badge");
    if (count > 0) {
      if (labelSpan) labelSpan.textContent = "Saved";
      if (badgeSpan) {
        badgeSpan.textContent = String(count);
        badgeSpan.style.display = "inline-flex";
      }
    } else {
      if (labelSpan) labelSpan.textContent = "Add to Category";
      if (badgeSpan) badgeSpan.style.display = "none";
    }
  }

  function updateCardButtonAppearance(btn, videoId) {
    if (!btn) return;
    const count = ns.getSavedPlaylistCount(videoId);
    btn.dataset.ytcatVideoId = videoId;
    btn.classList.toggle("ytcat-is-saved", count > 0);
    const label = btn.querySelector(".ytcat-card-label");
    if (label) {
      label.textContent = count > 0 ? `Saved (${count})` : "Add to Category";
    }
    btn.title =
      count > 0
        ? `Saved in ${count} playlist(s) — click to edit`
        : "Add video to category or playlist";
  }

  function createWatchPillButton(id, className) {
    const btn = document.createElement("button");
    btn.id = id;
    btn.type = "button";
    btn.className = className;
    btn.innerHTML = `${ns.folderPlusSvg()}<span class="ytcat-watch-label">Add to Category</span><span class="ytcat-watch-badge" style="display:none">0</span>`;
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const currentInfo = ns.dom.getWatchPageVideoInfo();
      if (currentInfo) ns.picker.openPicker(currentInfo, btn);
    });
    return btn;
  }

  function removeWatchButtons() {
    document.getElementById("ytcat-watch-action-btn")?.remove();
    document.getElementById("ytcat-floating-watch-btn")?.remove();
    document.getElementById("ytcat-shorts-action-btn")?.remove();
  }

  function injectWatchButton() {
    const { dom, getState } = ns;
    if (getState()?.settings?.showWatchButton === false) {
      removeWatchButtons();
      return;
    }

    const existing = document.getElementById("ytcat-watch-action-btn");
    const existingFloating = document.getElementById("ytcat-floating-watch-btn");

    if (location.pathname === "/watch") {
      const videoInfo = dom.getWatchPageVideoInfo();
      if (!videoInfo) return;

      const menuRenderer = dom.findFirstVisible(WATCH_ACTION_BAR_SELECTORS);
      if (menuRenderer) {
        existingFloating?.remove();
        const rawAnchor =
          menuRenderer.querySelector("#top-level-buttons-computed") ||
          menuRenderer.querySelector("#flexible-item-buttons");
        const anchorTarget = dom.isElementVisible(rawAnchor) ? rawAnchor : null;

        const btn = existing || createWatchPillButton("ytcat-watch-action-btn", "ytcat-watch-btn");
        if (anchorTarget?.parentNode) {
          if (btn.parentNode !== anchorTarget.parentNode || btn.previousElementSibling !== anchorTarget) {
            anchorTarget.parentNode.insertBefore(btn, anchorTarget.nextSibling);
          }
        } else if (!menuRenderer.contains(btn)) {
          menuRenderer.appendChild(btn);
        }
        updateWatchButtonAppearance(btn, videoInfo.id);
      } else {
        existing?.remove();
        let fBtn = existingFloating;
        if (!fBtn) {
          fBtn = createWatchPillButton("ytcat-floating-watch-btn", "ytcat-floating-watch-btn");
          document.body?.appendChild(fBtn);
        }
        updateWatchButtonAppearance(fBtn, videoInfo.id);
      }
    } else {
      existing?.remove();
      existingFloating?.remove();
    }

    injectShortsButton();
  }

  function injectShortsButton() {
    const { dom, picker, getSavedPlaylistCount } = ns;
    const existingShorts = document.getElementById("ytcat-shorts-action-btn");

    if (!location.pathname.startsWith("/shorts/")) {
      existingShorts?.remove();
      return;
    }

    const videoInfo = dom.getWatchPageVideoInfo();
    const shortsActions = dom.findFirstVisible(SHORTS_ACTION_BAR_SELECTORS);
    if (!videoInfo || !shortsActions) return;

    let sBtn = existingShorts;
    if (!sBtn || !shortsActions.contains(sBtn)) {
      existingShorts?.remove();
      sBtn = document.createElement("button");
      sBtn.id = "ytcat-shorts-action-btn";
      sBtn.type = "button";
      sBtn.className = "ytcat-shorts-btn";
      sBtn.innerHTML = `<div class="ytcat-shorts-circle">${ns.folderPlusSvg()}</div><span class="ytcat-shorts-label">Category</span>`;
      sBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const currentInfo = dom.getWatchPageVideoInfo();
        if (currentInfo) picker.openPicker(currentInfo, sBtn);
      });
      shortsActions.appendChild(sBtn);
    }

    const count = getSavedPlaylistCount(videoInfo.id);
    sBtn.classList.toggle("ytcat-is-saved", count > 0);
    const lbl = sBtn.querySelector(".ytcat-shorts-label");
    if (lbl) lbl.textContent = count > 0 ? `Saved (${count})` : "Category";
  }

  function injectCardButtons() {
    const { dom, picker, getState, CARD_SELECTORS } = ns;
    if (getState()?.settings?.showCardButton === false) {
      document.querySelectorAll(".ytcat-card-btn").forEach((b) => b.remove());
      return;
    }

    const cards = document.querySelectorAll(CARD_SELECTORS);
    for (const card of cards) {
      if (card.parentElement?.closest(CARD_SELECTORS)) continue;

      const info = dom.extractCardVideoInfo(card);
      const thumbHost = dom.findCardThumbnailHost(card);
      if (!info || !thumbHost) {
        card.querySelector(".ytcat-card-btn")?.remove();
        continue;
      }

      const rect = thumbHost.getBoundingClientRect();
      if (rect.width > 0 && rect.width < 90) continue;

      thumbHost.classList.add("ytcat-thumb-anchor");

      let btn = thumbHost.querySelector(":scope > .ytcat-card-btn");
      if (!btn) {
        btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ytcat-card-btn";
        btn.innerHTML = `${ns.folderPlusSvg()}<span class="ytcat-card-label">Add to Category</span>`;

        const stopEvent = (e) => {
          e.preventDefault();
          e.stopPropagation();
        };
        btn.addEventListener("pointerdown", stopEvent);
        btn.addEventListener("mousedown", stopEvent);
        btn.addEventListener("mouseup", stopEvent);
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          picker.openPicker(dom.extractCardVideoInfo(card) || info, btn);
        });

        thumbHost.appendChild(btn);
      }

      updateCardButtonAppearance(btn, info.id);
    }
  }

  function refreshAllInjectedButtons() {
    injectWatchButton();
    injectCardButtons();
  }

  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    requestAnimationFrame(() => {
      scanScheduled = false;
      refreshAllInjectedButtons();
    });
  }

  ns.injector = {
    refreshAllInjectedButtons,
    scheduleScan
  };
})();
