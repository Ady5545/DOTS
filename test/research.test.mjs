import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createResearch, parseDiscussion, parseWikipedia, safeSourceURL, searchQuery, webReply } from '../public/research.js';
import { makeLocalModel } from '../local-model.mjs';
import { browserAPI } from '../public/browser-api.js';

test('extracts clean search intent and does not auto-search personal questions or drafting', () => {
  assert.equal(searchQuery('/search  Mars'), 'Mars');
  assert.equal(searchQuery('What is Saturn?', { automatic: true }), 'What is Saturn?');
  assert.equal(searchQuery('What is my address?', { automatic: true }), null);
  assert.equal(searchQuery('Write a private letter', { automatic: true }), null);
  assert.equal(searchQuery('/search'), '');
  assert.equal(searchQuery('Saturn', { explicit: true }), 'Saturn');
  assert.equal(safeSourceURL('javascript:alert(1)'), null);
  assert.equal(safeSourceURL('https://name:password@example.org'), null);
});

test('returns grounded sources when one lookup provider fails', async () => {
  const seen = [];
  const search = createResearch({ fetcher: async url => {
    seen.push(url.href);
    if (url.hostname === 'hn.algolia.com') return new Response('Unavailable', { status: 503 });
    return Response.json({ query: { pages: { a: {
      ns: 0, pageid: 123, index: 1, title: 'JavaScript', extract: 'JavaScript is a programming language.'
    } } } });
  } });
  const result = await search('What is JavaScript?');
  assert.equal(result.available, true);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].url, 'https://en.wikipedia.org/?curid=123');
  assert.match(webReply(result, 'What is JavaScript?'), /programming language/);
  assert.match(webReply(result, 'latest JavaScript news'), /don’t verify a live update/);
  assert.ok(seen.some(url => url.includes('gsrsearch=JavaScript')));
});

test('marks empty and unhealthy providers differently and treats results as text', async () => {
  assert.equal(parseDiscussion({ hits: [{ objectID: 'oops', title: 'Invalid' }] }).length, 0);
  const wiki = parseWikipedia({ query: { pages: { a: { ns: 0, pageid: 2, title: '<b>Title</b>', extract: 'One &amp; two' } } } });
  assert.equal(wiki[0].title, 'Title');
  assert.equal(wiki[0].snippet, 'One & two');
  const offline = await createResearch({ fetcher: async () => { throw Error('offline'); } })('Saturn');
  assert.match(webReply(offline, 'Saturn'), /couldn’t reach/);
  const empty = await createResearch({ fetcher: async () => Response.json({}) })('Saturn');
  assert.match(webReply(empty, 'Saturn'), /didn’t find usable/);
});

test('Ollama uses only the loopback service and never chooses cloud models', async () => {
  const calls = [];
  const local = makeLocalModel({ preferred: '', fetcher: async (url, options) => {
    calls.push([url, options]);
    return url.endsWith('/tags')
      ? Response.json({ models: [{ name: 'example:cloud' }, { name: 'qwen2.5:1.5b' }] })
      : Response.json({ message: { content: 'A local reply.' } });
  } });
  assert.equal(await local.model(), 'qwen2.5:1.5b');
  assert.equal(await local.reply({ name: 'dot', memories: [], messages: [{ role: 'user', text: 'hello' }] }), 'A local reply.');
  assert.equal(calls.length, 2);
  assert.ok(calls.every(([url]) => url.startsWith('http://127.0.0.1:11434/api/')));
  assert.equal(JSON.parse(calls[1][1].body).stream, false);
  const noLocal = makeLocalModel({ preferred: '', fetcher: async () => Response.json({ models: [{ name: 'x:cloud' }] }) });
  assert.equal(await noLocal.model(), null);
});

test('browser workspace keeps memory, profile and chat without the Node API', async () => {
  const map = new Map();
  const storage = { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value) };
  await browserAPI(storage)('chat', { text: 'Remember that I prefer dark mode' });
  await browserAPI(storage)('profile', { name: 'Orbit' });
  const persisted = await browserAPI(storage)('state');
  assert.equal(persisted.browserOnly, true);
  assert.equal(persisted.profile.name, 'Orbit');
  assert.equal(persisted.memories[0].text, 'I prefer dark mode');
  assert.equal(persisted.messages.length, 2);
});
