// Puts the RelayMail server, its web page and a copy of Node into src-tauri/server, from where they go into the app.
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, cpSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';

const root = resolve(import.meta.dirname, '../../..');
const target = join(root, 'apps/desktop/src-tauri/server');
const pnpm = (...args) => execFileSync('pnpm', args, { cwd: root, stdio: 'inherit' });

pnpm('--filter', '@relaymail/web', 'build');
pnpm('--filter', '@relaymail/api', 'build:app');

for (const name of readdirSync(target)) {
  if (name !== '.gitkeep') rmSync(join(target, name), { recursive: true });
}
cpSync(join(root, 'apps/api/dist-app'), target, { recursive: true });
cpSync(join(root, 'apps/web/dist'), join(target, 'web'), { recursive: true });

const node = join(target, 'node');
copyFileSync(process.execPath, node);
chmodSync(node, 0o755);
try {
  execFileSync(node, ['--version'], { stdio: 'pipe' });
} catch {
  throw new Error(
    `${process.execPath} only runs from its own folder, as Node from Homebrew does. ` +
      'Build the app with Node from https://nodejs.org or from nvm.',
  );
}
