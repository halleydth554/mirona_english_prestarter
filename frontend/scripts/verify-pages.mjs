import { readdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import hosted from '../services/hosted-profile.json' with { type: 'json' };

const entries = ['index.html', 'auth.html', 'management.html'];
const allowed = /^(?:assets\/[a-z\d_.-]+\.(?:js|css|svg|png|webp|jpe?g|gif|avif|woff2?|ttf)|assets\/audio\/published\/(?:[a-z\d_-]+\/)*[a-z\d_.-]+\.(?:mp3|wav|ogg|m4a|webm)|licenses\/(?:Andika|Bricolage)-OFL\.txt)$/i;
const forbiddenText = /Demo learner|Mirona Learning Centre|lesson-demo-01|question-lab\.html|exercise-playground\.html|practice-lab\.html|assignment-lab-bank|assignment-lab-course|Practice diagnostics|fixture-learner-1|qa-contracts-v1|qa-listening-instruction|fixture-dev-audio|playground\.memory-cards|sb_secret_[A-Za-z\d_-]{12,}|ghp_[A-Za-z\d]{20,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|eyJ[A-Za-z\d_-]{15,}\.eyJ[A-Za-z\d_-]{15,}\.[A-Za-z\d_-]{15,}/;
const sampleMount = new URL(hosted.base, hosted.origin);

function hostedConfig(config) {
  const { environment, url, publishableKey, webOrigin } = config ?? {};
  const keys = ['environment', 'url', 'publishableKey', 'webOrigin'];
  if (Object.keys(config ?? {}).length !== keys.length || environment !== 'staging' ||
    typeof publishableKey !== 'string' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey) ||
    url !== hosted.url || webOrigin !== hosted.origin) {
    throw new Error('Invalid public Auth configuration for standalone staging.');
  }
  return config;
}

async function list(root, prefix = '') {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await list(root, name + '/'));
    else if (entry.isFile()) files.push(name);
    else throw new Error('Unsupported artifact entry type.');
  }
  return files;
}

export async function verifyPages(root, beta = true) {
  const files = new Set(await list(root));
  for (const entry of entries) if (!files.has(entry)) throw new Error('Missing Pages entry ' + entry);
  for (const file of files) {
    if (file === 'auth-config.json') {
      hostedConfig(JSON.parse(await readFile(join(root, file), 'utf8')));
      continue;
    }
    if (!entries.includes(file) && !allowed.test(file)) throw new Error('Unexpected file in the Pages artifact.');
    if (!/\.(?:html|js|css|svg)$/i.test(file)) continue;
    const text = await readFile(join(root, file), 'utf8');
    if (forbiddenText.test(text) || /alphabet-island\.v1|number-express\.v1|little-artist-studio\.v1|butterfly-garden\.v1|rainbow-safari\.v1|Milo stops by the river|studio-(?:scene\.|paint-\d|word-(?:blue|green))|Paint the practice moon blue|Magic Paintbrush|number-express-identify-q|station-[a-z\d_-]+\.svg|island-letter-[a-z]|Teacher review · Local preview/i.test(text) ||
      beta && /Alphabet Warm-up|alphabet-warmup|Continue as guest|v2:active-profile|qa-number-eleven/i.test(text))
      throw new Error('Preview data or a credential pattern in ' + file);
    if (!entries.includes(file)) continue;
    if (/<base\b/i.test(text)) throw new Error('Unexpected base element in ' + file);
    if (beta && file === 'index.html' && !text.includes('data-release="beta"')) throw new Error('Wrong Beta entrypoint.');
    for (const [, ref] of text.matchAll(/<(?:link|script)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)) {
      const url = new URL(ref, sampleMount);
      if (isAbsolute(ref) || /^[a-z][a-z\d+.-]*:/i.test(ref) || ref.includes('\\') ||
        url.origin !== sampleMount.origin || !url.pathname.startsWith(sampleMount.pathname) ||
        !files.has(decodeURIComponent(url.pathname.slice(sampleMount.pathname.length)))) {
        throw new Error('Invalid relative asset reference in ' + file);
      }
    }
  }
  return files.size;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const root = fileURLToPath(new URL('../dist/', import.meta.url));
  if (process.argv.includes('--configure-hosted')) {
    const config = hostedConfig(JSON.parse(process.env.MIRONA_HOSTED_AUTH_CONFIG ?? 'null'));
    await writeFile(join(root, 'auth-config.json'), JSON.stringify(config) + '\n', { flag: 'wx' });
  }
  const count = await verifyPages(root);
  console.log('Verified ' + count + ' files in frontend/dist for static hosting.');
}
