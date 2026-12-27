import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const pkg = new URL('package.json', root);
const marker = '__APP_VERSION__';

export function releaseVersion(previous, requested, changed) {
  const parse = value => {
    if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value))
      throw Error('Expected a major.minor.patch release number');
    return value.split('.').map(Number);
  };
  const base = parse(previous), next = parse(requested);
  const part = next.findIndex((n, i) => n !== base[i]);
  if (part >= 0 && next[part] < base[part]) throw Error('Release number cannot go backwards');
  if (changed && part < 0) next[2]++;
  return next.join('.');
}

export async function stampRelease(template) {
  if (template.split(marker).length !== 3) throw Error('Both tracker views need a version label');
  const manifest = JSON.parse(await readFile(pkg, 'utf8'));
  // A source snapshot always builds under the version in package.json.
  // Publishing does not depend on the hosted project's Git history.
  const version = releaseVersion(manifest.version, manifest.version, false);
  console.log('Starship Fleet Tracker v' + version);
  return template.replaceAll(marker, version);
}
