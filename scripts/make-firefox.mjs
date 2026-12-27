// Writes the Firefox copy of the extension to dist/firefox.
//   npm run build:firefox
// Chrome, Edge and Brave run the background as a service worker and report an error for Firefox's
// "scripts" key; Firefox has no extension service workers. So only the manifest differs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function makeFirefox(target = path.join(root, 'dist', 'firefox'), source = path.join(root, 'extension')) {
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(source, target, { recursive: true, filter: (file) => path.basename(file) !== '_metadata' });
  const file = path.join(target, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.background = { scripts: [manifest.background.service_worker], type: 'module' };
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
  return target;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log('Firefox copy written to ' + makeFirefox());
