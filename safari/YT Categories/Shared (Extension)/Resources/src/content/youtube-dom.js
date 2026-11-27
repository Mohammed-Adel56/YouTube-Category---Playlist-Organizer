/**
 * YouTube DOM & URL extractors for watch pages, Shorts, and video cards.
 */

(() => {
  const ns = (globalThis.YTCat = globalThis.YTCat || {});

  function extractVideoId(inputUrl) {
    if (!inputUrl || typeof inputUrl !== "string") return null;
    try {
      const url = new URL(inputUrl, "https://www.youtube.com");
      const host = url.hostname.replace(/^www\./, "").replace(/^m\./, "");
      if (host === "youtu.be") {
        const id = url.pathname.split("/").filter(Boolean)[0];
        return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
      }
      if (host === "youtube.com" || host === "youtube-nocookie.com") {
        const v = url.searchParams.get("v");
        if (v && /^[A-Za-z0-9_-]{6,20}$/.test(v)) return v;
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts.length >= 2 && ["shorts", "live", "embed", "v"].includes(parts[0])) {
          return /^[A-Za-z0-9_-]{6,20}$/.test(parts[1]) ? parts[1] : null;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function isDarkTheme() {
    return (
      document.documentElement.hasAttribute("dark") ||
      document.body?.hasAttribute("dark") ||
      false
    );
  }

  function isElementVisible(node) {
    return Boolean(
      node && (node.offsetWidth > 0 || node.offsetHeight > 0 || node.getClientRects().length > 0)
    );
  }

  function findFirstVisible(selectors) {
    for (const sel of selectors) {
      const nodes = document.querySelectorAll(sel);
      for (const node of nodes) {
        if (isElementVisible(node)) return node;
      }
    }
    return null;
  }

  function getWatchPageVideoInfo() {
    const videoId = extractVideoId(location.href);
    if (!videoId) return null;

    const titleEl =
      document.querySelector("ytd-watch-metadata h1 yt-formatted-string") ||
      document.querySelector("ytd-watch-metadata #title h1") ||
      document.querySelector("ytd-reel-video-renderer[is-active] h2") ||
      document.querySelector("ytm-slim-video-information-renderer h2") ||
      document.querySelector("h1.title");
    const channelEl =
      document.querySelector("ytd-watch-metadata ytd-channel-name a") ||
      document.querySelector("ytd-watch-metadata #channel-name a") ||
      document.querySelector("ytd-reel-video-renderer[is-active] ytd-channel-name a") ||
      document.querySelector("ytm-slim-owner-renderer .slim-owner-channel-name");

    const title =
      titleEl?.textContent?.trim() ||
      document.title.replace(/\s*-\s*YouTube$/, "").trim() ||
      `YouTube Video (${videoId})`;

    return {
      id: videoId,
      title,
      channelTitle: channelEl?.textContent?.trim() || "",
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`
    };
  }

  function extractCardVideoInfo(card) {
    const link =
      card.querySelector('a#thumbnail[href]') ||
      card.querySelector('a.yt-lockup-view-model__content-image[href]') ||
      card.querySelector('a[href*="/watch?v="]') ||
      card.querySelector('a[href*="/shorts/"]');
    if (!link) return null;

    const videoId = extractVideoId(link.getAttribute("href") || link.href);
    if (!videoId) return null;

    const titleEl =
      card.querySelector("#video-title") ||
      card.querySelector(".yt-lockup-metadata-view-model__title") ||
      card.querySelector("a#video-title-link") ||
      card.querySelector("h3 a") ||
      card.querySelector("h3");
    const channelEl =
      card.querySelector("ytd-channel-name a") ||
      card.querySelector("#channel-name #text") ||
      card.querySelector(".yt-content-metadata-view-model__metadata-text") ||
      card.querySelector(".ytm-badge-and-byline-item-byline");

    const title =
      titleEl?.getAttribute("title")?.trim() ||
      titleEl?.textContent?.trim() ||
      `YouTube Video (${videoId})`;

    return {
      id: videoId,
      title,
      channelTitle: channelEl?.textContent?.trim() || "",
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`
    };
  }

  function findCardThumbnailHost(card) {
    const ytdThumb = card.querySelector("ytd-thumbnail");
    if (ytdThumb) return ytdThumb;

    const ytmThumb = card.querySelector("ytm-thumbnail-cover");
    if (ytmThumb) return ytmThumb.parentElement || ytmThumb;

    const lockup = card.matches("yt-lockup-view-model, ytm-shorts-lockup-view-model")
      ? card
      : card.querySelector("yt-lockup-view-model, ytm-shorts-lockup-view-model");
    if (lockup) return lockup;

    const nonAnchorThumb = card.querySelector("yt-thumbnail-view-model");
    if (nonAnchorThumb && !nonAnchorThumb.closest("a")) {
      return nonAnchorThumb;
    }

    return card.querySelector("#thumbnail") || card.querySelector("yt-thumbnail-view-model");
  }

  ns.dom = {
    extractVideoId,
    isDarkTheme,
    isElementVisible,
    findFirstVisible,
    getWatchPageVideoInfo,
    extractCardVideoInfo,
    findCardThumbnailHost
  };
})();
