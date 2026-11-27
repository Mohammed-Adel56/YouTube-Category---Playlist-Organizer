/**
 * Manifest V3 Background Service Worker Entry Point.
 */

import { createStore } from "../shared/storage.js";
import { createMessageRouter } from "./handlers.js";

const store = createStore();
const handleMessage = createMessageRouter({ store });

chrome.runtime.onInstalled.addListener(async () => {
  await store.getState();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  handleMessage(message)
    .then((res) => sendResponse(res))
    .catch((err) => {
      sendResponse({
        ok: false,
        error: err?.message || "Unexpected extension error."
      });
    });
  return true;
});
