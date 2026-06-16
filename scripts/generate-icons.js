#!/usr/bin/env node
// Generates icons/icon-{16,32,48,128}.png from icons/icon.svg
// Run: NODE_PATH=$(npm root -g) node scripts/generate-icons.js
import { readFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const svgPath = join(root, 'icons', 'icon.svg');
const outDir = join(root, 'icons');

mkdirSync(outDir, { recursive: true });

const sizes = [16, 32, 48, 128];
const svg = readFileSync(svgPath);

await Promise.all(
  sizes.map(size =>
    sharp(svg)
      .resize(size, size)
      .png()
      .toFile(join(outDir, `icon-${size}.png`))
      .then(() => console.log(`✓ icon-${size}.png`))
  )
);

console.log('Done.');
