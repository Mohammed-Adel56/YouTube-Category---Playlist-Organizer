/**
 * Cross-browser WebExtension API wrapper supporting both Safari/Firefox (`browser.*`)
 * and Chrome/Chromium (`chrome.*`) without external polyfills.
 */

export function getExtensionApi() {
  return globalThis.browser ?? globalThis.chrome;
}

export function isPromiseBasedRuntime() {
  return Boolean(globalThis.browser?.runtime?.sendMessage);
}

/**
 * Sends a runtime message safely across Safari (`browser.*`) and Chrome (`chrome.*`).
 * @param {object} message
 * @param {object} [api]
 * @returns {Promise<any>}
 */
export function sendRuntimeMessage(message, api = getExtensionApi()) {
  if (!api?.runtime?.sendMessage) {
    return Promise.resolve({ ok: false, error: "Extension runtime unavailable." });
  }
  if (globalThis.browser?.runtime?.sendMessage) {
    return api.runtime.sendMessage(message).catch((err) => ({
      ok: false,
      error: err?.message || "Failed to reach extension background."
    }));
  }
  return new Promise((resolve) => {
    try {
      api.runtime.sendMessage(message, (res) => {
        if (api.runtime.lastError) {
          resolve({ ok: false, error: api.runtime.lastError.message });
          return;
        }
        resolve(res || { ok: false, error: "No response from extension background." });
      });
    } catch (err) {
      resolve({ ok: false, error: err?.message || "Extension context invalidated." });
    }
  });
}

/**
 * Registers an async background message listener using native Promise return on Safari/Firefox
 * and `return true; sendResponse(...)` on Chrome.
 * @param {Function} asyncHandler
 * @param {object} [api]
 */
export function registerRuntimeMessageListener(asyncHandler, api = getExtensionApi()) {
  if (!api?.runtime?.onMessage) return;

  if (globalThis.browser?.runtime?.onMessage) {
    api.runtime.onMessage.addListener((message, sender) =>
      Promise.resolve(asyncHandler(message, sender)).catch((err) => ({
        ok: false,
        error: err?.message || "Unexpected extension error."
      }))
    );
    return;
  }

  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    Promise.resolve(asyncHandler(message, sender))
      .then((res) => sendResponse(res))
      .catch((err) => {
        sendResponse({
          ok: false,
          error: err?.message || "Unexpected extension error."
        });
      });
    return true;
  });
}

/**
 * Opens the extension options page, falling back to a new tab if Safari/iOS omits openOptionsPage.
 * @param {string} [fallbackPage]
 * @param {object} [api]
 */
export async function openOptionsSafe(fallbackPage = "src/options/options.html", api = getExtensionApi()) {
  try {
    if (api?.runtime?.openOptionsPage) {
      await api.runtime.openOptionsPage();
      return;
    }
  } catch {
    // Fallback below for Safari/iOS when embedded options UI is unavailable
  }
  await api.tabs.create({ url: api.runtime.getURL(fallbackPage) });
}
