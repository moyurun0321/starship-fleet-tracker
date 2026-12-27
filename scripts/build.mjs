// Build a standalone worker from the public sources.
import { mkdir, copyFile, cp } from 'node:fs/promises';
await import('./generate-worker.mjs');
await mkdir('dist/server', {recursive:true});
await copyFile('worker/index.js', 'dist/server/index.js');
await cp('drizzle', 'dist/drizzle', {recursive:true});
