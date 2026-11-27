/**
 * Manifest V3 Background Service Worker Entry Point (Chrome + Safari).
 */

import { getExtensionApi, registerRuntimeMessageListener } from "../shared/browser-api.js";
import { createStore } from "../shared/storage.js";
import { createMessageRouter } from "./handlers.js";

const api = getExtensionApi();
const store = createStore();
const handleMessage = createMessageRouter({ store });

api?.runtime?.onInstalled?.addListener(async () => {
  await store.getState();
});

registerRuntimeMessageListener(handleMessage, api);
