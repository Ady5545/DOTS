import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { addMemory, addReminder, deliverDue, handleCommand, message, openStore, openAIReply, RequestError, required } from './core.mjs';

import { createResearch, searchQuery, webReply } from './public/research.js';
import { makeLocalModel } from './local-model.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/research.js', ['research.js', 'text/javascript; charset=utf-8']],
  ['/state.js', ['state.js', 'text/javascript; charset=utf-8']],
  ['/browser-api.js', ['browser-api.js', 'text/javascript; charset=utf-8']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']]
]);

const headers = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'cross-origin-resource-policy': 'same-origin'
};

function json(res, status, value) {
  res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new RequestError(415, 'Send application/json.');
  const limit = 16000;
  if (Number(req.headers['content-length']) > limit) throw new RequestError(413, 'Request too large.');
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) { req.resume(); throw new RequestError(413, 'Request too large.'); }
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw new RequestError(400, 'Send a valid JSON object.'); }
}

export function createDotServer({ file, reply = null, search = null, local = null, now = Date.now, tickMs = 1000 } = {}) {
  const store = openStore(file ?? resolve('.dots/state.json'));
  const view = async () => {
    const localModel = await local?.model();
    return { ...store.read(), mode: localModel ? 'ollama' : reply ? 'model' : search ? 'web' : 'local', localModel, webSearch: Boolean(search) };
  };
  const context = () => {
    const { profile, memories, messages } = store.read();
    return {
      name: profile.name,
      memories: memories.slice(0, 12).map(entry => entry.text),
      messages: messages.filter(m => m.kind === 'chat').slice(-10)
        .map(({ role, text }) => ({ role, text: text.slice(0, 2000) }))
    };
  };
  let busy = false;
  const server = createServer(async (req, res) => {
    try {
      const port = server.address()?.port;
      const host = req.headers.host;
      if (!['127.0.0.1', 'localhost'].some(name => host === name + ':' + port || (port === 80 && host === name)))
        throw new RequestError(403, 'DOTS is available on this computer only.');
      const origin = req.headers.origin;
      if ((origin && origin !== 'http://' + host) || req.headers['sec-fetch-site'] === 'cross-site' ||
          (req.method !== 'GET' && !origin))
        throw new RequestError(403, 'Use the DOTS page on this computer.');
      const rawPath = req.url.split('?')[0];
      const path = rawPath.startsWith('/public/') ? rawPath.slice(7) : rawPath;
      if (req.method === 'GET' && assets.has(path)) {
        const [file, type] = assets.get(path);
        const content = await readFile(new URL('./public/' + file, import.meta.url));
        res.writeHead(200, { ...headers, 'content-type': type });
        res.end(content);
        return;
      }
      const stamp = now();
      if (req.method === 'GET' && path === '/api/state') {
        deliverDue(store, stamp);
        return json(res, 200, await view());
      }
      if (req.method === 'POST' && path === '/api/chat') {
        const payload = await body(req);
        const text = required(payload.text, 'Message', 4000);
        const explicitSearch = searchQuery(text, { explicit: payload.web === true });
        if (busy) throw new RequestError(409, 'Wait for the current reply before sending another message.');
        busy = true;
        try {
          let answer;
          store.update(state => {
            answer = explicitSearch === null ? handleCommand(state, text, stamp) : null;
            state.messages.push(message('user', text, stamp));
            if (answer) state.messages.push(message('assistant', answer, stamp));
          });
          if (!answer) {
            const localModel = await local?.model();
            const query = explicitSearch ?? searchQuery(text, { automatic: !localModel && !reply });
            let sources = [];
            if (query !== null && search) {
              if (!query) answer = 'Add a topic after /search, or type a question in Search mode.';
              else {
                let results;
                try { results = await search(query); }
                catch { results = { available: false, sources: [] }; }
                sources = results.sources;
                answer = webReply(results, query);
                if (localModel && sources.length) {
                  try { answer = required(await local.reply({ ...context(), sources }), 'Local reply', 12000); }
                  catch { /* The search excerpts remain usable even if local generation fails. */ }
                }
              }
            } else if (query !== null && explicitSearch !== null) {
              answer = 'Web search is not available in this session.';
            } else if (localModel || reply) {
              try { answer = required(await (localModel ? local.reply : reply)(context()), 'Model reply', 12000); }
              catch { answer = 'I couldn’t reach the model just now. Your message is saved. Check the model settings or try again.'; }
            } else {
              answer = 'I can search public information without a key. Use Search, or ask a factual question. For drafting and open-ended chat, connect a local model in Settings.';
            }
            store.update(state => {
              const item = message('assistant', answer, now(), sources.length ? 'research' : 'chat');
              if (sources.length) item.sources = sources;
              state.messages.push(item);
            });
          }
          return json(res, 200, await view());
        } finally { busy = false; }
      }
      if (req.method === 'POST' && ['/api/memories', '/api/reminders', '/api/profile'].includes(path)) {
        const data = await body(req);
        store.update(state => {
          if (path === '/api/memories') addMemory(state, data.text, stamp);
          else if (path === '/api/reminders') addReminder(state, data.text, data.due, stamp);
          else state.profile.name = required(data.name, 'Name', 32);
        });
        return json(res, path === '/api/profile' ? 200 : 201, await view());
      }
      const deletion = path.match(/^\/api\/(memories|reminders)\/([0-9a-f-]{36})$/);
      if (req.method === 'DELETE' && deletion) {
        const [, list, id] = deletion;
        store.update(state => {
          if (!state[list].some(entry => entry.id === id)) throw new RequestError(404, 'This item no longer exists.');
          state[list] = state[list].filter(entry => entry.id !== id);
        });
        return json(res, 200, await view());
      }
      throw new RequestError(404, 'Not found.');
    } catch (error) {
      if (!res.headersSent) json(res, error.status ?? 500, { error: error.status ? error.message : 'DOTS could not complete the request.' });
      if (!error.status) console.error('DOTS request failed:', error.code ?? error.name);
    }
  });
  server.requestTimeout = 35000;
  server.headersTimeout = 10000;
  const timer = setInterval(() => {
    try { deliverDue(store, now()); }
    catch (error) { console.error('DOTS could not save a reminder:', error.code ?? error.name); }
  }, tickMs);
  timer.unref();
  server.once('close', () => clearInterval(timer));
  return server;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT ?? '4150');
  const server = createDotServer({
    file: process.env.DOTS_DATA_FILE,
    reply: openAIReply(process.env.OPENAI_API_KEY, process.env.DOTS_MODEL),
    search: createResearch(),
    local: makeLocalModel()
  });
  server.listen(port, '127.0.0.1', () => console.log('DOTS is ready at http://127.0.0.1:' + server.address().port));
}
