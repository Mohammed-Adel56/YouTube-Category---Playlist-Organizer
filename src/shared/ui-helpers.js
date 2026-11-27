/**
 * Shared UI helpers for extension pages (Popup, Manager, Options).
 */

/**
 * Sends a structured message to the MV3 background service worker.
 * @param {string} type
 * @param {object} [payload]
 * @returns {Promise<{ ok: boolean, error?: string, [key: string]: any }>}
 */
export function sendMsg(type, payload = {}) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type, payload }, (res) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(res || { ok: false, error: "No response from extension background." });
    });
  });
}

/**
 * Escapes untrusted strings before rendering into HTML templates.
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Triggers a JSON file download in browser extension views.
 * @param {string} filename
 * @param {unknown} data
 */
export function downloadJsonFile(filename, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Parses a JSON File object selected from a file input.
 * @param {File} file
 * @returns {Promise<any>}
 */
export async function readJsonFile(file) {
  const text = await file.text();
  return JSON.parse(text);
}
