import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const source = html.match(/<script id="standalone-loader">([\s\S]*?)<\/script>/)?.[1];
if (!source) throw new Error('Standalone loader not found');

function boot(local = false) {
  const styles = [];
  const scripts = [];
  const root = { innerHTML: '' };
  const window = { location: { href: 'https://example.org/index.html' } };
  if (local) window.__LMS_CHATS_LOCAL_APP__ = true;
  const document = {
    head: { appendChild: element => styles.push(element) },
    body: { appendChild: element => scripts.push(element) },
    createElement: () => ({ remove() { this.removed = true; } }),
    getElementById: () => root,
  };
  runInNewContext(source, { window, document, URL });
  return { window, styles, scripts, root };
}

test('a single HTML file loads the full browser entry from the supplied GitHub repository', () => {
  const app = boot();
  assert.equal(app.styles[0].href, 'https://cdn.jsdelivr.net/gh/brooksch123/lmschats@main/standalone/app.css');
  app.styles[0].onload();
  assert.equal(app.scripts[0].src, 'https://cdn.jsdelivr.net/gh/brooksch123/lmschats@main/standalone/app.js');
  assert.equal(app.window.__LMS_CHATS_STANDALONE__, true);
});

test('a full Vite project does not load or mount another copy through jsDelivr', () => {
  const app = boot(true);
  assert.equal(app.styles.length, 0);
  assert.equal(app.scripts.length, 0);
  assert.equal(app.window.__LMS_CHATS_STANDALONE__, undefined);
});

test('a full static upload falls back to its local browser files when the CDN is unavailable', () => {
  const app = boot();
  app.styles[0].onload();
  app.scripts[0].onerror();
  assert.equal(app.styles[1].href, 'https://example.org/standalone/app.css');
  app.styles[1].onload();
  assert.equal(app.scripts[1].src, 'https://example.org/standalone/app.js');
  assert.equal(app.styles[0].removed, true);
});

test('a missing CDN stylesheet triggers local fallback before running the app', () => {
  const app = boot();
  app.styles[0].onerror();
  assert.equal(app.styles[1].href, 'https://example.org/standalone/app.css');
  assert.equal(app.scripts.length, 0);
});

test('a failed local fallback terminates rather than retrying forever', () => {
  const app = boot();
  app.styles[0].onerror();
  app.styles[1].onerror();
  assert.equal(app.styles.length, 2);
  assert.equal(app.scripts.length, 0);
});