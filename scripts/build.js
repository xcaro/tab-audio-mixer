import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { zipSync } from "fflate";

const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
const pkg = JSON.parse(await readFile("package.json", "utf8"));
if (manifest.manifest_version !== 3 || manifest.version !== pkg.version) {
  throw new Error("Expected Manifest V3 with the same version as package.json.");
}
if (manifest.host_permissions?.length) {
  throw new Error("Tab Audio Mixer does not need host permissions.");
}

const files = ["manifest.json", ...new Set([
  ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)
])];
for (const entry of await readdir("src", { recursive: true })) {
  if (/\.(html|css|js|svg)$/.test(entry)) files.push("src/" + entry.split(sep).join("/"));
}
for (const entry of [
  manifest.background.service_worker, manifest.action.default_popup, manifest.options_page,
  "src/offscreen/offscreen.html", "src/offscreen/offscreen.js"
]) {
  if (!files.includes(entry)) throw new Error(`Missing extension file: ${entry}`);
}

const entries = {};
for (const file of files.sort()) entries[file] = await readFile(file);
const unpacked = "dist/unpacked";
const archive = `dist/${pkg.name}-${pkg.version}.zip`;
await rm(unpacked, { recursive: true, force: true });
for (const [file, content] of Object.entries(entries)) {
  const output = join(unpacked, file);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, content);
}
await writeFile(archive, zipSync(entries, { mtime: new Date(2020, 0, 1) }));
console.log(`Built ${unpacked} and ${archive} (${files.length} files).`);
