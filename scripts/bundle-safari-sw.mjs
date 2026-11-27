#!/usr/bin/env node
/**
 * Builds a Safari-compatible classic MV3 background service worker and manifest
 * inside a staging directory, removing `"type": "module"` and `"open_in_tab"`
 * keys that Safari's web-extension-converter flags as unsupported.
 */

import fs from "node:fs";
import path from "node:path";

const [rootDir, stageDir] = process.argv.slice(2);
if (!rootDir || !stageDir) {
  console.error("Usage: bundle-safari-sw.mjs <rootDir> <stageDir>");
  process.exit(1);
}

const SW_MODULES_IN_ORDER = [
  "src/shared/video-utils.js",
  "src/shared/constants.js",
  "src/shared/browser-api.js",
  "src/shared/storage.js",
  "src/background/state-presenter.js",
  "src/background/handlers.js",
  "src/background/service-worker.js"
];

function stripEsModuleSyntax(source) {
  return source
    .replace(/^import\s+\{[\s\S]*?\}\s+from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^import\s+[^;]+;\s*$/gm, "")
    .replace(/^export\s+\{[\s\S]*?\}\s*(?:from\s+["'][^"']+["'])?;?\s*$/gm, "")
    .replace(/^export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, "");
}

const chunks = SW_MODULES_IN_ORDER.map((rel) => {
  const abs = path.join(rootDir, rel);
  const raw = fs.readFileSync(abs, "utf8");
  return `// ---- ${rel} ----\n${stripEsModuleSyntax(raw).trim()}`;
});

const bundledServiceWorker = `/**
 * Safari classic MV3 Service Worker bundle (auto-generated from src/shared & src/background).
 */
(() => {
"use strict";

${chunks.join("\n\n")}
})();
`;

const targetSwPath = path.join(stageDir, "src/background/service-worker.js");
fs.mkdirSync(path.dirname(targetSwPath), { recursive: true });
fs.writeFileSync(targetSwPath, bundledServiceWorker, "utf8");

// Remove ES-module-only background helper files from staged background dir (now bundled in service-worker.js)
for (const unused of ["src/background/handlers.js", "src/background/state-presenter.js"]) {
  const p = path.join(stageDir, unused);
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

// Adjust staged manifest.json for Safari compatibility
const manifestPath = path.join(stageDir, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (manifest.background && "type" in manifest.background) {
  delete manifest.background.type;
}
if (manifest.options_ui && "open_in_tab" in manifest.options_ui) {
  delete manifest.options_ui.open_in_tab;
}
fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
