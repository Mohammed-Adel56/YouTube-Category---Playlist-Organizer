/**
 * Shared UI helpers for extension pages (Popup, Manager, Options).
 */

import { getExtensionApi, sendRuntimeMessage } from "./browser-api.js";

/**
 * Sends a structured message to the extension background service worker.
 * @param {string} type
 * @param {object} [payload]
 * @returns {Promise<{ ok: boolean, error?: string, [key: string]: any }>}
 */
export function sendMsg(type, payload = {}) {
  return sendRuntimeMessage({ type, payload });
}

/**
 * Opens a URL in a new browser tab (works in Chrome and Safari).
 * @param {string} url
 */
export function openTab(url) {
  const api = getExtensionApi();
  return api.tabs.create({ url });
}

/**
 * Queries active tab metadata safely across Chrome and Safari.
 * @returns {Promise<any|null>}
 */
export async function getActiveTab() {
  const api = getExtensionApi();
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  return tabs?.[0] || null;
}

/**
 * Subscribes to background state update broadcasts.
 * @param {string} msgType
 * @param {Function} callback
 */
export function subscribeToStateUpdates(msgType, callback) {
  const api = getExtensionApi();
  api?.runtime?.onMessage?.addListener((message) => {
    if (message?.type === msgType && message.state) {
      callback(message.state);
    }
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
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
