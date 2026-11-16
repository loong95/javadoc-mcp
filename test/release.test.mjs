import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const packageJson = JSON.parse(
  await readFile(new URL('../package.json', import.meta.url), 'utf8')
);
const packageLock = JSON.parse(
  await readFile(new URL('../package-lock.json', import.meta.url), 'utf8')
);

test(`release metadata stays aligned for version ${packageJson.version}`, async () => {
  const changelog = await readFile(
    new URL('../CHANGELOG.md', import.meta.url),
    'utf8'
  );
  const latestHeading = changelog.match(/^## (\S+)/m);

  assert.equal(packageLock.version, packageJson.version);
  assert.equal(packageLock.packages[''].version, packageJson.version);

  assert.ok(latestHeading, 'CHANGELOG should contain at least one version heading');
  assert.equal(
    latestHeading[1],
    packageJson.version,
    'the newest CHANGELOG entry should describe the version being released'
  );
});
