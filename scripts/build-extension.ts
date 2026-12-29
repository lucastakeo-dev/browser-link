import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const source = new URL('../extension/', import.meta.url);
const destination = new URL('../dist/extension/', import.meta.url);
await rm(destination, { recursive: true, force: true });
execFileSync(process.execPath, [
  fileURLToPath(new URL('../node_modules/typescript/bin/tsc', import.meta.url)),
  '-p', fileURLToPath(new URL('../tsconfig.build.json', import.meta.url)),
], { stdio: 'inherit' });
await mkdir(destination, { recursive: true });
for (const filename of ['manifest.json', 'options.html', 'options.css']) {
  await copyFile(new URL(filename, source), new URL(filename, destination));
}
const generated = await readdir(destination);
if (!generated.includes('background.js') || !generated.includes('options.js')) {
  throw new Error('TypeScript output missing. Run npm run build.');
}
process.stdout.write(`Extension built at ${fileURLToPath(destination)}\n`);
