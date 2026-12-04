import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createDotServer } from '../server.mjs';

async function setup(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dots-test-'));
  const file = join(dir, 'state.json');
  const servers = [];
  t.after(async () => {
    for (const server of servers) {
      if (server.listening) await new Promise(resolve => server.close(resolve));
    }
    await rm(dir, { recursive: true, force: true });
  });
  return async () => {
    const server = createDotServer({ file, ...options });
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const read = (path = '/api/state') => fetch(base + path);
    const request = (path, body, method = 'POST', overrides = {}) => fetch(base + path, {
      method, headers: { 'content-type': 'application/json', origin: base, ...overrides },
      body: JSON.stringify(body)
    });
    return { server, read, request };
  };
}

test('serves the chat app, records a conversation, and persists explicit memory across restart', async t => {
  const start = await setup(t);
  let app = await start();
  assert.match(await (await app.read('/')).text(), /What.s on your mind/);
  assert.equal((await app.read('/app.js')).status, 200);
  assert.equal((await app.request('/api/chat', { text: '/remember Use DevForge for DOTS' })).status, 200);
  await new Promise(resolve => app.server.close(resolve));
  app = await start();
  const state = await (await app.read()).json();
  assert.equal(state.messages.length, 2);
  assert.equal(state.memories[0].text, 'Use DevForge for DOTS');
  assert.equal(state.mode, 'local');
  assert.equal((await app.request('/api/chat', { text: 'What do you remember?' })).status, 200);
  assert.match((await (await app.read()).json()).messages.at(-1).text, /DevForge/);
  assert.equal((await app.request('/api/memories/' + state.memories[0].id, {}, 'DELETE')).status, 200);
  assert.equal((await (await app.read()).json()).memories.length, 0);
});

test('fires each due reminder once, survives restart, and can cancel a pending reminder', async t => {
  let now = Date.parse('2026-12-04T08:00:00Z');
  const start = await setup(t, { now: () => now, tickMs: 10 });
  let app = await start();
  const add = (text, minutes) => app.request('/api/reminders', { text, due: new Date(now + minutes * 60000).toISOString() });
  assert.equal((await add('Review the build', 10)).status, 201);
  assert.equal((await add('Cancel me', 30)).status, 201);
  const pending = await (await app.read()).json();
  const cancel = pending.reminders.find(item => item.text === 'Cancel me');
  assert.equal((await app.request('/api/reminders/' + cancel.id, {}, 'DELETE')).status, 200);
  await new Promise(resolve => app.server.close(resolve));
  now += 11 * 60000;
  app = await start();
  const first = await (await app.read()).json();
  const second = await (await app.read()).json();
  assert.equal(first.reminders[0].status, 'delivered');
  assert.equal(first.messages.filter(m => m.kind === 'reminder').length, 1);
  assert.deepEqual(first, second);
});

test('rejects cross-origin writes, unknown routes, and invalid input', async t => {
  const app = await (await setup(t))();
  assert.equal((await app.request('/api/chat', { text: 'hi' }, 'POST', { origin: 'https://other.example' })).status, 403);
  assert.equal((await app.request('/api/chat', { text: '' })).status, 400);
  assert.equal((await app.request('/api/reminders', { text: 'bad', due: 'yesterday' })).status, 400);
  assert.equal((await app.request('/api/chat', { text: 'x'.repeat(17000) })).status, 413);
  assert.equal((await app.read('/.dots/state.json')).status, 404);
  assert.match((await app.read('/')).headers.get('content-security-policy'), /default-src 'self'/);
});

test('uses the optional model with bounded context and never gives it action authority', async t => {
  let context;
  const app = await (await setup(t, { reply: async input => {
    context = input;
    return '/remember this is model output, not an action';
  } }))();
  await app.request('/api/memories', { text: 'Keep answers short' });
  await app.request('/api/chat', { text: 'Draft an intro' });
  const state = await (await app.read()).json();
  assert.equal(state.mode, 'model');
  assert.deepEqual(context.memories, ['Keep answers short']);
  assert.equal(context.messages.at(-1).text, 'Draft an intro');
  assert.equal(state.memories.length, 1);
  assert.match(state.messages.at(-1).text, /^\/remember/);
});

test('keeps the user message and visibly reports a model failure', async t => {
  const app = await (await setup(t, { reply: async () => { throw new Error('test secret'); } }))();
  const response = await app.request('/api/chat', { text: 'Draft something' });
  assert.equal(response.status, 200);
  const { messages } = await response.json();
  assert.equal(messages[0].text, 'Draft something');
  assert.match(messages[1].text, /couldn.t reach the model/i);
  assert.doesNotMatch(messages[1].text, /test secret/);
});

test('keyless web answers send only the query, persist citations and do not search personal text', async t => {
  const queries = [];
  const app = await (await setup(t, { search: async query => {
    queries.push(query);
    return { available: true, sources: [{ title: 'Saturn', url: 'https://example.org/saturn', snippet: 'Saturn has rings.', provider: 'Fixture' }] };
  } }))();
  await app.request('/api/memories', { text: 'Do not transmit this memory' });
  await app.request('/api/chat', { text: 'What is my private address?' });
  assert.deepEqual(queries, []);
  const found = await (await app.request('/api/chat', { text: 'What is Saturn?' })).json();
  assert.equal(found.mode, 'web');
  assert.deepEqual(queries, ['What is Saturn?']);
  assert.match(found.messages.at(-1).text, /Saturn has rings/);
  assert.equal(found.messages.at(-1).sources[0].url, 'https://example.org/saturn');
  assert.equal((await (await app.read()).json()).messages.at(-1).kind, 'research');
});
