import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('..', import.meta.url));
export function applySiteMeta(html, { clientId = '', apiKey = '' } = {}) {
  const trimmedClientId = String(clientId ?? '').trim();
  const trimmedApiKey = String(apiKey ?? '').trim();
  let updated = html;
  if (trimmedClientId) {
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(trimmedClientId)) {
      throw new Error(`Invalid GOOGLE_DRIVE_CLIENT_ID: expected "...apps.googleusercontent.com", got "${trimmedClientId}"`);
    }
    const clientTagRe = /<meta\s+name="google-drive-client-id"\s+content="[^"]*"\s*\/?>/;
    if (!clientTagRe.test(updated)) {
      throw new Error('Missing <meta name="google-drive-client-id" content="..."> tag in app.html');
    }
    updated = updated.replace(clientTagRe, `<meta name="google-drive-client-id" content="${trimmedClientId}" />`);
  }
  if (trimmedApiKey) {
    if (!/^[\w-]+$/.test(trimmedApiKey)) {
      throw new Error('Invalid GOOGLE_DRIVE_API_KEY: expected alphanumeric, underscore, or hyphen characters only');
    }
    const apiKeyTagRe = /<meta\s+name="google-drive-api-key"\s+content="[^"]*"\s*\/?>/;
    if (!apiKeyTagRe.test(updated)) {
      throw new Error('Missing <meta name="google-drive-api-key" content="..."> tag in app.html');
    }
    updated = updated.replace(apiKeyTagRe, `<meta name="google-drive-api-key" content="${trimmedApiKey}" />`);
  }
  return updated;
}

export async function buildSite(outDir, env = process.env) {
  const out = path.resolve(outDir || process.argv[2] || path.join(root, 'apps/desktop/reader'));
  const appPath = path.join(out, 'app.html');
  const built = await readFile(appPath).then(() => true, () => false);
  if (!built) await rename(path.join(out, 'index.html'), appPath);
  const appHtml = await readFile(appPath, 'utf8');
  const nextAppHtml = applySiteMeta(appHtml, {
    clientId: (env.GOOGLE_DRIVE_CLIENT_ID || '').trim(),
    apiKey: (env.GOOGLE_DRIVE_API_KEY || '').trim(),
  });
  if (nextAppHtml !== appHtml) await writeFile(appPath, nextAppHtml);
  const tabs = (await readFile(path.join(root, 'apps/reader/tabs.html'), 'utf8')).replace('content="./index.html"', 'content="./app.html"');
  await writeFile(path.join(out, 'index.html'), tabs);
  const precache = JSON.parse(await readFile(path.join(out, 'precache.json'), 'utf8'));
  for (const name of ['index.html', 'app.html']) {
    precache.files[name] = createHash('sha256').update(await readFile(path.join(out, name))).digest('hex').slice(0, 16);
    if (!precache.shell.includes(name)) precache.shell.push(name);
  }
  await writeFile(path.join(out, 'precache.json'), JSON.stringify(precache) + '\n');
  console.log(`Website built in ${path.relative(root, out) || '.'}: tabs at index.html.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildSite();
}
