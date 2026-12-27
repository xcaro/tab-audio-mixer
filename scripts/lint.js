import { readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join } from "node:path";

const roots = ["src", "tests", "scripts"];
const files = [];

for (const root of roots) {
  await collectJavaScript(root, files);
}

for (const file of files) {
  await check(file);
}

async function collectJavaScript(path, output) {
  const entries = await readdir(path, { withFileTypes: true });
  for (const entry of entries) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) {
      await collectJavaScript(child, output);
    } else if (entry.isFile() && (entry.name.endsWith(".js") || entry.name.endsWith(".mjs"))) {
      output.push(child);
    }
  }
}

function check(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--check", file], { stdio: "inherit" });
    child.on("exit", code => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Syntax check failed for ${file}`));
      }
    });
  });
}
