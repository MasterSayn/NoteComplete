import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applySiteMeta, buildSite } from './build_site.mjs';

const SAMPLE_HTML = `<!doctype html>
<html>
  <head>
    <meta name="google-drive-client-id" content="" />
    <meta name="google-drive-api-key" content="" />
  </head>
  <body></body>
</html>
`;

const sha16 = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16);

async function makeFixtureDir() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'notecomplete-site-'));
  await writeFile(path.join(dir, 'index.html'), SAMPLE_HTML, 'utf8');
  await writeFile(path.join(dir, 'precache.json'), JSON.stringify({ files: {}, shell: [] }) + '\n', 'utf8');
  return dir;
}

test('buildSite without Drive env vars moves index.html to app.html, writes tabs.html, and hashes both', async () => {
  const dir = await makeFixtureDir();
  try {
    await buildSite(dir, {});
    const appHtml = await readFile(path.join(dir, 'app.html'), 'utf8');
    const indexHtml = await readFile(path.join(dir, 'index.html'), 'utf8');
    const precache = JSON.parse(await readFile(path.join(dir, 'precache.json'), 'utf8'));

    assert.match(appHtml, /<meta name="google-drive-client-id" content="" \/>/);
    assert.match(appHtml, /<meta name="google-drive-api-key" content="" \/>/);
    assert.match(indexHtml, /<meta name="notecomplete-reader" content="\.\/app\.html" \/>/);
    assert.equal(precache.files['app.html'], sha16(Buffer.from(appHtml)));
    assert.equal(precache.files['index.html'], sha16(Buffer.from(indexHtml)));
    assert.ok(precache.shell.includes('app.html'));
    assert.ok(precache.shell.includes('index.html'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildSite injects GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_API_KEY and updates idempotently', async () => {
  const dir = await makeFixtureDir();
  try {
    await buildSite(dir, {
      GOOGLE_DRIVE_CLIENT_ID: ' 123456-abc_def.apps.googleusercontent.com ',
      GOOGLE_DRIVE_API_KEY: ' AIzaSyTestKey_123 ',
    });
    const firstAppHtml = await readFile(path.join(dir, 'app.html'), 'utf8');
    const firstPrecache = JSON.parse(await readFile(path.join(dir, 'precache.json'), 'utf8'));

    assert.match(firstAppHtml, /<meta name="google-drive-client-id" content="123456-abc_def\.apps\.googleusercontent\.com" \/>/);
    assert.match(firstAppHtml, /<meta name="google-drive-api-key" content="AIzaSyTestKey_123" \/>/);
    assert.equal(firstPrecache.files['app.html'], sha16(Buffer.from(firstAppHtml)));

    await buildSite(dir, {
      GOOGLE_DRIVE_CLIENT_ID: '999999-xyz.apps.googleusercontent.com',
      GOOGLE_DRIVE_API_KEY: 'AIzaSyTestKey_123',
    });
    const secondAppHtml = await readFile(path.join(dir, 'app.html'), 'utf8');
    const secondPrecache = JSON.parse(await readFile(path.join(dir, 'precache.json'), 'utf8'));

    assert.match(secondAppHtml, /<meta name="google-drive-client-id" content="999999-xyz\.apps\.googleusercontent\.com" \/>/);
    assert.doesNotMatch(secondAppHtml, /123456-abc_def/);
    assert.equal(secondPrecache.files['app.html'], sha16(Buffer.from(secondAppHtml)));
    assert.notEqual(secondPrecache.files['app.html'], firstPrecache.files['app.html']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('applySiteMeta rejects invalid client IDs, invalid API keys, and missing meta tags', () => {
  assert.throws(() => applySiteMeta(SAMPLE_HTML, { clientId: 'bad-id' }), /Invalid GOOGLE_DRIVE_CLIENT_ID/);
  assert.throws(() => applySiteMeta(SAMPLE_HTML, { clientId: '" onclick="x"' }), /Invalid GOOGLE_DRIVE_CLIENT_ID/);
  assert.throws(() => applySiteMeta(SAMPLE_HTML, { apiKey: 'bad"key' }), /Invalid GOOGLE_DRIVE_API_KEY/);
  assert.throws(
    () => applySiteMeta('<html></html>', { clientId: '123456-abc.apps.googleusercontent.com' }),
    /Missing <meta name="google-drive-client-id"/,
  );
  assert.throws(
    () => applySiteMeta('<html></html>', { apiKey: 'AIzaSyTestKey_123' }),
    /Missing <meta name="google-drive-api-key"/,
  );
});
