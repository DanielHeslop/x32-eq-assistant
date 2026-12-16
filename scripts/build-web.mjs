// Copies the web app into www/ for the Android build (GitHub Pages serves the repo root directly).
import { cpSync, rmSync, mkdirSync } from 'node:fs';
rmSync('www', { recursive: true, force: true });
mkdirSync('www');
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', 'css', 'js', 'icons']) cpSync(f, `www/${f}`, { recursive: true });
console.log('Web app copied to www/');
