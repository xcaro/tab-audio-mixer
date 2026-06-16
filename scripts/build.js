import { access, readFile } from "node:fs/promises";

const requiredFiles = [
  "manifest.json",
  "src/background/service-worker.js",
  "src/offscreen/offscreen.html",
  "src/offscreen/offscreen.js",
  "src/popup/popup.html",
  "icons/icon-16.png",
  "icons/icon-32.png",
  "icons/icon-48.png",
  "icons/icon-128.png",
  "src/options/options.html"
];

const manifest = JSON.parse(await readFile("manifest.json", "utf8"));

if (manifest.manifest_version !== 3) {
  throw new Error("manifest.json must use Manifest V3.");
}

if (manifest.host_permissions) {
  throw new Error("Phase 0 must not request broad host permissions.");
}

for (const file of requiredFiles) {
  await access(file);
}

console.log("Build check passed.");
