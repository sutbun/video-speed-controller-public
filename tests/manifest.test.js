const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

const expectedHosts = [
  'https://tver.jp/*',
  'https://www.youtube.com/*',
  'https://www.netflix.com/*',
  'https://abema.tv/*',
  'https://www.bilibili.com/*',
  'https://bilibili.com/*',
  'https://player.bilibili.com/*',
];

test('manifest is MV3 and requests only storage', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage']);
});

test('host access is restricted to the five supported sites', () => {
  assert.deepEqual(manifest.host_permissions, expectedHosts);
});

test('content scripts cover all five supported sites', () => {
  const matches = manifest.content_scripts.flatMap((group) => group.matches || []);

  for (const host of expectedHosts) {
    assert.ok(matches.includes(host), `Missing content-script match: ${host}`);
  }
});

test('every declared content script and stylesheet exists', () => {
  for (const group of manifest.content_scripts) {
    for (const file of [...(group.js || []), ...(group.css || [])]) {
      assert.ok(fs.existsSync(path.join(root, file)), `Missing content asset: ${file}`);
    }

    assert.ok(
      group.matches.every((match) => manifest.host_permissions.includes(match)),
      'Content-script match must be covered by the explicit host allowlist'
    );
  }
});

test('popup and icons referenced by the manifest exist', () => {
  assert.ok(fs.existsSync(path.join(root, manifest.action.default_popup)));

  for (const file of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(root, file)), `Missing icon: ${file}`);
  }
});
