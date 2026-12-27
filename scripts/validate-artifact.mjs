import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const workerPath = resolve(projectRoot, "dist/server/index.js");
const source = await readFile(workerPath, "utf8");

// A data URL forces ESM parsing even though the generated output has no package.json.
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const workerModule = await import(moduleUrl);
assert.equal(
  typeof workerModule.default?.fetch,
  "function",
  `${pathToFileURL(workerPath)} must export default.fetch`,
);

console.log("Artifact is valid ESM and exports default.fetch");

const {version} = JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8'));
await Promise.all(['/', '/classic'].map(async path => {
  const response = await workerModule.default.fetch(new Request('https://tracker.invalid' + path));
  assert.equal(response.status, 200);
  const html = await response.text();
  const label = path === '/' ? /class="appVersion"[^>]*>v([0-9.]+)</ : /Automatic future-vehicle discovery · v([0-9.]+)</;
  assert.equal(html.match(label)?.[1], version, 'Wrong version label on ' + path);
}));
console.log('Flight console and classic tracker both show v' + version);
