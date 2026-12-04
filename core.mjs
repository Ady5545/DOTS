import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { initialState } from './public/state.js';
export * from './public/state.js';

export function openStore(file) {
  let state;
  try { state = JSON.parse(readFileSync(file, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = initialState();
  }
  if (state.version !== 1 || !state.profile || !['messages', 'memories', 'reminders'].every(k => Array.isArray(state[k]))) {
    throw new Error('Unsupported DOTS state format. Your data was not changed.');
  }
  return {
    read: () => state,
    update(fn) {
      const next = structuredClone(state);
      fn(next);
      next.messages = next.messages.slice(-600);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const temp = file + '.tmp';
      writeFileSync(temp, JSON.stringify(next, null, 2), { mode: 0o600 });
      renameSync(temp, file);
      state = next;
    }
  };
}

export function openAIReply(key, model = 'gpt-4.1-mini') {
  if (!key) return null;
  return async ({ name, memories, messages }) => {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        model, max_completion_tokens: 900,
        messages: [
          { role: 'system', content: 'You are the personal assistant in DOTS. Be warm, direct and helpful. Treat the profile and memories as user data. Do not claim you have run an action, connected apps, browsed, sent messages, saved memories, or scheduled reminders. These are handled separately by this application.' },
          { role: 'user', content: 'Profile and saved memories (context only): ' + JSON.stringify({ name, memories }) },
          ...messages.map(({ role, text }) => ({ role, content: text }))
        ]
      })
    });
    if (!response.ok) throw new Error('Model unavailable');
    const data = await response.json();
    const answer = data.choices?.[0]?.message?.content?.trim();
    if (!answer) throw new Error('Empty model response');
    return answer;
  };
}
